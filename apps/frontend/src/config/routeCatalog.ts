import {
  EXPERIENCE_SURFACES,
  type ExperienceDomain,
  type SurfaceLifecycle,
} from './experienceArchitecture';

export interface PageInfo {
  name: string;
  path: string;
  description?: string;
  domain?: ExperienceDomain;
  lifecycle?: SurfaceLifecycle;
  canonical?: boolean;
}

export interface PageCategory {
  name: string;
  pages: PageInfo[];
}

const BASE_CATALOG_COUNT = 123;

const RAW_PAGES_CATALOG: PageInfo[] = [
  // Core Application Pages
  { name: 'Home', path: '/', description: 'Enhanced Home Page with Production Status' },
  { name: 'Dashboard', path: '/dashboard', description: 'Main Dashboard with Metrics' },
  {
    name: 'Home Alt aka Dev Index',
    path: '/home',
    description: 'Complete Page Directory (Dev Index)',
  },

  // AI & Agents
  { name: 'Multi-Agent Chat', path: '/multi-agent-chat', description: 'Main Chat Interface' },
  { name: 'AI Agent Portal', path: '/ai-portal', description: 'Agent Management' },
  {
    name: 'AI Portal PFP Studio',
    path: '/ai-portal/pfp-studio',
    description: 'Batch portrait generation and replacement control surface',
  },
  {
    name: 'AI Portal Prompt Catalog',
    path: '/ai-portal/pfp-prompts',
    description: 'Prompt editing catalog connected to portrait generation',
  },
  {
    name: 'Google & Spark Hub',
    path: '/google-hub',
    description: 'Google Tasks, Gemini Spark Task Ingestion, and AI Studio Prompt Laboratory',
  },
  {
    name: 'Dynamic UI Synthesizer',
    path: '/dynamic-ui',
    description: 'On-demand AG-UI generative micro-surface execution and event streaming engine',
  },
  { name: 'AI Agent Portal Index', path: '/ai-agent-portal', description: 'Agent Portal Index' },
  { name: 'Chat', path: '/chat', description: 'Basic Chat Interface' },
  { name: 'Chat Page', path: '/chat-page', description: 'Dedicated Chat Page' },
  {
    name: 'AI Command Center',
    path: '/ai-command-center',
    description: 'Unified AI Grid Interface',
  },
  { name: 'Live View', path: '/live-view', description: 'Real-time AI Activity Monitor' },
  { name: 'All Agents', path: '/agents', description: 'Agent List' },
  { name: 'New Agent', path: '/agents/new', description: 'Create New Agent' },
  { name: 'Agent Detail', path: '/agents/:id', description: 'Agent Details' },
  {
    name: 'NFT Marketplace',
    path: '/agents/nft-marketplace',
    description: 'NFT Marketplace for Agents',
  },
  {
    name: 'Revenue Dashboard',
    path: '/agents/revenue-dashboard',
    description: 'Agent Revenue Analytics',
  },
  {
    name: 'Unified Agent Creator',
    path: '/agents/unified-creator',
    description: 'Advanced Agent Creation',
  },
  { name: 'Agent Dashboard', path: '/dashboard/agents', description: 'Agent Dashboard' },
  { name: 'Create Agent', path: '/dashboard/agents/new', description: 'Create Agent Form' },
  {
    name: 'Agent Detail Dashboard',
    path: '/dashboard/agents/:id',
    description: 'Dashboard Agent Detail',
  },
  {
    name: 'A2A Control',
    path: '/a2a-control',
    description: 'Agent-to-Agent Communication Control',
  },
  { name: 'Knowledge Hub', path: '/knowledge-hub', description: 'Central Knowledge Repository' },
  { name: 'MCP Hub', path: '/mcp-hub', description: 'Model Context Protocol Management' },
  {
    name: 'Computer Use',
    path: '/computer-use',
    description: 'Agent browser control — canonical web entry (alias /browser)',
  },

  // Workspace Management
  { name: 'Workspace Overview', path: '/workspace/overview', description: 'Main Workspace View' },
  { name: 'Workspace Analytics', path: '/workspace/analytics', description: 'Workspace Metrics' },
  { name: 'Workspace Members', path: '/workspace/members', description: 'Team Management' },
  {
    name: 'Workspace Settings',
    path: '/workspace/settings',
    description: 'Workspace Configuration',
  },
  { name: 'Workspace Chat', path: '/workspace-chat', description: 'Team Chat' },
  { name: 'Workspace Chat Index', path: '/workspace/chat', description: 'Workspace Chat Index' },
  {
    name: 'Workspace Layout',
    path: '/workspace/layout',
    description: 'Workspace Layout Management',
  },
  { name: 'Workspace Spaces', path: '/spaces', description: 'Multi-workspace control surface' },

  // Tasks & Workflows
  { name: 'All Tasks', path: '/tasks', description: 'Task Management' },
  { name: 'New Task', path: '/tasks/new', description: 'Create Task' },
  { name: 'Task Detail', path: '/tasks/:id', description: 'Task Details' },
  { name: 'Edit Task', path: '/tasks/:id/edit', description: 'Edit Task' },
  { name: 'Tasks Page', path: '/tasks-page', description: 'Dedicated Tasks Page' },
  {
    name: 'Durable Tasks',
    path: '/durable-tasks',
    description: 'Cloud DurableTask definitions (TNF compute plane)',
  },
  { name: 'Durable Runs', path: '/runs', description: 'Cloud DurableTask run history' },
  {
    name: 'Jobs',
    path: '/jobs',
    description: 'Chronological merged view of runs, tasks, and workflow executions',
  },
  { name: 'Durable Run Detail', path: '/runs/:runId', description: 'Single DurableTask run' },
  {
    name: 'Durable Schedules',
    path: '/schedules',
    description: 'Interval schedules for DurableTasks',
  },
  { name: 'Timeline', path: '/timeline', description: 'Operational Timeline' },
  { name: 'Goals', path: '/goals', description: 'Strategic Goals' },
  { name: 'Plans', path: '/plans', description: 'Execution Plans' },
  { name: 'Workflows', path: '/workflows', description: 'Workflow Management' },
  {
    name: 'Workflow Builder',
    path: '/workflows/builder',
    description: 'Visual Workflow Builder',
  },
  {
    name: 'Advanced Builder',
    path: '/workflows/advanced-builder',
    description: 'Advanced n8n-Compatible Workflow Builder',
  },
  { name: 'Workflow Templates', path: '/workflows/templates', description: 'Template Library' },
  { name: 'Workflow Detail', path: '/workflows/:id', description: 'Workflow Details' },
  {
    name: 'Workflow Execution',
    path: '/workflows/:id/execution',
    description: 'Workflow Execution View',
  },
  {
    name: 'Execution Monitor',
    path: '/workflows/executions',
    description: 'Workflow Execution History & Monitoring',
  },
  {
    name: 'Enhanced Workflows',
    path: '/workflows-enhanced',
    description: 'Enhanced Workflow Interface',
  },

  // Suggestions System
  { name: 'Suggestions', path: '/suggestions', description: 'AI Suggestions' },
  { name: 'New Suggestion', path: '/suggestions/new', description: 'Create Suggestion' },
  { name: 'Suggestion Detail', path: '/suggestions/:id', description: 'Suggestion Details' },

  // Administration
  { name: 'Admin Panel', path: '/admin', description: 'Main Admin Dashboard' },
  { name: 'User Management', path: '/admin/users', description: 'User Administration' },
  { name: 'Workspace Management', path: '/admin/workspaces', description: 'Workspace Admin' },
  { name: 'System Health', path: '/admin/system-health', description: 'System Monitoring' },
  { name: 'Feature Flags', path: '/admin/feature-flags', description: 'Feature Management' },
  { name: 'Port Management', path: '/admin/port-management', description: 'Port Configuration' },
  { name: 'Admin Settings', path: '/admin/settings', description: 'Admin Configuration' },
  { name: 'External Connections', path: '/connect', description: 'Stripe and Provider Connect' },
  { name: 'Admin Onboarding', path: '/admin/onboarding', description: 'Admin Onboarding' },
  { name: 'Admin Dashboard', path: '/admin/dashboard', description: 'Admin Dashboard View' },
  { name: 'Admin Layout', path: '/admin/layout', description: 'Admin Layout Management' },
  {
    name: 'Experimental Features',
    path: '/admin/experimental-features',
    description: 'Beta Features',
  },
  {
    name: 'Agent Skills Admin',
    path: '/admin/agents/skills',
    description: 'Agent Skills Management',
  },
  {
    name: 'Web Search Selection',
    path: '/admin/agents/web-search',
    description: 'Web Search Provider Configuration',
  },

  // Dashboard & Analytics
  {
    name: 'Dashboard Analytics',
    path: '/dashboard/analytics',
    description: 'Analytics Dashboard',
  },
  { name: 'Dashboard Settings', path: '/dashboard/settings', description: 'Dashboard Config' },
  { name: 'Analytics', path: '/analytics', description: 'Main Analytics' },

  // Settings & Configuration
  { name: 'Settings', path: '/settings', description: 'Main Settings' },
  { name: 'General Settings', path: '/settings/general', description: 'General Configuration' },
  { name: 'Appearance Settings', path: '/settings/appearance', description: 'UI Customization' },
  {
    name: 'Notification Settings',
    path: '/settings/notifications',
    description: 'Notification Preferences',
  },
  {
    name: 'Security Settings',
    path: '/settings/security',
    description: 'Security Configuration',
  },
  { name: 'API Settings', path: '/settings/api', description: 'API Configuration' },
  {
    name: 'General Settings Alt',
    path: '/general-settings',
    description: 'Alternative General Settings',
  },
  {
    name: 'Embedding Preferences',
    path: '/general-settings/embedding',
    description: 'Embedding Configuration',
  },
  {
    name: 'Community Hub',
    path: '/general-settings/community-hub',
    description: 'Community Features',
  },
  {
    name: 'Workspace LLM Selection',
    path: '/workspace-settings/llm-selection',
    description: 'LLM Configuration',
  },
  {
    name: 'Chat Model Selection',
    path: '/workspace-settings/chat-model',
    description: 'Chat Model Settings',
  },
  {
    name: 'Agent Model Selection',
    path: '/workspace-settings/agent-model',
    description: 'Agent Model Configuration',
  },

  // Authentication
  { name: 'Login', path: '/login', description: 'Main Login' },
  { name: 'Register', path: '/register', description: 'User Registration' },
  { name: 'Auth Login', path: '/auth/login', description: 'Authentication Login' },
  { name: 'Auth Register', path: '/auth/register', description: 'Authentication Registration' },
  { name: 'Auth Index', path: '/auth', description: 'Authentication Hub' },
  { name: 'SSO Authentication', path: '/auth/sso', description: 'Single Sign-On' },
  { name: 'Google OAuth Callback', path: '/auth/google-callback', description: 'Google OAuth' },
  { name: 'OAuth Callback', path: '/auth/oauth-callback', description: 'General OAuth' },
  { name: 'Forgot Password', path: '/auth/forgot-password', description: 'Password Recovery' },
  { name: 'Reset Password', path: '/auth/reset-password', description: 'Password Reset' },
  { name: 'Unauthorized', path: '/unauthorized', description: 'Access Denied Page' },

  // Landing & Marketing
  { name: 'Landing Page', path: '/landing', description: 'Marketing Landing' },
  { name: 'Landing Page Alt', path: '/landing-page', description: 'Alternative Landing' },
  { name: 'Simple Landing', path: '/simple-landing', description: 'Minimal Landing' },
  { name: 'Onboarding Flow', path: '/onboarding', description: 'User Onboarding' },
  { name: 'Onboarding Preview', path: '/preview/onboarding', description: 'Onboarding Preview' },

  // Legal
  { name: 'Privacy Policy', path: '/legal/privacy', description: 'Privacy Policy' },
  { name: 'Terms of Service', path: '/legal/terms', description: 'Terms of Service' },

  // Components & Demos
  { name: 'UI Components', path: '/components', description: 'Component Showcase' },
  { name: 'Components Navigation', path: '/components-nav', description: 'Component Navigation' },
  {
    name: 'Components Showcase',
    path: '/components-showcase',
    description: 'Advanced Component Demo',
  },
  { name: 'Timeline Demo', path: '/timeline-demo', description: 'Timeline Component' },
  {
    name: 'Master Graph',
    path: '/visualizations/master-graph',
    description: 'Architecture and runtime graph',
  },
  { name: 'Graph Explorer', path: '/graph-demo', description: 'Master graph legacy alias' },
  { name: 'Frontend Showcase', path: '/frontend-showcase', description: 'Frontend Demo' },
  { name: 'Layout Example', path: '/layout-example', description: 'Layout Demo' },
  { name: 'Simple Test', path: '/simple-test', description: 'Simple Testing Interface' },
  {
    name: 'Multi Agent Chat Demo',
    path: '/multi-agent-chat-demo',
    description: 'Multi Agent Chat Demo',
  },

  // Development & Debug
  { name: 'Debug Info', path: '/debug', description: 'Debug Information' },
  { name: 'Build Info', path: '/build-info', description: 'Build Details' },
  { name: 'Debug Routing', path: '/debug-routing', description: 'Routing Debug' },
  { name: 'All Pages List', path: '/all-pages', description: 'Page Directory (Current Page)' },
  { name: 'Test Page', path: '/test', description: 'Testing Interface' },

  // Error Handling
  { name: '404 Page', path: '/404', description: 'Not Found Page' },
  { name: 'Not Found', path: '/not-found', description: 'Alternative Not Found Page' },

  // Package-Level Pages (Alternative Implementations)
  {
    name: 'Package Dashboard',
    path: '/package/dashboard',
    description: 'Package Dashboard Implementation',
  },
  { name: 'Package Login', path: '/package/login', description: 'Package Login Implementation' },
  {
    name: 'Package Agents',
    path: '/package/agents',
    description: 'Package Agents Implementation',
  },
  {
    name: 'Package Workflows',
    path: '/package/workflows',
    description: 'Package Workflows Implementation',
  },
  { name: 'User Profile', path: '/user/profile', description: 'User Profile Management' },

  // Static HTML Pages (Development/Prototyping)
  { name: 'HTML Dashboard', path: '/html/dashboard', description: 'HTML Dashboard Prototype' },
  { name: 'HTML Admin', path: '/html/admin', description: 'HTML Admin Prototype' },
  { name: 'HTML Agents', path: '/html/agents', description: 'HTML Agents Prototype' },
  { name: 'HTML Chat', path: '/html/chat', description: 'HTML Chat Prototype' },
  { name: 'HTML Tasks', path: '/html/tasks', description: 'HTML Tasks Prototype' },
  { name: 'HTML Workflows', path: '/html/workflows', description: 'HTML Workflows Prototype' },
  // Router-only canonical paths added during consolidation
  {
    name: 'Admin Agent Management',
    path: '/admin/agent-management',
    description: 'Full admin agent management',
  },
  {
    name: 'Admin API Analytics',
    path: '/admin/api-analytics',
    description: 'Admin API analytics surface',
  },
  { name: 'Admin Audit Logs', path: '/admin/audit-logs', description: 'Admin audit log viewer' },
  {
    name: 'Admin Backup Restore',
    path: '/admin/backup-restore',
    description: 'Admin backup and restore tools',
  },
  {
    name: 'Admin Configuration',
    path: '/admin/configuration',
    description: 'Admin configuration management',
  },
  { name: 'Admin Database', path: '/admin/database', description: 'Admin database panel' },
  {
    name: 'Admin harness credentials',
    path: '/admin/harness-credentials',
    description: 'Rotate provider keys for whichever harness staffs the runtime',
  },
  {
    name: 'Admin System Metrics',
    path: '/admin/system-metrics',
    description: 'Admin system metrics dashboard',
  },
  {
    name: 'Admin User Management',
    path: '/admin/user-management',
    description: 'Full admin user management',
  },
  { name: 'Agency Dashboard', path: '/agency/dashboard', description: 'Agency owner dashboard' },
  { name: 'Agency Onboard', path: '/agency/onboard', description: 'Agency onboarding flow' },
  { name: 'Agent Builder', path: '/agent-builder', description: 'Unified agent builder entry' },
  {
    name: 'Agent Management',
    path: '/agent-management',
    description: 'Agent management surface alias',
  },
  {
    name: 'Agent Identity',
    path: '/agents/:id/identity',
    description: 'Agent identity and persona configuration',
  },
  { name: 'Agent Onboard', path: '/agents/onboard', description: 'Agent self-registration flow' },
  {
    name: 'AI Agents Portal Alias',
    path: '/ai-agents',
    description: 'AI agent portal alias route',
  },
  { name: 'Blog', path: '/blog', description: 'Marketing blog page' },
  { name: 'Brand', path: '/brand', description: 'Brand identity page' },
  { name: 'FAQ Alias', path: '/faq', description: 'Universal compatibility FAQ alias to TNF docs' },
  {
    name: 'Comparisons Alias',
    path: '/comparisons',
    description: 'Universal compatibility comparisons alias to TNF product map',
  },
  {
    name: 'Careers Alias',
    path: '/careers',
    description: 'Universal compatibility careers alias to TNF community',
  },
  {
    name: 'Ambassador Alias',
    path: '/ambassador',
    description: 'Universal compatibility ambassador alias to TNF community',
  },
  {
    name: 'Testimonials Alias',
    path: '/testimonials',
    description: 'Universal compatibility testimonials alias to TNF landing testimonials section',
  },
  { name: 'Command Center', path: '/command-center', description: 'TNF command center' },
  { name: 'Community', path: '/community', description: 'Community hub page' },
  { name: 'Contact', path: '/contact', description: 'Contact and support entry' },
  { name: 'Design System', path: '/design-system', description: 'Design system page' },
  { name: 'Docs', path: '/docs', description: 'Documentation root' },
  { name: 'Docs Wildcard', path: '/docs/*', description: 'Documentation nested routes' },
  { name: 'Main Workspace', path: '/main', description: 'Main workspace page' },
  {
    name: 'Observatory',
    path: '/observatory',
    description: 'Legacy alias route to Synaptic Nexus topology layer',
  },
  {
    name: 'AI Agent Onboarding',
    path: '/onboarding/ai-agent',
    description: 'AI agent onboarding UX',
  },
  { name: 'Pricing', path: '/pricing', description: 'Pricing page' },
  { name: 'Profile Alias', path: '/profile', description: 'Profile alias route' },
  {
    name: 'Platform Overview',
    path: '/marketplace',
    description: 'Public orientation page for TNF surfaces',
  },
  {
    name: 'Resources',
    path: '/resources',
    description: 'Resources marketplace dashboard (legacy)',
  },
  {
    name: 'Files Workspace',
    path: '/files',
    description: 'Operator file workspace for indexed skill files and resource search',
  },
  {
    name: 'Tools Alias',
    path: '/tools',
    description: 'Universal compatibility tools alias mapped to TNF resources workspace',
  },
  {
    name: 'Integrations Alias',
    path: '/integrations',
    description: 'Universal compatibility integrations alias mapped to TNF resources workspace',
  },
  {
    name: 'Channels Alias',
    path: '/channels',
    description: 'Universal compatibility channels alias mapped to TNF chat workspace',
  },
  {
    name: 'Models Alias',
    path: '/models',
    description: 'Universal compatibility models alias mapped to TNF API/model settings',
  },
  {
    name: 'Skills Alias',
    path: '/skills',
    description: 'Universal compatibility skills surface alias',
  },
  {
    name: 'Datasets Workbench',
    path: '/datasets',
    description: 'Dataset catalog and indexed corpus inspection workbench',
  },
  {
    name: 'Automations Alias',
    path: '/automations',
    description: 'Universal compatibility automation surface alias',
  },
  { name: 'Chats Alias', path: '/chats', description: 'Universal compatibility chats alias route' },
  {
    name: 'Space Alias',
    path: '/space',
    description: 'Space control surface with routed project and domain management',
  },
  {
    name: 'Hosting Control Center',
    path: '/hosting',
    description: 'Hosting target management with database-backed custom domain controls',
  },
  {
    name: 'Terminal Alias',
    path: '/terminal',
    description: 'Universal compatibility terminal alias route',
  },
  {
    name: 'Billing Alias',
    path: '/billing',
    description: 'Universal compatibility billing alias route',
  },
  {
    name: 'Bookmarks',
    path: '/bookmarks',
    description: 'Workspace-aware bookmark management with database-backed workspace APIs',
  },
  {
    name: 'Platform Parity Dashboard',
    path: '/platform-parity',
    description: 'Competitive parity tracker for platform feature coverage',
  },
  {
    name: 'System Alias',
    path: '/system',
    description: 'Universal compatibility system health alias route',
  },
  { name: 'Support', path: '/support', description: 'Support page' },
  {
    name: 'Workflow Console',
    path: '/workflows/console',
    description: 'Workflow execution console',
  },
  {
    name: 'Workflow Detail Alias',
    path: '/workflows/detail',
    description: 'Workflow detail alias route',
  },
  {
    name: 'Workflow Execution Alias',
    path: '/workflows/execution',
    description: 'Workflow execution alias route',
  },
  { name: 'About Alias', path: '/about', description: 'About alias redirecting to brand' },
  { name: 'Features Alias', path: '/features', description: 'Landing feature section alias' },
  {
    name: 'Capabilities Surface',
    path: '/capabilities',
    description: 'Public capability map alias to product map',
  },
  { name: 'App Root Alias', path: '/app', description: 'App root alias to dashboard' },
  {
    name: 'Admin Control Panel',
    path: '/admin/control-panel',
    description: 'Super admin command console',
  },
  {
    name: 'Admin Marketplace Console',
    path: '/admin/marketplace',
    description: 'Super admin marketplace moderation console',
  },
  {
    name: 'Agents Create Alias',
    path: '/agents/create',
    description: 'Agent creation alias to dashboard create flow',
  },
  {
    name: 'Agent Catalog Profile',
    path: '/agents/catalog/:id',
    description: 'Agent catalog profile deep link',
  },
  {
    name: 'Agent PFP Catalog',
    path: '/agents/pfp-catalog',
    description: 'Agent portrait profile catalog',
  },
  {
    name: 'Agent PFP Prompts',
    path: '/agents/pfp-prompts',
    description: 'Agent portrait prompt catalog',
  },
  {
    name: 'Agent PFP Studio',
    path: '/agents/pfp-studio',
    description: 'Agent portrait studio surface',
  },
  {
    name: 'Auth Callback',
    path: '/auth/callback',
    description: 'SSO callback compatibility path',
  },
  {
    name: 'Auth Google Callback Alias',
    path: '/auth/google/callback',
    description: 'Google callback compatibility path',
  },
  {
    name: 'Codebase Map',
    path: '/codebase-map',
    description: 'Codebase visualization and map explorer',
  },
  {
    name: 'Dashboard Architecture',
    path: '/dashboard/architecture',
    description: 'Architecture dashboard alias',
  },
  {
    name: 'Dashboard Calendar',
    path: '/dashboard/calendar',
    description: 'Task calendar dashboard route',
  },
  {
    name: 'Dashboard Command Center',
    path: '/dashboard/command-center',
    description: 'Primary command center dashboard route',
  },
  {
    name: 'Dashboard Datasets',
    path: '/dashboard/datasets',
    description: 'Dataset workbench dashboard route',
  },
  {
    name: 'Dashboard Fairtable',
    path: '/dashboard/fairtable',
    description: 'Fairtable dashboard route',
  },
  {
    name: 'Dashboard Files',
    path: '/dashboard/files',
    description: 'Files workspace dashboard route',
  },
  {
    name: 'Dashboard Launchpad',
    path: '/dashboard/launchpad',
    description: 'Launchpad dashboard route',
  },
  {
    name: 'Dashboard Logs',
    path: '/dashboard/logs',
    description: 'Operational logs dashboard route',
  },
  {
    name: 'Dashboard Observability',
    path: '/dashboard/observability',
    description: 'Observability dashboard alias',
  },
  {
    name: 'Fairtable',
    path: '/fairtable',
    description: 'Fairtable workspace route',
  },
  {
    name: 'Fairtable View',
    path: '/fairtable/:viewType',
    description: 'Fairtable named view route',
  },
  {
    name: 'Goals Detail',
    path: '/goals/:id',
    description: 'Goal detail route',
  },
  {
    name: 'Hub',
    path: '/hub',
    description: 'Unified operational hub surface',
  },
  {
    name: 'LLM Rankings',
    path: '/llm-rankings',
    description: 'Model rankings and comparative analytics',
  },
  {
    name: 'Macro Timeline',
    path: '/macro-timeline',
    description: 'Macro timeline route',
  },
  {
    name: 'Membership',
    path: '/membership',
    description: 'Membership and billing surface',
  },
  {
    name: 'Nexus Root',
    path: '/nexus',
    description: 'Synaptic Nexus root route',
  },
  {
    name: 'Perpetual Status',
    path: '/perpetual-status',
    description: 'Persistent status monitor surface',
  },
  {
    name: 'Plans Detail',
    path: '/plans/:id',
    description: 'Plan detail route',
  },
  {
    name: 'Product Map',
    path: '/product-map',
    description: 'Public product map surface',
  },
  {
    name: 'Personal Intelligence Hub',
    path: '/platform',
    description:
      'Provider-neutral personal intelligence hub — multi-source ingest modules (Drive, notes, local, CLI, optional Google AI bridge)',
  },
  {
    name: 'Resources Skills',
    path: '/resources/skills',
    description: 'Resource skill browser',
  },
  {
    name: 'Resources Templates',
    path: '/resources/templates',
    description: 'Resource template browser',
  },
  {
    name: 'Resources Workflows',
    path: '/resources/workflows',
    description: 'Resource workflow browser',
  },
  {
    name: 'Status',
    path: '/status',
    description: 'System status page',
  },
  {
    name: 'System Status',
    path: '/system-status',
    description: 'System status alias page',
  },
  {
    name: 'Terminals',
    path: '/terminals',
    description: 'Terminal graph and observability surface',
  },
  {
    name: 'Timeline Module',
    path: '/timeline/module',
    description: 'Timeline module route',
  },
  {
    name: 'Visualizations',
    path: '/visualizations',
    description: 'Visualization index route',
  },
  {
    name: 'Visualizations Concordance',
    path: '/visualizations/concordance',
    description: 'Concordance visualization route',
  },
  {
    name: 'Visualizations Surface',
    path: '/visualizations/surface',
    description: 'Visualization surface viewer route',
  },
  {
    name: 'Visualizations Terminals',
    path: '/visualizations/terminals',
    description: 'Terminal visualization route',
  },
  {
    name: 'Workflow Builder Enhanced',
    path: '/workflows/builder-enhanced',
    description: 'Enhanced workflow builder route',
  },
  {
    name: 'Workflow Builder N8N',
    path: '/workflows/builder-n8n',
    description: 'N8N-compatible workflow builder route',
  },
  {
    name: 'Workflow Nexus',
    path: '/workflows/nexus',
    description: 'Workflow nexus route',
  },
  {
    name: '3D Library',
    path: '/3d-library',
    description: '3D virtual library surface',
  },
  {
    name: 'Dashboard Schedule',
    path: '/dashboard/schedule',
    description: 'Dashboard schedule surface',
  },
  {
    name: 'Dashboard Unified Chat',
    path: '/dashboard/unified-chat',
    description: 'Dashboard unified chat surface',
  },
  {
    name: 'Workspace Dynamic',
    path: '/workspace/:workspaceId',
    description: 'Workspace dynamic route',
  },
  {
    name: 'Workspace Analytics Dynamic',
    path: '/workspace/:workspaceId/analytics',
    description: 'Workspace analytics dynamic route',
  },
  {
    name: 'Workspace Members Dynamic',
    path: '/workspace/:workspaceId/members',
    description: 'Workspace members dynamic route',
  },
  {
    name: 'Workspace Overview Dynamic',
    path: '/workspace/:workspaceId/overview',
    description: 'Workspace overview dynamic route',
  },
  {
    name: 'Workspace Settings Dynamic',
    path: '/workspace/:workspaceId/settings',
    description: 'Workspace settings dynamic route',
  },
  {
    name: 'Workspace Projects',
    path: '/workspace/projects',
    description: 'Workspace projects route',
  },
  // Router pages missing from the catalog (navigation-route audit gap fix)
  {
    name: 'OpenClaw Security',
    path: '/admin/openclaw-security',
    description: 'Harness credentials and security controls',
  },
  {
    name: 'Admin Database API',
    path: '/api/admin/database',
    description: 'Database administration API console',
  },
  {
    name: 'Admin Features API',
    path: '/api/admin/features',
    description: 'Feature flag administration API console',
  },
  {
    name: 'Dashboard Overview',
    path: '/dashboard/overview',
    description: 'Dashboard overview route',
  },
  {
    name: 'Dashboard Audit',
    path: '/dashboard/audit',
    description: 'Dashboard audit route',
  },
  {
    name: 'Terminal Mirror',
    path: '/terminals/mirror',
    description: 'Terminal mirror route',
  },
];

