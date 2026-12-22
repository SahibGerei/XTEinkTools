import { tr } from '../lib/i18n';
import { DEVICE_PROFILES } from '../lib/types';
import type { AppLanguage, DeviceId, ThemeMode } from '../lib/types';
import { SettingSelect } from './SettingSelect';

interface AppSettingsViewProps {
  device: DeviceId;
  onDeviceChange: (v: DeviceId) => void;
  language: AppLanguage;
  onLanguageChange: (v: AppLanguage) => void;
  themeMode: ThemeMode;
  onThemeModeChange: (v: ThemeMode) => void;
}

export function AppSettingsView({
  device,
  onDeviceChange,
  language,
  onLanguageChange,
  themeMode,
  onThemeModeChange,
}: AppSettingsViewProps) {
  const profile = DEVICE_PROFILES[device];

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {tr('Настройки приложения', language)}
        </h1>
      </div>

      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        <div className="space-y-2 p-5">
          <SettingSelect<DeviceId>
            label={tr('Устройство', language)}
            value={device}
            options={[
              { value: 'x3', label: DEVICE_PROFILES.x3.label },
              { value: 'x4', label: DEVICE_PROFILES.x4.label },
              { value: 'x4pro', label: DEVICE_PROFILES.x4pro.label },
            ]}
            onChange={onDeviceChange}
          />
          <p className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {tr('Размер экрана', language)}: {profile.width} × {profile.height} px
          </p>
        </div>

        <div className="p-5">
          <SettingSelect<AppLanguage>
            label={tr('Язык', language)}
            value={language}
            options={[
              { value: 'ru', label: 'Русский' },
              { value: 'en', label: 'English' },
              { value: 'zh', label: '简体中文' },
            ]}
            onChange={onLanguageChange}
          />
        </div>

        <div className="p-5">
          <SettingSelect<ThemeMode>
            label={tr('Тема', language)}
            value={themeMode}
            options={[
              { value: 'system', label: tr('Как в системе', language) },
              { value: 'light', label: tr('Светлая', language) },
              { value: 'dark', label: tr('Тёмная', language) },
            ]}
            onChange={onThemeModeChange}
          />
        </div>
      </div>
    </div>
  );
}
