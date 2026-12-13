import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AuthContext, { AuthContextType, User } from '../AuthContext';
import { API_BASE, API_ENDPOINTS } from '../config/api';
import { hasSupabaseConfig, supabase } from '../lib/supabase';
import {
  clearTokens,
  extractJwtUser,
  getAccessToken,
  isJwtExpired,
  persistAuthPayload,
  persistTokens,
  silentRefreshAccessToken,
  stashDeepLinkNext,
} from '../services/authSession';
import { bootstrapUserSessionFactors } from '../services/userSessionFactors';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

import { AuthTransientError, authRequest, withAuthDeadline } from '../services/authRequest';
export { AuthTransientError } from '../services/authRequest';

// ---------------------------------------------------------------------------
// Token helpers
// ---------------------------------------------------------------------------

const getAuthToken = (): string | null => getAccessToken();
const setAuthToken = (token: string) => persistTokens({ accessToken: token });
const clearAuthToken = () => clearTokens();

// ---------------------------------------------------------------------------
// Fetch with timeout – never waits longer than REQUEST_TIMEOUT_MS
// ---------------------------------------------------------------------------

const apiFetch = authRequest;

// ---------------------------------------------------------------------------
// Payload normalisation
// ---------------------------------------------------------------------------

interface BackendPayload {
  accessToken?: string;
  access_token?: string;
  token?: string;
  user?: Record<string, unknown>;
  message?: string | string[];
  error?: string;
  requiresEmailVerification?: boolean;
  data?: BackendPayload;
}

/** Unwrap NestJS `{ data: { ... } }` envelope */
function unwrap(raw: unknown): BackendPayload {
  if (raw && typeof raw === 'object' && 'data' in raw && typeof (raw as any).data === 'object') {
    return (raw as any).data as BackendPayload;
  }
  return (raw ?? {}) as BackendPayload;
}

/** Pull an access token from any known field name */
function extractToken(p: BackendPayload): string | null {
  return p.accessToken ?? p.access_token ?? p.token ?? null;
}

/** Pull a human-readable error string */
function extractError(p: BackendPayload): string | null {
  if (typeof p.message === 'string' && p.message.trim()) return p.message;
  if (Array.isArray(p.message) && p.message.length) return p.message.filter(Boolean).join(', ');
  if (typeof p.error === 'string' && p.error.trim()) return p.error;
  return null;
}

type AuthStage = NonNullable<AuthContextType['authStage']>;

/** Normalise any backend user shape into our `User` type */
function toUser(
  raw: any,
  fallbackEmail = '',
  identitySource: User['identitySource'] = 'backend'
): User {
  return {
    id: String(raw?.id ?? raw?.sub ?? ''),
    email: String(raw?.email ?? fallbackEmail),
    name: String(raw?.name ?? raw?.email ?? fallbackEmail ?? 'User'),
    displayName: String(raw?.displayName ?? raw?.name ?? raw?.email ?? fallbackEmail ?? 'User'),
    role: String(raw?.role ?? 'USER'),
    identitySource,
    roles: Array.isArray(raw?.roles) ? raw.roles : [raw?.role ?? 'USER'],
    agencyId: raw?.agencyId,
    tenantId: raw?.tenantId,
    photoURL: raw?.photoURL,
    firstName: raw?.firstName,
    lastName: raw?.lastName,
  };
}

