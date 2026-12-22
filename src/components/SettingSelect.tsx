import { ChevronDown } from 'lucide-react';

interface SettingSelectOption<T extends string> {
  value: T;
  label: string;
}

interface SettingSelectProps<T extends string> {
  label: string;
  value: T;
  options: SettingSelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
}

export function SettingSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: SettingSelectProps<T>) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
        {label}
      </span>
      <div className="relative">
        <select
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value as T)}
          className="w-full appearance-none rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 pr-10 text-sm font-medium text-slate-900 transition-colors hover:border-slate-300 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-slate-700 dark:focus:border-slate-300 dark:focus:ring-slate-100/10"
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
        />
      </div>
    </label>
  );
}
