import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, Phone } from 'lucide-react';
import { ackEvent, createFalseReport, getFalseReports, getNotificationDetail, markNotificationAsRead, type FalseReportItem } from '../src/services/guardianApi';
import { useSubjectContext } from '../src/context/SubjectContext';
import { getEventTypeLabel, type GuardianEventItem } from '../src/models/guardian';
import { readGuardianSettings } from '../src/lib/settings';

const FALSE_REPORT_REASONS = [
  { id: 'NOT_FALL', label: '오인식' },
  { id: 'NORMAL_ACTIVITY', label: '행동 정상' },
  { id: 'CAMERA_ANGLE', label: '카메라 각도' },
  { id: 'OCCLUSION', label: '가림' },
  { id: 'OTHER', label: '기타' },
] as const;

interface NotificationDetailPageProps {
  notificationId: string;
  notificationSource: GuardianEventItem['source'];
  currentUserPhone: string;
  onBack: () => void;
}

const CARD_CLASS = 'rounded-3xl border border-slate-200 bg-white p-6 shadow-sm';
const ACTION_BUTTON_CLASS = 'safe-action-button min-h-[51px] rounded-xl px-4 py-3 text-base font-bold transition-colors';

function riskText(risk: GuardianEventItem['risk']) {
  if (risk === 'DANGER') return '응급';
  if (risk === 'WARN') return '주의';
  return '정상';
}

function riskClass(risk: GuardianEventItem['risk']) {
  if (risk === 'DANGER') return 'bg-red-50 text-red-700';
  if (risk === 'WARN') return '';
  return 'bg-slate-100 text-slate-700';
}

function summarizeMeta(meta: Record<string, unknown>) {
  const entries = Object.entries(meta || {}).filter(([, value]) => value !== null && value !== undefined && value !== '');
  if (!entries.length) return '';
  return entries
    .slice(0, 3)
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(' / ');
}

function formatConfidence(confidence: number) {
  if (confidence <= 1) return `${Math.round(confidence * 100)}%`;
  return `${Math.round(confidence)}%`;
}

function toFalseReportStatusLabel(status?: string | null) {
  const key = String(status || '').trim().toUpperCase();
  if (key === 'IN_REVIEW') return '오탐 검토 중';
  if (key === 'RESOLVED') return '오탐 처리 완료';
  if (key === 'REJECTED') return '정상 알림으로 유지';
  return '오탐 신고됨';
}

function isSameFalseReportTarget(report: FalseReportItem, item: GuardianEventItem) {
  const reportNotificationId = report.notification_id ? String(report.notification_id) : '';
  const reportEventId = report.event_id ? String(report.event_id) : '';
  return (
    (reportNotificationId && reportNotificationId === String(item.notification_id || '')) ||
    (reportEventId && reportEventId === String(item.event_id || ''))
  );
}