/** Convert a Supabase Auth user object into our `User` type */
function supabaseUserToUser(supaUser: any, fallbackEmail = ''): User | null {
  if (!supaUser || (!supaUser.id && !supaUser.sub)) return null;
  const userMeta =
    supaUser.user_metadata && typeof supaUser.user_metadata === 'object'
      ? supaUser.user_metadata
      : {};
  const appMeta =
    supaUser.app_metadata && typeof supaUser.app_metadata === 'object' ? supaUser.app_metadata : {};
  const email = String(supaUser.email ?? userMeta.email ?? fallbackEmail ?? '');
  const name = String(
    userMeta.full_name ?? userMeta.name ?? supaUser.name ?? (email || 'User')
  );
  const rawRole = String(appMeta.role ?? userMeta.role ?? supaUser.role ?? 'USER');
  const normalizedRole =
    rawRole.toLowerCase() === 'authenticated' || rawRole.toLowerCase() === 'anon' || !rawRole
      ? 'USER'
      : rawRole;
  const roles = Array.isArray(appMeta.roles)
    ? appMeta.roles.map((r: unknown) => String(r))
    : Array.isArray(userMeta.roles)
      ? userMeta.roles.map((r: unknown) => String(r))
      : [normalizedRole];
  return toUser(
    {
      id: supaUser.id ?? supaUser.sub,
      email,
      name,
      displayName: userMeta.full_name ?? userMeta.name ?? name,
      role: normalizedRole,
      roles,
      photoURL: userMeta.avatar_url ?? userMeta.picture,
    },
    fallbackEmail,
    'supabase'
  );
}

/**
 * Fallback session verification when the backend API / local TNF harness is
 * unavailable (e.g., 503/502/504 or network failure). Verifies against Supabase
 * Auth or non-expired JWT claims so `/dashboard` never requires a local TNF CLI
 * agent or backend harness to be running.
 */
async function resolveOfflineOrSupabaseSession(
  preferredToken?: string | null,
  fallbackEmail = ''
): Promise<{
  resolved: { user: User; token: string } | null;
  confirmedNoSession: boolean;
}> {
  let supabaseCheckedAndEmpty = false;

  if (hasSupabaseConfig && supabase) {
    try {
      const { data, error: sessionErr } = await withAuthDeadline(() =>
        supabase!.auth.getSession()
      );
      if (!sessionErr) {
        const session = data?.session;
        const sessionToken = session?.access_token;
        const tokenExpired = sessionToken ? isJwtExpired(sessionToken) === true : true;
        if (sessionToken && !tokenExpired && session?.user) {
          const user = supabaseUserToUser(session.user, fallbackEmail);
          if (user) {
            return {
              resolved: { user, token: sessionToken },
              confirmedNoSession: false,
            };
          }
        }
        supabaseCheckedAndEmpty = !sessionToken || tokenExpired;
      }
    } catch {
      /* ignore and continue to getUser / JWT fallback */
    }

    if (preferredToken && typeof (supabase.auth as any).getUser === 'function') {
      try {
        const { data, error: userErr } = await withAuthDeadline(() =>
          supabase!.auth.getUser(preferredToken)
        );
        if (!userErr && data?.user) {
          const user = supabaseUserToUser(data.user, fallbackEmail);
          if (user) {
            return {
              resolved: { user, token: preferredToken },
              confirmedNoSession: false,
            };
          }
        }
      } catch {
        /* ignore and continue to JWT fallback */
      }
    }
  }

  if (preferredToken) {
    const jwtUser = extractJwtUser(preferredToken);
    if (jwtUser) {
      return {
        resolved: { user: toUser(jwtUser, fallbackEmail, 'jwt'), token: preferredToken },
        confirmedNoSession: false,
      };
    }
    if (isJwtExpired(preferredToken) === true) {
      return { resolved: null, confirmedNoSession: true };
    }
  }

  return { resolved: null, confirmedNoSession: supabaseCheckedAndEmpty };
}

