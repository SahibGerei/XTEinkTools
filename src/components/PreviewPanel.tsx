import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { tr } from '../lib/i18n';
import type { AppLanguage, BubbleDetectionStatus, BubbleZoomItem, ToolKind } from '../lib/types';

interface PreviewPanelProps {
  kind: ToolKind;
  language: AppLanguage;
  outW: number;
  outH: number;
  hasFiles: boolean;
  loading: boolean;
  previewUrl: string | null;
  originalUrl: string | null;
  comicThumbnails: string[];
  comicPageIndex: number;
  onSelectComicPage: (idx: number) => void;
  panelThumbnails: string[];
  panelIndex: number;
  onSelectPanel: (idx: number) => void;
  bubbleThumbnails: BubbleZoomItem[];
  selectedBubbleIndex: number | null;
  bubbleStatus: BubbleDetectionStatus;
  bubbleErrorDetail?: string;
  onRetryBubbleModel?: () => void;
  onLoadBubbleModelFile?: (file: File) => void;
  onSelectBubble: (idx: number) => void;
  previewZoom: number;
  previewPanX: number;
  previewPanY: number;
  onPreviewTransform: (zoom: number, panX: number, panY: number) => void;
  onResetPreview: () => void;
  imageZoom: number;
  imagePanX: number;
  imagePanY: number;
  onImageTransform: (zoom: number, panX: number, panY: number) => void;
  onResetImage: () => void;
  onPickFiles: () => void;
}

