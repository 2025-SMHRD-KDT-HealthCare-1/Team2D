import React from 'react';
import { AlertCircle, BarChart2, ClipboardCheck, LayoutDashboard, UserRound, Users } from 'lucide-react';
import type { View } from '../App';
import logoUrl from '../soin.png';

interface LayoutProps {
  children: React.ReactNode;
  currentView: View;
  onViewChange: (view: View) => void;
  onLogout: () => void;
  status: {
    isLoading: boolean;
    errorMessage: string;
  };
  onRetry: () => void;
  userName: string;
  userEmail: string;
}

const menuItems: Array<{ id: View; label: string; icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }> }> = [
  { id: 'dashboard', label: '대시보드', icon: LayoutDashboard },
  { id: 'events', label: '이벤트', icon: AlertCircle },
  { id: 'targets', label: '대상자', icon: Users },
  { id: 'falseReports', label: '오탐 처리', icon: ClipboardCheck },
  { id: 'statistics', label: '통계', icon: BarChart2 },
];

export const Layout: React.FC<LayoutProps> = ({
  children,
  currentView,
  onViewChange,
  onLogout,
  status,
  onRetry,
  userName,
  userEmail,
}) => {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-6 px-6 py-4 xl:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50">
              <img src={logoUrl} alt="SOIN 로고" className="h-6 w-6 object-contain" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">SOIN 관리자</p>
              <p className="text-xl font-bold text-slate-900">통합 관리 센터</p>
            </div>
          </div>

          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 text-slate-600">
              <UserRound className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">{userName}</p>
              <p className="truncate text-xs text-slate-500">{userEmail}</p>
            </div>
            <button type="button" onClick={onLogout} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50">
              로그아웃
            </button>
          </div>
        </div>

        <div className="border-t border-slate-100">
          <nav className="mx-auto flex max-w-[1400px] items-center gap-2 overflow-x-auto px-6 py-3 xl:px-8">
            {menuItems.map((item) => {
              const isActive = currentView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onViewChange(item.id)}
                  className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-colors"
                  style={
                    isActive
                      ? {
                          backgroundColor: '#059669',
                          borderColor: '#059669',
                          color: '#ffffff',
                        }
                      : {
                          backgroundColor: '#ffffff',
                          borderColor: '#e2e8f0',
                          color: '#475569',
                        }
                  }
                >
                  <item.icon className="h-4 w-4" style={{ color: isActive ? '#ffffff' : '#94a3b8' }} />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        {status.isLoading || status.errorMessage ? (
          <div className="border-t border-slate-100">
            <div className="mx-auto max-w-[1400px] px-6 py-3 xl:px-8">
              {status.isLoading ? <div className="text-sm text-emerald-600">데이터를 불러오는 중...</div> : null}
              {status.errorMessage ? (
                <div className="mt-2 flex items-center justify-between rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
                  <span>{status.errorMessage}</span>
                  <button type="button" onClick={onRetry} className="text-xs font-semibold text-red-700 hover:underline">
                    다시 시도
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </header>

      <main className="mx-auto max-w-[1400px] px-6 py-6 xl:px-8">{children}</main>
    </div>
  );
};
