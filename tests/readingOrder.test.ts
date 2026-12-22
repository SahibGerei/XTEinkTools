import { describe, expect, test } from 'bun:test';
import { sortVisualReadingOrder } from '../src/lib/readingOrder';

type Region = {
  id: string;
  kind: 'bubble' | 'sfx';
  left: number;
  top: number;
  right: number;
  bottom: number;
};

const region = (
  id: string,
  left: number,
  top: number,
  right: number,
  bottom: number,
  kind: Region['kind'] = 'bubble'
): Region => ({ id, kind, left, top, right, bottom });

const rect = (item: Region) => item;

describe('sortVisualReadingOrder', () => {
  test('keeps staggered bubbles in one visual row ordered left-to-right', () => {
    const input = [
      region('middle', 140, 118, 220, 174),
      region('right', 280, 91, 360, 145),
      region('left', 12, 104, 92, 162),
    ];
    expect(sortVisualReadingOrder(input, rect).map((x) => x.id)).toEqual([
      'left',
      'middle',
      'right',
    ]);
  });

  test('reverses the same visual row for manga RTL', () => {
    const input = [
      region('middle', 140, 118, 220, 174),
      region('right', 280, 91, 360, 145),
      region('left', 12, 104, 92, 162),
    ];
    expect(sortVisualReadingOrder(input, rect, true).map((x) => x.id)).toEqual([
      'right',
      'middle',
      'left',
    ]);
  });

  test('orders rows top-to-bottom even when a lower box is shorter', () => {
    const input = [
      region('lower', 10, 230, 90, 260),
      region('upper-right', 150, 100, 220, 150),
      region('upper-left', 10, 115, 90, 170),
    ];
    expect(sortVisualReadingOrder(input, rect).map((x) => x.id)).toEqual([
      'upper-left',
      'upper-right',
      'lower',
    ]);
  });

  test('sorts bubbles and free SFX together in the same reading sequence', () => {
    const input = [
      region('bubble-right', 210, 110, 290, 170, 'bubble'),
      region('sfx-left', 15, 95, 95, 150, 'sfx'),
      region('bubble-lower', 100, 230, 190, 280, 'bubble'),
    ];
    expect(sortVisualReadingOrder(input, rect).map((x) => x.id)).toEqual([
      'sfx-left',
      'bubble-right',
      'bubble-lower',
    ]);
  });

  test('uses the right-to-left sequence for mixed bubble and SFX regions', () => {
    const input = [
      region('bubble-right', 210, 110, 290, 170, 'bubble'),
      region('sfx-left', 15, 95, 95, 150, 'sfx'),
      region('bubble-lower', 100, 230, 190, 280, 'bubble'),
    ];
    expect(sortVisualReadingOrder(input, rect, true).map((x) => x.id)).toEqual([
      'bubble-right',
      'sfx-left',
      'bubble-lower',
    ]);
  });
});
