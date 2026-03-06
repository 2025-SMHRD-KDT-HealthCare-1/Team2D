import React, { useState } from 'react';
import { checkSignupLoginId, signup } from '../src/services/guardianApi';
import soinImg from '../soin.png';

interface SignupProps {
  onBack: () => void;
}

const SIGNUP_DRAFT_STORAGE_KEY = 'soin_guardian_signup_draft';

const emptySignupForm = {
  login_id: '',
  name: '',
  password: '',
  confirmPassword: '',
  email: '',
  phone: '',
};

const loadSignupDraft = () => {
  try {
    const raw = window.localStorage.getItem(SIGNUP_DRAFT_STORAGE_KEY);
    if (!raw) return emptySignupForm;
    const parsed = JSON.parse(raw) as Partial<typeof emptySignupForm>;
    return {
      login_id: parsed.login_id ?? '',
      name: parsed.name ?? '',
      password: parsed.password ?? '',
      confirmPassword: parsed.confirmPassword ?? '',
      email: parsed.email ?? '',
      phone: parsed.phone ?? '',
    };
  } catch (error) {
    return emptySignupForm;
  }
};

export function Signup({ onBack }: SignupProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [isCheckingId, setIsCheckingId] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [idCheckMessage, setIdCheckMessage] = useState('');
  const [checkedLoginId, setCheckedLoginId] = useState('');
  const [isLoginIdAvailable, setIsLoginIdAvailable] = useState(false);
  const [formData, setFormData] = useState(loadSignupDraft);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const next = { ...formData, [name]: value };
    setFormData(next);
    window.localStorage.setItem(SIGNUP_DRAFT_STORAGE_KEY, JSON.stringify(next));

    if (name === 'login_id') {
      setCheckedLoginId('');
      setIsLoginIdAvailable(false);
      setIdCheckMessage('');
    }
  };

  const handleCheckLoginId = async () => {
    const login_id = formData.login_id.trim().toLowerCase();
    setErrorMessage('');
    setIdCheckMessage('');
    setCheckedLoginId('');
    setIsLoginIdAvailable(false);

    if (!/^[a-zA-Z0-9_]{4,20}$/.test(login_id)) {
      setIdCheckMessage('아이디는 4~20자의 영문/숫자/_만 사용할 수 있습니다.');
      return;
    }

    setIsCheckingId(true);
    try {
      const result = await checkSignupLoginId(login_id);
      setCheckedLoginId(login_id);
      setIsLoginIdAvailable(result.available);
      setIdCheckMessage(result.message || (result.available ? '사용 가능한 아이디입니다.' : '이미 사용 중인 아이디입니다.'));
    } catch (error) {
      setIdCheckMessage(error instanceof Error ? error.message : '아이디 중복 확인에 실패했습니다.');
    } finally {
      setIsCheckingId(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const login_id = formData.login_id.trim().toLowerCase();
    const name = formData.name.trim();
    const email = formData.email.trim().toLowerCase();
    const phone = formData.phone.replace(/[^0-9]/g, '');

    if (!login_id || !name || !email || !phone) {
      setErrorMessage('필수 항목을 모두 입력해 주세요.');
      return;
    }

    if (!/^[a-zA-Z0-9_]{4,20}$/.test(login_id)) {
      setErrorMessage('아이디는 4~20자의 영문/숫자/_만 사용할 수 있습니다.');
      return;
    }

    if (!(isLoginIdAvailable && checkedLoginId === login_id)) {
      setErrorMessage('아이디 중복 확인을 완료해 주세요.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setErrorMessage('이메일 형식이 올바르지 않습니다. 예: name@example.com');
      return;
    }
    if (!/^[0-9]{10,11}$/.test(phone)) {
      setErrorMessage('연락처는 숫자만 10~11자리여야 합니다. 예: 01012345678');
      return;
    }

    const pwLenOk = formData.password.length >= 8 && formData.password.length <= 12;
    const cpwLenOk = formData.confirmPassword.length >= 8 && formData.confirmPassword.length <= 12;
    if (!pwLenOk || !cpwLenOk) {
      setErrorMessage('비밀번호는 8~12자여야 합니다.');
      return;
    }
    if (formData.password !== formData.confirmPassword) {
      setErrorMessage('비밀번호 확인이 일치하지 않습니다.');
      return;
    }

    setIsLoading(true);
    try {
      await signup({
        login_id,
        name,
        password: formData.password,
        email,
        phone,
        role: 'GUARDIAN',
      });

      window.localStorage.removeItem(SIGNUP_DRAFT_STORAGE_KEY);
      window.alert('회원가입이 완료되었습니다.');
      onBack();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '회원가입에 실패했습니다.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-start justify-center overflow-y-auto bg-slate-50 p-4 py-8">
      <div className="w-full max-w-md space-y-8 rounded-2xl bg-white p-8 shadow-xl">
        <div className="text-center">
          <div className="mx-auto mb-6 flex items-center justify-center">
            <img src={soinImg} alt="SOIN" className="h-16 w-auto" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900">회원가입</h2>
          <p className="mt-2 text-sm text-slate-600">보호자 계정을 생성해 주세요.</p>
        </div>

        <form className="mt-8 space-y-4" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="signup-login-id" className="block text-sm font-medium text-slate-700">
              아이디
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="signup-login-id"
                name="login_id"
                required
                type="text"
                value={formData.login_id}
                onChange={handleChange}
                className="block w-full rounded-lg border border-slate-300 px-3 py-2 shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 sm:text-sm"
                placeholder=""
              />
              <button
                type="button"
                onClick={() => void handleCheckLoginId()}
                disabled={isCheckingId || isLoading}
                className="shrink-0 flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                style={{ minWidth: '108px', whiteSpace: 'nowrap', wordBreak: 'keep-all', lineHeight: 1.2 }}
              >
                {isCheckingId ? '확인 중...' : '중복확인'}
              </button>
            </div>
            {idCheckMessage ? (
              <p className={`mt-2 text-xs ${isLoginIdAvailable ? 'text-emerald-700' : 'text-red-700'}`}>{idCheckMessage}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="signup-name" className="block text-sm font-medium text-slate-700">
              이름
            </label>
            <input
              id="signup-name"
              name="name"
              required
              type="text"
              value={formData.name}
              onChange={handleChange}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 sm:text-sm"
              placeholder=""
            />
          </div>

          <div>
            <label htmlFor="signup-email" className="block text-sm font-medium text-slate-700">
              이메일
            </label>
            <input
              id="signup-email"
              name="email"
              required
              type="email"
              value={formData.email}
              onChange={handleChange}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 sm:text-sm"
              placeholder=""
            />
          </div>

          <div>
            <label htmlFor="signup-phone" className="block text-sm font-medium text-slate-700">
              연락처
            </label>
            <input
              id="signup-phone"
              name="phone"
              required
              type="text"
              value={formData.phone}
              onChange={handleChange}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 sm:text-sm"
              placeholder="01012345678"
            />
          </div>

          <div>
            <label htmlFor="signup-password" className="block text-sm font-medium text-slate-700">
              비밀번호
            </label>
            <input
              id="signup-password"
              name="password"
              required
              minLength={8}
              maxLength={12}
              type="password"
              value={formData.password}
              onChange={handleChange}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 sm:text-sm"
              placeholder=""
            />
            <p className="mt-2 text-xs text-slate-500">비밀번호는 8~12자로 입력해 주세요.</p>
          </div>

          <div>
            <label htmlFor="signup-confirm-password" className="block text-sm font-medium text-slate-700">
              비밀번호 확인
            </label>
            <input
              id="signup-confirm-password"
              name="confirmPassword"
              required
              minLength={8}
              maxLength={12}
              type="password"
              value={formData.confirmPassword}
              onChange={handleChange}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 sm:text-sm"
              placeholder=""
            />
            <p className="mt-2 text-xs text-slate-500">동일한 비밀번호를 다시 입력해 주세요.</p>
          </div>

          {errorMessage ? <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{errorMessage}</p> : null}

          <div className="pt-2">
            <button
              type="submit"
              disabled={isLoading}
              className="btn-primary-action h-12 w-full disabled:opacity-50 flex items-center justify-center gap-2 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
            >
              {isLoading ? '가입 중...' : '가입하기'}
            </button>

            <button
              type="button"
              onClick={onBack}
              className="mt-4 w-full text-center text-xs text-slate-500 underline decoration-slate-300 underline-offset-2 transition-colors hover:text-slate-800"
            >
              이미 계정이 있나요? 로그인
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
