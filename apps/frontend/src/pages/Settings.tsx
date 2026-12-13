// @ts-nocheck
import { AgentGrantList } from '@/components/ApiKeyManagement/AgentGrantList';
import { ProviderApiKeyList } from '@/components/ApiKeyManagement/ProviderApiKeyList';
import {
  GlassCard,
  PremiumButton,
  PremiumInput,
  PremiumSelect,
  ToggleSwitch,
} from '@/components/ui';
import { useProfileRecord } from '@/hooks/useProfileRecord';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/providers/ThemeProvider';
import { detectTimezone, normalizeTimezone, timezoneOptions } from '@/utils/timezones';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  Download,
  Globe,
  HardDrive,
  Key,
  Loader2,
  Moon,
  Palette,
  Save,
  Settings2,
  Shield,
  Sun,
  Trash2,
  User,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';

type TabType = 'general' | 'account' | 'appearance' | 'notifications' | 'api' | 'data_storage';

interface NavItem {
  id: TabType;
  label: string;
  icon: React.ElementType;
  description: string;
}

const navItems: NavItem[] = [
  { id: 'general', label: 'General', icon: Settings2, description: 'Language and region settings' },
  {
    id: 'data_storage',
    label: 'Data & Backups',
    icon: HardDrive,
    description: 'Your data, preferences & backups',
  },
  { id: 'account', label: 'Account', icon: User, description: 'Profile and security' },
  { id: 'appearance', label: 'Appearance', icon: Palette, description: 'Theme and display' },
  { id: 'notifications', label: 'Notifications', icon: Bell, description: 'Alerts and updates' },
  { id: 'api', label: 'API Keys', icon: Key, description: 'Developer access' },
];

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.05,
    },
  },
};

const itemVariants = {
  hidden: { opacity: 0, x: -20 },
  visible: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.3, ease: 'easeOut' },
  },
};

const contentVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.4, ease: 'easeOut' },
  },
  exit: {
    opacity: 0,
    y: -20,
    transition: { duration: 0.2 },
  },
};

