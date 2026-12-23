import { describe, expect, test } from 'bun:test';
import { routePanelDetection } from '../src/lib/panel/router';
import type { PanelRegion } from '../src/lib/types';

const WIDTH = 320;
const HEIGHT = 480;
const WHITE = 0xffffffff;
const BLACK = 0xff000000;

function setPixel(data: Uint32Array, x: number, y: number, color: number) {
  if (x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT) data[y * WIDTH + x] = color;
}

function line(data: Uint32Array, x1: number, y1: number, x2: number, y2: number, color = BLACK) {
  const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    setPixel(data, Math.round(x1 + (x2 - x1) * t), Math.round(y1 + (y2 - y1) * t), color);
  }
}

function rectangle(data: Uint32Array, left: number, top: number, right: number, bottom: number) {
  line(data, left, top, right, top);
  line(data, right, top, right, bottom);
  line(data, right, bottom, left, bottom);
  line(data, left, bottom, left, top);
}

function ellipse(data: Uint32Array, cx: number, cy: number, rx: number, ry: number) {
  for (let angle = 0; angle < Math.PI * 2; angle += 0.008) {
    setPixel(data, Math.round(cx + Math.cos(angle) * rx), Math.round(cy + Math.sin(angle) * ry), BLACK);
  }
}

function makePage(withBubbles: boolean): Uint32Array {
  const data = new Uint32Array(WIDTH * HEIGHT);
  data.fill(WHITE);

  // Three framed comic panels separated by clear, full-width white gutters.
  rectangle(data, 8, 8, 312, 145);
  rectangle(data, 8, 168, 312, 305);
  rectangle(data, 8, 328, 312, 472);

  // Sparse ink strokes provide panel content without introducing long separators.
  for (let i = 0; i < 9; i++) {
    line(data, 24 + i * 7, 42 + (i % 3) * 5, 38 + i * 7, 58 + (i % 3) * 5);
    line(data, 250 - i * 5, 205 + (i % 4) * 4, 260 - i * 5, 220 + (i % 4) * 4);
    line(data, 30 + i * 8, 370 + (i % 3) * 6, 43 + i * 8, 387 + (i % 3) * 6);
  }

  if (withBubbles) {
    // Speech bubbles and lettering remain strictly inside their parent panels.
    ellipse(data, 170, 82, 54, 25);
    line(data, 140, 101, 132, 112);
    line(data, 132, 112, 154, 104);
    ellipse(data, 110, 236, 48, 23);
    line(data, 82, 254, 75, 265);
    line(data, 75, 265, 96, 258);
    ellipse(data, 205, 406, 62, 28);
    line(data, 168, 428, 159, 440);
    line(data, 159, 440, 184, 431);
    for (const [cx, cy, width] of [[170, 82, 52], [110, 236, 44], [205, 406, 58]]) {
      for (let row = 0; row < 3; row++) {
        const y = cy - 7 + row * 7;
        line(data, cx - width / 2 + 5, y, cx + width / 2 - 5, y, BLACK);
      }
    }
  }

  return data;
}

function detect(data: Uint32Array): PanelRegion[] {
  return routePanelDetection(WIDTH, HEIGHT, data, false).regions;
}

describe('panel detection is isolated from speech-bubble content', () => {
  test('adding speech bubbles and lettering inside panels does not alter panel cuts', () => {
    const withoutBubbles = detect(makePage(false));
    const withBubbles = detect(makePage(true));

    expect(withoutBubbles.length).toBeGreaterThan(1);
    expect(withBubbles).toEqual(withoutBubbles);
  });
});
