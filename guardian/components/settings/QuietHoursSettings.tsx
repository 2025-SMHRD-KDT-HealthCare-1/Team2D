import React from 'react';
import { MoonStar } from 'lucide-react';

interface QuietHoursSettingsProps {
  enabled: boolean;
  start: string;
  end: string;
  onToggle: (next: boolean) => void;
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
}

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'));
const MINUTE_OPTIONS = ['00', '10', '20', '30', '40', '50'];

const PERIOD_OPTIONS = ['오전', '오후'] as const;
const DISPLAY_HOUR_OPTIONS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'));

function toDisplayHour(hour: string) {
  const hourNumber = Number(hour);
  const displayHour = hourNumber % 12 === 0 ? 12 : hourNumber % 12;
  return String(displayHour).padStart(2, '0');
}

function getPeriod(hour: string) {
  return Number(hour) >= 12 ? '오후' : '오전';
}

function to24Hour(period: '오전' | '오후', displayHour: string) {
  const parsedHour = Number(displayHour) % 12;
  const nextHour = period === '오후' ? parsedHour + 12 : parsedHour;
  return String(nextHour % 24).padStart(2, '0');
}

function parseTime(value: string) {
  const [hour = '00', minute = '00'] = String(value || '00:00').split(':');
  return {
    hour: HOUR_OPTIONS.includes(hour) ? hour : '00',
    minute: MINUTE_OPTIONS.includes(minute) ? minute : '00',
  };
}

function formatDisplayTime(value: string) {
  const { hour, minute } = parseTime(value);
  const hourNumber = Number(hour);
  const period = hourNumber >= 12 ? '오후' : '오전';
  const displayHour = hourNumber % 12 === 0 ? 12 : hourNumber % 12;
  return `${period} ${displayHour}:${minute}`;
}

function TimeSelectRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
}) {
  const { hour, minute } = parseTime(value);
  const period = getPeriod(hour);
  const displayHour = toDisplayHour(hour);

  return (
    <div className="rounded-2xl border border-slate-200 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-500">{label}</p>
          <p className="mt-1 text-lg font-bold text-slate-900">{formatDisplayTime(value)}</p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <label className="grid gap-1">
          <span className="text-xs font-semibold text-slate-500">오전 / 오후</span>
          <select
            value={period}
            onChange={(event) => onChange(`${to24Hour(event.target.value as '오전' | '오후', displayHour)}:${minute}`)}
            className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 outline-none"
          >
            {PERIOD_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="text-xs font-semibold text-slate-500">시간</span>
          <select
            value={displayHour}
            onChange={(event) => onChange(`${to24Hour(period, event.target.value)}:${minute}`)}
            className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 outline-none"
          >
            {DISPLAY_HOUR_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {Number(option)}시
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="text-xs font-semibold text-slate-500">분</span>
          <select
            value={minute}
            onChange={(event) => onChange(`${hour}:${event.target.value}`)}
            className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 outline-none"
          >
            {MINUTE_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}분
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

export function QuietHoursSettings({
  enabled,
  start,
  end,
  onToggle,
  onStartChange,
  onEndChange,
}: QuietHoursSettingsProps) {
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <MoonStar className="mt-1 h-5 w-5 text-emerald-600" />
        <div className="min-w-0 flex-1">
          <div className="flex min-h-[72px] items-center justify-between gap-4">
            <div className="flex-1 pr-3">
              <h2 className="text-xl font-bold text-slate-900">야간 무음</h2>
              <p className="mt-1 text-sm leading-5 text-slate-500">지정한 시간에는 실시간 알림 표시를 줄입니다.</p>
            </div>
            <button
              type="button"
              aria-pressed={enabled}
              onClick={() => onToggle(!enabled)}
              className="relative shrink-0 border-0 p-0"
              style={{
                display: 'inline-flex',
                width: '48px',
                height: '28px',
                alignItems: 'center',
                justifyContent: 'flex-start',
                borderRadius: '9999px',
                backgroundColor: enabled ? '#22c55e' : '#cbd5e1',
                boxShadow: 'inset 0 0 0 1px rgba(15, 23, 42, 0.06)',
              }}
            >
              <span
                className="inline-block rounded-full bg-white shadow transition-transform"
                style={{
                  width: '20px',
                  height: '20px',
                  transform: enabled ? 'translateX(24px)' : 'translateX(4px)',
                }}
              />
            </button>
          </div>

          {enabled ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <TimeSelectRow label="시작 시간" value={start} onChange={onStartChange} />
              <TimeSelectRow label="종료 시간" value={end} onChange={onEndChange} />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
