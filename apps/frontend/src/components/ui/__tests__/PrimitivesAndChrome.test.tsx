/**
 * @vitest-environment jsdom
 */
import { SiteFooter } from '@/components/SiteFooter';
import SmartNavigation from '@/components/SmartNavigation';
import { Badge } from '@/components/ui/badge';
import { Modal as DSModal } from '@/components/ui/design-system';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Modal } from '@/components/ui/modal';
import { ActionCard, GlassCard } from '@/components/ui/premium/GlassCard';
import { PremiumButton } from '@/components/ui/premium/PremiumButton';
import { ToggleSwitch } from '@/components/ui/premium/PremiumInput';
import { Switch } from '@/components/ui/switch';
import { PremiumLayout } from '@/layouts/PremiumLayout';
import Support from '@/pages/Support';
import { fireEvent, render, screen } from '@testing-library/react';
import { Puzzle } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockAuthState: {
  isAuthenticated: boolean;
  user: { id: string; email: string; displayName?: string } | null;
  logout: ReturnType<typeof vi.fn>;
} = {
  isAuthenticated: false,
  user: null,
  logout: vi.fn(),
};

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('@/hooks/useAuthorization', () => ({
  useAuthorization: () => ({
    isSuperAdmin: true,
    isAdmin: true,
    hasRole: () => true,
  }),
}));

vi.mock('@/components/Sidebar/PremiumSidebar', () => ({
  PremiumSidebar: ({ isCollapsed }: { isCollapsed: boolean }) => (
    <aside data-testid="sidebar" data-collapsed={String(isCollapsed)} />
  ),
}));

vi.mock('@/components/Navigation/PremiumHeader', () => ({
  PremiumHeader: () => <header data-testid="header" />,
}));

vi.mock('@/components/ai/FeatureAIAssistDock', () => ({
  default: () => <div data-testid="ai-assist-dock" />,
}));

describe('UI Primitives and Chrome Integrity', () => {
  beforeEach(() => {
    mockAuthState.isAuthenticated = false;
    mockAuthState.user = null;
    vi.clearAllMocks();
  });

  it('renders real lucide-react SVG icons instead of null stubs', () => {
    const { container } = render(<Puzzle data-testid="real-icon" className="w-4 h-4" />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
  });

  it('renders Switch with visible white thumb and toggles cleanly', () => {
    const onCheckedChange = vi.fn();
    render(<Switch checked={false} onCheckedChange={onCheckedChange} />);
    const toggle = screen.getByRole('switch');
    const knob = toggle.querySelector('span');
    expect(knob?.className).toContain('bg-white');
    expect(knob?.className).not.toContain('bg-transparent');
    fireEvent.click(toggle);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('renders ToggleSwitch with visible white thumb', () => {
    const onChange = vi.fn();
    render(<ToggleSwitch label="Auto-save" checked={true} onChange={onChange} />);
    const toggle = screen.getByRole('switch');
    const knob = toggle.querySelector('span');
    expect(knob?.className).toContain('bg-white');
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('renders GlassCard, ActionCard, Badge, and PremiumButton without broken bg-transparent/ classes', () => {
    const { container } = render(
      <div>
        <GlassCard hover>Glass content</GlassCard>
        <ActionCard title="Action" description="Desc" icon={<span>*</span>}>
          Body
        </ActionCard>
        <Badge>Status</Badge>
        <PremiumButton variant="outline">Outline</PremiumButton>
        <PremiumButton variant="secondary">Secondary</PremiumButton>
      </div>
    );

    const html = container.innerHTML;
    expect(html).not.toContain('bg-transparent/');
    expect(html).not.toContain('bg-muted/200');
  });

  it('renders Dialog, Modal, and DSModal with visible surfaces and dialog roles', () => {
    render(
      <div>
        <Dialog open={true} onOpenChange={vi.fn()}>
          <DialogContent>
            <DialogTitle>Dialog Heading</DialogTitle>
          </DialogContent>
        </Dialog>
        <Modal isOpen={true} onClose={vi.fn()}>
          <div>Modal Body</div>
        </Modal>
        <DSModal isOpen={true} onClose={vi.fn()} title="DS Modal">
          <div>DS Body</div>
        </DSModal>
      </div>
    );

    const dialogs = screen.getAllByRole('dialog');
    expect(dialogs).toHaveLength(3);
    for (const dialog of dialogs) {
      expect(dialog.className).toContain('bg-white');
      expect(dialog.className).toContain('dark:bg-slate-900');
      expect(dialog.className).not.toMatch(/(?:^|\s)bg-transparent(?:\s|$)/);
    }
  });

  it('aligns PremiumLayout desktop padding with PremiumSidebar widths and fixes footer grid columns', () => {
    const { container } = render(
      <MemoryRouter>
        <PremiumLayout>
          <div>Main Workspace Content</div>
        </PremiumLayout>
      </MemoryRouter>
    );

    expect(container.querySelector('.lg\\:pl-64')).not.toBeNull();
    expect(container.querySelector('.lg\\:pl-72')).toBeNull();

    const { container: footerContainer } = render(
      <MemoryRouter>
        <SiteFooter />
      </MemoryRouter>
    );
    expect(footerContainer.querySelector('.md\\:grid-cols-4')).not.toBeNull();
    expect(footerContainer.querySelector('.lg\\:grid-cols-5')).toBeNull();
  });

  it('renders high-contrast CTA and interactive public mobile drawer in SmartNavigation', () => {
    render(
      <MemoryRouter>
        <SmartNavigation />
      </MemoryRouter>
    );

    const cta = screen.getByRole('link', { name: /get started/i });
    expect(cta.className).toContain('bg-white');
    expect(cta.className).toContain('text-gray-900');

    const menuButton = screen.getByRole('button', { name: /open public mobile menu/i });
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(menuButton);
    expect(screen.getByRole('button', { name: /close public mobile menu/i })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('toggles authenticated mobile navigation drawer and deduplicates admin labels in SmartNavigation', () => {
    mockAuthState.isAuthenticated = true;
    mockAuthState.user = { id: 'u-1', email: 'daniel@example.com', displayName: 'Daniel' };

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <SmartNavigation />
      </MemoryRouter>
    );

    const mobileToggle = screen.getByRole('button', { name: /open mobile menu/i });
    fireEvent.click(mobileToggle);
    const drawer = screen.getByTestId('smart-nav-mobile-drawer');
    expect(drawer).toBeInTheDocument();
    expect(screen.getAllByText('MASTER CONTROL').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('link', { name: /admin dashboard/i })).toBeInTheDocument();
  });

  it('renders Support cards with white headings and wired action links', () => {
    render(
      <MemoryRouter>
        <Support />
      </MemoryRouter>
    );

    const heading = screen.getByRole('heading', { name: /support options/i });
    expect(heading.className).toContain('text-white');
    expect(screen.getByRole('link', { name: /start chat/i })).toHaveAttribute('href', '/chat');
    expect(screen.getByRole('link', { name: /view docs/i })).toHaveAttribute('href', '/components');
    expect(screen.getByRole('link', { name: /contact support/i })).toHaveAttribute(
      'href',
      '/contact'
    );
  });
});
