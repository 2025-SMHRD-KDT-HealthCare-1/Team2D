import React, { useEffect, useState } from 'react';
import { ackEvent, getAdminEventHistory, getAdminTargets, getFalsePositives, updateFalsePositive } from '../src/services/adminApi';
import { toEventTypeLabel } from '../src/lib/eventTypeLabel';
import { toFalsePositiveReasonLabel, toFalsePositiveStatusLabel, toRiskLevelLabel } from '../src/lib/labelMaps';
import { getRiskTone } from '../src/lib/riskTone';
import { socket } from '../src/lib/socket';
import type { AdminEventItem, AdminTargetItem, FalsePositiveItem } from '../src/types/dto';

export type MonitoringTab = 'events' | 'targets' | 'falseReports';

interface MonitoringProps {
  tab?: MonitoringTab;
}

const PERIODS = [
  { key: 'today', label: '오늘' },
  { key: '7d', label: '7일' },
  { key: '30d', label: '30일' },
] as const;

function formatDateTime(value?: string | null) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.toLocaleDateString('ko-KR')} ${date.toLocaleTimeString('ko-KR')}`;
}

function EmptyState({ text }: { text: string }) {
  return <div className="rounded-lg border border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">{text}</div>;
}

function TableContainer({ children }: { children: React.ReactNode }) {
  return <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">{children}</div>;
}

function buildDateRange(period: (typeof PERIODS)[number]['key']) {
  const now = new Date();
  const from = new Date(now);
  const to = new Date(now);
  to.setHours(23, 59, 59, 999);

  if (period === 'today') {
    from.setHours(0, 0, 0, 0);
  } else if (period === '7d') {
    from.setDate(from.getDate() - 6);
    from.setHours(0, 0, 0, 0);
  } else {
    from.setDate(from.getDate() - 29);
    from.setHours(0, 0, 0, 0);
  }

  return { from: from.toISOString(), to: to.toISOString() };
}

function resolveActionLabel(status: 'IN_REVIEW' | 'RESOLVED' | 'REJECTED') {
  if (status === 'IN_REVIEW') return '확인 중';
  if (status === 'RESOLVED') return '처리 완료';
  return '정상 알림으로 유지';
}

function formatPhone(phone?: string | null) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return phone || '-';
}

function renderGuardianContact(item: AdminTargetItem) {
  const summary = item.guardian_summary;
  const mainGuardian = summary?.main_guardian;

  if (!summary || summary.status_label === 'NO_GUARDIAN') {
    return (
      <div className="space-y-1">
        <div className="font-semibold text-amber-700">연결된 보호자 없음</div>
        <div className="text-xs text-slate-500">보호자 연결 필요</div>
      </div>
    );
  }

  if (summary.status_label === 'NO_MAIN_GUARDIAN') {
    return (
      <div className="space-y-1">
        <div className="font-semibold text-amber-700">메인 보호자 미지정</div>
        <div className="text-xs text-slate-500">메인 보호자 지정이 필요합니다.</div>
        {mainGuardian ? <div className="text-xs text-slate-400">대체 표시: {mainGuardian.name || '-'} / {formatPhone(mainGuardian.phone)}</div> : null}
      </div>
    );
  }

  if (summary.status_label === 'PHONE_MISSING') {
    return (
      <div className="space-y-1">
        <div className="font-semibold text-red-700">연락처 누락</div>
        <div className="text-xs text-slate-500">관리자 확인 필요</div>
        {mainGuardian ? <div className="text-xs text-slate-400">메인 보호자: {mainGuardian.name || '-'}</div> : null}
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="font-semibold text-slate-900">{formatPhone(mainGuardian?.phone)}</div>
      <div className="text-xs text-slate-500">메인 보호자: {mainGuardian?.name || '-'} / 연결 보호자 {summary.guardian_count}명</div>
    </div>
  );
}

export const Monitoring: React.FC<MonitoringProps> = ({ tab = 'events' }) => {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <div className="space-y-6">
        {tab === 'events' ? <EventsSection /> : null}
        {tab === 'targets' ? <TargetsSection /> : null}
        {tab === 'falseReports' ? <FalseReportsSection /> : null}
      </div>
    </div>
  );
};

const EventsSection: React.FC = () => {
  const [items, setItems] = useState<AdminEventItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['key']>('today');
  const [eventType, setEventType] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [ackLoadingId, setAckLoadingId] = useState<string | null>(null);

  const load = async () => {
    setIsLoading(true);
    const range = buildDateRange(period);
    const response = await getAdminEventHistory({
      from: range.from,
      to: range.to,
      type: eventType || undefined,
      page,
      pageSize,
    });
    setItems(response.items || []);
    setTotal(Number(response.total || 0));
    setIsLoading(false);
  };

  useEffect(() => {
    void load();
  }, [period, eventType, page]);

  useEffect(() => {
    const onRefresh = () => {
      if (page === 1) void load();
    };
    socket.on('event:new', onRefresh);
    socket.on('admin:alert_update', onRefresh);
    socket.on('admin:triage_update', onRefresh);
    return () => {
      socket.off('event:new', onRefresh);
      socket.off('admin:alert_update', onRefresh);
      socket.off('admin:triage_update', onRefresh);
    };
  }, [page, period, eventType]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  const handleAck = async (item: AdminEventItem) => {
    if (!item.eventId || item.ackAt) return;
    try {
      setAckLoadingId(String(item.eventId));
      await ackEvent(item.eventId);
      await load();
    } finally {
      setAckLoadingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-slate-900">이벤트 이력</h2>
        <div className="flex flex-wrap items-center gap-2">
          {PERIODS.map((option) => {
            const selected = period === option.key;
            return (
              <button
                type="button"
                key={option.key}
                onClick={() => {
                  setPage(1);
                  setPeriod(option.key);
                }}
                style={
                  selected
                    ? {
                        backgroundColor: '#059669',
                        borderColor: '#059669',
                        color: '#ffffff',
                      }
                    : undefined
                }
                className={`rounded border px-3 py-2 text-sm transition-colors ${
                  selected
                    ? 'border-emerald-600 bg-emerald-600 font-semibold text-white shadow-sm'
                    : 'border-slate-300 bg-white font-medium text-slate-700 hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-700'
                }`}
              >
                {option.label}
              </button>
            );
          })}
          <select
            value={eventType}
            onChange={(e) => {
              setPage(1);
              setEventType(e.target.value);
            }}
            className="rounded border border-slate-300 px-3 py-2 text-sm text-slate-900"
          >
            <option value="">전체 유형</option>
            <option value="FALL">낙상</option>
            <option value="WANDER">배회</option>
            <option value="INACTIVE">무활동</option>
          </select>
        </div>
      </div>

      {isLoading ? <EmptyState text="이벤트를 불러오는 중입니다." /> : null}
      {!isLoading && items.length === 0 ? <EmptyState text="조건에 맞는 이벤트가 없습니다." /> : null}

      {items.length > 0 ? (
        <TableContainer>
          <table className="min-w-[860px] w-full text-left">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">유형</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">단계</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">대상자</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">확인 상태</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">발생 시각</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">작업</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item, index) => {
                const tone = getRiskTone(item.riskLevel);
                return (
                  <tr key={`${item.eventId ?? item.analysisId ?? 'none'}-${index}`}>
                    <td className="px-6 py-4 text-sm">{toEventTypeLabel(item.eventType)}</td>
                    <td className="px-6 py-4 text-sm">
                      <span
                        className="inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold"
                        style={{
                          backgroundColor: tone.containerBg,
                          borderColor: tone.borderColor,
                          color: tone.badgeText,
                        }}
                      >
                        {toRiskLevelLabel(item.riskLevel)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm">
                      {item.subjectName ?? '-'} ({item.subjectId ?? '-'})
                    </td>
                    <td className="px-6 py-4 text-sm">
                      {item.ackAt ? (
                        <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                          확인 완료
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
                          미확인
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-sm">{formatDateTime(item.occurredAt)}</td>
                    <td className="px-6 py-4 text-sm">
                      {item.sourceType === 'event' && item.eventId ? (
                        <button
                          type="button"
                          onClick={() => void handleAck(item)}
                          disabled={Boolean(item.ackAt) || ackLoadingId === String(item.eventId)}
                          className={`rounded border px-3 py-1.5 text-xs font-semibold ${
                            item.ackAt
                              ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-500'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          } disabled:opacity-70`}
                        >
                          {ackLoadingId === String(item.eventId) ? '처리 중...' : item.ackAt ? '확인 완료' : '확인 처리'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableContainer>
      ) : null}

      <div className="flex items-center justify-between">
        <span className="text-sm text-slate-500">총 {total}건</span>
        <div className="flex items-center gap-2">
          <button onClick={() => setPage((prev) => Math.max(1, prev - 1))} disabled={page <= 1} className="rounded border border-slate-300 px-3 py-1 text-sm disabled:opacity-50">
            이전
          </button>
          <span className="text-sm text-slate-700">
            {page} / {pageCount}
          </span>
          <button onClick={() => setPage((prev) => Math.min(pageCount, prev + 1))} disabled={page >= pageCount} className="rounded border border-slate-300 px-3 py-1 text-sm disabled:opacity-50">
            다음
          </button>
        </div>
      </div>
    </div>
  );
};

