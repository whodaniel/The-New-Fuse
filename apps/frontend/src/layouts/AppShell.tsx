import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { HitlControls } from '../components/governance/HitlControls';
import {
  SIDEBAR_NAVIGATION,
  SIDEBAR_SECTION_GROUPS,
  type SidebarNavChildItem,
  type SidebarNavItem,
  type SidebarSectionGroup,
} from '../config/sidebarNavigation';
import { isBleedSurface } from '../config/surfaceLayout';
import { useLayout } from '../contexts/LayoutContext';
import { useAuth } from '../hooks/useAuth';
import { useAuthorization } from '../hooks/useAuthorization';
import { toggleAIAssist } from '../utils/aiAssistEvents';
import './AppShell.css';

const PATH_ICONS: Record<string, string> = {
  '/dashboard': '📊',
  '/platform': '🧠',
  '/timeline': '⏱️',
  '/analytics': '📈',
  '/chat': '💬',
  '/workspace/overview': '🏢',
  '/workspace/members': '👥',
  '/workspace/analytics': '📉',
  '/workspace/settings': '⚙️',
  '/workspace/projects': '📁',
  '/tasks': '✅',
  '/suggestions': '💡',
  '/agents': '🤖',
  '/agents/portal': '🚪',
  '/computer-use': '🖥️',
  '/workflows': '⚙️',
  '/workflows/builder': '🛠️',
  '/workflows/executions': '📜',
  '/durable-tasks': '⚡',
  '/runs': '🏃',
  '/schedules': '📅',
  '/patterns': '🎨',
  '/marketplace': '🛒',
  '/games': '🎮',
  '/mcp-hub': '🔌',
  '/visualizations/concordance': '📚',
  '/docs': '📖',
  '/live-view': '👁️',
  '/command-center': '⚡',
  '/admin': '🛡️',
  '/admin/users': '👤',
  '/admin/workspaces': '🏢',
  '/admin/agent-management': '🤖',
  '/admin/system-health': '❤️',
  '/admin/audit-logs': '📋',
  '/admin/configuration': '⚙️',
  '/admin/feature-flags': '🚩',
  '/admin/marketplace': '🛒',
  '/settings': '⚙️',
  '/settings/appearance': '🎨',
  '/settings/security': '🔒',
  '/settings/api': '🔑',
  '/billing': '💳',
  '/user/profile': '👤',
  '/debug': '🐛',
  '/build-info': 'ℹ️',
};

const pathOnly = (href: string): string => href.split('?')[0] || href;

const pathMatches = (pathname: string, href: string): boolean => {
  const path = pathOnly(href);
  if (path === '/') return pathname === '/';
  return pathname === path || pathname.startsWith(`${path}/`);
};

const iconFor = (href: string): string => PATH_ICONS[pathOnly(href)] || '📄';

interface NavChild {
  path: string;
  matchPath: string;
  label: string;
  icon: string;
}

interface NavItem {
  path: string;
  matchPath: string;
  label: string;
  icon: string;
  section: SidebarNavItem['section'];
  children: NavChild[];
}

interface NavGroup {
  group: SidebarSectionGroup;
  items: NavItem[];
}

