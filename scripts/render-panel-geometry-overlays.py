from pathlib import Path
import json
from PIL import Image, ImageDraw, ImageFont

ROOT = Path("panel-geometry-work")
results = json.loads((ROOT / "results.json").read_text(encoding="utf-8"))
font = ImageFont.load_default()

for result in results:
    source = Path("test-data/public/samples") / result["name"]
    with Image.open(source) as image:
        output = image.convert("RGB")
    draw = ImageDraw.Draw(output)
    for candidate in result["candidates"]:
        strong = candidate["confidence"] >= 0.55
        color = (34, 197, 94) if strong else (245, 158, 11)
        start = tuple(candidate["start"].values())
        end = tuple(candidate["end"].values())
        draw.line((start, end), fill=color, width=4 if strong else 3)
        mx = (start[0] + end[0]) / 2
        my = (start[1] + end[1]) / 2
        label = f'#{candidate["id"]} {candidate["confidence"]:.0%} gap {candidate["gapRatio"]:.0%}'
        box = draw.textbbox((mx, my), label, font=font)
        draw.rectangle((box[0]-3, box[1]-2, box[2]+3, box[3]+2), fill=(0, 0, 0))
        draw.text((mx, my), label, fill=color, font=font)
    output.save(ROOT / f'{Path(result["name"]).stem}-overlay.png')
    print(f'Wrote overlay for {result["name"]}: {result["candidateCount"]} candidates')
