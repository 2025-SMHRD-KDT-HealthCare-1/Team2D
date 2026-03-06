import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, Clock3, Phone, Siren, UserRound } from 'lucide-react';
import { ackEvent, getNotifications, getSubjectStatus } from '../src/services/guardianApi';
import { getEventTypeLabel, type GuardianEventItem } from '../src/models/guardian';
import { useSubjectContext } from '../src/context/SubjectContext';
import { readGuardianSettings } from '../src/lib/settings';
import { formatRelativeTime } from '../data/mock';
import { formatLastDetectedLabel } from '../src/lib/time';
import { socket } from '../src/lib/socket';
import type { SubjectStatusResponse } from '../src/types/dto';

interface HomeProps {
  currentUserPhone: string;
  goNotifications: () => void;
  goSubjects: () => void;
}

const CARD_CLASS = 'rounded-3xl border border-slate-200 bg-white p-6 shadow-sm';
const BUTTON_CLASS =
  'inline-flex min-h-[51px] items-center justify-center gap-2 rounded-xl px-4 py-3 text-base font-bold transition-colors';
const SAFE_BUTTON_CLASS =
  'safe-action-button min-h-[51px] rounded-xl px-4 py-3 text-base font-bold transition-colors';
const SECONDARY_BUTTON_CLASS = `${BUTTON_CLASS} border border-slate-300 bg-white text-slate-900`;

function getStatusText(status: 'DANGER' | 'WARN' | 'NORMAL') {
  if (status === 'DANGER') return '응급';
  if (status === 'WARN') return '주의';
  return '정상';
}

function getStatusClass(status: 'DANGER' | 'WARN' | 'NORMAL') {
  if (status === 'DANGER') return 'border-red-200 bg-red-50 text-red-700';
  if (status === 'WARN') return '';
  return 'border-emerald-200 bg-emerald-50 text-emerald-700';
}

function getRiskBadgeClass(status: 'DANGER' | 'WARN' | 'NORMAL') {
  if (status === 'DANGER') return 'bg-red-100 text-red-700';
  if (status === 'WARN') return '';
  return 'bg-emerald-100 text-emerald-700';
}

function getWarnStyle() {
  return {
    backgroundColor: '#ffedd5',
    color: '#c2410c',
    borderColor: '#fdba74',
  };
}

function StatusLabel({ status }: { status: 'DANGER' | 'WARN' | 'NORMAL' }) {
  return (
    <div className="inline-flex min-h-10 items-center gap-2 rounded-full bg-white/70 px-4 text-sm font-semibold text-slate-900">
      {status !== 'NORMAL' ? <AlertTriangle className="h-4 w-4" /> : null}
      현재 상태
    </div>
  );
}

function getRecentEventText(type: SubjectStatusResponse['recent_event_type']) {
  if (!type) return '없음';
  return getEventTypeLabel(type);
}