export function PreviewPanel({
  kind,
  language,
  outW,
  outH,
  hasFiles,
  loading,
  previewUrl,
  originalUrl,
  comicThumbnails,
  comicPageIndex,
  onSelectComicPage,
  panelThumbnails,
  panelIndex,
  onSelectPanel,
  bubbleThumbnails,
  selectedBubbleIndex,
  bubbleStatus,
  bubbleErrorDetail,
  onRetryBubbleModel,
  onLoadBubbleModelFile,
  onSelectBubble,
  previewZoom,
  previewPanX,
  previewPanY,
  onPreviewTransform,
  onResetPreview,
  imageZoom,
  imagePanX,
  imagePanY,
  onImageTransform,
  onResetImage,
  onPickFiles,
}: PreviewPanelProps) {
  const [showOriginal, setShowOriginal] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // Smooth transient gesture transform for image mode (CSS transform until release/idle)
  const [imgGesture, setImgGesture] = useState<{ dx: number; dy: number; scale: number } | null>(
    null
  );
  const imgGestureRef = useRef<{ dx: number; dy: number; scale: number } | null>(null);
  const wheelCommitTimerRef = useRef<number | null>(null);

  const dragRef = useRef<{ active: boolean; x: number; y: number; px: number; py: number }>({
    active: false,
    x: 0,
    y: 0,
    px: 0,
    py: 0,
  });
  const stageRef = useRef<HTMLDivElement>(null);
  const fullscreenStageRef = useRef<HTMLDivElement>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);

  const canZoomPreview = kind === 'cbz' || kind === 'panel';
  const canPanImage = kind === 'image';
  const activeUrl = showOriginal && originalUrl ? originalUrl : previewUrl;
  const interactive = (canZoomPreview || canPanImage) && Boolean(activeUrl);

  const totalItems =
    kind === 'cbz' ? comicThumbnails.length : kind === 'panel' ? panelThumbnails.length : 0;
  const currentIdx = kind === 'cbz' ? comicPageIndex : panelIndex;

  const goPrev = useCallback(() => {
    if (totalItems <= 1 || currentIdx <= 0) return;
    if (kind === 'cbz') onSelectComicPage(currentIdx - 1);
    else if (kind === 'panel') onSelectPanel(currentIdx - 1);
  }, [totalItems, currentIdx, kind, onSelectComicPage, onSelectPanel]);

  const goNext = useCallback(() => {
    if (totalItems <= 1 || currentIdx >= totalItems - 1) return;
    if (kind === 'cbz') onSelectComicPage(currentIdx + 1);
    else if (kind === 'panel') onSelectPanel(currentIdx + 1);
  }, [totalItems, currentIdx, kind, onSelectComicPage, onSelectPanel]);

  // Clear transient CSS gesture once a newly dithered preview arrives
  useEffect(() => {
    setImgGesture(null);
    imgGestureRef.current = null;
  }, [previewUrl]);

  // Reset compare toggle when switching away from previewable media
  useEffect(() => {
    if (!originalUrl) setShowOriginal(false);
  }, [originalUrl]);

  // Clean up wheel commit timer
  useEffect(() => {
    return () => {
      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
      }
    };
  }, []);

  // Keyboard shortcuts: Left / Right navigate pages/panels, Escape exits fullscreen or bubble zoom
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.key === 'Escape') {
        if (expanded) {
          setExpanded(false);
        } else if (kind === 'panel' && selectedBubbleIndex !== null) {
          onSelectPanel(panelIndex);
        }
      } else if (e.key === 'ArrowLeft' && totalItems > 1) {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight' && totalItems > 1) {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded, kind, selectedBubbleIndex, onSelectPanel, panelIndex, totalItems, goPrev, goNext]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      x: e.clientX,
      y: e.clientY,
      px: canPanImage ? imagePanX : previewPanX,
      py: canPanImage ? imagePanY : previewPanY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || !interactive) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    if (canPanImage) {
      const next = {
        dx,
        dy,
        scale: imgGestureRef.current?.scale ?? 1,
      };
      imgGestureRef.current = next;
      setImgGesture(next);
    } else {
      const nx = Math.max(-900, Math.min(900, dragRef.current.px + dx));
      const ny = Math.max(-900, Math.min(900, dragRef.current.py + dy));
      onPreviewTransform(previewZoom, nx, ny);
    }
  };

  const getActiveStageHeight = () =>
    (expanded ? fullscreenStageRef.current : stageRef.current)?.clientHeight ?? 360;

  const handlePointerUp = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    if (canPanImage && imgGestureRef.current) {
      const ratio = outH / Math.max(1, getActiveStageHeight());
      const { dx, dy, scale } = imgGestureRef.current;
      const nx = Math.max(-outW, Math.min(outW, dragRef.current.px + dx * ratio));
      const ny = Math.max(-outH, Math.min(outH, dragRef.current.py + dy * ratio));
      const nz = Math.max(0.5, Math.min(4, imageZoom * scale));
      if (dx !== 0 || dy !== 0 || scale !== 1) {
        onImageTransform(nz, nx, ny);
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!interactive) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    if (canPanImage) {
      const currentScale = imgGestureRef.current?.scale ?? 1;
      const nextZoom = Math.max(0.5, Math.min(4, imageZoom * currentScale * factor));
      const nextScale = nextZoom / Math.max(0.01, imageZoom);
      const next = {
        dx: imgGestureRef.current?.dx ?? 0,
        dy: imgGestureRef.current?.dy ?? 0,
        scale: nextScale,
      };
      imgGestureRef.current = next;
      setImgGesture(next);

      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
      }
      wheelCommitTimerRef.current = window.setTimeout(() => {
        wheelCommitTimerRef.current = null;
        if (imgGestureRef.current) {
          const ratio = outH / Math.max(1, getActiveStageHeight());
          const nx = Math.max(-outW, Math.min(outW, imagePanX + imgGestureRef.current.dx * ratio));
          const ny = Math.max(-outH, Math.min(outH, imagePanY + imgGestureRef.current.dy * ratio));
          const nz = Math.max(0.5, Math.min(4, imageZoom * imgGestureRef.current.scale));
          onImageTransform(nz, nx, ny);
        }
      }, 160);
    } else {
      const nz = Math.max(1, Math.min(5, previewZoom * factor));
      onPreviewTransform(nz, previewPanX, previewPanY);
    }
  };

  const stepZoom = (delta: number) => {
    if (canPanImage) {
      const nz = Math.max(0.5, Math.min(4, Math.round((imageZoom + delta) * 100) / 100));
      setImgGesture(null);
      imgGestureRef.current = null;
      onImageTransform(nz, imagePanX, imagePanY);
    } else if (canZoomPreview) {
      const nz = Math.max(1, Math.min(5, Math.round((previewZoom + delta) * 100) / 100));
      onPreviewTransform(nz, previewPanX, previewPanY);
    }
  };

  const displayedZoomPercent = canPanImage
    ? Math.round(imageZoom * (imgGesture?.scale ?? 1) * 100)
    : Math.round(previewZoom * 100);

  const imgTransformStyle = canZoomPreview
    ? {
        transform: `translate(${previewPanX}px, ${previewPanY}px) scale(${previewZoom})`,
        transformOrigin: 'center center',
      }
    : canPanImage && imgGesture
      ? {
          transform: `translate(${imgGesture.dx}px, ${imgGesture.dy}px) scale(${imgGesture.scale})`,
          transformOrigin: 'center center',
        }
      : undefined;

  const renderStage = (isFullscreen: boolean) => (
    <div
      ref={isFullscreen ? fullscreenStageRef : stageRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      className={`relative flex w-full items-center justify-center overflow-hidden rounded-lg bg-slate-200/80 dark:bg-slate-950/80 ${
        isFullscreen ? 'h-[calc(100vh-140px)]' : 'h-[340px] lg:h-[420px]'
      } ${interactive ? 'cursor-grab touch-none active:cursor-grabbing' : ''}`}
    >
      {activeUrl ? (
        <img
          src={activeUrl}
          alt={tr('Предпросмотр результата', language)}
          draggable={false}
          style={imgTransformStyle}
          className={`max-h-full max-w-full select-none p-3 object-contain drop-shadow-sm ${
            imgGesture ? '' : 'transition-transform duration-75'
          }`}
        />
      ) : kind === 'compress' ? (
        <p className="px-6 text-center text-sm text-slate-600 dark:text-slate-400">
          {tr('Для сжатия предпросмотр не требуется', language)}
        </p>
      ) : kind === 'web' ? (
        <p className="px-6 text-center text-sm text-slate-600 dark:text-slate-400">
          {tr('Введите HTTPS-адрес ниже', language)}
        </p>
      ) : !hasFiles ? (
        <button
          type="button"
          onClick={onPickFiles}
          className="flex flex-col items-center gap-2.5 rounded-lg px-6 py-4 text-slate-600 transition-colors hover:bg-slate-300/40 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100"
        >
          <Upload className="h-5 w-5" aria-hidden="true" />
          <span className="text-sm font-medium">{tr('Сначала выберите исходный файл', language)}</span>
        </button>
      ) : loading ? (
        <div className="flex flex-col items-center gap-2.5 text-slate-600 dark:text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
          <span className="text-xs font-medium">{tr('Обработка…', language)}</span>
        </div>
      ) : (
        <p className="px-6 text-center text-sm text-slate-500 dark:text-slate-400">
          {tr('Источник не выбран', language)}
        </p>
      )}

      {loading && activeUrl && (
        <div className="pointer-events-none absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-md bg-white/85 text-slate-700 shadow-sm dark:bg-slate-900/85 dark:text-slate-200">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        </div>
      )}

      {totalItems > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            disabled={currentIdx <= 0}
            aria-label={tr('Предыдущая', language)}
            className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg bg-white/85 text-slate-800 shadow-sm transition-opacity hover:bg-white disabled:opacity-25 dark:bg-slate-900/85 dark:text-slate-100 dark:hover:bg-slate-900"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            disabled={currentIdx >= totalItems - 1}
            aria-label={tr('Следующая', language)}
            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg bg-white/85 text-slate-800 shadow-sm transition-opacity hover:bg-white disabled:opacity-25 dark:bg-slate-900/85 dark:text-slate-100 dark:hover:bg-slate-900"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );

  const renderToolbar = (isFullscreen: boolean) => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        {!isFullscreen && (
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {tr('Предпросмотр результата', language)}
          </h2>
        )}
        <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
          {outW} × {outH}
          {totalItems > 0 ? ` · ${currentIdx + 1}/${totalItems}` : ''}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        {previewUrl && originalUrl && (
          <div className="inline-flex overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium dark:border-slate-800 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setShowOriginal(true)}
              className={`px-2.5 py-1 transition-colors whitespace-nowrap shrink-0 ${
                showOriginal
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {tr('Оригинал', language)}
            </button>
            <button
              type="button"
              onClick={() => setShowOriginal(false)}
              className={`px-2.5 py-1 transition-colors whitespace-nowrap shrink-0 ${
                !showOriginal
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {tr('После', language)}
            </button>
          </div>
        )}

        {activeUrl && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={isFullscreen ? tr('Свернуть', language) : tr('Развернуть', language)}
            title={isFullscreen ? tr('Свернуть', language) : tr('Развернуть', language)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:border-slate-400 hover:text-slate-900 dark:border-slate-800 dark:text-slate-400 dark:hover:border-slate-600 dark:hover:text-slate-100"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </div>
  );

  const renderZoomFooter = () => (
    <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
      {(canZoomPreview || canPanImage) && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
              {canZoomPreview ? tr('Масштаб предпросмотра:', language) : tr('Масштаб:', language)}{' '}
              {displayedZoomPercent}%
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => stepZoom(-0.25)}
                disabled={!activeUrl}
                aria-label={tr('Уменьшить', language)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (canPanImage) {
                    setImgGesture(null);
                    imgGestureRef.current = null;
                    onResetImage();
                  } else {
                    onResetPreview();
                  }
                }}
                disabled={!activeUrl}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 px-2 font-mono text-[11px] font-medium tabular-nums text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 whitespace-nowrap shrink-0 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                100%
              </button>
              <button
                type="button"
                onClick={() => stepZoom(0.25)}
                disabled={!activeUrl}
                aria-label={tr('Увеличить', language)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {canZoomPreview
              ? tr('Увеличивайте колесом мыши или двумя пальцами, перемещайте перетаскиванием. Масштаб не влияет на итоговый файл.', language)
              : tr('Перемещайте изображение перетаскиванием и масштабируйте колесом мыши или двумя пальцами.', language)}
          </p>
        </>
      )}

      {!canZoomPreview && !canPanImage && (
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {tr('Предпросмотр с применёнными параметрами конвертации.', language)}
        </p>
      )}
    </div>
  );

  return (
    <>
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3">{renderToolbar(false)}</div>

        {renderStage(false)}

        {/* CBZ Thumbnails */}
        {kind === 'cbz' && comicThumbnails.length > 0 && (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {tr('Страницы:', language)}{' '}
                <span className="font-mono tabular-nums">{comicThumbnails.length}</span>
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {comicPageIndex + 1} / {comicThumbnails.length}
              </span>
            </div>
            <div className="xteink-scroll flex gap-2 overflow-x-auto pb-1.5">
              {comicThumbnails.map((thumb, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSelectComicPage(idx)}
                  className={`h-[104px] w-[66px] shrink-0 overflow-hidden rounded-md border p-1 transition-colors ${
                    idx === comicPageIndex
                      ? 'border-slate-900 bg-slate-100 ring-1 ring-slate-900 dark:border-slate-100 dark:bg-slate-800 dark:ring-slate-100'
                      : 'border-slate-200 bg-white hover:border-slate-400 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-slate-600'
                  }`}
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={`${idx + 1}`}
                      loading="lazy"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center rounded-sm bg-slate-100 font-mono text-[10px] tabular-nums text-slate-400 dark:bg-slate-900 dark:text-slate-600">
                      {idx + 1}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Panel Thumbnails */}
        {kind === 'panel' && panelThumbnails.length > 0 && (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {tr('Найденные панели:', language)}{' '}
                <span className="font-mono tabular-nums">{panelThumbnails.length}</span>
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {panelIndex + 1} / {panelThumbnails.length}
              </span>
            </div>
            <div className="xteink-scroll flex gap-2 overflow-x-auto pb-1.5">
              {panelThumbnails.map((thumb, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSelectPanel(idx)}
                  className={`h-[104px] w-[66px] shrink-0 overflow-hidden rounded-md border p-1 transition-colors ${
                    idx === panelIndex && selectedBubbleIndex === null
                      ? 'border-slate-900 bg-slate-100 ring-1 ring-slate-900 dark:border-slate-100 dark:bg-slate-800 dark:ring-slate-100'
                      : 'border-slate-200 bg-white hover:border-slate-400 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-slate-600'
                  }`}
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={`${idx + 1}`}
                      loading="lazy"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center rounded-sm bg-slate-100 font-mono text-[10px] tabular-nums text-slate-400 dark:bg-slate-900 dark:text-slate-600">
                      {idx + 1}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Text Zooms */}
        {kind === 'panel' && bubbleThumbnails.length > 0 && (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <p className="font-medium text-slate-700 dark:text-slate-300">
                {tr('Увеличение мелкого текста', language)}
              </p>
              {selectedBubbleIndex !== null && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr('Нажмите на миниатюру панели, чтобы вернуться к полной панели.', language)}
                </span>
              )}
            </div>
            <div className="xteink-scroll flex gap-2 overflow-x-auto pb-1.5">
              {bubbleThumbnails.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSelectBubble(idx)}
                  title={
                    item.renderedPx !== undefined
                      ? `${item.kind === 'bubble' ? 'Bubble' : 'Text'} · ${item.renderedPx}px`
                      : item.kind === 'bubble'
                        ? 'Bubble'
                        : 'Text'
                  }
                  className={`h-[96px] w-[64px] shrink-0 overflow-hidden rounded-md border p-1 transition-colors ${
                    selectedBubbleIndex === idx
                      ? 'border-slate-900 bg-slate-100 ring-1 ring-slate-900 dark:border-slate-100 dark:bg-slate-800 dark:ring-slate-100'
                      : 'border-slate-200 bg-white hover:border-slate-400 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-slate-600'
                  }`}
                >
                  <img src={item.thumb} alt={`${idx + 1}`} className="h-full w-full object-contain" />
                </button>
              ))}
            </div>
          </div>
        )}

        {kind === 'panel' && panelThumbnails.length > 0 && (bubbleStatus === 'missing' || bubbleStatus === 'error') && (
          <div
            className={`mt-3 space-y-2 rounded-lg border px-3 py-2.5 text-xs leading-relaxed ${
              bubbleStatus === 'missing'
                ? 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300'
                : 'border-red-200 bg-red-50/70 text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300'
            }`}
          >
            <p>
              {bubbleStatus === 'missing'
                ? tr('Модель увеличения баблов не найдена (public/models/detector-v4-s_int8.onnx). Панели работают без автозума текста.', language)
                : tr('Ошибка загрузки модели увеличения баблов.', language)}
            </p>
            {bubbleErrorDetail && (
              <p className="break-all font-mono text-[11px] opacity-80">{bubbleErrorDetail}</p>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {onRetryBubbleModel && (
                <button
                  type="button"
                  onClick={onRetryBubbleModel}
                  className="rounded-md border border-current/25 px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-80"
                >
                  {tr('Повторить', language)}
                </button>
              )}
              {onLoadBubbleModelFile && (
                <>
                  <input
                    ref={modelInputRef}
                    type="file"
                    accept=".onnx"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) onLoadBubbleModelFile(f);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => modelInputRef.current?.click()}
                    className="rounded-md border border-current/25 px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-80"
                  >
                    {tr('Выбрать .onnx', language)}
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        <div className="mt-3">{renderZoomFooter()}</div>
      </div>

      {/* Fullscreen overlay */}
      {expanded && activeUrl && (
        <div
          className="fixed inset-0 z-50 flex flex-col gap-3 bg-white/98 p-4 backdrop-blur-sm dark:bg-slate-950/98"
          role="dialog"
          aria-modal="true"
        >
          {renderToolbar(true)}
          <div className="min-h-0 flex-1">{renderStage(true)}</div>
          {renderZoomFooter()}
        </div>
      )}
    </>
  );
}
