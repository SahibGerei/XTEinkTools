package com.xteink.tools

import android.util.Log
import android.app.Activity
import android.content.Intent
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.pdf.PdfRenderer
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.font.FontWeight
import androidx.documentfile.provider.DocumentFile
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color as ComposeColor
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import net.jpountz.lz4.LZ4Factory
import com.github.junrar.Junrar
import android.provider.OpenableColumns
import java.io.*
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import kotlin.math.max
import kotlin.math.min

@Volatile private var OUT_W = 480
@Volatile private var OUT_H = 800

class MainActivity : ComponentActivity() {
    var incomingComicUri by mutableStateOf<Uri?>(null)
        private set

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        incomingComicUri = comicUriFromIntent(intent)
        setContent { XteinkApp(this, incomingComicUri) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        incomingComicUri = comicUriFromIntent(intent)
    }

    override fun onDestroy() {
        XteinkConverter.closeDetector()
        super.onDestroy()
    }

    private fun comicUriFromIntent(source: Intent?): Uri? {
        if (source == null) return null
        return when (source.action) {
            Intent.ACTION_VIEW -> source.data
            Intent.ACTION_SEND -> source.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
                ?: source.clipData?.getItemAt(0)?.uri
            else -> null
        }
    }
}


private fun tr(value: String, language: String): String {
    if (language == "ru") return value
    val en = mapOf(
        "Что будем конвертировать?" to "What would you like to convert?", "Выберите тип исходного файла" to "Choose source file type",
        "Папка сохранения" to "Save folder", "Выберите место, где создать папку XTEink" to "Choose where to create the XTEink folder",
        "XTEink — доступ сохранён" to "XTEink — access granted", "Изменить" to "Change", "Пакетная конвертация" to "Batch conversion",
        "Обработка нескольких CBZ / CBR одним заданием" to "Process multiple CBZ / CBR files in one job",
        "Файлы обрабатываются локально на устройстве. Целевой экран:" to "Files are processed locally. Target screen:",
        "1. Исходные архивы" to "1. Source archives", "Выбрать файлы CBZ / CBR" to "Choose CBZ / CBR files",
        "Можно выбрать сразу несколько архивов" to "You can select multiple archives", "Или выбрать папку с архивами" to "Or choose a folder with archives",
        "Будут найдены CBZ и CBR в папке и подпапках" to "CBZ and CBR files in this folder and subfolders will be found",
        "2. Папка назначения" to "2. Destination folder", "Выбрать папку назначения" to "Choose destination folder",
        "Результаты будут помещены в подпапку XTEink" to "Results will be saved in the XTEink subfolder",
        "3. Тип конвертации" to "3. Conversion type", "Поворот по часовой стрелке" to "Rotate clockwise",
        "Оставить обложку вертикальной" to "Keep cover portrait", "Начать пакетную конвертацию" to "Start batch conversion",
        "Остановить после текущего файла" to "Stop after current file", "Обработка…" to "Processing…",
        "Настройки приложения" to "App settings", "Устройство" to "Device", "Язык" to "Language", "Тема" to "Theme",
        "Как в системе" to "System default", "Светлая" to "Light", "Тёмная" to "Dark", "Русский" to "Russian",
        "Английский" to "English", "Упрощённый китайский" to "Simplified Chinese", "Сохранить" to "Save",
        "Настройки конвертации" to "Conversion settings", "Предпросмотр результата" to "Output preview",
        "Источник не выбран" to "No source selected", "Для сжатия предпросмотр не требуется" to "Preview is not needed for compression",
        "Введите HTTPS-адрес ниже" to "Enter an HTTPS address below", "Сначала выберите исходный файл" to "Select a source file first",
        "Сбросить" to "Reset", "Сбросить положение" to "Reset position", "Масштабирование" to "Scaling",
        "Развороты" to "Spread splitting", "Ориентация чтения" to "Reading orientation", "Направление чтения" to "Reading direction",
        "Папка назначения: XTEink" to "Destination folder: XTEink", "Выберите место для папки XTEink" to "Choose a location for the XTEink folder",
        "Папка уже выбрана" to "Folder already selected", "Конвертировать и сохранить в XTEink" to "Convert and save to XTEink",
        "Конвертация…" to "Converting…", "Выберите формат исходного файла" to "Choose source file format",
        "Страницы:" to "Pages:", "Найденные панели:" to "Detected panels:", "Масштаб предпросмотра:" to "Preview zoom:",
        "Масштаб:" to "Zoom:", "FPS (например, 1.0)" to "FPS (for example, 1.0)", "HTTPS-адрес страницы" to "Page HTTPS URL",
        "Режим" to "Mode", "Формат результата" to "Output format", "Дизеринг" to "Dithering", "Ориентация чтения" to "Reading orientation",
        "Комикс (слева направо)" to "Comic (left to right)", "Манга (справа налево)" to "Manga (right to left)",
        "Выбрано файлов:" to "Files selected:", "папка выбрана" to "folder selected", "Выберите миниатюру, чтобы посмотреть страницу после конвертации." to "Select a thumbnail to preview the converted page.",
        "Предпросмотр с применёнными параметрами конвертации." to "Preview with the selected conversion settings.", "Конвертировать и сохранить в XTEink" to "Convert and save to XTEink", "Конвертация…" to "Converting…",
        "CBZ / CBR → XTC / XTCH" to "CBZ / CBR → XTC / XTCH", "Комиксы и манга из ZIP/CBZ и RAR/CBR; развороты, RTL/LTR, manhwa" to "Comics and manga from ZIP/CBZ and RAR/CBR; spreads, RTL/LTR, manhwa",
        "PDF → XTC / XTCH" to "PDF → XTC / XTCH", "Страницы PDF через системный PDF renderer" to "PDF pages using the system PDF renderer",
        "Изображения → XTC / XTCH / BMP" to "Images → XTC / XTCH / BMP", "Одиночные изображения и пакетная обработка" to "Single images and batch processing",
        "Видео → XTC / XTCH" to "Video → XTC / XTCH", "Извлечение кадров с заданным FPS" to "Extract frames at the specified FPS",
        "Веб-страницы → XTC / XTCH" to "Web pages → XTC / XTCH", "Снимок страницы по URL" to "Capture a page from a URL",
        "XTC / XTCH → XTCZ" to "XTC / XTCH → XTCZ", "Поблочное LZ4-сжатие в формате XTZ4" to "Block LZ4 compression in XTZ4 format",
        "Panel-by-panel · CBZ / CBR" to "Panel-by-panel · CBZ / CBR", "Автоматическое разделение страниц на панели и сборка книги" to "Automatically split pages into panels and build a book"
    )
    val zh = mapOf(
        "Что будем конвертировать?" to "要转换什么？", "Выберите тип исходного файла" to "选择源文件类型",
        "Папка сохранения" to "保存文件夹", "Выберите место, где создать папку XTEink" to "选择创建 XTEink 文件夹的位置",
        "XTEink — доступ сохранён" to "XTEink — 已获得访问权限", "Изменить" to "更改", "Пакетная конвертация" to "批量转换",
        "Обработка нескольких CBZ / CBR одним заданием" to "在一个任务中处理多个 CBZ / CBR 文件",
        "1. Исходные архивы" to "1. 源压缩包", "Выбрать файлы CBZ / CBR" to "选择 CBZ / CBR 文件",
        "Можно выбрать сразу несколько архивов" to "可以同时选择多个压缩包", "Или выбрать папку с архивами" to "或选择包含压缩包的文件夹",
        "Будут найдены CBZ и CBR в папке и подпапках" to "将搜索此文件夹及其子文件夹中的 CBZ 和 CBR 文件",
        "2. Папка назначения" to "2. 目标文件夹", "Выбрать папку назначения" to "选择目标文件夹",
        "Результаты будут помещены в подпапку XTEink" to "结果将保存到 XTEink 子文件夹",
        "3. Тип конвертации" to "3. 转换类型", "Поворот по часовой стрелке" to "顺时针旋转",
        "Оставить обложку вертикальной" to "封面保持纵向", "Начать пакетную конвертацию" to "开始批量转换",
        "Остановить после текущего файла" to "当前文件处理完成后停止", "Обработка…" to "处理中…",
        "Настройки приложения" to "应用设置", "Устройство" to "设备", "Язык" to "语言", "Тема" to "主题",
        "Как в системе" to "跟随系统", "Светлая" to "浅色", "Тёмная" to "深色", "Русский" to "俄语",
        "Английский" to "英语", "Упрощённый китайский" to "简体中文", "Сохранить" to "保存",
        "Настройки конвертации" to "转换设置", "Предпросмотр результата" to "输出预览", "Источник не выбран" to "未选择源文件",
        "Для сжатия предпросмотр не требуется" to "压缩无需预览", "Введите HTTPS-адрес ниже" to "请在下方输入 HTTPS 地址",
        "Сначала выберите исходный файл" to "请先选择源文件", "Сбросить" to "重置", "Сбросить положение" to "重置位置",
        "Масштабирование" to "缩放", "Развороты" to "跨页拆分", "Ориентация чтения" to "阅读方向", "Направление чтения" to "阅读顺序",
        "Папка назначения: XTEink" to "目标文件夹：XTEink", "Выберите место для папки XTEink" to "选择 XTEink 文件夹的位置",
        "Папка уже выбрана" to "文件夹已选择", "Конвертировать и сохранить в XTEink" to "转换并保存到 XTEink",
        "Конвертация…" to "转换中…", "Выберите формат исходного файла" to "选择源文件格式", "Страницы:" to "页面：",
        "Найденные панели:" to "检测到的分格：", "Масштаб предпросмотра:" to "预览缩放：", "Масштаб:" to "缩放：",
        "FPS (например, 1.0)" to "帧率（例如 1.0）", "HTTPS-адрес страницы" to "网页 HTTPS 地址",
        "Режим" to "模式", "Формат результата" to "输出格式", "Дизеринг" to "抖动算法", "Ориентация чтения" to "阅读方向",
        "Комикс (слева направо)" to "漫画（从左到右）", "Манга (справа налево)" to "日漫（从右到左）",
        "Выбрано файлов:" to "已选择文件：", "папка выбрана" to "已选择文件夹", "Выберите миниатюру, чтобы посмотреть страницу после конвертации." to "选择缩略图以预览转换后的页面。",
        "Предпросмотр с применёнными параметрами конвертации." to "按当前转换设置生成的预览。", "Конвертировать и сохранить в XTEink" to "转换并保存到 XTEink", "Конвертация…" to "转换中…",
        "CBZ / CBR → XTC / XTCH" to "CBZ / CBR → XTC / XTCH", "Комиксы и манга из ZIP/CBZ и RAR/CBR; развороты, RTL/LTR, manhwa" to "从 ZIP/CBZ 和 RAR/CBR 转换漫画；跨页、RTL/LTR、韩漫",
        "PDF → XTC / XTCH" to "PDF → XTC / XTCH", "Страницы PDF через системный PDF renderer" to "使用系统 PDF 渲染器处理 PDF 页面",
        "Изображения → XTC / XTCH / BMP" to "图像 → XTC / XTCH / BMP", "Одиночные изображения и пакетная обработка" to "单张图像和批量处理",
        "Видео → XTC / XTCH" to "视频 → XTC / XTCH", "Извлечение кадров с заданным FPS" to "按指定帧率提取画面",
        "Веб-страницы → XTC / XTCH" to "网页 → XTC / XTCH", "Снимок страницы по URL" to "根据 URL 截取网页",
        "XTC / XTCH → XTCZ" to "XTC / XTCH → XTCZ", "Поблочное LZ4-сжатие в формате XTZ4" to "以 XTZ4 格式进行分块 LZ4 压缩",
        "Panel-by-panel · CBZ / CBR" to "逐格阅读 · CBZ / CBR", "Автоматическое разделение страниц на панели и сборка книги" to "自动将页面拆分为分格并生成书籍"
    )
    return (if (language == "zh") zh else en)[value] ?: value
}

