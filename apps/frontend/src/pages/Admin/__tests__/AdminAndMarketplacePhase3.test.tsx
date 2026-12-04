/**
 * @vitest-environment jsdom
 */
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import APIAnalyticsFull from '@/pages/Admin/APIAnalyticsFull';
import AuditLogViewer from '@/pages/Admin/AuditLogViewer';
import MarketplacePublicPage from '@/pages/Marketplace/MarketplacePublicPage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import toast from 'react-hot-toast';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockAuthFetch } = vi.hoisted(() => ({
  mockAuthFetch: vi.fn(),
}));

vi.mock('@/utils/authToken', () => ({
  authFetch: mockAuthFetch,
}));

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
  },
}));

vi.mock('@/services/marketplace.service', () => ({
  marketplaceService: {
    getCatalog: vi.fn().mockResolvedValue({ items: [] }),
    getExperiences: vi.fn().mockResolvedValue([]),
    getResearchSources: vi.fn().mockResolvedValue({ sources: [] }),
    getResearchSkillFiles: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  },
}));

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="responsive-chart">{children}</div>
    ),
  };
});

describe('Phase 3 Admin & Marketplace UX Integrity', () => {
  beforeAll(() => {
    class MockIntersectionObserver {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
    if (!HTMLElement.prototype.scrollIntoView) {
      HTMLElement.prototype.scrollIntoView = vi.fn();
    }
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthFetch.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/admin/audit-logs')) {
        return new Response(
          JSON.stringify([
            {
              id: 'log-1',
              createdAt: '2026-11-17T00:00:00.000Z',
              resourceType: 'security',
              action: 'USER_LOGIN',
              userId: 'admin@tnf.local',
              ipAddress: '127.0.0.1',
              resourceId: 'auth-session',
              status: 'success',
              details: { ok: true },
            },
            {
              id: 'log-2',
              createdAt: '2026-11-17T00:01:00.000Z',
              resourceType: 'admin',
              action: 'CONFIG_UPDATE',
              userId: 'admin@tnf.local',
              ipAddress: '127.0.0.1',
              resourceId: 'cfg-1',
              status: 'error',
              errorMessage: 'Validation failed',
            },
          ]),
          { status: 200 }
        );
      }

      if (url.startsWith('/api/admin/api-analytics/stats')) {
        return new Response(
          JSON.stringify({
            totalRequests: 1200,
            errorCount: 12,
            avgResponseTime: 42.5,
            statusCodes: [{ status: 200, count: 1188 }],
            methods: [{ method: 'GET', count: 900 }],
            timeSeries: [
              {
                time: '2026-11-17T00:00:00.000Z',
                requests: 1200,
                errors: 12,
                responseTime: 42.5,
              },
            ],
            topEndpoints: [{ endpoint: '/api/agents', requests: 600, avgTime: 35.2, errors: 0 }],
          }),
          { status: 200 }
        );
      }

      return new Response(JSON.stringify({}), { status: 200 });
    });
  });

  it('renders MarketplacePublicPage cleanly with unique catalog ID and interactive inventory class chip', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <MarketplacePublicPage />
      </QueryClientProvider>
    );

    const catalogNodes = container.querySelectorAll('#marketplace-catalog');
    expect(catalogNodes).toHaveLength(1);

    const promptsChip = await screen.findByRole('button', { name: /^Prompts \(/i });
    fireEvent.click(promptsChip);

    expect(promptsChip.className).toContain('is-active');
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled();
  }, 15000);

  it('renders AdminDashboard with dark-glass surfaces and no broken shadow-none-md utility', () => {
    const { container } = render(<AdminDashboard />);
    const heading = screen.getByRole('heading', { name: /admin dashboard/i });
    expect(heading.className).toContain('text-white');
    expect(container.innerHTML).not.toContain('shadow-none-md');
    expect(container.innerHTML).toContain('bg-slate-900/60');
  });

  it('renders AuditLogViewer with dark contrast, working status filter, and wired Export Logs action', async () => {
    render(<AuditLogViewer />);

    const heading = await screen.findByRole('heading', { name: /audit log viewer/i });
    expect(heading.className).toContain('text-white');
    await screen.findByText('USER_LOGIN');

    const statusSelect = screen.getByLabelText(/filter by status/i);
    fireEvent.change(statusSelect, { target: { value: 'error' } });

    await waitFor(() => {
      expect(screen.queryByText('USER_LOGIN')).not.toBeInTheDocument();
      expect(screen.getByText('CONFIG_UPDATE')).toBeInTheDocument();
    });

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: /export logs/i }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('Exported 1 audit log'));
    clickSpy.mockRestore();
  });

  it('renders APIAnalyticsFull with dark contrast and wired Export Report action', async () => {
    render(<APIAnalyticsFull />);

    const heading = await screen.findByRole('heading', { name: /api analytics/i });
    expect(heading.className).toContain('text-white');
    await screen.findByText('/api/agents');

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: /export report/i }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('API analytics report exported');
    clickSpy.mockRestore();
  });
});
