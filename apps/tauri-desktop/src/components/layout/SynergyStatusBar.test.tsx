import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

const navigateMock = vi.fn();

vi.mock('../route-context', () => ({
  useRoute: () => ({ navigate: navigateMock, currentRoute: '/agents' }),
}));

vi.mock('../../hooks/useOperatorSynergy', () => ({
  useOperatorSynergy: () => ({
    state: {
      environment: 'local',
      relayUrl: 'ws://127.0.0.1:3007/ws',
      apiUrl: 'http://127.0.0.1:3001',
      relayConnected: true,
      relayRegistered: true,
      relayAuthError: null,
      relayHealth: { status: 'ok', agents: 0, channels: 7, uptime: 120 },
      apiOnline: true,
      extensionConnected: false,
      browserSessionActive: false,
      federatedAgentCount: 0,
      channelCount: 7,
      unifiedAgents: [],
      activityLog: [],
      topology: { nodes: [], links: [] },
      lastSyncAt: Date.now(),
    },
    chips: [
      { label: 'Voice', ok: true, detail: 'Voice online' },
      { label: 'Library', ok: true, detail: 'Library online' },
      { label: 'Relay', ok: true, detail: 'Relay connected' },
      { label: 'Federation', ok: true, detail: 'Registered' },
      { label: 'Extension', ok: false, detail: 'Not connected' },
      { label: 'API', ok: true, detail: 'API online' },
    ],
    population: {
      registered: 0,
      online: 0,
      federated: 0,
      channels: 7,
    },
    rediscover: vi.fn(),
  }),
}));

import SynergyStatusBar from './SynergyStatusBar';

describe('SynergyStatusBar', () => {
  it('routes Relay and Extension to distinct destinations and labels relay channels clearly', () => {
    navigateMock.mockClear();
    render(React.createElement(SynergyStatusBar));

    const buttons = screen.getAllByRole('button');
    const routes = buttons.map((btn) => btn.getAttribute('data-route'));
    expect(routes).toHaveLength(6);
    expect(new Set(routes).size).toBe(6);

    fireEvent.click(screen.getByRole('button', { name: /Relay/i }));
    expect(navigateMock).toHaveBeenCalledWith('/terminal');

    fireEvent.click(screen.getByRole('button', { name: /Extension/i }));
    expect(navigateMock).toHaveBeenCalledWith('/computer-use');

    expect(screen.getByText(/7 relay channels/i)).toBeTruthy();
  });
});
