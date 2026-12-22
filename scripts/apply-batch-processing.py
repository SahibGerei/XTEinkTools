from pathlib import Path
p=Path('app/src/main/java/com/xteink/tools/MainActivity.kt')
s=p.read_text()
def rep(old,new,count=1):
    global s
    n=s.count(old)
    if n!=count: raise SystemExit(f'Expected {count}, found {n}: {old[:100]!r}')
    s=s.replace(old,new)
rep('import kotlinx.coroutines.launch\n','import kotlinx.coroutines.launch\nimport kotlinx.coroutines.ensureActive\n')
rep('    var pendingSave by remember { mutableStateOf(false) }\n    val scope = rememberCoroutineScope()','''    var pendingSave by remember { mutableStateOf(false) }
    var batchUris by remember { mutableStateOf<List<Uri>>(emptyList()) }
    var batchInputFolder by remember { mutableStateOf<Uri?>(null) }
    var batchOutputFolder by remember { mutableStateOf<Uri?>(null) }
    var batchKind by remember { mutableStateOf("cbz") }
    var batchRunning by remember { mutableStateOf(false) }
    var batchLog by remember { mutableStateOf<List<String>>(emptyList()) }
    var batchJob by remember { mutableStateOf<kotlinx.coroutines.Job?>(null) }
    val scope = rememberCoroutineScope()

    val batchFilesPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isNotEmpty()) {
            uris.forEach { runCatching { activity.contentResolver.takePersistableUriPermission(it, Intent.FLAG_GRANT_READ_URI_PERMISSION) } }
            batchUris = uris.filter { XteinkConverter.displayName(activity, it).substringAfterLast('.', "").lowercase() in listOf("cbz", "cbr") }
            batchInputFolder = null
            batchLog = listOf("Выбрано архивов: ${batchUris.size}")
        }
    }
    val batchInputPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { tree ->
        if (tree != null) {
            runCatching { activity.contentResolver.takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
            batchInputFolder = tree
            batchUris = emptyList()
            batchLog = listOf("Выбрана папка источника")
        }
    }
    val batchOutputPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { tree ->
        if (tree != null) {
            runCatching { activity.contentResolver.takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) }
            batchOutputFolder = tree
        }
    }''')
rep('title = { Text(if (screen == "home") "XTEink Tools" else "Настройки конвертации") },\n                    navigationIcon = { if (screen == "settings") IconButton(onClick = { screen = "home" }) { Text("‹", style = MaterialTheme.typography.headlineMedium) } }','title = { Text(when (screen) { "home" -> "XTEink Tools"; "batch" -> "Пакетная конвертация"; else -> "Настройки конвертации" }) },\n                    navigationIcon = { if (screen != "home") IconButton(onClick = { if (!batchRunning) screen = "home" }) { Text("‹", style = MaterialTheme.typography.headlineMedium) } }')
rep('''                    item { Text("Файлы обрабатываются локально на устройстве. Целевой экран: 480 × 800.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }''','''                    item {
                        ElevatedCard(onClick = { screen = "batch"; batchLog = emptyList() }, modifier = Modifier.fillMaxWidth()) {
                            Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text("▤", style = MaterialTheme.typography.headlineLarge, color = MaterialTheme.colorScheme.primary)
                                Spacer(Modifier.width(14.dp))
                                Column {
                                    Text("Пакетная конвертация", fontWeight = FontWeight.Bold)
                                    Text("Обработка нескольких CBZ / CBR одним заданием", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                    item { Text("Файлы обрабатываются локально на устройстве. Целевой экран: 480 × 800.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }''')
