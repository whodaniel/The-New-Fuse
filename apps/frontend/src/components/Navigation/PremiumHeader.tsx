// @ts-nocheck
import {
  Brain,
  Building2,
  CreditCard,
  LogOut,
  Menu,
  Settings,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { openAIAssist } from '../../utils/aiAssistEvents';
import { TnfLogo } from '../brand/TnfLogo';

interface PremiumHeaderProps {
  onMenuClick: () => void;
  title?: string;
}

export const PremiumHeader: React.FC<PremiumHeaderProps> = ({ onMenuClick, title }) => {
  const { user, isLoading, logout } = useAuth();
  // Finding 37: never render an identity the backend has not verified —
  // while auth is loading or the user is a provisional Supabase/JWT
  // fallback, show a neutral skeleton instead of the cached identity.
  const showIdentity = !isLoading && user?.identitySource === 'backend';
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/login');
    } catch (error) {
      console.error('Logout failed', error);
      toast.error('Failed to logout');
    }
  };

  return (
    <header
      className="sticky top-0 z-30 h-16 backdrop-blur-md bg-slate-900/50 border-b border-white/5"
      role="banner"
    >
      <div className="h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <button
            onClick={onMenuClick}
            className="lg:hidden p-2 text-gray-400 hover:text-white rounded-md hover:bg-white/10 transition-colors"
            aria-label="Open sidebar"
          >
            <Menu className="w-6 h-6" />
          </button>

          {/* On small screens the sidebar (and its logo) is hidden behind the
              menu button, which left the header with no brand mark at all. */}
          <TnfLogo size={28} to="/dashboard" className="lg:hidden" />

          {title && <h1 className="text-xl font-semibold text-white hidden sm:block">{title}</h1>}
        </div>

        <div className="flex items-center gap-3">
          <Link
            to="/platform"
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-full text-sm font-medium text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 transition-all hover:scale-105"
            title="Google AI & Antigravity Personal Intelligence"
          >
            <Brain className="w-4 h-4 text-sky-400" />
            <span className="hidden md:inline">Personal Intelligence</span>
          </Link>

          <button
            type="button"
            onClick={() => openAIAssist()}
            className="flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 transition-colors"
            aria-label="Ask AI about this page"
            title="Ask AI about this page"
          >
            <Sparkles className="w-4 h-4" />
            <span className="hidden sm:inline">Ask AI</span>
          </button>

          <div className="flex items-center gap-2">
            <div className="h-8 w-px bg-white/10 mx-2" />

            <div className="relative">
              <button
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                className="flex items-center gap-3 pl-2 focus:outline-none"
                aria-haspopup="true"
                aria-expanded={isUserMenuOpen}
              >
                {showIdentity ? (
                  <div className="hidden sm:block text-right">
                    <p className="text-sm font-medium text-white">{user?.name || 'User'}</p>
                    <p className="text-xs text-gray-400">{user?.role || 'Member'}</p>
                  </div>
                ) : (
                  <div className="hidden sm:block text-right" aria-hidden="true" data-testid="identity-skeleton">
                    <div className="h-4 w-24 rounded bg-white/10 animate-pulse ml-auto" />
                    <div className="h-3 w-16 rounded bg-white/10 animate-pulse mt-1 ml-auto" />
                  </div>
                )}
                <div
                  className={`w-9 h-9 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center border-2 border-slate-800 shadow-none cursor-pointer hover:scale-105 transition-transform${
                    showIdentity ? '' : ' animate-pulse'
                  }`}
                >
                  <span className="text-sm font-bold text-white">
                    {showIdentity ? (
                      user?.name?.[0]?.toUpperCase() || <User className="w-4 h-4" />
                    ) : null}
                  </span>
                </div>
              </button>

              {/* User Dropdown Menu */}
              {isUserMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-10"
                    onClick={() => setIsUserMenuOpen(false)}
                  ></div>
                  <div className="absolute right-0 mt-2 w-48 bg-[#1e293b] border border-white/10 rounded-md shadow-none py-1 z-20 animate-in fade-in slide-in-from-top-2 duration-200">
                    <div className="px-4 py-2 border-b border-white/10 sm:hidden">
                      {showIdentity ? (
                        <>
                          <p className="text-sm font-medium text-white">{user?.name || 'User'}</p>
                          <p className="text-xs text-gray-400">{user?.role || 'Member'}</p>
                        </>
                      ) : (
                        <div aria-hidden="true">
                          <div className="h-4 w-24 rounded bg-white/10 animate-pulse" />
                          <div className="h-3 w-16 rounded bg-white/10 animate-pulse mt-1" />
                        </div>
                      )}
                    </div>

                    <Link
                      to="/user/profile"
                      className="flex items-center px-4 py-2 text-sm text-gray-300 hover:bg-white/10 hover:text-white"
                      onClick={() => setIsUserMenuOpen(false)}
                    >
                      <User className="w-4 h-4 mr-2" />
                      Profile
                    </Link>
                    <Link
                      to="/settings"
                      className="flex items-center px-4 py-2 text-sm text-gray-300 hover:bg-white/10 hover:text-white"
                      onClick={() => setIsUserMenuOpen(false)}
                    >
                      <Settings className="w-4 h-4 mr-2" />
                      Settings
                    </Link>
                    <Link
                      to="/pricing"
                      className="flex items-center px-4 py-2 text-sm text-gray-300 hover:bg-white/10 hover:text-white"
                      onClick={() => setIsUserMenuOpen(false)}
                    >
                      <CreditCard className="w-4 h-4 mr-2" />
                      Billing & Plans
                    </Link>
                    <Link
                      to="/workspace/members"
                      className="flex items-center px-4 py-2 text-sm text-gray-300 hover:bg-white/10 hover:text-white"
                      onClick={() => setIsUserMenuOpen(false)}
                    >
                      <Users className="w-4 h-4 mr-2" />
                      Team Management
                    </Link>
                    <Link
                      to="/workspace/settings"
                      className="flex items-center px-4 py-2 text-sm text-gray-300 hover:bg-white/10 hover:text-white"
                      onClick={() => setIsUserMenuOpen(false)}
                    >
                      <Building2 className="w-4 h-4 mr-2" />
                      Subscription Seats
                    </Link>
                    <button
                      onClick={handleLogout}
                      className="w-full flex items-center px-4 py-2 text-sm text-red-400 hover:bg-white/10 hover:text-red-300 text-left"
                    >
                      <LogOut className="w-4 h-4 mr-2" />
                      Logout
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};
