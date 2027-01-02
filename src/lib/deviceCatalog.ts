// Micro eReader profiles adapted from Banana Comic Converter.
// Upstream: https://github.com/seethroughme/Banana-Comic-Converter
// MIT attribution: Copyright (c) 2026 seethroughme. See upstream LICENSE; retain this notice.
import type { DeviceProfile } from './types';

export interface DeviceProfileGroup { id: string; label: string; profiles: DeviceProfile[] }
export const DEVICE_PROFILE_GROUPS: DeviceProfileGroup[] = [
  { id: 'micro-ereader', label: 'Micro eReader', profiles: [
    { id: 'x3', label: 'Xteink X3 (528 × 792)', width: 528, height: 792, diagonal: 3.68, display: 'bw' },
    { id: 'x4', label: 'Xteink X4 (480 × 800)', width: 480, height: 800, diagonal: 4.26, display: 'bw' },
    { id: 'x4pro', label: 'Xteink X4 Pro (480 × 800)', width: 480, height: 800, diagonal: 4.26, display: 'bw' },
    { id: 'x4-ultra', label: 'Xteink X4 Ultra (688 × 1144, 16 greys)', width: 688, height: 1144, diagonal: 4.3, display: 'bw' },
    { id: 'boox-picco', label: 'Boox Picco (480 × 800)', width: 480, height: 800, diagonal: 3.97, display: 'bw' },
    { id: 'metalio-eink-4', label: 'Metalio E Ink 4 (480 × 800)', width: 480, height: 800, diagonal: 3.97, display: 'bw' },
    { id: 'metalio-eink-4-plus', label: 'Metalio E Ink 4 Plus (684 × 1216)', width: 684, height: 1216, diagonal: 4.7, display: 'bw' },
    { id: 'eegoread-a4', label: 'Eegoread A4 (552 × 768)', width: 552, height: 768, diagonal: 3.98, display: 'bw' },
  ] },
];

export const DEVICE_PROFILES: Record<string, DeviceProfile> = Object.fromEntries(
  DEVICE_PROFILE_GROUPS.flatMap((group) => group.profiles).map((profile) => [profile.id, profile])
) as Record<string, DeviceProfile>;
export const CUSTOM_DEVICE_ID = 'custom';


/** Resolve a selectable profile, including the user-defined Custom profile. */
export function resolveDeviceProfile(deviceId: string, customWidth: number, customHeight: number): DeviceProfile {
  if (deviceId === CUSTOM_DEVICE_ID) {
    const width = Number.isInteger(customWidth) && customWidth >= 200 && customWidth <= 5000 ? customWidth : 480;
    const height = Number.isInteger(customHeight) && customHeight >= 200 && customHeight <= 5000 ? customHeight : 800;
    return { id: CUSTOM_DEVICE_ID, label: `Custom (${width} × ${height})`, width, height };
  }
  return DEVICE_PROFILES[deviceId] ?? DEVICE_PROFILES.x4!;
}
