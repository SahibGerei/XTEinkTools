import { tr } from '../lib/i18n';
import { CUSTOM_DEVICE_ID, DEVICE_PROFILE_GROUPS, DEVICE_PROFILES } from '../lib/types';
import type { AppLanguage, DeviceId, ThemeMode } from '../lib/types';
import { SettingSelect } from './SettingSelect';

interface AppSettingsViewProps {
  device: DeviceId;
  onDeviceChange: (v: DeviceId) => void;
  customWidth: string;
  customHeight: string;
  onCustomWidthChange: (v: string) => void;
  onCustomHeightChange: (v: string) => void;
  language: AppLanguage;
  onLanguageChange: (v: AppLanguage) => void;
  themeMode: ThemeMode;
  onThemeModeChange: (v: ThemeMode) => void;
}

export function AppSettingsView({
  device, onDeviceChange, customWidth, customHeight,
  onCustomWidthChange, onCustomHeightChange,
  language, onLanguageChange, themeMode, onThemeModeChange,
}: AppSettingsViewProps) {
  const validDimension = (value: string) => /^\d+$/.test(value) && Number(value) >= 200 && Number(value) <= 5000;
  const profile = device === CUSTOM_DEVICE_ID
    ? { label: tr('Пользовательское разрешение', language), width: validDimension(customWidth) ? Number(customWidth) : 480, height: validDimension(customHeight) ? Number(customHeight) : 800 }
    : DEVICE_PROFILES[device] ?? DEVICE_PROFILES.x4;
  const deviceOptions = [
    ...DEVICE_PROFILE_GROUPS.flatMap((group) =>
      group.profiles.map((item) => ({ value: item.id, label: `${group.label} — ${item.label}` }))
    ),
    { value: CUSTOM_DEVICE_ID, label: tr('Пользовательское разрешение', language) },
  ];

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {tr('Настройки приложения', language)}
        </h1>
      </div>
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        <div className="space-y-3 p-5">
          <SettingSelect<string> label={tr('Устройство', language)} value={device}
            options={deviceOptions} onChange={onDeviceChange} />
          <p className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {tr('Размер экрана', language)}: {profile.width} × {profile.height} px
          </p>
          {device === CUSTOM_DEVICE_ID && (
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-sm text-slate-700 dark:text-slate-300">
                <span>{tr('Ширина (px)', language)}</span>
                <input type="number" min={200} max={5000} step={1} value={customWidth}
                  onChange={(event) => onCustomWidthChange(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-slate-900 dark:border-slate-700 dark:text-slate-100" />
              </label>
              <label className="space-y-1 text-sm text-slate-700 dark:text-slate-300">
                <span>{tr('Высота (px)', language)}</span>
                <input type="number" min={200} max={5000} step={1} value={customHeight}
                  onChange={(event) => onCustomHeightChange(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-slate-900 dark:border-slate-700 dark:text-slate-100" />
              </label>
              {(!validDimension(customWidth) || !validDimension(customHeight)) && (
                <p className="col-span-2 text-xs text-red-600 dark:text-red-400">
                  {tr('Введите целые значения от 200 до 5000 px.', language)}
                </p>
              )}
            </div>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {tr('Каталог основан на профилях Banana Comic Converter. Разрешение задаёт размер подготовки страниц и не гарантирует совместимость формата с устройством.', language)}
          </p>
        </div>
        <div className="p-5">
          <SettingSelect<AppLanguage> label={tr('Язык', language)} value={language}
            options={[{ value: 'ru', label: 'Русский' }, { value: 'en', label: 'English' }, { value: 'zh', label: '简体中文' }]}
            onChange={onLanguageChange} />
        </div>
        <div className="p-5">
          <SettingSelect<ThemeMode> label={tr('Тема', language)} value={themeMode}
            options={[
              { value: 'system', label: tr('Как в системе', language) },
              { value: 'light', label: tr('Светлая', language) },
              { value: 'dark', label: tr('Тёмная', language) },
            ]}
            onChange={onThemeModeChange} />
        </div>
      </div>
    </div>
  );
}
