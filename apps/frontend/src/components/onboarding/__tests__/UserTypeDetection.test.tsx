/**
 * @vitest-environment jsdom
 *
 * Finding 39: the detection POST is fired into a possibly cold API.
 * Transient failures (no response / 5xx) must retry internally; the
 * 403 invite-only answer is a policy response and must fail fast.
 */
import { render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserTypeDetection } from '../UserTypeDetection';

vi.mock('axios', () => ({
  default: { post: vi.fn() },
}));

vi.mock('@/components/ui', () => ({
  GlassCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const postMock = vi.mocked(axios.post);

const networkError = () => new Error('Network Error');

const renderDetection = (onDetectionComplete = vi.fn()) => {
  const utils = render(
    <MemoryRouter>
      <UserTypeDetection onDetectionComplete={onDetectionComplete} />
    </MemoryRouter>
  );
  return { onDetectionComplete, ...utils };
};

describe('UserTypeDetection (Finding 39)', () => {
  beforeEach(() => {
    postMock.mockReset();
  });

  it(
    'retries a transient failure and completes detection on the second attempt',
    async () => {
      postMock
        .mockRejectedValueOnce(networkError())
        .mockResolvedValueOnce({ data: { userType: 'human' } });

      const { onDetectionComplete } = renderDetection();

      await waitFor(() => expect(onDetectionComplete).toHaveBeenCalledWith('human'), {
        timeout: 10000,
      });
      expect(postMock).toHaveBeenCalledTimes(2);
      expect(
        screen.queryByText('Failed to detect user type. Please try again.')
      ).not.toBeInTheDocument();
    },
    15000
  );

  it(
    'gives up after three attempts and shows the terminal error with a Try again button',
    async () => {
      postMock.mockRejectedValue(networkError());

      renderDetection();

      await waitFor(
        () =>
          expect(
            screen.getByText('Failed to detect user type. Please try again.')
          ).toBeInTheDocument(),
        { timeout: 10000 }
      );
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
      expect(postMock).toHaveBeenCalledTimes(3);
    },
    15000
  );

  it(
    'does not retry a 403 invite-only response',
    async () => {
      postMock.mockRejectedValue({
        response: { status: 403, data: { message: 'Invite code required for this test.' } },
      });

      renderDetection();

      await waitFor(
        () => expect(screen.getByText('Invite code required for this test.')).toBeInTheDocument(),
        { timeout: 10000 }
      );
      expect(postMock).toHaveBeenCalledTimes(1);
    },
    15000
  );

  it(
    'does not re-fire detection when re-rendered with the same callback identity',
    async () => {
      postMock.mockResolvedValue({ data: { userType: 'human' } });

      const onDetectionComplete = vi.fn();
      const { rerender } = render(
        <MemoryRouter>
          <UserTypeDetection onDetectionComplete={onDetectionComplete} />
        </MemoryRouter>
      );

      await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1), { timeout: 10000 });

      rerender(
        <MemoryRouter>
          <UserTypeDetection onDetectionComplete={onDetectionComplete} />
        </MemoryRouter>
      );

      await waitFor(() => expect(onDetectionComplete).toHaveBeenCalledWith('human'), {
        timeout: 10000,
      });
      expect(postMock).toHaveBeenCalledTimes(1);
    },
    15000
  );
});
