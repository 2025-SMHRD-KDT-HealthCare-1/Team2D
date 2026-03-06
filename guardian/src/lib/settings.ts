export interface GuardianSettings {
  notifications: {
    enabled: boolean;
    dangerOnly: boolean;
  };
  quietHours: {
    enabled: boolean;
    start: string;
    end: string;
  };
  contact: {
    primaryPhone: string;
  };
}

const KEYS = {
  notificationsEnabled: 'settings.notifications.enabled',
  notificationsDangerOnly: 'settings.notifications.dangerOnly',
  quietHoursEnabled: 'settings.quietHours.enabled',
  quietHoursStart: 'settings.quietHours.start',
  quietHoursEnd: 'settings.quietHours.end',
  primaryPhone: 'settings.contact.primaryPhone',
} as const;

export const DEFAULT_GUARDIAN_SETTINGS: GuardianSettings = {
  notifications: {
    enabled: true,
    dangerOnly: false,
  },
  quietHours: {
    enabled: false,
    start: '23:00',
    end: '06:00',
  },
  contact: {
    primaryPhone: '',
  },
};

function readBoolean(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  const raw = window.localStorage.getItem(key);
  if (raw === null) return fallback;
  return raw === 'true';
}

function readString(key: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  return window.localStorage.getItem(key) || fallback;
}

export function readGuardianSettings(): GuardianSettings {
  return {
    notifications: {
      enabled: readBoolean(KEYS.notificationsEnabled, DEFAULT_GUARDIAN_SETTINGS.notifications.enabled),
      dangerOnly: readBoolean(KEYS.notificationsDangerOnly, DEFAULT_GUARDIAN_SETTINGS.notifications.dangerOnly),
    },
    quietHours: {
      enabled: readBoolean(KEYS.quietHoursEnabled, DEFAULT_GUARDIAN_SETTINGS.quietHours.enabled),
      start: readString(KEYS.quietHoursStart, DEFAULT_GUARDIAN_SETTINGS.quietHours.start),
      end: readString(KEYS.quietHoursEnd, DEFAULT_GUARDIAN_SETTINGS.quietHours.end),
    },
    contact: {
      primaryPhone: readString(KEYS.primaryPhone, DEFAULT_GUARDIAN_SETTINGS.contact.primaryPhone),
    },
  };
}

export function saveGuardianSettings(settings: GuardianSettings): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(KEYS.notificationsEnabled, String(settings.notifications.enabled));
  window.localStorage.setItem(KEYS.notificationsDangerOnly, String(settings.notifications.dangerOnly));
  window.localStorage.setItem(KEYS.quietHoursEnabled, String(settings.quietHours.enabled));
  window.localStorage.setItem(KEYS.quietHoursStart, settings.quietHours.start);
  window.localStorage.setItem(KEYS.quietHoursEnd, settings.quietHours.end);
  window.localStorage.setItem(KEYS.primaryPhone, settings.contact.primaryPhone);
}

function toMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map((part) => Number(part));
  return (Number.isFinite(hours) ? hours : 0) * 60 + (Number.isFinite(minutes) ? minutes : 0);
}

export function isWithinQuietHours(settings: GuardianSettings, now = new Date()): boolean {
  if (!settings.quietHours.enabled) return false;

  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = toMinutes(settings.quietHours.start);
  const endMinutes = toMinutes(settings.quietHours.end);

  if (startMinutes === endMinutes) return true;
  if (startMinutes < endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }

  return currentMinutes >= startMinutes || currentMinutes < endMinutes;
}

export function shouldShowLiveAlert(settings: GuardianSettings, risk: string): boolean {
  if (!settings.notifications.enabled) return false;
  if (settings.notifications.dangerOnly && risk !== 'DANGER') return false;
  if (isWithinQuietHours(settings)) return false;
  return true;
}
