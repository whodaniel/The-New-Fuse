import { openAIAssist } from '@/utils/aiAssistEvents';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureAIAssistDock } from '../FeatureAIAssistDock';

const mockChat = vi.fn();
const mockExecuteAgent = vi.fn();
const mockRunBrowserTask = vi.fn();
const mockSubmitReplaceFeedback = vi.fn();

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: {
      id: 'user-1',
      email: 'operator@thenewfuse.com',
      name: 'Operator',
      role: 'ADMIN',
      tenantId: 'tenant-1',
    },
  }),
}));

vi.mock('@/hooks/useWorkspace', () => ({
  useWorkspace: () => ({
    workspace: { id: 'ws-1', name: 'Core Workspace' },
  }),
}));

vi.mock('@/hooks/useAuthorization', () => ({
  useAuthorization: () => ({
    isSuperAdmin: false,
    isAnyAgencyAdmin: false,
  }),
}));

vi.mock('@/hooks/useAISource', () => ({
  useAISource: () => ({
    sources: [
      {
        id: 'orchestrator-auto',
        kind: 'orchestrator',
        label: 'TNF Auto (Orchestrator)',
        group: 'Automatic',
        health: 'online',
      },
      {
        id: 'fuse-connect:general',
        kind: 'fuse-connect',
        label: 'Fuse Connect (#general)',
        group: 'Local & Network',
        health: 'online',
        fuseChannelId: 'general',
      },
    ],
    selectedSource: {
      id: 'orchestrator-auto',
      kind: 'orchestrator',
      label: 'TNF Auto (Orchestrator)',
      group: 'Automatic',
      health: 'online',
    },
    selectedSourceId: 'orchestrator-auto',
    selectSource: vi.fn(),
    refresh: vi.fn(),
    loading: false,
    refreshing: false,
    relayOnline: false,
    relayBaseUrl: '',
    error: null,
  }),
}));

vi.mock('@/services/AgentService', () => ({
  agentService: {
    getAgents: vi
      .fn()
      .mockResolvedValue([
        { id: 'agent-1', name: 'Architect Agent', description: 'Reviews code and architecture' },
      ]),
    executeAgent: (...args: any[]) => mockExecuteAgent(...args),
  },
}));

vi.mock('@/services/resources.service', () => ({
  resourcesService: {
    getTemplates: vi
      .fn()
      .mockResolvedValue([
        { id: 'tpl-1', name: 'Audit Template', description: 'Audit page workflow' },
      ]),
  },
}));

vi.mock('@/services/aiSource.service', () => ({
  aiSourceService: {
    chat: (...args: any[]) => mockChat(...args),
    listRelayModels: vi.fn().mockResolvedValue([]),
    setRelayModel: vi.fn().mockResolvedValue(true),
  },
}));

vi.mock('@/services/browserAgent.service', () => ({
  runBrowserTask: (...args: any[]) => mockRunBrowserTask(...args),
  formatBrowserTaskForChat: () => 'Opened: https://app.thenewfuse.com\n✓ Snapshot captured',
}));

