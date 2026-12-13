import { createContext } from 'react';

export interface User {
  id: string;
  email: string;
  name: string;
  /** Profile-record display name (users.name via /api/auth/me); mirrors `name`. */
  displayName?: string;
  role: string;
  /** Where this identity was verified. Only 'backend' may be displayed as the user. */
  identitySource?: 'backend' | 'supabase' | 'jwt';
  roles?: string[];
  agencyId?: string;
  tenantId?: string;
  photoURL?: string;
  firstName?: string;
  lastName?: string;
}

export interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isSlowLoading: boolean;
  /** Which bootstrap step is running; 'ready' once isLoading clears. */
  authStage?: 'verifying' | 'exchanging' | 'loading-profile' | 'ready' | 'unavailable';
  sessionUnavailable?: boolean;
  retrySession?: () => void;
  login: (
    emailOrToken: string,
    password?: string,
    options?: { cfTurnstileToken?: string }
  ) => Promise<any>;
  register: (
    name: string,
    email: string,
    password: string,
    options?: { cfTurnstileToken?: string }
  ) => Promise<any>;
  signInWithGoogle: () => Promise<any>;
  signInWithGitHub: () => Promise<any>;
  signInWithMagicLink: (email: string, nextPath?: string) => Promise<any>;
  forgotPassword: (email: string) => Promise<any>;
  resetPassword: (token: string, password: string) => Promise<any>;
  handleSSOCallback: (provider: string, code: string, state?: string | null) => Promise<any>;
  logout: () => Promise<void>;
  error: string | null;
}

const AuthContext = createContext<AuthContextType | null>(null);

export default AuthContext;
