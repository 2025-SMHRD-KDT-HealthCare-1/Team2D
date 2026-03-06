import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight, LogOut, ShieldCheck, UserRound } from 'lucide-react';
import { Button } from './ui/Button';
import { QuietHoursSettings } from './settings/QuietHoursSettings';
import { DEFAULT_GUARDIAN_SETTINGS, readGuardianSettings, saveGuardianSettings, type GuardianSettings } from '../src/lib/settings';
import { readGuardianProfileOverrides, saveGuardianProfileOverrides } from '../src/lib/profile';
import { getFalseReports, type FalseReportItem } from '../src/services/guardianApi';
import { useSubjectContext } from '../src/context/SubjectContext';
import type { LoginResponse } from '../src/types/dto';

interface SettingsProps {
  currentUser: LoginResponse['user'] & { phone?: string | null };
  onLogout: () => void;
  onWithdraw?: () => Promise<void>;
  canWithdraw?: boolean;
  onProfileUpdate: (payload: { name: string; phone: string }) => void;
  onOpenAppInfo: () => void;
}

function SectionCard({
  icon,
  title,
  children,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <div className="mt-1 text-emerald-600">{icon}</div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-bold text-slate-900">{title}</h2>
            {action}
          </div>
          <div className="mt-4">{children}</div>
        </div>
      </div>
    </section>
  );
}

function SettingStateRow({
  title,
  description,
  enabled,
  onToggle,
}: {
  title: string;
  description: string;
  enabled: boolean;
  onToggle: (next: boolean) => void;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 px-5 py-4">
      <div className="flex min-h-[72px] items-center justify-between gap-4">
        <div className="flex-1 pr-3">
          <p className="text-base font-semibold text-slate-900">{title}</p>
          <p className="mt-1 text-sm leading-5 text-slate-500">{description}</p>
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
    </div>
  );
}

