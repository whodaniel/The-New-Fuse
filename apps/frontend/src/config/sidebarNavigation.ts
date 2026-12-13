import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  Boxes,
  Brain,
  Briefcase,
  Bug,
  Building2,
  ClipboardList,
  Clock,
  Compass,
  Cpu,
  CreditCard,
  Eye,
  Gamepad2,
  Gauge,
  Globe,
  LayoutDashboard,
  Library,
  Lightbulb,
  MessageSquare,
  Package,
  Power,
  Scale,
  ScrollText,
  Settings,
  Shapes,
  Shield,
  Sparkles,
  Users,
  Wand2,
  Workflow,
  Zap,
} from 'lucide-react';
import type { ComponentType } from 'react';

export interface SidebarNavBadge {
  text: string;
  variant?: 'beta' | 'admin' | 'new' | 'experimental';
}

export interface SidebarNavChildItem {
  name: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  section?: 'core' | 'operations' | 'build' | 'advanced';
  access?: 'public' | 'authenticated';
  requiredRoles?: string[];
  badge?: SidebarNavBadge;
}

export interface SidebarNavItem {
  name: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  section: 'core' | 'operations' | 'build' | 'advanced';
  access?: 'public' | 'authenticated';
  requiredRoles?: string[];
  children?: SidebarNavChildItem[];
  badge?: SidebarNavBadge;
}

