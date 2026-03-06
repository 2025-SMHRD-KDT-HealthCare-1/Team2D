export interface RiskTone {
  containerBg: string;
  badgeBg: string;
  dotBg: string;
  titleText: string;
  bodyText: string;
  actionText: string;
  badgeText: string;
  borderColor: string;
}

const HIGH_TONE: RiskTone = {
  containerBg: '#fee2e2',
  badgeBg: '#fecaca',
  dotBg: '#ef4444',
  titleText: '#7f1d1d',
  bodyText: '#991b1b',
  actionText: '#b91c1c',
  badgeText: '#b91c1c',
  borderColor: '#e5e7eb',
};

const MEDIUM_TONE: RiskTone = {
  containerBg: '#fef2f2',
  badgeBg: '#ffe4e6',
  dotBg: '#f87171',
  titleText: '#881337',
  bodyText: '#9f1239',
  actionText: '#be123c',
  badgeText: '#be123c',
  borderColor: '#e5e7eb',
};

const LOW_TONE: RiskTone = {
  containerBg: '#fff5f5',
  badgeBg: '#ffe4e6',
  dotBg: '#fb7185',
  titleText: '#9f1239',
  bodyText: '#9f1239',
  actionText: '#be123c',
  badgeText: '#be123c',
  borderColor: '#e5e7eb',
};

export function getRiskTone(riskLevel?: string | null): RiskTone {
  const normalized = String(riskLevel || '').trim().toUpperCase();
  if (normalized === 'HIGH' || normalized === 'CRITICAL' || normalized === 'DANGER') return HIGH_TONE;
  if (normalized === 'MEDIUM' || normalized === 'WARNING' || normalized === 'WARN') return MEDIUM_TONE;
  return LOW_TONE;
}