export default function Settings({ initialTab = 'general' }: { initialTab?: TabType } = {}) {
  const { user } = useAuth();
  // Display name, avatar and timezone derive from the profile record
  // (/api/auth/me) — the same source the Profile page uses. localStorage
  // ('tnf_settings') is only a legacy fallback/mirror, never the primary store.
  const {
    profile,
    displayName: recordDisplayName,
    avatarInitial,
    saveProfile,
  } = useProfileRecord();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<TabType>(initialTab);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [displayName, setDisplayName] = useState(user?.displayName || user?.name || '');
  const displayNameTouched = useRef(false);
  const [email, setEmail] = useState(user?.email || '');
  const [language, setLanguage] = useState('english');
  const [timezone, setTimezone] = useState<string>(() => detectTimezone());
  const timezoneTouched = useRef(false);
  const [fontSize, setFontSize] = useState<'small' | 'medium' | 'large'>('medium');

  // Toggle states for notifications
  const [emailNotif, setEmailNotif] = useState(true);
  const [pushNotif, setPushNotif] = useState(true);
  const [agentNotif, setAgentNotif] = useState(true);
  const [apiAccess, setApiAccess] = useState(true);
  const [autoSave, setAutoSave] = useState(false);

  const applyFontSize = (size: 'small' | 'medium' | 'large') => {
    const scale = size === 'small' ? '0.9375' : size === 'large' ? '1.0625' : '1';
    document.documentElement.style.setProperty('--app-font-scale', scale);
  };

  useEffect(() => {
    const saved = localStorage.getItem('tnf_settings');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setEmailNotif(parsed.emailNotif ?? true);
        setPushNotif(parsed.pushNotif ?? true);
        setAgentNotif(parsed.agentNotif ?? true);
        setApiAccess(parsed.apiAccess ?? true);
        setAutoSave(parsed.autoSave ?? false);
        setLanguage(parsed.language ?? 'english');
        // Legacy localStorage values may be abbreviations ('est', 'pst', ...)
        // or a name saved only locally; both are fallbacks behind the record.
        if (!timezoneTouched.current && parsed.timezone) {
          setTimezone(normalizeTimezone(parsed.timezone));
        }
        if (!displayNameTouched.current && parsed.displayName) {
          setDisplayName(parsed.displayName);
        }
        setFontSize(parsed.fontSize ?? 'medium');
      } catch (e) {
        console.error('Failed to parse settings', e);
      }
    }

    const savedFontSize = localStorage.getItem('tnf_font_size') as
      | 'small'
      | 'medium'
      | 'large'
      | null;
    if (savedFontSize) {
      setFontSize(savedFontSize);
      applyFontSize(savedFontSize);
    }
  }, []);

  useEffect(() => {
    applyFontSize(fontSize);
  }, [fontSize]);

  useEffect(() => {
    if (user?.displayName && !displayName) {
      setDisplayName(user.displayName);
    }
    if (user?.email && !email) {
      setEmail(user.email);
    }
  }, [user?.displayName, user?.email]);

  // The profile record wins over every fallback once it loads (unless the
  // user has already started editing the field).
  useEffect(() => {
    if (profile?.displayName && !displayNameTouched.current) {
      setDisplayName(profile.displayName);
    }
    const recordTimezone = profile?.preferences?.timezone;
    if (typeof recordTimezone === 'string' && recordTimezone && !timezoneTouched.current) {
      setTimezone(normalizeTimezone(recordTimezone));
    }
  }, [profile]);
  const handleExportPreferences = () => {
    try {
      const raw = localStorage.getItem('tnf_settings');
      let preferences: unknown = null;
      if (raw) {
        try {
          preferences = JSON.parse(raw);
        } catch {
          preferences = raw;
        }
      }
      const payload = {
        exportedAt: new Date().toISOString(),
        account: {
          displayName: user?.displayName || displayName || null,
          email: user?.email || email || null,
        },
        preferences,
        fontSize: localStorage.getItem('tnf_font_size'),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'tnf-preferences-export.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success('Preferences downloaded');
    } catch (error) {
      console.error('Failed to export preferences', error);
      toast.error('Could not create the download. Please try again.');
    }
  };

  const handleSave = async () => {
    setSaveError(null);
    setSaveSuccess(false);
    setSaving(true);
    try {
      // Primary write: the profile record (/api/auth/me), so the Profile page,
      // this Settings page and Governance Settings all read the same values.
      // The timezone is stored as a proper IANA name in record preferences.
      await saveProfile({
        displayName: displayName.trim(),
        preferences: { timezone },
      });
      // Mirror for local-only preferences (notifications, font size, ...).
      localStorage.setItem(
        'tnf_settings',
        JSON.stringify({
          displayName: displayName.trim(),
          email: email.trim(),
          emailNotif,
          pushNotif,
          agentNotif,
          apiAccess,
          autoSave,
          language,
          timezone,
          fontSize,
        })
      );
      localStorage.setItem('tnf_font_size', fontSize);
      setSaveSuccess(true);
      toast.success('Settings saved');
    } catch (error) {
      console.error('Failed to save settings', error);
      setSaveError('Failed to persist settings. Please try again.');
      toast.error('Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-5rem)] rounded-2xl bg-gradient-to-br from-slate-900 via-purple-900/80 to-slate-900 relative overflow-hidden">
      {/* Decorative Background Elements */}
      <div className="absolute top-0 left-0 w-full h-full overflow-hidden pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-600/20 rounded-full blur-[120px] animate-pulse" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-purple-600/20 rounded-full blur-[120px] animate-pulse" />
      </div>

      <div className="relative z-10 p-4 max-w-6xl mx-auto">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="mb-8"
        >
          <h1 className="text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-purple-400 to-pink-400 flex items-center gap-3">
            <Settings2 className="w-10 h-10 text-purple-400" />
            Settings
          </h1>
          <p className="text-gray-400 mt-2">
            Configure your workspace preferences and account settings
          </p>
        </motion.div>

        <div className="flex flex-col gap-4">
          {/* Top Navigation Tabs */}
          <motion.div
            variants={containerVariants}
            initial="hidden"
            animate="visible"
            className="w-full"
          >
            <GlassCard>
              <nav className="flex flex-row overflow-x-auto p-2 gap-2 no-scrollbar">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <motion.button
                      key={item.id}
                      variants={itemVariants}
                      onClick={() => setActiveTab(item.id)}
                      className={`min-w-[200px] text-left px-4 py-2 rounded-md flex items-center gap-3 transition-all duration-200 flex-shrink-0 ${
                        activeTab === item.id
                          ? 'bg-gradient-to-r from-purple-500/30 to-blue-500/30 border border-purple-500/30 text-white'
                          : 'hover:bg-white/5 text-gray-400 hover:text-white'
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-md flex items-center justify-center ${
                          activeTab === item.id
                            ? 'bg-gradient-to-br from-purple-500 to-blue-500'
                            : 'bg-white/5'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="flex-1">
                        <p className="font-medium">{item.label}</p>
                        <p className="text-xs text-muted-foreground">{item.description}</p>
                      </div>
                    </motion.button>
                  );
                })}
              </nav>
            </GlassCard>
          </motion.div>

          {/* Content Area */}
          <div className="flex-1">
            <AnimatePresence mode="wait">
              {activeTab === 'general' && (
                <motion.div
                  key="general"
                  variants={contentVariants}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                >
                  <GlassCard
                    icon={Globe}
                    title="General Settings"
                    subtitle="Language, timezone, and preferences"
                    gradient="blue"
                  >
                    <div className="space-y-6 mt-6">
                      <div>
                        <label
                          htmlFor="settings-language"
                          className="block text-sm font-medium text-gray-300 mb-2"
                        >
                          <Globe className="w-4 h-4 inline mr-2" />
                          Language
                        </label>
                        <PremiumSelect
                          id="settings-language"
                          value={language}
                          onChange={(e) => setLanguage(e.target.value)}
                          options={[
                            { value: 'english', label: 'English' },
                            { value: 'spanish', label: 'Spanish' },
                            { value: 'french', label: 'French' },
                            { value: 'german', label: 'German' },
                          ]}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="settings-timezone"
                          className="block text-sm font-medium text-gray-300 mb-2"
                        >
                          <Zap className="w-4 h-4 inline mr-2" />
                          Time Zone
                        </label>
                        <PremiumSelect
                          id="settings-timezone"
                          value={timezone}
                          onChange={(e) => {
                            timezoneTouched.current = true;
                            setTimezone(e.target.value);
                          }}
                          options={timezoneOptions()}
                        />
                      </div>

                      <div className="flex items-center justify-between p-4 bg-black/20 rounded-md border border-white/10">
                        <div>
                          <p className="font-medium text-white">Enable Auto-save</p>
                          <p className="text-sm text-gray-400">
                            Automatically save changes as you make them
                          </p>
                        </div>
                        <ToggleSwitch checked={autoSave} onChange={setAutoSave} />
                      </div>

                      <div className="pt-4">
                        <PremiumButton
                          onClick={handleSave}
                          disabled={saving}
                          icon={saving ? Loader2 : Save}
                          className={saving ? 'animate-pulse' : ''}
                        >
                          {saving ? 'Saving...' : 'Save Changes'}
                        </PremiumButton>
                        {saveError && <p className="text-sm text-red-400 mt-2">{saveError}</p>}
                        {saveSuccess && (
                          <p className="text-sm text-emerald-400 mt-2">Settings saved.</p>
                        )}
                      </div>
                    </div>
                  </GlassCard>
                </motion.div>
              )}

              {activeTab === 'account' && (
                <motion.div
                  key="account"
                  variants={contentVariants}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                >
                  <GlassCard
                    icon={User}
                    title="Account Settings"
                    subtitle="Manage your profile and security"
                    gradient="purple"
                  >
                    <div className="space-y-6 mt-6">
                      {/* Profile Section */}
                      <div className="flex items-center gap-4 p-4 bg-black/20 rounded-md border border-white/10">
                        <div className="w-20 h-20 rounded-md bg-gradient-to-br from-purple-500/30 to-blue-500/30 flex items-center justify-center border border-white/10">
                          <span className="text-2xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-blue-400">
                            {displayName.trim().charAt(0).toUpperCase() || avatarInitial}
                          </span>
                        </div>
                        <div>
                          <p className="text-xl font-semibold text-white">
                            {displayName || recordDisplayName || 'Account'}
                          </p>
                          <p className="text-gray-400">{user?.email || ''}</p>
                          <div className="flex items-center gap-2 mt-2">
                            <span className="px-2 py-1 rounded-full text-xs bg-emerald-500/20 text-emerald-400 border border-emerald-500/20">
                              <Shield className="w-3 h-3 inline mr-1" />
                              Verified
                            </span>
                          </div>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="settings-display-name"
                          className="block text-sm font-medium text-gray-300 mb-2"
                        >
                          Display Name
                        </label>
                        <PremiumInput
                          id="settings-display-name"
                          type="text"
                          value={displayName}
                          onChange={(e) => {
                            displayNameTouched.current = true;
                            setDisplayName(e.target.value);
                          }}
                          placeholder="Enter your display name"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="settings-email"
                          className="block text-sm font-medium text-gray-300 mb-2"
                        >
                          Email Address
                        </label>
                        <PremiumInput
                          id="settings-email"
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="Enter your email"
                        />
                      </div>

                      <div className="flex flex-wrap gap-3 pt-4">
                        <PremiumButton onClick={handleSave} disabled={saving} icon={Save}>
                          {saving ? 'Updating...' : 'Update Profile'}
                        </PremiumButton>
                        <PremiumButton
                          variant="ghost"
                          icon={Trash2}
                          onClick={() => setShowDeleteModal(true)}
                          className="text-red-300 hover:text-red-200 hover:bg-red-500/10"
                        >
                          Delete Account
                        </PremiumButton>
                      </div>
                    </div>
                  </GlassCard>
                </motion.div>
              )}

              {activeTab === 'appearance' && (
                <motion.div
                  key="appearance"
                  variants={contentVariants}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                >
                  <GlassCard
                    icon={Palette}
                    title="Appearance Settings"
                    subtitle="Customize how the platform looks"
                    gradient="orange"
                  >
                    <div className="space-y-6 mt-6">
                      <div>
                        <p className="block text-sm font-medium text-gray-300 mb-4">Theme Mode</p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <motion.button
                            type="button"
                            aria-pressed={theme === 'light'}
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                            onClick={() => setTheme('light')}
                            className={`p-4 rounded-md cursor-pointer transition-all border-2 ${
                              theme === 'light'
                                ? 'border-purple-500 bg-white/10'
                                : 'border-white/10 bg-black/20 hover:bg-white/5'
                            }`}
                          >
                            <div className="flex flex-col items-center gap-3">
                              <div className="w-12 h-12 rounded-md bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center">
                                <Sun className="w-6 h-6 text-white" />
                              </div>
                              <span className="text-white font-medium">Light</span>
                            </div>
                          </motion.button>

                          <motion.button
                            type="button"
                            aria-pressed={theme === 'dark'}
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                            onClick={() => setTheme('dark')}
                            className={`p-4 rounded-md cursor-pointer transition-all border-2 ${
                              theme === 'dark'
                                ? 'border-purple-500 bg-white/10'
                                : 'border-white/10 bg-black/20 hover:bg-white/5'
                            }`}
                          >
                            <div className="flex flex-col items-center gap-3">
                              <div className="w-12 h-12 rounded-md bg-gradient-to-br from-purple-600 to-blue-700 flex items-center justify-center">
                                <Moon className="w-6 h-6 text-white" />
                              </div>
                              <span className="text-white font-medium">Dark</span>
                            </div>
                          </motion.button>

                          <motion.button
                            type="button"
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                            onClick={() => {
                              const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')
                                .matches
                                ? 'dark'
                                : 'light';
                              setTheme(systemTheme);
                            }}
                            className="p-4 rounded-md border-2 border-white/10 bg-black/20 cursor-pointer hover:bg-white/5 transition-all"
                          >
                            <div className="flex flex-col items-center gap-3">
                              <div className="w-12 h-12 rounded-md bg-gradient-to-br from-gray-400 to-gray-600 flex items-center justify-center">
                                <Settings2 className="w-6 h-6 text-white" />
                              </div>
                              <span className="text-white font-medium">System</span>
                            </div>
                          </motion.button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="settings-font-size"
                          className="block text-sm font-medium text-gray-300 mb-2"
                        >
                          Font Size
                        </label>
                        <PremiumSelect
                          id="settings-font-size"
                          value={fontSize}
                          onChange={(e) =>
                            setFontSize(e.target.value as 'small' | 'medium' | 'large')
                          }
                          options={[
                            { value: 'small', label: 'Small' },
                            { value: 'medium', label: 'Medium' },
                            { value: 'large', label: 'Large' },
                          ]}
                        />
                      </div>

                      <div className="pt-4">
                        <PremiumButton onClick={handleSave} disabled={saving} icon={Save}>
                          Save Changes
                        </PremiumButton>
                      </div>
                    </div>
                  </GlassCard>
                </motion.div>
              )}

              {activeTab === 'notifications' && (
                <motion.div
                  key="notifications"
                  variants={contentVariants}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                >
                  <GlassCard
                    icon={Bell}
                    title="Notification Settings"
                    subtitle="Control how you receive alerts"
                    gradient="green"
                  >
                    <div className="space-y-4 mt-6">
                      <div className="flex items-center justify-between p-4 bg-black/20 rounded-md border border-white/10">
                        <div>
                          <p className="font-medium text-white">Email Notifications</p>
                          <p className="text-sm text-gray-400">
                            Receive email notifications for important updates
                          </p>
                        </div>
                        <ToggleSwitch checked={emailNotif} onChange={setEmailNotif} />
                      </div>

                      <div className="flex items-center justify-between p-4 bg-black/20 rounded-md border border-white/10">
                        <div>
                          <p className="font-medium text-white">Push Notifications</p>
                          <p className="text-sm text-gray-400">
                            Receive push notifications in your browser
                          </p>
                        </div>
                        <ToggleSwitch checked={pushNotif} onChange={setPushNotif} />
                      </div>

                      <div className="flex items-center justify-between p-4 bg-black/20 rounded-md border border-white/10">
                        <div>
                          <p className="font-medium text-white">Agent Activity Alerts</p>
                          <p className="text-sm text-gray-400">
                            Get notified when agents complete tasks
                          </p>
                        </div>
                        <ToggleSwitch checked={agentNotif} onChange={setAgentNotif} />
                      </div>

                      <div className="pt-4">
                        <PremiumButton onClick={handleSave} disabled={saving} icon={Save}>
                          Save Changes
                        </PremiumButton>
                      </div>
                    </div>
                  </GlassCard>
                </motion.div>
              )}

              {activeTab === 'api' && (
                <motion.div
                  key="api"
                  variants={contentVariants}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                >
                  <GlassCard
                    icon={Key}
                    title="API Keys"
                    subtitle="Manage your API access and AI configurations"
                    gradient="cyan"
                  >
                    <div className="mt-6">
                      <div className="bg-blue-500/10 border border-blue-500/20 rounded-md p-4 mb-6 flex items-start gap-3">
                        <Shield className="w-5 h-5 text-blue-400 mt-0.5" />
                        <div>
                          <h4 className="font-medium text-blue-400 mb-1">Secure Storage</h4>
                          <p className="text-sm text-gray-400">
                            Your keys are encrypted at rest. We never share them with third parties
                            except the respective providers.
                          </p>
                        </div>
                      </div>

                      <ProviderApiKeyList />
                      <div className="mt-6">
                        <AgentGrantList />
                      </div>

                      <div className="mt-8 pt-6 border-t border-white/10">
                        <h3 className="text-lg font-medium text-white mb-4">Legacy Settings</h3>
                        <div className="flex items-center justify-between p-4 bg-black/20 rounded-md border border-white/10">
                          <div>
                            <p className="font-medium text-white">API Access</p>
                            <p className="text-sm text-gray-400">
                              Enable API access for external applications (Global)
                            </p>
                          </div>
                          <ToggleSwitch checked={apiAccess} onChange={setApiAccess} />
                        </div>
                      </div>
                    </div>
                  </GlassCard>
                </motion.div>
              )}

              {activeTab === 'data_storage' && (
                <motion.div
                  key="data_storage"
                  variants={contentVariants}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                >
                  <GlassCard
                    icon={HardDrive}
                    title="Data & Backups"
                    subtitle="Where your data lives and what you can take with you"
                    gradient="blue"
                  >
                    <div className="space-y-6 mt-6">
                      <div className="p-4 bg-black/20 rounded-md border border-white/10">
                        <p className="font-medium text-white">Your workspace data</p>
                        <p className="text-sm text-gray-400 mt-1">
                          Projects, prompts, and files in your workspace are stored in TNF&apos;s
                          cloud database, tied to your account
                          {user?.email ? ` (${user.email})` : ''}. They are not stored in this
                          browser and are not part of the preferences download below.
                        </p>
                      </div>

                      <div className="p-4 bg-black/20 rounded-md border border-white/10">
                        <p className="font-medium text-white">Preferences stored in this browser</p>
                        <p className="text-sm text-gray-400 mt-1">
                          The settings on the other tabs — language, timezone, notifications,
                          appearance — are saved in this browser&apos;s local storage. You can
                          download a copy of them as JSON.
                        </p>
                        <div className="pt-4">
                          <PremiumButton onClick={handleExportPreferences} icon={Download}>
                            Download my preferences (JSON)
                          </PremiumButton>
                        </div>
                      </div>

                      <div className="p-4 bg-black/20 rounded-md border border-white/10">
                        <p className="font-medium text-white">Server backups</p>
                        <p className="text-sm text-gray-400 mt-1">
                          TNF&apos;s servers are backed up by platform operations. A self-serve
                          backup or snapshot feature for personal accounts is not available yet —
                          when it ships, it will appear on this page. There is nothing to configure
                          here in the meantime.
                        </p>
                      </div>
                    </div>
                  </GlassCard>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {showDeleteModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
        >
          <div className="w-full max-w-md rounded-xl border border-white/15 bg-slate-900 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="delete-account-title" className="text-lg font-bold text-white">
                Request Account Deletion
              </h2>
              <button
                type="button"
                aria-label="Close account deletion dialog"
                onClick={() => setShowDeleteModal(false)}
                className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              Workspace and agent audit logs require administrator confirmation before permanently
              deleting an account. You can submit a verified deletion request through Support.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <PremiumButton variant="ghost" onClick={() => setShowDeleteModal(false)}>
                Cancel
              </PremiumButton>
              <PremiumButton
                variant="danger"
                onClick={() => {
                  setShowDeleteModal(false);
                  navigate('/contact');
                }}
              >
                Continue to Support
              </PremiumButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
