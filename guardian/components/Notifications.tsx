import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Bell, Clock3 } from 'lucide-react';
import { getFalseReports, getNotifications, type FalseReportItem } from '../src/services/guardianApi';
import { getEventTypeLabel, type GuardianEventItem } from '../src/models/guardian';
import { useSubjectContext } from '../src/context/SubjectContext';
import { formatRelativeTime } from '../data/mock';

type FilterKey = 'all' | 'danger' | 'unread';

interface NotificationsProps {
  onOpenDetail: (item: GuardianEventItem) => void;
}

const FILTER_BUTTON_CLASS =
  'safe-pill-button inline-flex min-h-[44px] items-center justify-center rounded-full border px-4 py-2 text-sm font-bold transition-colors';

function riskLabel(item: GuardianEventItem) {
  if (item.risk === 'DANGER') return '응급';
  if (item.risk === 'WARN') return '주의';
  return '정상';
}

function riskClass(item: GuardianEventItem) {
  if (item.risk === 'DANGER') return 'bg-red-50 text-red-700';
  if (item.risk === 'WARN') return '';
  return 'bg-slate-100 text-slate-600';
}

function iconWrapClass(item: GuardianEventItem) {
  if (item.risk === 'DANGER') return 'bg-red-50 text-red-600';
  if (item.risk === 'WARN') return '';
  return 'bg-slate-100 text-slate-500';
}

function getFilterButtonClass(active: boolean) {
  if (active) {
    return `${FILTER_BUTTON_CLASS} shadow-sm`;
  }
  return FILTER_BUTTON_CLASS;
}

function getFilterButtonStyle(active: boolean): React.CSSProperties {
  if (active) {
    return {
      backgroundColor: '#16a34a',
      borderColor: '#15803d',
      color: '#ffffff',
    };
  }

  return {
    backgroundColor: '#f8fafc',
    borderColor: '#cbd5e1',
    color: '#334155',
  };
}

function toFalseReportStatusLabel(status?: string | null) {
  const key = String(status || '').trim().toUpperCase();
  if (key === 'IN_REVIEW') return '오탐 검토 중';
  if (key === 'RESOLVED') return '오탐 처리 완료';
  if (key === 'REJECTED') return '정상 알림 유지';
  return '오탐 신고됨';
}

function getFalseReportForItem(item: GuardianEventItem, reports: FalseReportItem[]) {
  return (
    reports.find((report) => report.notification_id !== null && String(report.notification_id) === String(item.notification_id || '')) ||
    reports.find((report) => report.event_id !== null && String(report.event_id) === String(item.event_id || '')) ||
    null
  );
}

