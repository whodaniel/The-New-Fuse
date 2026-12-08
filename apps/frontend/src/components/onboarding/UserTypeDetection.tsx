import { GlassCard } from '@/components/ui';
import axios, { AxiosError } from 'axios';
import { AlertCircle, Bot, Check, Loader2 } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

interface UserTypeDetectionProps {
  onDetectionComplete: (userType: 'human' | 'ai_agent' | 'unknown') => void;
}

const initialDetectionSteps = () => [
  { name: 'Analyzing connection', complete: false },
  { name: 'Checking authentication method', complete: false },
  { name: 'Analyzing request patterns', complete: false },
  { name: 'Determining user type', complete: false },
];

const DETECTION_TIMEOUT_MS = 10_000;
const DETECTION_MAX_ATTEMPTS = 3;
const DETECTION_RETRY_DELAY_MS = 1_000;

export const UserTypeDetection: React.FC<UserTypeDetectionProps> = ({ onDetectionComplete }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviteOnlyBlocked, setInviteOnlyBlocked] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const runToken = useRef(0);
  const [runId, setRunId] = useState(0);
  const [detectionSteps, setDetectionSteps] = useState(initialDetectionSteps);

  const handleRetry = () => {
    setInviteOnlyBlocked(false);
    setRunId((id) => id + 1);
  };

  useEffect(() => {
    const token = ++runToken.current;
    const controller = new AbortController();
    const isCurrent = () => token === runToken.current;
    setLoading(true);
    setError(null);
    setInviteOnlyBlocked(false);
    setRetrying(false);
    setDetectionSteps(initialDetectionSteps());

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    const detectUserType = async () => {
      try {
        // Update first step
        setDetectionSteps((prev) => {
          const updated = [...prev];
          updated[0].complete = true;
          return updated;
        });

        await new Promise((resolve) => setTimeout(resolve, 500));

        // Update second step
        setDetectionSteps((prev) => {
          const updated = [...prev];
          updated[1].complete = true;
          return updated;
        });

        await new Promise((resolve) => setTimeout(resolve, 500));

        // Make API call to detect user type with optional invite/token query hints.
        // The endpoint is PUBLIC and the API may be cold on first paint, so
        // retry transient failures (no response / 5xx) internally instead of
        // handing the user a dead end; 403 and other 4xx are policy answers
        // and fail fast.
        const params = new URLSearchParams(window.location.search);
        const inviteCode = params.get('inviteCode') || params.get('invite') || undefined;
        const onboardingToken = params.get('onboardingToken') || params.get('token') || undefined;

        let response: { data: { userType: 'human' | 'ai_agent' | 'unknown' } } | null = null;
        let lastError: unknown = null;
        for (let attempt = 1; attempt <= DETECTION_MAX_ATTEMPTS; attempt++) {
          try {
            response = await axios.post(
              '/api/onboarding/start',
              { inviteCode, onboardingToken },
              { timeout: DETECTION_TIMEOUT_MS, signal: controller.signal }
            );
            break;
          } catch (err) {
            lastError = err;
            const status = (err as AxiosError).response?.status;
            const transient = !status || status >= 500;
            const retriable = transient && attempt < DETECTION_MAX_ATTEMPTS && isCurrent();
            if (!retriable) throw err;
            console.error(
              `Error detecting user type (attempt ${attempt}/${DETECTION_MAX_ATTEMPTS}):`,
              err
            );
            setRetrying(true);
            await sleep(DETECTION_RETRY_DELAY_MS);
            if (!isCurrent()) return;
            setRetrying(false);
          }
        }
        if (!response) throw lastError;

        // Update third step
        setDetectionSteps((prev) => {
          const updated = [...prev];
          updated[2].complete = true;
          return updated;
        });

        await new Promise((resolve) => setTimeout(resolve, 500));

        // Update fourth step
        setDetectionSteps((prev) => {
          const updated = [...prev];
          updated[3].complete = true;
          return updated;
        });

        // Small delay for visual feedback
        await new Promise((resolve) => setTimeout(resolve, 500));

        // Call the callback with the detected user type
        if (!isCurrent()) return;
        onDetectionComplete(response.data.userType);
      } catch (err) {
        if (!isCurrent()) return;
        console.error('Error detecting user type:', err);
        const axiosError = err as AxiosError<{ message?: string }>;
        const status = axiosError.response?.status;
        const apiMessage = axiosError.response?.data?.message;

        if (status === 403) {
          setError(apiMessage || 'Invite code or onboarding token is required to continue.');
          setInviteOnlyBlocked(true);
          return;
        }

        setError('Failed to detect user type. Please try again.');
      } finally {
        if (isCurrent()) setLoading(false);
      }
    };

    detectUserType();
    return () => {
      controller.abort();
    };
  }, [onDetectionComplete, runId]);

  const completedSteps = detectionSteps.filter((step) => step.complete).length;
  const progressValue = (completedSteps / detectionSteps.length) * 100;

  return (
    <GlassCard className="max-w-2xl mx-auto p-4 text-center" gradient="blue">
      <div className="flex justify-center mb-6">
        <div className="w-16 h-16 rounded-full bg-gradient-to-r from-blue-500 to-purple-500 flex items-center justify-center animate-pulse">
          <Bot className="w-8 h-8 text-white" />
        </div>
      </div>

      <h1 className="text-2xl font-bold mb-2 text-white">Identity Verification</h1>
      <p className="text-gray-400 mb-8">
        Please wait while we establish your secure session context.
      </p>

      {error && (
        <div className="bg-red-500/10 border border-red-500/20 text-red-200 px-4 py-2 rounded-md mb-6 flex items-center gap-3 text-left">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <p>{error}</p>
        </div>
      )}

      {inviteOnlyBlocked && (
        <p className="text-sm text-gray-300 mb-6">
          Onboarding is currently invite-only. If you have an invite code, add{' '}
          <code className="text-blue-300">?invite=YOUR-CODE</code> to the address bar — or{' '}
          <Link to="/auth/login" className="text-blue-400 hover:text-blue-300">
            sign in
          </Link>{' '}
          or{' '}
          <Link to="/auth/register" className="text-blue-400 hover:text-blue-300">
            create an account
          </Link>{' '}
          to continue.
        </p>
      )}

      {error && (
        <div className="mb-6">
          <button
            type="button"
            onClick={handleRetry}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
          >
            Try again
          </button>
        </div>
      )}

      <div className="w-full bg-black/30 rounded-full h-2 mb-8 overflow-hidden">
        <div
          className="bg-gradient-to-r from-blue-500 to-purple-500 h-full rounded-full transition-all duration-500 ease-out"
          style={{ width: `${progressValue}%` }}
        />
      </div>

      {retrying && (
        <p className="text-sm text-amber-300 mb-6">Connection unsteady — retrying automatically…</p>
      )}

      <div className="space-y-4 text-left mb-6 bg-white/5 rounded-md p-4 border border-white/10">
        {detectionSteps.map((step, index) => (
          <div key={index} className="flex items-center gap-3">
            {step.complete ? (
              <div className="w-6 h-6 rounded-full bg-green-500/20 text-green-400 flex items-center justify-center border border-green-500/20">
                <Check className="w-3 h-3" />
              </div>
            ) : index === detectionSteps.findIndex((s) => !s.complete) ? (
              <div className="w-6 h-6 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
            ) : (
              <div className="w-6 h-6 rounded-full border-2 border-gray-700" />
            )}
            <span
              className={`text-sm font-medium ${step.complete ? 'text-green-400' : index === detectionSteps.findIndex((s) => !s.complete) ? 'text-blue-400' : 'text-muted-foreground'}`}
            >
              {step.name}
            </span>
          </div>
        ))}
      </div>

      <p className="text-sm text-muted-foreground bg-white/5 py-2 px-4 rounded-full inline-block">
        {loading ? (
          <span className="flex items-center gap-2">
            <Loader2 className="w-3 h-3 animate-spin" />
            Establishing secure handshake...
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <Check className="w-3 h-3" />
            Verification Complete
          </span>
        )}
      </p>
    </GlassCard>
  );
};
