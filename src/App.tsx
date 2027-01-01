import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, Settings } from 'lucide-react';
import { AppSettingsView } from './components/AppSettingsView';
import { BatchView } from './components/BatchView';
import { HomeView } from './components/HomeView';
import { SettingsView } from './components/SettingsView';
import { loadCustomBubbleModelFile, resetBubbleDetector } from './lib/bubbleDetector';
import {
  buildSinglePreview,
  convertFilesToBytes,
  detectPanelBubbles,
  extractArchiveImages,
  extractPanelDescriptors,
  loadPanelDescriptorCanvas,
  renderLightThumbnail,
  renderPagePreviewPair,
  splitAllPages,
} from './lib/converter';
import {
  isDirectoryPickerSupported,
  pickSaveDirectory,
  saveBytesToDestination,
} from './lib/fileSave';
import type { DirectoryHandleLike } from './lib/fileSave';
import { detectInitialLanguage, tr } from './lib/i18n';
import { CUSTOM_DEVICE_ID, DEVICE_PROFILES, TOOLS } from './lib/types';
import type { PanelPageDescriptor } from './lib/converter';
import type {
  AppLanguage,
  BatchLogEntry,
  BubbleDetectionStatus,
  BubbleZoomItem,
  ConversionOptions,
  DeviceId,
  DitherAlgo,
  OutputMode,
  PanelOrder,
  ReadingOrientation,
  ScaleMode,
  ScreenId,
  SplitMode,
  ThemeMode,
  ToolDef,
} from './lib/types';

function readPref<T extends string>(key: string, fallback: T): T {
  try {
    const val = localStorage.getItem(key);
    return (val as T) || fallback;
  } catch {
    return fallback;
  }
}

function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore quota/private-mode storage errors
  }
}

function acceptForKind(kind: ToolDef['kind']): string {
  switch (kind) {
    case 'pdf':
      return 'application/pdf,.pdf';
    case 'image':
      return 'image/*';
    case 'video':
      return 'video/*';
    case 'compress':
      return '.xtc,.xtch,application/octet-stream';
    case 'cbz':
    case 'panel':
      return '.cbz,.cbr,.zip,.rar';
    default:
      return '*/*';
  }
}

function mapConversionError(err: unknown, language: AppLanguage): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg === 'RAR_UNSUPPORTED') {
    return tr(
      'RAR/CBR архивы не поддерживаются в чистом браузере. Пожалуйста, перепакуйте архив в CBZ/ZIP.',
      language
    );
  }
  if (msg === 'WEB_CORS_UNSUPPORTED') {
    return tr(
      'Веб-захват в браузере ограничен политикой CORS. Полный снимок произвольных внешних HTTPS-страниц требует нативного Android WebView или серверного рендерера.',
      language
    );
  }
  if (msg === 'INVALID_ARCHIVE') {
    return language === 'ru'
      ? 'Файл не распознан как ZIP/CBZ или RAR/CBR.'
      : language === 'zh'
        ? '无法识别为 ZIP/CBZ 或 RAR/CBR 压缩包。'
        : 'File is not recognized as a valid ZIP/CBZ or RAR/CBR archive.';
  }
  if (msg === 'NO_IMAGES_IN_ARCHIVE') {
    return language === 'ru'
      ? 'В архиве не найдены изображения.'
      : language === 'zh'
        ? '压缩包中未找到图像。'
        : 'No supported images found in archive.';
  }
  return msg;
}

