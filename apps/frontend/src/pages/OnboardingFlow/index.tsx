import GuestFooter from '@/components/auth/GuestFooter';
import { UserTypeDetection } from '@/components/onboarding/UserTypeDetection';
import { OnboardingWizard } from '@/components/wizard/OnboardingWizard';
import { WizardProvider } from '@/components/wizard/WizardProvider';
import { useAuth } from '@/hooks/useAuth';
import { authFetch } from '@/utils/authToken';
import React, { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  const payload = await res.json().catch(() => null);
  const message =
    (payload && typeof payload.message === 'string' && payload.message) ||
    (payload && typeof payload.error === 'string' && payload.error) ||
    '';
  return message ? `${fallback}: ${message}` : `${fallback} (HTTP ${res.status})`;
}

export const OnboardingFlow: React.FC = () => {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const [userType, setUserType] = useState<'human' | 'ai_agent' | 'unknown' | null>(null);

  const handleDetectionComplete = useCallback(
    (detectedUserType: 'human' | 'ai_agent' | 'unknown') => {
      setUserType(detectedUserType);
    },
    []
  );

  const handleOnboardingComplete = async (userData: any) => {
    // Persist the wizard data BEFORE navigating away. Previously this
    // handler only logged to the console and navigated, so everything the
    // user entered (profile, workspace, preferences) was silently lost.
    const completedAt =
      userData?.completedAt instanceof Date
        ? userData.completedAt.toISOString()
        : new Date().toISOString();
    const { completedAt: _completedAt, ...wizardData } = userData ?? {};

    if (isAuthenticated) {
      // 1) Profile fields + the full onboarding record under preferences,
      //    so completion is durable and visible on the account.
      const profileRes = await authFetch('/api/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName:
            typeof wizardData.name === 'string' && wizardData.name.trim()
              ? wizardData.name.trim()
              : undefined,
          bio:
            typeof wizardData.description === 'string' && wizardData.description.trim()
              ? wizardData.description.trim()
              : undefined,
          preferences: {
            onboarding: {
              ...wizardData,
              userType,
              completedAt,
            },
          },
        }),
      });
      if (!profileRes.ok) {
        throw new Error(await readErrorMessage(profileRes, 'Failed to save your profile'));
      }

      // 2) Create the workspace the user configured in the wizard, if any.
      const workspaceName =
        typeof wizardData.workspaceName === 'string' ? wizardData.workspaceName.trim() : '';
      if (workspaceName) {
        const workspaceRes = await authFetch('/api/workspaces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: workspaceName,
            description:
              typeof wizardData.workspaceDescription === 'string'
                ? wizardData.workspaceDescription
                : undefined,
          }),
        });
        if (!workspaceRes.ok) {
          throw new Error(
            await readErrorMessage(workspaceRes, 'Failed to create your workspace')
          );
        }
      }
    } else {
      // No account session to persist against — keep the data locally so it
      // is not lost, and let the wizard complete. (Sign-in is required for
      // server-side persistence.)
      try {
        localStorage.setItem(
          'tnf.onboarding.pending',
          JSON.stringify({ ...wizardData, userType, completedAt })
        );
      } catch {
        /* storage unavailable — nothing else we can do for a guest */
      }
    }

    // Navigate to the appropriate page based on user type
    if (userType === 'ai_agent') {
      navigate('/ai-portal');
    } else {
      navigate('/dashboard');
    }
  };

  return (
    <div className="max-w-7xl mx-auto py-8">
      {/* Escape hatch — onboarding is a bare layout with no shell navigation,
          so give the user an explicit way out that doesn't require finishing
          (or fighting through) the wizard. */}
      <div className="fixed right-4 top-4 z-50">
        <button
          type="button"
          onClick={() => navigate(isAuthenticated ? '/dashboard' : '/')}
          className="rounded-full bg-slate-950/80 backdrop-blur-md px-4 py-2 text-xs font-semibold uppercase tracking-wider text-slate-300 shadow-lg ring-1 ring-white/10 transition-colors hover:bg-slate-900 hover:text-white"
        >
          {isAuthenticated ? 'Skip for now → Dashboard' : 'Skip for now → Home'}
        </button>
      </div>
      {userType === null ? (
        <div className="bg-slate-900/60 backdrop-blur-md border border-white/10 rounded-md shadow-md p-4">
          <UserTypeDetection onDetectionComplete={handleDetectionComplete} />
        </div>
      ) : (
        <WizardProvider>
          <OnboardingWizard userType={userType} onComplete={handleOnboardingComplete} />
        </WizardProvider>
      )}
      <GuestFooter />
    </div>
  );
};

export default OnboardingFlow;
