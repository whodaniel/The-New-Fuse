import { Suspense, lazy, useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { isFairtableFeatureEnabled } from './config/featureFlags';
import { LEGACY_REDIRECTS } from './config/legacyRedirects';
// Canonical route -> surface classification. Shared with AppShell so a canvas
// route is declared once and both the layout choice and the shell's padding
// follow from it. See config/surfaceLayout.ts for the incident history.
import { hasOwnLayout as routeHasOwnLayout } from './config/surfaceLayout';
import { useAuth } from './hooks/useAuth';
// Lazy load layouts for code splitting
const SystemStatus = lazy(() => import('./pages/SystemStatus'));
const AppShell = lazy(() => import('./layouts/AppShell').then((m) => ({ default: m.AppShell })));
const PublicLayout = lazy(() => import('./layouts/PublicLayout'));
const FullscreenBrandLayout = lazy(() => import('./layouts/FullscreenBrandLayout'));

// Core components (keep loaded)
import AuthHandoffPage from './pages/auth/AuthHandoff';
import LoginPage from './pages/auth/Login';
import RegisterPage from './pages/auth/Register';
import TestPage from './pages/Test';

// Lazy load pages for code splitting
const DocsPage = lazy(() => import('./pages/Docs'));

import { AgentTruthLayer } from './components/AgentTruthLayer';
import RequireMembership, { MemberTier } from './components/auth/RequireMembership';
import RequirePermission from './components/auth/RequirePermission';
import ErrorBoundary from './components/ErrorBoundary';
import RequireAuth from './components/RequireAuth';

// Lazy load heavy components for better performance
const WorkspaceAnalytics = lazy(() => import('./pages/workspace/WorkspaceAnalytics'));
const WorkspaceSettings = lazy(() => import('./pages/workspace/Settings'));
const ComponentsShowcase = lazy(() => import('./pages/ComponentsShowcase'));
const TimelineDemo = lazy(() => import('./pages/timeline-demo'));
const GraphDemo = lazy(() =>
  import('./pages/graph-demo').then((module) => ({ default: module.GraphDemo }))
);
const TasksPage = lazy(() => import('./pages/Tasks/TasksPage'));
const DurableCompute = lazy(() => import('./pages/DurableCompute'));
const DurableTasksPage = lazy(() => import('./pages/durable-tasks/DurableTasksPage'));
const RunsPage = lazy(() => import('./pages/durable-tasks/RunsPage'));
const RunDetailPage = lazy(() => import('./pages/durable-tasks/RunDetailPage'));
const SchedulesPage = lazy(() => import('./pages/durable-tasks/SchedulesPage'));
const GoogleEcosystemHub = lazy(() => import('./pages/GoogleEcosystemHub'));
const TruthAttributionPage = lazy(() => import('./pages/TruthAttributionPage'));
const AgencyDashboard = lazy(() => import('./pages/Agency/AgencyDashboard'));

const AgencyOnboarding = lazy(() => import('./pages/Agency/AgencyOnboarding'));
const MCPHub = lazy(() => import('./pages/mcp/MCPHub'));
const A2AControl = lazy(() => import('./pages/A2AControl'));
const ExecutionConsole = lazy(() => import('./pages/workflow-pages/ExecutionConsole'));
const AgentIdentity = lazy(() => import('./pages/Agents/AgentIdentity'));
const ConcordanceViewerPage = lazy(() => import('./pages/ConcordanceViewer'));
const LLMRankingsDashboard = lazy(() => import('./pages/LLMRankingsDashboard'));
const CommandCore = lazy(() => import('./pages/CommandCore'));
const SystemHealth = lazy(() => import('./pages/Admin/SystemHealth'));
const PlatformParityDashboard = lazy(() => import('./pages/Parity/PlatformParityDashboard'));
const PlatformHub = lazy(() => import('./pages/PlatformHub'));
const SpacesOverview = lazy(() => import('./pages/Spaces/SpacesOverview'));
const AgentsPage = lazy(() => import('./pages/AgentsRevolution')); // REVOLUTIONARY NEW DESIGN
const AgentDetail = lazy(() => import('./pages/Agents/Detail'));
const Workflows = lazy(() => import('./pages/Workflows.tsx'));
const WorkflowBuilder = lazy(() => import('./pages/workflow-pages/Builder'));
const Analytics = lazy(() => import('./pages/dashboard/AnalyticsWrapper'));
const Dashboard = lazy(() => import('./pages/dashboard/TNFConsoleDashboard'));
const LiveOpsPage = lazy(() => import('./pages/dashboard/LiveOpsPage'));
const ComputerUsePage = lazy(() => import('./pages/ComputerUsePage'));
const WatchTogetherPage = lazy(() => import('./pages/WatchTogetherPage'));
const Settings = lazy(() => import('./pages/settings/index'));
const SettingsGeneral = lazy(() => import('./pages/settings/General'));
const SettingsAppearance = lazy(() => import('./pages/settings/Appearance'));
const SettingsSecurity = lazy(() => import('./pages/settings/Security'));
const SettingsAPI = lazy(() => import('./pages/settings/API'));
const SettingsCredentials = lazy(() => import('./pages/settings/Credentials'));
const WorkspaceOverview = lazy(() => import('./pages/workspace/Overview'));
const ProjectView = lazy(() => import('./pages/Projects/ProjectView'));
const ProjectDetail = lazy(() => import('./pages/Projects/ProjectDetail'));
const WorkspaceMembers = lazy(() => import('./pages/workspace/Members'));
const NFTMarketplacePage = lazy(() => import('./pages/Agents/NFTMarketplacePage'));
const RevenueDashboardPage = lazy(() => import('./pages/Agents/RevenueDashboardPage'));
const PfpStudioPage = lazy(() => import('./pages/Agents/PfpStudio'));
const PfpPromptCatalogPage = lazy(() => import('./pages/Agents/PfpPromptCatalog'));
const CatalogProfilePage = lazy(() => import('./pages/Agents/CatalogProfile'));

// Resources pages
const ResourcesDashboard = lazy(() => import('./pages/Resources/ResourcesDashboard'));
const FilesWorkspacePage = lazy(() => import('./pages/Files/FilesWorkspace'));
const DatasetsWorkbenchPage = lazy(() => import('./pages/Datasets/DatasetsWorkbench'));
const HostingControlCenterPage = lazy(() => import('./pages/Hosting/HostingControlCenter'));
const MarketplaceDashboard = lazy(() => import('./pages/Marketplace'));
const MarketplacePublicPage = lazy(() => import('./pages/Marketplace/MarketplacePublicPage'));

const VirtualLibrary = lazy(() => import('./pages/VirtualLibrary/VirtualLibraryPage'));

// Performance loading component
const LoadingFallback = ({ name }: { name: string }) => (
  <div className="flex items-center justify-center min-h-[400px]">
    <div className="text-center">
      <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
      <p className="text-gray-600">Loading {name}...</p>
    </div>
  </div>
);

// Additional real components
import AllPages from './pages/AllPages';
import BuildInfoPage from './pages/BuildInfo';
import DebugPageComponent from './pages/Debug';
import DebugRoutingComponent from './pages/DebugRouting';

// Suggestions components
const SuggestionsPage = lazy(() => import('./pages/Suggestions'));
const NewSuggestionPage = lazy(() => import('./pages/Suggestions/New'));
const SuggestionDetailPage = lazy(() => import('./pages/Suggestions/Detail'));

// Goals components
const GoalsPage = lazy(() => import('./pages/Goals'));
const GoalDetailPage = lazy(() => import('./pages/Goals/Detail'));

// Plans components
const PlansPage = lazy(() => import('./pages/Plans'));
const PlanDetailPage = lazy(() => import('./pages/Plans/Detail'));

// Timeline components
const TimelinePage = lazy(() => import('./pages/Timeline'));

// Additional Admin components
const AdminUserManagement = lazy(() => import('./pages/Admin/UserManagement'));
const AdminFeatureFlags = lazy(() => import('./pages/Admin/FeatureFlags'));
const AdminPortManagement = lazy(() => import('./pages/Admin/PortManagement'));

// Comprehensive Admin Pages (Full-featured versions for SUPER_ADMIN)
const ComprehensiveAdminDashboard = lazy(() => import('./pages/Admin/ComprehensiveAdminDashboard'));
const UserManagementFull = lazy(() => import('./pages/Admin/UserManagementFull'));
const SystemMetricsDashboard = lazy(() => import('./pages/Admin/SystemMetricsDashboard'));
const AgentManagementFull = lazy(() => import('./pages/Admin/AgentManagementFull'));
const DatabaseAdminPanel = lazy(() => import('./pages/Admin/DatabaseAdminPanel'));
const APIAnalyticsFull = lazy(() => import('./pages/Admin/APIAnalyticsFull'));
const FinOpsDashboard = lazy(() => import('./pages/Admin/FinOpsDashboard'));
const ConfigurationManagement = lazy(() => import('./pages/Admin/ConfigurationManagement'));
const AuditLogViewer = lazy(() => import('./pages/Admin/AuditLogViewer'));
const BackupRestore = lazy(() => import('./pages/Admin/BackupRestore'));
const HarnessCredentials = lazy(() => import('./pages/Admin/HarnessCredentials'));
const SuperAdminControlPanel = lazy(() => import('./pages/Admin/SuperAdminControlPanel'));
const DynamicUISynthesizer = lazy(() => import('./pages/DynamicUISynthesizer'));
const AIModelObservatoryPage = lazy(() => import('./pages/AIModelObservatory'));

// Unified / scheduler surfaces
const ScheduleBuilderPage = lazy(() =>
  import('./components/Scheduler/ScheduleBuilder').then((m) => ({ default: m.ScheduleBuilder }))
);

// Auth components
const AuthIndexPage = lazy(() => import('./pages/auth'));
const LogoutPage = lazy(() => import('./pages/auth/Logout'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPassword'));
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPassword'));
const SSOPage = lazy(() => import('./pages/auth/SSO'));
const GoogleCallbackPage = lazy(() => import('./pages/auth/GoogleCallback'));
const OAuthCallbackPage = lazy(() => import('./pages/auth/OAuthCallback'));

// Landing components archived to static HTML - These routes now redirect or are handled by static hosting
const BrandIdentityPage = lazy(() => import('./pages/BrandIdentity'));

const AboutPage = lazy(() => import('./pages/About'));

const BlogPage = lazy(() => import('./pages/Blog'));
const ConnectExtensionPage = lazy(() => import('./pages/ConnectExtension'));
const Pricing = lazy(() => import('./pages/Pricing'));
const Features = lazy(() => import('./pages/Features'));
const MasterGraphPage = lazy(() => import('./pages/MasterGraph'));
const VisualizationSurfaceViewerPage = lazy(() => import('./pages/VisualizationSurfaceViewer'));
const TerminalGraphPage = lazy(() => import('./pages/TerminalGraph'));
// The Master Clock / cron-ring / telemetry engine. It was fully written but
// unreachable: `/visualizations` hard-redirected to concordance and nothing
// else mapped here, so the whole surface was dead code. Revived at
// /visualizations/telemetry (aliased from /telemetry).
const VisualizationsPage = lazy(() => import('./pages/Visualizations'));
const TerminalMirrorPage = lazy(() => import('./pages/TerminalMirrorPage'));
const CodebaseMapPage = lazy(() => import('./pages/CodebaseMap'));

// AI Agent Onboarding - Critical for autonomous agent self-registration
const AIAgentOnboardingPage = lazy(() =>
  import('./components/onboarding/AIAgentOnboarding').then((module) => ({
    default: ({ onComplete = () => {} }: { onComplete?: (data: unknown) => void }) => (
      <module.AIAgentOnboarding onComplete={onComplete} />
    ),
  }))
);

// Agent Self-Registration Page - For both humans and AI agents to onboard
const AgentOnboardPage = lazy(() => import('./pages/Agents/Onboard'));
// Agent Portal - temporal AGENT-account self-service surface
const AgentPortalPage = lazy(() => import('./pages/Agents/Portal'));

// Workspace components

// Task components
const TaskDetailPage = lazy(() => import('./pages/Tasks/Detail'));
const TaskEditPage = lazy(() => import('./pages/Tasks/Edit'));
const NewTaskPage = lazy(() => import('./pages/Tasks/New'));

// Additional pages
const UnauthorizedPage = lazy(() => import('./pages/Unauthorized'));
const AIAgentRegistration = lazy(() => import('./pages/AIAgentPortal'));
const FrontendShowcasePage = lazy(() => import('./pages/FrontendShowcase'));
const SimpleTestPage = lazy(() => import('./pages/SimpleTest'));

// Chat pages — single hub; legacy chat URLs redirect into ?mode=
const ChatPage = lazy(() => import('./pages/chat/ChatHub'));

// Legal pages
const PrivacyPolicyPage = lazy(() => import('./pages/legal/PrivacyPolicy'));
const TermsOfServicePage = lazy(() => import('./pages/legal/TermsOfService'));

// Workspace pages

// Additional component pages

// Workflow detail pages (enhanced builder folded into /workflows/builder)
const WorkflowDetailPage = lazy(() => import('./pages/workflow-pages/Detail'));
const WorkflowExecutionPage = lazy(() => import('./pages/workflow-pages/Execution'));
const WorkflowTemplatesPage = lazy(() => import('./pages/workflow-pages/Templates'));

// AI Agent Orchestration Pattern Studio (packet K) — a Forge surface.
const PatternsPage = lazy(() => import('./pages/Patterns'));

// Preview pages
const OnboardingPreviewPage = lazy(() => import('./pages/preview/OnboardingPreview'));
const CommunityHubPage = lazy(() => import('./pages/Community/CommunityHub'));
const SupportPage = lazy(() => import('./pages/Support'));
const MembershipPage = lazy(() => import('./pages/Membership'));
const OnboardingFlowPage = lazy(() => import('./pages/OnboardingFlow'));

// Remaining specialized settings routes
const AdminAgentSkillsPage = lazy(() => import('./pages/Admin/Agents/skills'));

// Web Search Selection component
const WebSearchSelection = lazy(() => import('./pages/Admin/Agents/WebSearchSelection'));

// Additional missing routes from audit
const AdminSettings = lazy(() => import('./pages/Admin/AdminSettings'));
const WorkspaceManagement = lazy(() => import('./pages/Admin/WorkspaceManagement'));
const AgentDashboard = lazy(() => import('./pages/dashboard/AgentDashboard'));
const LayoutExamples = lazy(() => import('./pages/Layout/LayoutExamples'));
const NotFound = lazy(() => import('./pages/NotFound'));
const UserProfilePage = lazy(() => import('./components/profile/UserProfilePage'));

// Live View - Real-time AI browser activity viewer
const LiveViewPage = lazy(() => import('./pages/LiveView'));

// Restored Critical Components from Orphan Audit
const FairtableDashboard = lazy(() => import('./pages/fairtable/FairtableDashboard'));
const GamesHub = lazy(() => import('./pages/GamesHub'));
const AgentTemplatesBrowser = lazy(() => import('./pages/Resources/AgentTemplatesBrowser'));
const SkillsBrowser = lazy(() => import('./pages/Resources/SkillsBrowser'));
const WorkflowBrowser = lazy(() => import('./pages/Resources/WorkflowBrowser'));

// Remaining Reconstructed Components
const TasksCalendar = lazy(() => import('./pages/Tasks/Calendar'));
const CreateAgent = lazy(() => import('./pages/dashboard/CreateAgent'));
const BillingPage = lazy(() => import('./pages/Billing'));
const AdminLayoutConfigurator = lazy(() => import('./pages/Admin/AdminLayoutConfigurator'));
const LandingPage = lazy(() => import('./pages/Landing'));

// Archived or redundant components removed to resolve duplicates

// Orphan audit router - reachable via specific debug paths

// Redirect component to navigate to static landing page sections
// On the landing domain (thenewfuse.com), hash-fragment targets (/#pricing, /#features)
// are on the static landing page — just scroll there, don't trigger a full reload.
// On app subdomain, redirect cross-domain to the landing site.
const RedirectToStatic = ({ to }: { to: string }) => {
  if (typeof window !== 'undefined') {
    const isLandingHost = getIsLandingHost();
    const isAppHost = getIsAppHost();
    const target = to.startsWith('/') ? to : '/' + to;

    // Hash-fragment routes on app subdomain → redirect to landing domain
    if (target.startsWith('/#') && isAppHost) {
      window.location.href = `https://thenewfuse.com${target}`;
      return null;
    }

    // On the landing domain with a hash fragment — just scroll, no reload
    if (isLandingHost && target.startsWith('/#')) {
      const hash = target.slice(2); // remove '/#'
      const el = document.getElementById(hash);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
      } else {
        // Element not yet in DOM (static HTML may not have it yet), navigate
        window.location.hash = hash;
      }
      return null;
    }

    // On landing domain with a non-hash path — don't hard-reload the same origin
    // as that causes the React loop (index.html → React → RedirectToStatic → reload)
    if (isLandingHost && target === '/') {
      // Already on the landing page root — just scroll to top
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return null;
    }

    // General case: full navigation
    if (window.location.href !== window.location.origin + target) {
      window.location.href = window.location.origin + target;
    }
  }
  return null;
};

interface ComprehensiveRouterProps {
  isApp?: boolean;
}

// Helper to detect if we are on an app host (app.thenewfuse.com, localhost, etc.)
// NOTE: thenewfuse.com and www.thenewfuse.com are LANDING PAGE hosts, NOT app hosts.
// The app lives at app.thenewfuse.com — mixing them caused redirect loops.
const getIsAppHost = () => {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return (
    host === 'app.thenewfuse.com' ||
    host.startsWith('app.') ||
    host.includes('localhost') ||
    host.includes('pages.dev')
  );
};

// Helper to detect if we are on the marketing landing domain
const getIsLandingHost = () => {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'thenewfuse.com' || host === 'www.thenewfuse.com';
};

const MarketplaceRootRoute = () => {
  const { isAuthenticated, isLoading } = useAuth();

  if (typeof window === 'undefined') {
    return <div className="p-8">Loading...</div>;
  }

  const host = window.location.hostname;
  const isMarketplaceHost = host === 'marketplace.thenewfuse.com';
  const isAppHost = getIsAppHost();
  const isLandingHost = getIsLandingHost();

  if (isMarketplaceHost) {
    return (
      <Suspense fallback={<LoadingFallback name="Marketplace" />}>
        <MarketplacePublicPage />
      </Suspense>
    );
  }

  if (isAppHost) {
    if (isLoading) {
      return <LoadingFallback name="Layout" />;
    }
    if (isAuthenticated) {
      return <Navigate to="/dashboard" replace />;
    }
    return (
      <Suspense fallback={<LoadingFallback name="Landing" />}>
        <LandingPage />
      </Suspense>
    );
  }

  // On the landing domain (thenewfuse.com/www.thenewfuse.com), the root path
  // should show the static landing page — do NOT redirect to /dashboard.
  // The static index.html already renders the landing page; if React loaded,
  // just render nothing so the static HTML remains visible.
  if (isLandingHost) {
    return null;
  }

  // On /landing, don't redirect back to / (to break Cloudflare 308 loops)
  if (window.location.pathname === '/landing') {
    return null;
  }

  // Unknown hosts: redirect to the canonical landing page
  if (!host.includes('localhost')) {
    window.location.href = 'https://thenewfuse.com/';
    return null;
  }

  return <RedirectToStatic to="/" />;
};
const RequireMemberAccess = ({
  children,
  tiers,
}: {
  children: ReactNode;
  tiers?: MemberTier[];
}) => (
  <RequireAuth>
    <RequireMembership allowedTiers={tiers}>{children}</RequireMembership>
  </RequireAuth>
);

// Route surfaces the AGENT temporally-registered identity may access. Everything
// else keeps the default (AGENT excluded) and bounces agents to the portal.
const AGENT_ALLOWED_TIERS: MemberTier[] = ['AGENT', 'STARTER', 'PRO', 'ENTERPRISE'];

const WorkspaceScopedOverviewRedirect = () => {
  const { workspaceId } = useParams<{ workspaceId: string }>();

  if (!workspaceId || workspaceId.trim().length === 0) {
    return <Navigate to="/workspace/overview" replace />;
  }

  return <Navigate to={`/workspace/${workspaceId}/overview`} replace />;
};

// Remove the old ComprehensiveNavigation component and replace with SmartNavigation
// M5 (audit site-audit-2026-09-08): route -> document.title resolution.
// Exported for direct unit verification. Returns null for unmapped routes so
// static shells and landing pages keep their own titles.
export const resolveRouteTitle = (pathname: string): string | null => {
  const routeTitles: Record<string, string> = {
    // Core Routes
    '/dashboard': 'Dashboard · The New Fuse',
    '/dashboard/live-ops': 'Live Operations · The New Fuse',
    '/live': 'Live Operations · The New Fuse',
    '/dashboard/agents': 'Agent Dashboard · The New Fuse',
    '/dashboard/agents/new': 'Create Agent · The New Fuse',
    '/dashboard/analytics': 'Dashboard Analytics · The New Fuse',
    '/dashboard/files': 'Files · The New Fuse',
    '/dashboard/datasets': 'Datasets · The New Fuse',
    '/chat': 'Chat Hub · The New Fuse',
    '/chat-page': 'Chat · The New Fuse',
    '/chats': 'Chats · The New Fuse',
    '/workspace/overview': 'Workspace Overview · The New Fuse',
    '/workspace/members': 'Workspace Members · The New Fuse',
    '/workspace/analytics': 'Workspace Analytics · The New Fuse',
    '/workspace/settings': 'Workspace Settings · The New Fuse',
    '/workspace/projects': 'Projects & Threads · The New Fuse',
    '/tasks': 'Tasks · The New Fuse',
    '/tasks/new': 'New Task · The New Fuse',

    // Operations Routes
    '/command-center': 'Fleet Control · The New Fuse',
    '/admin': 'Admin Console · The New Fuse',
    '/admin/users': 'User Management · The New Fuse',
    '/admin/workspaces': 'Workspace Management · The New Fuse',
    '/admin/agent-management': 'Agent Management · The New Fuse',
    '/admin/system-health': 'System Health · The New Fuse',
    '/admin/finops': 'Cost & FinOps · The New Fuse',
    '/admin/audit-logs': 'Audit Logs · The New Fuse',
    '/admin/configuration': 'System Configuration · The New Fuse',
    '/admin/feature-flags': 'Feature Flags · The New Fuse',
    '/admin/marketplace': 'Admin Marketplace · The New Fuse',
    '/admin/agents/skills': 'Agent Skills · The New Fuse',
    '/settings': 'Settings · The New Fuse',
    '/settings/appearance': 'Appearance · The New Fuse',
    '/settings/security': 'Security · The New Fuse',
    '/settings/api': 'API Keys · The New Fuse',
    '/settings/credentials': 'Credentials · The New Fuse',
    '/user/profile': 'User Profile · The New Fuse',
    '/billing': 'Billing · The New Fuse',

    // Build & Ecosystem Routes
    '/agents': 'Agent Fleet · The New Fuse',
    '/agents/new': 'Create New Agent · The New Fuse',
    '/agents/create': 'Create Agent · The New Fuse',
    '/agents/portal': 'Agent Portal · The New Fuse',
    '/agents/onboard': 'Agent Onboarding · The New Fuse',
    '/agents/pfp-studio': 'PFP Studio · The New Fuse',
    '/agents/pfp-prompts': 'PFP Catalog · The New Fuse',
    '/computer-use': 'Computer Use · The New Fuse',
    '/workflows': 'Workflows · The New Fuse',
    '/workflows/builder': 'Workflow Builder · The New Fuse',
    '/workflows/executions': 'Workflow Executions · The New Fuse',
    '/workflows/templates': 'Workflow Templates · The New Fuse',
    '/automations': 'Automations · The New Fuse',
    '/durable-tasks': 'Durable Tasks · The New Fuse',
    '/runs': 'Cloud Runs · The New Fuse',
    '/schedules': 'Schedules · The New Fuse',
    '/patterns': 'Pattern Studio · The New Fuse',
    '/marketplace': 'Marketplace · The New Fuse',
    '/games': 'Games & Arena · The New Fuse',
    '/arena': 'Games & Arena · The New Fuse',
    '/mcp-hub': 'MCP Hub · The New Fuse',
    '/mcp': 'MCP Hub · The New Fuse',

    // Advanced Routes
    '/live-view': 'LiveView · The New Fuse',
    '/timeline': 'Timeline · The New Fuse',
    '/analytics': 'Analytics · The New Fuse',
    '/platform': 'Personal Intel · The New Fuse',
    '/visualizations/concordance': 'Concordance Viewer · The New Fuse',
    '/visualizations/telemetry': 'Fleet Telemetry · The New Fuse',
    '/visualizations/master-graph': 'Master Graph · The New Fuse',
    '/debug': 'Debug Console · The New Fuse',
    '/build-info': 'Build Information · The New Fuse',
    '/docs': 'Documentation · The New Fuse',

    // Additional Routes
    '/llm-rankings': 'LLM Rankings · The New Fuse',
    '/platform-parity': 'Platform Parity · The New Fuse',
    '/a2a-control': 'A2A Control · The New Fuse',
    '/dynamic-ui': 'Dynamic UI Synthesizer · The New Fuse',
    '/spaces': 'Spaces · The New Fuse',
    '/hosting': 'Hosting Control · The New Fuse',
    '/resources': 'Resources · The New Fuse',
    '/fairtable': 'Fairtable · The New Fuse',
    '/3d-library': '3D Library · The New Fuse',
    '/suggestions': 'Feedback · The New Fuse',
    '/goals': 'Goals · The New Fuse',
    '/plans': 'Plans · The New Fuse',
    '/community': 'Community Hub · The New Fuse',
    '/membership': 'Membership · The New Fuse',
    '/agency/dashboard': 'Agency Dashboard · The New Fuse',

    // Auth Routes
    '/login': 'Sign In · The New Fuse',
    '/register': 'Sign Up · The New Fuse',
    '/auth/forgot-password': 'Forgot Password · The New Fuse',
    '/auth/reset-password': 'Reset Password · The New Fuse',

    // Public Routes
    '/': 'Home · The New Fuse',
    '/landing': 'Landing · The New Fuse',
    '/pricing': 'Pricing · The New Fuse',
    '/features': 'Features · The New Fuse',
    '/about': 'About · The New Fuse',
    '/brand': 'Brand Identity · The New Fuse',
    '/blog': 'Blog · The New Fuse',
    '/contact': 'Contact Support · The New Fuse',
    '/support': 'Support · The New Fuse',
    '/onboarding': 'Onboarding · The New Fuse',
    '/onboarding/ai-agent': 'AI Agent Onboarding · The New Fuse',

    // Support & Legal
    '/unauthorized': 'Access Denied · The New Fuse',
    '/404': 'Page Not Found · The New Fuse',
    '/legal/privacy': 'Privacy Policy · The New Fuse',
    '/legal/terms': 'Terms of Service · The New Fuse',

    // Misc
    '/channels': 'Channels · The New Fuse',
    '/bookmarks': 'Spaces · The New Fuse',
    '/datasets': 'Datasets · The New Fuse',
    '/ai-agents': 'AI Agents · The New Fuse',
    '/system-status': 'System Status · The New Fuse',
  };
  const match = Object.keys(routeTitles)
    .sort((a, b) => b.length - a.length)
    .find((p) => pathname === p || pathname.startsWith(p + '/'));
  return match ? routeTitles[match] : null;
};

export default function ComprehensiveRouter({ isApp: _isApp = false }: ComprehensiveRouterProps) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  // M5 (audit site-audit-2026-09-08): per-route document titles. Longest-prefix
  // match on exact path or subpath; unmapped routes keep the shell's <title>.
  useEffect(() => {
    const title = resolveRouteTitle(location.pathname);
    if (title) document.title = title;
  }, [location.pathname]);
  const fairtableFeatureEnabled = isFairtableFeatureEnabled();
  const isAppHost = getIsAppHost();
  const isPublicRoute =
    [
      '/',
      '/login',
      '/register',
      '/landing',
      '/home',
      '/pricing',
      '/features',
      '/docs',
      '/contact',
      '/brand',
      '/blog',
      '/marketplace',
      '/visualizations',
      '/visualizations/master-graph',
      '/visualizations/surface',
      '/visualizations/terminals',
      '/visualizations/concordance',
      '/status',
      '/system-status',
      '/terminals',
      '/product-map',
      '/codebase-map',
      '/capabilities',
      '/design-system',
      '/app.html',
    ].includes(location.pathname) ||
    location.pathname.startsWith('/debug/orphans') ||
    location.pathname.startsWith('/auth') ||
    location.pathname.startsWith('/legal') ||
    location.pathname.startsWith('/onboarding') ||
    location.pathname === '/404';

  // Routes that own their whole viewport (canvas/node tools). Sourced from the
  // shared contract so AppShell's padding rule cannot drift from this one.
  const hasOwnLayout = routeHasOwnLayout(location.pathname);

  // PremiumLayout accepts children (and falls back to Outlet). AppShell only
  // renders <Outlet />, so using it as the default dropped page content when
  // ComprehensiveRouter passes <Routes> as children — shell-only chrome.
  let Layout: React.ComponentType<any> = AppShell;
  if (hasOwnLayout) {
    // Canvas surfaces must never be wrapped in AppShell chrome — not while
    // signed out, and NOT while signed in either. The previous check was
    // `hasOwnLayout && !isAuthenticated`, so an authenticated user opening
    // /workflows/builder, /3d-library or /visualizations/master-graph got the
    // sidebar + topbar stacked on top of the canvas: the routing trap reported
    // in docs/protocols/reports/frontend_layout_map.md.
    Layout = FullscreenBrandLayout;
  } else if (isPublicRoute && isLoading) {
    // Bootstrap in flight: commit to no chrome yet. A signed-in visitor on a
    // public-listed surface must never flash the signed-out shell while the
    // session resolves (site audit 2026-09-08, A4).
    Layout = ({ children }) => <>{children}</>;
  } else if (
    isPublicRoute &&
    !isAuthenticated &&
    !location.pathname.startsWith('/auth') &&
    !location.pathname.startsWith('/onboarding') &&
    !location.pathname.startsWith('/debug/orphans') &&
    !['/404', '/login', '/register'].includes(location.pathname)
  ) {
    Layout = PublicLayout;
  } else if (isPublicRoute && !isAuthenticated) {
    // Auth, onboarding and 404 carry their own brand mark inline.
    Layout = ({ children }) => <>{children}</>;
  }

  return (
    <div>
      <AgentTruthLayer pathname={location.pathname} isAppHost={isAppHost} />

      <Suspense fallback={<LoadingFallback name="Layout" />}>
        <Layout>
          <Suspense fallback={<LoadingFallback name="Page" />}>
            <Routes>
              {/* Core Routes - Root switches based on hostname (marketplace vs main landing) */}
              <Route path="/" element={<MarketplaceRootRoute />} />
              <Route path="/landing" element={<MarketplaceRootRoute />} />
              <Route path="/home" element={<Navigate to="/" replace />} />
              <Route path="/app" element={<Navigate to="/dashboard" replace />} />
              {LEGACY_REDIRECTS.map((redirect) => (
                <Route
                  key={`legacy-redirect:${redirect.from}`}
                  path={redirect.from}
                  element={<Navigate to={redirect.to} replace />}
                />
              ))}

              <Route path="/pricing" element={<Pricing />} />
              <Route path="/features" element={<Features />} />
              <Route path="/docs" element={<DocsPage />} />
              <Route
                path="/dashboard"
                element={
                  <RequireMemberAccess>
                    <Dashboard />
                  </RequireMemberAccess>
                }
              />
              <Route path="/mission" element={<Navigate to="/dashboard" replace />} />
              <Route
                path="/dashboard/live-ops"
                element={
                  <RequireMemberAccess>
                    <LiveOpsPage />
                  </RequireMemberAccess>
                }
              />
              <Route path="/live" element={<LiveOpsPage forceLayer="L0" />} />
              <Route
                path="/google-hub"
                element={
                  <RequireMemberAccess>
                    <GoogleEcosystemHub />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/truth-attribution"
                element={
                  <RequireMemberAccess>
                    <TruthAttributionPage />
                  </RequireMemberAccess>
                }
              />

              <Route
                path="/computer-use"
                element={
                  <RequireMemberAccess>
                    <ComputerUsePage />
                  </RequireMemberAccess>
                }
              />
              <Route path="/browser" element={<Navigate to="/computer-use" replace />} />
              <Route
                path="/watch-together"
                element={
                  <RequireMemberAccess>
                    <WatchTogetherPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/dashboard/command-center"
                element={<Navigate to="/command-center" replace />}
              />
              <Route
                path="/dashboard/unified-chat"
                element={<Navigate to="/chat?mode=unified" replace />}
              />
              <Route
                path="/dashboard/schedule"
                element={
                  <RequireMemberAccess>
                    <ScheduleBuilderPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/google-hub"
                element={<Navigate to="/platform?source=google_ai" replace />}
              />
              <Route
                path="/dashboard/google-hub"
                element={<Navigate to="/platform?source=google_ai" replace />}
              />
              <Route
                path="/dynamic-ui"
                element={
                  <RequireMemberAccess>
                    <DynamicUISynthesizer />
                  </RequireMemberAccess>
                }
              />
              <Route path="/dashboard/dynamic-ui" element={<Navigate to="/dynamic-ui" replace />} />
              <Route path="/dashboard/launchpad" element={<Navigate to="/dashboard" replace />} />
              <Route
                path="/dashboard/files"
                element={
                  <RequireMemberAccess>
                    <FilesWorkspacePage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/dashboard/datasets"
                element={
                  <RequireMemberAccess>
                    <DatasetsWorkbenchPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/dashboard/overview"
                element={
                  <RequireMemberAccess>
                    <Dashboard />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/dashboard/architecture"
                element={
                  <RequireMemberAccess>
                    <Dashboard />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/dashboard/observability"
                element={
                  <RequireMemberAccess>
                    <Dashboard />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/dashboard/logs"
                element={
                  <RequireMemberAccess>
                    <Navigate to="/dashboard/audit" replace />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/dashboard/audit"
                element={
                  <RequireMemberAccess>
                    <Dashboard />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/dashboard/fairtable"
                element={
                  <RequireMemberAccess>
                    {fairtableFeatureEnabled ? (
                      <FairtableDashboard />
                    ) : (
                      <Navigate to="/dashboard" replace />
                    )}
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/fairtable"
                element={
                  <RequireAuth>
                    {fairtableFeatureEnabled ? (
                      <FairtableDashboard />
                    ) : (
                      <Navigate to="/dashboard" replace />
                    )}
                  </RequireAuth>
                }
              />
              <Route
                path="/fairtable/:viewType"
                element={
                  <RequireAuth>
                    {fairtableFeatureEnabled ? (
                      <FairtableDashboard />
                    ) : (
                      <Navigate to="/dashboard" replace />
                    )}
                  </RequireAuth>
                }
              />
              <Route
                path="/dashboard/calendar"
                element={
                  <RequireMemberAccess>
                    <TasksCalendar />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/resources/templates"
                element={
                  <RequireMemberAccess>
                    <AgentTemplatesBrowser />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/resources/skills"
                element={
                  <RequireMemberAccess>
                    <SkillsBrowser />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/resources/workflows"
                element={
                  <RequireMemberAccess>
                    <WorkflowBrowser />
                  </RequireMemberAccess>
                }
              />
              <Route path="/agents/create" element={<Navigate to="/agents/new" replace />} />
              <Route path="/hub" element={<Navigate to="/dashboard" replace />} />

              {/* Public Marketplace */}
              <Route path="/marketplace" element={<MarketplacePublicPage />} />
              <Route
                path="/games"
                element={
                  <RequireMemberAccess>
                    <GamesHub />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/arena"
                element={
                  <RequireMemberAccess>
                    <GamesHub />
                  </RequireMemberAccess>
                }
              />
              <Route path="/product-map" element={<Navigate to="/marketplace" replace />} />
              <Route path="/capabilities" element={<Navigate to="/marketplace" replace />} />
              <Route path="/platform" element={<PlatformHub />} />

              {/* Admin Marketplace Console */}
              <Route
                path="/admin/marketplace"
                element={
                  <RequireAuth>
                    <RequirePermission roles={['SUPER_ADMIN']}>
                      <MarketplaceDashboard />
                    </RequirePermission>
                  </RequireAuth>
                }
              />

              {/* Resources Marketplace */}
              <Route
                path="/resources"
                element={
                  <RequireMemberAccess>
                    <ResourcesDashboard />
                  </RequireMemberAccess>
                }
              />

              <Route
                path="/multi-agent-chat"
                element={<Navigate to="/chat?mode=multi" replace />}
              />
              <Route path="/ai-portal" element={<Navigate to="/agents" replace />} />
              <Route
                path="/ai-portal/pfp-studio"
                element={<Navigate to="/agents/pfp-studio" replace />}
              />
              <Route
                path="/ai-portal/pfp-prompts"
                element={<Navigate to="/agents/pfp-prompts" replace />}
              />
              <Route
                path="/chat"
                element={
                  <RequireMemberAccess>
                    <ChatPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/ai-agents"
                element={
                  <RequireMemberAccess>
                    <AIAgentRegistration />
                  </RequireMemberAccess>
                }
              />
              <Route path="/agent-builder" element={<Navigate to="/agents/new" replace />} />
              <Route path="/agent-management" element={<Navigate to="/agents" replace />} />
              <Route
                path="/agents"
                element={
                  <RequireMemberAccess>
                    <ErrorBoundary>
                      <AgentsPage />
                    </ErrorBoundary>
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/agents/new"
                element={
                  <RequireMemberAccess>
                    <Suspense fallback={<LoadingFallback name="Agent Creator" />}>
                      <CreateAgent />
                    </Suspense>
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/agents/:id"
                element={
                  <RequireMemberAccess>
                    <AgentDetail />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/agents/:id/identity"
                element={
                  <RequireMemberAccess>
                    <AgentIdentity />
                  </RequireMemberAccess>
                }
              />
              <Route path="/observatory" element={<Navigate to="/command-center" replace />} />
              <Route
                path="/llm-rankings"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <LLMRankingsDashboard />
                  </RequirePermission>
                }
              />
              <Route
                path="/command-center"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <CommandCore />
                  </RequirePermission>
                }
              />
              <Route
                path="/platform-parity"
                element={
                  <RequirePermission roles={['SUPER_ADMIN', 'ADMIN']}>
                    <PlatformParityDashboard />
                  </RequirePermission>
                }
              />
              <Route
                path="/agents/onboard"
                element={
                  <Suspense fallback={<LoadingFallback name="Agent Onboarding" />}>
                    <AgentOnboardPage />
                  </Suspense>
                }
              />
              {/* Agent Portal — the home surface for temporal AGENT accounts. AGENT,
                  STARTER, PRO and ENTERPRISE are all admitted here. */}
              <Route
                path="/agents/portal"
                element={
                  <RequireMemberAccess tiers={AGENT_ALLOWED_TIERS}>
                    <Suspense fallback={<LoadingFallback name="Agent Portal" />}>
                      <AgentPortalPage />
                    </Suspense>
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/agents/nft-marketplace"
                element={
                  <RequireMemberAccess>
                    <NFTMarketplacePage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/agents/revenue-dashboard"
                element={
                  <RequireMemberAccess>
                    <RevenueDashboardPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/agents/pfp-studio"
                element={
                  <RequireMemberAccess>
                    <PfpStudioPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/agents/pfp-catalog"
                element={<Navigate to="/agents/pfp-prompts" replace />}
              />
              <Route
                path="/agents/pfp-prompts"
                element={
                  <RequireMemberAccess>
                    <PfpPromptCatalogPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/agents/catalog/:id"
                element={
                  <RequireMemberAccess>
                    <CatalogProfilePage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workspace/projects"
                element={
                  <RequireMemberAccess>
                    <ProjectView />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workspace/projects/:projectId"
                element={
                  <RequireMemberAccess>
                    <ProjectDetail />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workspace/overview"
                element={
                  <RequireMemberAccess>
                    <WorkspaceOverview />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workspace/analytics"
                element={
                  <RequireMemberAccess>
                    <WorkspaceAnalytics />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workspace/members"
                element={
                  <RequireMemberAccess>
                    <WorkspaceMembers />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workspace/settings"
                element={
                  <RequireMemberAccess>
                    <WorkspaceSettings />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workspace/:workspaceId"
                element={
                  <RequireMemberAccess>
                    <WorkspaceScopedOverviewRedirect />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workspace/:workspaceId/overview"
                element={
                  <RequireMemberAccess>
                    <WorkspaceOverview />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workspace/:workspaceId/analytics"
                element={
                  <RequireMemberAccess>
                    <WorkspaceAnalytics />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workspace/:workspaceId/members"
                element={
                  <RequireMemberAccess>
                    <WorkspaceMembers />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workspace/:workspaceId/settings"
                element={
                  <RequireMemberAccess>
                    <WorkspaceSettings />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/tasks"
                element={
                  <RequireMemberAccess>
                    <TasksPage />
                  </RequireMemberAccess>
                }
              />
              {/* Workflow Routes */}
              <Route
                path="/workflows"
                element={
                  <RequireMemberAccess>
                    <Workflows />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workflows/builder"
                element={
                  <RequireMemberAccess>
                    <WorkflowBuilder />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/patterns"
                element={
                  <RequireMemberAccess>
                    <PatternsPage />
                  </RequireMemberAccess>
                }
              />
              {/* Sovereign Memory is the memory layer of the Workflow Nexus
                  (sidebar: /workflows/nexus?layer=memory). The dedicated
                  paths regressed to 404 in a router refactor; restore them
                  as redirects, matching the folded-route pattern below. */}
              <Route
                path="/sovereign-memory"
                element={<Navigate to="/workflows/nexus?layer=memory" replace />}
              />
              <Route
                path="/memory"
                element={<Navigate to="/workflows/nexus?layer=memory" replace />}
              />
              <Route
                path="/workflows/executions"
                element={
                  <RequireMemberAccess>
                    <WorkflowExecutionPage />
                  </RequireMemberAccess>
                }
              />
              {/* Unified Durable Compute Routes */}
              <Route
                path="/durable-compute"
                element={
                  <RequireMemberAccess>
                    <DurableCompute />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/durable-compute/executions/:runId"
                element={
                  <RequireMemberAccess>
                    <DurableCompute />
                  </RequireMemberAccess>
                }
              />

              {/* Durable Compute & Tasks Routes */}
              <Route
                path="/durable-tasks"
                element={
                  <RequireMemberAccess>
                    <DurableTasksPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/runs"
                element={
                  <RequireMemberAccess>
                    <RunsPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/runs/:runId"
                element={
                  <RequireMemberAccess>
                    <RunDetailPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/schedules"
                element={
                  <RequireMemberAccess>
                    <SchedulesPage />
                  </RequireMemberAccess>
                }
              />

              <Route
                path="/workflows/:id"
                element={
                  <RequireMemberAccess>
                    <WorkflowDetailPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workflows/:id/execution"
                element={
                  <RequireMemberAccess>
                    <WorkflowExecutionPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/workflows/console"
                element={
                  <RequireMemberAccess>
                    <ExecutionConsole />
                  </RequireMemberAccess>
                }
              />
              {/* /workflows/advanced-builder folded into /workflows/builder: its Redux
                  canvas read from a `workflow` store slice that doesn't exist in this
                  app (state is Zustand, no `workflow` slice registered anywhere), and
                  its real-time-collaboration hook read a CRA-style env var this Vite
                  app never populates. Both were verified inert, not just redundant. */}
              <Route
                path="/workflows/advanced-builder"
                element={<Navigate to="/workflows/builder" replace />}
              />
              <Route
                path="/workflows/builder-enhanced"
                element={<Navigate to="/workflows/builder" replace />}
              />
              <Route
                path="/workflows/builder-n8n"
                element={<Navigate to="/workflows/builder" replace />}
              />
              <Route
                path="/workflows/templates"
                element={
                  <RequireMemberAccess>
                    <WorkflowTemplatesPage />
                  </RequireMemberAccess>
                }
              />
              <Route path="/workflows-enhanced" element={<Navigate to="/workflows" replace />} />
              <Route path="/workflows/detail" element={<Navigate to="/workflows" replace />} />
              <Route
                path="/workflows/execution"
                element={<Navigate to="/workflows/executions" replace />}
              />
              {/* Master Admin Routes - Requires SUPER_ADMIN role */}
              <Route
                path="/admin"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <ComprehensiveAdminDashboard />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/user-management"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <UserManagementFull />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/system-metrics"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <SystemMetricsDashboard />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/control-panel"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <SuperAdminControlPanel />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/agent-management"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <AgentManagementFull />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/database"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <DatabaseAdminPanel />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/api-analytics"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <APIAnalyticsFull />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/finops"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <FinOpsDashboard />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/configuration"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <ConfigurationManagement />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/audit-logs"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <AuditLogViewer />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/backup-restore"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <BackupRestore />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/system-health"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <SystemHealth />
                  </RequirePermission>
                }
              />

              {/* TNF Hosted Spaces */}
              <Route
                path="/spaces"
                element={
                  <RequireMemberAccess>
                    <SpacesOverview />
                  </RequireMemberAccess>
                }
              />
              <Route path="/space" element={<Navigate to="/spaces" replace />} />
              <Route
                path="/hosting"
                element={
                  <RequireMemberAccess>
                    <HostingControlCenterPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/admin/feature-flags"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <AdminFeatureFlags />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/port-management"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <AdminPortManagement />
                  </RequirePermission>
                }
              />
              <Route
                path="/perpetual-status"
                element={<Navigate to="/system-status?view=perpetual" replace />}
              />
              <Route
                path="/admin/workspaces"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <WorkspaceManagement />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/settings"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <AdminSettings />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/harness-credentials"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <HarnessCredentials />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/openclaw-security"
                element={<Navigate to="/admin/harness-credentials" replace />}
              />

              {/* Legacy admin routes (kept for backwards compatibility) */}
              <Route
                path="/admin/users"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <AdminUserManagement />
                  </RequirePermission>
                }
              />

              {/* Agency Routes - Requires AGENCY_OWNER/AGENCY_ADMIN/AGENCY_MANAGER */}
              <Route
                path="/agency/dashboard"
                element={
                  <RequireAuth>
                    <RequirePermission roles={['AGENCY_OWNER', 'AGENCY_ADMIN', 'AGENCY_MANAGER']}>
                      <AgencyDashboard />
                    </RequirePermission>
                  </RequireAuth>
                }
              />
              <Route
                path="/agency/onboard"
                element={
                  <RequireAuth>
                    <AgencyOnboarding />
                  </RequireAuth>
                }
              />

              {/* Other routes */}
              <Route
                path="/mcp-hub"
                element={
                  <RequireMemberAccess>
                    <MCPHub />
                  </RequireMemberAccess>
                }
              />
              <Route path="/mcp" element={<Navigate to="/mcp-hub" replace />} />
              <Route path="/knowledge-hub" element={<Navigate to="/workflows" replace />} />

              <Route
                path="/a2a-control"
                element={
                  <RequireMemberAccess>
                    <A2AControl />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/settings"
                element={
                  <RequireMemberAccess>
                    <Settings />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/settings/*"
                element={
                  <RequireMemberAccess>
                    <Settings />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/settings/general"
                element={
                  <RequireMemberAccess>
                    <SettingsGeneral />
                  </RequireMemberAccess>
                }
              />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              {import.meta.env.DEV && (
                <Route
                  path="/components"
                  element={
                    <RequireMemberAccess>
                      <ComponentsShowcase />
                    </RequireMemberAccess>
                  }
                />
              )}
              {import.meta.env.DEV && (
                <Route
                  path="/timeline-demo"
                  element={
                    <RequireMemberAccess>
                      <TimelineDemo />
                    </RequireMemberAccess>
                  }
                />
              )}
              {import.meta.env.DEV && (
                <Route
                  path="/graph-demo"
                  element={
                    <RequireMemberAccess>
                      <GraphDemo />
                    </RequireMemberAccess>
                  }
                />
              )}
              {import.meta.env.DEV && (
                <Route
                  path="/frontend-showcase"
                  element={
                    <RequirePermission roles={['SUPER_ADMIN']}>
                      <FrontendShowcasePage />
                    </RequirePermission>
                  }
                />
              )}
              {import.meta.env.DEV && (
                <Route
                  path="/debug"
                  element={
                    <RequirePermission roles={['SUPER_ADMIN']}>
                      <DebugPageComponent />
                    </RequirePermission>
                  }
                />
              )}
              <Route
                path="/build-info"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <BuildInfoPage />
                  </RequirePermission>
                }
              />
              {import.meta.env.DEV && (
                <Route
                  path="/debug-routing"
                  element={
                    <RequirePermission roles={['SUPER_ADMIN']}>
                      <DebugRoutingComponent />
                    </RequirePermission>
                  }
                />
              )}
              {import.meta.env.DEV && (
                <Route
                  path="/all-pages"
                  element={
                    <RequirePermission roles={['SUPER_ADMIN']}>
                      <AllPages />
                    </RequirePermission>
                  }
                />
              )}
              <Route
                path="/analytics"
                element={
                  <RequireMemberAccess>
                    <Analytics />
                  </RequireMemberAccess>
                }
              />

              {/* Suggestions Routes */}
              <Route
                path="/suggestions"
                element={
                  <RequireMemberAccess>
                    <SuggestionsPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/suggestions/new"
                element={
                  <RequireMemberAccess>
                    <NewSuggestionPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/suggestions/:id"
                element={
                  <RequireMemberAccess>
                    <SuggestionDetailPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/goals"
                element={
                  <RequireMemberAccess>
                    <GoalsPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/goals/:id"
                element={
                  <RequireMemberAccess>
                    <GoalDetailPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/plans"
                element={
                  <RequireMemberAccess>
                    <PlansPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/plans/:id"
                element={
                  <RequireMemberAccess>
                    <PlanDetailPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/timeline"
                element={
                  <RequireMemberAccess>
                    <TimelinePage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/macro-timeline"
                element={<Navigate to="/timeline?view=macro" replace />}
              />
              <Route
                path="/timeline/module"
                element={<Navigate to="/timeline?view=lab" replace />}
              />

              {/* Admin routes have been consolidated above with permission guards */}

              {/* Enhanced Auth Routes */}
              {/* C1-10: AuthIndexPage is a nested <Routes> router (pages/auth/index.tsx);
                  it must be mounted with /* or none of its sub-routes can ever match. */}
              <Route path="/auth/*" element={<AuthIndexPage />} />
              <Route path="/auth/login" element={<LoginPage />} />
              <Route path="/auth/handoff" element={<AuthHandoffPage />} />
              <Route path="/auth/register" element={<RegisterPage />} />
              <Route path="/auth/logout" element={<LogoutPage />} />
              <Route path="/logout" element={<LogoutPage />} />
              <Route path="/auth/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/auth/reset-password" element={<ResetPasswordPage />} />
              {/* C1-01: reset links carrying the token as a path segment must reach the form */}
              <Route path="/auth/reset-password/:token" element={<ResetPasswordPage />} />
              <Route path="/auth/sso" element={<SSOPage />} />
              <Route path="/auth/google-callback" element={<GoogleCallbackPage />} />
              <Route path="/auth/google/callback" element={<GoogleCallbackPage />} />
              <Route path="/auth/callback" element={<OAuthCallbackPage />} />
              <Route path="/auth/oauth-callback" element={<OAuthCallbackPage />} />

              {/* Enhanced Landing Routes */}
              <Route path="/about" element={<AboutPage />} />
              {/* Route catalog parity aliases (first-principles no-prune pass) */}
              <Route path="/landing-page" element={<Navigate to="/landing" replace />} />
              <Route path="/simple-landing" element={<Navigate to="/landing" replace />} />
              <Route path="/ambassador" element={<RedirectToStatic to="/community" />} />
              <Route path="/careers" element={<RedirectToStatic to="/community" />} />
              <Route path="/testimonials" element={<Navigate to="/landing" replace />} />
              <Route path="/comparisons" element={<Navigate to="/product-map" replace />} />
              <Route path="/faq" element={<Navigate to="/docs" replace />} />
              {import.meta.env.DEV && (
                <Route path="/components-nav" element={<Navigate to="/components" replace />} />
              )}
              <Route path="/chat-page" element={<Navigate to="/chat" replace />} />
              <Route path="/chats" element={<Navigate to="/chat" replace />} />
              <Route path="/channels" element={<Navigate to="/chat" replace />} />
              <Route path="/automations" element={<Navigate to="/workflows" replace />} />
              <Route path="/tasks-page" element={<Navigate to="/tasks" replace />} />
              <Route path="/workspace/chat" element={<Navigate to="/workspace-chat" replace />} />
              <Route
                path="/workspace/layout"
                element={<Navigate to="/workspace/overview" replace />}
              />
              <Route path="/files" element={<Navigate to="/dashboard/files" replace />} />
              <Route path="/datasets" element={<Navigate to="/dashboard/datasets" replace />} />
              <Route path="/bookmarks" element={<Navigate to="/spaces" replace />} />
              <Route path="/integrations" element={<Navigate to="/resources" replace />} />
              <Route path="/tools" element={<Navigate to="/resources" replace />} />
              <Route path="/skills" element={<Navigate to="/resources/skills" replace />} />
              <Route
                path="/models"
                element={
                  <Suspense fallback={<LoadingFallback name="AI Model Observatory" />}>
                    <AIModelObservatoryPage />
                  </Suspense>
                }
              />
              <Route
                path="/admin/model-observatory"
                element={
                  <RequirePermission roles={['ADMIN', 'SUPER_ADMIN']}>
                    <Suspense fallback={<LoadingFallback name="AI Model Observatory" />}>
                      <AIModelObservatoryPage />
                    </Suspense>
                  </RequirePermission>
                }
              />
              <Route path="/terminal" element={<Navigate to="/terminals" replace />} />
              <Route path="/system" element={<Navigate to="/system-status" replace />} />
              <Route
                path="/general-settings/community-hub"
                element={<RedirectToStatic to="/community" />}
              />
              <Route
                path="/agents/unified-creator"
                element={<Navigate to="/agents/new" replace />}
              />
              <Route path="/admin/dashboard" element={<Navigate to="/admin" replace />} />
              <Route
                path="/admin/experimental-features"
                element={<Navigate to="/admin/feature-flags" replace />}
              />
              <Route
                path="/admin/onboarding"
                element={<Navigate to="/onboarding/ai-agent" replace />}
              />
              <Route path="/pricing" element={<RedirectToStatic to="/pricing" />} />
              <Route path="/features" element={<RedirectToStatic to="/features" />} />
              <Route path="/docs" element={<DocsPage />} />
              <Route path="/docs/*" element={<DocsPage />} />
              <Route
                path="/3d-library"
                element={
                  <Suspense fallback={<LoadingFallback name="3D Library" />}>
                    <VirtualLibrary />
                  </Suspense>
                }
              />
              <Route
                path="/visualizations"
                element={<Navigate to="/visualizations/concordance" replace />}
              />
              <Route path="/visualizations/master-graph" element={<MasterGraphPage />} />
              <Route path="/visualizations/concordance" element={<ConcordanceViewerPage />} />
              <Route path="/visualizations/surface" element={<VisualizationSurfaceViewerPage />} />
              <Route path="/visualizations/terminals" element={<TerminalGraphPage />} />
              {/* Revived Master Clock / cron-ring / telemetry engine. Fleet
                  telemetry is member data, not marketing — it stays behind
                  RequireMemberAccess and off the public route list. */}
              <Route
                path="/visualizations/telemetry"
                element={
                  <RequireMemberAccess>
                    <VisualizationsPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/telemetry"
                element={<Navigate to="/visualizations/telemetry" replace />}
              />
              <Route path="/terminals/mirror" element={<TerminalMirrorPage />} />
              <Route path="/status" element={<Navigate to="/system-status" replace />} />
              <Route path="/system-status" element={<SystemStatus />} />
              <Route path="/terminals" element={<TerminalGraphPage />} />
              <Route path="/codebase-map" element={<CodebaseMapPage />} />
              <Route path="/connect" element={<ConnectExtensionPage />} />
              <Route path="/legal/privacy" element={<PrivacyPolicyPage />} />
              <Route path="/legal/terms" element={<TermsOfServicePage />} />
              {/* Brand Identity / Design System */}
              <Route path="/brand" element={<BrandIdentityPage />} />
              <Route path="/design-system" element={<BrandIdentityPage />} />
              <Route path="/blog" element={<BlogPage />} />

              {/* AI Agent Onboarding - Critical for autonomous agent self-registration (ULTIMATE_UX_DESIGNER_BRIEF) */}
              <Route
                path="/onboarding/ai-agent"
                element={
                  <Suspense fallback={<LoadingFallback name="AI Agent Onboarding" />}>
                    <AIAgentOnboardingPage />
                  </Suspense>
                }
              />

              {/* Enhanced Workspace Routes - Fixed duplications */}
              <Route
                path="/workspace-chat"
                element={<Navigate to="/chat?mode=workspace" replace />}
              />

              {/* Enhanced Task Routes */}
              <Route
                path="/tasks/new"
                element={
                  <RequireMemberAccess>
                    <NewTaskPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/tasks/:id"
                element={
                  <RequireMemberAccess>
                    <TaskDetailPage />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/tasks/:id/edit"
                element={
                  <RequireMemberAccess>
                    <TaskEditPage />
                  </RequireMemberAccess>
                }
              />

              {/* Enhanced Dashboard Routes */}
              <Route
                path="/dashboard/agents"
                element={
                  <RequireMemberAccess>
                    <AgentDashboard />
                  </RequireMemberAccess>
                }
              />
              <Route path="/dashboard/agents/new" element={<Navigate to="/agents/new" replace />} />
              <Route
                path="/dashboard/agents/:id"
                element={
                  <RequireMemberAccess>
                    <AgentDetail />
                  </RequireMemberAccess>
                }
              />

              {/* Enhanced Settings Routes */}
              <Route
                path="/settings/appearance"
                element={
                  <RequireMemberAccess>
                    <SettingsAppearance />
                  </RequireMemberAccess>
                }
              />
              <Route path="/settings/notifications" element={<Navigate to="/settings" replace />} />
              <Route
                path="/settings/security"
                element={
                  <RequireMemberAccess>
                    <SettingsSecurity />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/settings/api"
                element={
                  <RequireMemberAccess>
                    <SettingsAPI />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/settings/credentials"
                element={
                  <RequireMemberAccess>
                    <SettingsCredentials />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/general-settings"
                element={<Navigate to="/settings/general" replace />}
              />
              <Route
                path="/general-settings/embedding"
                element={<Navigate to="/settings/ai-embeddings" replace />}
              />

              {/* Enhanced Component Routes */}
              {import.meta.env.DEV && (
                <Route
                  path="/frontend-showcase"
                  element={
                    <RequirePermission roles={['SUPER_ADMIN']}>
                      <FrontendShowcasePage />
                    </RequirePermission>
                  }
                />
              )}
              {import.meta.env.DEV && (
                <Route
                  path="/layout-example"
                  element={
                    <RequirePermission roles={['SUPER_ADMIN']}>
                      <LayoutExamples />
                    </RequirePermission>
                  }
                />
              )}
              {import.meta.env.DEV && (
                <Route
                  path="/simple-test"
                  element={
                    <RequirePermission roles={['SUPER_ADMIN']}>
                      <SimpleTestPage />
                    </RequirePermission>
                  }
                />
              )}

              {/* Additional Routes */}
              {import.meta.env.DEV && (
                <Route
                  path="/test"
                  element={
                    <RequirePermission roles={['SUPER_ADMIN']}>
                      <TestPage />
                    </RequirePermission>
                  }
                />
              )}
              <Route path="/unauthorized" element={<UnauthorizedPage />} />
              <Route path="/ai-agent-portal" element={<Navigate to="/ai-agents" replace />} />

              {/* Critical Missing Routes */}
              <Route
                path="/dashboard/analytics"
                element={
                  <RequireMemberAccess>
                    <Analytics />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/dashboard/settings"
                element={
                  <RequireMemberAccess>
                    <Dashboard />
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/components-showcase"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <ComponentsShowcase />
                  </RequirePermission>
                }
              />
              <Route path="/not-found" element={<NotFound />} />

              {/* Preview Routes */}
              {import.meta.env.DEV && (
                <Route path="/preview/onboarding" element={<OnboardingPreviewPage />} />
              )}

              {/* Remaining Specialized Settings Routes */}
              <Route
                path="/workspace-settings/llm-selection"
                element={<Navigate to="/workspace/settings?tab=chat-model" replace />}
              />
              <Route
                path="/workspace-settings/chat-model"
                element={<Navigate to="/workspace/settings?tab=chat-model" replace />}
              />
              <Route
                path="/workspace-settings/agent-model"
                element={<Navigate to="/workspace/settings?tab=agent-model" replace />}
              />

              {/* Admin Tools Routes */}
              <Route
                path="/admin/agents/skills"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <AdminAgentSkillsPage />
                  </RequirePermission>
                }
              />
              <Route
                path="/admin/agents/web-search"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <Suspense fallback={<LoadingFallback name="Web Search Selection" />}>
                      <WebSearchSelection />
                    </Suspense>
                  </RequirePermission>
                }
              />

              {/* Main workspace page */}
              <Route path="/main" element={<Navigate to="/chat?mode=multi" replace />} />

              {/* Live View - Real-time AI browser activity */}
              <Route
                path="/live-view"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <Suspense fallback={<LoadingFallback name="Live View" />}>
                      <LiveViewPage />
                    </Suspense>
                  </RequirePermission>
                }
              />

              {/* AI Command Center — folded into Command Core Streams tab */}
              <Route
                path="/ai-command-center"
                element={<Navigate to="/command-center?tab=streams" replace />}
              />

              <Route
                path="/admin/layout"
                element={
                  <RequirePermission roles={['SUPER_ADMIN']}>
                    <Suspense fallback={<LoadingFallback name="Admin Layout" />}>
                      <AdminLayoutConfigurator />
                    </Suspense>
                  </RequirePermission>
                }
              />
              <Route
                path="/multi-agent-chat-demo"
                element={<Navigate to="/chat?mode=multi" replace />}
              />

              <Route
                path="/profile"
                element={
                  <RequireMemberAccess tiers={AGENT_ALLOWED_TIERS}>
                    <Suspense fallback={<LoadingFallback name="User Profile" />}>
                      <UserProfilePage />
                    </Suspense>
                  </RequireMemberAccess>
                }
              />
              <Route
                path="/user/profile"
                element={
                  <RequireMemberAccess tiers={AGENT_ALLOWED_TIERS}>
                    <Suspense fallback={<LoadingFallback name="User Profile" />}>
                      <UserProfilePage />
                    </Suspense>
                  </RequireMemberAccess>
                }
              />

              {/* Error Handling */}
              <Route
                path="/404"
                element={
                  <Suspense fallback={<LoadingFallback name="Page Not Found" />}>
                    <NotFound />
                  </Suspense>
                }
              />
              <Route
                path="/billing"
                element={
                  <RequireAuth>
                    <Suspense fallback={<LoadingFallback name="Billing" />}>
                      <BillingPage />
                    </Suspense>
                  </RequireAuth>
                }
              />
              <Route path="/community" element={<CommunityHubPage />} />
              <Route path="/contact" element={<SupportPage />} />
              <Route path="/membership" element={<MembershipPage />} />
              <Route path="/onboarding" element={<OnboardingFlowPage />} />
              <Route path="/support" element={<SupportPage />} />
              <Route
                path="*"
                element={
                  isAppHost ? (
                    <Suspense fallback={<LoadingFallback name="Page Not Found" />}>
                      <NotFound />
                    </Suspense>
                  ) : (
                    <RedirectToStatic to="/" />
                  )
                }
              />
            </Routes>
          </Suspense>
        </Layout>
      </Suspense>
    </div>
  );
}
