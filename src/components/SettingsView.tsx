import { AlertCircle, CheckCircle2, FolderOpen, Loader2, Upload } from 'lucide-react';
import { tr } from '../lib/i18n';
import type {
  AppLanguage,
  BubbleDetectionStatus,
  BubbleZoomItem,
  DitherAlgo,
  OutputMode,
  PanelOrder,
  ReadingOrientation,
  ScaleMode,
  SplitMode,
  ToolDef,
} from '../lib/types';
import { PreviewPanel } from './PreviewPanel';
import { SettingSelect } from './SettingSelect';

interface SettingsViewProps {
  tool: ToolDef;
  language: AppLanguage;
  rightsConfirmed: boolean;
  onRightsConfirmedChange: (v: boolean) => void;
  outW: number;
  outH: number;
  files: File[];
  mode: OutputMode;
  onModeChange: (v: OutputMode) => void;
  dither: DitherAlgo;
  onDitherChange: (v: DitherAlgo) => void;
  scale: ScaleMode;
  onScaleChange: (v: ScaleMode) => void;
  split: SplitMode;
  onSplitChange: (v: SplitMode) => void;
  orientation: ReadingOrientation;
  onOrientationChange: (v: ReadingOrientation) => void;
  flipClockwise: boolean;
  onFlipClockwiseChange: (v: boolean) => void;
  keepCoverPortrait: boolean;
  onKeepCoverPortraitChange: (v: boolean) => void;
  panelOrder: PanelOrder;
  onPanelOrderChange: (v: PanelOrder) => void;
  includeBubbleZooms: boolean;
  onIncludeBubbleZoomsChange: (v: boolean) => void;
  fps: string;
  onFpsChange: (v: string) => void;
  url: string;
  onUrlChange: (v: string) => void;
  savedFolderName: string | null;
  folderPickerSupported: boolean;
  onPickSaveFolder: () => void;
  onPickFiles: () => void;
  busy: boolean;
  previewLoading: boolean;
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
  status: string;
  statusKind: 'info' | 'success' | 'error';
  onConvert: () => void;
}

