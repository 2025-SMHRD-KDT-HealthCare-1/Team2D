import React, { useMemo, useState } from 'react';
import { Phone, Plus } from 'lucide-react';
import { createSubject } from '../src/services/guardianApi';
import { useSubjectContext } from '../src/context/SubjectContext';

const CARD_CLASS = 'rounded-3xl border border-slate-200 bg-white p-6 shadow-sm';
const SECONDARY_BUTTON_CLASS =
  'inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-base font-bold text-slate-900';
const ACTION_BUTTON_CLASS =
  'inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl px-4 py-3 text-base font-bold transition-colors';

interface SubjectsPageProps {
  onCreated?: () => void;
}

export function SubjectsPage({ onCreated }: SubjectsPageProps) {
  const { subjects, selectedSubjectId, selectSubject, refreshSubjects, isLoading, error } = useSubjectContext();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<'U' | 'M' | 'F'>('U');
  const [phone, setPhone] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedSubject = useMemo(
    () => subjects.find((item) => item.subject_id === selectedSubjectId) || null,
    [subjects, selectedSubjectId]
  );

  const handleRetry = () => {
    void refreshSubjects();
  };

  const resetForm = () => {
    setName('');
    setAge('');
    setGender('U');
    setPhone('');
    setSubmitError('');
    setShowCreateForm(false);
  };

  const handleCreateSubject = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setSubmitError('이름을 입력해 주세요.');
      return;
    }

    setIsSubmitting(true);
    setSubmitError('');

    try {
      const created = await createSubject({
        name: trimmedName,
        age: age.trim() ? Number(age) : null,
        gender,
        phone: phone.trim() || null,
      });

      await refreshSubjects(created.subject_id);
      selectSubject(created.subject_id);
      resetForm();
      onCreated?.();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '대상자 등록에 실패했습니다.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const createButtonStyle: React.CSSProperties = {
    display: 'inline-flex',
    minHeight: '52px',
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    borderRadius: '12px',
    backgroundColor: '#059669',
    color: '#ffffff',
    fontSize: '16px',
    fontWeight: 700,
    boxShadow: '0 2px 8px rgba(5, 150, 105, 0.2)',
  };

  const submitButtonStyle: React.CSSProperties = {
    display: 'inline-flex',
    minHeight: '52px',
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    borderRadius: '12px',
    backgroundColor: isSubmitting ? '#6ee7b7' : '#059669',
    color: '#ffffff',
    fontSize: '16px',
    fontWeight: 700,
    boxShadow: '0 2px 8px rgba(5, 150, 105, 0.2)',
    opacity: isSubmitting ? 0.9 : 1,
  };

  const getGenderLabel = (value: 'U' | 'M' | 'F' | null) => {
    if (value === 'M') return '남성';
    if (value === 'F') return '여성';
    return '선택 안 함';
  };

  return (
    <div className="min-h-screen bg-white pb-28 text-slate-900">
      <div className="space-y-4">
        <section className={CARD_CLASS}>
          <h1 className="text-3xl font-bold text-slate-900">대상자</h1>
          <p className="mt-1 text-base text-slate-600">연결된 대상자를 확인하고 현재 모니터링할 대상을 선택하세요.</p>
          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            className="mt-4 border-0"
            style={createButtonStyle}
          >
            <Plus className="h-5 w-5" />
            대상자 등록
          </button>
        </section>

        {showCreateForm ? (
          <section className={CARD_CLASS}>
            <h2 className="text-xl font-bold text-slate-900">대상자 등록</h2>
            <div className="mt-4 grid gap-3">
              <label className="grid gap-2">
                <span className="text-sm font-semibold text-slate-500">이름</span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className="min-h-12 rounded-2xl border border-slate-300 px-4 text-base text-slate-900 outline-none"
                  placeholder="이름을 입력하세요"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-2">
                  <span className="text-sm font-semibold text-slate-500">나이</span>
                  <input
                    value={age}
                    onChange={(event) => setAge(event.target.value.replace(/[^0-9]/g, ''))}
                    className="min-h-12 rounded-2xl border border-slate-300 px-4 text-base text-slate-900 outline-none"
                    placeholder="선택 입력"
                  />
                </label>
                <label className="grid gap-2">
                  <span className="text-sm font-semibold text-slate-500">성별</span>
                  <select
                    value={gender}
                    onChange={(event) => setGender(event.target.value as 'U' | 'M' | 'F')}
                    className="min-h-12 rounded-2xl border border-slate-300 bg-white px-4 text-base text-slate-900 outline-none"
                  >
                    <option value="U">선택 안 함</option>
                    <option value="M">남성</option>
                    <option value="F">여성</option>
                  </select>
                </label>
              </div>

              <label className="grid gap-2">
                <span className="text-sm font-semibold text-slate-500">연락처</span>
                <input
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  className="min-h-12 rounded-2xl border border-slate-300 px-4 text-base text-slate-900 outline-none"
                  placeholder="선택 입력"
                />
              </label>

              {submitError ? <p className="text-sm font-semibold text-red-600">{submitError}</p> : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <button type="button" onClick={resetForm} className={SECONDARY_BUTTON_CLASS}>
                  취소
                </button>
                <button type="button" onClick={() => void handleCreateSubject()} disabled={isSubmitting} className="border-0" style={submitButtonStyle}>
                  {isSubmitting ? '등록 중…' : '등록하기'}
                </button>
              </div>
            </div>
          </section>
        ) : null}

        {selectedSubject ? (
          <section className="rounded-3xl border border-emerald-200 bg-emerald-50 px-5 py-5 shadow-sm">
            <p className="text-sm font-semibold text-emerald-700">현재 대상자</p>
            <p className="mt-1 text-2xl font-bold text-emerald-900">{selectedSubject.name}</p>
          </section>
        ) : null}

        {isLoading ? (
          <section className={CARD_CLASS}>
            <div className="space-y-3">
              <div className="h-6 w-32 animate-pulse rounded-full bg-slate-100" />
              <div className="h-20 animate-pulse rounded-2xl bg-slate-100" />
              <div className="h-20 animate-pulse rounded-2xl bg-slate-100" />
            </div>
            <p className="mt-4 text-base text-slate-500">불러오는 중입니다.</p>
          </section>
        ) : null}

        {!isLoading && error ? (
          <section className="rounded-3xl border border-red-200 bg-red-50 p-5 shadow-sm">
            <p className="text-base font-semibold text-red-700">{error}</p>
            <button type="button" onClick={handleRetry} className={`${SECONDARY_BUTTON_CLASS} mt-4`}>
              다시 시도
            </button>
          </section>
        ) : null}

        {!isLoading && !error && subjects.length === 0 ? (
          <section className={CARD_CLASS}>
            <p className="text-lg font-bold text-slate-900">연결된 대상자가 없습니다.</p>
            <p className="mt-1 text-base text-slate-600">상단의 대상자 등록 버튼으로 새 대상자를 등록해 주세요.</p>
          </section>
        ) : null}

        {!isLoading && !error && subjects.length > 0 ? (
          <section className="space-y-3">
            {subjects.map((subject) => {
              const isSelected = subject.subject_id === selectedSubjectId;
              const contactPhone = subject.phone || subject.emergency_phone || null;
              const hasPhone = Boolean(contactPhone);

              return (
                <article
                  key={subject.subject_id}
                  className={`rounded-3xl border bg-white p-6 shadow-sm transition-colors ${
                    isSelected ? 'border-emerald-400 ring-2 ring-emerald-100' : 'border-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectSubject(subject.subject_id)}
                    className="flex w-full items-start justify-between gap-3 text-left"
                  >
                    <div className="min-w-0">
                      <p className="text-xl font-bold text-slate-900">{subject.name}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`rounded-full px-3 py-1 text-sm font-semibold ${
                          isSelected ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isSelected ? '현재 대상' : '대상자로 선택'}
                      </span>
                    </div>
                  </button>

                  <div className="mt-4 rounded-2xl bg-slate-50 p-4">
                    <dl className="grid gap-3 text-base">
                      <div>
                        <dt className="text-sm text-slate-500">이름</dt>
                        <dd className="mt-1 font-semibold text-slate-900">{subject.name}</dd>
                      </div>
                      {subject.age !== null ? (
                        <div>
                          <dt className="text-sm text-slate-500">나이</dt>
                          <dd className="mt-1 font-semibold text-slate-900">{subject.age}세</dd>
                        </div>
                      ) : null}
                      {subject.gender ? (
                        <div>
                          <dt className="text-sm text-slate-500">성별</dt>
                          <dd className="mt-1 font-semibold text-slate-900">{getGenderLabel(subject.gender)}</dd>
                        </div>
                      ) : null}
                      {contactPhone ? (
                        <div>
                          <dt className="text-sm text-slate-500">연락처</dt>
                          <dd className="mt-1 font-semibold text-slate-900">{contactPhone}</dd>
                        </div>
                      ) : (
                        <div>
                          <dt className="text-sm text-slate-500">연락처</dt>
                          <dd className="mt-1 font-semibold text-slate-500">등록된 연락처 없음</dd>
                        </div>
                      )}
                      {subject.webcam_index !== null || subject.webcam_label ? (
                        <div>
                          <dt className="text-sm text-slate-500">웹캠 정보</dt>
                          <dd className="mt-1 font-semibold text-slate-900">
                            {subject.webcam_label || '기본 웹캠'}
                            {subject.webcam_index !== null ? ` (인덱스 ${subject.webcam_index})` : ''}
                          </dd>
                        </div>
                      ) : null}
                    </dl>

                    <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                      <div
                        className={`${ACTION_BUTTON_CLASS} flex-1 ${
                          isSelected ? 'bg-emerald-600 text-white' : 'border border-slate-300 bg-white text-slate-900'
                        }`}
                      >
                        {isSelected ? '현재 모니터링 중' : '카드를 누르면 현재 대상으로 바뀝니다'}
                      </div>
                      {hasPhone ? (
                        <a href={`tel:${contactPhone}`} className={`${ACTION_BUTTON_CLASS} flex-1 bg-emerald-600 text-white`}>
                          <Phone className="h-5 w-5" />
                          전화하기
                        </a>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        ) : null}
      </div>
    </div>
  );
}
