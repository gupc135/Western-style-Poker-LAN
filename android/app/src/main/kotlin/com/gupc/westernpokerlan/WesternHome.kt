package com.gupc.westernpokerlan

import android.graphics.BitmapFactory
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.painter.BitmapPainter
import androidx.compose.ui.draw.paint
import androidx.compose.ui.platform.LocalContext
import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val night = Color(0xFF091523)
private val brass = Color(0xFFFFC570)
private val parchment = Color(0xFFFFEACA)
private val redSuit = Color(0xFFFA8265)

private data class LocalTable(val mode: String, val name: String, val detail: String, val suit: String)
private val tables = listOf(
    LocalTable("gambler", "荒野赌徒", "弹巢 · 留牌接力", "✪"),
    LocalTable("bluff", "吹牛B", "暗扣纸牌 · 吹牛骰子", "⚄"),
    LocalTable("holdem", "德州扑克", "4 人 / 6 人", "♠"),
    LocalTable("blackjack", "经典 21 点", "分牌 · 加倍", "♦"),
    LocalTable("knife", "快刀戳指缝", "节拍 · 连击", "✦"),
    LocalTable("domino", "多米诺骨牌", "双六 · 50 分", "⠿"),
    LocalTable("mahjong", "麻将馆", "四种桌规 · 听牌", "中"),
    LocalTable("guandan", "掼蛋", "对家 · 进贡升级", "♥"),
    LocalTable("bridge", "桥牌", "叫牌 · 定约打牌", "♠"),
    LocalTable("doudizhu", "欢乐斗地主", "抢地主 · 叫分", "♣"),
    LocalTable("niuniu", "明牌斗牛", "四张明牌抢庄", "♥"),
    LocalTable("zhajinhua", "炸金花", "闷牌 · 比牌", "♠"),
    LocalTable("tuolaji", "拖拉机", "标准 · 梦幻", "♦"),
    LocalTable("tractor", "升级 80 分", "双副牌 · 2 对 2", "♣"),
)

internal val homeGameNames = tables.filterNot { it.mode == "mahjong" || it.mode == "bluff" }
    .associate { it.mode to it.name } + linkedMapOf(
        "bluffcard" to "吹牛B · 纸牌", "bluffdice" to "吹牛B · 骰子",
        "mahclassic" to "经典麻将", "mahblood" to "血流成河", "mahred" to "红中赖子", "mahstar" to "武汉卡五星",
    )

@Composable
private fun ResumeCard(saved: SavedTable, compact: Boolean, onResume: () -> Unit) {
    val time = remember(saved.at) {
        java.text.SimpleDateFormat("MM/dd HH:mm", java.util.Locale.CHINA).format(java.util.Date(saved.at))
    }
    val shape = RoundedCornerShape(10.dp)
    Column(Modifier.fillMaxWidth().clip(shape)
        .background(Brush.horizontalGradient(listOf(Color(0xFF372314), Color(0xFB171B22))))
        .border(1.dp, brass.copy(alpha = .72f), shape)
        .clickable(role = Role.Button, onClick = onResume)
        .padding(horizontal = 14.dp, vertical = if (compact) 7.dp else 11.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("继续上局", color = brass, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            Spacer(Modifier.width(10.dp))
            Text(homeGameNames.getValue(saved.mode), color = parchment, fontWeight = FontWeight.Bold,
                fontSize = 15.sp, modifier = Modifier.weight(1f))
            Text("›", color = brass, fontSize = 21.sp)
        }
        Text(saved.info, color = parchment, fontSize = 13.sp, maxLines = 2,
            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        Text("${saved.status}  ·  $time", color = Color(0xFFE2BF90), fontSize = 12.sp)
    }
}

@Composable
private fun ShelfRow(label: String, modes: List<String>, choose: (String) -> Unit) {
    if (modes.isEmpty()) return
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = brass, fontWeight = FontWeight.Bold, fontSize = 14.sp)
        Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()).padding(start = 9.dp),
            horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            for (mode in modes) {
                Text(homeGameNames.getValue(mode), color = parchment, fontSize = 14.sp,
                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(Color(0xFF233141))
                        .clickable(role = Role.Button) { choose(mode) }
                        .padding(horizontal = 12.dp, vertical = 12.dp))
            }
        }
    }
}

