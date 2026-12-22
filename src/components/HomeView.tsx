import {
  BookOpen,
  FileText,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Minimize2,
  Settings,
  Video,
} from 'lucide-react';
import { tr } from '../lib/i18n';
import { DEVICE_PROFILES, TOOLS } from '../lib/types';
import type { AppLanguage, DeviceId, ToolDef, ToolKind } from '../lib/types';

interface HomeViewProps {
  language: AppLanguage;
  device: DeviceId;
  savedFolderName: string | null;
  folderPickerSupported: boolean;
  onSelectTool: (tool: ToolDef) => void;
  onPickSaveFolder: () => void;
  onOpenBatch: () => void;
  onOpenAppSettings: () => void;
}

function ToolIcon({ kind }: { kind: ToolKind }) {
  const cls = 'h-5 w-5 text-slate-700 dark:text-slate-300';
  switch (kind) {
    case 'cbz':
      return <BookOpen className={cls} aria-hidden="true" />;
    case 'pdf':
      return <FileText className={cls} aria-hidden="true" />;
    case 'image':
      return <ImageIcon className={cls} aria-hidden="true" />;
    case 'video':
      return <Video className={cls} aria-hidden="true" />;
    case 'web':
      return <Globe className={cls} aria-hidden="true" />;
    case 'compress':
      return <Minimize2 className={cls} aria-hidden="true" />;
    case 'panel':
      return <LayoutGrid className={cls} aria-hidden="true" />;
  }
}

export function HomeView({
  language,
  device,
  savedFolderName,
  folderPickerSupported,
  onSelectTool,
  onPickSaveFolder,
  onOpenBatch,
  onOpenAppSettings,
}: HomeViewProps) {
  const profile = DEVICE_PROFILES[device];
  const langLabel =
    language === 'ru' ? 'Русский' : language === 'zh' ? '简体中文' : 'English';

  return (
    <div className="space-y-8">
      <div className="space-y-1.5">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
          {tr('Что будем конвертировать?', language)}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {tr('Выберите тип исходного файла', language)}
        </p>
      </div>

      {/* Tool Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {TOOLS.map((tool) => (
          <button
            key={tool.kind}
            type="button"
            onClick={() => onSelectTool(tool)}
            className="group flex min-h-[144px] flex-col items-start justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-400 hover:bg-slate-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/60 dark:focus-visible:ring-slate-100/20"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 transition-colors group-hover:bg-slate-200/70 dark:bg-slate-800 dark:group-hover:bg-slate-700">
              <ToolIcon kind={tool.kind} />
            </div>
            <div className="mt-4 space-y-1">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {tr(tool.titleKey, language)}
              </h2>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {tr(tool.detailKey, language)}
              </p>
            </div>
          </button>
        ))}
      </div>

      {/* Utility Row */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <button
          type="button"
          onClick={onPickSaveFolder}
          className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-600"
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800">
              <FolderOpen className="h-5 w-5 text-slate-700 dark:text-slate-300" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {tr('Папка сохранения', language)}
              </p>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {savedFolderName
                  ? `${tr('XTEink — доступ сохранён', language)} (${savedFolderName})`
                  : folderPickerSupported
                    ? tr('Выберите место, где создать папку XTEink', language)
                    : tr('Сохранение через браузер: файл будет скачан автоматически, если прямой доступ к папке недоступен.', language)}
              </p>
            </div>
          </div>
          {folderPickerSupported && (
            <span className="text-xs font-semibold text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-100">
              {tr('Изменить', language)}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenBatch}
          className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-600"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800">
            <Layers className="h-5 w-5 text-slate-700 dark:text-slate-300" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {tr('Пакетная конвертация', language)}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tr('Обработка нескольких CBZ / CBR одним заданием', language)}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenAppSettings}
          className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-600"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800">
            <Settings className="h-5 w-5 text-slate-700 dark:text-slate-300" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {tr('Настройки приложения', language)}
            </p>
            <p className="truncate font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {profile.label} · {langLabel}
            </p>
          </div>
        </button>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        {tr('Файлы обрабатываются локально на устройстве. Целевой экран:', language)}{' '}
        <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
          {profile.width} × {profile.height}
        </span>
        .
      </p>
    </div>
  );
}