const TargetsSection: React.FC = () => {
  const [items, setItems] = useState<AdminTargetItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      const response = await getAdminTargets();
      setItems(response);
      setIsLoading(false);
    };
    void load();
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-slate-900">모니터링 대상자</h2>
      </div>
      {isLoading ? <EmptyState text="대상자 목록을 불러오는 중입니다." /> : null}
      {!isLoading && items.length === 0 ? <EmptyState text="등록된 대상자가 없습니다." /> : null}
      {items.length > 0 ? (
        <TableContainer>
          <table className="min-w-[1040px] w-full text-left">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">ID</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">이름</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">나이/성별</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">메인 보호자 연락처</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">등록일</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={String(item.subjectId)}>
                  <td className="px-6 py-4 text-sm">{item.subjectId}</td>
                  <td className="px-6 py-4 text-sm">{item.name}</td>
                  <td className="px-6 py-4 text-sm">
                    {item.age ?? '-'} / {item.gender ?? '-'}
                  </td>
                  <td className="px-6 py-4 text-sm">{renderGuardianContact(item)}</td>
                  <td className="px-6 py-4 text-sm">{formatDateTime(item.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableContainer>
      ) : null}
    </div>
  );
};

const FalseReportsSection: React.FC = () => {
  const [status, setStatus] = useState('');
  const [items, setItems] = useState<FalsePositiveItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState('');

  const load = async () => {
    setIsLoading(true);
    setActionError('');
    const response = await getFalsePositives(status || undefined).catch(() => []);
    setItems(response);
    setIsLoading(false);
  };

  useEffect(() => {
    void load();
  }, [status]);

  const handleUpdateStatus = async (item: FalsePositiveItem, nextStatus: 'IN_REVIEW' | 'RESOLVED' | 'REJECTED') => {
    const actionLabel = resolveActionLabel(nextStatus);
    const actionNote = window.prompt(`${actionLabel} 메모를 입력하세요.`, item.action_note || '') ?? '';

    try {
      setActionLoadingId(item.report_id);
      setActionError('');
      await updateFalsePositive(item.report_id, {
        status: nextStatus,
        action_note: actionNote.trim() || undefined,
      });
      await load();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '오탐 처리 상태 변경에 실패했습니다.');
    } finally {
      setActionLoadingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-slate-900">오탐 처리</h2>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-sm text-slate-900">
          <option value="">전체 상태</option>
          <option value="PENDING">접수됨</option>
          <option value="IN_REVIEW">확인 중</option>
          <option value="RESOLVED">처리 완료</option>
          <option value="REJECTED">정상 알림으로 유지</option>
        </select>
      </div>

      {actionError ? <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{actionError}</div> : null}
      {isLoading ? <EmptyState text="오탐 처리 목록을 불러오는 중입니다." /> : null}
      {!isLoading && items.length === 0 ? <EmptyState text="오탐 처리 내역이 없습니다." /> : null}

      {items.length > 0 ? (
        <TableContainer>
          <table className="min-w-[1240px] w-full text-left">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">ID</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">대상자</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">알림/이벤트</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">신고자</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">신고 사유</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">Guardian 코멘트</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">상태</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">조치 메모</th>
                <th className="px-6 py-4 text-xs font-semibold uppercase text-slate-500">작업</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={item.report_id}>
                  <td className="px-6 py-4 text-sm">{item.report_id}</td>
                  <td className="px-6 py-4 text-sm">{item.subject_id ?? '-'}</td>
                  <td className="px-6 py-4 text-sm">알림 {item.notification_id ?? '-'} / 이벤트 {item.event_id ?? '-'}</td>
                  <td className="px-6 py-4 text-sm">{item.reported_by_name || item.reporter_user_id || '-'}</td>
                  <td className="px-6 py-4 text-sm">{toFalsePositiveReasonLabel(item.reason_code)}</td>
                  <td className="px-6 py-4 text-sm">{item.comment || '-'}</td>
                  <td className="px-6 py-4 text-sm">{toFalsePositiveStatusLabel(item.status)}</td>
                  <td className="px-6 py-4 text-sm">
                    <div>{item.action_note || '-'}</div>
                    <div className="mt-1 text-xs text-slate-400">
                      처리자: {item.resolved_by_admin_name || item.resolved_by_admin_id || '-'} / {formatDateTime(item.resolved_at)}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => void handleUpdateStatus(item, 'IN_REVIEW')}
                        disabled={actionLoadingId === item.report_id}
                        className="rounded border border-blue-200 bg-blue-50 px-2 py-1 text-xs text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                      >
                        {actionLoadingId === item.report_id ? '처리 중...' : '확인 중'}
                      </button>
                      <button
                        onClick={() => void handleUpdateStatus(item, 'RESOLVED')}
                        disabled={actionLoadingId === item.report_id}
                        className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                      >
                        {actionLoadingId === item.report_id ? '처리 중...' : '처리 완료'}
                      </button>
                      <button
                        onClick={() => void handleUpdateStatus(item, 'REJECTED')}
                        disabled={actionLoadingId === item.report_id}
                        className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-700 hover:bg-amber-100 disabled:opacity-50"
                      >
                        {actionLoadingId === item.report_id ? '처리 중...' : '정상 알림으로 유지'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableContainer>
      ) : null}
    </div>
  );
};