@Composable
private fun LocalLibrary(library: HomeLibrary, wide: Boolean, choose: (String, String) -> Unit) {
    val shelf = library.shelf
    var editing by rememberSaveable { mutableStateOf(false) }
    if (shelf.note.isNotEmpty()) Text(shelf.note, color = brass, fontSize = 13.sp)
    if (!shelf.ready) return
    ShelfRow("最近", shelf.recent) { library.open(it, false, choose) }
    ShelfRow("收藏", shelf.favorites) { library.open(it, false, choose) }
    Text(if (editing) "收起收藏设置  ▴" else "☆  管理收藏  ▾", color = brass, fontSize = 14.sp,
        modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button) { editing = !editing }
            .padding(horizontal = 6.dp, vertical = 10.dp))
    if (!editing) return
    val columns = if (wide) 4 else 2
    for (row in homeGameNames.keys.chunked(columns)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            for (mode in row) {
                val selected = mode in shelf.favorites
                Text((if (selected) "★ " else "☆ ") + homeGameNames.getValue(mode),
                    color = if (selected) night else parchment, fontSize = 14.sp,
                    modifier = Modifier.weight(1f).clip(RoundedCornerShape(8.dp))
                        .background(if (selected) brass else Color(0xFF233141))
                        .clickable(role = Role.Button) { library.toggle(mode) }
                        .padding(horizontal = 8.dp, vertical = 12.dp))
            }
            repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
        }
    }
}

@Composable
internal fun WesternHome(
    frontier: ImageBitmap?,
    hosting: Boolean,
    onPhoneHost: () -> Unit,
    cloudServerUrl: String,
    onLocalGame: (String, String) -> Unit,
    onOnline: () -> Unit,
    onTavern: () -> Unit,
) {
    val library = rememberHomeLibrary(cloudServerUrl)
    var local by rememberSaveable { mutableStateOf(false) }
    BackHandler(enabled = local) { local = false }
    BoxWithConstraints(Modifier.fillMaxSize().background(night)) {
        val wide = maxWidth > maxHeight
        val compact = maxHeight < 440.dp
        if (frontier != null) {
            Image(
                bitmap = frontier,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                alignment = if (wide) Alignment.CenterEnd else BiasAlignment(0.82f, 0f),
                modifier = Modifier.fillMaxWidth().fillMaxHeight(if (wide) 1f else 0.74f),
            )
        }
        val shade = if (wide) Brush.horizontalGradient(
            0f to night, 0.32f to night.copy(alpha = 0.86f), 0.75f to Color.Transparent,
        ) else Brush.verticalGradient(
            0f to Color.Transparent, 0.30f to night.copy(alpha = 0.05f),
            0.54f to night.copy(alpha = 0.87f), 0.735f to night,
        )
        Box(Modifier.matchParentSize().background(shade))
        if (local) {
            LocalTables(library, onBack = { local = false }, onChoose = onLocalGame)
        } else {
            val width = (maxWidth * if (wide) 0.425f else 0.86f).coerceAtMost(418.dp)
            // Leave room for a saved table without pushing the third action below the fold.
            val shortHeader = wide && compact && (library.shelf.latest != null || hosting)
            val signSize = (width.value / 6.1f).coerceAtMost(when {
                shortHeader -> 31f
                compact -> 40f
                else -> 60f
            })
            val place = if (wide) Alignment.Start else Alignment.CenterHorizontally
            Column(
                modifier = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing)
                    .verticalScroll(rememberScrollState())
                    .padding(start = if (wide) maxWidth * 0.07f else 0.dp,
                        top = if (shortHeader) 5.dp else 14.dp,
                        bottom = when {
                            shortHeader -> 5.dp
                            wide -> 14.dp
                            else -> (maxHeight * 0.066f).coerceAtMost(64.dp)
                        }),
                verticalArrangement = if (wide) Arrangement.Center else Arrangement.Bottom,
                horizontalAlignment = place,
            ) {
                Column(Modifier.width(width), horizontalAlignment = Alignment.CenterHorizontally) {
                    if (!shortHeader) Text("★   WILD WEST SALOON   ★", color = brass, fontFamily = FontFamily.Serif,
                        letterSpacing = 1.7.sp, fontSize = if (compact) 10.sp else 12.sp, fontWeight = FontWeight.Bold)
                    Text("荒野小镖客", color = parchment, fontSize = signSize.sp, lineHeight = (signSize * 1.35f).sp,
                        fontFamily = FontFamily.Serif, fontWeight = FontWeight.Black, letterSpacing = (signSize * 0.06f).sp,
                        style = TextStyle(shadow = Shadow(Color(0xFF7B3E20), Offset(0f, 5f), 1f)),
                        modifier = Modifier.padding(vertical = if (compact) 2.dp else 7.dp))
                    if (!shortHeader) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Box(Modifier.width(width * 0.18f).height(1.dp).background(Brush.horizontalGradient(listOf(Color.Transparent,brass))))
                        for (suit in listOf("♠", "♥", "♦", "♣")) {
                            Text(suit, color = if (suit == "♥" || suit == "♦") redSuit else parchment, fontSize = 16.sp)
                        }
                        Box(Modifier.width(width * 0.18f).height(1.dp).background(Brush.horizontalGradient(listOf(brass,Color.Transparent))))
                    }
                    Spacer(Modifier.height(if (shortHeader) 4.dp else if (compact) 8.dp else 19.dp))
                    library.shelf.latest?.let { saved ->
                        ResumeCard(saved, compact) { library.open(saved.mode, true, onLocalGame) }
                        Spacer(Modifier.height(if (compact) 7.dp else 12.dp))
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(if (compact) 8.dp else 13.dp)) {
                        HomeAction("本地游玩", R.drawable.ic_home_cards, compact) { local = true }
                        HomeAction("联机游玩", R.drawable.ic_home_players, compact, gold = true, onClick = onOnline)
                        HomeAction("我的酒馆", R.drawable.ic_home_saloon, compact, onClick = onTavern)
                    }
                    if (hosting) Text("手机房主运行中 · 回到本机大厅 ›", color = brass, fontSize = 13.sp,
                        modifier = Modifier.clickable(role = Role.Button, onClick = onPhoneHost)
                            .padding(vertical = if (shortHeader) 7.dp else 12.dp))
                }
            }
        }
    }
}