export function Settings({
  currentUser,
  onLogout,
  onWithdraw,
  canWithdraw = false,
  onProfileUpdate,
  onOpenAppInfo,
}: SettingsProps) {
  const [settings, setSettings] = useState<GuardianSettings>(DEFAULT_GUARDIAN_SETTINGS);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [phoneDraft, setPhoneDraft] = useState('');
  const [falseReports, setFalseReports] = useState<FalseReportItem[]>([]);
  const [isFalseReportsLoading, setIsFalseReportsLoading] = useState(false);
  const [falseReportsError, setFalseReportsError] = useState('');
  const { selectedSubject, selectedSubjectId } = useSubjectContext();

  useEffect(() => {
    const nextSettings = readGuardianSettings();
    const profileOverrides = readGuardianProfileOverrides();
    setSettings(nextSettings);
    setNameDraft(profileOverrides.name || currentUser.name || '');
    setPhoneDraft(profileOverrides.phone || currentUser.phone || '');
  }, [currentUser]);

  useEffect(() => {
    if (!successMessage) return undefined;
    const timer = window.setTimeout(() => setSuccessMessage(''), 2500);
    return () => window.clearTimeout(timer);
  }, [successMessage]);

  useEffect(() => {
    const loadFalseReports = async () => {
      if (!selectedSubjectId) {
        setFalseReports([]);
        setFalseReportsError('');
        setIsFalseReportsLoading(false);
        return;
      }
      setIsFalseReportsLoading(true);
      setFalseReportsError('');
      try {
        const reports = await getFalseReports(selectedSubjectId, { limit: 20 });
        setFalseReports(reports);
      } catch (error) {
        setFalseReportsError(error instanceof Error ? error.message : '오탐 신고 내역을 불러오지 못했습니다.');
      } finally {
        setIsFalseReportsLoading(false);
      }
    };
    void loadFalseReports();
  }, [selectedSubjectId]);

  const userSummary = useMemo(
    () => ({
      name: nameDraft || currentUser.name || '—',
      login: currentUser.login_id || currentUser.email || '—',
      phone: phoneDraft || currentUser.phone || '—',
    }),
    [currentUser, nameDraft, phoneDraft]
  );

  const updateSettings = (updater: (prev: GuardianSettings) => GuardianSettings) => {
    setSettings((prev) => {
      const next = updater(prev);
      saveGuardianSettings(next);
      return next;
    });
    setSuccessMessage('설정이 저장되었습니다.');
  };

  const falseReportStatusLabel = (status?: string | null) => {
    const key = String(status || '').trim().toUpperCase();
    if (key === 'IN_REVIEW') return '검토 중';
    if (key === 'RESOLVED') return '처리 완료';
    if (key === 'REJECTED') return '반려';
    return '접수';
  };

  const falseReportTargetLabel = (report: FalseReportItem) => {
    if (report.event_id) return `이벤트 #${report.event_id}`;
    if (report.notification_id) return `알림 #${report.notification_id}`;
    return '-';
  };

  const formatFalseReportTime = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '-';
    return date.toLocaleString('ko-KR');
  };

  const handleSaveProfile = () => {
    const nextName = nameDraft.trim();
    const nextPhone = phoneDraft.replace(/[^0-9]/g, '');

    saveGuardianProfileOverrides({
      name: nextName,
      phone: nextPhone,
    });

    updateSettings((prev) => ({
      ...prev,
      contact: {
        ...prev.contact,
        primaryPhone: nextPhone,
      },
    }));

    onProfileUpdate({ name: nextName, phone: nextPhone });
    setIsEditingProfile(false);
    setSuccessMessage('내 정보가 저장되었습니다.');
  };

  const handleWithdraw = async () => {
    if (!onWithdraw || isWithdrawing) return;
    const confirmed = window.confirm('정말 탈퇴하시겠습니까?');
    if (!confirmed) return;

    setIsWithdrawing(true);
    setErrorMessage('');

    try {
      await onWithdraw();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '회원 탈퇴에 실패했습니다.');
      setIsWithdrawing(false);
    }
  };

  return (
    <div className="min-h-screen bg-white pb-28 text-slate-900">
      <div className="space-y-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">설정</h1>
          <p className="mt-1 text-base text-slate-600">내 정보와 알림 방식을 확인하고 변경할 수 있습니다.</p>
        </div>

        {successMessage ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-base text-emerald-700">{successMessage}</div>
        ) : null}

        {errorMessage ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-base text-red-700">{errorMessage}</div>
        ) : null}

        <SectionCard
          icon={<UserRound className="h-5 w-5" />}
          title="내 정보"
          action={
            <Button variant="secondary" size="sm" className="min-h-10 px-4 text-sm" onClick={() => setIsEditingProfile((prev) => !prev)}>
              {isEditingProfile ? '닫기' : '수정하기'}
            </Button>
          }
        >
          {!isEditingProfile ? (
            <dl className="grid gap-3 rounded-2xl bg-slate-50 p-4 text-base">
              <div>
                <dt className="text-sm text-slate-500">이름</dt>
                <dd className="mt-1 font-semibold text-slate-900">{userSummary.name}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">아이디 또는 이메일</dt>
                <dd className="mt-1 font-semibold text-slate-900">{userSummary.login}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">전화번호</dt>
                <dd className="mt-1 font-semibold text-slate-900">{userSummary.phone}</dd>
              </div>
            </dl>
          ) : (
            <div className="grid gap-3 rounded-2xl bg-slate-50 p-4">
              <label className="grid gap-2">
                <span className="text-sm text-slate-500">이름</span>
                <input
                  value={nameDraft}
                  onChange={(event) => setNameDraft(event.target.value)}
                  className="min-h-12 rounded-2xl border border-slate-300 px-4 text-base text-slate-900 outline-none"
                />
              </label>
              <label className="grid gap-2">
                <span className="text-sm text-slate-500">전화번호</span>
                <input
                  value={phoneDraft}
                  onChange={(event) => setPhoneDraft(event.target.value)}
                  className="min-h-12 rounded-2xl border border-slate-300 px-4 text-base text-slate-900 outline-none"
                />
              </label>
              <label className="grid gap-2">
                <span className="text-sm text-slate-500">아이디 또는 이메일</span>
                <input
                  value={currentUser.login_id || currentUser.email || '—'}
                  readOnly
                  className="min-h-12 rounded-2xl border border-slate-200 bg-slate-100 px-4 text-base text-slate-600 outline-none"
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <Button variant="secondary" className="min-h-11 text-base" onClick={() => setIsEditingProfile(false)}>
                  취소
                </Button>
                <Button variant="primary" className="min-h-11 text-base" onClick={handleSaveProfile}>
                  저장하기
                </Button>
              </div>
            </div>
          )}
        </SectionCard>

        <SectionCard icon={<ShieldCheck className="h-5 w-5" />} title="알림 설정">
          <div className="grid gap-3">
            <SettingStateRow
              title="알림 받기"
              description="새 이벤트가 들어오면 화면 알림을 표시합니다."
              enabled={settings.notifications.enabled}
              onToggle={(next) =>
                updateSettings((prev) => ({
                  ...prev,
                  notifications: {
                    ...prev.notifications,
                    enabled: next,
                  },
                }))
              }
            />
            <SettingStateRow
              title="응급만 알림"
              description="응급 단계 이벤트만 따로 알림으로 받습니다."
              enabled={settings.notifications.dangerOnly}
              onToggle={(next) =>
                updateSettings((prev) => ({
                  ...prev,
                  notifications: {
                    ...prev.notifications,
                    dangerOnly: next,
                  },
                }))
              }
            />
          </div>
        </SectionCard>

        <QuietHoursSettings
          enabled={settings.quietHours.enabled}
          start={settings.quietHours.start}
          end={settings.quietHours.end}
          onToggle={(next) =>
            updateSettings((prev) => ({
              ...prev,
              quietHours: {
                ...prev.quietHours,
                enabled: next,
              },
            }))
          }
          onStartChange={(value) =>
            updateSettings((prev) => ({
              ...prev,
              quietHours: {
                ...prev.quietHours,
                start: value,
              },
            }))
          }
          onEndChange={(value) =>
            updateSettings((prev) => ({
              ...prev,
              quietHours: {
                ...prev.quietHours,
                end: value,
              },
            }))
          }
        />

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xl font-bold text-slate-900">오탐 신고 내역</p>
              <p className="mt-1 text-base text-slate-600">
                {selectedSubject ? `${selectedSubject.name} 대상자의 최근 신고 내역입니다.` : '선택된 대상자의 오탐 신고 내역입니다.'}
              </p>
            </div>
          </div>

          {isFalseReportsLoading ? (
            <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">불러오는 중입니다.</div>
          ) : null}

          {falseReportsError ? (
            <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{falseReportsError}</div>
          ) : null}

          {!isFalseReportsLoading && !falseReportsError && falseReports.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">오탐 신고 내역이 없습니다.</div>
          ) : null}

          {!isFalseReportsLoading && !falseReportsError && falseReports.length > 0 ? (
            <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200">
              <ul className="divide-y divide-slate-200">
                {falseReports.slice(0, 10).map((report) => (
                  <li key={report.report_id} className="bg-white px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{falseReportTargetLabel(report)}</p>
                        <p className="mt-1 text-xs text-slate-500">{formatFalseReportTime(report.reported_at || report.created_at)}</p>
                      </div>
                      <span className="inline-flex min-h-7 items-center rounded-full bg-emerald-50 px-2.5 text-xs font-bold text-emerald-700">
                        {falseReportStatusLabel(report.status)}
                      </span>
                    </div>
                    {report.comment ? <p className="mt-2 line-clamp-2 text-sm text-slate-600">{report.comment}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <button type="button" onClick={onOpenAppInfo} className="flex w-full items-center justify-between gap-3 text-left">
            <div>
              <p className="text-xl font-bold text-slate-900">앱 정보</p>
              <p className="mt-1 text-base text-slate-600">앱 버전과 문의 정보를 확인합니다.</p>
            </div>
            <ChevronRight className="h-5 w-5 text-slate-400" />
          </button>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-xl font-bold text-slate-900">계정 관리</h2>
          <div className="mt-5 grid gap-3">
            <button
              type="button"
              onClick={onLogout}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-center"
              style={{ minHeight: '51px' }}
            >
              <LogOut className="h-5 w-5 text-slate-700" />
              <span className="text-base font-bold text-slate-900">로그아웃</span>
            </button>

            {canWithdraw && onWithdraw ? (
              <button
                type="button"
                onClick={() => void handleWithdraw()}
                disabled={isWithdrawing}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-center"
                style={{ minHeight: '51px' }}
              >
                <AlertTriangle className="h-5 w-5 text-red-600" />
                <span className="text-base font-bold text-red-700">{isWithdrawing ? '처리 중…' : '회원 탈퇴'}</span>
              </button>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
