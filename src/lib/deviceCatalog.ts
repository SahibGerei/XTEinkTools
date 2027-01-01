// Device dimensions adapted from Banana Comic Converter's reader preset catalogue.
// Upstream: https://github.com/seethroughme/Banana-Comic-Converter
// Licence: MIT. Preserve this attribution when updating the catalogue.
import type { DeviceProfile } from './types';

export interface DeviceProfileGroup { id: string; label: string; profiles: DeviceProfile[] }
export const DEVICE_PROFILE_GROUPS: DeviceProfileGroup[] = [
  { id: 'micro-ereader', label: 'Micro eReader', profiles: [
    { id: 'x4', label: 'Xteink X4 (480 × 800)', width: 480, height: 800, diagonal: 4.26, display: 'bw' },
    { id: 'x4pro', label: 'Xteink X4 Pro (480 × 800)', width: 480, height: 800, diagonal: 4.26, display: 'bw' },
    { id: 'x3', label: 'Xteink X3 (528 × 792)', width: 528, height: 792, diagonal: 3.68, display: 'bw' },
    { id: 'x4-ultra', label: 'Xteink X4 Ultra (688 × 1144)', width: 688, height: 1144, diagonal: 4.3, display: 'bw' },
    { id: 'boox-picco', label: 'Boox Picco (480 × 800)', width: 480, height: 800, diagonal: 3.97, display: 'bw' },
    { id: 'metalio-eink-4', label: 'Metalio E Ink 4 (480 × 800)', width: 480, height: 800, diagonal: 3.97, display: 'bw' },
    { id: 'metalio-eink-4-plus', label: 'Metalio E Ink 4 Plus (684 × 1216)', width: 684, height: 1216, diagonal: 4.7, display: 'bw' },
    { id: 'eegoread-a4', label: 'Eegoread A4 (552 × 768)', width: 552, height: 768, diagonal: 3.98, display: 'bw' },
  ] },
  { id: 'kindle', label: 'Kindle', profiles: [
    { id: 'kindle-basic-6', label: 'Kindle 6" basic (1072 × 1448)', width: 1072, height: 1448, diagonal: 6, display: 'bw' },
    { id: 'kindle-paperwhite-68', label: 'Kindle Paperwhite 6.8" (1236 × 1648)', width: 1236, height: 1648, diagonal: 6.8, display: 'bw' },
    { id: 'kindle-oasis-7', label: 'Kindle Oasis 7" (1264 × 1680)', width: 1264, height: 1680, diagonal: 7, display: 'bw' },
    { id: 'kindle-colorsoft-7', label: 'Kindle Colorsoft 7" (1264 × 1680, colour)', width: 1264, height: 1680, diagonal: 7, display: 'color' },
    { id: 'kindle-scribe-102', label: 'Kindle Scribe 10.2" (1860 × 2480)', width: 1860, height: 2480, diagonal: 10.2, display: 'bw' },
  ] },
  { id: 'kobo', label: 'Kobo', profiles: [
    { id: 'kobo-clara-bw', label: 'Kobo Clara BW (1072 × 1448)', width: 1072, height: 1448, diagonal: 6, display: 'bw' },
    { id: 'kobo-clara-colour', label: 'Kobo Clara Colour (1072 × 1448, colour)', width: 1072, height: 1448, diagonal: 6, display: 'color' },
    { id: 'kobo-libra-2', label: 'Kobo Libra 2 (1264 × 1680)', width: 1264, height: 1680, diagonal: 7, display: 'bw' },
    { id: 'kobo-libra-colour', label: 'Kobo Libra Colour (1264 × 1680, colour)', width: 1264, height: 1680, diagonal: 7, display: 'color' },
    { id: 'kobo-sage-8', label: 'Kobo Sage 8" (1440 × 1920)', width: 1440, height: 1920, diagonal: 8, display: 'bw' },
    { id: 'kobo-elipsa-103', label: 'Kobo Elipsa 10.3" (1404 × 1872)', width: 1404, height: 1872, diagonal: 10.3, display: 'bw' },
  ] },
  { id: 'boox', label: 'Boox', profiles: [
    { id: 'boox-go-6', label: 'Boox Go 6 (1072 × 1448)', width: 1072, height: 1448, diagonal: 6, display: 'bw' },
    { id: 'boox-palma', label: 'Boox Palma (824 × 1648)', width: 824, height: 1648, diagonal: 6.13, display: 'bw' },
    { id: 'boox-note-air-103', label: 'Boox Note Air 10.3" (1404 × 1872)', width: 1404, height: 1872, diagonal: 10.3, display: 'bw' },
    { id: 'boox-tab-ultra', label: 'Boox Tab Ultra (1860 × 2480)', width: 1860, height: 2480, diagonal: 10.3, display: 'bw' },
    { id: 'boox-go-color-7', label: 'Boox Go Color 7 (1264 × 1680, colour)', width: 1264, height: 1680, diagonal: 7, display: 'color' },
    { id: 'boox-tab-ultra-c', label: 'Boox Tab Ultra C (1860 × 2480, colour)', width: 1860, height: 2480, diagonal: 10.3, display: 'color' },
  ] },
  { id: 'pocketbook', label: 'PocketBook', profiles: [
    { id: 'pocketbook-verse', label: 'PocketBook Verse / Basic Lux (758 × 1024)', width: 758, height: 1024, diagonal: 6, display: 'bw' },
    { id: 'pocketbook-verse-pro', label: 'PocketBook Verse Pro / Touch HD 3 (1072 × 1448)', width: 1072, height: 1448, diagonal: 6, display: 'bw' },
    { id: 'pocketbook-era', label: 'PocketBook Era (1264 × 1680)', width: 1264, height: 1680, diagonal: 7, display: 'bw' },
    { id: 'pocketbook-inkpad-4', label: 'PocketBook InkPad 4 (1404 × 1872)', width: 1404, height: 1872, diagonal: 7.8, display: 'bw' },
    { id: 'pocketbook-inkpad-lite', label: 'PocketBook InkPad Lite (825 × 1200)', width: 825, height: 1200, diagonal: 9.7, display: 'bw' },
    { id: 'pocketbook-inkpad-x', label: 'PocketBook InkPad X (1404 × 1872)', width: 1404, height: 1872, diagonal: 10.3, display: 'bw' },
    { id: 'pocketbook-color', label: 'PocketBook Color / Verse Pro Color (1072 × 1448, colour)', width: 1072, height: 1448, diagonal: 6, display: 'color' },
    { id: 'pocketbook-era-color', label: 'PocketBook Era Color (1264 × 1680, colour)', width: 1264, height: 1680, diagonal: 7, display: 'color' },
    { id: 'pocketbook-inkpad-color-3', label: 'PocketBook InkPad Color 3 (1404 × 1872, colour)', width: 1404, height: 1872, diagonal: 7.8, display: 'color' },
  ] },
  { id: 'other', label: 'Phone, tablet and other', profiles: [
    { id: 'phone-tablet', label: 'Phone or tablet screen (1080 × 1920, colour)', width: 1080, height: 1920, diagonal: 6, display: 'color' },
    { id: 'older-eink-6', label: 'Older 6" e-ink (758 × 1024)', width: 758, height: 1024, diagonal: 6, display: 'bw' },
  ] },
];

export const DEVICE_PROFILES: Record<string, DeviceProfile> = Object.fromEntries(
  DEVICE_PROFILE_GROUPS.flatMap((group) => group.profiles).map((profile) => [profile.id, profile])
) as Record<string, DeviceProfile>;
export const CUSTOM_DEVICE_ID = 'custom';