// Canonical sidebar — Reorganized for navigation clarity and critical ops visibility (2026-09-17)
// Sections: Core (daily work), Operations (governance/ops), Build & Ecosystem (agents/tools), Advanced (power features)
const SIDEBAR_NAVIGATION_ITEMS: SidebarNavItem[] = [
  // ===== CORE: Daily execution and collaboration =====
  {
    name: 'Home',
    href: '/dashboard',
    icon: LayoutDashboard,
    section: 'core',
    access: 'authenticated',
  },
  {
    name: 'Chat',
    href: '/chat',
    icon: MessageSquare,
    section: 'core',
    access: 'authenticated',
  },
  {
    name: 'Workspace',
    href: '/workspace/overview',
    icon: Briefcase,
    section: 'core',
    access: 'authenticated',
    children: [
      {
        name: 'Overview',
        href: '/workspace/overview',
        icon: LayoutDashboard,
        access: 'authenticated',
      },
      {
        name: 'Members',
        href: '/workspace/members',
        icon: Users,
        access: 'authenticated',
      },
      {
        name: 'Analytics',
        href: '/workspace/analytics',
        icon: BarChart3,
        access: 'authenticated',
      },
      {
        name: 'Settings',
        href: '/workspace/settings',
        icon: Settings,
        access: 'authenticated',
      },
    ],
  },
  {
    name: 'Projects & Threads',
    href: '/workspace/projects',
    icon: Briefcase,
    section: 'core',
    access: 'authenticated',
  },
  {
    name: 'Tasks',
    href: '/tasks',
    icon: ClipboardList,
    section: 'core',
    access: 'authenticated',
  },

  // ===== OPERATIONS: Fleet control, audit, system health, admin, and settings =====
  {
    name: 'Live Operations',
    href: '/dashboard/live-ops',
    icon: Activity,
    section: 'operations',
    access: 'authenticated',
  },
  {
    name: 'Fleet Control',
    href: '/command-center',
    icon: Power,
    section: 'operations',
    access: 'authenticated',
    requiredRoles: ['SUPER_ADMIN'],
    badge: { text: 'Admin-only', variant: 'admin' },
  },
  {
    name: 'System Audit',
    href: '/admin/audit-logs',
    icon: ScrollText,
    section: 'operations',
    access: 'authenticated',
    requiredRoles: ['SUPER_ADMIN'],
    badge: { text: 'Admin-only', variant: 'admin' },
  },
  {
    name: 'System Health',
    href: '/admin/system-health',
    icon: Activity,
    section: 'operations',
    access: 'authenticated',
    requiredRoles: ['SUPER_ADMIN'],
    badge: { text: 'Admin-only', variant: 'admin' },
  },
  {
    name: 'Agency',
    href: '/agency/dashboard',
    icon: Building2,
    section: 'operations',
    access: 'authenticated',
    requiredRoles: ['SUPER_ADMIN', 'ADMIN', 'AGENCY_OWNER', 'AGENCY_ADMIN', 'AGENCY_MANAGER'],
    children: [
      {
        name: 'Agency Dashboard',
        href: '/agency/dashboard',
        icon: LayoutDashboard,
        access: 'authenticated',
        requiredRoles: ['SUPER_ADMIN', 'ADMIN', 'AGENCY_OWNER', 'AGENCY_ADMIN', 'AGENCY_MANAGER'],
      },
      {
        name: 'Agency Onboarding',
        href: '/agency/onboard',
        icon: Sparkles,
        access: 'authenticated',
      },
    ],
  },
  {
    name: 'Admin',
    href: '/admin',
    icon: Shield,
    section: 'operations',
    access: 'authenticated',
    requiredRoles: ['SUPER_ADMIN', 'ADMIN', 'AGENCY_OWNER', 'AGENCY_ADMIN'],
    badge: { text: 'Admin-only', variant: 'admin' },
    children: [
      {
        name: 'Users',
        href: '/admin/users',
        icon: Users,
        access: 'authenticated',
        requiredRoles: ['SUPER_ADMIN', 'ADMIN', 'AGENCY_OWNER', 'AGENCY_ADMIN'],
      },
      {
        name: 'Workspaces',
        href: '/admin/workspaces',
        icon: Briefcase,
        access: 'authenticated',
        requiredRoles: ['SUPER_ADMIN', 'ADMIN', 'AGENCY_OWNER', 'AGENCY_ADMIN'],
      },
      {
        name: 'Agent Management',
        href: '/admin/agent-management',
        icon: Bot,
        access: 'authenticated',
        requiredRoles: ['SUPER_ADMIN', 'ADMIN'],
      },
      {
        name: 'Configuration',
        href: '/admin/configuration',
        icon: Settings,
        access: 'authenticated',
        requiredRoles: ['SUPER_ADMIN', 'ADMIN'],
      },
      {
        name: 'Feature Flags',
        href: '/admin/feature-flags',
        icon: Zap,
        access: 'authenticated',
        requiredRoles: ['SUPER_ADMIN', 'ADMIN', 'AGENCY_OWNER', 'AGENCY_ADMIN'],
        badge: { text: 'Experimental', variant: 'experimental' },
      },
      {
        name: 'Marketplace (Admin)',
        href: '/admin/marketplace',
        icon: Package,
        access: 'authenticated',
        requiredRoles: ['SUPER_ADMIN'],
      },
    ],
  },
  {
    name: 'Settings',
    href: '/settings',
    icon: Settings,
    section: 'operations',
    access: 'authenticated',
    children: [
      { name: 'General', href: '/settings', icon: Settings, access: 'authenticated' },
      { name: 'Appearance', href: '/settings/appearance', icon: Compass, access: 'authenticated' },
      { name: 'Security', href: '/settings/security', icon: Shield, access: 'authenticated' },
      { name: 'API Keys', href: '/settings/api', icon: Zap, access: 'authenticated' },
      { name: 'Billing', href: '/billing', icon: CreditCard, access: 'authenticated' },
      { name: 'Profile', href: '/user/profile', icon: Users, access: 'authenticated' },
      {
        name: 'Feedback & Suggestions',
        href: '/suggestions',
        icon: Lightbulb,
        access: 'authenticated',
      },
      {
        name: 'LLM Selection',
        href: '/workspace/settings?tab=chat-model',
        icon: Cpu,
        access: 'authenticated',
      },
    ],
  },

  // ===== BUILD & ECOSYSTEM: Agent fleet, workflows, tooling, marketplace =====
  { name: 'Agent Fleet', href: '/agents', icon: Bot, section: 'build', access: 'authenticated' },
  {
    name: 'Agent Portal',
    href: '/agents/portal',
    icon: Bot,
    section: 'build',
    access: 'authenticated',
  },
  {
    name: 'Computer Use',
    href: '/computer-use',
    icon: Globe,
    section: 'build',
    access: 'authenticated',
    children: [
      { name: 'Overview', href: '/computer-use', icon: Globe, access: 'authenticated' },
      { name: 'Watch Together', href: '/watch-together', icon: Eye, access: 'authenticated' },
    ],
  },
  {
    name: 'Workflows',
    href: '/workflows',
    icon: Workflow,
    section: 'build',
    access: 'authenticated',
    children: [
      {
        name: 'Builder',
        href: '/workflows/builder',
        icon: Wand2,
        access: 'authenticated',
      },
      {
        name: 'Workflow runs',
        href: '/workflows',
        icon: Activity,
        access: 'authenticated',
      },
      {
        name: 'Durable Tasks',
        href: '/durable-tasks',
        icon: Zap,
        access: 'authenticated',
      },
      {
        name: 'Cloud Runs',
        href: '/runs',
        icon: Activity,
        access: 'authenticated',
      },
      {
        name: 'Schedules',
        href: '/schedules',
        icon: Clock,
        access: 'authenticated',
      },
    ],
  },
  {
    name: 'Pattern Studio',
    href: '/patterns',
    icon: Shapes,
    section: 'build',
    access: 'authenticated',
    badge: { text: 'New', variant: 'new' },
  },
  {
    name: 'Marketplace',
    href: '/marketplace',
    icon: Package,
    section: 'build',
    access: 'public',
  },
  {
    name: 'Games & Arena',
    href: '/games',
    icon: Gamepad2,
    section: 'build',
    access: 'authenticated',
  },
  {
    name: 'MCP Hub',
    href: '/mcp-hub',
    icon: Boxes,
    section: 'build',
    access: 'authenticated',
  },
  {
    name: 'Dynamic UI',
    href: '/dynamic-ui',
    icon: Sparkles,
    section: 'build',
    access: 'authenticated',
    badge: { text: 'Experimental', variant: 'experimental' },
  },
  {
    name: 'Google Ecosystem Hub',
    href: '/google-hub',
    icon: Sparkles,
    section: 'build',
    access: 'authenticated',
    badge: { text: 'Gemini', variant: 'new' },
  },

  // ===== ADVANCED: Power features, visibility, and diagnostics =====
  {
    name: 'Truth & Attribution',
    href: '/truth-attribution',
    icon: Scale,
    section: 'advanced',
    access: 'authenticated',
    badge: { text: 'Veritas', variant: 'new' },
  },
  {
    name: 'LiveView',
    href: '/live-view',
    icon: Eye,
    section: 'advanced',
    access: 'authenticated',
    requiredRoles: ['SUPER_ADMIN'],
    badge: { text: 'Beta', variant: 'beta' },
  },
  {
    name: 'Timeline',
    href: '/timeline',
    icon: Activity,
    section: 'advanced',
    access: 'authenticated',
  },
  {
    name: 'Analytics',
    href: '/analytics',
    icon: BarChart3,
    section: 'advanced',
    access: 'authenticated',
  },
  {
    name: 'Personal Intel (Local)',
    href: '/platform',
    icon: Brain,
    section: 'advanced',
    access: 'authenticated',
  },
  {
    name: 'Concordance',
    href: '/visualizations/concordance',
    icon: BookOpen,
    section: 'advanced',
    access: 'authenticated',
  },
  {
    // pages/Visualizations.tsx — Master Clock / cron-ring / fleet telemetry.
    // It was only reachable via routes/core.routes.tsx, a module with zero
    // importers, so the surface existed but no user could navigate to it.
    name: 'Fleet Telemetry',
    href: '/visualizations/telemetry',
    icon: Gauge,
    section: 'advanced',
    access: 'authenticated',
    badge: { text: 'Beta', variant: 'beta' },
  },
  {
    name: 'Debug',
    href: '/debug',
    icon: Bug,
    section: 'advanced',
    access: 'authenticated',
    requiredRoles: ['SUPER_ADMIN'],
    badge: { text: 'Admin-only', variant: 'admin' },
  },
  {
    name: 'Docs',
    href: '/docs',
    icon: Library,
    section: 'advanced',
    access: 'public',
  },
];

