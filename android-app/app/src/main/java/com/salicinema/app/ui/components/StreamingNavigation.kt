package com.salicinema.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.outlined.BookmarkBorder
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun StreamingNavigation(route: String, onNavigate: (String) -> Unit) {
    Row(Modifier.fillMaxWidth().background(Color(0xFF121212)).navigationBarsPadding().heightIn(min = 64.dp),
        verticalAlignment = Alignment.CenterVertically) {
        listOf("home" to "Ana Sayfa", "library" to "Listem", "search" to "Ara", "settings" to "Profil").forEach { (target, label) ->
            val selected = route == target
            Column(Modifier.weight(1f).selectable(selected, role = Role.Tab, onClick = { onNavigate(target) })
                .padding(vertical = 8.dp).heightIn(min = 48.dp), horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(5.dp, Alignment.CenterVertically)) {
                val icon = when(target) {
                    "home" -> if(selected) Icons.Filled.Home else Icons.Outlined.Home
                    "library" -> Icons.Outlined.BookmarkBorder
                    "search" -> Icons.Outlined.Search
                    else -> Icons.Outlined.Person
                }
                Icon(icon, contentDescription = null, tint = if(selected) Color.White else Color(0xFFB3B3B3),
                    modifier = Modifier.size(25.dp).then(if(target == "settings") Modifier.background(Color(0xFFB6573C), RoundedCornerShape(3.dp)) else Modifier))
                Text(label, fontSize = 11.sp, color = if(selected) Color.White else Color(0xFFB3B3B3), fontWeight = if(selected) FontWeight.Bold else FontWeight.Normal)
            }
        }
    }
}
