package com.salicinema.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Person
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.salicinema.app.data.MediaDetail
import com.salicinema.app.ui.LoadState
import com.salicinema.app.ui.MainViewModel
import com.salicinema.app.ui.screens.DetailScreen
import com.salicinema.app.ui.screens.HomeScreen
import com.salicinema.app.ui.screens.PlayerScreen
import com.salicinema.app.ui.screens.SearchScreen
import com.salicinema.app.ui.screens.SeasonScreen
import com.salicinema.app.ui.screens.SettingsScreen
import com.salicinema.app.ui.screens.SourceScreen
import com.salicinema.app.ui.theme.SaliBlack
import com.salicinema.app.ui.theme.SaliBlue
import com.salicinema.app.ui.theme.SaliCinemaTheme
import com.salicinema.app.ui.theme.SaliMuted
import com.salicinema.app.ui.theme.SaliGreen
import com.salicinema.app.ui.theme.SaliGlass
import com.salicinema.app.ui.theme.SaliStroke

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            SaliCinemaTheme { SaliCinemaApp() }
        }
    }
}

@Composable
private fun SaliCinemaApp(viewModel: MainViewModel = viewModel()) {
    val navController = rememberNavController()
    val backStack by navController.currentBackStackEntryAsState()
    val route = backStack?.destination?.route.orEmpty()
    val rootRoutes = setOf("home", "search", "settings")
    val showRail = route in rootRoutes

    Scaffold(
        modifier = Modifier.fillMaxSize().background(SaliBlack),
        containerColor = SaliBlack,
        bottomBar = {
            if (showRail) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(
                            Brush.verticalGradient(
                                listOf(Color.Transparent, SaliBlack.copy(alpha = 0.94f))
                            )
                        )
                        .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 10.dp)
                ) {
                    NavigationBar(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(64.dp)
                            .clip(RoundedCornerShape(24.dp))
                            .border(1.dp, SaliStroke, RoundedCornerShape(24.dp)),
                        containerColor = SaliGlass,
                        tonalElevation = 0.dp
                    ) {
                        val navColors = NavigationBarItemDefaults.colors(
                            selectedIconColor = SaliGreen,
                            selectedTextColor = SaliGreen,
                            indicatorColor = SaliGreen.copy(alpha = 0.16f),
                            unselectedIconColor = SaliMuted,
                            unselectedTextColor = SaliMuted
                        )
                        NavigationBarItem(
                            selected = route == "home",
                            onClick = { navController.navigate("home") { popUpTo("home"); launchSingleTop = true } },
                            icon = { Icon(if (route == "home") Icons.Filled.Home else Icons.Outlined.Home, contentDescription = "Ana sayfa") },
                            label = { Text("Ana Sayfa", fontSize = 11.sp) },
                            colors = navColors,
                            alwaysShowLabel = false
                        )
                        NavigationBarItem(
                            selected = route == "search",
                            onClick = { navController.navigate("search") { launchSingleTop = true } },
                            icon = { Icon(if (route == "search") Icons.Filled.Search else Icons.Outlined.Search, contentDescription = "Ara") },
                            label = { Text("Ara", fontSize = 11.sp) },
                            colors = navColors,
                            alwaysShowLabel = false
                        )
                        NavigationBarItem(
                            selected = route == "settings",
                            onClick = { navController.navigate("settings") { launchSingleTop = true } },
                            icon = { Icon(if (route == "settings") Icons.Filled.Person else Icons.Outlined.Person, contentDescription = "Profil") },
                            label = { Text("Profil", fontSize = 11.sp) },
                            colors = navColors,
                            alwaysShowLabel = false
                        )
                    }
                }
            }
        }
    ) { contentPadding ->
        NavHost(
            navController = navController,
            startDestination = "home",
            modifier = Modifier.padding(contentPadding)
        ) {
            composable("home") {
                HomeScreen(
                    viewModel = viewModel,
                    onOpen = { item -> navController.navigate("detail/${item.type}/${item.id}") },
                    onResume = { saved ->
                        viewModel.resumeContinueWatching(
                            saved = saved,
                            onPlayer = { navController.navigate("player") },
                            onSourceFallback = { navController.navigate("source") }
                        )
                    }
                )
            }
            composable("search") {
                SearchScreen(viewModel) { item -> navController.navigate("detail/${item.type}/${item.id}") }
            }
            composable("settings") { SettingsScreen(viewModel) }
            composable(
                route = "detail/{type}/{id}",
                arguments = listOf(navArgument("type") { type = NavType.StringType }, navArgument("id") { type = NavType.IntType })
            ) { entry ->
                DetailScreen(
                    viewModel = viewModel,
                    type = entry.arguments?.getString("type") ?: "movie",
                    id = entry.arguments?.getInt("id") ?: 0,
                    onBack = { navController.popBackStack() },
                    onPlay = { detail ->
                        viewModel.openSource(detail)
                        navController.navigate("source")
                    },
                    onSeason = { detail, season ->
                        navController.navigate("season/${season.number}")
                    },
                    onOpenSimilar = { type, id -> navController.navigate("detail/$type/$id") }
                )
            }
            composable(
                route = "season/{number}",
                arguments = listOf(navArgument("number") { type = NavType.IntType })
            ) { entry ->
                val detailState by viewModel.detail.collectAsState()
                val item = (detailState as? LoadState.Ready<MediaDetail>)?.value
                val seasonNumber = entry.arguments?.getInt("number") ?: 1
                if (item != null) {
                    SeasonScreen(
                        viewModel = viewModel,
                        item = item,
                        seasonNumber = seasonNumber,
                        onBack = { navController.popBackStack() },
                        onEpisode = { episode ->
                            viewModel.openSource(item, seasonNumber, episode)
                            navController.navigate("source")
                        }
                    )
                }
            }
            composable("source") {
                SourceScreen(viewModel, onBack = { navController.popBackStack() }, onPlayer = { navController.navigate("player") })
            }
            composable("player") {
                val playback by viewModel.playback.collectAsState()
                PlayerScreen(
                    media = playback,
                    onProgress = { positionMs, durationMs ->
                        playback?.let { viewModel.savePlaybackProgress(it, positionMs, durationMs) }
                    },
                    onBack = {
                        viewModel.clearPlayback()
                        navController.popBackStack()
                    }
                )
            }
        }
    }
}