// `/debug` only exists when import.meta.env.DEV (see ComprehensiveRouter).
export const SIDEBAR_NAVIGATION: SidebarNavItem[] = import.meta.env.DEV
  ? SIDEBAR_NAVIGATION_ITEMS
  : SIDEBAR_NAVIGATION_ITEMS.filter((item) => item.href !== '/debug');

export interface SidebarSectionGroup {
  id: 'core' | 'operations' | 'build' | 'advanced';
  label: string;
  description: string;
  sections: SidebarNavItem['section'][];
  collapsible?: boolean;
}

export const SIDEBAR_SECTION_GROUPS: SidebarSectionGroup[] = [
  {
    id: 'core',
    label: 'Core',
    description: 'Daily execution and collaboration',
    sections: ['core'],
  },
  {
    id: 'operations',
    label: 'Operations',
    description: 'Fleet control, audit, system health, admin controls, and settings',
    sections: ['operations'],
  },
  {
    id: 'build',
    label: 'Build & Ecosystem',
    description: 'Agents, workflows, computer use, marketplace, and tooling',
    sections: ['build'],
  },
  {
    id: 'advanced',
    label: 'Advanced',
    description: 'LiveView, timeline, analytics, concordance, and diagnostics',
    sections: ['advanced'],
    collapsible: true,
  },
];