export function Notifications({ onOpenDetail }: NotificationsProps) {
  const { selectedSubject, selectedSubjectId } = useSubjectContext();
  const [items, setItems] = useState<GuardianEventItem[]>([]);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [falseReports, setFalseReports] = useState<FalseReportItem[]>([]);

  useEffect(() => {
    const load = async () => {
      if (!selectedSubjectId) {
        setItems([]);
        setFalseReports([]);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setError('');
      try {
        const [notifications, reports] = await Promise.all([
          getNotifications(selectedSubjectId, 50),
          getFalseReports(selectedSubjectId, { limit: 200 }),
        ]);
        setItems(notifications.slice(0, 50));
        setFalseReports(reports);
      } catch (err) {
        setError(err instanceof Error ? err.message : '알림을 불러오지 못했습니다.');
      } finally {
        setIsLoading(false);
      }
    };

    void load();

    const handleSocketEvent = (event: Event) => {
      const nextItem = (event as CustomEvent<GuardianEventItem>).detail;
      if (nextItem.subject_id !== selectedSubjectId) return;

      void (async () => {
        try {
          const notifications = await getNotifications(selectedSubjectId, 50);
          setItems(notifications.slice(0, 50));
        } catch {
          setItems((prev) => [{ ...nextItem, notification_id: nextItem.notification_id || nextItem.id, read: false }, ...prev].slice(0, 50));
        }
      })();
    };

    const handleReadEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ id: string }>).detail;
      if (!detail?.id) return;
      setItems((prev) =>
        prev.map((item) =>
          item.id === detail.id || item.notification_id === detail.id || item.event_id === detail.id ? { ...item, read: true } : item
        )
      );
    };

    const handleFalseReportCreated = (event: Event) => {
      const report = (event as CustomEvent<FalseReportItem>).detail;
      if (!report) return;
      setFalseReports((prev) => [report, ...prev.filter((item) => item.report_id !== report.report_id)]);
    };

    window.addEventListener('guardian:event:new', handleSocketEvent as EventListener);
    window.addEventListener('guardian:notification-read', handleReadEvent as EventListener);
    window.addEventListener('guardian:false-report-created', handleFalseReportCreated as EventListener);
    return () => {
      window.removeEventListener('guardian:event:new', handleSocketEvent as EventListener);
      window.removeEventListener('guardian:notification-read', handleReadEvent as EventListener);
      window.removeEventListener('guardian:false-report-created', handleFalseReportCreated as EventListener);
    };
  }, [selectedSubjectId]);

  const filteredItems = useMemo(() => {
    if (filter === 'danger') return items.filter((item) => item.risk === 'DANGER');
    if (filter === 'unread') return items.filter((item) => !item.read);
    return items;
  }, [items, filter]);

  return (
    <div className="min-h-screen bg-white pb-28 text-slate-900">
      <div className="space-y-4">
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <h1 className="text-3xl font-bold text-slate-900">알림</h1>
          <p className="mt-1 text-base text-slate-600">
            {selectedSubject ? `${selectedSubject.name} 대상자의 최근 알림입니다.` : '먼저 대상자를 선택해 주세요.'}
          </p>

          <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}
              className={getFilterButtonClass(filter === 'all')}
              style={getFilterButtonStyle(filter === 'all')}
            >
              전체
            </button>
            <button
              type="button"
              aria-pressed={filter === 'danger'}
              onClick={() => setFilter('danger')}
              className={getFilterButtonClass(filter === 'danger')}
              style={getFilterButtonStyle(filter === 'danger')}
            >
              응급
            </button>
            <button
              type="button"
              aria-pressed={filter === 'unread'}
              onClick={() => setFilter('unread')}
              className={getFilterButtonClass(filter === 'unread')}
              style={getFilterButtonStyle(filter === 'unread')}
            >
              미확인
            </button>
          </div>
        </section>

        {isLoading ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-base text-slate-600">불러오는 중입니다.</p>
          </div>
        ) : null}

        {error ? (
          <div className="rounded-3xl border border-red-200 bg-red-50 p-5 shadow-sm">
            <p className="text-base text-red-700">{error}</p>
            <div className="safe-action-wrap mt-3 max-w-[180px] px-0">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="safe-action-button min-h-[44px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-900"
              >
                다시 시도
              </button>
            </div>
          </div>
        ) : null}

        {!isLoading && !error && filteredItems.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <Bell className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-3 text-lg font-semibold text-slate-900">알림이 없습니다.</p>
          </div>
        ) : null}

        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          {filteredItems.map((item, index) => {
            const falseReport = getFalseReportForItem(item, falseReports);

            return (
              <button
                key={item.notification_id || item.id}
                type="button"
                onClick={() => onOpenDetail(item)}
                className={`flex w-full items-start gap-3 px-4 py-4 text-left transition-colors hover:bg-slate-50 ${
                  index !== filteredItems.length - 1 ? 'border-b border-slate-200' : ''
                }`}
              >
                <div
                  className={`mt-0.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${iconWrapClass(item)}`}
                  style={item.risk === 'WARN' ? { backgroundColor: '#ffedd5', color: '#c2410c' } : undefined}
                >
                  <AlertTriangle className="h-5 w-5" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-base font-bold text-slate-900">{getEventTypeLabel(item.type)}</p>
                        {!item.read ? <span className="inline-flex h-2.5 w-2.5 rounded-full bg-red-500" /> : null}
                        {falseReport ? (
                          <span className="inline-flex min-h-7 items-center rounded-full bg-emerald-50 px-2.5 text-xs font-bold text-emerald-700">
                            {toFalseReportStatusLabel(falseReport.status)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm leading-5 text-slate-600">{item.description}</p>
                    </div>

                    <div className="shrink-0 text-right">
                      <span
                        className={`inline-flex min-h-7 items-center rounded-full px-2.5 text-xs font-bold ${riskClass(item)}`}
                        style={item.risk === 'WARN' ? { backgroundColor: '#ffedd5', color: '#c2410c' } : undefined}
                      >
                        {riskLabel(item)}
                      </span>
                      <div className="mt-2 inline-flex items-center gap-1 text-xs text-slate-400">
                        <Clock3 className="h-3.5 w-3.5" />
                        {formatRelativeTime(item.occurred_at)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 text-xs font-semibold text-slate-400">{item.read ? '확인 완료' : '미확인 알림'}</div>
                </div>
              </button>
            );
          })}
        </section>
      </div>
    </div>
  );
}