vi.mock('@/services/replaceFeedback', () => ({
  submitReplaceFeedback: (...args: any[]) => mockSubmitReplaceFeedback(...args),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

function RouterHarness({ initialPath = '/dashboard' }: { initialPath?: string }) {
  const NavControls = () => {
    const navigate = useNavigate();
    return (
      <main>
        <h1>Workspace Content</h1>
        <button type="button" onClick={() => navigate('/agents')}>
          Go to Agents Route
        </button>
      </main>
    );
  };

  return (
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="*" element={<NavControls />} />
      </Routes>
      <FeatureAIAssistDock variant="dock" />
    </MemoryRouter>
  );
}

describe('FeatureAIAssistDock', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    mockChat.mockReset().mockResolvedValue({
      text: '## Page Summary\n\n- Everything looks healthy.',
      source: { id: 'orchestrator-auto', kind: 'orchestrator', label: 'TNF Auto (Orchestrator)' },
    });
    mockExecuteAgent.mockReset().mockResolvedValue({ response: 'Agent completed task.' });
    mockRunBrowserTask.mockReset().mockResolvedValue({
      ok: true,
      url: 'https://app.thenewfuse.com',
      steps: [{ step: 'open', ok: true }],
      snapshot: null,
      screenshotDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    mockSubmitReplaceFeedback.mockReset().mockResolvedValue({ queuedLocally: false });

    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('stays closed until summoned and exposes #ai-assistant for FeatureTour', async () => {
    render(<RouterHarness />);

    const trigger = document.getElementById('ai-assistant');
    expect(trigger).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /AI Assist/i })).not.toBeInTheDocument();

    act(() => {
      openAIAssist();
    });
    expect(await screen.findByRole('heading', { name: /AI Assist/i })).toBeInTheDocument();
  });

  it('host variant has no FAB but still opens via openAIAssist()', async () => {
    render(
      <MemoryRouter>
        <FeatureAIAssistDock variant="host" />
      </MemoryRouter>
    );

    expect(document.getElementById('ai-assistant')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ask AI/i })).not.toBeInTheDocument();

    act(() => {
      openAIAssist();
    });
    expect(await screen.findByRole('heading', { name: /AI Assist/i })).toBeInTheDocument();
  });

  it('supports multiline textarea (Shift+Enter newline, Enter submits) and preserves conversation across routes', async () => {
    render(<RouterHarness />);

    fireEvent.click(document.getElementById('ai-assistant')!);
    const composer = (await screen.findByLabelText(/Prompt for/i)) as HTMLTextAreaElement;
    expect(composer.tagName).toBe('TEXTAREA');

    fireEvent.change(composer, { target: { value: 'Line 1' } });
    fireEvent.keyDown(composer, { key: 'Enter', shiftKey: true });
    expect(mockChat).not.toHaveBeenCalled();

    fireEvent.keyDown(composer, { key: 'Enter', shiftKey: false });
    await waitFor(() => expect(mockChat).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Everything looks healthy.')).toBeInTheDocument();

    // Navigate to /agents and verify conversation stays intact
    fireEvent.click(screen.getByRole('button', { name: 'Go to Agents Route' }));
    expect(screen.getByText('Line 1')).toBeInTheDocument();
    expect(screen.getByText('Everything looks healthy.')).toBeInTheDocument();
    expect(screen.getByText('All Agents')).toBeInTheDocument();

    // Clear conversation resets messages
    fireEvent.click(screen.getByRole('button', { name: 'Clear conversation' }));
    expect(screen.queryByText('Line 1')).not.toBeInTheDocument();
  }, 15000);

  it('keeps setup controls collapsed by default and lets user select and clear an Agent without getting stuck', async () => {
    render(<RouterHarness />);

    fireEvent.click(document.getElementById('ai-assistant')!);
    expect(screen.queryByLabelText('Agent override')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Toggle AI source and agent setup' }));
    const agentTrigger = await screen.findByLabelText('Agent override');
    fireEvent.click(agentTrigger);

    const agentOption = await screen.findByRole('option', { name: 'Architect Agent' });
    fireEvent.click(agentOption);

    // AI Source selector hidden while agent override is active
    expect(screen.queryByLabelText('AI Source')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear selected agent' })).toBeInTheDocument();

    // Clearing agent restores AI Source
    fireEvent.click(screen.getByRole('button', { name: 'Clear selected agent' }));
    expect(screen.getByLabelText('AI Source')).toBeInTheDocument();

    // Verify agent execution path when selected
    fireEvent.click(screen.getByLabelText('Agent override'));
    fireEvent.click(await screen.findByRole('option', { name: 'Architect Agent' }));

    const composer = screen.getByLabelText(/Prompt for/i);
    fireEvent.change(composer, { target: { value: 'Review this view' } });
    fireEvent.keyDown(composer, { key: 'Enter', shiftKey: false });

    await waitFor(() => expect(mockExecuteAgent).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Agent completed task.')).toBeInTheDocument();
  }, 15000);

  it('supports template prompt insertion and browser agent mode', async () => {
    render(<RouterHarness />);
    fireEvent.click(document.getElementById('ai-assistant')!);

    fireEvent.click(screen.getByRole('button', { name: 'Toggle AI source and agent setup' }));
    fireEvent.click(await screen.findByLabelText('Premade template'));
    fireEvent.click(await screen.findByRole('option', { name: 'Audit Template' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use in prompt' }));

    const composer = screen.getByLabelText(/Prompt for/i) as HTMLTextAreaElement;
    expect(composer.value).toContain('Audit Template');

    fireEvent.click(screen.getByRole('button', { name: /Browser/i }));
    fireEvent.keyDown(composer, { key: 'Enter', shiftKey: false });
    await waitFor(() => expect(mockRunBrowserTask).toHaveBeenCalledTimes(1));
    expect(await screen.findByAltText('Browser agent capture')).toBeInTheDocument();
  }, 15000);

  it('supports settings view, replace feedback submission, and Escape dismissal', async () => {
    render(<RouterHarness />);
    fireEvent.click(document.getElementById('ai-assistant')!);

    // Settings sub-view
    fireEvent.click(screen.getByRole('button', { name: 'AI Assist settings' }));
    expect(screen.getByLabelText('Custom system prompt override (optional)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Back to chat/i }));

    // Replace feedback sub-view
    fireEvent.click(screen.getByRole('button', { name: 'Replace feedback' }));
    fireEvent.change(screen.getByLabelText('What should change on this page?'), {
      target: { value: 'Clarify the KPI cards' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit for scrutiny' }));
    await waitFor(() => expect(mockSubmitReplaceFeedback).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Replace feedback submitted for review.')).toBeInTheDocument();

    // Escape closes dialog
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('heading', { name: /AI Assist/i })).not.toBeInTheDocument();
  }, 15000);
});