interface AppShellProps {
  children?: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const { user, logout } = useAuth();
  const { hasRole } = useAuthorization();
  const { layout: shellLayout } = useLayout();
  // The User type has no displayName; some backends supply one. Read it defensively,
  // falling back to firstName/lastName (typed) and finally email.
  const displayName =
    [user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
    (user as { displayName?: string } | null)?.displayName ||
    user?.email;
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  // Section headers come from SIDEBAR_SECTION_GROUPS; only the `advanced`
  // group is collapsible, so we track collapsed (not expanded) sections and
  // default to open. Prior to this the section contract was flattened — every
  // item rendered as one undifferentiated list, which is why `apps/tauri-desktop`
  // and `apps/frontend` disagreed about what the sidebar *was*.
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [userMenuOpen]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const handler = (e: MediaQueryListEvent) => setCollapsed(e.matches);
    setCollapsed(mq.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const canAccess = (item: { access?: string; requiredRoles?: string[] }): boolean => {
    if (item.access === 'public') return true;
    if (!user) return false;
    if (!item.requiredRoles?.length) return true;
    return hasRole(item.requiredRoles);
  };

  const filteredNav = useMemo((): NavItem[] => {
    return SIDEBAR_NAVIGATION.filter(canAccess).map((item: SidebarNavItem) => {
      const children = (item.children ?? [])
        .filter(canAccess)
        .map((child: SidebarNavChildItem) => ({
          path: child.href,
          matchPath: pathOnly(child.href),
          label: child.name,
          icon: iconFor(child.href),
        }));

      return {
        path: item.href,
        matchPath: pathOnly(item.href),
        label: item.name,
        icon: iconFor(item.href),
        section: item.section,
        children,
      };
    });
  }, [hasRole, user]);

  // Section grouping is derived, never hardcoded: the contract owns the order
  // and the labels, this component only renders them.
  const navGroups = useMemo((): NavGroup[] => {
    return SIDEBAR_SECTION_GROUPS.map((group) => ({
      group,
      items: filteredNav.filter((item) => group.sections.includes(item.section)),
    })).filter((entry) => entry.items.length > 0);
  }, [filteredNav]);

  const isChildActive = (child: NavChild, siblings: NavChild[] = []): boolean => {
    const path = child.matchPath;
    const query = child.path.includes('?') ? child.path.split('?')[1] : '';

    if (location.pathname === path) {
      if (!query) return true;
      return location.search.includes(query);
    }

    if (!location.pathname.startsWith(`${path}/`)) return false;

    // Prefer a more-specific sibling (e.g. /settings/appearance over /settings).
    const hasMoreSpecificSibling = siblings.some(
      (sibling) =>
        sibling.matchPath !== path &&
        sibling.matchPath.startsWith(`${path}/`) &&
        (location.pathname === sibling.matchPath ||
          location.pathname.startsWith(`${sibling.matchPath}/`))
    );
    return !hasMoreSpecificSibling;
  };

  const isGroupActive = (item: NavItem): boolean => {
    if (item.children.some((child) => isChildActive(child, item.children))) return true;
    return pathMatches(location.pathname, item.path);
  };

  // Auto-expand groups whose route (or child route) is active, and un-collapse
  // any section that contains the active route — a collapsed section must never
  // hide the page you are currently on.
  useEffect(() => {
    setExpandedGroups((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const item of filteredNav) {
        if (item.children.length === 0) continue;
        if (isGroupActive(item) && !next[item.label]) {
          next[item.label] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    setCollapsedSections((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const { group, items } of navGroups) {
        if (!group.collapsible || !next[group.id]) continue;
        if (items.some(isGroupActive)) {
          next[group.id] = false;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [filteredNav, navGroups, location.pathname, location.search]);

  const toggleGroup = (label: string) => {
    setExpandedGroups((prev) => ({ ...prev, [label]: !prev[label] }));
  };

  const isSectionOpen = (group: SidebarSectionGroup): boolean =>
    !group.collapsible || !collapsedSections[group.id];

  const toggleSection = (group: SidebarSectionGroup) => {
    setCollapsedSections((prev) => ({ ...prev, [group.id]: !prev[group.id] }));
  };

  const commandEntries = useMemo(() => {
    const entries: Array<{ path: string; label: string; icon: string }> = [];
    for (const item of filteredNav) {
      entries.push({ path: item.path, label: item.label, icon: item.icon });
      for (const child of item.children) {
        entries.push({
          path: child.path,
          label: `${item.label} · ${child.label}`,
          icon: child.icon,
        });
      }
    }
    return entries;
  }, [filteredNav]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault();
      setCommandOpen(true);
    }
    // ⌘/ is owned by AIAssistHost singleton — do not open assist here.
    if (e.key === 'Escape') setCommandOpen(false);
  };

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown as unknown as EventListener);
    return () => window.removeEventListener('keydown', handleKeyDown as unknown as EventListener);
  }, []);

  const pageTitle = (() => {
    for (const item of filteredNav) {
      const activeChild = item.children.find((child) => isChildActive(child, item.children));
      if (activeChild) return activeChild.label;
      if (pathMatches(location.pathname, item.path)) return item.label;
    }
    return 'Dashboard';
  })();

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
      navigate('/auth/login', { replace: true });
    } finally {
      setSigningOut(false);
      setUserMenuOpen(false);
    }
  };

  const closeMobile = () => setMobileOpen(false);

  return (
    <div className="app-shell" onKeyDown={handleKeyDown}>
      <aside
        className={`app-shell-sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}
        role="navigation"
        aria-label="Main navigation"
      >
        <div className="sidebar-header">
          {!collapsed && (
            <a href="/dashboard" className="brand-link" aria-label="TNF Console">
              <span className="brand-icon">⚡</span>
              <span className="brand-text">The New Fuse</span>
            </a>
          )}
          <button
            className="collapse-toggle"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
          >
            {collapsed ? '▶' : '◀'}
          </button>
        </div>

        <nav className="sidebar-nav">
          {navGroups.map(({ group, items }) => {
            const open = isSectionOpen(group);
            const sectionLabelId = `nav-section-${group.id}`;

            return (
              <section
                key={group.id}
                className={`nav-section nav-section--${group.id}`}
                aria-labelledby={collapsed ? undefined : sectionLabelId}
                aria-label={collapsed ? group.label : undefined}
              >
                <div className="nav-section-header">
                  {collapsed ? (
                    <span className="nav-section-rule" aria-hidden="true" />
                  ) : group.collapsible ? (
                    <button
                      type="button"
                      id={sectionLabelId}
                      className="nav-section-toggle"
                      aria-expanded={open}
                      aria-controls={`${sectionLabelId}-items`}
                      title={group.description}
                      onClick={() => toggleSection(group)}
                    >
                      <span className="nav-section-label">{group.label}</span>
                      <span className="nav-section-chevron" aria-hidden="true">
                        {open ? '▾' : '▸'}
                      </span>
                    </button>
                  ) : (
                    <span
                      id={sectionLabelId}
                      className="nav-section-label"
                      title={group.description}
                    >
                      {group.label}
                    </span>
                  )}
                </div>

                {open && (
                  <ul id={`${sectionLabelId}-items`} className="nav-section-items" role="list">
                    {items.map((item) => {
                      const hasChildren = item.children.length > 0;
                      const groupActive = isGroupActive(item);
                      const expanded = !!expandedGroups[item.label];
                      const groupId = `nav-group-${item.label.replace(/\s+/g, '-').toLowerCase()}`;

                      return (
                        <li key={item.path} className={hasChildren ? 'nav-group' : undefined}>
                          <div
                            className={`nav-row ${hasChildren && !collapsed ? 'nav-row-with-toggle' : ''}`}
                          >
                            <NavLink
                              to={item.path}
                              className={() =>
                                `nav-link ${groupActive ? 'active' : ''} ${hasChildren ? 'nav-link-parent' : ''}`
                              }
                              title={collapsed ? item.label : undefined}
                              onClick={closeMobile}
                            >
                              <span className="nav-icon" aria-hidden="true">
                                {item.icon}
                              </span>
                              {!collapsed && <span className="nav-label">{item.label}</span>}
                            </NavLink>
                            {hasChildren && !collapsed && (
                              <button
                                type="button"
                                className="nav-expand-toggle"
                                aria-expanded={expanded}
                                aria-controls={groupId}
                                aria-label={`${expanded ? 'Collapse' : 'Expand'} ${item.label}`}
                                onClick={() => toggleGroup(item.label)}
                              >
                                {expanded ? '▾' : '▸'}
                              </button>
                            )}
                          </div>

                          {hasChildren && !collapsed && expanded && (
                            <ul id={groupId} className="nav-children" role="list">
                              {item.children.map((child) => (
                                <li key={child.path}>
                                  <NavLink
                                    to={child.path}
                                    className={() =>
                                      `nav-link nav-link-child ${
                                        isChildActive(child, item.children) ? 'active' : ''
                                      }`
                                    }
                                    onClick={closeMobile}
                                  >
                                    <span className="nav-icon" aria-hidden="true">
                                      {child.icon}
                                    </span>
                                    <span className="nav-label">{child.label}</span>
                                  </NavLink>
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          {!collapsed && user && (
            <div className="user-preview">
              <div className="user-avatar" aria-hidden="true">
                {displayName?.[0]?.toUpperCase() || user.email?.[0]?.toUpperCase() || 'U'}
              </div>
              <div className="user-info">
                <span className="user-name">{displayName || user.email}</span>
                <span className="user-role">{user.roles?.[0] || 'member'}</span>
              </div>
            </div>
          )}
        </div>
      </aside>

      {mobileOpen && <div className="sidebar-backdrop" onClick={closeMobile} aria-hidden="true" />}

      <button
        className="mobile-menu-toggle"
        onClick={() => setMobileOpen(true)}
        aria-label="Open navigation menu"
        aria-expanded={mobileOpen}
        aria-controls="sidebar"
      >
        ☰
      </button>

      <main className="app-shell-main" role="main">
        <header className="app-shell-topbar">
          <div className="topbar-left">
            <h1 className="page-title" id="page-title">
              {pageTitle}
            </h1>
          </div>

          <div className="topbar-right">
            <button
              className="cmd-palette-trigger"
              onClick={() => setCommandOpen(true)}
              aria-label="Open command palette (⌘K)"
            >
              <span className="cmd-icon">⌘</span>
              <span className="cmd-text">Search...</span>
              <kbd className="cmd-hint">⌘K</kbd>
            </button>

            <button
              type="button"
              id="ai-assistant"
              className={`gemini-workspace-trigger${shellLayout.geminiWorkspaceOpen ? ' is-active' : ''}`}
              onClick={() => toggleAIAssist()}
              aria-label={shellLayout.geminiWorkspaceOpen ? 'Close AI Assist' : 'Open AI Assist'}
              aria-pressed={shellLayout.geminiWorkspaceOpen}
              title="AI Assist (⌘/)"
              aria-controls="ai-assist-panel"
              aria-expanded={shellLayout.geminiWorkspaceOpen}
            >
              <span className="gemini-workspace-trigger-icon" aria-hidden="true">
                ✦
              </span>
              <span className="gemini-workspace-trigger-label">AI Assist</span>
              <kbd className="cmd-hint">⌘/</kbd>
            </button>

            <HitlControls />

            <button className="icon-btn" aria-label="Notifications">
              <span className="icon-btn-badge" aria-hidden="true">
                🔔
              </span>
            </button>

            <div className="user-menu" ref={userMenuRef}>
              <button
                className="user-menu-trigger"
                aria-label="User menu"
                aria-expanded={userMenuOpen}
                aria-haspopup="true"
                onClick={() => setUserMenuOpen((open) => !open)}
              >
                <div className="user-avatar" aria-hidden="true">
                  {displayName?.[0]?.toUpperCase() || user?.email?.[0]?.toUpperCase() || 'U'}
                </div>
                {!collapsed && <span className="user-name">{displayName || user?.email}</span>}
              </button>
              {userMenuOpen && (
                <div className="user-dropdown" role="menu">
                  <div className="dropdown-header">
                    <span>{displayName || user?.email}</span>
                    <small>{user?.roles?.[0] || 'member'}</small>
                  </div>
                  <NavLink
                    to="/user/profile"
                    className="dropdown-item"
                    role="menuitem"
                    onClick={() => setUserMenuOpen(false)}
                  >
                    👤 Profile
                  </NavLink>
                  <NavLink
                    to="/settings"
                    className="dropdown-item"
                    role="menuitem"
                    onClick={() => setUserMenuOpen(false)}
                  >
                    ⚙️ Settings
                  </NavLink>
                  <hr />
                  <button
                    className="dropdown-item danger"
                    role="menuitem"
                    disabled={signingOut}
                    onClick={() => {
                      void handleSignOut();
                    }}
                  >
                    {signingOut ? 'Signing out…' : '🚪 Sign out'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <Breadcrumbs />

        {/* Canvas and data-dense surfaces own their viewport: the shell drops
            its padding and its scroll container so the tool is not trapped in
            a 24px-padded, scroll-locked box (Phase 1 canvas violation). */}
        <div
          className={`app-shell-content ${isBleedSurface(location.pathname) ? 'app-shell-content--bleed' : ''}`}
          data-bleed={isBleedSurface(location.pathname) ? 'true' : undefined}
        >
          {children || <Outlet />}
        </div>
      </main>

      {commandOpen && (
        <div className="cmd-palette-overlay" onClick={() => setCommandOpen(false)}>
          <div
            className="cmd-palette"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
          >
            <div className="cmd-palette-header">
              <kbd>⌘K</kbd>
              <input
                type="text"
                placeholder="Type a command or search..."
                className="cmd-palette-input"
                autoFocus
                aria-label="Command palette input"
              />
            </div>
            <div className="cmd-palette-results">
              {commandEntries.map((item) => (
                <button
                  key={`${item.label}:${item.path}`}
                  className="cmd-result"
                  onClick={() => {
                    navigate(item.path);
                    setCommandOpen(false);
                  }}
                  role="option"
                >
                  <span>{item.icon}</span>
                  <span>{item.label}</span>
                  <kbd className="cmd-shortcut">{item.path}</kbd>
                </button>
              ))}
              <hr />
              <button
                className="cmd-result"
                role="option"
                onClick={() => {
                  navigate('/docs');
                  setCommandOpen(false);
                }}
              >
                <span>📖</span>
                <span>Open documentation</span>
                <kbd>?</kbd>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AppShell;
