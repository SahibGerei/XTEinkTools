import { describe, expect, test } from 'bun:test';
import { CUSTOM_DEVICE_ID, DEVICE_PROFILE_GROUPS, DEVICE_PROFILES, resolveDeviceProfile } from '../src/lib/deviceCatalog';

describe('Micro eReader device catalogue', () => {
  test('contains only the Banana Micro eReader group and its eight presets', () => {
    expect(DEVICE_PROFILE_GROUPS.map((group) => group.label)).toEqual(['Micro eReader']);
    expect(DEVICE_PROFILE_GROUPS[0]!.profiles).toHaveLength(8);
  });

  test('has unique ids and valid dimensions for every profile', () => {
    const profiles = DEVICE_PROFILE_GROUPS.flatMap((group) => group.profiles);
    expect(new Set(profiles.map((profile) => profile.id)).size).toBe(profiles.length);
    for (const profile of profiles) {
      expect(profile.width).toBeGreaterThan(0);
      expect(profile.height).toBeGreaterThan(0);
      expect(profile.diagonal ?? 0).toBeGreaterThan(0);
    }
  });

  test('preserves established Xteink dimensions and distinct model profiles', () => {
    expect(DEVICE_PROFILES.x3).toMatchObject({ width: 528, height: 792 });
    expect(DEVICE_PROFILES.x4).toMatchObject({ width: 480, height: 800 });
    expect(DEVICE_PROFILES.x4pro).toMatchObject({ width: 480, height: 800 });
    expect(DEVICE_PROFILES['x4-ultra']).toMatchObject({ width: 688, height: 1144 });
  });

  test('resolves Custom dimensions and keeps invalid or stale ids safe', () => {
    expect(resolveDeviceProfile(CUSTOM_DEVICE_ID, 600, 960)).toMatchObject({
      id: 'custom', label: 'Custom (600 × 960)', width: 600, height: 960,
    });
    expect(resolveDeviceProfile(CUSTOM_DEVICE_ID, 100, 9000)).toMatchObject({
      id: 'custom', width: 480, height: 800,
    });
    expect(resolveDeviceProfile('stale-profile-id', 480, 800)).toBe(DEVICE_PROFILES.x4);
  });

  test('includes the 684 × 1216 Metalio profile and Custom option', () => {
    expect(DEVICE_PROFILES['metalio-eink-4-plus']).toMatchObject({ width: 684, height: 1216 });
    expect(CUSTOM_DEVICE_ID).toBe('custom');
  });
});
