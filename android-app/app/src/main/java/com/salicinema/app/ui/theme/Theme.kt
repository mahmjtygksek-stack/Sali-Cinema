package com.salicinema.app.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

val SaliBlack = Color(0xFF080808)
val SaliSurface = Color(0xFF202020)
val SaliSurfaceRaised = Color(0xFF292929)
val SaliWhite = Color(0xFFFFFFFF)
val SaliMuted = Color(0xFFB3B3B3)
val SaliAccent = Color(0xFFE50914)
// Compatibility names used by existing source, season and settings controls.
val SaliGreen = SaliAccent
val SaliBlue = Color(0xFFFFFFFF)
val SaliViolet = Color(0xFFB3B3B3)
val SaliRed = Color(0xFFFF7188)
val SaliGlass = Color(0xFF202020)
val SaliGlassSoft = Color(0xFF292929)
val SaliStroke = Color(0x33FFFFFF)

private val SaliColors = darkColorScheme(
    primary = Color.White,
    onPrimary = Color.Black,
    secondary = SaliBlue,
    onSecondary = Color(0xFF120D1C),
    tertiary = SaliViolet,
    background = SaliBlack,
    onBackground = SaliWhite,
    surface = SaliSurface,
    onSurface = SaliWhite,
    surfaceVariant = SaliSurfaceRaised,
    onSurfaceVariant = SaliMuted,
    outline = Color.White.copy(alpha = 0.20f),
    error = SaliRed
)

private val SaliShapes = Shapes(
    small = RoundedCornerShape(4.dp),
    medium = RoundedCornerShape(8.dp),
    large = RoundedCornerShape(16.dp)
)

private val SaliTypography = Typography(
    displayLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Black,
        fontSize = 40.sp,
        lineHeight = 42.sp,
        letterSpacing = (-0.8).sp
    ),
    headlineLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.ExtraBold,
        fontSize = 30.sp,
        lineHeight = 34.sp,
        letterSpacing = (-0.4).sp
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
        fontSize = 16.sp,
        lineHeight = 20.sp
    ),
    bodyLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 16.sp,
        lineHeight = 24.sp
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 21.sp
    ),
    labelLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 13.sp,
        lineHeight = 17.sp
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
