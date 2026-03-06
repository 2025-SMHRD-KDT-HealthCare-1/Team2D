import React, { useEffect, useMemo, useState } from 'react';
import { getMe, logout, withdrawMe } from './src/services/guardianApi';
import { mapSocketEvent, type GuardianEventItem } from './src/models/guardian';
import { SubjectProvider, useSubjectContext } from './src/context/SubjectContext';
import { socket } from './src/lib/socket';
import { applyGuardianProfileOverrides } from './src/lib/profile';
import { readGuardianSettings, saveGuardianSettings, shouldShowLiveAlert } from './src/lib/settings';
import type { LoginResponse } from './src/types/dto';
import { Layout, type GuardianTab } from './components/Layout';
import { Login } from './components/Login';
import { Signup } from './components/Signup';
import { FindAccount } from './components/FindAccount';
import { Home } from './components/Home';
import { Notifications } from './components/Notifications';
import { NotificationDetailPage } from './components/NotificationDetailPage';
import { SubjectsPage } from './components/SubjectsPage';
import { Settings } from './components/Settings';
import { AppInfoPage } from './components/AppInfoPage';

type AuthView = 'login' | 'signup' | 'find-id' | 'find-password';
type GuardianUser = LoginResponse['user'] & { phone?: string | null };

const ROUTES = {
  login: '/login',
  signup: '/signup',
  findId: '/find-id',
  findPassword: '/find-password',
  home: '/home',
  notifications: '/notifications',
  subjects: '/subjects',
  settings: '/settings',
  settingsAppInfo: '/settings/app-info',
} as const;

const GUARDIAN_TOKEN_STORAGE_KEY = 'guardian_token';

function normalizeRole(role: unknown) {
  return String(role || '').trim().toUpperCase();
}

function canAccessGuardianApp(role: unknown) {
  const normalized = normalizeRole(role);
  return normalized === 'GUARDIAN' || normalized === 'ADMIN';
}

function navigate(pathname: string, replace = false) {
  const method = replace ? 'replaceState' : 'pushState';
  if (window.location.pathname !== pathname) {
    window.history[method](null, '', pathname);
  }
}

function getAuthView(pathname: string): AuthView {
  if (pathname === ROUTES.signup) return 'signup';
  if (pathname === ROUTES.findId) return 'find-id';
  if (pathname === ROUTES.findPassword) return 'find-password';
  return 'login';
}

function parseNotificationDetailPath(pathname: string): { id: string; source: GuardianEventItem['source'] } | null {
  const typedMatch = /^\/notifications\/(notification|event|socket)\/([^/]+)$/.exec(pathname);
  if (typedMatch) {
    return {
      source: typedMatch[1] as GuardianEventItem['source'],
      id: typedMatch[2],
    };
  }

  const legacyMatch = /^\/notifications\/([^/]+)$/.exec(pathname);
  if (legacyMatch) {
    return { source: 'notification', id: legacyMatch[1] };
  }

  return null;
}

function isValidProtectedPath(pathname: string): boolean {
  return [
    ROUTES.home,
    ROUTES.notifications,
    ROUTES.subjects,
    ROUTES.settings,
    ROUTES.settingsAppInfo,
  ].includes(pathname as (typeof ROUTES)[keyof typeof ROUTES]) || Boolean(parseNotificationDetailPath(pathname));
}

function getTabFromPath(pathname: string): GuardianTab {
  if (pathname.startsWith('/notifications')) return 'notifications';
  if (pathname === ROUTES.subjects) return 'subjects';
  if (pathname.startsWith('/settings')) return 'settings';
  return 'home';
}

