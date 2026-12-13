import { authFetch } from '@/utils/authToken';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../providers/AuthProvider';

/**
 * The profile record — the ONE source of truth for display name, avatar and
 * profile preferences across the Profile page, personal Settings and
 * Governance Settings.
 *
 * Backed by `GET/PATCH /api/auth/me` (the `users` row on the V3 API):
 * `displayName` is the record's name, and `preferences` is its merged jsonb
 * blob (theme, notifications, timezone, ...). Session-user fields are only a
 * fallback while the record loads or when the API is unreachable — surfaces
 * must never read a separate store (localStorage, session metadata) as their
 * primary source for these values again.
 */
export interface ProfileRecord {
  id: string;
  email: string;
  displayName: string;
  preferences: Record<string, unknown>;
}

interface UseProfileRecord {
  profile: ProfileRecord | null;
  loading: boolean;
  /** Record display name, falling back to the session user's name. */
  displayName: string;
  /** First letter of the display name (or email), for initial avatars. */
  avatarInitial: string;
  /** PATCH the record; resolves with the updated record. */
  saveProfile: (patch: {
    displayName?: string;
    preferences?: Record<string, unknown>;
  }) => Promise<ProfileRecord>;
}

const PROFILE_URL = '/api/auth/me';

function mapRecord(data: Record<string, unknown>, fallbackEmail: string): ProfileRecord {
  const preferences =
    data.preferences && typeof data.preferences === 'object'
      ? (data.preferences as Record<string, unknown>)
      : {};
  return {
    id: String(data.id || ''),
    email: String(data.email || fallbackEmail || ''),
    displayName: String(data.displayName || data.name || data.username || ''),
    preferences,
  };
}

export function useProfileRecord(): UseProfileRecord {
  const { user } = useAuth();
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    if (!user) {
      setProfile(null);
      setLoading(false);
      return;
    }
    (async () => {
      setLoading(true);
      try {
        const response = await authFetch(PROFILE_URL);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as Record<string, unknown>;
        if (!cancelled) setProfile(mapRecord(data, user.email || ''));
      } catch {
        // Session fallback: the record could not be loaded; surfaces render
        // the session identity until a later load succeeds.
        if (!cancelled) setProfile(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const saveProfile = useCallback(
    async (patch: { displayName?: string; preferences?: Record<string, unknown> }) => {
      const response = await authFetch(PROFILE_URL, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (!response.ok) {
        throw new Error(`Unable to save profile (HTTP ${response.status})`);
      }
      const data = (await response.json()) as Record<string, unknown>;
      const updated = mapRecord(data, user?.email || '');
      setProfile(updated);
      return updated;
    },
    [user?.email]
  );

  const displayName =
    profile?.displayName || user?.displayName || user?.name || '';
  const avatarInitial = (
    displayName.trim().charAt(0) ||
    (profile?.email || user?.email || '').trim().charAt(0) ||
    'U'
  ).toUpperCase();

  return { profile, loading, displayName, avatarInitial, saveProfile };
}

export default useProfileRecord;
