import { FolderOpen, Loader2, Square, Upload } from 'lucide-react';
import { tr } from '../lib/i18n';
import type {
  AppLanguage,
  BatchLogEntry,
  DitherAlgo,
  OutputMode,
  PanelOrder,
  ReadingOrientation,
  ScaleMode,
  SplitMode,
} from '../lib/types';
import { SettingSelect } from './SettingSelect';

interface BatchViewProps {
  language: AppLanguage;
  rightsConfirmed: boolean;
  onRightsConfirmedChange: (v: boolean) => void;
  files: File[];
  folderSelected: boolean;
  onPickFiles: () => void;
  onPickFolder: () => void;
  savedFolderName: string | null;
  folderPickerSupported: boolean;
  onPickOutputFolder: () => void;
  batchKind: 'cbz' | 'panel';
  onBatchKindChange: (v: 'cbz' | 'panel') => void;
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
  running: boolean;
  log: BatchLogEntry[];
  onStart: () => void;
  onStop: () => void;
  onClearLog: () => void;
}

export function BatchView(props: BatchViewProps) {
  const { language, files, running } = props;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {tr('Пакетная конвертация', language)}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {tr('Обработка нескольких CBZ / CBR одним заданием', language)}
        </p>
      </div>

      {/* Step 1 */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {tr('1. Исходные архивы', language)}
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={running}
            onClick={props.onPickFiles}
            className="flex items-start gap-3 rounded-lg border border-slate-200 p-4 text-left transition-colors hover:border-slate-400 disabled:opacity-50 dark:border-slate-800 dark:hover:border-slate-600"
          >
            <Upload className="mt-0.5 h-4 w-4 shrink-0 text-slate-600 dark:text-slate-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {tr('Выбрать файлы CBZ / CBR', language)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {tr('Можно выбрать сразу несколько архивов', language)}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={running}
            onClick={props.onPickFolder}
            className="flex items-start gap-3 rounded-lg border border-slate-200 p-4 text-left transition-colors hover:border-slate-400 disabled:opacity-50 dark:border-slate-800 dark:hover:border-slate-600"
          >
            <FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-slate-600 dark:text-slate-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {tr('Или выбрать папку с архивами', language)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {tr('Будут найдены CBZ и CBR в папке и подпапках', language)}
              </p>
            </div>
          </button>
        </div>

        <p className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
          {tr('Выбрано файлов:', language)} {files.length}
          {props.folderSelected ? ` · ${tr('папка выбрана', language)}` : ''}
        </p>
      </section>

      {/* Step 2 */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {tr('2. Папка назначения', language)}
        </h2>
        <button
          type="button"
          disabled={running}
          onClick={props.onPickOutputFolder}
          className="flex w-full items-center justify-between gap-4 rounded-lg border border-slate-200 p-4 text-left transition-colors hover:border-slate-400 disabled:opacity-50 dark:border-slate-800 dark:hover:border-slate-600"
        >
          <div className="flex min-w-0 items-center gap-3">
            <FolderOpen className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-400" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {tr('Выбрать папку назначения', language)}
              </p>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {props.savedFolderName
                  ? `${tr('XTEink — доступ сохранён', language)} (${props.savedFolderName})`
                  : props.folderPickerSupported
                    ? tr('Результаты будут помещены в подпапку XTEink', language)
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
      </section>

      {/* Step 3 */}
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {tr('3. Тип конвертации', language)}
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SettingSelect<'cbz' | 'panel'>
            label={tr('Режим', language)}
            value={props.batchKind}
            options={[
              { value: 'cbz', label: 'CBZ / CBR' },
              { value: 'panel', label: 'Panel-by-Panel' },
            ]}
            onChange={props.onBatchKindChange}
            disabled={running}
          />
          <SettingSelect<OutputMode>
            label={tr('Формат результата', language)}
            value={props.mode === '1-bit BMP' ? '1-bit XTC' : props.mode}
            options={[
              { value: '1-bit XTC', label: '1-bit XTC' },
              { value: '2-bit XTCH', label: '2-bit XTCH' },
            ]}
            onChange={props.onModeChange}
            disabled={running}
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
            disabled={running}
          />
          {props.batchKind === 'cbz' && (
            <>
              <SettingSelect<ScaleMode>
                label={tr('Масштабирование', language)}
                value={props.scale}
                options={[
                  { value: 'Fit / white margins', label: 'Fit / white margins' },
                  { value: 'Fill / crop', label: 'Fill / crop' },
                  { value: 'Stretch', label: 'Stretch' },
                ]}
                onChange={props.onScaleChange}
                disabled={running}
              />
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
                disabled={running}
              />
            </>
          )}
          <SettingSelect<ReadingOrientation>
            label={tr('Ориентация чтения', language)}
            value={props.orientation}
            options={[
              { value: 'Portrait', label: 'Portrait' },
              { value: 'Landscape', label: 'Landscape' },
            ]}
            onChange={props.onOrientationChange}
            disabled={running}
          />
          {props.batchKind === 'panel' && (
            <SettingSelect<PanelOrder>
              label={tr('Направление чтения', language)}
              value={props.panelOrder}
              options={[
                { value: 'Комикс (слева направо)', label: tr('Комикс (слева направо)', language) },
                { value: 'Манга (справа налево)', label: tr('Манга (справа налево)', language) },
              ]}
              onChange={props.onPanelOrderChange}
              disabled={running}
            />
          )}
          {props.batchKind === 'panel' && (
            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={props.includeBubbleZooms}
                disabled={running}
                onChange={(e) => props.onIncludeBubbleZoomsChange(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-slate-900 dark:border-slate-700 dark:bg-slate-950"
              />
              <span>{tr('Накладывать увеличенные баблы поверх панели', language)}</span>
            </label>
          )}
        </div>

        {props.orientation === 'Landscape' && (
          <div className="flex flex-wrap gap-6 pt-1">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={props.flipClockwise}
                disabled={running}
                onChange={(e) => props.onFlipClockwiseChange(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-slate-900 dark:border-slate-700 dark:bg-slate-950"
              />
              <span>{tr('Поворот по часовой стрелке', language)}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={props.keepCoverPortrait}
                disabled={running}
                onChange={(e) => props.onKeepCoverPortraitChange(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-slate-900 dark:border-slate-700 dark:bg-slate-950"
              />
              <span>{tr('Оставить обложку вертикальной', language)}</span>
            </label>
          </div>
        )}

        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-sm leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
          <input
            type="checkbox"
            checked={props.rightsConfirmed}
            disabled={running}
            onChange={(e) => props.onRightsConfirmedChange(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-slate-900 dark:border-slate-700 dark:bg-slate-950"
          />
          <span>{tr('Я владею этими файлами или имею право конвертировать их для личного использования.', language)}</span>
        </label>

        <div className="flex flex-col gap-2.5 pt-2 sm:flex-row">
          <button
            type="button"
            disabled={running || files.length === 0 || !props.rightsConfirmed}
            onClick={props.onStart}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            {running && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {running ? tr('Обработка…', language) : tr('Начать пакетную конвертацию', language)}
          </button>

          {running && (
            <button
              type="button"
              onClick={props.onStop}
              className="flex h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              {tr('Остановить после текущего файла', language)}
            </button>
          )}
        </div>
      </section>

      {props.log.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              {tr('Журнал', language)} · {props.log.length}
            </h3>
            {!running && (
              <button
                type="button"
                onClick={props.onClearLog}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              >
                {tr('Очистить журнал', language)}
              </button>
            )}
          </div>
          <div className="xteink-scroll max-h-64 space-y-1.5 overflow-y-auto font-mono text-xs tabular-nums">
            {props.log.map((entry) => (
              <p
                key={entry.id}
                className={
                  entry.kind === 'error'
                    ? 'text-red-700 dark:text-red-400'
                    : entry.kind === 'success'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-700 dark:text-slate-300'
                }
              >
                {entry.text}
              </p>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
