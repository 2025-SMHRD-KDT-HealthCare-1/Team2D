import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, ArrowRight, CheckCircle, ClipboardCheck } from 'lucide-react';
import { View } from '../App';
import { socket } from '../src/lib/socket';
import { toEventTypeLabel } from '../src/lib/eventTypeLabel';
import { toRiskLevelLabel, toTriageStatusLabel } from '../src/lib/labelMaps';
import { ackEvent, getAdminEvents, getAdminOverview, getAdminTriage, getSubjectStatus } from '../src/services/adminApi';
import type { AdminEventItem, AdminOverviewResponse, AdminTriageItem, SubjectStatusResponse } from '../src/types/dto';

interface DashboardProps {
  onViewChange: (view: View) => void;
}

const EMPTY_OVERVIEW: AdminOverviewResponse = {
  totalSubjects: 0,
  totalGuardians: 0,
  alertsToday: 0,
  falsePositivesHandled: 0,
  unacknowledgedEventsToday: 0,
  highRiskEventsToday: 0,
  lastUpdatedAt: new Date().toISOString(),
  totals: {
    subjects: 0,
    guardians: 0,
  },
};

function eventKey(item: AdminEventItem) {
  return [item.eventId ?? item.analysisId ?? 'none', item.subjectId ?? 'none', item.eventType ?? 'UNKNOWN', item.occurredAt ?? ''].join('|');
}

function dedupeEvents(items: AdminEventItem[]) {
  const map = new Map<string, AdminEventItem>();
  for (const item of items) {
    map.set(eventKey(item), item);
  }
  return Array.from(map.values()).sort((a, b) => String(b.occurredAt || '').localeCompare(String(a.occurredAt || '')));
}

function getStatusBadgeClass(status: SubjectStatusResponse['status']) {
  if (status === 'DANGER') return 'bg-red-100 text-red-700';
  if (status === 'WARN') return 'bg-orange-100 text-orange-700';
  return 'bg-green-100 text-green-700';
}

function getStatusText(status: SubjectStatusResponse['status']) {
  if (status === 'DANGER') return '응급';
  if (status === 'WARN') return '주의';
  return '정상';
}

