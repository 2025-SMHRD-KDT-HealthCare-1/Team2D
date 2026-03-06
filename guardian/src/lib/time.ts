export function formatLastDetectedLabel(occurredAt: string | null): string {
  if (!occurredAt) return '마지막 감지 없음';

  const target = new Date(occurredAt);
  if (Number.isNaN(target.getTime())) return '마지막 감지 없음';

  const now = new Date();
  const diffMs = now.getTime() - target.getTime();
  const diffMinutes = Math.floor(diffMs / 60000);

  if (diffMinutes < 1) return '최근 감지 방금 전';
  if (diffMinutes < 60) return `최근 감지 ${diffMinutes}분 전`;

  const sameDay = now.toDateString() === target.toDateString();
  const hhmm = target.toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  if (sameDay) return `마지막 감지 ${hhmm}`;

  const mmdd = target.toLocaleDateString('ko-KR', {
    month: 'numeric',
    day: 'numeric',
  });
  return `마지막 감지 ${mmdd} ${hhmm}`;
}
