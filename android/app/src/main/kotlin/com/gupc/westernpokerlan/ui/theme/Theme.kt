package com.gupc.westernpokerlan.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val SaloonDarkColorScheme = darkColorScheme(
    primary = Color(0xFFD4A33B),
    onPrimary = Color(0xFF1A1005),
    primaryContainer = Color(0xFF3E2614),
    onPrimaryContainer = Color(0xFFFBE398),
    secondary = Color(0xFF23784A),
    onSecondary = Color(0xFFFFF8E8),
    secondaryContainer = Color(0xFF143824),
    onSecondaryContainer = Color(0xFFA6F2C4),
    tertiary = Color(0xFFAA303B),
    onTertiary = Color(0xFFFFF5F5),
    background = Color(0xFF0D0806),
    onBackground = Color(0xFFF6ECD8),
    surface = Color(0xFF18100C),
    onSurface = Color(0xFFF6ECD8),
    surfaceVariant = Color(0xFF281B14),
    onSurfaceVariant = Color(0xFFCBBBA2),
    outline = Color(0x66D4A33B),
)

@Composable
fun WesternPokerLANTheme(
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = SaloonDarkColorScheme,
        typography = Typography,
        content = content,
    )
}
