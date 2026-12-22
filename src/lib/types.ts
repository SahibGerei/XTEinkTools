export type ToolKind = 'cbz' | 'pdf' | 'image' | 'video' | 'web' | 'compress' | 'panel';

export type DeviceId = 'x3' | 'x4' | 'x4pro';
export type AppLanguage = 'ru' | 'en' | 'zh';
export type ThemeMode = 'system' | 'light' | 'dark';
export type ScreenId = 'home' | 'settings' | 'batch' | 'appSettings';

export type OutputMode = '1-bit XTC' | '2-bit XTCH' | '1-bit BMP';
export type DitherAlgo = 'Stucki' | 'Atkinson' | 'Floyd-Steinberg' | 'None';
export type ScaleMode = 'Fit / white margins' | 'Fill / crop' | 'Stretch';
export type SplitMode = 'Off' | 'RTL' | 'LTR' | 'Manhwa strip';
export type ReadingOrientation = 'Portrait' | 'Landscape';
export type PanelOrder = 'Комикс (слева направо)' | 'Манга (справа налево)';

export interface DeviceProfile {
  id: DeviceId;
  label: string;
  width: number;
  height: number;
}

export const DEVICE_PROFILES: Record<DeviceId, DeviceProfile> = {
  x3: { id: 'x3', label: 'Xteink X3 · 528 × 792', width: 528, height: 792 },
  x4: { id: 'x4', label: 'Xteink X4 · 480 × 800', width: 480, height: 800 },
  x4pro: { id: 'x4pro', label: 'Xteink X4 Pro · 480 × 800', width: 480, height: 800 },
};

export interface ToolDef {
  titleKey: string;
  detailKey: string;
  kind: ToolKind;
}

export const TOOLS: ToolDef[] = [
  {
    titleKey: 'CBZ / CBR → XTC / XTCH',
    detailKey: 'Комиксы и манга из ZIP/CBZ и RAR/CBR; развороты, RTL/LTR, manhwa',
    kind: 'cbz',
  },
  {
    titleKey: 'PDF → XTC / XTCH',
    detailKey: 'Страницы PDF через системный PDF renderer',
    kind: 'pdf',
  },
  {
    titleKey: 'Изображения → XTC / XTCH / BMP',
    detailKey: 'Одиночные изображения и пакетная обработка',
    kind: 'image',
  },
  {
    titleKey: 'Видео → XTC / XTCH',
    detailKey: 'Извлечение кадров с заданным FPS',
    kind: 'video',
  },
  {
    titleKey: 'Веб-страницы → XTC / XTCH',
    detailKey: 'Снимок страницы по URL',
    kind: 'web',
  },
  {
    titleKey: 'XTC / XTCH → XTCZ',
    detailKey: 'Поблочное LZ4-сжатие в формате XTZ4',
    kind: 'compress',
  },
  {
    titleKey: 'Panel-by-panel · CBZ / CBR',
    detailKey: 'Автоматическое разделение страниц на панели и сборка книги',
    kind: 'panel',
  },
];

export interface ConversionOptions {
  mode: OutputMode;
  dither: DitherAlgo;
  scale: ScaleMode;
  split: SplitMode;
  panelOrder: PanelOrder;
  includeBubbleZooms: boolean;
  orientation: ReadingOrientation;
  flipClockwise: boolean;
  keepCoverPortrait: boolean;
  fps: number;
  url: string;
  imageZoom: number;
  imagePanX: number;
  imagePanY: number;
  outW: number;
  outH: number;
}

export type BubbleDetectionStatus = 'idle' | 'ready' | 'missing' | 'error';

export interface BubbleZoomItem {
  thumb: string;
  preview: string;
  originalPreview?: string;
  kind: 'bubble' | 'text';
  renderedPx?: number;
}

export interface GalleryResult {
  thumbnails: string[];
  selectedPage: string | null;
  textZooms: BubbleZoomItem[];
  bubbleStatus: BubbleDetectionStatus;
  totalCount: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface PanelRegion {
  left: number;
  top: number;
  right: number;
  bottom: number;
  polygon?: Point[];
}

export interface BatchLogEntry {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
}