export function NotificationDetailPage({ notificationId, notificationSource, currentUserPhone, onBack }: NotificationDetailPageProps) {
  const { selectedSubjectId, selectedSubject } = useSubjectContext();
  const [item, setItem] = useState<GuardianEventItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [showReportForm, setShowReportForm] = useState(false);
  const [reason, setReason] = useState<(typeof FALSE_REPORT_REASONS)[number]['id']>('NOT_FALL');
  const [detail, setDetail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [primaryPhone, setPrimaryPhone] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [existingReport, setExistingReport] = useState<FalseReportItem | null>(null);

  useEffect(() => {
    const settings = readGuardianSettings();
    setPrimaryPhone(settings.contact.primaryPhone || currentUserPhone || '');
  }, [currentUserPhone]);

  useEffect(() => {
    const load = async () => {
      if (!selectedSubjectId) {
        setItem(null);
        setExistingReport(null);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setError('');
      setSuccessMessage('');

      try {
        const response = await getNotificationDetail(selectedSubjectId, notificationId, notificationSource);
        setItem(response);
        if (response) {
          const reports = await getFalseReports(selectedSubjectId, {
            limit: 20,
            notification_id: response.notification_id,
            event_id: response.event_id,
          });
          setExistingReport(reports.find((report) => isSameFalseReportTarget(report, response)) || null);
        } else {
          setExistingReport(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : '알림 정보를 불러오지 못했습니다.');
      } finally {
        setIsLoading(false);
      }
    };

    void load();
  }, [selectedSubjectId, notificationId, notificationSource]);

  useEffect(() => {
    const handleCreated = (event: Event) => {
      const report = (event as CustomEvent<FalseReportItem>).detail;
      if (!item) return;
      if (!isSameFalseReportTarget(report, item)) return;
      setExistingReport(report);
    };

    window.addEventListener('guardian:false-report-created', handleCreated as EventListener);
    return () => window.removeEventListener('guardian:false-report-created', handleCreated as EventListener);
  }, [item]);

  const contactNumber = useMemo(
    () => selectedSubject?.phone || selectedSubject?.emergency_phone || primaryPhone || '',
    [selectedSubject, primaryPhone]
  );
  const canMarkAsRead = Boolean(item?.notification_id || item?.event_id);
  const contactLabel = selectedSubject?.phone
    ? '대상자에게 전화하기'
    : selectedSubject?.emergency_phone
      ? '비상 연락처로 전화하기'
      : primaryPhone
        ? '보호자 연락처로 전화하기'
        : '전화번호 없음';

  const handleContactCall = () => {
    if (!contactNumber) return;
    window.location.href = `tel:${contactNumber}`;
  };

  const handleMarkRead = async () => {
    if (!item) return;
    const targetId = item.notification_id || item.event_id || item.id;
    try {
      if (item.notification_id) {
        await markNotificationAsRead(targetId);
      } else if (item.event_id) {
        await ackEvent(item.event_id);
      } else {
        return;
      }
      setItem((prev) => (prev ? { ...prev, read: true } : prev));
      window.dispatchEvent(new CustomEvent('guardian:notification-read', { detail: { id: targetId } }));
      setSuccessMessage('알림을 확인 처리했습니다.');
    } catch (err) {
      setError(err instanceof Error ? err.message : '알림 확인 처리에 실패했습니다.');
    }
  };

  const handleFalseReport = async () => {
    if (!selectedSubjectId || !item || existingReport) return;
    setIsSubmitting(true);
    setError('');
    setSuccessMessage('');
    try {
      const report = await createFalseReport({
        subject_id: selectedSubjectId,
        event_id: item.event_id,
        notification_id: item.notification_id,
        reason_code: reason,
        comment: detail,
      });
      setExistingReport(report);
      setShowReportForm(false);
      setDetail('');
      setSuccessMessage('오탐 신고가 접수되었습니다.');
      window.dispatchEvent(new CustomEvent('guardian:false-report-created', { detail: report }));
    } catch (err) {
      setError(err instanceof Error ? err.message : '오탐 신고에 실패했습니다.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-white pb-28 text-slate-900">
      <div className="space-y-4">
        <button type="button" onClick={onBack} className="inline-flex min-h-[51px] items-center gap-2 text-base font-semibold text-slate-700">
          <ArrowLeft className="h-5 w-5" />
          알림 목록으로
        </button>

        {isLoading ? (
          <div className={CARD_CLASS}>
            <p className="text-base text-slate-600">불러오는 중입니다.</p>
          </div>
        ) : null}
        {error ? <div className="rounded-3xl border border-red-200 bg-red-50 p-4 text-base text-red-700">{error}</div> : null}
        {successMessage ? <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-4 text-base text-emerald-700">{successMessage}</div> : null}
        {!isLoading && !item ? (
          <div className={CARD_CLASS}>
            <p className="text-base text-slate-600">알림 정보를 찾을 수 없습니다.</p>
          </div>
        ) : null}

        {item ? (
          <>
            <section className={CARD_CLASS}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-500">{selectedSubject?.name || '대상자'}</p>
                  <h1 className="mt-2 text-3xl font-bold text-slate-900">{getEventTypeLabel(item.type)}</h1>
                  <p className="mt-3 text-lg text-slate-600">{item.description}</p>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <span
                    className={`inline-flex min-h-10 items-center rounded-full px-4 text-sm font-semibold ${riskClass(item.risk)}`}
                    style={item.risk === 'WARN' ? { backgroundColor: '#ffedd5', color: '#c2410c' } : undefined}
                  >
                    {riskText(item.risk)}
                  </span>
                  {existingReport ? (
                    <span className="inline-flex min-h-9 items-center rounded-full bg-emerald-50 px-4 text-sm font-semibold text-emerald-700">
                      {toFalseReportStatusLabel(existingReport.status)}
                    </span>
                  ) : null}
                </div>
              </div>

              <dl className="mt-5 grid gap-4 rounded-2xl bg-slate-50 p-4 text-base">
                <div>
                  <dt className="text-sm text-slate-500">유형</dt>
                  <dd className="mt-1 font-semibold text-slate-900">{getEventTypeLabel(item.type)}</dd>
                </div>
                <div>
                  <dt className="text-sm text-slate-500">감지 시각</dt>
                  <dd className="mt-1 font-semibold text-slate-900">{new Date(item.occurred_at).toLocaleString('ko-KR')}</dd>
                </div>
                <div>
                  <dt className="text-sm text-slate-500">읽음 상태</dt>
                  <dd className="mt-1 font-semibold text-slate-900">{item.read ? '확인 완료' : '미확인'}</dd>
                </div>
                {item.confidence !== null ? (
                  <div>
                    <dt className="text-sm text-slate-500">신뢰도</dt>
                    <dd className="mt-1 font-semibold text-slate-900">{formatConfidence(item.confidence)}</dd>
                  </div>
                ) : null}
                {summarizeMeta(item.meta) ? (
                  <div>
                    <dt className="text-sm text-slate-500">추가 정보</dt>
                    <dd className="mt-1 font-semibold text-slate-900">{summarizeMeta(item.meta)}</dd>
                  </div>
                ) : null}
                {existingReport?.action_note ? (
                  <div>
                    <dt className="text-sm text-slate-500">관리자 조치 메모</dt>
                    <dd className="mt-1 font-semibold text-slate-900">{existingReport.action_note}</dd>
                  </div>
                ) : null}
              </dl>
            </section>

            <section className="grid gap-3">
              {contactNumber ? (
                <div className="safe-action-wrap px-0">
                  <button
                    type="button"
                    onClick={handleContactCall}
                    className={`${ACTION_BUTTON_CLASS} detail-action-primary`}
                  >
                    <Phone className="h-5 w-5 flex-shrink-0" />
                    {contactLabel}
                  </button>
                </div>
              ) : (
                <div className="safe-action-wrap px-0">
                  <button type="button" disabled className={`${ACTION_BUTTON_CLASS} detail-action-secondary`}>
                    <Phone className="h-5 w-5 flex-shrink-0" />
                    {contactLabel}
                  </button>
                </div>
              )}

              {canMarkAsRead ? (
                <div className="safe-action-wrap px-0">
                  <button
                    type="button"
                    onClick={() => void handleMarkRead()}
                    disabled={item.read}
                    className={`${ACTION_BUTTON_CLASS} detail-action-secondary`}
                  >
                    {item.read ? '확인 완료됨' : '확인 완료'}
                  </button>
                </div>
              ) : null}

              <div className="safe-action-wrap px-0">
                <button
                  type="button"
                  onClick={() => setShowReportForm((prev) => !prev)}
                  disabled={Boolean(existingReport)}
                  className={`${ACTION_BUTTON_CLASS} detail-action-secondary`}
                >
                  {existingReport ? toFalseReportStatusLabel(existingReport.status) : '오탐 신고'}
                </button>
              </div>
            </section>

            {showReportForm && !existingReport ? (
              <section className={CARD_CLASS}>
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-amber-500" />
                  <h2 className="text-xl font-bold text-slate-900">오탐 신고</h2>
                </div>
                <div className="mt-4 space-y-3">
                  {FALSE_REPORT_REASONS.map((option) => (
                    <label key={option.id} className="flex min-h-[51px] items-center gap-3 rounded-2xl border border-slate-200 px-4 py-3">
                      <input type="radio" checked={reason === option.id} onChange={() => setReason(option.id)} />
                      <span className="text-base text-slate-800">{option.label}</span>
                    </label>
                  ))}
                  <textarea
                    value={detail}
                    onChange={(event) => setDetail(event.target.value)}
                    rows={3}
                    placeholder="상세 코멘트가 있으면 적어 주세요."
                    className="w-full rounded-2xl border border-slate-300 px-4 py-3 text-base text-slate-900 outline-none"
                  />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="safe-action-wrap px-0">
                      <button
                        type="button"
                        onClick={() => setShowReportForm(false)}
                        className={`${ACTION_BUTTON_CLASS} detail-action-secondary`}
                      >
                        취소
                      </button>
                    </div>
                    <div className="safe-action-wrap px-0">
                      <button
                        type="button"
                        onClick={() => void handleFalseReport()}
                        disabled={isSubmitting}
                        className={`${ACTION_BUTTON_CLASS} detail-action-primary`}
                      >
                        {isSubmitting ? '전송 중...' : '신고 보내기'}
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
