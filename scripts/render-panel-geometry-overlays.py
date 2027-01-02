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

    frame_ids = set(result.get("frameCandidateIds", []))
    for candidate in result["candidates"]:
        start = tuple(candidate["start"].values())
        end = tuple(candidate["end"].values())
        if candidate["id"] in frame_ids:
            color, line_width = (130, 130, 130), 2
        else:
            color = (245, 158, 11) if candidate["confidence"] < 0.55 else (80, 150, 210)
            line_width = 2
        draw.line((start, end), fill=color, width=line_width)

    for corridor in result.get("corridors", []):
        start = tuple(corridor["start"].values())
        end = tuple(corridor["end"].values())
        color = (34, 197, 94)
        draw.line((start, end), fill=color, width=6)
        mx = (start[0] + end[0]) / 2
        my = (start[1] + end[1]) / 2
        label = f'G{corridor["id"]} {corridor["width"]:.0f}px · {corridor["confidence"]:.0%}'
        box = draw.textbbox((mx, my), label, font=font)
        draw.rectangle((box[0]-3, box[1]-2, box[2]+3, box[3]+2), fill=(0, 0, 0))
        draw.text((mx, my), label, fill=color, font=font)

    output.save(ROOT / f'{Path(result["name"]).stem}-overlay.png')
    print(f'Wrote overlay for {result["name"]}: {result["candidateCount"]} candidates, {result.get("corridorCount", 0)} corridors')
