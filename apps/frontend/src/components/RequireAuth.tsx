import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { stashDeepLinkNext } from '../services/authSession';

const REQAUTH_REDIRECT_KEY = '__tnf_require_auth_redirect__';

const isLandingDomain = () => {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'thenewfuse.com' || host === 'www.thenewfuse.com';
};

interface RequireAuthProps {
  children: React.ReactNode;
  redirectTo?: string;
}

export const RequireAuth: React.FC<RequireAuthProps> = ({
  children,
  redirectTo = '/auth/login',
}) => {
  const {
    isAuthenticated,
    isLoading,
    isSlowLoading,
    authStage,
    sessionUnavailable,
    retrySession,
    logout,
    error,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const hasRedirected = useRef(false);
  const [redirectBlocked, setRedirectBlocked] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Finding 37: while the session sync runs, show which step is running
  // and for how long instead of a bare pulsing line.
  useEffect(() => {
    if (!isLoading) return;
    setElapsedSeconds(0);
    const startedAt = Date.now();
    const interval = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [isLoading]);

  const syncStageCopy =
    authStage === 'verifying'
      ? 'Verifying your session…'
      : authStage === 'exchanging'
        ? 'Connecting to secure session…'
        : authStage === 'loading-profile'
          ? 'Loading your profile…'
          : 'Synchronizing system state...';

  useEffect(() => {
    hasRedirected.current = false;
    if (isAuthenticated) sessionStorage.removeItem(REQAUTH_REDIRECT_KEY);
  }, [isAuthenticated, isLoading]);

  useEffect(() => {
    if (!isLoading && !sessionUnavailable && !isAuthenticated && !hasRedirected.current) {
      const redirectCount = parseInt(sessionStorage.getItem(REQAUTH_REDIRECT_KEY) || '0', 10);
      if (redirectCount >= 3) {
        setRedirectBlocked(true);
        return;
      }
      sessionStorage.setItem(REQAUTH_REDIRECT_KEY, String(redirectCount + 1));
      hasRedirected.current = true;
      stashDeepLinkNext(`${location.pathname}${location.search}${location.hash}`);

      // If on the landing domain, redirect to the app subdomain for auth
      if (isLandingDomain()) {
        window.location.replace(`https://app.thenewfuse.com${redirectTo}${window.location.search}`);
        return;
      }

      navigate(redirectTo, { replace: true, state: { from: location } });
    }
  }, [isAuthenticated, isLoading, sessionUnavailable, navigate, redirectTo, location]);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-slate-950 text-slate-200">
        <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mb-6"></div>
        <div className="text-center px-6">
          <h1 className="text-xl font-bold mb-2">The New Fuse</h1>
          <p className="text-slate-400 text-sm animate-pulse">
            {isSlowLoading
              ? 'Connecting to secure session... this is taking longer than usual.'
              : `${syncStageCopy} · ${elapsedSeconds}s`}
          </p>
          {isSlowLoading && (
            <button
              onClick={() => window.location.reload()}
              className="mt-8 text-xs text-blue-400 hover:text-blue-300 underline underline-offset-4"
            >
              Reload application
            </button>
          )}
        </div>
      </div>
    );
  }

  if (redirectBlocked && !isAuthenticated) {
    return (
      <main role="alert" className="min-h-screen p-8 text-slate-200 bg-slate-950">
        <h1>Sign-in could not be completed</h1>
        <p>Please return to sign-in to try again.</p>
        <a href={redirectTo} className="inline-flex min-h-11 items-center underline">
          Return to sign-in
        </a>
      </main>
    );
  }

  if (sessionUnavailable) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-950 text-slate-200 px-6">
        <h1 className="text-xl font-bold">Unable to verify your session</h1>
        <p role="alert">
          {error || 'The service is temporarily unavailable. Your credentials have been kept.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button className="min-h-11 rounded bg-blue-600 px-5" onClick={retrySession}>
            Retry connection
          </button>
          <button
            className="min-h-11 rounded border border-slate-700 bg-slate-900 px-5 text-slate-200 hover:bg-slate-800"
            onClick={async () => {
              await logout();
              navigate(redirectTo, { replace: true, state: { from: location } });
            }}
          >
            Sign in again
          </button>
        </div>
      </main>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  return <>{children}</>;
};

export default RequireAuth;
