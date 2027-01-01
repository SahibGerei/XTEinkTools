import base64, gzip, subprocess, tempfile
from pathlib import Path

PATCH = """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"""
patch = gzip.decompress(base64.b64decode(PATCH))
with tempfile.NamedTemporaryFile(suffix=".patch") as f:
    f.write(patch)
    f.flush()
    subprocess.run(["git", "apply", "--recount", f.name], check=True)
print("Applied Xteink device profiles, app preferences, localization and theme support.")

# Banana Comic Converter Micro eReader preset data: Copyright (c) 2026 seethroughme (MIT).
# Upstream LICENSE: https://github.com/seethroughme/Banana-Comic-Converter/blob/main/LICENSE

main = Path("app/src/main/java/com/xteink/tools/MainActivity.kt")
source = main.read_text(encoding="utf-8")

def replace_once(old, new, label):
    global source
    count = source.count(old)
    if count != 1:
        raise SystemExit(f"{label}: expected exactly one match, found {count}")
    source = source.replace(old, new, 1)

replace_once(
    '    var device by remember { mutableStateOf(appPrefs.getString("device", "x4") ?: "x4") }',
    '    var device by remember { mutableStateOf(appPrefs.getString("device", "x4") ?: "x4") }\n'
    '    var customWidthText by remember { mutableStateOf(appPrefs.getString("custom_width", "480") ?: "480") }\n'
    '    var customHeightText by remember { mutableStateOf(appPrefs.getString("custom_height", "800") ?: "800") }',
    "custom resolution state",
)
replace_once(
    '    SideEffect {\n        OUT_W = if (device == "x3") 528 else 480\n        OUT_H = if (device == "x3") 792 else 800\n    }',
    '    SideEffect {\n'
    '        val profile = when (device) {\n'
    '            "x3" -> 528 to 792\n'
    '            "x4-ultra" -> 688 to 1144\n'
    '            "boox-picco", "metalio-eink-4" -> 480 to 800\n'
    '            "metalio-eink-4-plus" -> 684 to 1216\n'
    '            "eegoread-a4" -> 552 to 768\n'
    '            "custom" -> safeDimension(customWidthText, 480) to safeDimension(customHeightText, 800)\n'
    '            else -> 480 to 800\n'
    '        }\n'
    '        OUT_W = profile.first\n'
    '        OUT_H = profile.second\n'
    '    }',
    "profile output dimensions",
)
replace_once(
    '    LaunchedEffect(device, appLanguage, themeMode) {\n'
    '        appPrefs.edit().putString("device", device).putString("language", appLanguage).putString("theme", themeMode).apply()\n'
    '    }',
    '    LaunchedEffect(device, customWidthText, customHeightText, appLanguage, themeMode) {\n'
    '        appPrefs.edit().putString("device", device).putString("custom_width", customWidthText)\n'
    '            .putString("custom_height", customHeightText).putString("language", appLanguage)\n'
    '            .putString("theme", themeMode).apply()\n'
    '    }',
    "persist device and custom dimensions",
)
replace_once(
    '                                    Text("\${if (device == "x3") "Xteink X3 · 528 × 792" else if (device == "x4pro") "Xteink X4 Pro · 480 × 800" else "Xteink X4 · 480 × 800"} · \${when(appLanguage) { "ru" -> "Русский"; "zh" -> "简体中文"; else -> "English" }}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)',
    '                                    Text("\${deviceLabel(device, customWidthText, customHeightText)} · \${when(appLanguage) { "ru" -> "Русский"; "zh" -> "简体中文"; else -> "English" }}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)',
    "home device summary",
)
old_dropdown = '                    item { SettingDropdown(tr("Устройство", appLanguage), when(device) { "x3" -> "Xteink X3 · 528 × 792"; "x4pro" -> "Xteink X4 / X4 Pro · 480 × 800"; else -> "Xteink X4 / X4 Pro · 480 × 800" }, listOf("Xteink X3 · 528 × 792", "Xteink X4 · 480 × 800", "Xteink X4 Pro · 480 × 800")) { device = when { it.startsWith("Xteink X3") -> "x3"; it.startsWith("Xteink X4 Pro") -> "x4pro"; else -> "x4" } } }'
new_dropdown = '''                    item {
                        val deviceOptions = listOf(
                            "Xteink X3 · 528 × 792", "Xteink X4 / X4 Pro · 480 × 800",
                            "Xteink X4 Ultra · 688 × 1144", "Boox Picco · 480 × 800",
                            "Metalio E Ink 4 · 480 × 800", "Metalio E Ink 4 Plus · 684 × 1216",
                            "Eegoread A4 · 552 × 768", "Custom resolution",
                        )
                        SettingDropdown(tr("Устройство", appLanguage), deviceLabel(device, customWidthText, customHeightText), deviceOptions) {
                            device = when (it) {
                                "Xteink X3 · 528 × 792" -> "x3"
                                "Xteink X4 / X4 Pro · 480 × 800" -> "x4"
                                "Xteink X4 Ultra · 688 × 1144" -> "x4-ultra"
                                "Boox Picco · 480 × 800" -> "boox-picco"
                                "Metalio E Ink 4 · 480 × 800" -> "metalio-eink-4"
                                "Metalio E Ink 4 Plus · 684 × 1216" -> "metalio-eink-4-plus"
                                "Eegoread A4 · 552 × 768" -> "eegoread-a4"
                                else -> "custom"
                            }
                        }
                    }
                    if (device == "custom") {
                        item {
                            OutlinedTextField(
                                value = customWidthText,
                                onValueChange = { customWidthText = it.filter { char -> char.isDigit() }.take(4) },
                                label = { Text(tr("Ширина (px)", appLanguage)) },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        item {
                            OutlinedTextField(
                                value = customHeightText,
                                onValueChange = { customHeightText = it.filter { char -> char.isDigit() }.take(4) },
                                label = { Text(tr("Высота (px)", appLanguage)) },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        item { Text(tr("Допустимый диапазон: 200–5000 px.", appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    }'''
