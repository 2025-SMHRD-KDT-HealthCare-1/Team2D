import React from 'react';
import { Bell, Home, Settings, Users } from 'lucide-react';
import soinImg from '../soin.png';

export type GuardianTab = 'home' | 'subjects' | 'notifications' | 'settings';

interface LayoutProps {
  tab: GuardianTab;
  setTab: (tab: GuardianTab) => void;
  guardianName: string;
  children: React.ReactNode;
}

const MENU_ITEMS: Array<{
  id: GuardianTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: '\uD648', Icon: Home },
  { id: 'subjects', label: '\uB300\uC0C1\uC790', Icon: Users },
  { id: 'notifications', label: '\uC54C\uB9BC', Icon: Bell },
  { id: 'settings', label: '\uC124\uC815', Icon: Settings },
];

function MobileNavigation({ tab, setTab }: { tab: GuardianTab; setTab: (tab: GuardianTab) => void }) {
  return (
    <nav
      className="bottom-nav-safe fixed bottom-0 left-0 right-0 z-[90] border-t border-slate-200 bg-white px-3 pt-3 shadow-[0_-10px_30px_rgba(15,23,42,0.12)]"
      style={{
        minHeight: '96px',
        paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))',
      }}
    >
      <div
        className="mx-auto w-full max-w-4xl rounded-3xl border border-slate-200 bg-white px-2 py-1"
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'stretch',
          justifyContent: 'space-between',
          gap: '0.5rem',
        }}
      >
        {MENU_ITEMS.map(({ id, label, Icon }) => {
          const active = tab === id;

          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`relative rounded-2xl px-2 text-center transition-colors ${
                active ? 'bg-emerald-50' : 'bg-white'
              }`}
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: '68px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.25rem',
              }}
            >
              <Icon className={`h-5 w-5 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
              <span className={`text-xs font-semibold ${active ? 'text-emerald-700' : 'text-slate-500'}`}>{label}</span>
              {active ? <span className="absolute bottom-1 h-1 w-8 rounded-full bg-emerald-500" /> : null}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function Layout({ tab, setTab, guardianName, children }: LayoutProps) {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white px-4 py-2">
        <div className="mx-auto flex w-full max-w-4xl items-start justify-between gap-4">
          <div className="flex min-w-0 items-center">
            <div className="flex h-10 w-[132px] items-center">
              <img src={soinImg} alt="SOIN" className="block h-8 w-[132px] object-contain object-left" />
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end text-right">
            <p className="text-xs text-slate-500">{'\uBCF4\uD638\uC790'}</p>
            <p className="text-base font-bold text-slate-900">{guardianName}</p>
          </div>
        </div>
      </header>

      <main
        className="mx-auto w-full max-w-4xl px-4 py-5 text-slate-900"
        style={{ paddingBottom: 'calc(188px + env(safe-area-inset-bottom))' }}
      >
        {children}
      </main>

      <MobileNavigation tab={tab} setTab={setTab} />
    </div>
  );
}
