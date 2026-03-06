import React from 'react';
import { ArrowLeft, Info, Mail } from 'lucide-react';

interface AppInfoPageProps {
  version: string;
  onBack: () => void;
}

export function AppInfoPage({ version, onBack }: AppInfoPageProps) {
  return (
    <div className="min-h-screen bg-white pb-28 text-slate-900">
      <div className="space-y-5">
        <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-base font-semibold text-slate-700">
          <ArrowLeft className="h-5 w-5" />
          설정으로
        </button>

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <Info className="mt-1 h-5 w-5 text-emerald-600" />
            <div className="min-w-0 flex-1">
              <h1 className="text-3xl font-bold text-slate-900">앱 정보</h1>
              <dl className="mt-4 grid gap-4 rounded-2xl bg-slate-50 p-4 text-base">
                <div>
                  <dt className="text-sm text-slate-500">앱 버전</dt>
                  <dd className="mt-1 font-semibold text-slate-900">{version}</dd>
                </div>
                <div>
                  <dt className="text-sm text-slate-500">문의</dt>
                  <dd className="mt-1 font-semibold text-slate-900">
                    <a href="mailto:support@soin.local" className="inline-flex items-center gap-2 text-emerald-700">
                      <Mail className="h-4 w-4" />
                      support@soin.local
                    </a>
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
