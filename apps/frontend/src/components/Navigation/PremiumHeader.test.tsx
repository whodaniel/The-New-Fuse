/**
 * @vitest-environment jsdom
 *
 * Finding 37: the header must never render an identity the backend has
 * not verified. While auth is loading, or while the current user is a
 * provisional Supabase/JWT fallback, the identity chip is a skeleton.
 */
import { render, screen } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PremiumHeader } from './PremiumHeader';

const mockUseAuth = vi.fn();

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => mockUseAuth(),
}));

const renderHeader = () =>
  render(
    <MemoryRouter>
      <PremiumHeader onMenuClick={() => {}} />
    </MemoryRouter>
  );

describe('PremiumHeader identity gate (Finding 37)', () => {
  beforeEach(() => {
    mockUseAuth.mockReset();
  });

  it('shows a skeleton and no identity text while auth is loading', () => {
    mockUseAuth.mockReturnValue({ user: null, isLoading: true, logout: vi.fn() });

    renderHeader();

    expect(screen.getByTestId('identity-skeleton')).toBeInTheDocument();
    expect(screen.queryByText('User')).not.toBeInTheDocument();
    expect(screen.queryByText('Member')).not.toBeInTheDocument();
  });

  it('hides a provisional Supabase identity behind the skeleton', () => {
    mockUseAuth.mockReturnValue({
      user: { name: 'BizSynth.com', role: 'USER', identitySource: 'supabase' },
      isLoading: false,
      logout: vi.fn(),
    });

    renderHeader();

    expect(screen.getByTestId('identity-skeleton')).toBeInTheDocument();
    expect(screen.queryByText('BizSynth.com')).not.toBeInTheDocument();
    expect(screen.queryByText('USER')).not.toBeInTheDocument();
  });

  it('renders a backend-verified identity', () => {
    mockUseAuth.mockReturnValue({
      user: { name: 'Daniel Goldberg', role: 'SUPER_ADMIN', identitySource: 'backend' },
      isLoading: false,
      logout: vi.fn(),
    });

    renderHeader();

    expect(screen.queryByTestId('identity-skeleton')).not.toBeInTheDocument();
    expect(screen.getByText('Daniel Goldberg')).toBeInTheDocument();
    expect(screen.getByText('SUPER_ADMIN')).toBeInTheDocument();
    expect(screen.getByText('D')).toBeInTheDocument();
  });
});