private data class Tool(val title: String, val detail: String, val kind: String)
private data class ComicGallery(val thumbnails: List<Bitmap>, val selectedPage: Bitmap?, val textZooms: List<Bitmap> = emptyList())
private val tools = listOf(
    Tool("CBZ / CBR → XTC / XTCH", "Комиксы и манга из ZIP/CBZ и RAR/CBR; развороты, RTL/LTR, manhwa", "cbz"),
    Tool("PDF → XTC / XTCH", "Страницы PDF через системный PDF renderer", "pdf"),
    Tool("Изображения → XTC / XTCH / BMP", "Одиночные изображения и пакетная обработка", "image"),
    Tool("Видео → XTC / XTCH", "Извлечение кадров с заданным FPS", "video"),
    Tool("Веб-страницы → XTC / XTCH", "Снимок страницы по URL", "web"),
    Tool("XTC / XTCH → XTCZ", "Поблочное LZ4-сжатие в формате XTZ4", "compress"),
    Tool("Panel-by-panel · CBZ / CBR", "Автоматическое разделение страниц на панели и сборка книги", "panel")
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun XteinkApp(activity: Activity, incomingComicUri: Uri?) {
    var selected by remember { mutableStateOf(tools.first()) }
    var mode by remember { mutableStateOf("1-bit XTC") }
    var dither by remember { mutableStateOf("Stucki") }
    var scale by remember { mutableStateOf("Fit / white margins") }
    var split by remember { mutableStateOf("Off") }
    var panelOrder by remember { mutableStateOf("Комикс (слева направо)") }
    var orientation by remember { mutableStateOf("Portrait") }
    var flipClockwise by remember { mutableStateOf(true) }
    var keepCoverPortrait by remember { mutableStateOf(true) }
    var fps by remember { mutableStateOf("1.0") }
    var url by remember { mutableStateOf("") }
    var status by remember { mutableStateOf("Выберите формат исходного файла") }
    var busy by remember { mutableStateOf(false) }
    var chosenUris by remember { mutableStateOf<List<Uri>>(emptyList()) }
    var screen by remember { mutableStateOf("home") }
    var preview by remember { mutableStateOf<Bitmap?>(null) }
    var comicThumbnails by remember { mutableStateOf<List<Bitmap>>(emptyList()) }
    var comicPageIndex by remember { mutableIntStateOf(0) }
    var panelThumbnails by remember { mutableStateOf<List<Bitmap>>(emptyList()) }
    var bubbleThumbnails by remember { mutableStateOf<List<Bitmap>>(emptyList()) }
    var panelIndex by remember { mutableIntStateOf(0) }
    var previewZoom by remember { mutableFloatStateOf(1f) }
    var previewPanX by remember { mutableFloatStateOf(0f) }
    var previewPanY by remember { mutableFloatStateOf(0f) }
    var imageZoom by remember { mutableFloatStateOf(1f) }
    var imagePanX by remember { mutableFloatStateOf(0f) }
    var imagePanY by remember { mutableFloatStateOf(0f) }
    var savedFolder by remember { mutableStateOf(activity.getSharedPreferences("xteink", Context.MODE_PRIVATE).getString("output_tree", null)?.let(Uri::parse)) }
    var pendingSave by remember { mutableStateOf(false) }
    var batchUris by remember { mutableStateOf<List<Uri>>(emptyList()) }
    var batchInputFolder by remember { mutableStateOf<Uri?>(null) }
    var batchOutputFolder by remember { mutableStateOf<Uri?>(null) }
    var batchKind by remember { mutableStateOf("cbz") }
    var batchRunning by remember { mutableStateOf(false) }
    var batchLog by remember { mutableStateOf<List<String>>(emptyList()) }
    var batchJob by remember { mutableStateOf<kotlinx.coroutines.Job?>(null) }
    val appPrefs = remember { activity.getSharedPreferences("xteink_app", Context.MODE_PRIVATE) }
    var device by remember { mutableStateOf(appPrefs.getString("device", "x4") ?: "x4") }
    var appLanguage by remember { mutableStateOf(appPrefs.getString("language", "ru") ?: "ru") }
    var themeMode by remember { mutableStateOf(appPrefs.getString("theme", "system") ?: "system") }
    val scope = rememberCoroutineScope()
    SideEffect {
        OUT_W = if (device == "x3") 528 else 480
        OUT_H = if (device == "x3") 792 else 800
    }
    LaunchedEffect(device, appLanguage, themeMode) {
        appPrefs.edit().putString("device", device).putString("language", appLanguage).putString("theme", themeMode).apply()
    }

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
    }

    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isNotEmpty()) {
            chosenUris = uris
            comicPageIndex = 0
            panelIndex = 0; previewZoom = 1f; previewPanX = 0f; previewPanY = 0f
            imageZoom = 1f; imagePanX = 0f; imagePanY = 0f
            screen = "settings"
            status = "Выбрано файлов: ${uris.size}"
        }
    }

    fun beginPick(tool: Tool) {
        selected = tool
        chosenUris = emptyList()
        comicPageIndex = 0
        panelIndex = 0; previewZoom = 1f; previewPanX = 0f; previewPanY = 0f
        imageZoom = 1f; imagePanX = 0f; imagePanY = 0f
        status = tool.detail
        if (tool.kind == "web") {
            screen = "settings"
        } else {
            val mime = when (tool.kind) {
                "pdf" -> arrayOf("application/pdf")
                "image" -> arrayOf("image/*")
                "video" -> arrayOf("video/*")
                "compress" -> arrayOf("application/octet-stream", "*/*")
                else -> arrayOf("*/*")
            }
            pick.launch(mime)
        }
    }

    val treePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { tree ->
        if (tree == null) pendingSave = false
        if (tree != null) {
            try {
                activity.contentResolver.takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                savedFolder = tree
                activity.getSharedPreferences("xteink", Context.MODE_PRIVATE).edit().putString("output_tree", tree.toString()).apply()
                status = "Папка XTEink выбрана."
                if (pendingSave) {
                    pendingSave = false
                    scope.launch {
                        busy = true
                        try {
                            val message = withContext(Dispatchers.IO) { saveConverted(activity, tree, selected, chosenUris, mode, dither, scale, split, panelOrder, orientation, flipClockwise, keepCoverPortrait, fps, url, imageZoom, imagePanX, imagePanY) }
                            status = message
                        } catch (e: Exception) {
                            logConversionError("Conversion failed after folder selection", e)
                            status = conversionErrorMessage(e)
                        } finally { busy = false }
                    }
                }
            } catch (e: Exception) { status = "Не удалось сохранить доступ к папке: ${e.message}" }
        }
    }

    fun saveToXteink() {
        if (busy) return
        if (savedFolder == null) { pendingSave = true; treePicker.launch(null) }
        else scope.launch {
            busy = true
            try {
                status = withContext(Dispatchers.IO) { saveConverted(activity, savedFolder!!, selected, chosenUris, mode, dither, scale, split, panelOrder, orientation, flipClockwise, keepCoverPortrait, fps, url, imageZoom, imagePanX, imagePanY) }
            } catch (e: Exception) {
                logConversionError("Conversion failed", e)
                status = conversionErrorMessage(e)
            } finally { busy = false }
        }
    }

    LaunchedEffect(incomingComicUri) {
        incomingComicUri?.let { uri ->
            selected = tools.first()
            chosenUris = listOf(uri)
            comicPageIndex = 0
            panelIndex = 0; previewZoom = 1f; previewPanX = 0f; previewPanY = 0f
            imageZoom = 1f; imagePanX = 0f; imagePanY = 0f
            screen = "settings"
            status = "Файл открыт. Настройте конвертацию и сохраните результат."
        }
    }

    LaunchedEffect(chosenUris.firstOrNull(), selected.kind, mode, dither, scale, split, panelOrder, orientation, flipClockwise, keepCoverPortrait, device, screen, comicPageIndex, panelIndex, imageZoom, imagePanX, imagePanY) {
        val uri = chosenUris.firstOrNull()
        comicThumbnails = emptyList()
        panelThumbnails = emptyList()
        bubbleThumbnails = emptyList()
        if (screen == "settings" && uri != null && selected.kind == "cbz") {
            preview = null
            val gallery = withContext(Dispatchers.IO) {
                runCatching { XteinkConverter.comicGallery(activity, uri, mode, dither, scale, split, comicPageIndex, orientation, flipClockwise, keepCoverPortrait) }.getOrNull()
            }
            comicThumbnails = gallery?.thumbnails.orEmpty()
            preview = gallery?.selectedPage
        } else if (screen == "settings" && uri != null && selected.kind == "panel") {
            preview = null
            status = "Распаковка архива и анализ панелей…"
            val gallery = withContext(Dispatchers.IO) {
                runCatching { XteinkConverter.panelGallery(activity, uri, mode, dither, panelOrder, panelIndex, orientation, flipClockwise, keepCoverPortrait) { message -> status = message } }.getOrNull()
            }
            panelThumbnails = gallery?.thumbnails.orEmpty()
            bubbleThumbnails = gallery?.textZooms.orEmpty()
            preview = gallery?.selectedPage
        } else if (screen == "settings" && uri != null && selected.kind != "web" && selected.kind != "compress") {
            preview = null
            preview = withContext(Dispatchers.IO) { runCatching { XteinkConverter.preview(activity, uri, selected.kind, mode, dither, scale, split, imageZoom, imagePanX, imagePanY) }.getOrNull() }
        } else preview = null
    }

    val useDark = themeMode == "dark" || (themeMode == "system" && androidx.compose.foundation.isSystemInDarkTheme())
    MaterialTheme(colorScheme = if (useDark) darkColorScheme() else lightColorScheme()) {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Text(when (screen) { "home" -> "XTEink Tools"; "batch" -> tr("Пакетная конвертация", appLanguage); "appSettings" -> tr("Настройки приложения", appLanguage); else -> tr("Настройки конвертации", appLanguage) }) },
                    navigationIcon = { if (screen != "home") IconButton(onClick = { if (!batchRunning) screen = "home" }) { Text(tr("‹", appLanguage), style = MaterialTheme.typography.headlineMedium) } },
                    actions = { if (screen == "home") IconButton(onClick = { screen = "appSettings" }) { Text("⚙") } }
                )
            }
        ) { pad ->
            if (screen == "home") {
                LazyColumn(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    item {
                        Text(tr("Что будем конвертировать?", appLanguage), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        Text(tr("Выберите тип исходного файла", appLanguage), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    items(tools.chunked(2)) { pair ->
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            pair.forEach { tool ->
                                ElevatedCard(onClick = { beginPick(tool) }, modifier = Modifier.weight(1f).heightIn(min = 132.dp)) {
                                    Column(Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text(when(tool.kind) { "cbz" -> "▤"; "pdf" -> "▧"; "image" -> "▣"; "video" -> "▶"; "web" -> "◎"; "compress" -> "◈"; else -> "▦" }, style = MaterialTheme.typography.headlineLarge, color = MaterialTheme.colorScheme.primary)
                                        Text(tr(tool.title, appLanguage), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                                        Text(tr(tool.detail, appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                }
                            }
                            if (pair.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                    item {
                        OutlinedCard(onClick = { treePicker.launch(savedFolder) }, modifier = Modifier.fillMaxWidth()) {
                            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(tr("Папка сохранения", appLanguage), fontWeight = FontWeight.SemiBold)
                                    Text(if (savedFolder == null) tr("Выберите место, где создать папку XTEink", appLanguage) else tr("XTEink — доступ сохранён", appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Text(tr("Изменить", appLanguage), color = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                    item {
                        ElevatedCard(onClick = { screen = "batch"; batchLog = emptyList() }, modifier = Modifier.fillMaxWidth()) {
                            Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text("▤", style = MaterialTheme.typography.headlineLarge, color = MaterialTheme.colorScheme.primary)
                                Spacer(Modifier.width(14.dp))
                                Column {
                                    Text(tr("Пакетная конвертация", appLanguage), fontWeight = FontWeight.Bold)
                                    Text(tr("Обработка нескольких CBZ / CBR одним заданием", appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                    item {
                        OutlinedCard(onClick = { screen = "appSettings" }, modifier = Modifier.fillMaxWidth()) {
                            Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text("⚙", style = MaterialTheme.typography.headlineLarge, color = MaterialTheme.colorScheme.primary)
                                Spacer(Modifier.width(14.dp))
                                Column {
                                    Text(tr("Настройки приложения", appLanguage), fontWeight = FontWeight.Bold)
                                    Text("${if (device == "x3") "Xteink X3 · 528 × 792" else if (device == "x4pro") "Xteink X4 Pro · 480 × 800" else "Xteink X4 · 480 × 800"} · ${when(appLanguage) { "ru" -> "Русский"; "zh" -> "简体中文"; else -> "English" }}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                    item { Text("${tr("Файлы обрабатываются локально на устройстве. Целевой экран:", appLanguage)} ${OUT_W} × ${OUT_H}.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
            } else if (screen == "appSettings") {
                LazyColumn(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    item { SettingDropdown(tr("Устройство", appLanguage), when(device) { "x3" -> "Xteink X3 · 528 × 792"; "x4pro" -> "Xteink X4 Pro · 480 × 800"; else -> "Xteink X4 · 480 × 800" }, listOf("Xteink X3 · 528 × 792", "Xteink X4 · 480 × 800", "Xteink X4 Pro · 480 × 800")) { device = when { it.startsWith("Xteink X3") -> "x3"; it.startsWith("Xteink X4 Pro") -> "x4pro"; else -> "x4" } } }
                    item { Text(tr("${OUT_W} × ${OUT_H} px", appLanguage), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
                    item { Divider() }
                    item { SettingDropdown(tr("Язык", appLanguage), when(appLanguage) { "ru" -> tr("Русский", appLanguage); "zh" -> "简体中文"; else -> "English" }, listOf("Русский", "English", "简体中文")) { appLanguage = when(it) { "Русский" -> "ru"; "简体中文" -> "zh"; else -> "en" } } }
                    item { Divider() }
                    item { SettingDropdown(tr("Тема", appLanguage), tr(when(themeMode) { "light" -> "Светлая"; "dark" -> "Тёмная"; else -> "Как в системе" }, appLanguage), listOf(tr("Как в системе", appLanguage), tr("Светлая", appLanguage), tr("Тёмная", appLanguage))) { themeMode = when(it) { tr("Светлая", appLanguage) -> "light"; tr("Тёмная", appLanguage) -> "dark"; else -> "system" } } }
                }
            } else if (screen == "batch") {
                LazyColumn(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    item { Text(tr("1. Исходные архивы", appLanguage), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }
                    item {
                        OutlinedCard(onClick = { if (!batchRunning) batchFilesPicker.launch(arrayOf("*/*")) }, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp)) { Text(tr("Выбрать файлы CBZ / CBR", appLanguage), fontWeight = FontWeight.SemiBold); Text(tr("Можно выбрать сразу несколько архивов", appLanguage), style = MaterialTheme.typography.bodySmall) }
                        }
                    }
                    item {
                        OutlinedCard(onClick = { if (!batchRunning) batchInputPicker.launch(null) }, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp)) { Text(tr("Или выбрать папку с архивами", appLanguage), fontWeight = FontWeight.SemiBold); Text(batchInputFolder?.lastPathSegment ?: tr("Будут найдены CBZ и CBR в папке и подпапках", appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        }
                    }
                    item { Text("${tr("Выбрано файлов:", appLanguage)} ${batchUris.size}${if (batchInputFolder != null) " · ${tr("папка выбрана", appLanguage)}" else ""}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
                    item { Text(tr("2. Папка назначения", appLanguage), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }
                    item {
                        OutlinedCard(onClick = { if (!batchRunning) batchOutputPicker.launch(batchOutputFolder) }, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp)) { Text(tr("Выбрать папку назначения", appLanguage), fontWeight = FontWeight.SemiBold); Text(batchOutputFolder?.lastPathSegment ?: tr("Результаты будут помещены в подпапку XTEink", appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        }
                    }
                    item { Text(tr("3. Тип конвертации", appLanguage), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }
                    item { SettingDropdown(tr("Режим", appLanguage), batchKind, listOf("CBZ / CBR", "Panel-by-Panel")) { batchKind = if (it == "CBZ / CBR") "cbz" else "panel" } }
                    item { SettingDropdown(tr("Формат результата", appLanguage), mode, listOf("1-bit XTC", "2-bit XTCH")) { mode = it } }
                    item { SettingDropdown(tr("Дизеринг", appLanguage), dither, listOf("Stucki", "Atkinson", "Floyd-Steinberg", "None")) { dither = it } }
                    if (batchKind == "cbz") item { SettingDropdown(tr("Масштабирование", appLanguage), scale, listOf("Fit / white margins", "Fill / crop", "Stretch")) { scale = it } }
                    if (batchKind == "cbz") item { SettingDropdown(tr("Развороты", appLanguage), split, listOf("Off", "RTL", "LTR", "Manhwa strip")) { split = it } }
                    item { SettingDropdown(tr("Ориентация чтения", appLanguage), orientation, listOf("Portrait", "Landscape")) { orientation = it } }
                    if (orientation == "Landscape") {
                        item { Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(flipClockwise, { flipClockwise = it }); Text(tr("Поворот по часовой стрелке", appLanguage)) } }
                        item { Row(verticalAlignment = Alignment.CenterVertically) { Checkbox(keepCoverPortrait, { keepCoverPortrait = it }); Text(tr("Оставить обложку вертикальной", appLanguage)) } }
                    }
                    if (batchKind == "panel") item { SettingDropdown(tr("Направление чтения", appLanguage), panelOrder, listOf("Комикс (слева направо)", "Манга (справа налево)")) { panelOrder = it } }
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
                                    var ok = 0
                                    var failed = 0
                                    inputs.forEachIndexed { index, uri ->
                                        kotlinx.coroutines.currentCoroutineContext().ensureActive()
                                        val name = XteinkConverter.displayName(activity, uri)
                                        batchLog = batchLog + "[${index + 1}/${inputs.size}] $name — обработка"
                                        val result = runCatching {
                                            withContext(Dispatchers.IO) { saveConverted(activity, batchOutputFolder!!, tool, listOf(uri), mode, dither, scale, split, panelOrder, orientation, flipClockwise, keepCoverPortrait, fps, url, 1f, 0f, 0f) }
                                        }
                                        if (result.isSuccess) { ok++; batchLog = batchLog + "✓ $name" }
                                        else {
                                            failed++
                                            val error = result.exceptionOrNull() ?: IllegalStateException("Неизвестная ошибка")
                                            logConversionError("Batch conversion failed for ${name}", error)
                                            batchLog = batchLog + "✕ $name: ${conversionErrorMessage(error)}"
                                        }
                                    }
                                    batchLog = batchLog + "Готово: успешно $ok, ошибок $failed, всего ${inputs.size}."
                                } catch (e: kotlinx.coroutines.CancellationException) { batchLog = batchLog + "Обработка остановлена пользователем."; throw e }
                                catch (e: Exception) { batchLog = batchLog + "Ошибка задания: ${e.message}" }
                                finally { batchRunning = false; batchJob = null }
                            }
                        }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text(if (batchRunning) tr("Обработка…", appLanguage) else tr("Начать пакетную конвертацию", appLanguage)) }
                    }
                    if (batchRunning) item { OutlinedButton(onClick = { batchJob?.cancel() }, modifier = Modifier.fillMaxWidth()) { Text(tr("Остановить после текущего файла", appLanguage)) } }
                    if (batchLog.isNotEmpty()) item { Text(batchLog.joinToString("\n"), style = MaterialTheme.typography.bodySmall) }
                }
            } else {
                LazyColumn(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    item {
                        Text(tr(selected.title, appLanguage), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        Text(chosenUris.firstOrNull()?.let { XteinkConverter.displayName(activity, it) } ?: "Источник не выбран", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    item {
                        ElevatedCard(modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(tr("Предпросмотр результата", appLanguage), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                                    Spacer(Modifier.weight(1f))
                                    Text(tr("${OUT_W} × ${OUT_H}", appLanguage), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Box(
                                    Modifier.fillMaxWidth().height(300.dp)
                                        .background(ComposeColor(0xFFE7E7E7), RoundedCornerShape(8.dp))
                                        .then(if (selected.kind == "image") Modifier.pointerInput(selected.kind) {
                                            detectTransformGestures { _, pan, zoomChange, _ ->
                                                imageZoom = (imageZoom * zoomChange).coerceIn(0.5f, 4f)
                                                val pxPerOutputPixel = 300f / OUT_H
                                                imagePanX = (imagePanX + pan.x / pxPerOutputPixel).coerceIn(-OUT_W.toFloat(), OUT_W.toFloat())
                                                imagePanY = (imagePanY + pan.y / pxPerOutputPixel).coerceIn(-OUT_H.toFloat(), OUT_H.toFloat())
                                            }
                                        } else if (selected.kind == "cbz" || selected.kind == "panel") Modifier.pointerInput(selected.kind) {
                                            detectTransformGestures { _, pan, zoomChange, _ ->
                                                previewZoom = (previewZoom * zoomChange).coerceIn(1f, 5f)
                                                previewPanX = (previewPanX + pan.x).coerceIn(-900f, 900f)
                                                previewPanY = (previewPanY + pan.y).coerceIn(-900f, 900f)
                                            }
                                        } else Modifier),
                                    contentAlignment = Alignment.Center
                                ) {
                                    when {
                                        preview != null -> Image(preview!!.asImageBitmap(), contentDescription = "Предпросмотр после конвертации", modifier = Modifier.fillMaxHeight().padding(8.dp).graphicsLayer(scaleX = if (selected.kind == "cbz" || selected.kind == "panel") previewZoom else 1f, scaleY = if (selected.kind == "cbz" || selected.kind == "panel") previewZoom else 1f, translationX = if (selected.kind == "cbz" || selected.kind == "panel") previewPanX else 0f, translationY = if (selected.kind == "cbz" || selected.kind == "panel") previewPanY else 0f), contentScale = androidx.compose.ui.layout.ContentScale.Fit)
                                        selected.kind == "compress" -> Text(tr("Для сжатия предпросмотр не требуется", appLanguage))
                                        selected.kind == "web" -> Text(tr("Введите HTTPS-адрес ниже", appLanguage))
                                        chosenUris.isEmpty() -> Text(tr("Сначала выберите исходный файл", appLanguage))
                                        else -> CircularProgressIndicator()
                                    }
                                }
                                if (selected.kind == "cbz" && comicThumbnails.isNotEmpty()) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(tr("Страницы: ${comicThumbnails.size}", appLanguage), style = MaterialTheme.typography.labelMedium)
                                        Spacer(Modifier.weight(1f))
                                        Text(tr("${comicPageIndex + 1} / ${comicThumbnails.size}", appLanguage), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                                    }
                                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        itemsIndexed(comicThumbnails) { index, thumbnail ->
                                            ElevatedCard(onClick = { comicPageIndex = index }, modifier = Modifier.width(72.dp).height(112.dp), colors = CardDefaults.elevatedCardColors(containerColor = if (index == comicPageIndex) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant)) {
                                                Image(thumbnail.asImageBitmap(), contentDescription = "Страница ${index + 1}", modifier = Modifier.fillMaxSize().padding(3.dp), contentScale = androidx.compose.ui.layout.ContentScale.Fit)
                                            }
                                        }
                                    }
                                }
                                if (selected.kind == "panel" && panelThumbnails.isNotEmpty()) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(tr("Найденные панели: ${panelThumbnails.size}", appLanguage), style = MaterialTheme.typography.labelMedium)
                                        Spacer(Modifier.weight(1f))
                                        Text(tr("${panelIndex + 1} / ${panelThumbnails.size}", appLanguage), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                                    }
                                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        itemsIndexed(panelThumbnails) { index, thumbnail ->
                                            ElevatedCard(onClick = { panelIndex = index; previewZoom = 1f; previewPanX = 0f; previewPanY = 0f }, modifier = Modifier.width(72.dp).height(112.dp), colors = CardDefaults.elevatedCardColors(containerColor = if (index == panelIndex) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant)) {
                                                Image(thumbnail.asImageBitmap(), contentDescription = "Панель ${index + 1}", modifier = Modifier.fillMaxSize().padding(3.dp), contentScale = androidx.compose.ui.layout.ContentScale.Fit)
                                            }
                                        }
                                    }
                                }
                                if (selected.kind == "panel" && bubbleThumbnails.isNotEmpty()) {
                                    Text("Увеличение мелкого текста", style = MaterialTheme.typography.labelMedium)
                                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        itemsIndexed(bubbleThumbnails) { index, thumbnail ->
                                            ElevatedCard(onClick = {
                                                preview = thumbnail
                                                previewZoom = 1f
                                                previewPanX = 0f
                                                previewPanY = 0f
                                            }, modifier = Modifier.width(72.dp).height(112.dp)) {
                                                Image(thumbnail.asImageBitmap(), contentDescription = "Увеличенный текст ${index + 1}",
                                                    modifier = Modifier.fillMaxSize().padding(3.dp),
                                                    contentScale = androidx.compose.ui.layout.ContentScale.Fit)
                                            }
                                        }
                                    }
                                }
                                if (selected.kind == "cbz" || selected.kind == "panel") {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(tr("Масштаб предпросмотра: ${(previewZoom * 100).toInt()}%", appLanguage), style = MaterialTheme.typography.bodySmall)
                                        Spacer(Modifier.weight(1f))
                                        TextButton(onClick = { previewZoom = 1f; previewPanX = 0f; previewPanY = 0f }) { Text(tr("Сбросить", appLanguage)) }
                                    }
                                    Text(tr("Увеличивайте двумя пальцами, перемещайте изображение одним пальцем. Масштаб не влияет на итоговый файл.", appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                if (selected.kind == "image") {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text(tr("Масштаб: ${(imageZoom * 100).toInt()}%", appLanguage), style = MaterialTheme.typography.bodySmall)
                                        Spacer(Modifier.weight(1f))
                                        TextButton(onClick = { imageZoom = 1f; imagePanX = 0f; imagePanY = 0f }) { Text(tr("Сбросить положение", appLanguage)) }
                                    }
                                    Text(tr("Перемещайте изображение одним пальцем и масштабируйте двумя.", appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                } else {
                                    Text(if (selected.kind == "cbz") tr("Выберите миниатюру, чтобы посмотреть страницу после конвертации.", appLanguage) else tr("Предпросмотр с применёнными параметрами конвертации.", appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                    if (selected.kind == "web") item { OutlinedTextField(url, { url = it }, label = { Text(tr("HTTPS-адрес страницы", appLanguage)) }, modifier = Modifier.fillMaxWidth()) }
                    item { SettingDropdown(tr("Формат результата", appLanguage), mode, listOf("1-bit XTC", "2-bit XTCH") + if (selected.kind == "image") listOf("1-bit BMP") else emptyList()) { mode = it } }
                    item { SettingDropdown(tr("Дизеринг", appLanguage), dither, listOf("Stucki", "Atkinson", "Floyd-Steinberg", "None")) { dither = it } }
                    if (selected.kind in listOf("cbz", "image")) item { SettingDropdown(tr("Масштабирование", appLanguage), scale, listOf("Fit / white margins", "Fill / crop", "Stretch")) { scale = it } }
                    if (selected.kind == "cbz") item { SettingDropdown(tr("Развороты", appLanguage), split, listOf("Off", "RTL", "LTR", "Manhwa strip")) { split = it; comicPageIndex = 0 } }
                    if (selected.kind in listOf("cbz", "panel")) item {
                        SettingDropdown(tr("Ориентация чтения", appLanguage), orientation, listOf("Portrait", "Landscape")) {
                            orientation = it; comicPageIndex = 0; panelIndex = 0
                        }
                        if (orientation == "Landscape") {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(checked = flipClockwise, onCheckedChange = { flipClockwise = it })
                                Text(tr("Поворот по часовой стрелке", appLanguage))
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(checked = keepCoverPortrait, onCheckedChange = { keepCoverPortrait = it })
                                Text(tr("Оставить обложку вертикальной", appLanguage))
                            }
                        }
                    }
                    if (selected.kind == "panel") item {
                        SettingDropdown(tr("Направление чтения", appLanguage), panelOrder, listOf("Комикс (слева направо)", "Манга (справа налево)")) { panelOrder = it }
                        Text(tr("Архив будет разобран постранично. Если разделители не найдены или разметка неоднозначна, страница сохранится целиком.", appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (selected.kind == "video") item { OutlinedTextField(fps, { fps = it }, label = { Text(tr("FPS (например, 1.0)", appLanguage)) }, modifier = Modifier.fillMaxWidth()) }
                    item {
                        OutlinedCard(onClick = { treePicker.launch(savedFolder) }, modifier = Modifier.fillMaxWidth()) {
                            Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(tr("Папка назначения: XTEink", appLanguage), fontWeight = FontWeight.SemiBold)
                                    Text(if (savedFolder == null) tr("Выберите место для папки XTEink", appLanguage) else tr("Папка уже выбрана", appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Text(tr("Изменить", appLanguage), color = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                    item {
                        Button(onClick = { saveToXteink() }, enabled = !busy && (chosenUris.isNotEmpty() || selected.kind == "web" && url.startsWith("https://")), modifier = Modifier.fillMaxWidth().height(52.dp)) {
                            Text(if (busy) tr("Конвертация…", appLanguage) else tr("Конвертировать и сохранить в XTEink", appLanguage))
                        }
                    }
                    item { Text(status, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
                }
            }
        }
    }
}

private fun collectBatchArchives(activity: Activity, treeUri: Uri): List<Uri> {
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

private fun conversionErrorMessage(error: Throwable): String {
    var cause = error
    val seen = HashSet<Throwable>()
    while (cause.cause != null && seen.add(cause)) cause = cause.cause!!
    return when (cause.javaClass.simpleName) {
        "BadRarArchiveException" -> "Архив CBR повреждён или имеет неподдерживаемый формат. Проверьте его через 7-Zip или скачайте заново."
        "ZipException" -> "Архив CBZ повреждён или не является корректным ZIP-файлом."
        "EOFException" -> "Файл неполный или повреждён: достигнут неожиданный конец данных."
        "BufferOverflowException" -> "Ошибка внутреннего буфера при формировании страницы. Сохраните журнал ошибки и сообщите разработчику."
        "OutOfMemoryError" -> "Недостаточно памяти для обработки файла. Попробуйте уменьшить размер исходных изображений или конвертировать архив меньшими частями."
        "SecurityException" -> "Нет разрешения на чтение исходного файла или запись результата."
        "FileNotFoundException" -> "Исходный файл или папка назначения больше недоступны. Выберите их повторно."
        "IOException" -> {
            val message = cause.message.orEmpty()
            if (message.contains("ENOSPC", true) || message.contains("no space", true) || message.contains("not enough space", true))
                "Недостаточно свободного места для сохранения результата."
            else "Ошибка чтения или записи файла: ${message.ifBlank { "проверьте доступ к файлу и свободное место" }}"
        }
        else -> "Не удалось выполнить конвертацию: ${cause.message ?: cause.javaClass.simpleName}. Подробности записаны в журнал."
    }
}

private fun logConversionError(stage: String, error: Throwable) {
    Log.e("XteinkConverter", stage, error)
}

private suspend fun saveConverted(
    activity: Activity, treeUri: Uri, selected: Tool, uris: List<Uri>, mode: String,
    dither: String, scale: String, split: String, panelOrder: String, orientation: String, flipClockwise: Boolean, keepCoverPortrait: Boolean, fps: String, url: String, imageZoom: Float, imagePanX: Float, imagePanY: Float
): String {
    require(uris.isNotEmpty() || selected.kind == "web") { "Сначала выберите исходный файл" }
    val selectedRoot = DocumentFile.fromTreeUri(activity, treeUri) ?: error("Выбранная папка недоступна")
    require(selectedRoot.canWrite()) { "Нет разрешения на запись в выбранную папку" }
    val root = if (selectedRoot.name?.equals("XTEink", ignoreCase = true) == true) selectedRoot
        else selectedRoot.findFile("XTEink")?.takeIf { it.isDirectory }
            ?: selectedRoot.createDirectory("XTEink")
            ?: error("Не удалось создать папку XTEink")
    val extension = when {
        selected.kind == "compress" -> ".xtcz"
        selected.kind == "image" && mode == "1-bit BMP" -> ".bmp"
        mode.startsWith("2") -> ".xtch"
        else -> ".xtc"
    }
    val original = uris.firstOrNull()?.let { XteinkConverter.displayName(activity, it) } ?: "WebPage"
    val base = original.substringBeforeLast('.', original).ifBlank { "XTEink_export" }
    var outputName = base + extension
    var suffix = 2
    while (root.findFile(outputName) != null) { outputName = "$base ($suffix)$extension"; suffix++ }
    val output = root.createFile("application/octet-stream", outputName) ?: error("Не удалось создать файл $outputName")
    return try {
        val stream = activity.contentResolver.openOutputStream(output.uri, "w") ?: error("Не удалось открыть выходной файл")
        stream.use {
            when (selected.kind) {
                "compress" -> XteinkConverter.compress(activity, uris.first(), it)
                "web" -> XteinkConverter.web(activity, url, it, mode, dither)
                "cbz" -> XteinkConverter.cbz(activity, uris.first(), it, mode, dither, scale, split, orientation, flipClockwise, keepCoverPortrait)
                "pdf" -> XteinkConverter.pdf(activity, uris.first(), it, mode, dither)
                "image" -> XteinkConverter.images(activity, uris, it, mode, dither, scale, imageZoom, imagePanX, imagePanY)
                "video" -> XteinkConverter.video(activity, uris.first(), it, mode, dither, fps.toDoubleOrNull() ?: 1.0)
                "panel" -> XteinkConverter.panel(activity, uris.first(), it, mode, dither, panelOrder, orientation, flipClockwise, keepCoverPortrait)
            }
        }
        "Готово: $outputName сохранён в папку XTEink."
    } catch (e: OutOfMemoryError) {
        output.delete()
        logConversionError("Out of memory while converting ${original}", e)
        throw IOException("Недостаточно памяти для конвертации файла", e)
    } catch (e: Exception) {
        output.delete()
        logConversionError("Failed to convert ${original}", e)
        throw e
    }
}

@Composable
private fun SettingDropdown(label: String, value: String, options: List<String>, onChange: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Column {
        Text(label, style = MaterialTheme.typography.labelMedium)
        Box {
            OutlinedButton(onClick = { expanded = true }) { Text(value) }
            DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                options.forEach { option -> DropdownMenuItem(text = { Text(option) }, onClick = { onChange(option); expanded = false }) }
            }
        }
    }
}

private object XteinkConverter {
    fun displayName(ctx: Context, uri: Uri): String {
        ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (index >= 0) return cursor.getString(index) ?: ""
            }
        }
        return uri.lastPathSegment.orEmpty()
    }

    fun cbz(ctx: Context, uri: Uri, out: OutputStream, mode: String, dither: String, scale: String, split: String, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = true) {
        val images = mutableListOf<Bitmap>()
        val signature = ctx.contentResolver.openInputStream(uri)?.use { input -> ByteArray(8).also { buffer ->
            var offset = 0
            while (offset < buffer.size) {
                val count = input.read(buffer, offset, buffer.size - offset)
                if (count < 0) break
                offset += count
            }
        } } ?: throw IOException("Не удалось открыть исходный архив")
        val rarSignature = signature.copyOfRange(0, 7)
        val isRar = rarSignature.contentEquals(byteArrayOf(0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00)) ||
            rarSignature.contentEquals(byteArrayOf(0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01))
        val isZip = signature[0] == 0x50.toByte() && signature[1] == 0x4b.toByte() &&
            (signature[2] == 0x03.toByte() || signature[2] == 0x05.toByte() || signature[2] == 0x07.toByte())
        if (isRar) {
            val extractionDir = File(ctx.cacheDir, "cbr-${System.nanoTime()}")
            check(extractionDir.mkdirs()) { "Не удалось создать временную папку для CBR" }
            try {
                val input = ctx.contentResolver.openInputStream(uri) ?: error("Не удалось открыть CBR")
                input.use { Junrar.extract(it, extractionDir) }
                val imageFiles = extractionDir.walkTopDown()
                    .filter { it.isFile && it.extension.lowercase() in listOf("jpg", "jpeg", "png", "webp", "bmp", "gif") }
                    .sortedBy { it.relativeTo(extractionDir).path.lowercase() }
                imageFiles.forEach { file ->
                    BitmapFactory.decodeFile(file.absolutePath)?.let { images.add(it) }
                }
            } finally {
                extractionDir.deleteRecursively()
            }
        } else {
            require(isZip) { "Файл не распознан как RAR/CBR или ZIP/CBZ. Возможно, он повреждён или имеет неподдерживаемый формат." }
            ctx.contentResolver.openInputStream(uri)?.use { input -> ZipInputStream(BufferedInputStream(input)).use { zip ->
                while (true) {
                    val entry = zip.nextEntry ?: break
                    if (!entry.isDirectory && entry.name.substringAfterLast('.', "").lowercase() in listOf("jpg", "jpeg", "png", "webp", "bmp", "gif")) {
                        BitmapFactory.decodeStream(zip)?.let { images.add(it) }
                    }
                    zip.closeEntry()
                }
            } } ?: error("Не удалось открыть CBZ")
        }
        require(images.isNotEmpty()) { "В CBZ не найдены изображения" }
        val pages = mutableListOf<Bitmap>()
        images.forEach { bmp ->
            if (split == "RTL" || split == "LTR") {
                if (bmp.width > bmp.height * 1.15) {
                    val half = bmp.width / 2
                    val first = Bitmap.createBitmap(bmp, if (split == "RTL") half else 0, 0, half, bmp.height)
                    val second = Bitmap.createBitmap(bmp, if (split == "RTL") 0 else half, 0, bmp.width-half, bmp.height)
                    pages.add(first); pages.add(second)
                } else pages.add(bmp)
            } else if (split == "Manhwa strip" && bmp.height > OUT_H * 1.4) {
                var top = 0; val step = (bmp.width * OUT_H.toFloat() / OUT_W).toInt().coerceAtLeast(1)
                while (top < bmp.height) { val h = min(step, bmp.height-top); pages.add(Bitmap.createBitmap(bmp, 0, top, bmp.width, h)); if (top+h == bmp.height) break; top += (step*0.6).toInt().coerceAtLeast(1) }
            } else pages.add(bmp)
        }
        writeBook(out, pages, mode, dither, scale, orientation, flipClockwise, keepCoverPortrait)
    }

    fun preview(ctx: Context, uri: Uri, kind: String, mode: String, dither: String, scale: String, split: String, zoom: Float = 1f, panX: Float = 0f, panY: Float = 0f): Bitmap? {
        val source = when (kind) {
            "cbz" -> previewComicPage(ctx, uri)
            "pdf" -> {
                val fd = ctx.contentResolver.openFileDescriptor(uri, "r") ?: return null
                PdfRenderer(fd).use { renderer ->
                    if (renderer.pageCount == 0) null else renderer.openPage(0).use { page ->
                        val w = 960; val h = (w.toFloat() * page.height / page.width).toInt()
                        Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { page.render(it, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY) }
                    }
                }
            }
            "image" -> ctx.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) }
            "video" -> MediaMetadataRetriever().let { retriever ->
                try { retriever.setDataSource(ctx, uri); retriever.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC) }
                finally { retriever.release() }
            }
            "panel" -> null
            else -> null
        } ?: return null
        val page = when {
            kind == "cbz" && (split == "RTL" || split == "LTR") && source.width > source.height * 1.15f -> {
                val half = source.width / 2
                Bitmap.createBitmap(source, if (split == "RTL") half else 0, 0, half, source.height)
            }
            kind == "cbz" && split == "Manhwa strip" && source.height > OUT_H * 1.4f -> {
                val step = (source.width * OUT_H.toFloat() / OUT_W).toInt().coerceAtLeast(1)
                Bitmap.createBitmap(source, 0, 0, source.width, min(step, source.height))
            }
            else -> source
        }
        val prepared = prepare(page, scale, if (kind == "image") zoom else 1f, if (kind == "image") panX else 0f, if (kind == "image") panY else 0f)
        val is2 = mode.startsWith("2")
        val pixels = IntArray(OUT_W * OUT_H)
        prepared.getPixels(pixels, 0, OUT_W, 0, 0, OUT_W, OUT_H)
        prepared.recycle()
        val gray = IntArray(pixels.size) { i ->
            val c = pixels[i]
            (Color.red(c) * 299 + Color.green(c) * 587 + Color.blue(c) * 114) / 1000
        }
        if (dither != "None") diffuse(gray, OUT_W, OUT_H, if (is2) 4 else 2, dither)
        val outputPixels = IntArray(gray.size) { i ->
            val value = if (is2) {
                when { gray[i] < 42 -> 0; gray[i] < 127 -> 85; gray[i] < 212 -> 170; else -> 255 }
            } else if (gray[i] >= 128) 255 else 0
            Color.rgb(value, value, value)
        }
        return Bitmap.createBitmap(OUT_W, OUT_H, Bitmap.Config.ARGB_8888).also { it.setPixels(outputPixels, 0, OUT_W, 0, 0, OUT_W, OUT_H) }
    }

    fun comicGallery(ctx: Context, uri: Uri, mode: String, dither: String, scale: String, split: String, selectedIndex: Int, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = true): ComicGallery {
        val thumbnails = mutableListOf<Bitmap>()
        var selected: Bitmap? = null
        val name = displayName(ctx, uri).lowercase()
        val dir = File(ctx.cacheDir, "comic-gallery-${System.nanoTime()}")
        check(dir.mkdirs()) { "Не удалось создать временную папку предпросмотра" }
        try {
            if (name.endsWith(".cbr") || name.endsWith(".rar")) {
                ctx.contentResolver.openInputStream(uri)?.use { Junrar.extract(it, dir) }
            } else {
                ctx.contentResolver.openInputStream(uri)?.use { input -> ZipInputStream(BufferedInputStream(input)).use { zip ->
                    while (true) {
                        val entry = zip.nextEntry ?: break
                        if (!entry.isDirectory && entry.name.substringAfterLast('.', "").lowercase() in listOf("jpg", "jpeg", "png", "webp", "bmp", "gif")) {
                            val target = File(dir, entry.name.replace('\\', '/'))
                            val root = dir.canonicalPath + File.separator
                            if (target.canonicalPath.startsWith(root)) {
                                target.parentFile?.mkdirs()
                                FileOutputStream(target).use { zip.copyTo(it) }
                            }
                        }
                        zip.closeEntry()
                    }
                } } ?: error("Не удалось открыть CBZ")
            }
            val files = dir.walkTopDown().filter { it.isFile && it.extension.lowercase() in listOf("jpg", "jpeg", "png", "webp", "bmp", "gif") }
                .sortedBy { it.relativeTo(dir).path.lowercase() }.toList()
            var pageIndex = 0
            files.forEach { file ->
                val source = BitmapFactory.decodeFile(file.absolutePath) ?: return@forEach
                val pages = mutableListOf<Bitmap>()
                if ((split == "RTL" || split == "LTR") && source.width > source.height * 1.15f) {
                    val half = source.width / 2
                    pages.add(Bitmap.createBitmap(source, if (split == "RTL") half else 0, 0, half, source.height))
                    pages.add(Bitmap.createBitmap(source, if (split == "RTL") 0 else half, 0, source.width-half, source.height))
                } else if (split == "Manhwa strip" && source.height > OUT_H * 1.4f) {
                    val step = (source.width * OUT_H.toFloat() / OUT_W).toInt().coerceAtLeast(1)
                    var top = 0
                    while (top < source.height) {
                        val height = min(step, source.height-top)
                        pages.add(Bitmap.createBitmap(source, 0, top, source.width, height))
                        if (top + height == source.height) break
                        top += (step * 0.6f).toInt().coerceAtLeast(1)
                    }
                } else pages.add(source)
                pages.forEach { page ->
                    val rendered = renderPreview(page, mode, dither, scale, orientation = if (pageIndex == 0 && keepCoverPortrait) "Portrait" else orientation, flipClockwise = flipClockwise)
                    thumbnails.add(Bitmap.createScaledBitmap(rendered, 72, 120, true))
                    if (pageIndex == selectedIndex) selected = rendered else rendered.recycle()
                    if (page !== source) page.recycle()
                    pageIndex++
                }
                source.recycle()
            }
        } finally { dir.deleteRecursively() }
        return ComicGallery(thumbnails, selected)
    }

    private var onnxBubbleDetector: OnnxBubbleDetector? = null

    fun closeDetector() {
        synchronized(this) {
            runCatching { onnxBubbleDetector?.close() }
            onnxBubbleDetector = null
        }
    }

    /**
     * Build one full-panel context view for every small speech bubble / free-text region.
     * The panel remains visible but dimmed; the selected bubble is redrawn larger around
     * its original center so the reader never loses the panel's spatial context.
     */
    private fun detectTextZooms(ctx: Context, panel: Bitmap, rtl: Boolean): List<Bitmap> = runCatching {
        val detector = synchronized(this) {
            onnxBubbleDetector ?: OnnxBubbleDetector(ctx.applicationContext).also { onnxBubbleDetector = it }
        }
        val analysis = detector.detect(panel, OUT_W, OUT_H, includeFreeText = true)
        data class ZoomTarget(val rect: OnnxBubbleDetector.Rect, val scale: Float)

        // Keep bubbles and free text/SFX in one collection so they share exactly
        // the same visual-row grouping and comic/manga reading order.
        val bubbleTargets = analysis.bubbles
            .filter { it.needsZoom }
            .map { ZoomTarget(it.rect, (18f / it.renderedGlyphHeightPx.coerceAtLeast(1f)).coerceIn(1.5f, 3.2f)) }

        val freeTargets = analysis.freeText
            .filter { text ->
                val area = max(1L, text.rect.area).toFloat()
                analysis.bubbles.none { bubble ->
                    val overlapW = max(0, min(bubble.rect.right, text.rect.right) - max(bubble.rect.left, text.rect.left))
                    val overlapH = max(0, min(bubble.rect.bottom, text.rect.bottom) - max(bubble.rect.top, text.rect.top))
                    overlapW * overlapH / area > 0.45f
                }
            }
            .map { ZoomTarget(it.rect, 2f) }

        val orderedTargets = VisualReadingOrder.sort(
            bubbleTargets + freeTargets,
            { target ->
                ReadingOrderRect(
                    target.rect.left, target.rect.top,
                    target.rect.right, target.rect.bottom
                )
            },
            rtl
        )
        orderedTargets.mapNotNull { target ->
            createPanelContextZoom(panel, target.rect, target.scale)
        }
    }.getOrDefault(emptyList())

    private fun createPanelContextZoom(panel: Bitmap, sourceRect: OnnxBubbleDetector.Rect, requestedScale: Float): Bitmap? {
        val left = sourceRect.left.coerceIn(0, panel.width - 1)
        val top = sourceRect.top.coerceIn(0, panel.height - 1)
        val right = sourceRect.right.coerceIn(left + 1, panel.width)
        val bottom = sourceRect.bottom.coerceIn(top + 1, panel.height)
        val cropRect = Rect(left, top, right, bottom)
        val cropWidth = cropRect.width()
        val cropHeight = cropRect.height()
        if (cropWidth < 2 || cropHeight < 2) return null

        val view = Bitmap.createBitmap(panel.width, panel.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(view)
        canvas.drawColor(Color.WHITE)

        val contextPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { alpha = 88 }
        canvas.drawBitmap(panel, null, Rect(0, 0, panel.width, panel.height), contextPaint)

        val maxScale = min(panel.width.toFloat() / cropWidth, panel.height.toFloat() / cropHeight)
        val scale = requestedScale.coerceAtMost(maxScale).coerceAtLeast(1f)
        val dstWidth = (cropWidth * scale).toInt().coerceIn(1, panel.width)
        val dstHeight = (cropHeight * scale).toInt().coerceIn(1, panel.height)
        val centerX = (left + right) / 2f
        val centerY = (top + bottom) / 2f
        val dstLeft = (centerX - dstWidth / 2f).coerceIn(0f, (panel.width - dstWidth).toFloat()).toInt()
        val dstTop = (centerY - dstHeight / 2f).coerceIn(0f, (panel.height - dstHeight).toFloat()).toInt()
        val dstRect = Rect(dstLeft, dstTop, dstLeft + dstWidth, dstTop + dstHeight)
        val bubblePaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawBitmap(panel, cropRect, dstRect, bubblePaint)
        return view
    }

    fun panelGallery(ctx: Context, uri: Uri, mode: String, dither: String, readingOrder: String, selectedIndex: Int, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = true, onProgress: (String) -> Unit = {}): ComicGallery {
        val cacheKey = "${uri}|${mode}|${dither}|${readingOrder}|${orientation}|${flipClockwise}|${keepCoverPortrait}|zoom-v2".hashCode().toUInt().toString(16)
        val cacheDir = File(ctx.cacheDir, "panel-gallery-cache-$cacheKey")
        val complete = File(cacheDir, "complete")
        if (complete.exists()) {
            val thumbs = cacheDir.listFiles { f -> f.name.startsWith("thumb-") && f.extension == "jpg" }?.sortedBy { it.name }
                ?.mapNotNull { BitmapFactory.decodeFile(it.absolutePath) }.orEmpty()
            val page = File(cacheDir, "page-${selectedIndex.toString().padStart(5, '0')}.jpg")
            onProgress("Предпросмотр из кэша · ${thumbs.size} панелей")
            val cachedPage = if (page.exists()) BitmapFactory.decodeFile(page.absolutePath) else null
            val cachedZooms = cachedPage?.let { detectTextZooms(ctx, it, readingOrder.startsWith("Манга")) }.orEmpty()
            return ComicGallery(thumbs, cachedPage, cachedZooms)
        }
        cacheDir.deleteRecursively()
        check(cacheDir.mkdirs()) { "Не удалось создать кэш предпросмотра" }
        val thumbnails = mutableListOf<Bitmap>()
        val textZooms = mutableListOf<Bitmap>()
        var selected: Bitmap? = null
        val name = displayName(ctx, uri).lowercase()
        val dir = File(ctx.cacheDir, "panel-gallery-${System.nanoTime()}")
        check(dir.mkdirs()) { "Не удалось создать временную папку предпросмотра" }
        try {
            if (name.endsWith(".cbr") || name.endsWith(".rar")) {
                ctx.contentResolver.openInputStream(uri)?.use { Junrar.extract(it, dir) } ?: error("Не удалось открыть CBR")
            } else if (name.endsWith(".cbz") || name.endsWith(".zip")) {
                ctx.contentResolver.openInputStream(uri)?.use { input -> ZipInputStream(BufferedInputStream(input)).use { zip ->
                    while (true) {
                        val entry = zip.nextEntry ?: break
                        if (!entry.isDirectory && entry.name.substringAfterLast('.', "").lowercase() in listOf("jpg", "jpeg", "png", "webp", "bmp", "gif")) {
                            val target = File(dir, entry.name.replace('\\', '/'))
                            if (target.canonicalPath.startsWith(dir.canonicalPath + File.separator)) {
                                target.parentFile?.mkdirs(); FileOutputStream(target).use { zip.copyTo(it) }
                            }
                        }
                        zip.closeEntry()
                    }
                } } ?: error("Не удалось открыть CBZ")
            } else {
                ctx.contentResolver.openInputStream(uri)?.use { input ->
                    BitmapFactory.decodeStream(input)?.let { source ->
                        val panels = detectPanels(source, readingOrder.startsWith("Манга"))
                        panels.forEachIndexed { index, panel ->
                            val rendered = renderPreview(panel, mode, dither, "Fit / white margins", orientation = if (index == 0 && keepCoverPortrait) "Portrait" else orientation, flipClockwise = flipClockwise)
                            FileOutputStream(File(cacheDir, "page-${index.toString().padStart(5, '0')}.jpg")).use { rendered.compress(Bitmap.CompressFormat.JPEG, 88, it) }
                            val thumb = Bitmap.createScaledBitmap(rendered, 72, 120, true)
                            FileOutputStream(File(cacheDir, "thumb-${index.toString().padStart(5, '0')}.jpg")).use { thumb.compress(Bitmap.CompressFormat.JPEG, 82, it) }
                            thumbnails.add(thumb)
                            if (index == selectedIndex) {
                                selected = rendered
                                textZooms.addAll(detectTextZooms(ctx, panel, readingOrder.startsWith("Манга")))
                            } else rendered.recycle()
                            if (panel !== source && !panel.isRecycled) panel.recycle()
                        }
                        if (!source.isRecycled) source.recycle()
                    }
                }
                File(cacheDir, "complete").writeText(thumbnails.size.toString())
                onProgress("Найдено панелей: ${thumbnails.size}")
                return ComicGallery(thumbnails, selected, textZooms)
            }
            val files = dir.walkTopDown().filter { it.isFile && it.extension.lowercase() in listOf("jpg", "jpeg", "png", "webp", "bmp", "gif") }
                .sortedBy { it.relativeTo(dir).path.lowercase() }.toList()
            var index = 0
            files.forEachIndexed { fileIndex, file ->
                val source = BitmapFactory.decodeFile(file.absolutePath) ?: return@forEachIndexed
                val panels = detectPanels(source, readingOrder.startsWith("Манга"))
                panels.forEach { panel ->
                    val rendered = renderPreview(panel, mode, dither, "Fit / white margins", orientation = if (index == 0 && keepCoverPortrait) "Portrait" else orientation, flipClockwise = flipClockwise)
                    FileOutputStream(File(cacheDir, "page-${index.toString().padStart(5, '0')}.jpg")).use { rendered.compress(Bitmap.CompressFormat.JPEG, 88, it) }
                    val thumb = Bitmap.createScaledBitmap(rendered, 72, 120, true)
                    FileOutputStream(File(cacheDir, "thumb-${index.toString().padStart(5, '0')}.jpg")).use { thumb.compress(Bitmap.CompressFormat.JPEG, 82, it) }
                    thumbnails.add(thumb)
                    if (index == selectedIndex) {
                        selected = rendered
                        textZooms.addAll(detectTextZooms(ctx, panel, readingOrder.startsWith("Манга")))
                    } else rendered.recycle()
                    if (panel !== source && !panel.isRecycled) panel.recycle()
                    index++
                    if (index % 10 == 0) onProgress("Найдено панелей: $index")
                }
                if (!source.isRecycled) source.recycle()
                onProgress("Страница ${fileIndex + 1} / ${files.size} · панелей: $index")
            }
            File(cacheDir, "complete").writeText(index.toString())
        } finally { dir.deleteRecursively() }
        return ComicGallery(thumbnails, selected, textZooms)
    }

    private fun renderPreview(page: Bitmap, mode: String, dither: String, scale: String, zoom: Float = 1f, panX: Float = 0f, panY: Float = 0f, orientation: String = "Portrait", flipClockwise: Boolean = true): Bitmap {
        val oriented = orientPage(page, orientation, flipClockwise)
        val prepared = prepare(oriented, scale, zoom, panX, panY)
        if (oriented !== page) oriented.recycle()
        val is2 = mode.startsWith("2")
        val pixels = IntArray(OUT_W * OUT_H)
        prepared.getPixels(pixels, 0, OUT_W, 0, 0, OUT_W, OUT_H)
        prepared.recycle()
        val gray = IntArray(pixels.size) { i ->
            val c = pixels[i]
            (Color.red(c) * 299 + Color.green(c) * 587 + Color.blue(c) * 114) / 1000
        }
        if (dither != "None") diffuse(gray, OUT_W, OUT_H, if (is2) 4 else 2, dither)
        val outputPixels = IntArray(gray.size) { i ->
            val value = if (is2) when { gray[i] < 42 -> 0; gray[i] < 127 -> 85; gray[i] < 212 -> 170; else -> 255 }
                else if (gray[i] >= 128) 255 else 0
            Color.rgb(value, value, value)
        }
        return Bitmap.createBitmap(OUT_W, OUT_H, Bitmap.Config.ARGB_8888).also { it.setPixels(outputPixels, 0, OUT_W, 0, 0, OUT_W, OUT_H) }
    }

    private fun previewComicPage(ctx: Context, uri: Uri): Bitmap? {
        val name = displayName(ctx, uri).lowercase()
        if (name.endsWith(".cbr") || name.endsWith(".rar")) {
            val dir = File(ctx.cacheDir, "preview-cbr-${System.nanoTime()}")
            check(dir.mkdirs()) { "Не удалось создать временную папку предпросмотра" }
            return try {
                ctx.contentResolver.openInputStream(uri)?.use { Junrar.extract(it, dir) }
                val first = dir.walkTopDown().filter { it.isFile && it.extension.lowercase() in listOf("jpg", "jpeg", "png", "webp", "bmp", "gif") }
                    .sortedBy { it.relativeTo(dir).path.lowercase() }.firstOrNull()
                first?.let { BitmapFactory.decodeFile(it.absolutePath) }
            } finally { dir.deleteRecursively() }
        }
        return ctx.contentResolver.openInputStream(uri)?.use { input ->
            ZipInputStream(BufferedInputStream(input)).use zipLoop@ { zip ->
                while (true) {
                    val entry = zip.nextEntry ?: break
                    if (!entry.isDirectory && entry.name.substringAfterLast('.', "").lowercase() in listOf("jpg", "jpeg", "png", "webp", "bmp", "gif")) {
                        val bitmap = BitmapFactory.decodeStream(zip)
                        if (bitmap != null) return@zipLoop bitmap
                    }
                    zip.closeEntry()
                }
                null
            }
        }
    }

    fun pdf(ctx: Context, uri: Uri, out: OutputStream, mode: String, dither: String) {
        val fd = ctx.contentResolver.openFileDescriptor(uri, "r") ?: error("Не удалось открыть PDF")
        val pages = mutableListOf<Bitmap>()
        PdfRenderer(fd).use { renderer ->
            for (i in 0 until renderer.pageCount) renderer.openPage(i).use { page ->
                val w = 960; val h = (w.toFloat() * page.height / page.width).toInt()
                val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY); pages.add(bmp)
            }
        }
        writeBook(out, pages, mode, dither, "Fit / white margins")
    }

    fun images(ctx: Context, uris: List<Uri>, out: OutputStream, mode: String, dither: String, scale: String, zoom: Float = 1f, panX: Float = 0f, panY: Float = 0f) {
        val pages = uris.mapNotNull { ctx.contentResolver.openInputStream(it)?.use { s -> BitmapFactory.decodeStream(s) } }
        require(pages.isNotEmpty()) { "Не удалось прочитать изображения" }
        if (mode == "1-bit BMP") writeBmp(out, prepare(pages.first(), scale, zoom, panX, panY)) else writeBook(out, pages.map { prepare(it, scale, zoom, panX, panY) }, mode, dither, "Stretch")
    }

    fun video(ctx: Context, uri: Uri, out: OutputStream, mode: String, dither: String, fps: Double) {
        require(fps > 0.0 && fps <= 10.0) { "FPS должен быть в диапазоне 0–10" }
        val retriever = MediaMetadataRetriever(); retriever.setDataSource(ctx, uri)
        val duration = (retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) * 1000
        require(duration > 0) { "Не удалось определить длительность видео" }
        val step = (1_000_000.0 / fps).toLong().coerceAtLeast(1)
        val pages = mutableListOf<Bitmap>(); var t = 0L
        while (t < duration && pages.size < 5000) { retriever.getFrameAtTime(t, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)?.let { pages.add(it) }; t += step }
        retriever.release(); require(pages.isNotEmpty()) { "Не удалось извлечь кадры" }
        writeBook(out, pages, mode, dither, "Fit / white margins")
    }

    fun web(ctx: Context, url: String, out: OutputStream, mode: String, dither: String) {
        require(url.startsWith("https://")) { "Разрешены только HTTPS-адреса" }
        val latch = java.util.concurrent.CountDownLatch(1)
        val result = arrayOfNulls<Bitmap>(1)
        val failure = arrayOfNulls<String>(1)
        android.os.Handler(android.os.Looper.getMainLooper()).post {
            try {
                val web = WebView(ctx)
                web.settings.javaScriptEnabled = false
                web.webViewClient = object : android.webkit.WebViewClient() {
                    override fun onPageFinished(view: WebView, loadedUrl: String?) {
                        try {
                            web.measure(android.view.View.MeasureSpec.makeMeasureSpec(OUT_W, android.view.View.MeasureSpec.EXACTLY), android.view.View.MeasureSpec.makeMeasureSpec(OUT_H, android.view.View.MeasureSpec.EXACTLY))
                            web.layout(0, 0, OUT_W, OUT_H)
                            val bmp = Bitmap.createBitmap(OUT_W, OUT_H, Bitmap.Config.ARGB_8888)
                            val canvas = Canvas(bmp); canvas.drawColor(Color.WHITE); web.draw(canvas)
                            result[0] = bmp
                        } catch (e: Exception) { failure[0] = e.message }
                        finally { web.destroy(); latch.countDown() }
                    }
                }
                web.loadUrl(url)
            } catch (e: Exception) { failure[0] = e.message; latch.countDown() }
        }
        check(latch.await(60, java.util.concurrent.TimeUnit.SECONDS)) { "Тайм-аут загрузки страницы" }
        check(result[0] != null) { failure[0] ?: "Не удалось сделать снимок страницы" }
        writeBook(out, listOf(result[0]!!), mode, dither, "Fit / white margins")
    }

    fun panel(ctx: Context, uri: Uri, out: OutputStream, mode: String, dither: String, readingOrder: String, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = true) {
        val name = displayName(ctx, uri).lowercase()
        val images = mutableListOf<Bitmap>()
        val temp = File(ctx.cacheDir, "panel-by-panel-${System.nanoTime()}")
        check(temp.mkdirs()) { "Не удалось создать временную папку" }
        try {
            if (name.endsWith(".cbr") || name.endsWith(".rar")) {
                val input = ctx.contentResolver.openInputStream(uri) ?: error("Не удалось открыть CBR")
                input.use { Junrar.extract(it, temp) }
                temp.walkTopDown().filter { it.isFile && it.extension.lowercase() in listOf("jpg", "jpeg", "png", "webp", "bmp", "gif") }
                    .sortedBy { it.relativeTo(temp).path.lowercase() }.forEach { file ->
                        BitmapFactory.decodeFile(file.absolutePath)?.let { images.add(it) }
                    }
            } else if (name.endsWith(".cbz") || name.endsWith(".zip")) {
                val input = ctx.contentResolver.openInputStream(uri) ?: error("Не удалось открыть CBZ")
                input.use { ZipInputStream(BufferedInputStream(it)).use { zip ->
                    while (true) {
                        val entry = zip.nextEntry ?: break
                        if (!entry.isDirectory && entry.name.substringAfterLast('.', "").lowercase() in listOf("jpg", "jpeg", "png", "webp", "bmp", "gif")) {
                            val target = File(temp, entry.name.replace('\\', '/'))
                            if (target.canonicalPath.startsWith(temp.canonicalPath + File.separator)) {
                                target.parentFile?.mkdirs()
                                FileOutputStream(target).use { zip.copyTo(it) }
                            }
                        }
                        zip.closeEntry()
                    }
                } }
                temp.walkTopDown().filter { it.isFile && it.extension.lowercase() in listOf("jpg", "jpeg", "png", "webp", "bmp", "gif") }
                    .sortedBy { it.relativeTo(temp).path.lowercase() }.forEach { file ->
                        BitmapFactory.decodeFile(file.absolutePath)?.let { images.add(it) }
                    }
            } else {
                ctx.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) }?.let { images.add(it) }
            }
            require(images.isNotEmpty()) { "В архиве не найдены изображения страниц" }
            val rtl = readingOrder.startsWith("Манга")
            val readingPages = mutableListOf<Bitmap>()
            val ownedBitmaps = mutableListOf<Bitmap>()
            images.forEach { page ->
                detectPanels(page, rtl).forEach { panel ->
                    if (panel !== page) ownedBitmaps.add(panel)
                    readingPages.add(panel)
                    val zoomViews = detectTextZooms(ctx, panel, rtl)
                    ownedBitmaps.addAll(zoomViews)
                    readingPages.addAll(zoomViews)
                }
            }
            try {
                writeBook(out, readingPages, mode, dither, "Fit / white margins", orientation, flipClockwise, keepCoverPortrait)
            } finally {
                ownedBitmaps.forEach { bitmap -> if (!bitmap.isRecycled) bitmap.recycle() }
            }
        } finally {
            images.forEach { runCatching { it.recycle() } }
            temp.deleteRecursively()
        }
    }

    fun compress(ctx: Context, uri: Uri, out: OutputStream) {
        val input = ctx.contentResolver.openInputStream(uri) ?: error("Не удалось открыть XTC")
        val bytes = input.use { it.readBytes() }
        val blockSize = 4096
        val factory = LZ4Factory.fastestInstance(); val compressor = factory.fastCompressor()
        val header = ByteBuffer.allocate(12).order(ByteOrder.LITTLE_ENDIAN).put(byteArrayOf('X'.code.toByte(),'T'.code.toByte(),'Z'.code.toByte(),'4'.code.toByte())).putInt(bytes.size).putInt(blockSize).array()
        out.write(header)
        var offset = 0
        while (offset < bytes.size) {
            val n = min(blockSize, bytes.size-offset); val chunk = bytes.copyOfRange(offset, offset+n)
            val target = ByteArray(compressor.maxCompressedLength(n)); val len = compressor.compress(chunk,0,n,target,0,target.size)
            if (len >= n) { writeIntLE(out, n or Int.MIN_VALUE); out.write(chunk) }
            else { writeIntLE(out, len); out.write(target,0,len) }
            offset += n
        }
    }


    // Detects continuous light or dark gutters. Ambiguous pages remain a single page.
    private fun detectPanels(src: Bitmap, rtl: Boolean): List<Bitmap> {
        if (src.width < 120 || src.height < 120) return listOf(src)
        val sample = Bitmap.createScaledBitmap(src, min(src.width, 900), min(src.height, 1600), true)
        val width = sample.width
        val height = sample.height
        val pixels = IntArray(width * height)
        sample.getPixels(pixels, 0, width, 0, 0, width, height)
        if (sample !== src && !sample.isRecycled) sample.recycle()

        val regions = PanelPageTypeRouter.detect(width, height, pixels, rtl).regions
        if (regions.size <= 1) return listOf(src)

        val result = mutableListOf<Bitmap>()
        for (region in regions) {
            val left = (region.left.toFloat() / width * src.width).toInt().coerceIn(0, src.width - 1)
            val top = (region.top.toFloat() / height * src.height).toInt().coerceIn(0, src.height - 1)
            val right = (region.right.toFloat() / width * src.width).toInt().coerceIn(left + 1, src.width)
            val bottom = (region.bottom.toFloat() / height * src.height).toInt().coerceIn(top + 1, src.height)
            // The current app cropper is rectangular; polygon bounds are used for now.
            result.add(Bitmap.createBitmap(src, left, top, right - left, bottom - top))
        }
        return if (result.size > 1) result else listOf(src)
    }

    private fun writeBmp(out: OutputStream, bitmap: Bitmap) {
        val w=bitmap.width; val h=bitmap.height; val row=((w+31)/32)*4; val imageSize=row*h; val offset=14+40+8
        val header=ByteBuffer.allocate(offset).order(ByteOrder.LITTLE_ENDIAN)
        header.put('B'.code.toByte()); header.put('M'.code.toByte()); header.putInt(offset+imageSize); header.putInt(0); header.putInt(offset)
        header.putInt(40); header.putInt(w); header.putInt(h); header.putShort(1); header.putShort(1); header.putInt(0); header.putInt(imageSize); header.putInt(2835); header.putInt(2835); header.putInt(2); header.putInt(2)
        header.putInt(0x00000000); header.putInt(0x00ffffff)
        out.write(header.array())
        val pixels=IntArray(w*h); bitmap.getPixels(pixels,0,w,0,0,w,h)
        val line=ByteArray(row)
        for(y in h-1 downTo 0) { java.util.Arrays.fill(line,0); for(x in 0 until w) { val c=pixels[y*w+x]; val gray=(Color.red(c)*299+Color.green(c)*587+Color.blue(c)*114)/1000; if(gray>=128) line[x/8]=(line[x/8].toInt() or (1 shl (7-x%8))).toByte() }; out.write(line) }
    }

    private fun writeBook(out: OutputStream, source: List<Bitmap>, mode: String, dither: String, scale: String, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = true) {
        require(source.isNotEmpty()) { "Нет страниц для записи" }
        val blobs = source.mapIndexed { index, page ->
            val pageOrientation = if (index == 0 && keepCoverPortrait) "Portrait" else orientation
            val oriented = orientPage(page, pageOrientation, flipClockwise)
            val prepared = prepare(oriented, scale)
            if (oriented !== page) oriented.recycle()
            try { encodePage(prepared, mode, dither) } finally { prepared.recycle() }
        }
        val indexOffset = 56L + 256L
        val dataOffset = indexOffset + blobs.size * 16L
        val index = ByteArrayOutputStream(); var rel = dataOffset
        blobs.forEach { blob ->
            val b = ByteBuffer.wrap(blob).order(ByteOrder.LITTLE_ENDIAN); val w=b.getShort(4).toInt() and 0xffff; val h=b.getShort(6).toInt() and 0xffff
            index.write(ByteBuffer.allocate(16).order(ByteOrder.LITTLE_ENDIAN).putLong(rel).putInt(blob.size).putShort(w.toShort()).putShort(h.toShort()).array()); rel += blob.size
        }
        val header = ByteBuffer.allocate(56).order(ByteOrder.LITTLE_ENDIAN)
        header.put(if (mode.startsWith("2")) "XTCH".toByteArray(Charsets.US_ASCII) else byteArrayOf('X'.code.toByte(),'T'.code.toByte(),'C'.code.toByte(),0))
        header.putShort(1); header.putShort(blobs.size.toShort()); header.put(0); header.put(1); header.put(0); header.put(0); header.putInt(1)
        header.putLong(56); header.putLong(indexOffset); header.putLong(dataOffset); header.putLong(0); header.putLong(56)
        val meta = ByteArray(256); val title = "XTEink Android".toByteArray(); System.arraycopy(title,0,meta,0,title.size)
        ByteBuffer.wrap(meta).order(ByteOrder.LITTLE_ENDIAN).putInt(240,(System.currentTimeMillis()/1000).toInt()).putShort(244,0).putShort(246,0)
        out.write(header.array()); out.write(meta); out.write(index.toByteArray()); blobs.forEach { out.write(it) }
    }

    private fun orientPage(src: Bitmap, orientation: String, clockwise: Boolean): Bitmap {
        if (orientation != "Landscape") return src
        val matrix = Matrix().apply { postRotate(if (clockwise) 90f else -90f) }
        return Bitmap.createBitmap(src, 0, 0, src.width, src.height, matrix, true)
    }

    private fun prepare(src: Bitmap, scale: String, zoom: Float = 1f, panX: Float = 0f, panY: Float = 0f): Bitmap {
        val b = Bitmap.createBitmap(OUT_W, OUT_H, Bitmap.Config.ARGB_8888); val c = Canvas(b); c.drawColor(Color.WHITE)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        val baseFactor = if (scale == "Stretch") 1f else if (scale == "Fill / crop") max(OUT_W.toFloat()/src.width, OUT_H.toFloat()/src.height) else min(OUT_W.toFloat()/src.width, OUT_H.toFloat()/src.height)
        val factor = baseFactor * zoom.coerceIn(0.5f, 4f)
        val w = src.width*factor; val h = src.height*factor
        val left = (OUT_W-w)/2f + panX; val top=(OUT_H-h)/2f + panY
        c.drawBitmap(src, null, Rect(left.toInt(),top.toInt(),(left+w).toInt(),(top+h).toInt()), paint)
        return b
    }

    private fun encodePage(bitmap: Bitmap, mode: String, dither: String): ByteArray {
        val is2 = mode.startsWith("2")
        val pixels = IntArray(OUT_W*OUT_H); bitmap.getPixels(pixels,0,OUT_W,0,0,OUT_W,OUT_H)
        val gray = IntArray(pixels.size) { i -> val p=pixels[i]; ((Color.red(p)*299 + Color.green(p)*587 + Color.blue(p)*114)/1000) }
        if (dither != "None") diffuse(gray, OUT_W, OUT_H, if (is2) 4 else 2, dither)
        val data = if (!is2) {
            val bytes = ByteArray((OUT_W*OUT_H+7)/8)
            for (i in gray.indices) if (gray[i] >= 128) bytes[i/8] = (bytes[i/8].toInt() or (1 shl (7-i%8))).toByte()
            bytes
        } else {
            val planeSize = ((OUT_H+7)/8)*OUT_W; val p0=ByteArray(planeSize); val p1=ByteArray(planeSize)
            for (x in 0 until OUT_W) for (y in 0 until OUT_H) {
                val v = when { gray[y*OUT_W+x] < 42 -> 3; gray[y*OUT_W+x] < 127 -> 2; gray[y*OUT_W+x] < 212 -> 1; else -> 0 }
                val col=OUT_W-1-x; val idx=col*((OUT_H+7)/8)+y/8; val bit=1 shl (7-y%8)
                if (v and 1 != 0) p0[idx]=(p0[idx].toInt() or bit).toByte(); if (v and 2 != 0) p1[idx]=(p1[idx].toInt() or bit).toByte()
            }
            p0+p1
        }
        val md5=MessageDigest.getInstance("MD5").digest(data).copyOf(8)
        val pageHeader=ByteBuffer.allocate(22).order(ByteOrder.LITTLE_ENDIAN)
        pageHeader.put(if (is2) byteArrayOf('X'.code.toByte(),'T'.code.toByte(),'H'.code.toByte(),0) else byteArrayOf('X'.code.toByte(),'T'.code.toByte(),'G'.code.toByte(),0))
        pageHeader.putShort(OUT_W.toShort()); pageHeader.putShort(OUT_H.toShort()); pageHeader.put(0); pageHeader.put(0); pageHeader.putInt(data.size); pageHeader.put(md5)
        return pageHeader.array()+data
    }

    private fun diffuse(a: IntArray, w: Int, h: Int, levels: Int, algo: String) {
        val kernel = if (algo == "Atkinson") arrayOf(1 to 0,2 to 0,-1 to 1,0 to 1,1 to 1,0 to 2) else if (algo == "Floyd-Steinberg") arrayOf(1 to 0,-1 to 1,0 to 1,1 to 1) else arrayOf(1 to 0,2 to 0,-2 to 1,-1 to 1,0 to 1,1 to 1,2 to 1,-1 to 2,0 to 2,1 to 2)
        val weights = when (algo) { "Atkinson" -> intArrayOf(1,1,1,1,1,1); "Floyd-Steinberg" -> intArrayOf(7,3,5,1); else -> intArrayOf(8,4,2,4,8,4,2,1,2,1) }
        val denom = if (algo == "Atkinson") 8 else if (algo == "Floyd-Steinberg") 16 else 42
        val maxLevel=levels-1
        for(y in 0 until h) for(x in 0 until w) {
            val i=y*w+x; val old=a[i].coerceIn(0,255); val q=((old*maxLevel+127)/255); val newV=q*255/maxLevel; val err=old-newV; a[i]=newV
            kernel.forEachIndexed { k, d -> val nx=x+d.first; val ny=y+d.second; if(nx in 0 until w && ny in 0 until h) { val ni=ny*w+nx; a[ni]=(a[ni]+err*weights[k]/denom).coerceIn(0,255) } }
        }
    }
    private fun writeIntLE(out: OutputStream, v: Int) { out.write(byteArrayOf(v.toByte(),(v ushr 8).toByte(),(v ushr 16).toByte(),(v ushr 24).toByte())) }
}
