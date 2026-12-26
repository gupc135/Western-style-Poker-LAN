# 云端部署、权限加固、备份恢复与回滚指南

以下以 Ubuntu 和 `systemd` 管理的 `western-poker` 服务为例，说明 v2.7.0 的账号、酒馆、单机进度和联机牌局如何备份。更新前先确认没有活跃对局。命令示例假定服务端从 Git 工作区运行，实际路径请按自己的部署调整。

> [!IMPORTANT]
> - 严禁将真实管理员口令 `ADMIN_GRANT_CODE`、进服口令 `SERVER_ACCESS_CODE` 或登录令牌写入代码仓库、前端、APK 或日志。
> - 如果线上已配置 `DynamicUser=yes`、`ProtectSystem=strict` 以及 HTTP/WebSocket 前置过滤脚本（含 Anthropic 等反爬规则），**请完整保留原有 `ExecStart` 与防火墙/过滤策略**，仅通过 `override.conf` 增加环境变量与可写状态目录。

---

## 1. `StateDirectory` + `DATA_DIR` 低权限可写配置

由于线上 `western-poker` 使用了 `DynamicUser=yes` 和 `ProtectSystem=strict`，项目根目录（如 `/opt/western-style-poker-lan`）在运行时通常是**只读**的，默认写入 `./data/profiles.json` 会报 `EACCES` / `EROFS`。

使用 systemd 原生 `StateDirectory=western-poker` 会自动创建归属于动态用户的 `/var/lib/western-poker` 可写目录，且重启和升级代码时不会被覆盖。

```bash
sudo mkdir -p /etc/systemd/system/western-poker.service.d
sudo tee /etc/systemd/system/western-poker.service.d/20-poker-data.conf >/dev/null <<'EOF'
[Service]
DynamicUser=yes
ProtectSystem=strict
StateDirectory=western-poker
Environment=DATA_DIR=/var/lib/western-poker
Environment=DISABLE_BEACON=1
Environment=MAX_ROOMS=30
# 按需在仅管理员可读的私有文件中设置 ADMIN_GRANT_CODE 和 SERVER_ACCESS_CODE
# 未配置管理员口令时，管理员发放金币功能保持关闭
EnvironmentFile=-/etc/western-poker.env
EOF

sudo systemctl daemon-reload
sudo systemctl restart western-poker
```

### 读写与过滤保留验证

```bash
# 1. 确认服务启动正常且健康接口返回新版本
sudo systemctl status western-poker --no-pager
curl -s http://127.0.0.1:3000/api/health
echo ""

# 2. 确认 StateDirectory 可写且存档文件已落盘（首次注册账号后出现）
sudo ls -la /var/lib/western-poker

# 3. 确认未配置 ADMIN_GRANT_CODE 时会被安全禁用（或已配置时拒绝错误口令）
#    4. 确认原有反爬 / Anthropic 过滤规则仍按预期生效（向你的过滤前置探针发送测试请求确认）
```

---

## 2. 升级前备份与回滚步骤

### 升级前备份

```bash
BACKUP_DIR=/var/backups/western-poker
TS=$(date +%Y%m%d-%H%M%S)
sudo install -d -m 700 "$BACKUP_DIR"

# 1. 备份当前运行代码版本号
cd /opt/western-style-poker-lan
git rev-parse HEAD | sudo tee "$BACKUP_DIR/prev-commit-$TS.txt"

# 2. 备份存档（先停服可保证绝对一致）
sudo systemctl stop western-poker
if [ -d /var/lib/western-poker ]; then
  sudo tar -czf "$BACKUP_DIR/profiles-$TS.tar.gz" -C /var/lib/western-poker .
fi
```

### 拉取更新并重启

```bash
cd /opt/western-style-poker-lan
git pull --ff-only
npm ci --omit=dev
sudo systemctl start western-poker
curl -s http://127.0.0.1:3000/api/health
echo ""
```

### 快速回滚（如发现异常）

```bash
sudo systemctl stop western-poker
cd /opt/western-style-poker-lan
# 使用备份步骤中记录的时间戳 TS
git checkout --detach "$(sudo cat "/var/backups/western-poker/prev-commit-${TS:?}.txt")"
npm ci --omit=dev
# 若需同步回滚存档数据（谨慎：会丢失升级后产生的新流水）
# sudo tar -xzf /var/backups/western-poker/profiles-<TS>.tar.gz -C /var/lib/western-poker
sudo systemctl start western-poker
```

> 说明：Schema v2 启动时会自动向下兼容迁移旧版 v1 存档（`coins -> cash`，`upgrades.saloon_dividend -> tavern.level`），若主档与 `.bak` 均损坏，服务会抛出 `PROFILE_STORE_CORRUPT` 并拒绝启动，**绝不会静默覆盖为空档**。

---

## 3. 定期独立备份与恢复演练

v2.7.0 的本地玩法云进度存放在 `profiles.json.games/`。掼蛋与桥牌娱乐房共用临时断线存档 `profiles.json.guandan`，沿用旧文件名以兼容已有存档。两者均位于配置的私有数据目录。房间文件含未公开手牌和重连凭证，不应放入 Web 静态目录或代码仓库。恢复时保持目录私有，过期房间会由服务跳过。手机自建局域网房间只保留在房主服务的内存中。

建议每天北京时间凌晨 4:00 备份整个游戏数据目录至独立的私有备份目录，保留最近 14 天并定期做异地恢复演练。在线备份时不同文件可能跨越几个操作时间点，维护发布前仍应按第 2 节在空闲时做完整备份。

```bash
# sudo crontab -e 追加：
0 4 * * * umask 077 && tar -czf /var/backups/western-poker/auto-$(date +\%Y\%m\%d).tar.gz -C /var/lib/western-poker . && find /var/backups/western-poker -name 'auto-*.tar.gz' -mtime +14 -delete
```

**恢复演练（不碰线上数据）**：

```bash
TMP=$(mktemp -d)
tar -xzf /var/backups/western-poker/auto-YYYYMMDD.tar.gz -C "$TMP"
node -e "const d=require('$TMP/profiles.json'); console.log('schema=',d.version,'accounts=',Object.keys(d.accounts).length);"
rm -rf "$TMP"
```

---

## 4. 试用期到期前迁移步骤

1. 在新服务器安装满足 `package.json` 要求的 Node.js 受支持版本，克隆仓库并完成依赖和 `systemd` 配置。
2. 在旧服务器 `sudo systemctl stop western-poker`，打包 `/var/lib/western-poker/`。
3. 使用 `scp` 将压缩包传至新服务器并解压到 `/var/lib/western-poker/`。
4. 启动新服务器服务，核对 `/api/health` 与 `/api/leaderboard` 中的账号与资产一致。
5. 在 Android App 的「改地址」弹窗更新默认云服务器地址（或切换域名解析），通知朋友即可无缝延续。

---

## 5. 验证 HTTPS 和 WSS

Android 默认公网入口已使用 HTTPS 和 WSS。自建服务时，在反向代理上配置与访问地址匹配的证书，将 `/` 和 `/ws` 转发至本机 Node 服务。为 `/ws` 保留 WebSocket 升级请求头，限制外网直接访问后端端口。

先通过 HTTPS 请求 `/api/health` 核对版本，再用两个客户端通过 WSS 建房、加入并出牌。检查未登录的请求无法读取账号存档。