rep('''            } else {
                LazyColumn(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    item {
                        Text(selected.title''','''            } else if (screen == "batch") {
                LazyColumn(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    item { Text("1. Исходные архивы", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }
                    item {
                        OutlinedCard(onClick = { if (!batchRunning) batchFilesPicker.launch(arrayOf("*/*")) }, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp)) { Text("Выбрать файлы CBZ / CBR", fontWeight = FontWeight.SemiBold); Text("Можно выбрать сразу несколько архивов", style = MaterialTheme.typography.bodySmall) }
                        }
                    }
                    item {
                        OutlinedCard(onClick = { if (!batchRunning) batchInputPicker.launch(null) }, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp)) { Text("Или выбрать папку с архивами", fontWeight = FontWeight.SemiBold); Text(batchInputFolder?.lastPathSegment ?: "Будут найдены CBZ и CBR в папке и подпапках", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        }
                    }
                    item { Text("Выбрано файлов: ${batchUris.size}${if (batchInputFolder != null) " · папка выбрана" else ""}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
                    item { Text("2. Папка назначения", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }
                    item {
                        OutlinedCard(onClick = { if (!batchRunning) batchOutputPicker.launch(batchOutputFolder) }, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp)) { Text("Выбрать папку назначения", fontWeight = FontWeight.SemiBold); Text(batchOutputFolder?.lastPathSegment ?: "Результаты будут помещены в подпапку XTEink", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        }
                    }
                    item { Text("3. Тип конвертации", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }
                    item { SettingDropdown("Режим", batchKind, listOf("CBZ / CBR", "Panel-by-Panel")) { batchKind = if (it == "CBZ / CBR") "cbz" else "panel" } }
                    item { SettingDropdown("Формат результата", mode, listOf("1-bit XTC", "2-bit XTCH")) { mode = it } }
                    item { SettingDropdown("Дизеринг", dither, listOf("Stucki", "Atkinson", "Floyd-Steinberg", "None")) { dither = it } }
                    if (batchKind == "cbz") item { SettingDropdown("Масштабирование", scale, listOf("Fit / white margins", "Fill / crop", "Stretch")) { scale = it } }
                    if (batchKind == "cbz") item { SettingDropdown("Развороты", split, listOf("Off", "RTL", "LTR", "Manhwa strip")) { split = it } }
                    item { SettingDropdown("Ориентация чтения", orientation, listOf("Portrait", "Landscape")) { orientation = it } }
                    if (orientation == "Landscape") {
                        item { Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(flipClockwise, { flipClockwise = it }); Text("Поворот по часовой стрелке") } }
                        item { Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(keepCoverPortrait, { keepCoverPortrait = it }); Text("Оставить обложку вертикальной") } }
                    }
                    if (batchKind == "panel") item { SettingDropdown("Направление чтения", panelOrder, listOf("Комикс (слева направо)", "Манга (справа налево)")) { panelOrder = it } }
                    item {
                        Button(enabled = !batchRunning && (batchUris.isNotEmpty() || batchInputFolder != null) && batchOutputFolder != null, onClick = {
                            batchJob = scope.launch {
                                batchRunning = true
                                batchLog = emptyList()
                                try {
                                    val inputs = withContext(Dispatchers.IO) {
                                        if (batchInputFolder == null) batchUris else collectBatchArchives(activity, batchInputFolder!!)
                                    }
                                    require(inputs.isNotEmpty()) { "В выбранном источнике не найдено CBZ/CBR" }
                                    val tool = if (batchKind == "panel") tools.first { it.kind == "panel" } else tools.first { it.kind == "cbz" }
                                    if (batchKind == "panel") {
                                        batchLog = batchLog + "Panel-by-Panel: детекция панелей и автоматическое увеличение текста включены."
                                    }
                                    var ok = 0
                                    var failed = 0
                                    inputs.forEachIndexed { index, uri ->
                                        kotlinx.coroutines.currentCoroutineContext().ensureActive()
                                        val name = XteinkConverter.displayName(activity, uri)
                                        batchLog = batchLog + "[${index + 1}/${inputs.size}] $name — обработка"
                                        val result = runCatching {
                                            withContext(Dispatchers.IO) { saveConverted(activity, batchOutputFolder!!, tool, listOf(uri), mode, dither, scale, split, panelOrder, orientation, flipClockwise, keepCoverPortrait, fps, url, 1f, 0f, 0f) }
                                        }
                                        if (result.isSuccess) { ok++; batchLog = batchLog + "✓ ${result.getOrNull() ?: name}" }
                                        else { failed++; batchLog = batchLog + "✕ $name: ${result.exceptionOrNull()?.message ?: "ошибка"}" }
                                    }
                                    batchLog = batchLog + "Готово: успешно $ok, ошибок $failed, всего ${inputs.size}."
                                } catch (e: kotlinx.coroutines.CancellationException) { batchLog = batchLog + "Обработка остановлена пользователем."; throw e }
                                catch (e: Exception) { batchLog = batchLog + "Ошибка задания: ${e.message}" }
                                finally { batchRunning = false; batchJob = null }
                            }
                        }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text(if (batchRunning) "Обработка…" else "Начать пакетную конвертацию") }
                    }
                    if (batchRunning) item { OutlinedButton(onClick = { batchJob?.cancel() }, modifier = Modifier.fillMaxWidth()) { Text("Остановить после текущего файла") } }
                    if (batchLog.isNotEmpty()) item { Text(batchLog.joinToString("\\n"), style = MaterialTheme.typography.bodySmall) }
                }
            } else {
                LazyColumn(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    item {
                        Text(selected.title''')
rep('private suspend fun saveConverted(','''private fun collectBatchArchives(activity: Activity, treeUri: Uri): List<Uri> {
    val root = DocumentFile.fromTreeUri(activity, treeUri) ?: error("Папка источника недоступна")
    val found = mutableListOf<Uri>()
    fun walk(dir: DocumentFile) {
        dir.listFiles().forEach { file ->
            if (file.isDirectory) walk(file)
            else if (file.name?.substringAfterLast('.', "")?.lowercase() in listOf("cbz", "cbr")) found.add(file.uri)
        }
    }
    walk(root)
    return found
}

private suspend fun saveConverted(''')
p.write_text(s)
