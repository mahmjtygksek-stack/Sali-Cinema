package com.salicinema.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.dp

val SaliBlack = Color(0xFF06070A)
val SaliSurface = Color(0xFF111319)
val SaliSurfaceRaised = Color(0xFF1A1D25)
val SaliWhite = Color(0xFFF7F8FC)
val SaliMuted = Color(0xFF9A9FAC)
val SaliGreen = Color(0xFF32E6A1)
val SaliBlue = Color(0xFF74D9B4)
val SaliViolet = Color(0xFF8CB8A8)
val SaliRed = Color(0xFFFF637F)
val SaliGlass = Color(0xE612151A)
val SaliGlassSoft = Color(0xB3181C21)
val SaliStroke = Color(0x24FFFFFF)

private val SaliColors = darkColorScheme(
    primary = SaliGreen,
    onPrimary = SaliBlack,
    secondary = SaliGreen,
    onSecondary = SaliBlack,
    tertiary = SaliMuted,
    background = SaliBlack,
    onBackground = SaliWhite,
    surface = SaliSurface,
    onSurface = SaliWhite,
    surfaceVariant = SaliSurfaceRaised,
    onSurfaceVariant = SaliMuted,
    outline = Color.White.copy(alpha = 0.18f),
    error = Color(0xFFFF6B77)
)

private val SaliShapes = Shapes(
    small = RoundedCornerShape(14.dp),
    medium = RoundedCornerShape(20.dp),
    large = RoundedCornerShape(28.dp)
)

private val SaliTypography = Typography(
    displayLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Black,
        fontSize = 42.sp,
        lineHeight = 44.sp
    ),
    headlineLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.ExtraBold,
        fontSize = 32.sp,
        lineHeight = 35.sp
    ),
    headlineMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 24.sp,
        lineHeight = 28.sp
    ),
    titleLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 20.sp,
        lineHeight = 24.sp
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 17.sp,
        lineHeight = 21.sp
    ),
    bodyLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 16.sp,
        lineHeight = 23.sp
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 20.sp
    ),
    labelLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 14.sp,
        lineHeight = 18.sp
    )
)

@Composable
fun SaliCinemaTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = SaliColors,
        typography = SaliTypography,
        shapes = SaliShapes,
        content = content
    )
}