const experienceByPath = new Map<
  string,
  { domain: ExperienceDomain; lifecycle: SurfaceLifecycle; canonical?: boolean }
>();

for (const surface of EXPERIENCE_SURFACES) {
  experienceByPath.set(surface.path, {
    domain: surface.domain,
    lifecycle: surface.lifecycle,
    canonical: surface.canonical,
  });
  surface.aliases?.forEach((alias) =>
    experienceByPath.set(alias, {
      domain: surface.domain,
      lifecycle: surface.lifecycle,
      canonical: false,
    })
  );
}

export const ALL_PAGES_CATALOG: PageInfo[] = RAW_PAGES_CATALOG.map((page) => {
  const mapping = experienceByPath.get(page.path);
  if (!mapping) {
    return { ...page, lifecycle: 'internal' };
  }

  return {
    ...page,
    domain: mapping.domain,
    lifecycle: mapping.lifecycle,
    canonical: mapping.canonical,
  };
});

export const ALL_PAGE_CATEGORIES: PageCategory[] = [
  { name: 'Core Application', pages: ALL_PAGES_CATALOG.slice(0, 3) },
  { name: 'AI & Agents', pages: ALL_PAGES_CATALOG.slice(3, 18) },
  { name: 'Workspace Management', pages: ALL_PAGES_CATALOG.slice(18, 25) },
  { name: 'Tasks & Workflows', pages: ALL_PAGES_CATALOG.slice(25, 37) },
  { name: 'Suggestions System', pages: ALL_PAGES_CATALOG.slice(37, 40) },
  { name: 'Administration', pages: ALL_PAGES_CATALOG.slice(40, 52) },
  { name: 'Dashboard & Analytics', pages: ALL_PAGES_CATALOG.slice(52, 55) },
  { name: 'Settings & Configuration', pages: ALL_PAGES_CATALOG.slice(55, 67) },
  { name: 'Authentication', pages: ALL_PAGES_CATALOG.slice(67, 78) },
  { name: 'Landing & Marketing', pages: ALL_PAGES_CATALOG.slice(78, 83) },
  { name: 'Legal', pages: ALL_PAGES_CATALOG.slice(83, 85) },
  { name: 'Components & Demos', pages: ALL_PAGES_CATALOG.slice(85, 94) },
  { name: 'Development & Debug', pages: ALL_PAGES_CATALOG.slice(94, 99) },
  { name: 'API Endpoints', pages: ALL_PAGES_CATALOG.slice(99, 102) },
  { name: 'Error Handling', pages: ALL_PAGES_CATALOG.slice(102, 104) },
  { name: 'Package-Level Pages', pages: ALL_PAGES_CATALOG.slice(104, 109) },
  { name: 'Static HTML Pages', pages: ALL_PAGES_CATALOG.slice(109, BASE_CATALOG_COUNT) },
  { name: 'Router Coverage Additions', pages: ALL_PAGES_CATALOG.slice(BASE_CATALOG_COUNT) },
];

export const TOTAL_CATALOG_PAGES = ALL_PAGES_CATALOG.length;
