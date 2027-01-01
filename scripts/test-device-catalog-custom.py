from pathlib import Path

source = Path("app/src/main/java/com/xteink/tools/MainActivity.kt").read_text(encoding="utf-8")

expected_options = [
    "Xteink X3 · 528 × 792",
    "Xteink X4 · 480 × 800",
    "Xteink X4 Pro · 480 × 800",
    "Xteink X4 Ultra · 688 × 1144",
    "Boox Picco · 480 × 800",
    "Metalio E Ink 4 · 480 × 800",
    "Metalio E Ink 4 Plus · 684 × 1216",
    "Eegoread A4 · 552 × 768",
    "Пользовательское разрешение",
]
for option in expected_options:
    assert source.count(option) >= 1, f"Missing Android device option: {option}"

assert '"x4", "x4pro" -> 480 to 800' in source
assert '"x4" -> "Xteink X4 · 480 × 800"' in source
assert '"x4pro" -> "Xteink X4 Pro · 480 × 800"' in source
assert '"x4-ultra" -> 688 to 1144' in source
assert '"boox-picco", "metalio-eink-4" -> 480 to 800' in source
assert '"metalio-eink-4-plus" -> 684 to 1216' in source
assert '"eegoread-a4" -> 552 to 768' in source
assert 'raw.toIntOrNull()?.takeIf { it in 200..5000 } ?: fallback' in source
assert 'putString("custom_width", customWidthText)' in source
assert 'putString("custom_height", customHeightText)' in source
assert 'if (device == "custom")' in source
assert 'Профили других производителей задают только разрешение и не гарантируют совместимость формата XTC/XTCH.' in source
assert 'label = { Text(tr("Ширина (px)", appLanguage)) }' in source
assert 'label = { Text(tr("Высота (px)", appLanguage)) }' in source

print("Android Micro eReader catalogue and Custom resolution checks passed.")
