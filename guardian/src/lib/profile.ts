import type { LoginResponse } from '../types/dto';

export interface GuardianProfileOverrides {
  name: string;
  phone: string;
}

const PROFILE_KEY = 'guardian.profile.overrides';

export function readGuardianProfileOverrides(): GuardianProfileOverrides {
  if (typeof window === 'undefined') {
    return { name: '', phone: '' };
  }

  const raw = window.localStorage.getItem(PROFILE_KEY);
  if (!raw) {
    return { name: '', phone: '' };
  }

  try {
    const parsed = JSON.parse(raw) as Partial<GuardianProfileOverrides>;
    return {
      name: String(parsed.name || ''),
      phone: String(parsed.phone || ''),
    };
  } catch {
    return { name: '', phone: '' };
  }
}

export function saveGuardianProfileOverrides(overrides: GuardianProfileOverrides): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(PROFILE_KEY, JSON.stringify(overrides));
}

export function applyGuardianProfileOverrides<T extends LoginResponse['user'] & { phone?: string | null }>(
  user: T
): T {
  const overrides = readGuardianProfileOverrides();
  return {
    ...user,
    name: overrides.name || user.name,
    phone: overrides.phone || user.phone || '',
  };
}