@Composable
private fun HomeAction(label: String, @DrawableRes icon: Int, compact: Boolean, gold: Boolean = false, onClick: () -> Unit) {
    val ink = if (gold) Color(0xFF351E14) else parchment
    val edge = if (gold) Color(0xFFFFE2A4) else Color(0xFFC59B66)
    val surface = if (gold) listOf(Color(0xFFFFD992), Color(0xFFF3AD51))
        else listOf(Color(0xFA192D40), Color(0xFA0E1B2A))
    val shape = RoundedCornerShape(9.dp)
    Box(
        modifier = Modifier.fillMaxWidth().heightIn(min = if (compact) 48.dp else 62.dp)
            .clip(shape).background(Brush.verticalGradient(surface)).border(1.dp, edge, shape)
            .clickable(role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.matchParentSize().padding(4.dp).border(1.dp,
            if (gold) Color(0x9E95512C) else Color(0x406B8B9F), RoundedCornerShape(5.dp)))
        Icon(painterResource(icon), contentDescription = null, tint = if (gold) ink else brass,
            modifier = Modifier.align(Alignment.CenterStart).padding(start = 21.dp).size(26.dp))
        Text(label, color = ink, fontWeight = FontWeight.Bold, fontSize = if (compact) 17.sp else 19.sp,
            letterSpacing = 2.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(horizontal = 53.dp, vertical = 9.dp))
        Text("›", color = if (gold) ink else brass, fontFamily = FontFamily.Serif, fontSize = 26.sp,
            modifier = Modifier.align(Alignment.CenterEnd).padding(end = 23.dp))
    }
}

private data class RoomStyle(
    val title: String, val tab: String, val count: Int, val fabric: String,
    val base: Color, val edge: Color, val modes: List<String>,
)
private val rooms = listOf(
    RoomStyle("西部酒馆", "西部", 5, "saddle", Color(0xFF382317), Color(0xFFFFC578),
        listOf("gambler","bluff","knife","domino")),
    RoomStyle("摩登牌室", "牌室", 3, "grain", Color(0xFF102239), Color(0xFFFFDF9F),
        listOf("holdem","blackjack","bridge")),
    RoomStyle("中式茶楼", "茶楼", 6, "walnut", Color(0xFF4B1F19), Color(0xFFFFCE86),
        listOf("doudizhu","guandan","niuniu","zhajinhua","tuolaji","tractor")),
    RoomStyle("竹影麻将", "麻将", 4, "weave", Color(0xFF0A322B), Color(0xFFB0EAC8),
        listOf("mahjong")),
)

