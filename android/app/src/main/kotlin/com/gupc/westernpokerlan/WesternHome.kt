package com.gupc.westernpokerlan

import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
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
    LocalTable("holdem", "德州扑克", "4 人 / 6 人", "♠"),
    LocalTable("blackjack", "经典 21 点", "分牌 · 加倍", "♦"),
    LocalTable("knife", "快刀戳指缝", "节拍 · 连击", "✦"),
    LocalTable("domino", "多米诺骨牌", "双六 · 50 分", "⠿"),
    LocalTable("guandan", "掼蛋", "对家 · 进贡升级", "♥"),
    LocalTable("bridge", "桥牌", "叫牌 · 定约打牌", "♠"),
    LocalTable("doudizhu", "欢乐斗地主", "抢地主 · 叫分", "♣"),
    LocalTable("niuniu", "明牌斗牛", "四张明牌抢庄", "♥"),
    LocalTable("zhajinhua", "炸金花", "闷牌 · 比牌", "♠"),
    LocalTable("tuolaji", "拖拉机", "标准 · 梦幻", "♦"),
    LocalTable("tractor", "升级 80 分", "双副牌 · 2 对 2", "♣"),
)

@Composable
internal fun WesternHome(
    frontier: ImageBitmap?,
    hosting: Boolean,
    onLocalGame: (String, String) -> Unit,
    onOnline: () -> Unit,
    onTavern: () -> Unit,
) {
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
            LocalTables(onBack = { local = false }, onChoose = onLocalGame)
        } else {
            val width = (maxWidth * if (wide) 0.425f else 0.86f).coerceAtMost(418.dp)
            val signSize = (width.value / 6.1f).coerceAtMost(if (compact) 40f else 60f)
            val place = if (wide) Alignment.Start else Alignment.CenterHorizontally
            Column(
                modifier = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing)
                    .verticalScroll(rememberScrollState())
                    .padding(start = if (wide) maxWidth * 0.07f else 0.dp, top = 14.dp,
                        bottom = if (wide) 14.dp else (maxHeight * 0.066f).coerceAtMost(64.dp)),
                verticalArrangement = if (wide) Arrangement.Center else Arrangement.Bottom,
                horizontalAlignment = place,
            ) {
                Column(Modifier.width(width), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("★   WILD WEST SALOON   ★", color = brass, fontFamily = FontFamily.Serif,
                        letterSpacing = 1.7.sp, fontSize = if (compact) 10.sp else 12.sp, fontWeight = FontWeight.Bold)
                    Text("荒野小镖客", color = parchment, fontSize = signSize.sp, lineHeight = (signSize * 1.35f).sp,
                        fontFamily = FontFamily.Serif, fontWeight = FontWeight.Black, letterSpacing = (signSize * 0.06f).sp,
                        style = TextStyle(shadow = Shadow(Color(0xFF7B3E20), Offset(0f, 5f), 1f)),
                        modifier = Modifier.padding(vertical = if (compact) 2.dp else 7.dp))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Box(Modifier.width(width * 0.18f).height(1.dp).background(Brush.horizontalGradient(listOf(Color.Transparent,brass))))
                        for (suit in listOf("♠", "♥", "♦", "♣")) {
                            Text(suit, color = if (suit == "♥" || suit == "♦") redSuit else parchment, fontSize = 16.sp)
                        }
                        Box(Modifier.width(width * 0.18f).height(1.dp).background(Brush.horizontalGradient(listOf(brass,Color.Transparent))))
                    }
                    Spacer(Modifier.height(if (compact) 12.dp else 25.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(if (compact) 8.dp else 13.dp)) {
                        HomeAction("本地游玩", R.drawable.ic_home_cards, compact) { local = true }
                        HomeAction("联机游玩", R.drawable.ic_home_players, compact, gold = true, onClick = onOnline)
                        HomeAction("我的酒馆", R.drawable.ic_home_saloon, compact, onClick = onTavern)
                    }
                    if (hosting) Text("手机房主运行中", color = brass, fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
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

@Composable
private fun LocalTables(onBack: () -> Unit, onChoose: (String, String) -> Unit) {
    BoxWithConstraints(Modifier.fillMaxSize().background(night.copy(alpha = 0.71f))
        .windowInsetsPadding(WindowInsets.safeDrawing), contentAlignment = Alignment.Center) {
        val cols = if (maxWidth >= 650.dp) 4 else 2
        Column(Modifier.widthIn(max = if (cols == 4) 860.dp else 490.dp).fillMaxWidth()
            .verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("‹  返回主菜单", color = brass, fontSize = 15.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.clickable(role = Role.Button, onClick = onBack).padding(vertical = 12.dp))
            Text("本地游玩", color = parchment, fontSize = 31.sp, fontWeight = FontWeight.Black, fontFamily = FontFamily.Serif)
            Text("每种玩法独立自动存档。游客存本机，登录后可跨设备续玩。", color = Color(0xFFE1D7C6), fontSize = 13.sp, lineHeight = 19.sp)
            for ((index, row) in tables.chunked(cols).withIndex()) {
                if (index == 0 || index * cols == 4) {
                    Text(if (index == 0) "西部玩法" else "中式与竞技", color = brass, fontSize = 14.sp,
                        fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 4.dp))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    for (game in row) {
                        val shape = RoundedCornerShape(11.dp)
                        Column(
                            Modifier.weight(1f).clip(shape).background(Color(0xF5132435))
                                .border(1.dp, Color(0x997D6242), shape)
                                .clickable(role = Role.Button) { onChoose(game.mode, game.name) }
                                .padding(horizontal = 11.dp, vertical = 7.dp),
                            verticalArrangement = Arrangement.spacedBy(3.dp),
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(game.suit, color = if (game.suit in listOf("♦", "♥")) redSuit else brass, fontSize = 18.sp)
                                Spacer(Modifier.width(8.dp))
                                Text(game.name, color = parchment, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                            }
                            Text(game.detail, color = Color(0xFFBED0D9), fontSize = 12.sp)
                        }
                    }
                    if (cols == 4 && row.size < cols) Spacer(Modifier.weight((cols - row.size).toFloat()))
                }
            }
        }
    }
}