// ---------------------------------------------------------------------------
// AuthProvider
// ---------------------------------------------------------------------------

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSlowLoading, setIsSlowLoading] = useState(false);
  const [sessionUnavailable, setSessionUnavailable] = useState(false);
  const [authStage, setAuthStage] = useState<AuthStage>('verifying');
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const retrySession = useCallback(() => setBootstrapAttempt((attempt) => attempt + 1), []);

  // Spine personalization factors as soon as identity is known (AI Assist / flywheels).
  useEffect(() => {
    if (user?.id) bootstrapUserSessionFactors(user);
  }, [user]);

  // -----------------------------------------------------------------------
  // Core API helpers
  // -----------------------------------------------------------------------

  /** GET /auth/me with a bearer token → User | null */
  const fetchMe = useCallback(async (token: string): Promise<User | null> => {
    console.log('[Auth] fetchMe – checking token validity');
    try {
      const res = await apiFetch(API_ENDPOINTS.AUTH.ME, {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      if (res.status === 401) return null;
      if (!res.ok) {
        const fallback = await resolveOfflineOrSupabaseSession(token);
        if (fallback.resolved) {
          console.log('[Auth] fetchMe – backend unavailable, verified via Supabase/JWT fallback');
          return fallback.resolved.user;
        }
        if (fallback.confirmedNoSession) {
          console.warn(
            '[Auth] fetchMe – backend unavailable and no active Supabase/JWT session; clearing stale token'
          );
          return null;
        }
        throw new AuthTransientError(
          `Session verification unavailable (${res.status})`,
          res.status
        );
      }
      const raw = await res.json();
      const data = raw?.data ?? raw;
      const rawUser = data?.user ?? data;
      if (!rawUser?.id && !rawUser?.sub) {
        throw new AuthTransientError('Session verification returned an invalid response');
      }
      console.log('[Auth] fetchMe – user validated');
      return toUser(rawUser);
    } catch (err: any) {
      if (!(err instanceof AuthTransientError) || !err.status) {
        const fallback = await resolveOfflineOrSupabaseSession(token);
        if (fallback.resolved) {
          console.log('[Auth] fetchMe – network error, verified via Supabase/JWT fallback');
          return fallback.resolved.user;
        }
        if (fallback.confirmedNoSession) {
          return null;
        }
      }
      throw err instanceof AuthTransientError
        ? err
        : new AuthTransientError('Unable to verify your session. Please retry.');
    }
  }, []);

  const inFlightExchangeRef = useRef<Map<string, Promise<{ user: User; token: string } | null>>>(
    new Map()
  );

  /** POST a Supabase access_token to the backend to get an app token */
  const exchangeSupabaseToken = useCallback(
    async (supabaseAccessToken: string): Promise<{ user: User; token: string } | null> => {
      if (!supabaseAccessToken) return null;

      const existingPromise = inFlightExchangeRef.current.get(supabaseAccessToken);
      if (existingPromise) {
        return existingPromise;
      }

      const promise = (async () => {
        console.log('[Auth] exchangeSupabaseToken – exchanging with backend');
        try {
          const res = await apiFetch(API_ENDPOINTS.AUTH.SUPABASE_EXCHANGE, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ accessToken: supabaseAccessToken }),
          });
          const rawPayload = await res.json().catch(() => ({}));
          const payload = unwrap(rawPayload);

          if (!res.ok) {
            if (res.status === 401) {
              return null;
            }
            const fallback = await resolveOfflineOrSupabaseSession(supabaseAccessToken);
            if (fallback.resolved) {
              // Keep UI identity, but do not persist a Supabase bearer as the app token.
              console.log(
                '[Auth] exchangeSupabaseToken – backend unavailable, using Supabase identity only'
              );
              return fallback.resolved;
            }
            if (res.status === 429) {
              throw new AuthTransientError(
                'Too many authentication requests. Please wait a moment and try again.',
                429
              );
            }
            const msg =
              extractError(payload) ?? extractError(rawPayload as any) ?? `HTTP ${res.status}`;
            console.warn('[Auth] exchangeSupabaseToken failed:', msg);
            throw new AuthTransientError(msg, res.status);
          }

          const appToken = extractToken(payload);
          if (!appToken) {
            const fallback = await resolveOfflineOrSupabaseSession(supabaseAccessToken);
            if (fallback.resolved) {
              return fallback.resolved;
            }
            throw new AuthTransientError('Session exchange returned an invalid response');
          }

          setAuthToken(appToken);
          persistAuthPayload(payload as Record<string, unknown>);

          if (payload.user) {
            const u = toUser(payload.user);
            console.log('[Auth] exchangeSupabaseToken – success (user in payload)');
            return { user: u, token: appToken };
          }

          setAuthStage('loading-profile');
          const u = await fetchMe(appToken);
          if (u) {
            console.log('[Auth] exchangeSupabaseToken – success (fetched user)');
            return { user: u, token: appToken };
          }

          console.warn('[Auth] exchangeSupabaseToken – got token but fetchMe failed');
          return null;
        } catch (err: any) {
          const fallback = await resolveOfflineOrSupabaseSession(supabaseAccessToken);
          if (fallback.resolved) {
            console.log(
              '[Auth] exchangeSupabaseToken – identity fallback only after exchange error'
            );
            return fallback.resolved;
          }
          throw err instanceof AuthTransientError
            ? err
            : new AuthTransientError('Unable to exchange your session. Please retry.');
        } finally {
          inFlightExchangeRef.current.delete(supabaseAccessToken);
        }
      })();

      inFlightExchangeRef.current.set(supabaseAccessToken, promise);
      return promise;
    },
    [fetchMe]
  );

  /** Generic POST to a backend auth endpoint (login/register) */
  const postAuth = useCallback(
    async (
      url: string,
      body: Record<string, unknown>
    ): Promise<{ user: User; token: string; requiresEmailVerification?: boolean }> => {
      console.log(`[Auth] postAuth → ${url}`);
      const res = await apiFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      // Parse defensively: a gateway/Cloudflare error page is HTML, not JSON,
      // and res.json() would throw an opaque SyntaxError that hides the real
      // HTTP failure from the user.
      const rawPayload: unknown = await res.json().catch(() => null);

      if (!res.ok) {
        const payload = unwrap(rawPayload);
        const msg =
          extractError(payload) ??
          extractError(rawPayload as any) ??
          `Request failed (HTTP ${res.status})`;
        throw new Error(msg);
      }

      if (rawPayload === null || typeof rawPayload !== 'object') {
        throw new Error('Server returned an unreadable response. Please try again.');
      }
      const payload = unwrap(rawPayload);

      // Check for email verification requirement
      if (payload.requiresEmailVerification) {
        return {
          user: null as any,
          token: '',
          requiresEmailVerification: true,
        };
      }

      const appToken = extractToken(payload);
      if (!appToken) {
        throw new Error('Server did not return an access token');
      }

      persistAuthPayload(payload as Record<string, unknown>);
      setAuthToken(appToken);

      const rawUser = payload.user;
      if (rawUser) {
        const u = toUser(rawUser);
        return { user: u, token: appToken };
      }

      const u = await fetchMe(appToken);
      if (!u) throw new Error('Got a token but failed to fetch user profile');
      return { user: u, token: appToken };
    },
    [fetchMe]
  );

  // -----------------------------------------------------------------------
  // Public auth methods
  // -----------------------------------------------------------------------

  const login = useCallback(
    async (emailOrToken: string, password?: string, options?: { cfTurnstileToken?: string }) => {
      setError(null);
      setIsLoading(true);

      try {
        // Token-only login (used by SSO callbacks)
        if (!password) {
          setAuthToken(emailOrToken);
          const details = await fetchMe(emailOrToken);
          if (!details) {
            clearAuthToken();
            throw new Error('Token was rejected by the API');
          }
          setUser(details);
          return { method: 'token' as const, user: details };
        }

        // Strategy 1: Supabase sign-in → exchange
        // Remember the primary (Supabase) failure instead of discarding it:
        // if the direct-API fallback also fails, the user must see the real
        // credential verdict, not whichever secondary error happened last.
        let primaryError: Error | null = null;
        if (hasSupabaseConfig && supabase) {
          console.log('[Auth] login – using Supabase');
          const { data, error: signInErr } = await supabase.auth.signInWithPassword({
            email: emailOrToken,
            password,
          });

          if (signInErr) {
            primaryError = new Error(signInErr.message || 'Sign in failed');
            console.warn(
              `[Auth] Supabase sign-in failed (${signInErr.message}), falling back to direct API`
            );
          } else {
            const accessToken = data?.session?.access_token;
            if (!accessToken) throw new Error('Supabase did not return an access token');

            const result = await exchangeSupabaseToken(accessToken);
            if (result) {
              setUser(result.user);
              return { method: 'supabase' as const, user: result.user };
            }

            primaryError = new Error(
              'Signed in with the identity provider, but the session exchange was rejected by the server.'
            );
            console.warn('[Auth] Supabase token exchange failed, falling back to direct API');
          }
        }

        // Strategy 2: Direct API login
        console.log('[Auth] login – using direct API');
        let result: Awaited<ReturnType<typeof postAuth>>;
        try {
          result = await postAuth(API_ENDPOINTS.AUTH.LOGIN, {
            email: emailOrToken,
            password,
            cfTurnstileToken: options?.cfTurnstileToken,
          });
        } catch (apiErr) {
          throw primaryError ?? apiErr;
        }
        setUser(result.user);
        return { method: 'password' as const, user: result.user };
      } catch (err: any) {
        setError(err?.message ?? 'Failed to login');
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [fetchMe, exchangeSupabaseToken, postAuth]
  );

  const register = useCallback(
    async (
      name: string,
      email: string,
      password: string,
      options?: { cfTurnstileToken?: string; inviteCode?: string }
    ) => {
      setError(null);
      setIsLoading(true);

      try {
        // Strategy 1: Supabase sign-up → exchange
        if (hasSupabaseConfig && supabase) {
          console.log('[Auth] register – using Supabase');
          const { data, error: signUpErr } = await supabase.auth.signUp({
            email,
            password,
            options: { data: { name } },
          });

          if (signUpErr) {
            const msg = signUpErr.message?.toLowerCase() ?? '';
            if (msg.includes('invalid api key') || msg.includes('failed to fetch')) {
              console.warn('[Auth] Supabase unavailable, falling back to direct API');
            } else {
              throw new Error(signUpErr.message || 'Failed to register');
            }
          } else {
            const accessToken = data?.session?.access_token;
            if (!accessToken) {
              // Email verification required – Supabase doesn't give a session
              return {
                method: 'supabase_signup_pending' as const,
                requiresEmailVerification: true,
                message: 'Check your email to verify your account, then sign in.',
              };
            }

            const result = await exchangeSupabaseToken(accessToken);
            if (result) {
              setUser(result.user);
              return { method: 'supabase' as const, user: result.user };
            }
            throw new Error('Supabase token exchange failed');
          }
        }

        // Strategy 2: Direct API registration
        console.log('[Auth] register – using direct API');
        const result = await postAuth(API_ENDPOINTS.AUTH.REGISTER, {
          name,
          email,
          password,
          inviteCode: options?.inviteCode,
          cfTurnstileToken: options?.cfTurnstileToken,
        });

        if (result.requiresEmailVerification) {
          return {
            method: 'register_pending' as const,
            requiresEmailVerification: true,
            message: 'Check your email to verify your account, then sign in.',
          };
        }

        setUser(result.user);
        return { method: 'register' as const, user: result.user };
      } catch (err: any) {
        setError(err?.message ?? 'Failed to register');
        throw err;
      } finally {
        setIsLoading(false);
      }
    },
    [exchangeSupabaseToken, postAuth]
  );

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    setIsLoading(true);

    try {
      if (!hasSupabaseConfig || !supabase) {
        // Fall back to backend passport Google route when Supabase OAuth is unavailable.
        const next = encodeURIComponent(
          typeof window !== 'undefined'
            ? `${window.location.origin}/auth/callback`
            : '/auth/callback'
        );
        window.location.href = `${API_ENDPOINTS.AUTH.GOOGLE}?redirect=${next}`;
        return { method: 'google_redirect' as const };
      }

      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          // App logout leaves Google's session active; always let users choose an account.
          queryParams: { prompt: 'select_account' },
        },
      });

      if (oauthError) throw new Error(oauthError.message || 'Google sign-in failed');
      return { method: 'google_redirect' as const };
    } catch (err: any) {
      setError(err?.message ?? 'Google sign-in failed');
      setIsLoading(false);
      throw err;
    }
  }, []);

  const signInWithGitHub = useCallback(async () => {
    setError(null);
    setIsLoading(true);

    try {
      if (!hasSupabaseConfig || !supabase) {
        // Fall back to backend passport GitHub route when Supabase OAuth is unavailable.
        const next = encodeURIComponent(
          typeof window !== 'undefined'
            ? `${window.location.origin}/auth/callback`
            : '/auth/callback'
        );
        window.location.href = `${API_BASE}/auth/github?redirect=${next}`;
        return { method: 'github_redirect' as const };
      }

      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'github',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          scopes: 'read:user user:email',
        },
      });

      if (oauthError) throw new Error(oauthError.message || 'GitHub sign-in failed');
      return { method: 'github_redirect' as const };
    } catch (err: any) {
      setError(err?.message ?? 'GitHub sign-in failed');
      setIsLoading(false);
      throw err;
    }
  }, []);

  const signInWithMagicLink = useCallback(async (email: string, nextPath?: string) => {
    setError(null);
    setIsLoading(true);

    try {
      if (!hasSupabaseConfig || !supabase) {
        throw new Error('Supabase is not configured');
      }

      if (nextPath) stashDeepLinkNext(nextPath);
      const redirectTo = new URL(`${window.location.origin}/auth/callback`);
      if (nextPath?.startsWith('/')) redirectTo.searchParams.set('next', nextPath);

      const { error: otpErr } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: redirectTo.toString() },
      });

      if (otpErr) throw new Error(otpErr.message || 'Failed to send magic link');
      return { success: true };
    } finally {
      setIsLoading(false);
    }
  }, []);

  const forgotPassword = useCallback(async (email: string) => {
    if (!hasSupabaseConfig || !supabase) throw new Error('Password reset is unavailable');

    const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/reset-password`,
    });
    if (resetErr) throw new Error(resetErr.message || 'Failed to send reset email');
    return { success: true };
  }, []);

  const resetPassword = useCallback(async (_token: string, password: string) => {
    if (!hasSupabaseConfig || !supabase) throw new Error('Password reset is unavailable');

    const { error: updateErr } = await supabase.auth.updateUser({ password });
    if (updateErr) throw new Error(updateErr.message || 'Failed to reset password');
    return { success: true };
  }, []);

  const handleSSOCallback = useCallback(
    async (_provider: string, _code: string, _state?: string | null) => {
      if (!hasSupabaseConfig || !supabase) {
        throw new Error('SSO authentication callback requires configured Supabase client');
      }

      const url = typeof window !== 'undefined' ? new URL(window.location.href) : null;
      const code = url?.searchParams.get('code') ?? _code ?? '';
      let accessToken = '';

      // detectSessionInUrl may already have exchanged the PKCE code during
      // client init. Prefer an existing session before attempting a second exchange.
      {
        const { data: existing } = await supabase.auth.getSession();
        accessToken = existing?.session?.access_token ?? '';
      }

      if (!accessToken && code) {
        const { data, error: codeErr } = await supabase.auth.exchangeCodeForSession(code);
        if (codeErr) {
          // Code may already have been consumed by detectSessionInUrl — re-check session.
          const { data: afterErr } = await supabase.auth.getSession();
          accessToken = afterErr?.session?.access_token ?? '';
          if (!accessToken) {
            throw new Error(codeErr.message || 'Failed to exchange OAuth code');
          }
        } else {
          accessToken = data?.session?.access_token ?? '';
        }
      } else if (!accessToken && url) {
        const hashParams = new URLSearchParams(
          url.hash.startsWith('#') ? url.hash.slice(1) : url.hash
        );
        accessToken = hashParams.get('access_token') ?? '';
      }

      // Poll for session if not yet available (race with detectSessionInUrl)
      if (!accessToken) {
        for (let i = 0; i < 10; i++) {
          const { data } = await supabase.auth.getSession();
          if (data?.session?.access_token) {
            accessToken = data.session.access_token;
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      }

      const result = await exchangeSupabaseToken(accessToken);
      if (result) {
        setUser(result.user);
        return { method: 'sso' as const, user: result.user };
      }

      throw new Error('Token exchange failed after OAuth');
    },
    [exchangeSupabaseToken]
  );

  const logout = useCallback(async () => {
    setIsLoading(true);
    clearAuthToken();
    setSessionUnavailable(false);
    setUser(null);
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem('__tnf_require_auth_redirect__');
        sessionStorage.removeItem('__tnf_login_redirect_count__');
        sessionStorage.removeItem('tnf.auth.session.v1');
      } catch {
        /* ignore */
      }
    }
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        /* ignore */
      }
    }
    setIsLoading(false);
  }, []);

  // -----------------------------------------------------------------------
  // Bootstrap – runs ONCE on mount
  // -----------------------------------------------------------------------

  useEffect(() => {
    let cancelled = false;

    const slowLoadingTimer = setTimeout(() => {
      if (!cancelled) setIsSlowLoading(true);
    }, 5000);

    const bootstrap = async () => {
      setIsLoading(true);
      setIsSlowLoading(false);
      setSessionUnavailable(false);
      setAuthStage('verifying');
      setError(null);
      try {
        const storedToken = getAuthToken();
        if (storedToken) {
          let validated = await fetchMe(storedToken);
          if (cancelled) return;
          if (!validated) {
            try {
              const refreshed = await silentRefreshAccessToken();
              if (cancelled) return;
              if (refreshed) validated = await fetchMe(refreshed);
            } catch (refreshErr) {
              // If the stored token was already rejected or expired and the backend
              // refresh endpoint is offline (503) while Supabase is configured,
              // fall through to the Supabase session check rather than blocking.
              if (!hasSupabaseConfig || !supabase) {
                throw refreshErr;
              }
            }
          }
          if (cancelled) return;
          if (validated) {
            setUser(validated);
            return;
          }
          clearAuthToken(); // fetchMe returns null for confirmed 401 or stale offline token.
        }
        if (hasSupabaseConfig && supabase) {
          const { data, error: sessionError } = await withAuthDeadline(() =>
            supabase!.auth.getSession()
          );
          if (cancelled) return;
          if (sessionError)
            throw new AuthTransientError('Unable to read your session. Please retry.');
          if (data.session?.access_token) {
            let activeSupabaseToken: string | null = data.session.access_token;
            if (isJwtExpired(activeSupabaseToken) === true) {
              try {
                const { data: refreshedData } = await supabase!.auth.refreshSession();
                activeSupabaseToken = refreshedData?.session?.access_token ?? null;
              } catch {
                activeSupabaseToken = null;
              }
            }
            if (cancelled) return;
            if (activeSupabaseToken && isJwtExpired(activeSupabaseToken) !== true) {
              setAuthStage('exchanging');
              const result = await exchangeSupabaseToken(activeSupabaseToken);
              if (cancelled) return;
              if (result) {
                setUser(result.user);
                return;
              }
            }
            // Exchange returned null (401 rejected) or Supabase session is expired/revoked —
            // clear the stale Supabase session so we never enter a login redirect loop.
            clearAuthToken();
            try {
              await supabase!.auth.signOut();
            } catch {
              /* ignore */
            }
          }
        }
        if (!cancelled) setUser(null);
      } catch (err) {
        if (!cancelled) {
          setSessionUnavailable(true);
          setAuthStage('unavailable');
          setError(
            err instanceof Error ? err.message : 'Unable to verify your session. Please retry.'
          );
        }
      } finally {
        if (!cancelled) {
          setAuthStage((prev) => (prev === 'unavailable' ? prev : 'ready'));
          setIsLoading(false);
          clearTimeout(slowLoadingTimer);
        }
      }
    };
    void bootstrap();
    return () => {
      cancelled = true;
      clearTimeout(slowLoadingTimer);
    };
  }, [fetchMe, exchangeSupabaseToken, bootstrapAttempt]);

  // Finding 37: if bootstrap settled on a provisional (non-backend) identity,
  // try ONE background re-exchange shortly after mount so the identity
  // corrects itself instead of waiting for a TOKEN_REFRESHED event. Runs at
  // most once per mount, never for a backend-verified user, and the timer is
  // cleared on logout (user becomes null) or unmount.
  const reExchangeAttemptedRef = useRef(false);
  useEffect(() => {
    if (isLoading || !user || user.identitySource === 'backend') return;
    if (reExchangeAttemptedRef.current) return;
    reExchangeAttemptedRef.current = true;
    const timer = setTimeout(() => {
      void (async () => {
        if (!hasSupabaseConfig || !supabase) return;
        try {
          const { data } = await supabase.auth.getSession();
          const accessToken = data?.session?.access_token;
          if (!accessToken) return;
          const result = await exchangeSupabaseToken(accessToken);
          if (result?.user) setUser(result.user);
        } catch {
          /* best-effort re-verification; the TOKEN_REFRESHED path remains the backstop */
        }
      })();
    }, 15_000);
    return () => clearTimeout(timer);
  }, [isLoading, user, exchangeSupabaseToken]);

  useEffect(() => {
    if (!hasSupabaseConfig || !supabase || typeof supabase.auth?.onAuthStateChange !== 'function') {
      return;
    }
    const subscriptionResult = supabase.auth.onAuthStateChange((event, session) => {
      if (
        (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') &&
        session?.access_token &&
        session?.user
      ) {
        // Never persist the raw Supabase access token into auth_token keys —
        // UnifiedLedger/timeline JwtAuthGuard only accepts the app JWT minted
        // by /auth/supabase/exchange. Clobbering caused SPA-authenticated 401s.
        void exchangeSupabaseToken(session.access_token)
          .then((result) => {
            if (result?.user) {
              setUser(result.user);
              setSessionUnavailable(false);
              setError(null);
              return;
            }
            const directUser = supabaseUserToUser(session.user);
            if (directUser) {
              setUser((prev) => prev ?? directUser);
              setSessionUnavailable(false);
              setError(null);
            }
          })
          .catch(() => {
            const directUser = supabaseUserToUser(session.user);
            if (directUser) {
              setUser((prev) => prev ?? directUser);
            }
          });
      }
    });
    const subscription = (subscriptionResult as any)?.data?.subscription;
    return () => {
      if (subscription && typeof subscription.unsubscribe === 'function') {
        subscription.unsubscribe();
      }
    };
  }, [exchangeSupabaseToken]);

  // -----------------------------------------------------------------------
  // Provide context
  // -----------------------------------------------------------------------

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: !!user,
      isLoading,
      isSlowLoading,
      authStage,
      sessionUnavailable,
      retrySession,
      login,
      register,
      signInWithGoogle,
      signInWithGitHub,
      signInWithMagicLink,
      forgotPassword,
      resetPassword,
      handleSSOCallback,
      logout,
      error,
    }),
    [
      user,
      isLoading,
      isSlowLoading,
      authStage,
      sessionUnavailable,
      retrySession,
      login,
      register,
      signInWithGoogle,
      signInWithGitHub,
      signInWithMagicLink,
      forgotPassword,
      resetPassword,
      handleSSOCallback,
      logout,
      error,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