replace_once(old_dropdown, new_dropdown, "device selector and custom inputs")
replace_once(
    '        "Настройки приложения" to "App settings", "Устройство" to "Device", "Язык" to "Language", "Тема" to "Theme",',
    '        "Настройки приложения" to "App settings", "Устройство" to "Device", "Язык" to "Language", "Тема" to "Theme",\n'
    '        "Ширина (px)" to "Width (px)", "Высота (px)" to "Height (px)", "Допустимый диапазон: 200–5000 px." to "Allowed range: 200–5000 px.",',
    "English custom labels",
)
replace_once(
    '        "Настройки приложения" to "应用设置", "Устройство" to "设备", "Язык" to "语言", "Тема" to "主题",',
    '        "Настройки приложения" to "应用设置", "Устройство" to "设备", "Язык" to "语言", "Тема" to "主题",\n'
    '        "Ширина (px)" to "宽度 (px)", "Высота (px)" to "高度 (px)", "Допустимый диапазон: 200–5000 px." to "允许范围：200–5000 px。",',
    "Chinese custom labels",
)
anchor = '@OptIn(ExperimentalMaterial3Api::class)\n@Composable\nprivate fun XteinkApp('
helpers = '''private fun safeDimension(raw: String, fallback: Int): Int =
    raw.toIntOrNull()?.takeIf { it in 200..5000 } ?: fallback

private fun deviceLabel(device: String, customWidth: String, customHeight: String): String = when (device) {
    "x3" -> "Xteink X3 · 528 × 792"
    "x4pro" -> "Xteink X4 Pro · 480 × 800"
    "x4-ultra" -> "Xteink X4 Ultra · 688 × 1144"
    "boox-picco" -> "Boox Picco · 480 × 800"
    "metalio-eink-4" -> "Metalio E Ink 4 · 480 × 800"
    "metalio-eink-4-plus" -> "Metalio E Ink 4 Plus · 684 × 1216"
    "eegoread-a4" -> "Eegoread A4 · 552 × 768"
    "custom" -> "Custom · " + safeDimension(customWidth, 480) + " × " + safeDimension(customHeight, 800)
    else -> "Xteink X4 · 480 × 800"
}

'''
replace_once(anchor, helpers + anchor, "dimension and device label helpers")
main.write_text(source, encoding="utf-8")
print("Applied Micro eReader catalogue and Custom resolution settings.")