export function Home({ currentUserPhone, goNotifications, goSubjects }: HomeProps) {
  const { selectedSubject, selectedSubjectId, subjects, isLoading: subjectsLoading, selectSubject } = useSubjectContext();
  const [items, setItems] = useState<GuardianEventItem[]>([]);
  const [subjectStatus, setSubjectStatus] = useState<SubjectStatusResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isStatusLoading, setIsStatusLoading] = useState(true);
  const [ackLoading, setAckLoading] = useState(false);
  const [error, setError] = useState('');
  const [statusError, setStatusError] = useState('');
  const [showSubjectPicker, setShowSubjectPicker] = useState(false);
  const [primaryPhone, setPrimaryPhone] = useState('');

  useEffect(() => {
    const settings = readGuardianSettings();
    setPrimaryPhone(settings.contact.primaryPhone || currentUserPhone || '');
  }, [currentUserPhone]);

  useEffect(() => {
    const loadStatus = async () => {
      if (!selectedSubjectId) {
        setSubjectStatus(null);
        setIsStatusLoading(false);
        return;
      }
      setIsStatusLoading(true);
      setStatusError('');
      try {
        const response = await getSubjectStatus(selectedSubjectId);
        setSubjectStatus(response);
      } catch (err) {
        setStatusError(err instanceof Error ? err.message : '현재 상태를 불러오지 못했습니다.');
      } finally {
        setIsStatusLoading(false);
      }
    };

    void loadStatus();
  }, [selectedSubjectId]);

  useEffect(() => {
    const load = async () => {
      if (!selectedSubjectId) {
        setItems([]);
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setError('');
      try {
        const notifications = await getNotifications(selectedSubjectId, 20);
        setItems(notifications.slice(0, 20));
      } catch (err) {
        setError(err instanceof Error ? err.message : '데이터를 불러오지 못했습니다.');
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
          const notifications = await getNotifications(selectedSubjectId, 20);
          setItems(notifications.slice(0, 20));
        } catch {
          setItems((prev) => [nextItem, ...prev].slice(0, 20));
        }
      })();
    };

    window.addEventListener('guardian:event:new', handleSocketEvent as EventListener);
    return () => window.removeEventListener('guardian:event:new', handleSocketEvent as EventListener);
  }, [selectedSubjectId]);

  useEffect(() => {
    const handleStatusPayload = (payload: SubjectStatusResponse) => {
      if (String(payload?.subject_id || '') !== String(selectedSubjectId || '')) return;
      setSubjectStatus(payload);
      setStatusError('');
      setIsStatusLoading(false);
    };

    const handleWindowStatus = (event: Event) => {
      handleStatusPayload((event as CustomEvent<SubjectStatusResponse>).detail);
    };

    socket.on('subject_status', handleStatusPayload);
    window.addEventListener('guardian:subject_status', handleWindowStatus as EventListener);
    return () => {
      socket.off('subject_status', handleStatusPayload);
      window.removeEventListener('guardian:subject_status', handleWindowStatus as EventListener);
    };
  }, [selectedSubjectId]);

  const recentItems = items.slice(0, 3);
  const status = useMemo(() => subjectStatus?.status || 'NORMAL', [subjectStatus]);
  const hasMultipleSubjects = subjects.length > 1;
  const hasContactNumber = Boolean(primaryPhone);

  const handleEmergencyCall = () => {
    const confirmed = window.confirm('119에 바로 전화하시겠습니까?');
    if (!confirmed) return;
    window.location.href = 'tel:119';
  };

  const handleAck = async () => {
    const activeEvent = subjectStatus?.active_event;
    if (!activeEvent || activeEvent.ack_at) return;

    setAckLoading(true);
    setStatusError('');
    try {
      await ackEvent(activeEvent.event_id);
      const refreshed = await getSubjectStatus(selectedSubjectId);
      setSubjectStatus(refreshed);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : '확인 처리에 실패했습니다.');
    } finally {
      setAckLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-white pb-20 text-slate-900">
      <div className="space-y-4">
        <section className={CARD_CLASS}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-500">현재 대상자</p>
              <h1 className="mt-2 text-3xl font-bold text-slate-900">{selectedSubject?.name || '대상자 없음'}</h1>
            </div>
            {hasMultipleSubjects ? (
              <button
                type="button"
                onClick={() => setShowSubjectPicker((prev) => !prev)}
                className={`${SECONDARY_BUTTON_CLASS} shrink-0`}
              >
                전환
                <ChevronDown className={`h-4 w-4 transition-transform ${showSubjectPicker ? 'rotate-180' : ''}`} />
              </button>
            ) : null}
          </div>

          {subjectsLoading ? (
            <div className="mt-4 rounded-2xl bg-slate-50 p-4 text-base text-slate-500">대상자 목록을 불러오는 중입니다.</div>
          ) : null}

          {!subjectsLoading && subjects.length === 0 ? (
            <div className="mt-4 rounded-2xl bg-slate-50 p-4">
              <p className="text-base font-semibold text-slate-900">등록된 대상자가 없습니다.</p>
              <p className="mt-1 text-sm text-slate-500">대상자 페이지에서 먼저 등록해 주세요.</p>
              <div className="safe-action-wrap mt-3 px-0">
                <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={goSubjects}>
                  대상자 관리
                </button>
              </div>
            </div>
          ) : null}

          {showSubjectPicker && hasMultipleSubjects ? (
            <div className="mt-4 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
              {subjects.map((subject) => (
                <button
                  key={subject.subject_id}
                  type="button"
                  onClick={() => {
                    selectSubject(subject.subject_id);
                    setShowSubjectPicker(false);
                  }}
                  className={`flex min-h-[51px] w-full items-center justify-between rounded-xl px-4 text-left text-base font-semibold ${
                    selectedSubjectId === subject.subject_id ? 'bg-emerald-600 text-white' : 'bg-white text-slate-800'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <UserRound className="h-4 w-4" />
                    {subject.name}
                  </span>
                  <span className="text-sm">{selectedSubjectId === subject.subject_id ? '선택됨' : '선택'}</span>
                </button>
              ))}
            </div>
          ) : null}
        </section>

        <section className={`rounded-3xl border p-6 shadow-sm ${getStatusClass(status)}`} style={status === 'WARN' ? getWarnStyle() : undefined}>
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-3">
              <StatusLabel status={status} />
              <div>
                <p className="text-4xl font-bold text-slate-900">{getStatusText(status)}</p>
                <p className="mt-2 text-base font-medium text-slate-900">
                  {isStatusLoading ? '상태를 확인하는 중입니다.' : formatLastDetectedLabel(subjectStatus?.last_detected_at || null)}
                </p>
                <p className="mt-1 text-base text-slate-900">최근 이벤트: {getRecentEventText(subjectStatus?.recent_event_type ?? null)}</p>
              </div>
            </div>
            <div
              className={`inline-flex min-h-[51px] items-center rounded-xl px-4 text-base font-bold ${getRiskBadgeClass(status)}`}
              style={status === 'WARN' ? { backgroundColor: '#ffedd5', color: '#c2410c' } : undefined}
            >
              {getStatusText(status)}
            </div>
          </div>

          {subjectStatus?.active_event && !subjectStatus.active_event.ack_at ? (
            <div className="mt-4 space-y-3">
              <div className="rounded-2xl bg-white/80 p-4 text-sm font-medium text-slate-900">
                {subjectStatus.active_event.message}
              </div>
              <div className="safe-action-wrap px-0">
                <button
                  type="button"
                  onClick={() => void handleAck()}
                  disabled={ackLoading}
                  className={`${BUTTON_CLASS} ${status === 'DANGER' ? 'bg-red-600 text-white' : 'text-white'} disabled:opacity-50`}
                  style={status === 'WARN' ? { backgroundColor: '#f97316' } : undefined}
                >
                  {ackLoading ? '처리 중...' : status === 'DANGER' ? '낙상 확인 처리' : '상태 확인 처리'}
                </button>
              </div>
            </div>
          ) : null}

          {statusError ? <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{statusError}</div> : null}
        </section>

        <section className={CARD_CLASS}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">최근 이벤트</h2>
              <p className="mt-1 text-base text-slate-500">최신 3개 알림을 빠르게 확인해보세요.</p>
            </div>
            <div className="max-w-[180px] shrink-0">
              <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={goNotifications}>
                알림 더보기
              </button>
            </div>
          </div>

          {isLoading ? <div className="mt-4 rounded-2xl bg-slate-50 p-5 text-base text-slate-500">알림을 불러오는 중입니다.</div> : null}
          {error ? (
            <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4">
              <p className="text-base text-red-700">{error}</p>
              <div className="safe-action-wrap mt-3 px-0">
                <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={() => window.location.reload()}>
                  다시 시도
                </button>
              </div>
            </div>
          ) : null}
          {!isLoading && !error && recentItems.length === 0 ? (
            <div className="mt-4 rounded-2xl bg-slate-50 p-5 text-base text-slate-500">최근 알림이 없습니다.</div>
          ) : null}

          <div className="mt-4 space-y-3">
            {recentItems.map((item) => (
              <div key={item.id} className="rounded-2xl border border-slate-200 px-4 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="inline-flex items-center gap-2">
                      <span
                        className={`inline-flex min-h-8 items-center rounded-full px-3 text-sm font-semibold ${getRiskBadgeClass(item.risk)}`}
                        style={item.risk === 'WARN' ? { backgroundColor: '#ffedd5', color: '#c2410c' } : undefined}
                      >
                        {item.risk === 'DANGER' ? '응급' : item.risk === 'WARN' ? '주의' : '정상'}
                      </span>
                      <p className="text-lg font-semibold text-slate-900">{getEventTypeLabel(item.type)}</p>
                    </div>
                    <p className="mt-2 text-base text-slate-600">{item.description}</p>
                  </div>
                  <div className="inline-flex items-center gap-2 text-sm text-slate-500">
                    <Clock3 className="h-4 w-4" />
                    {formatRelativeTime(item.occurred_at)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className={`${CARD_CLASS} mb-8 overflow-visible`}>
          <div className="grid gap-3">
            <div className="overflow-visible rounded-2xl border border-red-200 bg-red-50 p-6">
              <div className="flex items-center gap-3">
                <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-red-100 text-red-600">
                  <Siren className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-lg font-bold text-red-700">긴급 연락</p>
                  <p className="mt-1 text-sm text-red-600">위급 시 바로 119로 연결됩니다.</p>
                </div>
              </div>
              <div className="safe-action-wrap mt-4">
                <button
                  type="button"
                  onClick={handleEmergencyCall}
                  className="safe-action-inline min-h-[48px] rounded-full bg-red-600 px-4 py-2.5 text-sm font-semibold leading-5 text-white"
                >
                  <Siren className="h-5 w-5 flex-shrink-0" />
                  119 전화하기
                </button>
              </div>
            </div>

            {hasContactNumber ? (
              <div className="safe-action-wrap px-0">
                <a href={`tel:${primaryPhone}`} className={`${SAFE_BUTTON_CLASS} bg-emerald-600 text-white`}>
                  <Phone className="h-5 w-5 flex-shrink-0" />
                  보호자 연락처로 전화하기
                </a>
              </div>
            ) : (
              <div className="safe-action-wrap px-0">
                <button type="button" disabled className={`${SAFE_BUTTON_CLASS} bg-slate-200 text-slate-500`}>
                  <Phone className="h-5 w-5 flex-shrink-0" />
                  등록된 보호자 연락처 없음
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
