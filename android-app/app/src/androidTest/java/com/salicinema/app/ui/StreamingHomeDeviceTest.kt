package com.salicinema.app.ui

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import com.salicinema.app.data.*
import com.salicinema.app.ui.components.StreamingNavigation
import com.salicinema.app.ui.screens.StreamingHomeContent
import com.salicinema.app.ui.theme.SaliCinemaTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import java.io.File

class StreamingHomeDeviceTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private var opened = 0
    private var played = 0
    private var destination = "home"

    private fun render(width: Int = 390) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        fun artwork(name: String): String {
            val target = File(instrumentation.targetContext.cacheDir, name)
            instrumentation.context.assets.open("streaming/$name").use { input -> target.outputStream().use { input.copyTo(it) } }
            return target.toURI().toString()
        }
        val film = CatalogItem(id = 157336, title = "Yıldızlararası", type = "movie", year = 2014,
            posterUrl = artwork("interstellar.jpg"), backdropUrl = artwork("hero.jpg"))
        val show = CatalogItem(id = 1399, title = "Örnek dizi", type = "tv", posterUrl = film.posterUrl, backdropUrl = film.backdropUrl)
        val dune = CatalogItem(id = 438631, title = "Dune", posterUrl = artwork("dune.jpg"))
        val catalog = HomeResponse(ok = true, hero = film, rows = listOf(CatalogRow("popular", "Popüler yapımlar", "poster", listOf(film, show, dune))))
        rule.setContent {
            var watchlist by remember { mutableStateOf(emptySet<String>()) }
            var route by remember { mutableStateOf("home") }
            SaliCinemaTheme {
                Box(Modifier.width(width.dp).fillMaxHeight()) {
                    Scaffold(containerColor = Color.Black, bottomBar = { StreamingNavigation(route) { route = it; destination = it } }) { padding ->
                        Box(Modifier.padding(padding)) {
                            StreamingHomeContent(catalog, emptyList(), watchlist,
                                { opened = it.id }, { played = it.id }, {}, {},
                                { item -> val key = "tmdb-${item.type}-${item.id}"; watchlist = if(key in watchlist) watchlist - key else watchlist + key },
                                { destination = "search" }, { destination = "settings" })
                        }
                    }
                }
            }
        }
    }

    @Test fun filtersAndHeroActionsUseTheSelectedCatalogItem() {
        render()
        rule.onNodeWithTag("featured-play").performClick()
        rule.runOnIdle { assertEquals(157336, played) }
        rule.onNodeWithTag("featured-title").performClick()
        rule.runOnIdle { assertEquals(157336, opened) }
        rule.onNodeWithText("Diziler").performClick()
        rule.onNodeWithTag("featured-title").assertTextEquals("Örnek dizi")
        rule.onNodeWithTag("featured-play").performClick()
        rule.runOnIdle { assertEquals(1399, played) }
        rule.onNodeWithText("Filmler").performClick()
        rule.onNodeWithTag("featured-title").assertTextEquals("Yıldızlararası")
    }

    @Test fun watchlistCanBeAddedAndRemovedWithoutOpeningTheFilm() {
        render(320)
        rule.onNodeWithTag("featured-watchlist").performClick()
        rule.onNodeWithContentDescription("Listemde", useUnmergedTree = true).assertExists()
        rule.onNodeWithTag("featured-watchlist").performClick()
        rule.onNodeWithContentDescription("Listeme ekle", useUnmergedTree = true).assertExists()
        rule.runOnIdle { assertEquals(0, played); assertEquals(0, opened) }
    }

    @Test fun bottomNavigationAndCompactLayoutRemainUsable() {
        render(320)
        rule.onNode(hasText("Ara") and hasClickAction()).performClick()
        rule.runOnIdle { assertEquals("search", destination) }
        rule.onNode(hasText("Profil") and hasClickAction()).performClick()
        rule.runOnIdle { assertEquals("settings", destination) }
        rule.onNode(hasText("Ana Sayfa") and hasClickAction()).performClick()
        rule.runOnIdle { assertEquals("home", destination) }
        rule.onNodeWithTag("featured-play").assertIsDisplayed()
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val output = InstrumentationRegistry.getArguments().getString("additionalTestOutputDir")
            ?.let { File(it).apply { mkdirs() } } ?: context.getExternalFilesDir(null)
        val file = File(output, "streaming-home-320.png")
        file.outputStream().use { rule.onRoot().captureToImage().asAndroidBitmap().compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
