package com.salicinema.app.ui.components

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.salicinema.app.ui.theme.SaliBlack
import com.salicinema.app.ui.theme.SaliGreen

@Composable
private fun skeletonBrush(): Brush {
    val transition = rememberInfiniteTransition(label = "skeleton")
    val glow by transition.animateFloat(
        initialValue = 0.18f,
        targetValue = 0.42f,
        animationSpec = infiniteRepeatable(
            animation = tween(850),
            repeatMode = RepeatMode.Reverse
        ),
        label = "skeletonGlow"
    )
    return Brush.linearGradient(
        listOf(
            Color.White.copy(alpha = 0.06f),
            Color.White.copy(alpha = glow * 0.4f),
            Color.White.copy(alpha = 0.07f)
        )
    )
}

@Composable
fun SkeletonBlock(
    modifier: Modifier,
    radius: Dp = 18.dp
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(radius))
            .background(skeletonBrush())
    )
}

@Composable
fun HomeLoadingSkeleton() {
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(SaliBlack),
        contentPadding = PaddingValues(bottom = 32.dp)
    ) {
        item {
            Column(
                Modifier
                    .statusBarsPadding()
                    .padding(horizontal = 18.dp, vertical = 18.dp)
            ) {
                Row {
                    SkeletonBlock(Modifier.size(42.dp), 14.dp)
                    Spacer(Modifier.width(11.dp))
                    Column {
                        SkeletonBlock(Modifier.width(126.dp).height(15.dp), 8.dp)
                        Spacer(Modifier.height(7.dp))
                        SkeletonBlock(Modifier.width(176.dp).height(10.dp), 6.dp)
                    }
                }
                Spacer(Modifier.height(22.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                    repeat(4) { SkeletonBlock(Modifier.width(72.dp).height(34.dp), 20.dp) }
                }
            }
            SkeletonBlock(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .height(430.dp),
                30.dp
            )
        }
        item {
            SkeletonShelf()
            SkeletonShelf()
        }
    }
}

@Composable
private fun SkeletonShelf() {
    Column(Modifier.padding(top = 27.dp)) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp)
        ) {
            SkeletonBlock(Modifier.width(150.dp).height(20.dp), 9.dp)
        }
        Spacer(Modifier.height(13.dp))
        LazyRow(
            contentPadding = PaddingValues(horizontal = 18.dp),
            horizontalArrangement = Arrangement.spacedBy(11.dp)
        ) {
            items(4) {
                SkeletonBlock(Modifier.width(138.dp).height(214.dp), 23.dp)
            }
        }
    }
}

@Composable
fun DetailLoadingSkeleton() {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(SaliBlack)
    ) {
        SkeletonBlock(Modifier.fillMaxWidth().height(470.dp), 0.dp)
        SkeletonBlock(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .height(252.dp),
            30.dp
        )
        Spacer(Modifier.height(28.dp))
        Row(
            Modifier.padding(horizontal = 17.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            SkeletonBlock(Modifier.size(8.dp), 8.dp)
            SkeletonBlock(Modifier.width(145.dp).height(20.dp), 10.dp)
        }
    }
}

@Composable
fun SeasonLoadingSkeleton() {
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(SaliBlack),
        contentPadding = PaddingValues(bottom = 32.dp)
    ) {
        item {
            SkeletonBlock(Modifier.fillMaxWidth().height(300.dp), 0.dp)
            Column(Modifier.padding(horizontal = 18.dp, vertical = 18.dp)) {
                SkeletonBlock(Modifier.width(170.dp).height(38.dp), 12.dp)
                Spacer(Modifier.height(20.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    repeat(4) { SkeletonBlock(Modifier.width(72.dp).height(46.dp), 24.dp) }
                }
            }
        }
        items(4) {
            SkeletonBlock(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 18.dp, vertical = 6.dp)
                    .height(146.dp),
                22.dp
            )
        }
    }
}

@Composable
fun SearchLoadingSkeleton() {
    Column(Modifier.fillMaxSize()) {
        Spacer(Modifier.height(18.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            repeat(2) { SkeletonBlock(Modifier.weight(1f).height(245.dp), 24.dp) }
        }
        Spacer(Modifier.height(18.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            repeat(2) { SkeletonBlock(Modifier.weight(1f).height(245.dp), 24.dp) }
        }
    }
}
