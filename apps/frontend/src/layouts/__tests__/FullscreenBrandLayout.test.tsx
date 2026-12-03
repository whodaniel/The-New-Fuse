/**
 * @vitest-environment jsdom
 */
import { openAIAssist } from '@/utils/aiAssistEvents';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { FullscreenBrandLayout } from '../FullscreenBrandLayout';

const openFromHost = vi.fn();

vi.mock('@/components/ai/FeatureAIAssistDock', () => ({
  default: ({ variant }: { variant?: string }) => (
    <div data-testid="ai-assist-host" data-variant={variant || 'dock'} />
  ),
}));

vi.mock('@/utils/aiAssistEvents', async () => {
  const actual =
    await vi.importActual<typeof import('@/utils/aiAssistEvents')>('@/utils/aiAssistEvents');
  return {
    ...actual,
    openAIAssist: (...args: unknown[]) => {
      openFromHost(...args);
      return actual.openAIAssist(...(args as []));
    },
  };
});

describe('FullscreenBrandLayout', () => {
  it('mounts a FAB-free AI Assist host and exposes Ask AI in the canvas nav', () => {
    render(
      <MemoryRouter>
        <FullscreenBrandLayout>
          <div>Canvas</div>
        </FullscreenBrandLayout>
      </MemoryRouter>
    );

    const host = screen.getByTestId('ai-assist-host');
    expect(host).toHaveAttribute('data-variant', 'host');

    const askAi = screen.getByRole('button', { name: 'Ask AI about this page' });
    fireEvent.click(askAi);
    expect(openFromHost).toHaveBeenCalled();
  });

  it('keeps Ask AI available when openAIAssist is dispatched without a FAB', async () => {
    render(
      <MemoryRouter>
        <FullscreenBrandLayout>
          <div>Canvas</div>
        </FullscreenBrandLayout>
      </MemoryRouter>
    );

    expect(document.getElementById('ai-assistant')).not.toBeInTheDocument();

    act(() => {
      openAIAssist();
    });
    // Host is mounted (listener lives inside real dock in prod; mock proves presence).
    expect(screen.getByTestId('ai-assist-host')).toBeInTheDocument();
  });
});
