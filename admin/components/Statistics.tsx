import React, { useEffect, useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, Legend } from 'recharts';
import { getAdminStatistics } from '../src/services/adminApi';
import type { AdminStatisticsResponse } from '../src/types/dto';

type Period = 'day' | 'week' | 'month';

const PERIOD_OPTIONS: Array<{ key: Period; label: string }> = [
  { key: 'day', label: '오늘' },
  { key: 'week', label: '7일' },
  { key: 'month', label: '30일' },
];

function getPeriodDescription(period: Period) {
  if (period === 'day') return '오늘 00시부터 현재까지 시간대별 발생 현황입니다.';
  if (period === 'week') return '오늘을 포함한 최근 7일의 날짜별 발생 현황입니다.';
  return '오늘을 포함한 최근 30일의 날짜별 발생 현황입니다.';
}

export const Statistics: React.FC = () => {
  const [period, setPeriod] = useState<Period>('day');
  const [stats, setStats] = useState<AdminStatisticsResponse>({ period: 'day', series: [] });
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      setErrorMessage('');
      try {
        const response = await getAdminStatistics(period);
        setStats(response);
      } catch (error) {
        setStats({ period, series: [] });
        setErrorMessage(error instanceof Error ? error.message : '통계 데이터를 불러오지 못했습니다.');
      } finally {
        setIsLoading(false);
      }
    };

    void load();
  }, [period, reloadKey]);

  const summary = useMemo(() => {
    return stats.series.reduce(
      (acc, row) => {
        acc.total += row.total;
        acc.fall += row.fall;
        acc.wander += row.wander;
        acc.inactive += row.inactive;
        return acc;
      },
      { total: 0, fall: 0, wander: 0, inactive: 0 }
    );
  }, [stats.series]);

  const activeSeries = useMemo(() => stats.series.filter((row) => row.total > 0), [stats.series]);
  const hasEvents = summary.total > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {PERIOD_OPTIONS.map((option) => {
          const isActive = period === option.key;
          return (
            <button
              key={option.key}
              type="button"
              onClick={() => setPeriod(option.key)}
              className="rounded-lg border px-4 py-2 text-sm font-semibold transition-colors"
              style={
                isActive
                  ? {
                      backgroundColor: '#059669',
                      borderColor: '#059669',
                      color: '#ffffff',
                    }
                  : undefined
              }
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <p className="text-sm font-medium text-slate-700">{getPeriodDescription(period)}</p>
        <p className="mt-1 text-sm text-slate-500">
          선택한 기간의 이벤트를 시간대와 유형 기준으로 보여줍니다.
        </p>
      </div>

      {isLoading ? <div className="rounded-lg bg-white p-4 text-sm text-gray-500">통계 데이터를 불러오는 중...</div> : null}

      {errorMessage ? (
        <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setReloadKey((value) => value + 1)}
            className="rounded-md border border-red-200 bg-white px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100"
          >
            다시 시도
          </button>
        </div>
      ) : null}

      {!isLoading && !errorMessage && !hasEvents ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">
          선택한 기간에는 이벤트가 없습니다. 그래서 상세 그래프와 발생 시점 목록도 표시되지 않습니다.
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6">
        <div className="min-w-0 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
          <h3 className="mb-2 text-lg font-bold text-gray-800">전체 이벤트 발생 수</h3>
          <p className="mb-6 text-sm text-slate-500">{period === 'day' ? '시간대별' : '날짜별'} 전체 이벤트 건수입니다.</p>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.series} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                <Tooltip />
                <Bar dataKey="total" name="전체 이벤트" fill="#10b981" radius={[4, 4, 0, 0]} barSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {hasEvents ? (
          <div className="min-w-0 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
            <h3 className="mb-2 text-lg font-bold text-gray-800">이벤트 발생 시점과 유형</h3>
            <p className="mb-6 text-sm text-slate-500">
              이벤트가 실제로 발생한 {period === 'day' ? '시간대' : '날짜'}만 표시합니다.
            </p>

            {activeSeries.length <= 6 ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {activeSeries.map((row) => (
                  <div key={row.label} className="rounded-xl border border-emerald-100 bg-emerald-50 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-base font-bold text-slate-900">{period === 'day' ? `${row.label}시` : row.label}</p>
                      <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-emerald-700">전체 {row.total}건</span>
                    </div>
                    <div className="mt-4 space-y-2 text-sm text-slate-700">
                      <div className="flex items-center justify-between rounded-lg bg-white px-3 py-2">
                        <span>낙상</span>
                        <strong className="text-red-600">{row.fall}</strong>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-white px-3 py-2">
                        <span>배회</span>
                        <strong className="text-orange-500">{row.wander}</strong>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-white px-3 py-2">
                        <span>무활동</span>
                        <strong className="text-blue-600">{row.inactive}</strong>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={stats.series} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                    <Tooltip />
                    <Legend />
                    <Line type="monotone" dataKey="fall" name="낙상" stroke="#ef4444" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                    <Line type="monotone" dataKey="wander" name="배회" stroke="#f97316" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                    <Line type="monotone" dataKey="inactive" name="무활동" stroke="#2563eb" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
};