function formatDateTime(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export const Dashboard: React.FC<DashboardProps> = ({ onViewChange }) => {
  const [overview, setOverview] = useState<AdminOverviewResponse>(EMPTY_OVERVIEW);
  const [recentAlerts, setRecentAlerts] = useState<AdminEventItem[]>([]);
  const [triage, setTriage] = useState<AdminTriageItem[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [subjectStatus, setSubjectStatus] = useState<SubjectStatusResponse | null>(null);
  const [statusError, setStatusError] = useState('');
  const [isStatusLoading, setIsStatusLoading] = useState(false);
  const [isAckLoading, setIsAckLoading] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [socketConnected, setSocketConnected] = useState(false);
  const isMountedRef = useRef(true);

  const loadSnapshot = useCallback(async () => {
    try {
      setLoadError('');
      const [overviewRes, eventsRes, triageRes] = await Promise.all([getAdminOverview(), getAdminEvents(), getAdminTriage(100)]);
      if (!isMountedRef.current) return;
      setOverview(overviewRes);
      setRecentAlerts(dedupeEvents(eventsRes).slice(0, 8));
      setTriage(triageRes.slice(0, 100));
      setSelectedSubjectId((prev) => prev || String(triageRes[0]?.subjectId || ''));
    } catch (error) {
      if (!isMountedRef.current) return;
      setLoadError(error instanceof Error ? error.message : '대시보드 데이터를 불러오지 못했습니다.');
    }
  }, []);

  const loadSubjectStatus = useCallback(async (subjectId: string) => {
    if (!subjectId) {
      setSubjectStatus(null);
      return;
    }
    try {
      setIsStatusLoading(true);
      setStatusError('');
      const response = await getSubjectStatus(subjectId);
      if (!isMountedRef.current) return;
      setSubjectStatus(response);
    } catch (error) {
      if (!isMountedRef.current) return;
      setStatusError(error instanceof Error ? error.message : '대상자 상태를 불러오지 못했습니다.');
    } finally {
      if (isMountedRef.current) setIsStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    void (async () => {
      setIsLoading(true);
      await loadSnapshot();
      if (isMountedRef.current) setIsLoading(false);
    })();

    return () => {
      isMountedRef.current = false;
    };
  }, [loadSnapshot]);

  useEffect(() => {
    if (!selectedSubjectId) return;
    void loadSubjectStatus(selectedSubjectId);
    socket.emit('join:subject', { subjectId: selectedSubjectId });
    socket.emit('join_subject', { subject_id: selectedSubjectId });
  }, [selectedSubjectId, loadSubjectStatus]);

  useEffect(() => {
    const onConnect = () => {
      setSocketConnected(true);
      if (selectedSubjectId) {
        socket.emit('join:subject', { subjectId: selectedSubjectId });
        socket.emit('join_subject', { subject_id: selectedSubjectId });
      }
    };
    const onDisconnect = () => setSocketConnected(false);
    const onRefresh = () => {
      void loadSnapshot();
    };
    const onSubjectStatus = (payload: SubjectStatusResponse) => {
      if (String(payload?.subject_id || '') !== String(selectedSubjectId || '')) return;
      setSubjectStatus(payload);
      setStatusError('');
      setIsStatusLoading(false);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('event:new', onRefresh);
    socket.on('admin:alert_update', onRefresh);
    socket.on('admin:triage_update', onRefresh);
    socket.on('subject_status', onSubjectStatus);

    if (socket.connected) setSocketConnected(true);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('event:new', onRefresh);
      socket.off('admin:alert_update', onRefresh);
      socket.off('admin:triage_update', onRefresh);
      socket.off('subject_status', onSubjectStatus);
    };
  }, [loadSnapshot, selectedSubjectId]);

  useEffect(() => {
    if (socketConnected) return undefined;

    const timer = window.setInterval(() => {
      void loadSnapshot();
      if (selectedSubjectId) void loadSubjectStatus(selectedSubjectId);
    }, 8000);

    return () => {
      window.clearInterval(timer);
    };
  }, [loadSnapshot, loadSubjectStatus, socketConnected, selectedSubjectId]);

  const stats = [
    {
      label: '총 대상자 수',
      value: Number(overview.totalSubjects ?? overview.totals?.subjects ?? 0),
      icon: CheckCircle,
      color: 'bg-green-100 text-green-600',
      link: 'targets' as View,
    },
    {
      label: '오늘 이벤트 수',
      value: overview.alertsToday,
      icon: Activity,
      color: 'bg-blue-100 text-blue-600',
      link: 'events' as View,
    },
    {
      label: '미확인 이벤트 수',
      value: Number(overview.unacknowledgedEventsToday ?? overview.highRiskEventsToday ?? 0),
      icon: AlertTriangle,
      color: 'bg-red-100 text-red-600',
      link: 'events' as View,
      highlight: true,
    },
    {
      label: '오탐 처리 수',
      value: overview.falsePositivesHandled,
      icon: ClipboardCheck,
      color: 'bg-orange-100 text-orange-600',
      link: 'falseReports' as View,
    },
  ];

  const selectedTriage = useMemo(
    () => triage.find((item) => String(item.subjectId) === String(selectedSubjectId)) || triage[0] || null,
    [triage, selectedSubjectId]
  );

  const handleAck = async () => {
    const activeEvent = subjectStatus?.active_event;
    if (!activeEvent || activeEvent.ack_at) return;

    try {
      setIsAckLoading(true);
      setStatusError('');
      await ackEvent(activeEvent.event_id);
      if (selectedSubjectId) {
        await loadSubjectStatus(selectedSubjectId);
      }
      await loadSnapshot();
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : '확인 처리에 실패했습니다.');
    } finally {
      setIsAckLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <div className="space-y-8">
        {isLoading ? <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-500">대시보드 데이터를 불러오는 중입니다.</div> : null}
        {loadError ? <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{loadError}</div> : null}

        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="h-px w-full bg-slate-200" />
          <div className="flex items-center gap-3 py-3 text-sm text-slate-700">
            <span className="font-medium">소켓 연결 상태:</span>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden title={socketConnected ? '연결 양호' : '연결 끊김'}>
              <circle cx="7" cy="7" r="5.5" fill={socketConnected ? '#16a34a' : '#dc2626'} stroke="#ffffff" strokeWidth="2" />
            </svg>
            <span className={`font-semibold ${socketConnected ? 'text-emerald-600' : 'text-red-600'}`}>
              {socketConnected ? '정상' : '끊김'}
            </span>
          </div>
          <div className="h-px w-full bg-slate-200" />
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
          {stats.map((stat, index) => (
            <div
              key={index}
              onClick={() => onViewChange(stat.link)}
              className={`group cursor-pointer rounded-xl border border-slate-100 bg-white p-6 shadow-sm transition-all hover:border-slate-200 hover:shadow-md ${
                stat.highlight ? 'ring-2 ring-red-100' : ''
              }`}
            >
              <div className="mb-4 flex items-center justify-between">
                <div className={`rounded-lg p-3 ${stat.color}`}>
                  <stat.icon className="h-6 w-6" />
                </div>
                {stat.highlight ? <span className="h-3 w-3 animate-pulse rounded-full bg-red-500" /> : null}
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-medium text-slate-500">{stat.label}</h3>
                <p className={`text-3xl font-bold ${stat.highlight ? 'text-red-600' : 'text-slate-900'}`}>{stat.value}</p>
              </div>
              <div className="mt-4 flex items-center text-xs font-medium text-slate-400 transition-colors group-hover:text-emerald-600">
                상세보기 <ArrowRight className="ml-1 h-3 w-3" />
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-100 bg-white p-6 shadow-sm">
            <h3 className="mb-4 flex items-center gap-2 text-lg font-bold text-slate-800">
              <AlertTriangle className="h-5 w-5 text-red-500" />
              응급 우선순위
            </h3>
            {triage.length === 0 ? (
              <div className="text-sm text-slate-500">실시간 우선순위 대상자가 없습니다.</div>
            ) : (
              <div className="max-h-80 overflow-auto">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50">
                    <tr>
                      <th className="px-2 py-2">대상자</th>
                      <th className="px-2 py-2">점수</th>
                      <th className="px-2 py-2">상태</th>
                      <th className="px-2 py-2">최근 이벤트</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {triage.slice(0, 50).map((item) => (
                      <tr
                        key={String(item.subjectId)}
                        onClick={() => setSelectedSubjectId(String(item.subjectId))}
                        className={`cursor-pointer ${String(item.subjectId) === String(selectedSubjectId) ? 'bg-slate-50' : ''}`}
                      >
                        <td className="px-2 py-2">{item.subjectName}</td>
                        <td className="px-2 py-2 font-semibold">{item.score}</td>
                        <td className="px-2 py-2">{toTriageStatusLabel(item.statusLabel)}</td>
                        <td className="px-2 py-2">
                          {toEventTypeLabel(item.lastEventType)} / {item.lastEventAt ? new Date(item.lastEventAt).toLocaleTimeString() : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-100 bg-white p-6 shadow-sm">
            <h3 className="mb-4 flex items-center gap-2 text-lg font-bold text-slate-800">
              <ClipboardCheck className="h-5 w-5 text-blue-500" />
              대상자 현재 상태
            </h3>
            {!selectedTriage ? (
              <div className="text-sm text-slate-500">표시할 대상자가 없습니다.</div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div>
                    <p className="text-sm text-slate-500">대상자</p>
                    <p className="text-xl font-bold text-slate-900">{selectedTriage.subjectName}</p>
                      <p className="mt-2 text-sm text-slate-600">
                        마지막 감지: {isStatusLoading ? '불러오는 중...' : formatDateTime(subjectStatus?.last_detected_at)}
                      </p>
                    <p className="mt-1 text-sm text-slate-600">최근 이벤트: {toEventTypeLabel(subjectStatus?.recent_event_type || null)}</p>
                  </div>
                  <span className={`inline-flex min-h-10 items-center rounded-full px-4 text-sm font-bold ${getStatusBadgeClass(subjectStatus?.status || 'NORMAL')}`}>
                    {getStatusText(subjectStatus?.status || 'NORMAL')}
                  </span>
                </div>
                {subjectStatus?.active_event && !subjectStatus.active_event.ack_at ? (
                  <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
                    <p className="text-sm font-medium text-slate-900">{subjectStatus.active_event.message}</p>
                    <button
                      type="button"
                      onClick={() => void handleAck()}
                      disabled={isAckLoading}
                      className={`inline-flex min-h-[48px] items-center justify-center rounded-xl px-4 py-2 text-sm font-bold text-white ${
                        subjectStatus.status === 'DANGER' ? 'bg-red-600' : 'bg-orange-500'
                      } disabled:opacity-50`}
                    >
                      {isAckLoading ? '처리 중...' : subjectStatus.status === 'DANGER' ? '낙상 확인 처리' : '상태 확인 처리'}
                    </button>
                  </div>
                ) : null}
                {statusError ? <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{statusError}</div> : null}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-100 bg-white p-6 shadow-sm">
          <h3 className="mb-4 flex items-center gap-2 text-lg font-bold text-slate-800">
            <Activity className="h-5 w-5 text-blue-500" />
            최근 이상 알림
          </h3>
          <div className="space-y-3">
            {recentAlerts.length === 0 ? (
              <div className="text-sm text-slate-500">최근 알림이 없습니다.</div>
            ) : (
              recentAlerts.slice(0, 8).map((alert, index) => (
                <div key={`${eventKey(alert)}-${index}`} className="flex items-start gap-4 rounded-lg border border-red-100 bg-red-50 p-3">
                  <div className="mt-2 h-2 w-2 flex-shrink-0 rounded-full bg-red-500" />
                  <div className="flex-1">
                    <div className="flex items-start justify-between gap-4">
                      <h4 className="font-bold text-red-900">{toEventTypeLabel(alert.eventType)}</h4>
                      <span className="rounded bg-red-200 px-2 py-1 text-xs font-medium text-red-700">
                          {formatDateTime(alert.occurredAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-red-800">
                      대상자: {alert.subjectName ?? '-'} ({alert.subjectId ?? '-'}) / 단계: {toRiskLevelLabel(alert.riskLevel)}
                    </p>
                    <button onClick={() => onViewChange('events')} className="mt-2 text-xs font-bold text-red-700 hover:underline">
                      상세 보기
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
