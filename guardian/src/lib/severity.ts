export type SeverityLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export function getSeverityLabel(severity: SeverityLevel): string {
  if (severity === 'HIGH') return '응급';
  if (severity === 'MEDIUM') return '주의';
  return '관찰';
}

export function getSeverityBadgeClass(severity: SeverityLevel): string {
  if (severity === 'HIGH') return 'bg-red-50 text-red-700 border border-red-200';
  if (severity === 'MEDIUM') return 'bg-yellow-50 text-yellow-700 border border-yellow-200';
  return 'bg-slate-50 text-slate-600 border border-slate-200';
}