export function SettingsView(props: SettingsViewProps) {
  const { tool, language, files, busy } = props;
  const kind = tool.kind;
  const previewKeepsPortraitCover =
    props.orientation === 'Landscape' &&
    props.keepCoverPortrait &&
    ((kind === 'cbz' && props.comicPageIndex === 0) ||
      (kind === 'panel' && props.panelIndex === 0));
  const previewOutW =
    props.orientation === 'Landscape' && !previewKeepsPortraitCover ? props.outH : props.outW;
  const previewOutH =
    props.orientation === 'Landscape' && !previewKeepsPortraitCover ? props.outW : props.outH;

  const modeOptions: { value: OutputMode; label: string }[] = [
    { value: '1-bit XTC', label: '1-bit XTC' },
    { value: '2-bit XTCH', label: '2-bit XTCH' },
    ...(kind === 'image' ? [{ value: '1-bit BMP' as OutputMode, label: '1-bit BMP' }] : []),
  ];

  const canConvert =
    !busy && props.rightsConfirmed && (files.length > 0 || (kind === 'web' && props.url.trim().startsWith('https://')));

  const fileSummary =
    files.length === 0
      ? tr('Источник не выбран', language)
      : files.length === 1
        ? files[0].name
        : `${tr('Выбрано файлов:', language)} ${files.length} (${files[0].name})`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
            {tr(tool.titleKey, language)}
          </h1>
          <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
            {fileSummary}
          </p>
        </div>

        {kind !== 'web' && (
          <button
            type="button"
            onClick={props.onPickFiles}
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-900 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-slate-700 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {files.length === 0 ? tr('Выбрать файлы', language) : tr('Сменить файлы', language)}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Preview column */}
        <div className="lg:col-span-7">
          <PreviewPanel
            kind={kind}
            language={language}
            outW={previewOutW}
            outH={previewOutH}
            hasFiles={files.length > 0}
            loading={props.previewLoading}
            previewUrl={props.previewUrl}
            originalUrl={props.originalUrl}
            comicThumbnails={props.comicThumbnails}
            comicPageIndex={props.comicPageIndex}
            onSelectComicPage={props.onSelectComicPage}
            panelThumbnails={props.panelThumbnails}
            panelIndex={props.panelIndex}
            onSelectPanel={props.onSelectPanel}
            bubbleThumbnails={props.bubbleThumbnails}
            selectedBubbleIndex={props.selectedBubbleIndex}
            bubbleStatus={props.bubbleStatus}
            bubbleErrorDetail={props.bubbleErrorDetail}
            onRetryBubbleModel={props.onRetryBubbleModel}
            onLoadBubbleModelFile={props.onLoadBubbleModelFile}
            onSelectBubble={props.onSelectBubble}
            previewZoom={props.previewZoom}
            previewPanX={props.previewPanX}
            previewPanY={props.previewPanY}
            onPreviewTransform={props.onPreviewTransform}
            onResetPreview={props.onResetPreview}
            imageZoom={props.imageZoom}
            imagePanX={props.imagePanX}
            imagePanY={props.imagePanY}
            onImageTransform={props.onImageTransform}
            onResetImage={props.onResetImage}
            onPickFiles={props.onPickFiles}
          />
        </div>

        {/* Settings column */}
        <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          {kind === 'web' && (
            <label className="block space-y-1.5">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                {tr('HTTPS-адрес страницы', language)}
              </span>
              <input
                type="url"
                value={props.url}
                onChange={(e) => props.onUrlChange(e.target.value)}
                placeholder="https://example.com"
                className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-300"
              />
            </label>
          )}

          <SettingSelect
            label={tr('Формат результата', language)}
            value={props.mode}
            options={modeOptions}
            onChange={props.onModeChange}
          />

          <SettingSelect<DitherAlgo>
            label={tr('Дизеринг', language)}
            value={props.dither}
            options={[
              { value: 'Stucki', label: 'Stucki' },
              { value: 'Atkinson', label: 'Atkinson' },
              { value: 'Floyd-Steinberg', label: 'Floyd-Steinberg' },
              { value: 'None', label: 'None' },
            ]}
            onChange={props.onDitherChange}
          />

          {(kind === 'cbz' || kind === 'image') && (
            <SettingSelect<ScaleMode>
              label={tr('Масштабирование', language)}
              value={props.scale}
              options={[
                { value: 'Fit / white margins', label: 'Fit / white margins' },
                { value: 'Fill / crop', label: 'Fill / crop' },
                { value: 'Stretch', label: 'Stretch' },
              ]}
              onChange={props.onScaleChange}
            />
          )}

          {kind === 'cbz' && (
            <SettingSelect<SplitMode>
              label={tr('Развороты', language)}
              value={props.split}
              options={[
                { value: 'Off', label: 'Off' },
                { value: 'RTL', label: 'RTL' },
                { value: 'LTR', label: 'LTR' },
                { value: 'Manhwa strip', label: 'Manhwa strip' },
              ]}
              onChange={props.onSplitChange}
            />
          )}

          {(kind === 'cbz' || kind === 'panel') && (
            <div className="space-y-3">
              <SettingSelect<ReadingOrientation>
                label={tr('Ориентация чтения', language)}
                value={props.orientation}
                options={[
                  { value: 'Portrait', label: 'Portrait' },
                  { value: 'Landscape', label: 'Landscape' },
                ]}
                onChange={props.onOrientationChange}
              />
              {props.orientation === 'Landscape' && (
                <div className="space-y-2.5 pl-0.5">
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={props.flipClockwise}
                      onChange={(e) => props.onFlipClockwiseChange(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 dark:border-slate-700 dark:bg-slate-950"
                    />
                    <span>{tr('Поворот по часовой стрелке', language)}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={props.keepCoverPortrait}
                      onChange={(e) => props.onKeepCoverPortraitChange(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 dark:border-slate-700 dark:bg-slate-950"
                    />
                    <span>{tr('Оставить обложку вертикальной', language)}</span>
                  </label>
                </div>
              )}
            </div>
          )}

          {kind === 'panel' && (
            <div className="space-y-3">
              <SettingSelect<PanelOrder>
                label={tr('Направление чтения', language)}
                value={props.panelOrder}
                options={[
                  {
                    value: 'Комикс (слева направо)',
                    label: tr('Комикс (слева направо)', language),
                  },
                  {
                    value: 'Манга (справа налево)',
                    label: tr('Манга (справа налево)', language),
                  },
                ]}
                onChange={props.onPanelOrderChange}
              />
              <label className="flex cursor-pointer items-center gap-2.5 pl-0.5 text-sm text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={props.includeBubbleZooms}
                  onChange={(e) => props.onIncludeBubbleZoomsChange(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 dark:border-slate-700 dark:bg-slate-950"
                />
                <span>{tr('Накладывать увеличенные баблы поверх панели', language)}</span>
              </label>
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {tr('Архив будет разобран постранично. Если разделители не найдены или разметка неоднозначна, страница сохранится целиком.', language)}
              </p>
            </div>
          )}

          {kind === 'video' && (
            <label className="block space-y-1.5">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                {tr('FPS (например, 1.0)', language)}
              </span>
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="10"
                value={props.fps}
                onChange={(e) => props.onFpsChange(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-slate-300"
              />
            </label>
          )}

          {/* Destination folder */}
          <button
            type="button"
            onClick={props.onPickSaveFolder}
            className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-3 text-left transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700"
          >
            <div className="flex min-w-0 items-center gap-3">
              <FolderOpen className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-400" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {tr('Папка назначения: XTEink', language)}
                </p>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {props.savedFolderName
                    ? `${tr('Папка уже выбрана', language)} (${props.savedFolderName})`
                    : props.folderPickerSupported
                      ? tr('Выберите место для папки XTEink', language)
                      : tr('Сохранение через браузер: файл будет скачан автоматически, если прямой доступ к папке недоступен.', language)}
                </p>
              </div>
            </div>
            {props.folderPickerSupported && (
              <span className="text-xs font-semibold text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-100">
                {tr('Изменить', language)}
              </span>
            )}
          </button>

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-sm leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
            <input
              type="checkbox"
              checked={props.rightsConfirmed}
              onChange={(e) => props.onRightsConfirmedChange(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-slate-900 focus:ring-slate-900 dark:border-slate-700 dark:bg-slate-950"
            />
            <span>{tr('Я владею этими файлами или имею право конвертировать их для личного использования.', language)}</span>
          </label>

          {/* Primary convert CTA */}
          <button
            type="button"
            onClick={props.onConvert}
            disabled={!canConvert}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>
              {busy
                ? tr('Конвертация…', language)
                : tr('Конвертировать и сохранить в XTEink', language)}
            </span>
          </button>

          {/* Status output */}
          {props.status && (
            <div
              className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                props.statusKind === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300'
                  : props.statusKind === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300'
              }`}
            >
              {props.statusKind === 'error' && (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              {props.statusKind === 'success' && (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{props.status}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
