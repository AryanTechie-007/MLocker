package com.medialocker.app.ui.screens

import android.content.Intent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.medialocker.app.core.domain.EcosystemEngine
import com.medialocker.app.core.domain.FranchiseEngine
import com.medialocker.app.core.domain.MediaStatus
import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.core.domain.PortableCollectionFile
import com.medialocker.app.core.domain.PortableCollectionItem
import com.medialocker.app.core.domain.SavedFranchise
import com.medialocker.app.core.domain.SavedSmartCollectionRule
import com.medialocker.app.core.domain.ShareableExport
import com.medialocker.app.core.domain.SmartCollectionsEngine
import com.medialocker.app.core.domain.SmartFilterableItem
import com.medialocker.app.data.db.CollectionEntity
import com.medialocker.app.data.db.CollectionItemEntity
import com.medialocker.app.data.db.UserMediaEntity
import com.medialocker.app.data.search.MediaSearchResult
import com.medialocker.app.ui.theme.*

@Composable
fun SearchScreen(
    allMedia: List<UserMediaEntity>,
    results: List<MediaSearchResult>,
    searching: Boolean,
    onSearch: (String, MediaType?) -> Unit,
    onAddResult: (MediaSearchResult) -> Unit,
    onAddManual: (MediaType, String, MediaStatus, Int?, Int?) -> Unit,
    onOpenMedia: (String) -> Unit,
) {
    var query by remember { mutableStateOf("") }
    var selectedType by remember { mutableStateOf<MediaType?>(null) }
    var showManualDialog by remember { mutableStateOf(false) }

    val existingByExt = remember(allMedia) {
        allMedia.mapNotNull { m ->
            if (!m.externalId.isNullOrBlank()) ("${m.mediaType}|${m.externalId}" to m.id) else null
        }.toMap()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MLockerAppearance.screenBg(MLockerColors.BgMain))
            .padding(14.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Search movies, anime, manga, games, books…", color = MLockerColors.TextMuted, fontSize = 13.sp) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { onSearch(query, selectedType) }),
                modifier = Modifier.weight(1f),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = MLockerColors.BgInput,
                    unfocusedContainerColor = MLockerColors.BgInput,
                    focusedBorderColor = MLockerColors.Accent,
                    unfocusedBorderColor = MLockerColors.Divider,
                    focusedTextColor = MLockerColors.TextMain,
                    unfocusedTextColor = MLockerColors.TextMain,
                ),
            )
            Button(
                onClick = { onSearch(query, selectedType) },
                enabled = query.isNotBlank() && !searching,
                colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 14.dp),
            ) {
                Icon(Icons.Default.Search, contentDescription = "Search", tint = MLockerColors.AccentContrast)
            }
        }

        Spacer(Modifier.height(10.dp))

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            FilterChip(
                selected = selectedType == null,
                onClick = {
                    selectedType = null
                    if (query.isNotBlank()) onSearch(query, null)
                },
                label = { Text("All", fontSize = 12.sp) },
            )
            for (t in MediaType.entries) {
                FilterChip(
                    selected = selectedType == t,
                    onClick = {
                        selectedType = t
                        if (query.isNotBlank()) onSearch(query, t)
                    },
                    label = { Text(t.label, fontSize = 12.sp) },
                )
            }
        }

        Spacer(Modifier.height(8.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = if (searching) "Searching public catalogs…" else "${results.size} result(s)",
                color = MLockerColors.TextMuted,
                fontSize = 12.sp,
            )
            TextButton(onClick = { showManualDialog = true }) {
                Icon(Icons.Default.Add, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(4.dp))
                Text("Add unlisted title", color = MLockerColors.Accent, fontSize = 12.sp)
            }
        }

        if (searching) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = MLockerColors.Accent)
            }
        } else {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(bottom = 24.dp),
            ) {
                items(results, key = { "${it.mediaType.wire}|${it.externalSource}|${it.externalId}" }) { res ->
                    val existingId = existingByExt["${res.mediaType.wire}|${res.externalId}"]
                    SurfaceCard(
                        onClick = { if (existingId != null) onOpenMedia(existingId) },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            MediaPoster(
                                posterUrl = res.posterUrl,
                                title = res.title,
                                modifier = Modifier
                                    .width(62.dp)
                                    .aspectRatio(2f / 3f),
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = res.title,
                                    color = MLockerColors.TextMain,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = listOfNotNull(
                                        res.mediaType.label,
                                        res.year?.toString(),
                                        res.externalRating?.let { "★ $it" },
                                    ).joinToString(" · "),
                                    color = MLockerColors.TextSecondary,
                                    fontSize = 11.sp,
                                )
                                if (res.overview.isNotBlank()) {
                                    Spacer(Modifier.height(4.dp))
                                    Text(
                                        text = res.overview,
                                        color = MLockerColors.TextMuted,
                                        fontSize = 11.sp,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                            if (existingId != null) {
                                OutlinedButton(
                                    onClick = { onOpenMedia(existingId) },
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                ) {
                                    Text("Open", color = MLockerColors.StatusCompleted, fontSize = 11.sp)
                                }
                            } else {
                                Button(
                                    onClick = { onAddResult(res) },
                                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                ) {
                                    Text("Add", color = MLockerColors.AccentContrast, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showManualDialog) {
        ManualAddMediaDialog(
            initialType = selectedType ?: MediaType.MOVIE,
            onDismiss = { showManualDialog = false },
            onSave = { type, title, status, year, total ->
                onAddManual(type, title, status, year, total)
                showManualDialog = false
            },
        )
    }
}

@Composable
fun CollectionsScreen(
    collections: List<CollectionEntity>,
    collectionItems: List<CollectionItemEntity>,
    allMedia: List<UserMediaEntity>,
    onCreateCollection: (String, String?) -> Unit,
    onDeleteCollection: (String) -> Unit,
    onAddItem: (String, String) -> Unit,
    onRemoveItem: (String, String) -> Unit,
    onOpenMedia: (String) -> Unit,
    franchises: List<SavedFranchise> = emptyList(),
    onAddFranchise: (String) -> Unit = {},
    onDeleteFranchise: (String) -> Unit = {},
    onAddFranchiseEntry: (String, String, String) -> Unit = { _, _, _ -> },
    smartRules: List<SavedSmartCollectionRule> = emptyList(),
    onAddSmartRule: (SavedSmartCollectionRule) -> Unit = {},
    onDeleteSmartRule: (String) -> Unit = {},
) {
    var selectedCollectionId by remember { mutableStateOf<String?>(null) }
    var showCreateDialog by remember { mutableStateOf(false) }
    var showAddItemDialog by remember { mutableStateOf(false) }
    var collectionsSection by remember { mutableIntStateOf(0) } // 0=Collections, 1=Franchises, 2=Smart Rules
    var newFranchiseName by remember { mutableStateOf("") }
    var orderMode by remember { mutableStateOf("recommended") }
    val showFranchises = collectionsSection == 1

    val mediaById = remember(allMedia) { allMedia.associateBy { it.id } }
    val activeCollection = collections.firstOrNull { it.id == selectedCollectionId } ?: collections.firstOrNull()
    val members = remember(activeCollection, collectionItems, mediaById) {
        if (activeCollection == null) emptyList()
        else collectionItems.filter { it.collectionId == activeCollection.id }
            .mapNotNull { ci -> mediaById[ci.userMediaId] }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MLockerAppearance.screenBg(MLockerColors.BgMain)),
    ) {
        Column(modifier = Modifier.fillMaxSize().padding(14.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.horizontalScroll(rememberScrollState())) {
                    FilterChip(
                        selected = collectionsSection == 0,
                        onClick = { collectionsSection = 0 },
                        label = { Text("Lists (${collections.size})", fontSize = 11.sp) },
                    )
                    FilterChip(
                        selected = collectionsSection == 1,
                        onClick = { collectionsSection = 1 },
                        label = { Text("Franchises (${franchises.size})", fontSize = 11.sp) },
                    )
                    FilterChip(
                        selected = collectionsSection == 2,
                        onClick = { collectionsSection = 2 },
                        label = { Text("Smart (${smartRules.size})", fontSize = 11.sp) },
                    )
                }
                if (collectionsSection == 0) {
                    Button(
                        onClick = { showCreateDialog = true },
                        colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                    ) {
                        Icon(Icons.Default.Add, contentDescription = null, tint = MLockerColors.AccentContrast, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("New", color = MLockerColors.AccentContrast, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
            if (collectionsSection == 2) {
                var ruleName by remember { mutableStateOf("") }
                var ruleMode by remember { mutableStateOf("all") }
                var ruleType by remember { mutableStateOf("") }
                var ruleFavOnly by remember { mutableStateOf(false) }
                var ruleMinRepeat by remember { mutableStateOf("") }
                val filterable = remember(allMedia) {
                    allMedia.map { m ->
                        SmartFilterableItem(
                            id = m.id,
                            title = m.title,
                            mediaType = m.mediaType,
                            status = m.status,
                            year = m.year,
                            rating = m.rating,
                            isFavorite = m.isFavorite,
                            genres = EcosystemEngine.parseList(m.genres),
                            tags = EcosystemEngine.parseList(m.tags),
                            repeatCount = m.repeatCount,
                            hasProviderRef = false,
                            lastActivityAtMs = m.lastActivityAtMs ?: m.updatedAtMs,
                        )
                    }
                }
                val draftRule = SavedSmartCollectionRule(
                    id = "draft",
                    name = ruleName,
                    logicMode = ruleMode,
                    mediaTypes = if (ruleType.isNotEmpty()) listOf(ruleType) else emptyList(),
                    minRepeatCount = ruleMinRepeat.toIntOrNull(),
                    favoriteOnly = ruleFavOnly,
                )
                val previewMatches = remember(filterable, draftRule) {
                    SmartCollectionsEngine.apply(filterable, draftRule)
                }
                Spacer(Modifier.height(10.dp))
                SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("SMART RULE BUILDER", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                            Text("${previewMatches.size} live match(es)", color = MLockerColors.StatusCompleted, fontFamily = MonoFamily, fontSize = 11.sp)
                        }
                        OutlinedTextField(value = ruleName, onValueChange = { ruleName = it }, label = { Text("Rule name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
                            FilterChip(selected = ruleMode == "all", onClick = { ruleMode = "all" }, label = { Text("Match ALL (AND)", fontSize = 11.sp) })
                            FilterChip(selected = ruleMode == "any", onClick = { ruleMode = "any" }, label = { Text("Match ANY (OR)", fontSize = 11.sp) })
                            FilterChip(selected = ruleFavOnly, onClick = { ruleFavOnly = !ruleFavOnly }, label = { Text("Favs", fontSize = 11.sp) })
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
                            FilterChip(selected = ruleType.isEmpty(), onClick = { ruleType = "" }, label = { Text("All types", fontSize = 11.sp) })
                            for (t in MediaType.entries) {
                                FilterChip(selected = ruleType == t.wire, onClick = { ruleType = t.wire }, label = { Text(t.label, fontSize = 11.sp) })
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(value = ruleMinRepeat, onValueChange = { ruleMinRepeat = it }, label = { Text("Min rewatches") }, singleLine = true, modifier = Modifier.weight(1f))
                            Button(
                                enabled = ruleName.trim().isNotEmpty(),
                                onClick = {
                                    onAddSmartRule(draftRule.copy(name = ruleName.trim()))
                                    ruleName = ""
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                            ) { Text("Save", color = MLockerColors.AccentContrast, fontSize = 12.sp) }
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
                    items(smartRules, key = { it.id }) { sr ->
                        val count = SmartCollectionsEngine.apply(filterable, sr).size
                        SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                            Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(sr.name, color = MLockerColors.TextMain, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                                    Text("${if (sr.logicMode == "any") "OR" else "AND"} · $count match(es)", color = MLockerColors.Accent, fontFamily = MonoFamily, fontSize = 11.sp)
                                }
                                IconButton(onClick = { onDeleteSmartRule(sr.id) }) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Delete smart rule", tint = MLockerColors.TextMuted)
                                }
                            }
                        }
                    }
                }
            } else if (showFranchises) {
                val statusMap = remember(allMedia) { allMedia.associate { it.id to it.status } }
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = newFranchiseName,
                        onValueChange = { newFranchiseName = it },
                        label = { Text("New franchise universe") },
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                    Button(
                        enabled = newFranchiseName.trim().isNotEmpty(),
                        onClick = {
                            onAddFranchise(newFranchiseName.trim())
                            newFranchiseName = ""
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                    ) {
                        Icon(Icons.Default.Add, contentDescription = "Add", tint = MLockerColors.AccentContrast, modifier = Modifier.size(16.dp))
                    }
                }
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (m in listOf("recommended", "chronological", "release")) {
                        FilterChip(
                            selected = orderMode == m,
                            onClick = { orderMode = m },
                            label = { Text(m.replaceFirstChar { it.uppercase() }, fontSize = 11.sp) },
                        )
                    }
                }
                Spacer(Modifier.height(10.dp))
                LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.weight(1f)) {
                    items(franchises, key = { it.id }) { fr ->
                        var entryText by remember { mutableStateOf("") }
                        val prog = FranchiseEngine.computeProgress(fr.entries, statusMap)
                        val ordered = FranchiseEngine.sortEntries(fr.entries, orderMode)
                        SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(fr.name, color = MLockerColors.TextMain, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                                        Text(
                                            "${prog.completionPercent}% canon · ${prog.totalEntries} entries${prog.nextUnfinishedTitle?.let { " · Next: $it" } ?: ""}",
                                            color = MLockerColors.Accent,
                                            fontFamily = MonoFamily,
                                            fontSize = 10.sp,
                                        )
                                    }
                                    IconButton(onClick = { onDeleteFranchise(fr.id) }) {
                                        Icon(Icons.Default.DeleteOutline, contentDescription = "Delete franchise", tint = MLockerColors.TextMuted)
                                    }
                                }
                                ordered.forEachIndexed { idx, e ->
                                    Text(
                                        "${idx + 1}. ${e.title} (${e.relationType.replace('_', ' ')})",
                                        color = MLockerColors.TextSecondary,
                                        fontSize = 12.sp,
                                    )
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    OutlinedTextField(
                                        value = entryText,
                                        onValueChange = { entryText = it },
                                        label = { Text("Add entry") },
                                        singleLine = true,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Button(
                                        enabled = entryText.trim().isNotEmpty(),
                                        onClick = {
                                            onAddFranchiseEntry(fr.id, entryText.trim(), "sequel")
                                            entryText = ""
                                        },
                                        colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                                    ) {
                                        Text("Add", color = MLockerColors.AccentContrast, fontSize = 11.sp)
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                Text("Collections", color = MLockerColors.TextMain, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                Button(
                    onClick = { showCreateDialog = true },
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                ) {
                    Icon(Icons.Default.Add, contentDescription = null, tint = MLockerColors.AccentContrast, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("New List", color = MLockerColors.AccentContrast, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }
            }

            Spacer(Modifier.height(10.dp))

            if (collections.isEmpty()) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text("No collections yet. Tap New List to create one.", color = MLockerColors.TextSecondary)
                }
            } else {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    for (col in collections) {
                        val isSel = activeCollection?.id == col.id
                        val count = collectionItems.count { it.collectionId == col.id }
                        Surface(
                            onClick = { selectedCollectionId = col.id },
                            shape = RoundedCornerShape(8.dp),
                            color = if (isSel) MLockerColors.AccentSoft else MLockerColors.BgSubtle,
                            border = BorderStroke(1.dp, if (isSel) MLockerColors.AccentBorder else MLockerColors.BorderSubtle),
                        ) {
                            Text(
                                text = "${col.name} ($count)",
                                color = if (isSel) MLockerColors.Accent else MLockerColors.TextMain,
                                fontSize = 13.sp,
                                fontWeight = if (isSel) FontWeight.SemiBold else FontWeight.Medium,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            )
                        }
                    }
                }

                if (activeCollection != null) {
                    Spacer(Modifier.height(14.dp))
                    SurfaceCard(modifier = Modifier.fillMaxWidth()) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(activeCollection.name, color = MLockerColors.TextMain, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                                activeCollection.description?.let {
                                    Text(it, color = MLockerColors.TextSecondary, fontSize = 12.sp)
                                }
                            }
                            val ctx = LocalContext.current
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                IconButton(onClick = {
                                    val payload = ShareableExport.encodeCollection(
                                        PortableCollectionFile(
                                            name = activeCollection.name,
                                            description = activeCollection.description,
                                            items = members.mapIndexed { idx, m ->
                                                PortableCollectionItem(
                                                    order = idx,
                                                    title = m.title,
                                                    mediaType = m.mediaType,
                                                    year = m.year,
                                                    rating = m.rating,
                                                    status = m.status,
                                                )
                                            },
                                        )
                                    )
                                    val shareIntent = Intent(Intent.ACTION_SEND).apply {
                                        type = "application/json"
                                        putExtra(Intent.EXTRA_SUBJECT, "${activeCollection.name}.mlcollection.json")
                                        putExtra(Intent.EXTRA_TEXT, payload)
                                    }
                                    ctx.startActivity(Intent.createChooser(shareIntent, "Share ${activeCollection.name}"))
                                }) {
                                    Icon(Icons.Default.Share, contentDescription = "Share collection", tint = MLockerColors.Accent)
                                }
                                IconButton(onClick = { showAddItemDialog = true }) {
                                    Icon(Icons.Default.PlaylistAdd, contentDescription = "Add title", tint = MLockerColors.Accent)
                                }
                                IconButton(onClick = { onDeleteCollection(activeCollection.id) }) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Delete list", tint = MLockerColors.StatusDropped)
                                }
                            }
                        }
                    }

                    Spacer(Modifier.height(10.dp))
                    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(members, key = { it.id }) { m ->
                            SurfaceCard(onClick = { onOpenMedia(m.id) }, modifier = Modifier.fillMaxWidth()) {
                                Row(
                                    modifier = Modifier.padding(10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    MediaPoster(m.posterUrl, m.title, Modifier.width(44.dp).aspectRatio(2f / 3f))
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(m.title, color = MLockerColors.TextMain, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                                        Text("${MediaType.fromWire(m.mediaType).label} · ${formatProgressText(m)}", color = MLockerColors.TextSecondary, fontSize = 11.sp)
                                    }
                                    IconButton(onClick = { onRemoveItem(activeCollection.id, m.id) }) {
                                        Icon(Icons.Default.Close, contentDescription = "Remove", tint = MLockerColors.TextMuted, modifier = Modifier.size(18.dp))
                                    }
                                }
                            }
                        }
                    }
                }
            }
            }
        }
    }

    if (showCreateDialog) {
        var name by remember { mutableStateOf("") }
        var desc by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showCreateDialog = false },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Create Collection", color = MLockerColors.TextMain) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = desc, onValueChange = { desc = it }, label = { Text("Description (optional)") }, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(
                    enabled = name.trim().isNotEmpty(),
                    onClick = {
                        onCreateCollection(name, desc.ifBlank { null })
                        showCreateDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                ) {
                    Text("Create", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = { TextButton(onClick = { showCreateDialog = false }) { Text("Cancel") } },
        )
    }

    if (showAddItemDialog && activeCollection != null) {
        val currentIds = members.map { it.id }.toSet()
        val available = allMedia.filterNot { it.id in currentIds }
        AlertDialog(
            onDismissRequest = { showAddItemDialog = false },
            containerColor = MLockerColors.BgElevated,
            title = { Text("Add to ${activeCollection.name}", color = MLockerColors.TextMain) },
            text = {
                LazyColumn(modifier = Modifier.heightIn(max = 320.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (available.isEmpty()) {
                        item { Text("Every title in your library is already in this list.", color = MLockerColors.TextSecondary) }
                    } else {
                        items(available, key = { it.id }) { m ->
                            SurfaceCard(
                                onClick = {
                                    onAddItem(activeCollection.id, m.id)
                                    showAddItemDialog = false
                                },
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(
                                    text = "${m.title} (${MediaType.fromWire(m.mediaType).label})",
                                    color = MLockerColors.TextMain,
                                    fontSize = 13.sp,
                                    modifier = Modifier.padding(10.dp),
                                )
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { showAddItemDialog = false }) { Text("Close") } },
        )
    }
}
