import React, { useEffect, useState } from 'react';
import { Dashboard } from './components/Dashboard';
import { Layout } from './components/Layout';
import { Monitoring, type MonitoringTab } from './components/Monitoring';
import { Statistics } from './components/Statistics';
import { socket } from './src/lib/socket';
import { adminLogin, adminLogout, getMe } from './src/services/adminApi';
import type { UserSummary } from './src/types/dto';

export type View = 'dashboard' | 'events' | 'targets' | 'falseReports' | 'statistics';

const ADMIN_VIEW_STORAGE_KEY = 'soin_admin_current_view';
const ADMIN_TOKEN_STORAGE_KEY = 'admin_token';
const VIEW_SET: View[] = ['dashboard', 'events', 'targets', 'falseReports', 'statistics'];
const normalizeRole = (role: unknown) => String(role || '').trim().toUpperCase();

function toMonitoringTab(view: View): MonitoringTab | null {
  if (view === 'events' || view === 'targets' || view === 'falseReports') {
    return view;
  }
  return null;
}

export default function App() {
  const [currentView, setCurrentView] = useState<View>(() => {
    const saved = window.localStorage.getItem(ADMIN_VIEW_STORAGE_KEY) as View | null;
    return saved && VIEW_SET.includes(saved) ? saved : 'dashboard';
  });
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserSummary | null>(null);
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoginLoading, setIsLoginLoading] = useState(false);
  const [status, setStatus] = useState({ isLoading: false, errorMessage: '' });

  useEffect(() => {
    void (async () => {
      try {
        const result = await getMe();
        const user = result.user;
        if (!user) {
          window.localStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
          setCurrentUser(null);
        } else if (user.status !== 'ACTIVE') {
          window.localStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
          setCurrentUser(null);
          setErrorMessage(user.status === 'SUSPENDED' ? '정지된 계정입니다.' : '탈퇴한 계정입니다.');
        } else if (normalizeRole(user.role) !== 'ADMIN') {
          window.localStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
          setCurrentUser(null);
          setErrorMessage('관리자 계정만 접근할 수 있습니다.');
        } else {
          setCurrentUser(user);
        }
      } catch {
        window.localStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
        setCurrentUser(null);
      } finally {
        setIsAuthReady(true);
      }
    })();
  }, []);

  useEffect(() => {
    window.localStorage.setItem(ADMIN_VIEW_STORAGE_KEY, currentView);
  }, [currentView]);

  useEffect(() => {
    if (!currentUser) {
      if (socket.connected) socket.disconnect();
      return;
    }

    if (!socket.connected) socket.connect();

    const joinRoom = () => {
      socket.emit('join', { userId: currentUser.user_id });
    };

    socket.on('connect', joinRoom);
    if (socket.connected) joinRoom();

    return () => {
      socket.off('connect', joinRoom);
      socket.disconnect();
    };
  }, [currentUser]);

  const handleLogin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsLoginLoading(true);
    setErrorMessage('');
    try {
      const result = await adminLogin({ identifier: loginId.trim(), password });
      const user = result.user;
      if (user.status !== 'ACTIVE') {
        setErrorMessage(user.status === 'SUSPENDED' ? '정지된 계정입니다.' : '탈퇴한 계정입니다.');
        return;
      }
      if (normalizeRole(user.role) !== 'ADMIN') {
        setErrorMessage('관리자 계정만 접근할 수 있습니다.');
        return;
      }
      setCurrentUser(user);
      setCurrentView('dashboard');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : '로그인에 실패했습니다.');
    } finally {
      setIsLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await adminLogout();
    } catch (_error) {
      // Keep client-side logout even when API logout fails.
    }
    if (socket.connected) socket.disconnect();
    setCurrentUser(null);
    setLoginId('');
    setPassword('');
    setErrorMessage('');
  };

  const handleRetry = () => {
    setStatus({ isLoading: true, errorMessage: '' });
    window.setTimeout(() => {
      setStatus({ isLoading: false, errorMessage: '' });
    }, 300);
  };

  const renderView = () => {
    if (currentView === 'dashboard') return <Dashboard onViewChange={setCurrentView} />;
    if (currentView === 'statistics') return <Statistics />;
    const tab = toMonitoringTab(currentView);
    if (tab) return <Monitoring tab={tab} />;
    return <Dashboard onViewChange={setCurrentView} />;
  };

  if (!isAuthReady) return null;

  if (!currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-4 text-slate-900">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">SOIN 관리자 로그인</h1>
          <p className="mt-2 text-sm text-slate-500">관리자 계정으로 로그인해 주세요.</p>
          <form className="mt-6 space-y-4" onSubmit={handleLogin}>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">아이디</label>
              <input
                type="text"
                value={loginId}
                onChange={(event) => setLoginId(event.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-4 py-2 text-slate-900 outline-none transition-all focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">비밀번호</label>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-4 py-2 text-slate-900 outline-none transition-all focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            {errorMessage ? (
              <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-600">{errorMessage}</div>
            ) : null}
            <button
              type="submit"
              disabled={isLoginLoading}
              className="btn-primary-action flex h-12 w-full items-center justify-center gap-2 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 disabled:opacity-50"
            >
              {isLoginLoading ? '로그인 중...' : '로그인'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <Layout
      currentView={currentView}
      onViewChange={setCurrentView}
      onLogout={() => void handleLogout()}
      status={status}
      onRetry={handleRetry}
      userName={currentUser.name}
      userEmail={currentUser.email}
    >
      {renderView()}
    </Layout>
  );
}
