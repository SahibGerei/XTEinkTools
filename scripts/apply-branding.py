from pathlib import Path
import shutil

root = Path(".")
activity = root / "app/src/main/java/com/xteink/tools/MainActivity.kt"
source = activity.read_text(encoding="utf-8")

# SettingDropdown already renders its own label. Remove the extra section headings
# and the redundant theme summary line, leaving one visible label per setting.
for line in [
    '                    item { Text(tr("Устройство", appLanguage), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }\n',
    '                    item { Text(tr("Язык", appLanguage), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }\n',
    '                    item { Text(tr("Тема", appLanguage), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }\n',
    '                    item { Text(if (themeMode == "system") "${tr("Тема", appLanguage)}: ${tr("Как в системе", appLanguage)}" else tr("Тема", appLanguage), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }\n',
]:
    if source.count(line) != 1:
        raise SystemExit(f"Expected exactly one duplicate settings row, found {source.count(line)}: {line.strip()}")
    source = source.replace(line, "")
activity.write_text(source, encoding="utf-8")

manifest = root / "app/src/main/AndroidManifest.xml"
xml = manifest.read_text(encoding="utf-8")
old = 'android:label="XTEink Tools"'
new = 'android:label="Xteink CBZ &amp; CBR converter"'
if xml.count(old) != 1:
    raise SystemExit("Expected the original app label exactly once")
manifest.write_text(xml.replace(old, new), encoding="utf-8")

res = root / "app/src/main/res"
(res / "drawable-nodpi").mkdir(parents=True, exist_ok=True)
shutil.copyfile(root / "branding/ic_launcher.jpg", res / "drawable-nodpi/ic_launcher.jpg")
old_icon = res / "drawable/ic_launcher.xml"
if old_icon.exists():
    old_icon.unlink()
print("Applied Xteink branding, app name and settings label cleanup.")
