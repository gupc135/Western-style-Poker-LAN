package com.gupc.westernpokerlan.lan

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.gupc.westernpokerlan.MainActivity
import com.gupc.westernpokerlan.R
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class LanHostState(
    val isRunning: Boolean = false,
    val localIp: String = "127.0.0.1",
    val port: Int = LanHostService.DEFAULT_PORT,
    val httpUrl: String = "",
    val wsUrl: String = "ws://127.0.0.1:${LanHostService.DEFAULT_PORT}/ws",
    val errorMessage: String? = null,
)

/**
 * 手机房主前台保活服务（ForegroundService）：
 * 托管嵌入式 HTTP/WS 服务（LanStaticHost）与 UDP 3001 自动发现信标（LanDiscovery），
 * 锁屏或切后台时保持牌桌不断线，并在通知栏展示本机局域网地址及「停止房主」操作按钮。
 */
class LanHostService : Service() {
    private var lanHost: LanStaticHost? = null
    private var currentPort: Int = DEFAULT_PORT

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopHostInternal()
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_REFRESH_IP -> {
                if (lanHost?.isRunning == true) {
                    val ip = LanStaticHost.getLocalIpv4() ?: "127.0.0.1"
                    val url = "http://$ip:$currentPort"
                    updateRunningState(ip, currentPort)
                    updateNotification(url)
                }
                return START_STICKY
            }
            else -> {
                val port = intent?.getIntExtra(EXTRA_PORT, DEFAULT_PORT) ?: DEFAULT_PORT
                startHostInternal(port)
                return START_STICKY
            }
        }
    }

    override fun onDestroy() {
        stopHostInternal()
        super.onDestroy()
    }

    private fun startHostInternal(port: Int) {
        currentPort = port
        ensureNotificationChannel()

        val initialIp = LanStaticHost.getLocalIpv4() ?: "127.0.0.1"
        val initialUrl = "http://$initialIp:$port"
        // Android 8+ 要求 startForegroundService 后尽快进入前台态，避免 ForegroundServiceDidNotStartInTimeException
        startInForeground(buildNotification(initialUrl))

        val existing = lanHost
        if (existing != null && existing.isRunning) {
            updateRunningState(initialIp, port)
            return
        }

        val host = LanStaticHost(assets, port = port)
        val started = host.start()
        if (!started) {
            _state.value = LanHostState(
                isRunning = false,
                localIp = initialIp,
                port = port,
                httpUrl = "",
                wsUrl = "ws://127.0.0.1:$port/ws",
                errorMessage = "端口 $port 启动失败，请检查端口是否被占用",
            )
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            stopSelf()
            return
        }

        lanHost = host
        LanDiscovery.startBeacon(
            httpUrlProvider = {
                val ip = LanStaticHost.getLocalIpv4() ?: initialIp
                "http://$ip:$port"
            },
            label = "荒野小镖客 · 安卓房主",
        )
        updateRunningState(initialIp, port)
    }

    private fun stopHostInternal() {
        LanDiscovery.stopBeacon()
        lanHost?.stop()
        lanHost = null
        val ip = LanStaticHost.getLocalIpv4() ?: "127.0.0.1"
        _state.value = LanHostState(
            isRunning = false,
            localIp = ip,
            port = currentPort,
            httpUrl = "",
            wsUrl = "ws://127.0.0.1:$currentPort/ws",
            errorMessage = null,
        )
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    }

    private fun updateRunningState(ip: String, port: Int) {
        val url = "http://$ip:$port"
        _state.value = LanHostState(
            isRunning = true,
            localIp = ip,
            port = port,
            httpUrl = url,
            wsUrl = "ws://127.0.0.1:$port/ws",
            errorMessage = null,
        )
    }

    private fun ensureNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        val existing = manager.getNotificationChannel(CHANNEL_ID)
        if (existing != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "局域网房主后台服务",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "保持手机房主 HTTP/WebSocket 与局域网广播在后台持续运行"
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun startInForeground(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(
                this,
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun updateNotification(httpUrl: String) {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        manager.notify(NOTIFICATION_ID, buildNotification(httpUrl))
    }

    private fun buildNotification(httpUrl: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPendingIntent = PendingIntent.getActivity(
            this,
            100,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val stopIntent = Intent(this, LanHostService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            101,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_lan_host)
            .setContentTitle("荒野小镖客 · 手机房主运行中")
            .setContentText(httpUrl)
            .setStyle(NotificationCompat.BigTextStyle().bigText("局域网地址：$httpUrl\n同 Wi-Fi 或热点设备打开浏览器即可加入"))
            .setContentIntent(openPendingIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(0, "停止房主", stopPendingIntent)
            .build()
    }

    companion object {
        const val DEFAULT_PORT = 3000
        const val ACTION_START = "com.gupc.westernpokerlan.action.START_HOST"
        const val ACTION_STOP = "com.gupc.westernpokerlan.action.STOP_HOST"
        const val ACTION_REFRESH_IP = "com.gupc.westernpokerlan.action.REFRESH_IP"
        const val EXTRA_PORT = "extra_port"

        private const val CHANNEL_ID = "western_poker_lan_host"
        private const val NOTIFICATION_ID = 30001

        private val _state = MutableStateFlow(LanHostState())
        val state: StateFlow<LanHostState> = _state.asStateFlow()

        fun startHost(context: Context, port: Int = DEFAULT_PORT) {
            val intent = Intent(context, LanHostService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_PORT, port)
            }
            ContextCompat.startForegroundService(context, intent)
        }

        fun stopHost(context: Context) {
            try {
                val intent = Intent(context, LanHostService::class.java).apply {
                    action = ACTION_STOP
                }
                context.startService(intent)
            } catch (_: Exception) {
                context.stopService(Intent(context, LanHostService::class.java))
            }
        }

        fun refreshIp(context: Context) {
            if (!_state.value.isRunning) return
            try {
                val intent = Intent(context, LanHostService::class.java).apply {
                    action = ACTION_REFRESH_IP
                }
                context.startService(intent)
            } catch (_: Exception) {
            }
        }
    }
}