export function App() {
  const [device, setDevice] = useState<DeviceId>(() => {
    const saved = readPref<DeviceId>('xteink_device', 'x4');
    return saved === CUSTOM_DEVICE_ID || DEVICE_PROFILES[saved] ? saved : 'x4';
  });
  const [customWidth, setCustomWidth] = useState<string>(() => { const n = Number(readPref('xteink_custom_width', '480')); return Number.isInteger(n) && n >= 200 && n <= 5000 ? String(n) : '480'; });
  const [customHeight, setCustomHeight] = useState<string>(() => { const n = Number(readPref('xteink_custom_height', '800')); return Number.isInteger(n) && n >= 200 && n <= 5000 ? String(n) : '800'; });
  const [language, setLanguage] = useState<AppLanguage>(() =>
    readPref<AppLanguage>('xteink_language', detectInitialLanguage())
  );
  const [themeMode, setThemeMode] = useState<ThemeMode>(() =>
    readPref<ThemeMode>('xteink_theme', 'system')
  );

  const [screen, setScreen] = useState<ScreenId>('home');
  const [selectedTool, setSelectedTool] = useState<ToolDef>(TOOLS[0]);
  const [files, setFiles] = useState<File[]>([]);

  // Conversion parameters
  const [mode, setMode] = useState<OutputMode>('1-bit XTC');
  const [dither, setDither] = useState<DitherAlgo>('Stucki');
  const [scale, setScale] = useState<ScaleMode>('Fit / white margins');
  const [split, setSplit] = useState<SplitMode>('Off');
  const [orientation, setOrientation] = useState<ReadingOrientation>('Portrait');
  const [flipClockwise, setFlipClockwise] = useState(true);
  const [keepCoverPortrait, setKeepCoverPortrait] = useState(false);
  const [panelOrder, setPanelOrder] = useState<PanelOrder>('Комикс (слева направо)');
  const [includeBubbleZooms, setIncludeBubbleZooms] = useState(true);
  const [fps, setFps] = useState('1.0');
  const [url, setUrl] = useState('');

  // Preview state
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [comicThumbnails, setComicThumbnails] = useState<string[]>([]);
  const [comicPageIndex, setComicPageIndex] = useState(0);
  const [panelThumbnails, setPanelThumbnails] = useState<string[]>([]);
  const [panelIndex, setPanelIndex] = useState(0);
  const [bubbleThumbnails, setBubbleThumbnails] = useState<BubbleZoomItem[]>([]);
  const [selectedBubbleIndex, setSelectedBubbleIndex] = useState<number | null>(null);
  const [bubbleStatus, setBubbleStatus] = useState<BubbleDetectionStatus>('idle');
  const [bubbleErrorDetail, setBubbleErrorDetail] = useState('');
  const [bubbleRetryTick, setBubbleRetryTick] = useState(0);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [previewPanX, setPreviewPanX] = useState(0);
  const [previewPanY, setPreviewPanY] = useState(0);
  const [imageZoom, setImageZoom] = useState(1);
  const [imagePanX, setImagePanX] = useState(0);
  const [imagePanY, setImagePanY] = useState(0);

  // Status & folder
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [statusKind, setStatusKind] = useState<'info' | 'success' | 'error'>('info');
  const [dirHandle, setDirHandle] = useState<DirectoryHandleLike | null>(null);
  const folderPickerSupported = isDirectoryPickerSupported();

  // Batch state
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [batchFolderSelected, setBatchFolderSelected] = useState(false);
  const [batchKind, setBatchKind] = useState<'cbz' | 'panel'>('cbz');
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchLog, setBatchLog] = useState<BatchLogEntry[]>([]);
  const batchStopRef = useRef(false);
  const logIdRef = useRef(1);

  // Caches to avoid re-decoding archives, re-computing thumbnails, or re-running bubble ONNX
  const rawComicPagesRef = useRef<{ key: string; pages: HTMLCanvasElement[] } | null>(null);
  const comicThumbsRef = useRef<{ key: string; thumbnails: string[] } | null>(null);
  const rawPanelsRef = useRef<{ key: string; panels: PanelPageDescriptor[] } | null>(null);
  const activePanelCanvasRef = useRef<{ key: string; index: number; canvas: HTMLCanvasElement } | null>(null);
  const panelThumbsRef = useRef<{ key: string; thumbnails: string[] } | null>(null);
  const selectedPanelPreviewRef = useRef<string | null>(null);
  const selectedPanelOriginalRef = useRef<string | null>(null);
  const bubbleCacheRef = useRef<
    Map<string, { items: BubbleZoomItem[]; status: BubbleDetectionStatus }>
  >(new Map());
  const singleSourceRef = useRef<{ key: string; source: HTMLCanvasElement } | null>(null);

  // Hidden file inputs
  const toolInputRef = useRef<HTMLInputElement>(null);
  const batchFilesInputRef = useRef<HTMLInputElement>(null);
  const batchFolderInputRef = useRef<HTMLInputElement>(null);

  const profile = device === CUSTOM_DEVICE_ID
    ? { id: CUSTOM_DEVICE_ID, label: 'Custom', width: Number.isInteger(Number(customWidth)) && Number(customWidth) >= 200 && Number(customWidth) <= 5000 ? Number(customWidth) : 480, height: Number.isInteger(Number(customHeight)) && Number(customHeight) >= 200 && Number(customHeight) <= 5000 ? Number(customHeight) : 800 }
    : DEVICE_PROFILES[device] ?? DEVICE_PROFILES.x4;
  const outW = profile.width;
  const outH = profile.height;

  // Persist prefs
  useEffect(() => {
    writePref('xteink_device', device);
  }, [device]);
  useEffect(() => { writePref('xteink_custom_width', customWidth); }, [customWidth]);
  useEffect(() => { writePref('xteink_custom_height', customHeight); }, [customHeight]);
  useEffect(() => {
    writePref('xteink_language', language);
  }, [language]);
  useEffect(() => {
    writePref('xteink_theme', themeMode);
  }, [themeMode]);

  // Apply theme class to <html>
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = themeMode === 'dark' || (themeMode === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [themeMode]);

  const handlePickSaveFolder = useCallback(async () => {
    if (!folderPickerSupported) {
      setStatusKind('info');
      setStatus(
        tr(
          'Прямой доступ к папке не поддерживается в этом окне — файлы будут скачиваться напрямую.',
          language
        )
      );
      return;
    }
    try {
      const handle = await pickSaveDirectory();
      if (handle) {
        setDirHandle(handle);
        setStatusKind('success');
        setStatus(`${tr('XTEink — доступ сохранён', language)} (${handle.name})`);
      }
    } catch (err) {
      // User canceled or iframe blocked showDirectoryPicker
      if (err instanceof Error && err.name === 'AbortError') return;
      setStatusKind('info');
      setStatus(
        tr(
          'Прямой доступ к папке не поддерживается в этом окне — файлы будут скачиваться напрямую.',
          language
        )
      );
    }
  }, [folderPickerSupported, language]);

  const handleSelectTool = useCallback(
    (tool: ToolDef) => {
      setSelectedTool(tool);
      setFiles([]);
      setComicThumbnails([]);
      setPanelThumbnails([]);
      setBubbleThumbnails([]);
      setSelectedBubbleIndex(null);
      setBubbleStatus('idle');
      setPreviewUrl(null);
      setOriginalUrl(null);
      setComicPageIndex(0);
      setPanelIndex(0);
      setPreviewZoom(1);
      setPreviewPanX(0);
      setPreviewPanY(0);
      setImageZoom(1);
      setImagePanX(0);
      setImagePanY(0);
      if (tool.kind !== 'image' && mode === '1-bit BMP') {
        setMode('1-bit XTC');
      }
      setStatusKind('info');
      setStatus(tr(tool.detailKey, language));
      rawComicPagesRef.current = null;
      comicThumbsRef.current = null;
      rawPanelsRef.current = null;
      activePanelCanvasRef.current = null;
      panelThumbsRef.current = null;
      selectedPanelPreviewRef.current = null;
      selectedPanelOriginalRef.current = null;
      bubbleCacheRef.current.clear();
      singleSourceRef.current = null;
      setScreen('settings');
    },
    [language, mode]
  );

  const handleToolFilesPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (picked.length === 0) return;
    setFiles(picked);
    setComicPageIndex(0);
    setPanelIndex(0);
    setSelectedBubbleIndex(null);
    setBubbleStatus('idle');
    setPreviewUrl(null);
    setOriginalUrl(null);
    setComicThumbnails([]);
    setPanelThumbnails([]);
    setBubbleThumbnails([]);
    setPreviewZoom(1);
    setPreviewPanX(0);
    setPreviewPanY(0);
    setImageZoom(1);
    setImagePanX(0);
    setImagePanY(0);
    rawComicPagesRef.current = null;
    comicThumbsRef.current = null;
    rawPanelsRef.current = null;
    activePanelCanvasRef.current = null;
    panelThumbsRef.current = null;
    selectedPanelPreviewRef.current = null;
    selectedPanelOriginalRef.current = null;
    bubbleCacheRef.current.clear();
    singleSourceRef.current = null;
    setStatusKind('info');
    setStatus(`${tr('Выбрано файлов:', language)} ${picked.length}`);
  };

  // Instant live preview for selected page/panel/image + progressive background thumbnails + cached bubble zooms
  useEffect(() => {
    if (screen !== 'settings') return;
    const file = files[0];
    if (!file || selectedTool.kind === 'web' || selectedTool.kind === 'compress') {
      setPreviewUrl(null);
      setOriginalUrl(null);
      setComicThumbnails([]);
      setPanelThumbnails([]);
      setBubbleThumbnails([]);
      setSelectedBubbleIndex(null);
      setBubbleStatus('idle');
      setPreviewLoading(false);
      return;
    }

    let cancelled = false;
    const fileKey = `${file.name}:${file.size}:${file.lastModified}`;
    const opts: ConversionOptions = {
      mode,
      dither,
      scale,
      split,
      panelOrder,
      includeBubbleZooms: true,
      orientation,
      flipClockwise,
      keepCoverPortrait,
      fps: parseFloat(fps) || 1,
      url,
      imageZoom,
      imagePanX,
      imagePanY,
      outW,
      outH,
    };

    const thumbTimers: number[] = [];
    const streamLightThumbnails = (
      pages: HTMLCanvasElement[],
      activeIndex: number,
      cacheKey: string,
      cacheRef: React.MutableRefObject<{ key: string; thumbnails: string[] } | null>,
      setter: React.Dispatch<React.SetStateAction<string[]>>
    ) => {
      let next: string[];
      if (cacheRef.current?.key === cacheKey && cacheRef.current.thumbnails.length === pages.length) {
        next = cacheRef.current.thumbnails;
      } else {
        next = new Array<string>(pages.length).fill('');
      }

      // Keep only a small neighborhood around the active item in memory.
      // Distant items remain selectable and are rendered when the user navigates to them.
      const RADIUS = 4;
      const first = Math.max(0, activeIndex - RADIUS);
      const last = Math.min(pages.length - 1, activeIndex + RADIUS);
      for (let i = 0; i < next.length; i++) {
        if (i < first || i > last) next[i] = '';
      }
      cacheRef.current = { key: cacheKey, thumbnails: next };
      setter([...next]);

      let idx = first;
      const BATCH_SIZE = 3;
      const pump = () => {
        if (cancelled) return;
        let processed = 0;
        while (idx <= last && processed < BATCH_SIZE) {
          if (!next[idx]) {
            next[idx] = renderLightThumbnail(pages[idx], idx, opts);
            processed++;
          }
          idx++;
        }
        cacheRef.current = { key: cacheKey, thumbnails: next };
        setter([...next]);
        while (idx <= last && next[idx]) idx++;
        if (idx <= last) thumbTimers.push(window.setTimeout(pump, 16));
      };
      thumbTimers.push(window.setTimeout(pump, 0));
    };

    const streamDescriptorThumbnails = (
      descriptors: PanelPageDescriptor[],
      activeIndex: number,
      cacheKey: string,
      cacheRef: React.MutableRefObject<{ key: string; thumbnails: string[] } | null>,
      setter: React.Dispatch<React.SetStateAction<string[]>>,
      documentKey: string,
      renderOpts: ConversionOptions
    ) => {
      let next =
        cacheRef.current?.key === cacheKey && cacheRef.current.thumbnails.length === descriptors.length
          ? cacheRef.current.thumbnails
          : new Array<string>(descriptors.length).fill('');
      const radius = 4;
      const first = Math.max(0, activeIndex - radius);
      const last = Math.min(descriptors.length - 1, activeIndex + radius);
      for (let i = 0; i < next.length; i++) if (i < first || i > last) next[i] = '';
      cacheRef.current = { key: cacheKey, thumbnails: next };
      setter([...next]);

      let idx = first;
      const pump = async () => {
        if (cancelled) return;
        let processed = 0;
        while (idx <= last && processed < 2) {
          if (!next[idx]) {
            const cachedPanel = activePanelCanvasRef.current;
            const cached =
              cachedPanel && cachedPanel.key === documentKey && cachedPanel.index === idx
                ? cachedPanel.canvas
                : null;
            const canvas = cached ?? await loadPanelDescriptorCanvas(descriptors[idx]);
            next[idx] = renderLightThumbnail(canvas, idx, renderOpts);
            if (!cached) {
              canvas.width = 0;
              canvas.height = 0;
            }
            processed++;
          }
          idx++;
        }
        cacheRef.current = { key: cacheKey, thumbnails: next };
        setter([...next]);
        while (idx <= last && next[idx]) idx++;
        if (idx <= last) thumbTimers.push(window.setTimeout(() => void pump(), 16));
      };
      thumbTimers.push(window.setTimeout(() => void pump(), 0));
    };

    const run = async () => {
      setPreviewLoading(true);
      try {
        if (selectedTool.kind === 'cbz') {
          let rawPages =
            rawComicPagesRef.current?.key === fileKey ? rawComicPagesRef.current.pages : undefined;
          if (!rawPages) {
            setStatusKind('info');
            setStatus(tr('Распаковка архива…', language));
            rawPages = await extractArchiveImages(file);
            if (cancelled) return;
            rawComicPagesRef.current = { key: fileKey, pages: rawPages };
          }
          const splitPages = splitAllPages(rawPages, opts.split, opts.outW, opts.outH);
          const clampedIdx = Math.max(0, Math.min(comicPageIndex, splitPages.length - 1));

          // 1) Immediately render only the active page in the dither Web Worker
          const pair = await renderPagePreviewPair(splitPages[clampedIdx], clampedIdx, opts, false);
          if (cancelled) return;
          setPreviewUrl(pair.previewUrl);
          setOriginalUrl(pair.originalUrl);
          setPanelThumbnails([]);
          setBubbleThumbnails([]);
          setSelectedBubbleIndex(null);
          setBubbleStatus('idle');
          setPreviewLoading(false);

          // 2) Stream lightweight undithered thumbnails in background
          const thumbKey = `${fileKey}:${split}:${orientation}:${flipClockwise}:${keepCoverPortrait}`;
          streamLightThumbnails(splitPages, clampedIdx, thumbKey, comicThumbsRef, setComicThumbnails);
        } else if (selectedTool.kind === 'panel') {
          const panelKey = `${fileKey}:${panelOrder}`;
          let rawPanels =
            rawPanelsRef.current?.key === panelKey ? rawPanelsRef.current.panels : undefined;
          if (!rawPanels) {
            setStatusKind('info');
            setStatus(tr('Распаковка архива и анализ панелей…', language));
            rawPanels = await extractPanelDescriptors(file, panelOrder, (msg) => {
              if (!cancelled) {
                setStatusKind('info');
                setStatus(`${tr('Распаковка архива и анализ панелей…', language)} (${msg})`);
              }
            });
            if (cancelled) return;
            rawPanelsRef.current = { key: panelKey, panels: rawPanels };
            activePanelCanvasRef.current = null;
            bubbleCacheRef.current.clear();
          }
          const clampedIdx = Math.max(0, Math.min(panelIndex, rawPanels.length - 1));
          const cachedActivePanel = activePanelCanvasRef.current;
          let activePanel =
            cachedActivePanel && cachedActivePanel.key === panelKey && cachedActivePanel.index === clampedIdx
              ? cachedActivePanel.canvas
              : null;
          if (!activePanel) {
            activePanel = await loadPanelDescriptorCanvas(rawPanels[clampedIdx]);
            activePanelCanvasRef.current = { key: panelKey, index: clampedIdx, canvas: activePanel };
          }

          // 1) Decode only the selected panel; all other pages remain compressed source blobs.
          const pair = await renderPagePreviewPair(activePanel, clampedIdx, opts, true);
          if (cancelled) return;
          selectedPanelPreviewRef.current = pair.previewUrl;
          selectedPanelOriginalRef.current = pair.originalUrl;
          setPreviewUrl(pair.previewUrl);
          setOriginalUrl(pair.originalUrl);
          setSelectedBubbleIndex(null);
          setComicThumbnails([]);
          setStatusKind('info');
          setStatus(`${tr('Анализ панелей завершён', language)} · ${rawPanels.length}`);
          setPreviewLoading(false);

          // 2) Stream lightweight undithered thumbnails in background
          const thumbKey = `${panelKey}:${orientation}:${flipClockwise}:${keepCoverPortrait}`;
          streamDescriptorThumbnails(
            rawPanels,
            clampedIdx,
            thumbKey,
            panelThumbsRef,
            setPanelThumbnails,
            panelKey,
            opts
          );

          // The cover is intentionally not analyzed for speech bubbles.
          if (clampedIdx === 0) {
            setBubbleThumbnails([]);
            setBubbleStatus('idle');
            setBubbleErrorDetail('');
          } else {
            // Check bubble cache first; otherwise run ONNX detection in background.
            const bubbleKey = `${panelKey}:${clampedIdx}:${outW}x${outH}:${mode}:${dither}:${orientation}:${flipClockwise}:${keepCoverPortrait}`;
            const cachedBubble = bubbleCacheRef.current.get(bubbleKey);
            if (cachedBubble && cachedBubble.status === 'ready') {
              // Refresh LRU position so recently visited panels stay cached.
              bubbleCacheRef.current.delete(bubbleKey);
              bubbleCacheRef.current.set(bubbleKey, cachedBubble);
              setBubbleThumbnails(cachedBubble.items);
              setBubbleStatus(cachedBubble.status);
              setBubbleErrorDetail('');
            } else {
              setBubbleThumbnails([]);
              const res = await detectPanelBubbles(activePanel, clampedIdx, opts);
              if (cancelled) return;
              if (res.status === 'ready') {
                bubbleCacheRef.current.set(bubbleKey, res);
                // Zoom previews are PNG data URLs; retain only a tiny LRU cache.
                // This prevents a long comic from keeping every panel's bubble crops in RAM.
                while (bubbleCacheRef.current.size > 3) {
                  const oldestKey = bubbleCacheRef.current.keys().next().value;
                  if (oldestKey === undefined) break;
                  bubbleCacheRef.current.delete(oldestKey);
                }
                setBubbleErrorDetail('');
              } else {
                setBubbleErrorDetail(res.errorDetail ?? '');
              }
              setBubbleThumbnails(res.items);
              setBubbleStatus(res.status);
            }
          }
        } else {
          const srcKey = `${fileKey}:${selectedTool.kind}`;
          const cached =
            singleSourceRef.current?.key === srcKey ? singleSourceRef.current.source : undefined;
          if (!cached && selectedTool.kind === 'pdf') {
            setStatusKind('info');
            setStatus(tr('Чтение страницы PDF…', language));
          } else if (!cached && selectedTool.kind === 'video') {
            setStatusKind('info');
            setStatus(tr('Чтение кадра видео…', language));
          }
          const { previewUrl: nextUrl, originalUrl: nextOrig, source } = await buildSinglePreview(
            file,
            selectedTool.kind,
            opts,
            cached
          );
          if (cancelled) return;
          if (source) {
            singleSourceRef.current = { key: srcKey, source };
          }
          setPreviewUrl(nextUrl);
          setOriginalUrl(nextOrig);
          setComicThumbnails([]);
          setPanelThumbnails([]);
          setBubbleThumbnails([]);
          setSelectedBubbleIndex(null);
          setBubbleStatus('idle');
        }
      } catch (err) {
        if (cancelled) return;
        setPreviewUrl(null);
        setOriginalUrl(null);
        setComicThumbnails([]);
        setPanelThumbnails([]);
        setBubbleThumbnails([]);
        setSelectedBubbleIndex(null);
        setBubbleStatus('idle');
        setStatusKind('error');
        setStatus(mapConversionError(err, language));
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    };

    const timer = window.setTimeout(run, 40);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      for (const id of thumbTimers) window.clearTimeout(id);
    };
  }, [
    screen,
    files,
    selectedTool.kind,
    mode,
    dither,
    scale,
    split,
    panelOrder,
    orientation,
    flipClockwise,
    keepCoverPortrait,
    outW,
    outH,
    comicPageIndex,
    panelIndex,
    imageZoom,
    imagePanX,
    imagePanY,
    language,
    fps,
    url,
    bubbleRetryTick,
  ]);

  const handleConvert = async () => {
    if (busy) return;
    setBusy(true);
    setStatusKind('info');
    setStatus(tr('Конвертация…', language));
    try {
      const opts: ConversionOptions = {
        mode,
        dither,
        scale,
        split,
        panelOrder,
        includeBubbleZooms,
        orientation,
        flipClockwise,
        keepCoverPortrait,
        fps: parseFloat(fps) || 1,
        url,
        imageZoom,
        imagePanX,
        imagePanY,
        outW,
        outH,
      };
      const { bytes, fileName, bubbleZoomCount, bubbleStatus: exportBubbleStatus } =
        await convertFilesToBytes(
          selectedTool.kind,
          files,
          opts,
          (msg) => setStatus(`${tr('Конвертация…', language)} ${msg}`)
        );
      const saved = await saveBytesToDestination(bytes, fileName, dirHandle);
      setStatusKind('success');
      const kb = (bytes.byteLength / 1024).toFixed(1);
      let bubbleSummary = '';
      if (selectedTool.kind === 'panel' && includeBubbleZooms) {
        if (exportBubbleStatus === 'missing' || exportBubbleStatus === 'error') {
          bubbleSummary = ` · ${tr('без автозума баблов (модель недоступна)', language)}`;
        } else if (typeof bubbleZoomCount === 'number' && bubbleZoomCount > 0) {
          bubbleSummary = ` · +${bubbleZoomCount} ${tr('увеличенных баблов', language)}`;
        }
      }
      setStatus(
        saved.method === 'folder'
          ? `${tr('Сохранить', language)}: ${saved.fileName} → XTEink (${kb} KB)${bubbleSummary}`
          : `${saved.fileName} (${kb} KB)${bubbleSummary}`
      );
    } catch (err) {
      setStatusKind('error');
      setStatus(mapConversionError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const appendBatchLog = (text: string, kind: BatchLogEntry['kind'] = 'info') => {
    setBatchLog((prev) => [...prev, { id: logIdRef.current++, text, kind }]);
  };

  const handleBatchFilesPicked = (e: React.ChangeEvent<HTMLInputElement>, isFolder: boolean) => {
    const picked = Array.from(e.target.files ?? []).filter((f) => {
      const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
      return ext === 'cbz' || ext === 'cbr' || ext === 'zip' || ext === 'rar';
    });
    e.target.value = '';
    setBatchFiles(picked);
    setBatchFolderSelected(isFolder);
    setBatchLog([
      {
        id: logIdRef.current++,
        text: isFolder
          ? `${tr('Выбрана папка источника', language)} · ${tr('Выбрано архивов:', language)} ${picked.length}`
          : `${tr('Выбрано архивов:', language)} ${picked.length}`,
        kind: 'info',
      },
    ]);
  };

  const handleStartBatch = async () => {
    if (batchRunning || batchFiles.length === 0) return;
    setBatchRunning(true);
    batchStopRef.current = false;
    setBatchLog([]);

    let ok = 0;
    let failed = 0;
    const effectiveMode: OutputMode = mode === '1-bit BMP' ? '1-bit XTC' : mode;

    const opts: ConversionOptions = {
      mode: effectiveMode,
      dither,
      scale,
      split,
      panelOrder,
      includeBubbleZooms,
      orientation,
      flipClockwise,
      keepCoverPortrait,
      fps: 1,
      url: '',
      imageZoom: 1,
      imagePanX: 0,
      imagePanY: 0,
      outW,
      outH,
    };

    for (let i = 0; i < batchFiles.length; i++) {
      if (batchStopRef.current) {
        appendBatchLog(
          language === 'ru'
            ? 'Обработка остановлена пользователем.'
            : language === 'zh'
              ? '用户已停止处理。'
              : 'Processing stopped by user.',
          'info'
        );
        break;
      }
      const f = batchFiles[i];
      appendBatchLog(`[${i + 1}/${batchFiles.length}] ${f.name} — ${tr('Обработка…', language)}`);
      try {
        const { bytes, fileName, bubbleZoomCount, bubbleStatus: exportBubbleStatus } =
          await convertFilesToBytes(batchKind, [f], opts);
        await saveBytesToDestination(bytes, fileName, dirHandle);
        ok++;
        let suffix = '';
        if (batchKind === 'panel' && includeBubbleZooms) {
          if (exportBubbleStatus === 'missing' || exportBubbleStatus === 'error') {
            suffix = ` · ${tr('без автозума баблов (модель недоступна)', language)}`;
          } else if (typeof bubbleZoomCount === 'number' && bubbleZoomCount > 0) {
            suffix = ` · +${bubbleZoomCount} ${tr('увеличенных баблов', language)}`;
          }
        }
        appendBatchLog(`✓ ${fileName}${suffix}`, 'success');
      } catch (err) {
        failed++;
        appendBatchLog(`✕ ${f.name}: ${mapConversionError(err, language)}`, 'error');
      }
    }

    appendBatchLog(
      `${tr('Успешно', language)}: ${ok} · ${tr('Ошибок', language)}: ${failed} · ${tr('Всего', language)}: ${batchFiles.length}`,
      failed > 0 ? 'info' : 'success'
    );
    setBatchRunning(false);
  };

  const screenTitle =
    screen === 'home'
      ? 'XTEink Tools'
      : screen === 'batch'
        ? tr('Пакетная конвертация', language)
        : screen === 'appSettings'
          ? tr('Настройки приложения', language)
          : tr('Настройки конвертации', language);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Hidden native inputs */}
      <input
        ref={toolInputRef}
        type="file"
        multiple={selectedTool.kind === 'image'}
        accept={acceptForKind(selectedTool.kind)}
        onChange={handleToolFilesPicked}
        className="hidden"
      />
      <input
        ref={batchFilesInputRef}
        type="file"
        multiple
        accept=".cbz,.cbr,.zip,.rar"
        onChange={(e) => handleBatchFilesPicked(e, false)}
        className="hidden"
      />
      <input
        ref={batchFolderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        onChange={(e) => handleBatchFilesPicked(e, true)}
        className="hidden"
      />

      {/* Top Bar — 3-zone contract */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            {screen !== 'home' && (
              <button
                type="button"
                aria-label={tr('Назад', language)}
                disabled={batchRunning}
                onClick={() => setScreen('home')}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!batchRunning) setScreen('home');
              }}
              className="truncate font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-100"
            >
              {screenTitle}
            </button>
          </div>

          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex dark:text-slate-400">
            <button
              type="button"
              disabled={batchRunning}
              onClick={() => setScreen('home')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 dark:hover:text-slate-100 ${
                screen === 'home' ? 'text-slate-900 dark:text-slate-100' : ''
              }`}
            >
              {tr('Главная', language)}
            </button>
            <button
              type="button"
              disabled={batchRunning}
              onClick={() => setScreen('batch')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 dark:hover:text-slate-100 ${
                screen === 'batch' ? 'text-slate-900 dark:text-slate-100' : ''
              }`}
            >
              {tr('Пакетная конвертация', language)}
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              disabled={batchRunning}
              onClick={() => setScreen('appSettings')}
              aria-label={tr('Настройки приложения', language)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <Settings className="h-4.5 w-4.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {screen === 'home' && (
          <HomeView
            language={language}
            device={device}
            savedFolderName={dirHandle?.name ?? null}
            folderPickerSupported={folderPickerSupported}
            onSelectTool={handleSelectTool}
            onPickSaveFolder={handlePickSaveFolder}
            onOpenBatch={() => {
              setBatchLog([]);
              setScreen('batch');
            }}
            onOpenAppSettings={() => setScreen('appSettings')}
          />
        )}

        {screen === 'appSettings' && (
          <AppSettingsView
            device={device}
            onDeviceChange={setDevice}
            customWidth={customWidth}
            customHeight={customHeight}
            onCustomWidthChange={setCustomWidth}
            onCustomHeightChange={setCustomHeight}
            language={language}
            onLanguageChange={setLanguage}
            themeMode={themeMode}
            onThemeModeChange={setThemeMode}
          />
        )}

        {screen === 'batch' && (
          <BatchView
            language={language}
            files={batchFiles}
            folderSelected={batchFolderSelected}
            onPickFiles={() => batchFilesInputRef.current?.click()}
            onPickFolder={() => batchFolderInputRef.current?.click()}
            savedFolderName={dirHandle?.name ?? null}
            folderPickerSupported={folderPickerSupported}
            onPickOutputFolder={handlePickSaveFolder}
            batchKind={batchKind}
            onBatchKindChange={setBatchKind}
            mode={mode}
            onModeChange={setMode}
            dither={dither}
            onDitherChange={setDither}
            scale={scale}
            onScaleChange={setScale}
            split={split}
            onSplitChange={setSplit}
            orientation={orientation}
            onOrientationChange={setOrientation}
            flipClockwise={flipClockwise}
            onFlipClockwiseChange={setFlipClockwise}
            keepCoverPortrait={keepCoverPortrait}
            onKeepCoverPortraitChange={setKeepCoverPortrait}
            panelOrder={panelOrder}
            onPanelOrderChange={setPanelOrder}
            includeBubbleZooms={includeBubbleZooms}
            onIncludeBubbleZoomsChange={setIncludeBubbleZooms}
            running={batchRunning}
            log={batchLog}
            onStart={handleStartBatch}
            onStop={() => {
              batchStopRef.current = true;
            }}
            onClearLog={() => setBatchLog([])}
          />
        )}

        {screen === 'settings' && (
          <SettingsView
            tool={selectedTool}
            language={language}
            outW={outW}
            outH={outH}
            files={files}
            mode={mode}
            onModeChange={setMode}
            dither={dither}
            onDitherChange={setDither}
            scale={scale}
            onScaleChange={setScale}
            split={split}
            onSplitChange={(v) => {
              setSplit(v);
              setComicPageIndex(0);
            }}
            orientation={orientation}
            onOrientationChange={(v) => {
              setOrientation(v);
              setComicPageIndex(0);
              setPanelIndex(0);
            }}
            flipClockwise={flipClockwise}
            onFlipClockwiseChange={setFlipClockwise}
            keepCoverPortrait={keepCoverPortrait}
            onKeepCoverPortraitChange={setKeepCoverPortrait}
            panelOrder={panelOrder}
            onPanelOrderChange={(v) => {
              setPanelOrder(v);
              setPanelIndex(0);
            }}
            includeBubbleZooms={includeBubbleZooms}
            onIncludeBubbleZoomsChange={setIncludeBubbleZooms}
            fps={fps}
            onFpsChange={setFps}
            url={url}
            onUrlChange={setUrl}
            savedFolderName={dirHandle?.name ?? null}
            folderPickerSupported={folderPickerSupported}
            onPickSaveFolder={handlePickSaveFolder}
            onPickFiles={() => toolInputRef.current?.click()}
            busy={busy}
            previewLoading={previewLoading}
            previewUrl={previewUrl}
            originalUrl={originalUrl}
            comicThumbnails={comicThumbnails}
            comicPageIndex={comicPageIndex}
            onSelectComicPage={(idx) => {
              setComicPageIndex(idx);
              setPreviewZoom(1);
              setPreviewPanX(0);
              setPreviewPanY(0);
            }}
            panelThumbnails={panelThumbnails}
            panelIndex={panelIndex}
            onSelectPanel={(idx) => {
              setSelectedBubbleIndex(null);
              if (idx === panelIndex && selectedPanelPreviewRef.current) {
                setPreviewUrl(selectedPanelPreviewRef.current);
                setOriginalUrl(selectedPanelOriginalRef.current);
              } else {
                setPanelIndex(idx);
              }
              setPreviewZoom(1);
              setPreviewPanX(0);
              setPreviewPanY(0);
            }}
            bubbleThumbnails={bubbleThumbnails}
            selectedBubbleIndex={selectedBubbleIndex}
            bubbleStatus={bubbleStatus}
            bubbleErrorDetail={bubbleErrorDetail}
            onRetryBubbleModel={() => {
              resetBubbleDetector();
              bubbleCacheRef.current.clear();
              setBubbleErrorDetail('');
              setBubbleStatus('idle');
              setBubbleRetryTick((t) => t + 1);
            }}
            onLoadBubbleModelFile={(f) => {
              void loadCustomBubbleModelFile(f)
                .then(() => {
                  bubbleCacheRef.current.clear();
                  setBubbleErrorDetail('');
                  setBubbleStatus('idle');
                  setBubbleRetryTick((t) => t + 1);
                })
                .catch((err) => {
                  setBubbleStatus('error');
                  setBubbleErrorDetail(err instanceof Error ? err.message : String(err));
                });
            }}
            onSelectBubble={(idx) => {
              const item = bubbleThumbnails[idx];
              if (!item) return;
              setSelectedBubbleIndex(idx);
              setPreviewUrl(item.preview);
              setOriginalUrl(item.originalPreview ?? null);
              setPreviewZoom(1);
              setPreviewPanX(0);
              setPreviewPanY(0);
            }}
            previewZoom={previewZoom}
            previewPanX={previewPanX}
            previewPanY={previewPanY}
            onPreviewTransform={(z, px, py) => {
              setPreviewZoom(z);
              setPreviewPanX(px);
              setPreviewPanY(py);
            }}
            onResetPreview={() => {
              setPreviewZoom(1);
              setPreviewPanX(0);
              setPreviewPanY(0);
            }}
            imageZoom={imageZoom}
            imagePanX={imagePanX}
            imagePanY={imagePanY}
            onImageTransform={(z, px, py) => {
              setImageZoom(z);
              setImagePanX(px);
              setImagePanY(py);
            }}
            onResetImage={() => {
              setImageZoom(1);
              setImagePanX(0);
              setImagePanY(0);
            }}
            status={status}
            statusKind={statusKind}
            onConvert={handleConvert}
          />
        )}
      </main>
    </div>
  );
}

export default App;