function GuardianShell({
  currentUser,
  onLogout,
  onWithdraw,
  onProfileUpdate,
}: {
  currentUser: GuardianUser;
  onLogout: () => Promise<void>;
  onWithdraw: () => Promise<void>;
  onProfileUpdate: (payload: { name: string; phone: string }) => void;
}) {
  const { selectedSubjectId } = useSubjectContext();
  const [currentPath, setCurrentPath] = useState(() => window.location.pathname);
  const [liveNotice, setLiveNotice] = useState('');

  const currentTab = useMemo(() => getTabFromPath(currentPath), [currentPath]);

  useEffect(() => {
    const handlePopState = () => setCurrentPath(window.location.pathname);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (isValidProtectedPath(currentPath)) return;
    navigate(ROUTES.home, true);
    setCurrentPath(ROUTES.home);
  }, [currentPath]);

  useEffect(() => {
    const joinSubject = () => {
      if (selectedSubjectId) {
        socket.emit('join:subject', { subjectId: selectedSubjectId });
        socket.emit('join_subject', { subject_id: selectedSubjectId });
      }
    };

    if (selectedSubjectId && socket.connected) {
      joinSubject();
    }
    socket.on('connect', joinSubject);
    return () => socket.off('connect', joinSubject);
  }, [selectedSubjectId]);

  useEffect(() => {
    const normalizedPhone = String(currentUser.phone || '').replace(/[^0-9]/g, '');
    if (!normalizedPhone) return;
    const settings = readGuardianSettings();
    if (settings.contact.primaryPhone) return;
    saveGuardianSettings({
      ...settings,
      contact: {
        ...settings.contact,
        primaryPhone: normalizedPhone,
      },
    });
  }, [currentUser.phone]);

  useEffect(() => {
    const handleIncomingEvent = (payload: any) => {
      const normalized = mapSocketEvent(payload);
      window.dispatchEvent(new CustomEvent('guardian:event:new', { detail: normalized }));
      const settings = readGuardianSettings();
      if (shouldShowLiveAlert(settings, normalized.risk)) {
        setLiveNotice(normalized.title);
      }
    };

    socket.on('event:new', handleIncomingEvent);
    socket.on('ai_event', handleIncomingEvent);

    return () => {
      socket.off('event:new', handleIncomingEvent);
      socket.off('ai_event', handleIncomingEvent);
    };
  }, []);

  useEffect(() => {
    if (!liveNotice) return undefined;
    const timer = window.setTimeout(() => setLiveNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [liveNotice]);

  const handleTabChange = (tab: GuardianTab) => {
    const path =
      tab === 'home'
        ? ROUTES.home
        : tab === 'notifications'
          ? ROUTES.notifications
          : tab === 'subjects'
            ? ROUTES.subjects
            : ROUTES.settings;
    navigate(path);
    setCurrentPath(path);
  };

  const notificationDetail = parseNotificationDetailPath(currentPath);

  const renderPage = () => {
    if (notificationDetail) {
      return (
        <NotificationDetailPage
          notificationId={notificationDetail.id}
          notificationSource={notificationDetail.source}
          currentUserPhone={currentUser.phone || ''}
          onBack={() => handleTabChange('notifications')}
        />
      );
    }
    if (currentPath === ROUTES.notifications) {
      return (
        <Notifications
          onOpenDetail={(item) => {
            const source = item.source === 'socket' ? 'event' : item.source;
            const targetId = source === 'notification' ? item.notification_id || item.id : item.event_id || item.id;
            const path = `${ROUTES.notifications}/${source}/${targetId}`;
            navigate(path);
            setCurrentPath(path);
          }}
        />
      );
    }
    if (currentPath === ROUTES.subjects) {
      return (
        <SubjectsPage
          onCreated={() => {
            navigate(ROUTES.home);
            setCurrentPath(ROUTES.home);
          }}
        />
      );
    }
    if (currentPath === ROUTES.settingsAppInfo) {
      return <AppInfoPage version="0.1.0" onBack={() => handleTabChange('settings')} />;
    }
    if (currentPath === ROUTES.settings) {
      return (
        <Settings
          currentUser={currentUser}
          onLogout={() => void onLogout()}
          onWithdraw={() => onWithdraw()}
          canWithdraw
          onProfileUpdate={onProfileUpdate}
          onOpenAppInfo={() => {
            navigate(ROUTES.settingsAppInfo);
            setCurrentPath(ROUTES.settingsAppInfo);
          }}
        />
      );
    }
    return (
      <Home
        currentUserPhone={currentUser.phone || ''}
        goNotifications={() => handleTabChange('notifications')}
        goSubjects={() => handleTabChange('subjects')}
      />
    );
  };

  return (
    <>
      {liveNotice ? (
        <div className="fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-base font-semibold text-red-700 shadow">
          {liveNotice}
        </div>
      ) : null}
      <Layout tab={currentTab} setTab={handleTabChange} guardianName={currentUser.name}>
        {renderPage()}
      </Layout>
    </>
  );
}

export default function App() {
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<GuardianUser | null>(null);
  const [blockedReason, setBlockedReason] = useState('');
  const [authView, setAuthView] = useState<AuthView>(() => getAuthView(window.location.pathname));

  useEffect(() => {
    const restore = async () => {
      try {
        const response = await getMe();
        const user = response.user;
        if (!user || !canAccessGuardianApp(user.role) || user.status !== 'ACTIVE') {
          window.localStorage.removeItem(GUARDIAN_TOKEN_STORAGE_KEY);
          setCurrentUser(null);
          navigate(ROUTES.login, true);
          setAuthView('login');
          setBlockedReason(
            user?.status === 'SUSPENDED'
              ? '정지된 계정입니다.'
              : user?.status === 'WITHDRAWN'
                ? '탈퇴한 계정입니다.'
                : ''
          );
        } else {
          setCurrentUser(applyGuardianProfileOverrides(user));
          setBlockedReason('');
          if (
            window.location.pathname === '/' ||
            window.location.pathname === ROUTES.login ||
            window.location.pathname === ROUTES.signup ||
            window.location.pathname === ROUTES.findId ||
            window.location.pathname === ROUTES.findPassword
          ) {
            navigate(ROUTES.home, true);
          }
        }
      } catch {
        window.localStorage.removeItem(GUARDIAN_TOKEN_STORAGE_KEY);
        setCurrentUser(null);
        navigate(ROUTES.login, true);
        setAuthView('login');
      } finally {
        setIsAuthReady(true);
      }
    };
    void restore();
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      if (!currentUser) {
        setAuthView(getAuthView(window.location.pathname));
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) {
      if (socket.connected) socket.disconnect();
      return;
    }
    if (!socket.connected) socket.connect();
    const joinUser = () => socket.emit('join', { userId: currentUser.user_id });
    socket.on('connect', joinUser);
    if (socket.connected) joinUser();
    return () => {
      socket.off('connect', joinUser);
      socket.disconnect();
    };
  }, [currentUser]);

  const handleLogout = async () => {
    try {
      await logout();
    } catch {
      // keep client logout
    }
    setCurrentUser(null);
    navigate(ROUTES.login, true);
    setAuthView('login');
  };

  const handleWithdraw = async () => {
    await withdrawMe();
    setCurrentUser(null);
    navigate(ROUTES.login, true);
    setAuthView('login');
  };

  const handleProfileUpdate = (payload: { name: string; phone: string }) => {
    setCurrentUser((prev) =>
      prev
        ? {
            ...prev,
            name: payload.name || prev.name,
            phone: payload.phone,
          }
        : prev
    );
  };

  if (!isAuthReady) return null;

  if (!currentUser && blockedReason) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-4 text-slate-900">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center text-base text-red-700">
          {blockedReason}
        </div>
      </div>
    );
  }

  if (!currentUser) {
    if (authView === 'signup') {
      return (
        <Signup
          onBack={() => {
            setAuthView('login');
            navigate(ROUTES.login);
          }}
        />
      );
    }
    if (authView === 'find-id' || authView === 'find-password') {
      return (
        <FindAccount
          initialMode={authView === 'find-password' ? 'pw' : 'id'}
          onBack={() => {
            setAuthView('login');
            navigate(ROUTES.login);
          }}
        />
      );
    }
    return (
      <Login
        onLogin={(user) => {
          if (!canAccessGuardianApp(user.role) || user.status !== 'ACTIVE') {
            setBlockedReason(user.status === 'SUSPENDED' ? '정지된 계정입니다.' : '접근할 수 없는 계정입니다.');
            return;
          }
          setCurrentUser(applyGuardianProfileOverrides(user));
          navigate(ROUTES.home, true);
        }}
        onSignupClick={() => {
          setAuthView('signup');
          navigate(ROUTES.signup);
        }}
        onFindClick={(mode) => {
          const nextView = mode === 'pw' ? 'find-password' : 'find-id';
          setAuthView(nextView);
          navigate(mode === 'pw' ? ROUTES.findPassword : ROUTES.findId);
        }}
      />
    );
  }

  return (
    <SubjectProvider>
      <GuardianShell
        currentUser={currentUser}
        onLogout={handleLogout}
        onWithdraw={handleWithdraw}
        onProfileUpdate={handleProfileUpdate}
      />
    </SubjectProvider>
  );
}
