from pathlib import Path
import json
from PIL import Image

ROOT = Path("test-data/public/samples")
OUT = Path("panel-geometry-work")
FIXTURES = [
    "M7_Bleach_Ch278_05.png",
    "M7_Bleach_Ch278_08.png",
    "M7_Bleach_Ch278_20.png",
    "1684348802_0.85221900.webp",
    "1493356440_0.27364200.webp",
]

OUT.mkdir(parents=True, exist_ok=True)
manifest = []
for name in FIXTURES:
    source = ROOT / name
    if not source.is_file():
        raise FileNotFoundError(f"Required regression fixture is missing: {source}")
    with Image.open(source) as image:
        rgba = image.convert("RGBA")
        width, height = rgba.size
        raw_name = source.stem + ".rgba"
        (OUT / raw_name).write_bytes(rgba.tobytes())
        manifest.append({
            "name": name,
            "width": width,
            "height": height,
            "raw": raw_name,
        })

(OUT / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
print(f"Prepared {len(manifest)} real-page fixtures: " + ", ".join(item["name"] for item in manifest))
