from pathlib import Path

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
    r'                                    Text("${if (device == "x3") "Xteink X3 · 528 × 792" else if (device == "x4pro") "Xteink X4 Pro · 480 × 800" else "Xteink X4 · 480 × 800"} · ${when(appLanguage) { "ru" -> "Русский"; "zh" -> "简体中文"; else -> "English" }}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)',
    r'                                    Text("${deviceLabel(device, customWidthText, customHeightText, appLanguage)} · ${when(appLanguage) { "ru" -> "Русский"; "zh" -> "简体中文"; else -> "English" }}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)',
    "home device summary",
)
old_dropdown = '                    item { SettingDropdown(tr("Устройство", appLanguage), when(device) { "x3" -> "Xteink X3 · 528 × 792"; "x4pro" -> "Xteink X4 Pro · 480 × 800"; else -> "Xteink X4 / X4 Pro · 480 × 800" }, listOf("Xteink X3 · 528 × 792", "Xteink X4 · 480 × 800", "Xteink X4 Pro · 480 × 800")) { device = when { it.startsWith("Xteink X3") -> "x3"; it.startsWith("Xteink X4 Pro") -> "x4pro"; else -> "x4" } } }'
new_dropdown = '''                    item {
                        val deviceOptions = listOf(
                            "Xteink X3 · 528 × 792", "Xteink X4 / X4 Pro · 480 × 800",
                            "Xteink X4 Ultra · 688 × 1144", "Boox Picco · 480 × 800",
                            "Metalio E Ink 4 · 480 × 800", "Metalio E Ink 4 Plus · 684 × 1216",
                            "Eegoread A4 · 552 × 768", tr("Пользовательское разрешение", appLanguage),
                        )
                        SettingDropdown(tr("Устройство", appLanguage), deviceLabel(device, customWidthText, customHeightText, appLanguage), deviceOptions) {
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
                    item { Text(tr("Профили других производителей задают только разрешение и не гарантируют совместимость формата XTC/XTCH.", appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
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
    '        "Ширина (px)" to "Width (px)", "Высота (px)" to "Height (px)", "Допустимый диапазон: 200–5000 px." to "Allowed range: 200–5000 px.",
    "Профили других производителей задают только разрешение и не гарантируют совместимость формата XTC/XTCH." to "Profiles from other manufacturers set output dimensions only and do not guarantee XTC/XTCH compatibility.",',
    "English custom labels",
)
replace_once(
    '        "Настройки приложения" to "应用设置", "Устройство" to "设备", "Язык" to "语言", "Тема" to "主题",',
    '        "Настройки приложения" to "应用设置", "Устройство" to "设备", "Язык" to "语言", "Тема" to "主题",\n'
    '        "Ширина (px)" to "宽度 (px)", "Высота (px)" to "高度 (px)", "Допустимый диапазон: 200–5000 px。" to "允许范围：200–5000 px。",
    "Профили других производителей задают только разрешение и не гарантируют совместимость формата XTC/XTCH." to "其他厂商的设备配置仅设置输出分辨率，并不保证与 XTC/XTCH 格式兼容。",',
    "Chinese custom labels",
)
anchor = '@OptIn(ExperimentalMaterial3Api::class)\n@Composable\nprivate fun XteinkApp('
helpers = '''private fun safeDimension(raw: String, fallback: Int): Int =
    raw.toIntOrNull()?.takeIf { it in 200..5000 } ?: fallback

private fun deviceLabel(device: String, customWidth: String, customHeight: String, language: String): String = when (device) {
    "x3" -> "Xteink X3 · 528 × 792"
    "x4pro", "x4" -> "Xteink X4 / X4 Pro · 480 × 800"
    "x4-ultra" -> "Xteink X4 Ultra · 688 × 1144"
    "boox-picco" -> "Boox Picco · 480 × 800"
    "metalio-eink-4" -> "Metalio E Ink 4 · 480 × 800"
    "metalio-eink-4-plus" -> "Metalio E Ink 4 Plus · 684 × 1216"
    "eegoread-a4" -> "Eegoread A4 · 552 × 768"
    "custom" -> tr("Пользовательское разрешение", language) + " · " + safeDimension(customWidth, 480) + " × " + safeDimension(customHeight, 800)
    else -> "Xteink X4 / X4 Pro · 480 × 800"
}

'''
replace_once(anchor, helpers + anchor, "dimension and device label helpers")
main.write_text(source, encoding="utf-8")
print("Applied Micro eReader catalogue and Custom resolution settings.")