@Composable
private fun LocalTables(library: HomeLibrary, onBack: () -> Unit, onChoose: (String, String) -> Unit) {
    val assets = LocalContext.current.assets
    var filter by rememberSaveable { mutableStateOf("全部") }
    val grain = remember(assets) {
        rooms.associate { room ->
            room.fabric to assets.open("web/art/${room.fabric}.webp").use {
                BitmapPainter(BitmapFactory.decodeStream(it).asImageBitmap())
            }
        }
    }
    BoxWithConstraints(Modifier.fillMaxSize().background(night.copy(alpha = 0.78f))
        .windowInsetsPadding(WindowInsets.safeDrawing), contentAlignment = Alignment.Center) {
        val wide = maxWidth >= 650.dp
        Column(Modifier.widthIn(max = if (wide) 860.dp else 490.dp).fillMaxWidth()
            .verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(7.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween) {
                Text("本地游玩", color = parchment, fontSize = 29.sp, fontWeight = FontWeight.Black, fontFamily = FontFamily.Serif)
                Text("‹  返回主菜单", color = brass, fontSize = 15.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.clickable(role = Role.Button, onClick = onBack).padding(vertical = 12.dp))
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("自动存档 · 登录后跨设备续玩", color = Color(0xFFE1D7C6),
                    fontSize = 12.sp, modifier = Modifier.weight(1f))
                Text("新手教程 ›", color = brass, fontSize = 15.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.clip(RoundedCornerShape(9.dp)).background(night)
                        .border(1.dp, brass.copy(alpha = .6f), RoundedCornerShape(9.dp))
                        .clickable(role = Role.Button) { onChoose("learn", "新手教程") }
                        .padding(horizontal = 12.dp, vertical = 10.dp))
            }
            LocalLibrary(library, wide, onChoose)
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(night).padding(4.dp)) {
                for (tab in listOf("全部") + rooms.map { it.tab }) {
                    val chosen = tab == filter
                    Text(tab, color = if (chosen) night else parchment, fontSize = 14.sp,
                        textAlign = TextAlign.Center, fontWeight = FontWeight.Bold,
                        modifier = Modifier.weight(1f).clip(RoundedCornerShape(9.dp))
                            .background(if (chosen) brass else Color.Transparent)
                            .clickable(role = Role.Tab) { filter = tab }.padding(vertical = 10.dp))
                }
            }
            for (room in rooms.filter { filter == "全部" || filter == it.tab }) {
                Row(Modifier.padding(top = 6.dp).fillMaxWidth(),verticalAlignment = Alignment.CenterVertically) {
                    Text(room.title, color = room.edge, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    Spacer(Modifier.width(10.dp))
                    Spacer(Modifier.weight(1f).height(1.dp).background(room.edge.copy(alpha = .36f)))
                    Text("  ${room.count} 种",color = parchment, fontSize = 12.sp)
                }
                val cols = if (!wide) 2 else if (room.modes.size == 4) 4 else 3
                for (row in room.modes.chunked(cols)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                        for (mode in row) {
                            val game = tables.single { it.mode == mode }
                            val shape = RoundedCornerShape(10.dp)
                            Column(
                                Modifier.weight(1f).clip(shape).background(room.base)
                                    .paint(grain.getValue(room.fabric), sizeToIntrinsics = false,
                                        contentScale = ContentScale.Crop, alpha = .16f)
                                    .border(1.dp, room.edge.copy(alpha = .53f), shape)
                                    .clickable(role = Role.Button) { onChoose(game.mode, game.name) }
                                    .padding(horizontal = 10.dp, vertical = 9.dp),
                                verticalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(game.suit, color = room.edge, fontSize = 18.sp)
                                    Spacer(Modifier.width(7.dp))
                                    Text(game.name, color = parchment, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                                }
                                Text(game.detail, color = Color(0xFFE2D8C9), fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
        }
    }
}
