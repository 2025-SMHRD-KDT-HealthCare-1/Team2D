import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Dashboard } from '../Dashboard';

const { listeners, socketMock } = vi.hoisted(() => {
  const listeners = new Map<string, Set<() => void>>();
  const socketMock = {
    connected: false,
    on: vi.fn((event: string, handler: () => void) => {
      const current = listeners.get(event) ?? new Set<() => void>();
      current.add(handler);
      listeners.set(event, current);
    }),
    off: vi.fn((event: string, handler: () => void) => {
      const current = listeners.get(event);
      if (!current) return;
      current.delete(handler);
    }),
    emitEvent(event: string) {
      const current = listeners.get(event);
      if (!current) return;
      for (const fn of current) fn();
    },
  };
  return { listeners, socketMock };
});

vi.mock('../../src/lib/socket', () => ({
  socket: socketMock,
}));

vi.mock('../../src/services/adminApi', () => ({
  getAdminOverview: vi.fn(async () => ({
    totalSubjects: 0,
    totalGuardians: 0,
    alertsToday: 0,
    falsePositivesHandled: 0,
    highRiskEventsToday: 0,
    lastUpdatedAt: new Date().toISOString(),
    totals: { subjects: 0, guardians: 0 },
  })),
  getAdminEvents: vi.fn(async () => []),
  getAdminTriage: vi.fn(async () => []),
}));

describe('Dashboard connection indicator', () => {
  it('shows red when disconnected and green when connected', async () => {
    const { container } = render(<Dashboard onViewChange={() => {}} />);

    await waitFor(() => {
      expect(container.querySelector('svg circle')).not.toBeNull();
    });

    const getCircle = () => container.querySelector('svg circle') as SVGCircleElement;

    expect(getCircle().getAttribute('fill')).toBe('#dc2626');

    act(() => {
      socketMock.connected = true;
      socketMock.emitEvent('connect');
    });

    await waitFor(() => {
      expect(getCircle().getAttribute('fill')).toBe('#16a34a');
    });

    act(() => {
      socketMock.connected = false;
      socketMock.emitEvent('disconnect');
    });

    await waitFor(() => {
      expect(getCircle().getAttribute('fill')).toBe('#dc2626');
    });
  });
});
