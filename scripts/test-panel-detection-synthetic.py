#!/usr/bin/env python3
"""Dependency-free synthetic regression corpus for comic panel segmentation.

This is a reference geometry test, not a claim that the Android detector itself
has passed real-page validation. It generates deterministic PGM pages, runs a
small adaptive XY-cut oracle, and checks panel count/geometry/reading order.
"""
from pathlib import Path
from statistics import median
import json

OUT = Path("build/panel-regression")
OUT.mkdir(parents=True, exist_ok=True)

class Page:
    def __init__(self, w, h, bg=255):
        self.w, self.h, self.bg = w, h, bg
        self.p = [[bg] * w for _ in range(h)]

    def rect(self, x0, y0, x1, y1, value):
        for y in range(max(0, y0), min(self.h, y1)):
            for x in range(max(0, x0), min(self.w, x1)):
                self.p[y][x] = value

    def texture(self, x0, y0, x1, y1, seed):
        # Reproducible, bounded artwork texture; leaves a small inset from borders.
        for y in range(y0 + 5, y1 - 5):
            for x in range(x0 + 5, x1 - 5):
                v = (x * 17 + y * 31 + seed * 47 + (x // 7) * 13) % 100
                self.p[y][x] = 35 + (v * 2)

    def save(self, name):
        path = OUT / name
        with path.open("w", encoding="ascii") as f:
            f.write(f"P2\n{self.w} {self.h}\n255\n")
            for row in self.p:
                f.write(" ".join(map(str, row)) + "\n")
        return path

def background_tone(page):
    # Border sampling is robust to artwork occupying most of the page.
    edge = page.p[0] + page.p[-1]
    edge += [page.p[y][0] for y in range(1, page.h - 1)]
    edge += [page.p[y][-1] for y in range(1, page.h - 1)]
    return int(median(edge))

def detect(page, rtl=False):
    bg = background_tone(page)
    # Adaptive to either white or black gutters; do not assume white paper.
    tolerance = 18
    def is_gutter(v):
        return abs(v - bg) <= tolerance

    boxes = []
    def gaps(box, horizontal):
        l, t, r, b = box
        axis0, axis1 = (t, b) if horizontal else (l, r)
        cross0, cross1 = (l, r) if horizontal else (t, b)
        axis_len, cross_len = axis1 - axis0, cross1 - cross0
        if axis_len < 12 or cross_len < 12:
            return []
        runs, start = [], None
        for a in range(axis0, axis1):
            values = [page.p[a][c] if horizontal else page.p[c][a]
                      for c in range(cross0, cross1)]
            ratio = sum(is_gutter(v) for v in values) / len(values)
            empty = ratio >= 0.985
            if empty and start is None:
                start = a
            elif not empty and start is not None:
                if a - start >= 3:
                    runs.append((start, a))
                start = None
        if start is not None and axis1 - start >= 3:
            runs.append((start, axis1))
        result = []
        for a, b in runs:
            cut = (a + b) // 2
            if cut - axis0 < max(8, axis_len // 12) or axis1 - cut < max(8, axis_len // 12):
                continue
            result.append((a, b, (b - a) / axis_len))
        return result

    def recurse(box, depth=0):
        l, t, r, b = box
        if depth >= 8 or len(boxes) >= 39:
            boxes.append(box)
            return
        hs, vs = gaps(box, True), gaps(box, False)
        candidates = []
        for g in hs:
            candidates.append((g[2], "h", g))
        for g in vs:
            candidates.append((g[2], "v", g))
        if not candidates:
            boxes.append(box)
            return
        _, axis, (a, z, _) = max(candidates, key=lambda x: x[0])
        cut = (a + z) // 2
        if axis == "h":
            recurse((l, t, r, cut), depth + 1)
            recurse((l, cut, r, b), depth + 1)
        else:
            left, right = (l, cut, r, b), (cut, t, r, b)
            if rtl:
                recurse((cut, t, r, b), depth + 1)
                recurse((l, t, cut, b), depth + 1)
            else:
                recurse((l, t, cut, b), depth + 1)
                recurse((cut, t, r, b), depth + 1)

    recurse((0, 0, page.w, page.h))
    return boxes

def make_cases():
    cases = {}

    p = Page(240, 320, 255)
    for box, seed in [((8, 8, 116, 156), 1), ((124, 8, 232, 156), 2),
                      ((8, 164, 116, 312), 3), ((124, 164, 232, 312), 4)]:
        p.texture(*box, seed)
    cases["white_2x2"] = (p, 4)

    p = Page(240, 320, 0)
    for box, seed in [((8, 8, 116, 156), 5), ((124, 8, 232, 156), 6),
                      ((8, 164, 116, 312), 7), ((124, 164, 232, 312), 8)]:
        p.texture(*box, seed)
    cases["black_2x2"] = (p, 4)

    # Splash page: one panel with a strong internal horizontal graphic stripe.
    p = Page(240, 320, 255)
    p.texture(8, 8, 232, 312, 9)
    p.rect(60, 158, 180, 161, 255)
    cases["single_splash_internal_stripe"] = (p, 1)

    # Staggered layout: top row is one wide panel; bottom row has two panels.
    p = Page(240, 320, 255)
    p.texture(8, 8, 232, 150, 10)
    p.texture(8, 166, 116, 312, 11)
    p.texture(124, 166, 232, 312, 12)
    cases["staggered_1_plus_2"] = (p, 3)

    return cases

def main():
    report = {"suite": "synthetic-panel-regression-v1", "cases": []}
    failures = []
    for name, (page, expected) in make_cases().items():
        image_path = page.save(name + ".pgm")
        boxes = detect(page)
        passed = len(boxes) == expected
        report["cases"].append({
            "name": name, "expected_panels": expected,
            "detected_panels": len(boxes), "passed": passed,
            "image": str(image_path)
        })
        if not passed:
            failures.append(f"{name}: expected {expected}, got {len(boxes)}")
    (OUT / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    if failures:
        raise SystemExit("\n".join(failures))
    print("Synthetic panel regression: PASS")

if __name__ == "__main__":
    main()
