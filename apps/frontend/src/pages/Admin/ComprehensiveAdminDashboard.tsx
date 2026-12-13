import { useAuthorization } from '@/hooks/useAuthorization';
import api from '@/services/api';
import axios, { type AxiosRequestConfig } from 'axios';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Bot,
  Building,
  CheckCircle,
  Clock,
  Database,
  FileText,
  Flag,
  HardDrive,
  Heart,
  LayoutGrid,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Server,
  Settings,
  Shield,
  Trash2,
  TrendingUp,
  Users,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

interface SystemMetrics {
  // Null means "no live source reported this" and renders as "Unavailable" —
  // never a fabricated placeholder value.
  totalUsers: number | null;
  activeUsers: number | null;
  totalWorkspaces: number | null;
  activeWorkspaces: number | null;
  totalAgents: number | null;
  runningAgents: number | null;
  systemUptime: string | null;
  serverHealth: 'healthy' | 'warning' | 'critical' | 'unavailable';
  memoryUsage: number | null;
  cpuUsage: number | null;
  diskUsage: number | null;
  networkTraffic: number | null;
  apiRequests: number | null;
  apiErrors: number | null;
  databaseConnections: number | null;
  cacheHitRate: number | null;
}

interface RecentActivity {
  id: string;
  type: 'user' | 'agent' | 'system' | 'security';
  user: string;
  action: string;
  timestamp: Date;
  status: 'success' | 'warning' | 'error';
}

interface Alert {
  id: string;
  level: 'info' | 'warning' | 'error' | 'critical';
  message: string;
  timestamp: Date;
  resolved: boolean;
}

interface RelayChannel {
  id: string;
  name: string;
  members?: string[];
}

interface RelayHealthResponse {
  status?: string;
  relay?: string;
  uptime?: number;
  agents?: number;
  channels?: number;
}

interface RelayActivityEvent {
  id?: string;
  streamId?: string;
  type?: string;
  eventType?: string;
  source?: string;
  channel?: string;
  content?: string;
  relayTimestamp?: number;
  originalTimestamp?: number;
  metadata?: Record<string, unknown>;
}

interface FederationGateMetricsResponse {
  window: {
    hours: number;
    dateFrom: string;
    dateTo: string;
    limit: number;
  };
  apiHandoff: {
    total: number;
    byOutcome: Record<string, number>;
    byCategory: Record<string, number>;
    byMode: Record<string, number>;
    topReasons: Array<{ reason: string; count: number }>;
  };
  broker: {
    available: boolean;
    metricsKey: string;
    counters: Record<string, number>;
  };
  timestamp: string;
}

type BrokerGateSummary = {
  allow: number;
  warn: number;
  deny: number;
  contextAvailable: number;
  contextUnavailable: number;
  contextStale: number;
  contextFresh: number;
  riskLow: number;
  riskMedium: number;
  riskHigh: number;
  riskCritical: number;
  riskHighOrCritical: number;
};

// Honesty rule: a metric with no live source is null and renders as
// "Unavailable" — never a fabricated placeholder (zeros, '0h', 'critical').
// This replaces the former hardcoded defaultMetrics fallback object, which
// rendered exactly those placeholders as if they were live status.
const numOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const pctOrNull = (value: unknown): number | null => {
  const n = numOrNull(value);
  return n === null ? null : Math.max(0, Math.min(100, Math.round(n)));
};

const fmtCount = (value: number | null | undefined): string =>
  value === null || value === undefined ? 'Unavailable' : value.toLocaleString();

const fmtValue = (value: number | null | undefined): string =>
  value === null || value === undefined ? 'Unavailable' : String(value);

const RelayMetricCard = ({
  title,
  value,
  subtitle,
}: {
  title: string;
  value: string | number;
  subtitle: string;
}) => (
  <div className="bg-white rounded-md shadow-sm border border-slate-200/70 p-4 border-l-4 border-l-indigo-500">
    <div className="text-2xl font-bold text-gray-900">{value}</div>
    <div className="text-sm text-slate-700">{title}</div>
    <div className="text-xs text-slate-500 mt-1">{subtitle}</div>
  </div>
);

const readCounter = (counters: Record<string, number>, key: string) => Number(counters[key] || 0);

export default function ComprehensiveAdminDashboard() {
  const { isSuperAdmin, userRole } = useAuthorization();
  // No localhost fallback: a hosted page must never present a local-machine
  // address as system status. Without VITE_RELAY_HTTP_URL the relay is not
  // configured and every relay surface reads "Unavailable".
  const relayHttpBase = useMemo(
    () =>
      (import.meta.env.VITE_RELAY_HTTP_URL as string | undefined)?.replace(/\/$/, '') || null,
    []
  );
  const relayConfigured = relayHttpBase !== null;
  const relayWsUrl = useMemo(() => {
    const fromEnv = (import.meta.env.VITE_RELAY_WS_URL as string | undefined)?.trim();
    if (fromEnv) return fromEnv;
    return relayHttpBase ? `${relayHttpBase.replace(/^http/i, 'ws')}/ws` : null;
  }, [relayHttpBase]);

  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [recentActivities, setRecentActivities] = useState<RecentActivity[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [timeRange, setTimeRange] = useState<'1h' | '24h' | '7d' | '30d'>('24h');
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [relayConnected, setRelayConnected] = useState(false);
  const [relayReachable, setRelayReachable] = useState(false);
  const [activityPersistenceAvailable, setActivityPersistenceAvailable] = useState(false);
  const [relayChannels, setRelayChannels] = useState<RelayChannel[]>([]);
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [channelQuery, setChannelQuery] = useState('');
  const [networkEventsCount, setNetworkEventsCount] = useState(0);
  const [federationGateMetrics, setFederationGateMetrics] =
    useState<FederationGateMetricsResponse | null>(null);
  const [adminMetricsAvailable, setAdminMetricsAvailable] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const eventIdCounterRef = useRef(0);
  const loadInFlightRef = useRef(false);

  const formatTimestamp = (date: Date) => {
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const minutes = Math.floor(diff / 60000);

    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  };

  const getActivityIcon = (type: RecentActivity['type']) => {
    const icons = {
      user: <Users className="h-5 w-5 text-blue-500" />,
      agent: <Bot className="h-5 w-5 text-green-500" />,
      system: <Server className="h-5 w-5 text-muted-foreground" />,
      security: <Shield className="h-5 w-5 text-red-500" />,
    };
    return icons[type];
  };

  const getAlertIcon = (level: Alert['level']) => {
    const icons = {
      info: <AlertCircle className="h-5 w-5 text-blue-500" />,
      warning: <AlertCircle className="h-5 w-5 text-yellow-500" />,
      error: <XCircle className="h-5 w-5 text-red-500" />,
      critical: <XCircle className="h-5 w-5 text-red-700" />,
    };
    return icons[level];
  };

  const toRecentActivity = useCallback((event: RelayActivityEvent): RecentActivity => {
    const source = event.source || 'relay';
    const content = String(event.content || '').trim();
    const messageText = content.length > 100 ? `${content.slice(0, 100)}...` : content;
    const eventLabel = event.eventType || event.type || 'activity';
    const lower = `${source} ${eventLabel} ${content}`.toLowerCase();

    const type: RecentActivity['type'] = lower.includes('agent')
      ? 'agent'
      : lower.includes('security') || lower.includes('auth')
        ? 'security'
        : lower.includes('user')
          ? 'user'
          : 'system';

    const status: RecentActivity['status'] =
      lower.includes('error') || lower.includes('failed')
        ? 'error'
        : lower.includes('warn')
          ? 'warning'
          : 'success';

    return {
      id: event.id || event.streamId || `evt-${Date.now()}-${++eventIdCounterRef.current}`,
      type,
      user: source,
      action: messageText ? `${eventLabel}: ${messageText}` : eventLabel,
      timestamp: new Date(event.relayTimestamp || event.originalTimestamp || Date.now()),
      status,
    };
  }, []);

  const getCountByRange = (range: '1h' | '24h' | '7d' | '30d') => {
    if (range === '1h') return 30;
    if (range === '24h') return 100;
    if (range === '7d') return 250;
    return 500;
  };

  const getHoursByRange = (range: '1h' | '24h' | '7d' | '30d') => {
    if (range === '1h') return 1;
    if (range === '24h') return 24;
    if (range === '7d') return 24 * 7;
    return 24 * 7;
  };

  const brokerGateSummary = useMemo<BrokerGateSummary | null>(() => {
    if (!federationGateMetrics) return null;
    const counters = federationGateMetrics.broker.counters || {};
    const riskLow = readCounter(counters, 'twip_context_risk:low');
    const riskMedium = readCounter(counters, 'twip_context_risk:medium');
    const riskHigh = readCounter(counters, 'twip_context_risk:high');
    const riskCritical = readCounter(counters, 'twip_context_risk:critical');
    return {
      allow: readCounter(counters, 'outcome:allow'),
      warn: readCounter(counters, 'outcome:warn'),
      deny: readCounter(counters, 'outcome:deny'),
      contextAvailable: readCounter(counters, 'twip_context_available:true'),
      contextUnavailable: readCounter(counters, 'twip_context_available:false'),
      contextStale: readCounter(counters, 'twip_context_stale:true'),
      contextFresh: readCounter(counters, 'twip_context_stale:false'),
      riskLow,
      riskMedium,
      riskHigh,
      riskCritical,
      riskHighOrCritical: riskHigh + riskCritical,
    };
  }, [federationGateMetrics]);

  const loadDashboardData = useCallback(async () => {
    if (loadInFlightRef.current) return;
    loadInFlightRef.current = true;
    setLoading(true);
    if (metrics) setRefreshing(true);
    setError(null);

    try {
      const activityCount = getCountByRange(timeRange);
      const activityPath = `/activity/recent?count=${activityCount}${selectedChannelId ? `&channel=${encodeURIComponent(selectedChannelId)}` : ''}`;
      const relayGet = (path: string) =>
        relayHttpBase
          ? axios.get(`${relayHttpBase}${path}`)
          : Promise.reject(new Error('Relay not configured'));

      const [
        healthResult,
        channelsResult,
        agentsResult,
        activityResult,
        adminMetricsResult,
        federationGateResult,
      ] = await Promise.allSettled([
        relayGet('/health'),
        relayGet('/channels'),
        relayGet('/agents'),
        relayGet(activityPath),
        api.get('/api/admin/metrics/dashboard', { _silent: true } as AxiosRequestConfig),
        api.get(
          `/api/admin/metrics/federation-gates?hours=${getHoursByRange(timeRange)}&limit=200`,
          { _silent: true } as AxiosRequestConfig
        ),
      ]);

      const relayHealth: RelayHealthResponse | null =
        healthResult.status === 'fulfilled'
          ? (healthResult.value.data as RelayHealthResponse)
          : null;

      const channels: RelayChannel[] =
        channelsResult.status === 'fulfilled'
          ? ((channelsResult.value.data as RelayChannel[]) ?? [])
          : [];

      const agents: unknown[] =
        agentsResult.status === 'fulfilled' ? ((agentsResult.value.data as unknown[]) ?? []) : [];

      let activityEvents: RelayActivityEvent[] = [];
      if (activityResult.status === 'fulfilled') {
        const payload = (activityResult.value.data ?? {}) as { events?: RelayActivityEvent[] };
        activityEvents = Array.isArray(payload.events) ? payload.events : [];
        setActivityPersistenceAvailable(true);
      } else {
        setActivityPersistenceAvailable(false);
      }

      let adminMetrics: any = null;
      if (adminMetricsResult.status === 'fulfilled') {
        adminMetrics = adminMetricsResult.value.data;
        setAdminMetricsAvailable(true);
      } else {
        setAdminMetricsAvailable(false);
      }
      if (federationGateResult.status === 'fulfilled') {
        setFederationGateMetrics(federationGateResult.value.data as FederationGateMetricsResponse);
      } else {
        setFederationGateMetrics(null);
      }

      const uptimeSeconds = numOrNull(relayHealth?.uptime);
      const systemUptime =
        uptimeSeconds === null
          ? null
          : uptimeSeconds >= 3600
            ? `${Math.floor(uptimeSeconds / 3600)}h`
            : `${Math.floor(uptimeSeconds / 60)}m`;

      // Every field is sourced or null; null renders as "Unavailable".
      // (activeWorkspaces was previously fabricated as 65% of the workflow
      // total — there is no such source, so it stays null unless reported.)
      const mergedMetrics: SystemMetrics = {
        totalUsers: numOrNull(adminMetrics?.users?.total),
        activeUsers: numOrNull(adminMetrics?.users?.active),
        totalWorkspaces: numOrNull(adminMetrics?.workflows?.total),
        activeWorkspaces: numOrNull(
          adminMetrics?.workflows?.active ?? adminMetrics?.workspaces?.active
        ),
        totalAgents:
          numOrNull(adminMetrics?.agents?.total) ??
          (agentsResult.status === 'fulfilled' ? agents.length : null),
        runningAgents: numOrNull(adminMetrics?.agents?.active ?? relayHealth?.agents),
        systemUptime,
        serverHealth: !relayHealth
          ? 'unavailable'
          : relayHealth.status === 'ok'
            ? 'healthy'
            : 'warning',
        memoryUsage: pctOrNull(adminMetrics?.system?.memory?.percentage),
        cpuUsage: pctOrNull(adminMetrics?.system?.cpu?.usage),
        diskUsage: pctOrNull(adminMetrics?.system?.disk?.usage),
        networkTraffic: activityResult.status === 'fulfilled' ? activityEvents.length : null,
        apiRequests:
          numOrNull(adminMetrics?.auditLogs?.total) ??
          (activityResult.status === 'fulfilled' ? activityEvents.length : null),
        apiErrors:
          activityResult.status === 'fulfilled'
            ? activityEvents.filter((e) => {
                const label =
                  `${e.type || ''} ${e.eventType || ''} ${e.content || ''}`.toLowerCase();
                return label.includes('error') || label.includes('fail');
              }).length
            : null,
        databaseConnections: numOrNull(adminMetrics?.system?.database?.connections),
        cacheHitRate: pctOrNull(adminMetrics?.system?.cache?.hitRate),
      };

      setRelayReachable(relayConfigured && !!relayHealth);
      setRelayChannels(channels);
      if (!selectedChannelId && channels.length > 0) {
        setSelectedChannelId(channels[0].id);
      }
      setMetrics(mergedMetrics);

      const mappedActivities = activityEvents.slice(0, 12).map(toRecentActivity);
      setRecentActivities(mappedActivities);
      setNetworkEventsCount(activityEvents.length);

      const derivedAlerts: Alert[] = [];
      if (relayConfigured && !relayHealth) {
        derivedAlerts.push({
          id: 'relay-offline',
          level: 'critical',
          message: 'Relay health check failed — the configured relay did not respond.',
          timestamp: new Date(),
          resolved: false,
        });
      }
      if (!activityEvents.length) {
        derivedAlerts.push({
          id: 'no-activity',
          level: 'warning',
          message: 'No recent relay activity found for selected window.',
          timestamp: new Date(),
          resolved: false,
        });
      }
      if (!activityPersistenceAvailable) {
        derivedAlerts.push({
          id: 'activity-persistence',
          level: 'warning',
          message: 'Activity persistence endpoint is unavailable or disabled.',
          timestamp: new Date(),
          resolved: false,
        });
      }
      if (
        federationGateResult.status === 'fulfilled' &&
        Number(
          (federationGateResult.value.data as FederationGateMetricsResponse)?.apiHandoff?.byOutcome
            ?.deny || 0
        ) > 0
      ) {
        const denyCount = Number(
          (federationGateResult.value.data as FederationGateMetricsResponse)?.apiHandoff?.byOutcome
            ?.deny || 0
        );
        derivedAlerts.push({
          id: 'federation-gate-deny',
          level: denyCount > 10 ? 'error' : 'warning',
          message: `Federation gate deny events detected: ${denyCount} in selected window.`,
          timestamp: new Date(),
          resolved: false,
        });
      }
      if (federationGateResult.status === 'fulfilled') {
        const gatePayload = federationGateResult.value.data as FederationGateMetricsResponse;
        const counters = gatePayload?.broker?.counters || {};
        const highRiskCount =
          Number(counters['twip_context_risk:high'] || 0) +
          Number(counters['twip_context_risk:critical'] || 0);
        if (highRiskCount > 0) {
          derivedAlerts.push({
            id: 'twip-context-risk-high',
            level: highRiskCount > 20 ? 'error' : 'warning',
            message: `Broker TWIP context high/critical risk signals detected: ${highRiskCount}.`,
            timestamp: new Date(),
            resolved: false,
          });
        }
        const staleContextCount = Number(counters['twip_context_stale:true'] || 0);
        if (staleContextCount > 0) {
          derivedAlerts.push({
            id: 'twip-context-stale',
            level: staleContextCount > 20 ? 'error' : 'warning',
            message: `Broker stale TWIP context signals detected: ${staleContextCount}.`,
            timestamp: new Date(),
            resolved: false,
          });
        }
      }
      setAlerts(derivedAlerts);
      setLastUpdated(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard data');
    } finally {
      setLoading(false);
      setRefreshing(false);
      loadInFlightRef.current = false;
    }
  }, [metrics, relayHttpBase, selectedChannelId, timeRange, toRecentActivity]);

  const connectRelaySocket = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;
    if (!relayWsUrl) {
      setRelayConnected(false);
      return;
    }

    try {
      const ws = new WebSocket(relayWsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setRelayConnected(true);
        ws.send(
          JSON.stringify({
            id: `admin-${Date.now()}`,
            type: 'CHANNEL_LIST',
            source: 'super-admin-dashboard',
            payload: {},
            timestamp: Date.now(),
          })
        );
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            payload?: { channels?: RelayChannel[] };
          };
          if (msg.type === 'CHANNEL_LIST' && Array.isArray(msg.payload?.channels)) {
            setRelayChannels(msg.payload.channels);
          }
        } catch {
          // Ignore parse errors for non-json relay payloads.
        }
      };

      ws.onerror = () => {
        setRelayConnected(false);
      };

      ws.onclose = () => {
        setRelayConnected(false);
      };
    } catch {
      setRelayConnected(false);
    }
  }, [relayWsUrl]);

  const disconnectRelaySocket = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setRelayConnected(false);
  }, []);

  const sendRelayControl = useCallback(
    async (type: 'CHANNEL_PAUSE' | 'CHANNEL_RESUME') => {
      if (!selectedChannelId) return;
      setActionBusy(true);
      try {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          connectRelaySocket();
        }

        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          throw new Error('Relay socket is not connected');
        }

        wsRef.current.send(
          JSON.stringify({
            id: `admin-control-${Date.now()}`,
            type,
            source: 'super-admin-dashboard',
            channel: selectedChannelId,
            payload: { channelId: selectedChannelId },
            timestamp: Date.now(),
          })
        );

        await loadDashboardData();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Control action failed');
        setErrorBanner(err instanceof Error ? err.message : 'Control action failed');
      } finally {
        setActionBusy(false);
      }
    },
    [connectRelaySocket, loadDashboardData, selectedChannelId]
  );

  const confirmDeleteChannel = useCallback(async () => {
    const selectedChannel = relayChannels.find((ch) => ch.id === selectedChannelId);
    if (!selectedChannel || !isSuperAdmin) return;
    if (deleteConfirmText.trim() !== selectedChannel.name.trim()) {
      setError('Channel name confirmation mismatch. Deletion blocked.');
      setErrorBanner('Channel name confirmation mismatch. Deletion blocked.');
      return;
    }

    setActionBusy(true);
    try {
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        connectRelaySocket();
      }
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        throw new Error('Relay socket is not connected');
      }

      wsRef.current.send(
        JSON.stringify({
          id: `admin-delete-${Date.now()}`,
          type: 'CHANNEL_DELETE',
          source: 'super-admin-dashboard',
          channel: selectedChannelId,
          payload: { channelId: selectedChannelId },
          timestamp: Date.now(),
        })
      );

      setDeleteConfirmOpen(false);
      setDeleteConfirmText('');
      await loadDashboardData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Channel delete failed');
      setErrorBanner(err instanceof Error ? err.message : 'Channel delete failed');
    } finally {
      setActionBusy(false);
    }
  }, [
    connectRelaySocket,
    deleteConfirmText,
    isSuperAdmin,
    loadDashboardData,
    relayChannels,
    selectedChannelId,
  ]);

  useEffect(() => {
    connectRelaySocket();
    void loadDashboardData();
    return () => {
      disconnectRelaySocket();
    };
  }, [connectRelaySocket, disconnectRelaySocket, loadDashboardData]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      void loadDashboardData();
    }, 15000);
    return () => clearInterval(interval);
  }, [autoRefresh, loadDashboardData]);

  useEffect(() => {
    if (!errorBanner) return;
    const timer = setTimeout(() => setErrorBanner(null), 7000);
    return () => clearTimeout(timer);
  }, [errorBanner]);

  const filteredChannels = useMemo(() => {
    const query = channelQuery.trim().toLowerCase();
    const list = relayChannels.slice().sort((a, b) => a.name.localeCompare(b.name));
    if (!query) return list;
    return list.filter(
      (channel) =>
        channel.name.toLowerCase().includes(query) || channel.id.toLowerCase().includes(query)
    );
  }, [channelQuery, relayChannels]);

  const isDataStale = useMemo(() => {
    const ageMs = Date.now() - lastUpdated.getTime();
    return ageMs > 60000;
  }, [lastUpdated]);

  const copyToClipboard = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus(`${label} copied`);
      setTimeout(() => setCopyStatus(null), 1500);
    } catch {
      setCopyStatus('Copy failed');
      setTimeout(() => setCopyStatus(null), 1500);
    }
  };

  const adminGroups = [
    {
      title: 'Operations',
      description: 'Daily control surfaces for users and agents.',
      items: [
        {
          title: 'User Management',
          description: 'Manage users, roles, and permissions',
          icon: <Users className="h-6 w-6" />,
          link: '/admin/user-management',
          color: 'bg-blue-500',
          count:
            adminMetricsAvailable && metrics?.totalUsers != null
              ? metrics.totalUsers
              : 'Unavailable',
        },
        {
          title: 'Agent Management',
          description: 'Monitor and control AI agents',
          icon: <Bot className="h-6 w-6" />,
          link: '/admin/agent-management',
          color: 'bg-green-500',
          count:
            adminMetricsAvailable && metrics?.runningAgents != null
              ? metrics.runningAgents
              : 'Unavailable',
        },
        {
          title: 'Feature Flags',
          description: 'Toggle features and experiments',
          icon: <Flag className="h-6 w-6" />,
          link: '/admin/feature-flags',
          color: 'bg-teal-500',
        },
      ],
    },
    {
      title: 'Observability',
      description: 'Live health, usage, and audit surfaces.',
      items: [
        {
          title: 'System Metrics',
          description: 'Real-time performance monitoring',
          icon: <BarChart3 className="h-6 w-6" />,
          link: '/admin/system-metrics',
          color: 'bg-purple-500',
          count:
            adminMetricsAvailable && metrics?.cpuUsage != null
              ? `${metrics.cpuUsage}%`
              : 'Unavailable',
        },
        {
          title: 'API Analytics',
          description: 'API usage and performance stats',
          icon: <Activity className="h-6 w-6" />,
          link: '/admin/api-analytics',
          color: 'bg-orange-500',
          count:
            adminMetricsAvailable && metrics?.apiRequests != null
              ? metrics.apiRequests
              : 'Unavailable',
        },
        {
          title: 'Audit Logs',
          description: 'View system activity logs',
          icon: <FileText className="h-6 w-6" />,
          link: '/admin/audit-logs',
          color: 'bg-yellow-500',
        },
        {
          title: 'System Health',
          description: 'Infrastructure monitoring',
          icon: <Heart className="h-6 w-6" />,
          link: '/admin/system-health',
          color: 'bg-pink-500',
        },
        {
          title: 'Visualizers',
          description: 'Every registered visualizer, aggregated by modality',
          icon: <LayoutGrid className="h-6 w-6" />,
          link: '/admin/visualizers',
          color: 'bg-cyan-500',
        },
        {
          title: 'Edge Components',
          description: 'Hub-registered installations and their registration state',
          icon: <Server className="h-6 w-6" />,
          link: '/admin/edge-components',
          color: 'bg-emerald-500',
        },
      ],
    },
    {
      title: 'Data & Recovery',
      description: 'Core data operations and resilience.',
      items: [
        {
          title: 'Database Admin',
          description: 'Database queries and management',
          icon: <Database className="h-6 w-6" />,
          link: '/admin/database',
          color: 'bg-indigo-500',
          count:
            adminMetricsAvailable && metrics?.databaseConnections != null
              ? metrics.databaseConnections
              : 'Unavailable',
        },
        {
          title: 'Backup & Restore',
          description: 'Data backup and recovery',
          icon: <HardDrive className="h-6 w-6" />,
          link: '/admin/backup-restore',
          color: 'bg-red-500',
        },
      ],
    },
    {
      title: 'Security & Configuration',
      description: 'Sensitive settings and access controls.',
      items: [
        {
          title: 'Configuration',
          description: 'System configuration management',
          icon: <Settings className="h-6 w-6" />,
          link: '/admin/configuration',
          color: 'bg-gray-500',
        },
        {
          title: 'Harness credentials',
          description: 'Rotate provider keys for whichever harness staffs the runtime',
          icon: <Shield className="h-6 w-6" />,
          link: '/admin/harness-credentials',
          color: 'bg-emerald-600',
        },
      ],
    },
  ];

  if (loading && !metrics) {
    return (
      <div className="p-4 max-w-7xl mx-auto space-y-8 animate-pulse">
        <div className="h-12 bg-gray-200 dark:bg-gray-700 rounded w-1/3 mb-8"></div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 bg-gray-200 dark:bg-gray-700 rounded-md"></div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 max-w-7xl mx-auto flex items-center justify-center min-h-[400px]">
        <div className="text-center bg-red-50 border border-red-200 p-4 rounded-md">
          <AlertCircle className="h-12 w-12 text-red-500 mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-red-800 mb-2">Failed to Load Data</h2>
          <p className="text-red-600 mb-6">{error}</p>
          <button
            onClick={() => {
              setError(null);
              void loadDashboardData();
            }}
            className="bg-red-600 text-white px-3 py-2 rounded-md hover:bg-red-700 transition-colors flex items-center mx-auto"
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Retry
          </button>
        </div>
      </div>
    );
  }

  const selectedChannel = relayChannels.find((ch) => ch.id === selectedChannelId);
  const selectedChannelName = selectedChannel?.name || 'No channel selected';

  return (
    <div className="p-4 max-w-[1400px] mx-auto bg-slate-50 min-h-screen">
      <div className="mb-8">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900 mb-2 flex items-center">
              <Shield className="h-8 w-8 mr-3 text-blue-600" />
              Super Admin Control Panel
            </h1>
            <p className="text-slate-600">
              Comprehensive platform management and network orchestration
            </p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <select
              value={timeRange}
              onChange={(e) => setTimeRange(e.target.value as '1h' | '24h' | '7d' | '30d')}
              className="px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500"
            >
              <option value="1h">Last Hour</option>
              <option value="24h">Last 24 Hours</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
            </select>
            <button
              onClick={() => setAutoRefresh((prev) => !prev)}
              className={`px-4 py-2 rounded-md transition-colors ${autoRefresh ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'bg-gray-200 text-gray-800 hover:bg-gray-300'}`}
            >
              Auto Refresh: {autoRefresh ? 'On' : 'Off'}
            </button>
            <button
              onClick={() => void loadDashboardData()}
              className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 transition-colors flex items-center"
              disabled={loading}
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground mt-2 flex-wrap">
          <span>Last updated: {lastUpdated.toLocaleTimeString()}</span>
          {refreshing && <span className="text-emerald-600">Syncing live data</span>}
          {isDataStale && !refreshing && <span className="text-amber-600">Data may be stale</span>}
          {copyStatus && <span className="text-blue-600">{copyStatus}</span>}
        </div>
      </div>

      {errorBanner && (
        <div className="mb-6 bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded-md flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" />
            <span className="text-sm">{errorBanner}</span>
          </div>
          <button
            onClick={() => setErrorBanner(null)}
            className="text-xs text-red-700 hover:text-red-900"
          >
            Dismiss
          </button>
        </div>
      )}

      {metrics && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mb-8">
          <div className="xl:col-span-2 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white rounded-md border border-slate-200/70 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <Users className="h-5 w-5 text-blue-600" />
                <TrendingUp className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="text-2xl font-semibold text-slate-900">
                {fmtCount(metrics.totalUsers)}
              </div>
              <div className="text-xs text-slate-500">Total Users</div>
              <div className="mt-2 text-xs text-slate-500">
                {metrics.activeUsers === null
                  ? 'Active count unavailable'
                  : `${metrics.activeUsers} active right now`}
              </div>
            </div>
            <div className="bg-white rounded-md border border-slate-200/70 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <Bot className="h-5 w-5 text-emerald-600" />
                <Activity className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="text-2xl font-semibold text-slate-900">
                {fmtValue(metrics.totalAgents)}
              </div>
              <div className="text-xs text-slate-500">Total Agents</div>
              <div className="mt-2 text-xs text-slate-500">
                {metrics.runningAgents === null
                  ? 'Running count unavailable'
                  : `${metrics.runningAgents} running`}
              </div>
            </div>
            <div className="bg-white rounded-md border border-slate-200/70 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <BarChart3 className="h-5 w-5 text-indigo-600" />
                <TrendingUp className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="text-2xl font-semibold text-slate-900">
                {fmtCount(metrics.apiRequests)}
              </div>
              <div className="text-xs text-slate-500">API Requests</div>
              <div className="mt-2 text-xs text-slate-500">
                {metrics.apiErrors === null
                  ? 'Error count unavailable'
                  : `${metrics.apiErrors} flagged errors`}
              </div>
            </div>
            <div className="bg-white rounded-md border border-slate-200/70 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <Building className="h-5 w-5 text-orange-600" />
                <Activity className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="text-2xl font-semibold text-slate-900">
                {fmtValue(metrics.totalWorkspaces)}
              </div>
              <div className="text-xs text-slate-500">Workspaces</div>
              <div className="mt-2 text-xs text-slate-500">
                {metrics.activeWorkspaces === null
                  ? 'Active count unavailable'
                  : `${metrics.activeWorkspaces} active`}
              </div>
            </div>
          </div>
          <div
            className={`rounded-md border p-4 shadow-sm ${
              metrics.serverHealth === 'healthy'
                ? 'bg-emerald-50 border-emerald-200'
                : metrics.serverHealth === 'warning'
                  ? 'bg-amber-50 border-amber-200'
                  : metrics.serverHealth === 'critical'
                    ? 'bg-rose-50 border-rose-200'
                    : 'bg-slate-100 border-slate-200'
            }`}
          >
            <div className="flex items-center gap-3 mb-4">
              {metrics.serverHealth === 'healthy' ? (
                <Heart className="h-5 w-5 text-emerald-600" />
              ) : metrics.serverHealth === 'warning' ? (
                <AlertCircle className="h-5 w-5 text-amber-600" />
              ) : metrics.serverHealth === 'critical' ? (
                <XCircle className="h-5 w-5 text-rose-600" />
              ) : (
                <AlertCircle className="h-5 w-5 text-slate-400" />
              )}
              <div>
                <div className="text-sm text-slate-400">System Status</div>
                <div className="text-lg font-semibold text-slate-900 capitalize">
                  {metrics.serverHealth === 'unavailable' ? 'Unavailable' : metrics.serverHealth}
                </div>
              </div>
            </div>
            <div className="text-xs text-slate-400">
              Uptime: {metrics.systemUptime ?? 'Unavailable'}
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                  <span>CPU</span>
                  <span>{metrics.cpuUsage === null ? 'Unavailable' : `${metrics.cpuUsage}%`}</span>
                </div>
                <div className="h-2 rounded-full bg-slate-800">
                  <div
                    className="h-2 rounded-full bg-indigo-500"
                    style={{ width: `${metrics.cpuUsage ?? 0}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                  <span>Memory</span>
                  <span>
                    {metrics.memoryUsage === null ? 'Unavailable' : `${metrics.memoryUsage}%`}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-800">
                  <div
                    className="h-2 rounded-full bg-emerald-500"
                    style={{ width: `${metrics.memoryUsage ?? 0}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                  <span>Disk</span>
                  <span>{metrics.diskUsage === null ? 'Unavailable' : `${metrics.diskUsage}%`}</span>
                </div>
                <div className="h-2 rounded-full bg-slate-800">
                  <div
                    className="h-2 rounded-full bg-amber-500"
                    style={{ width: `${metrics.diskUsage ?? 0}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mb-8">
        <div className="xl:col-span-2 bg-white rounded-md shadow-sm border border-slate-200/70 p-4">
          <div className="flex items-center justify-between flex-wrap gap-4 mb-4">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Network Activity Control</h2>
              <p className="text-sm text-slate-400">
                Manage relay channels, sockets, and action controls.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mb-4">
            <RelayMetricCard
              title="Relay API"
              value={!relayConfigured ? 'Unavailable' : relayReachable ? 'Online' : 'Offline'}
              subtitle={
                !relayConfigured
                  ? 'Relay not configured'
                  : relayReachable
                    ? 'Health check OK'
                    : 'Health check failed'
              }
            />
            <RelayMetricCard
              title="Relay Socket"
              value={
                !relayConfigured ? 'Unavailable' : relayConnected ? 'Connected' : 'Disconnected'
              }
              subtitle={
                !relayConfigured
                  ? 'Relay not configured'
                  : relayConnected
                    ? 'Socket open'
                    : 'Open socket to send controls'
              }
            />
            <RelayMetricCard
              title="Activity Stream"
              value={activityPersistenceAvailable ? 'Enabled' : 'Unavailable'}
              subtitle="/activity/recent"
            />
            <RelayMetricCard
              title="Channels"
              value={relayChannels.length}
              subtitle="Available relay channels"
            />
            <RelayMetricCard
              title="Agents"
              value={metrics?.runningAgents ?? 'Unavailable'}
              subtitle="Observed active agents"
            />
            <RelayMetricCard
              title="Events"
              value={networkEventsCount}
              subtitle={`Window: ${timeRange}`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block text-sm text-slate-700 mb-2">Relay Channel</label>
              <input
                type="text"
                value={channelQuery}
                onChange={(e) => setChannelQuery(e.target.value)}
                placeholder="Search channels..."
                className="w-full px-3 py-2 border border-slate-200 rounded-md mb-2 focus:ring-2 focus:ring-blue-500"
              />
              <select
                value={selectedChannelId}
                onChange={(e) => setSelectedChannelId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-md focus:ring-2 focus:ring-blue-500"
              >
                {filteredChannels.length === 0 ? (
                  <option value="">No channels</option>
                ) : (
                  filteredChannels.map((channel) => (
                    <option key={channel.id} value={channel.id}>
                      {channel.name} ({channel.id})
                    </option>
                  ))
                )}
              </select>
              <p className="text-xs text-slate-400 mt-1">Selected: {selectedChannelName}</p>
              {relayChannels.length !== filteredChannels.length && (
                <p className="text-[11px] text-slate-400 mt-1">
                  Showing {filteredChannels.length} of {relayChannels.length}
                </p>
              )}
            </div>

            <div className="flex gap-2 flex-wrap">
              <button
                onClick={relayConnected ? disconnectRelaySocket : connectRelaySocket}
                disabled={!relayConfigured}
                className={`px-3 py-2 rounded-md text-white flex items-center disabled:opacity-50 ${relayConnected ? 'bg-slate-700 hover:bg-slate-800' : 'bg-indigo-600 hover:bg-indigo-700'}`}
              >
                {relayConnected ? (
                  <WifiOff className="h-4 w-4 mr-2" />
                ) : (
                  <Wifi className="h-4 w-4 mr-2" />
                )}
                {relayConnected ? 'Disconnect Socket' : 'Connect Socket'}
              </button>
              <button
                onClick={() => void sendRelayControl('CHANNEL_PAUSE')}
                disabled={!selectedChannelId || actionBusy}
                className="px-3 py-2 rounded-md text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 flex items-center"
              >
                <PauseCircle className="h-4 w-4 mr-2" />
                Pause
              </button>
              <button
                onClick={() => void sendRelayControl('CHANNEL_RESUME')}
                disabled={!selectedChannelId || actionBusy}
                className="px-3 py-2 rounded-md text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 flex items-center"
              >
                <PlayCircle className="h-4 w-4 mr-2" />
                Resume
              </button>
              <button
                onClick={() => setDeleteConfirmOpen(true)}
                disabled={!selectedChannelId || actionBusy || !isSuperAdmin}
                className="px-3 py-2 rounded-md text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 flex items-center"
                title={
                  isSuperAdmin
                    ? 'Delete selected channel'
                    : `Delete is restricted to SUPER_ADMIN (current role: ${userRole || 'unknown'})`
                }
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Delete
              </button>
            </div>

            {relayConfigured && relayHttpBase && relayWsUrl && (
              <div className="flex flex-col gap-2 text-xs text-slate-400">
                <div className="flex items-center justify-between gap-2">
                  <span>Relay HTTP</span>
                <button
                  onClick={() => void copyToClipboard(relayHttpBase, 'Relay HTTP')}
                  className="text-blue-600 hover:text-blue-700"
                >
                  Copy
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>Relay WS</span>
                  <button
                    onClick={() => void copyToClipboard(relayWsUrl, 'Relay WS')}
                    className="text-blue-600 hover:text-blue-700"
                  >
                    Copy
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-md shadow-sm border border-slate-200/70 p-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-slate-900">System Alerts</h3>
            <AlertCircle className="h-5 w-5 text-slate-400" />
          </div>
          <div className="space-y-4">
            {alerts.filter((a) => !a.resolved).length === 0 ? (
              <div className="text-center py-8 text-slate-400">
                <CheckCircle className="h-12 w-12 mx-auto mb-2 text-emerald-500" />
                <p>No active alerts</p>
              </div>
            ) : (
              alerts
                .filter((a) => !a.resolved)
                .map((alert) => (
                  <div
                    key={alert.id}
                    className={`p-4 rounded-md border-l-4 ${
                      alert.level === 'critical'
                        ? 'bg-rose-50 border-rose-500'
                        : alert.level === 'error'
                          ? 'bg-rose-50 border-rose-400'
                          : alert.level === 'warning'
                            ? 'bg-amber-50 border-amber-500'
                            : 'bg-blue-50 border-blue-500'
                    }`}
                  >
                    <div className="flex items-start space-x-3">
                      {getAlertIcon(alert.level)}
                      <div className="flex-1">
                        <div className="text-sm font-semibold capitalize">{alert.level}</div>
                        <div className="text-sm text-slate-700 mt-1">{alert.message}</div>
                        <div className="text-xs text-slate-400 mt-2">
                          {formatTimestamp(alert.timestamp)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
            )}
          </div>
          {alerts.filter((a) => !a.resolved).length > 0 && (
            <Link
              to="/admin/system-health"
              className="block text-center mt-4 text-blue-600 hover:text-blue-700 text-sm font-medium"
            >
              View All Alerts →
            </Link>
          )}
        </div>
      </div>

      {federationGateMetrics && (
        <div className="mb-8 grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className="xl:col-span-2 bg-white rounded-md shadow-sm border border-slate-200/70 p-4">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">Federation Gate Health</h2>
                <p className="text-sm text-slate-400">
                  API handoff gate outcomes for the selected time window.
                </p>
              </div>
              <div className="text-xs text-slate-400">
                Window: {federationGateMetrics.window.hours}h | Events:{' '}
                {federationGateMetrics.apiHandoff.total}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <RelayMetricCard
                title="Allow"
                value={federationGateMetrics.apiHandoff.byOutcome.allow || 0}
                subtitle="handoff_gate_evaluation outcome=allow"
              />
              <RelayMetricCard
                title="Warn"
                value={federationGateMetrics.apiHandoff.byOutcome.warn || 0}
                subtitle="handoff_gate_evaluation outcome=warn"
              />
              <RelayMetricCard
                title="Deny"
                value={federationGateMetrics.apiHandoff.byOutcome.deny || 0}
                subtitle="handoff_gate_evaluation outcome=deny"
              />
            </div>
            <div className="mt-4 text-xs text-slate-400">
              Top reason:{' '}
              {federationGateMetrics.apiHandoff.topReasons[0]
                ? `${federationGateMetrics.apiHandoff.topReasons[0].reason} (${federationGateMetrics.apiHandoff.topReasons[0].count})`
                : 'none'}
            </div>
          </div>
          <div className="bg-white rounded-md shadow-sm border border-slate-200/70 p-4">
            <h3 className="text-lg font-semibold text-slate-900 mb-2">Broker Gate Counters</h3>
            <p className="text-sm text-slate-400 mb-3">
              Redis hash: {federationGateMetrics.broker.metricsKey}
            </p>
            <div className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Redis status</span>
                <span
                  className={
                    federationGateMetrics.broker.available ? 'text-emerald-600' : 'text-amber-600'
                  }
                >
                  {federationGateMetrics.broker.available ? 'available' : 'unavailable'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Allow</span>
                <span className="font-medium">{brokerGateSummary?.allow || 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Warn</span>
                <span className="font-medium">{brokerGateSummary?.warn || 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Deny</span>
                <span className="font-medium">{brokerGateSummary?.deny || 0}</span>
              </div>
              <div className="pt-2 mt-2 border-t border-slate-200/80 flex items-center justify-between">
                <span className="text-slate-600">TWIP Context Available</span>
                <span className="font-medium">{brokerGateSummary?.contextAvailable || 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">TWIP Context Missing</span>
                <span className="font-medium">{brokerGateSummary?.contextUnavailable || 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">TWIP Context Fresh</span>
                <span className="font-medium">{brokerGateSummary?.contextFresh || 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">TWIP Context Stale</span>
                <span
                  className={
                    (brokerGateSummary?.contextStale || 0) > 0
                      ? 'font-semibold text-amber-700'
                      : 'font-medium text-slate-900'
                  }
                >
                  {brokerGateSummary?.contextStale || 0}
                </span>
              </div>
              <div className="pt-2 mt-2 border-t border-slate-200/80 flex items-center justify-between">
                <span className="text-slate-600">Context Risk Low</span>
                <span className="font-medium">{brokerGateSummary?.riskLow || 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Context Risk Medium</span>
                <span className="font-medium">{brokerGateSummary?.riskMedium || 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Context Risk High</span>
                <span className="font-medium">{brokerGateSummary?.riskHigh || 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Context Risk Critical</span>
                <span className="font-medium">{brokerGateSummary?.riskCritical || 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">High/Critical Total</span>
                <span
                  className={
                    (brokerGateSummary?.riskHighOrCritical || 0) > 0
                      ? 'font-semibold text-amber-700'
                      : 'font-medium text-slate-900'
                  }
                >
                  {brokerGateSummary?.riskHighOrCritical || 0}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mb-8">
        <div className="xl:col-span-2 bg-white rounded-md shadow-sm border border-slate-200/70 p-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-slate-900">Network Activity Feed</h3>
            <Clock className="h-5 w-5 text-slate-400" />
          </div>
          <div className="space-y-4 max-h-[460px] overflow-y-auto pr-1">
            {recentActivities.length === 0 ? (
              <div className="text-center py-8 text-slate-400">No recent relay activity.</div>
            ) : (
              recentActivities.map((activity) => (
                <div
                  key={activity.id}
                  className="flex items-start space-x-3 p-3 bg-slate-50 rounded-md hover:bg-slate-100 transition-colors"
                >
                  <div className="mt-1">{getActivityIcon(activity.type)}</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{activity.user}</p>
                    <p className="text-xs text-slate-600 break-words">{activity.action}</p>
                    <p className="text-xs text-slate-400 mt-1">
                      {formatTimestamp(activity.timestamp)}
                    </p>
                  </div>
                  <div>
                    {activity.status === 'success' && (
                      <CheckCircle className="h-4 w-4 text-emerald-500" />
                    )}
                    {activity.status === 'warning' && (
                      <AlertCircle className="h-4 w-4 text-amber-500" />
                    )}
                    {activity.status === 'error' && <XCircle className="h-4 w-4 text-rose-500" />}
                  </div>
                </div>
              ))
            )}
          </div>
          <Link
            to="/admin/audit-logs"
            className="block text-center mt-4 text-blue-600 hover:text-blue-700 text-sm font-medium"
          >
            View Full Audit Logs →
          </Link>
        </div>

        <div className="bg-white rounded-md shadow-sm border border-slate-200/70 p-4">
          <h3 className="text-lg font-semibold text-slate-900 mb-4">System Totals</h3>
          <div className="grid grid-cols-2 gap-4 text-center">
            <div>
              <div className="text-2xl font-semibold text-slate-900">
                {metrics?.systemUptime ?? 'Unavailable'}
              </div>
              <div className="text-xs text-slate-400">System Uptime</div>
            </div>
            <div>
              <div className="text-2xl font-semibold text-slate-900">
                {fmtValue(metrics?.databaseConnections)}
              </div>
              <div className="text-xs text-slate-400">DB Connections</div>
            </div>
            <div>
              <div className="text-2xl font-semibold text-slate-900">
                {metrics?.cacheHitRate === null || metrics?.cacheHitRate === undefined
                  ? 'Unavailable'
                  : `${metrics.cacheHitRate}%`}
              </div>
              <div className="text-xs text-slate-400">Cache Hit Rate</div>
            </div>
            <div>
              <div className="text-2xl font-semibold text-slate-900">
                {metrics?.apiErrors === null ||
                metrics?.apiErrors === undefined ||
                !metrics?.apiRequests
                  ? 'Unavailable'
                  : `${((metrics.apiErrors / metrics.apiRequests) * 100).toFixed(2)}%`}
              </div>
              <div className="text-xs text-slate-400">Error Rate</div>
            </div>
          </div>
        </div>
      </div>

      {!adminMetricsAvailable && (
        <div className="mb-6 flex items-start gap-3 rounded-md border border-amber-300 bg-amber-50 p-4 text-amber-900">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-sm">
            Platform metrics are unavailable — the admin metrics endpoint did not respond, so
            user, workspace, and agent totals cannot be shown right now. They are displayed as
            “Unavailable” instead of 0 until the API responds.
          </p>
        </div>
      )}

      <div className="mb-10 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-semibold text-slate-900">Admin Tools</h2>
            <p className="text-sm text-slate-400">
              Grouped access to operational, observability, data, and security tooling.
            </p>
          </div>
        </div>
        {adminGroups.map((group) => (
          <div
            key={group.title}
            className="bg-white rounded-md border border-slate-200/70 shadow-sm p-4"
          >
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">{group.title}</h3>
                <p className="text-sm text-slate-500">{group.description}</p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {group.items.map((section) => (
                <Link
                  key={section.link}
                  to={section.link}
                  className="rounded-md border border-slate-200/70 p-4 hover:shadow-md transition-all bg-slate-50/60 hover:bg-white"
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className={`p-2 rounded-md ${section.color} text-white`}>
                      {section.icon}
                    </div>
                    {section.count !== undefined && section.count !== null && (
                      <div className="text-lg font-semibold text-slate-700">{section.count}</div>
                    )}
                  </div>
                  <h4 className="text-sm font-semibold text-slate-900">{section.title}</h4>
                  <p className="text-xs text-slate-500 mt-1">{section.description}</p>
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>

      {metrics && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="bg-white rounded-md shadow-sm border border-slate-200/70 p-4 border-l-4 border-l-blue-500">
            <div className="flex items-center justify-between mb-2">
              <Users className="h-8 w-8 text-blue-500" />
              <TrendingUp className="h-5 w-5 text-green-500" />
            </div>
            <div className="text-2xl font-bold text-gray-900">{fmtCount(metrics.totalUsers)}</div>
            <div className="text-sm text-slate-500">Total Users</div>
            <div className="mt-2 text-xs text-slate-500">
              {metrics.activeUsers === null
                ? 'Active count unavailable'
                : `${metrics.activeUsers} active right now`}
            </div>
          </div>

          <div className="bg-white rounded-md shadow-sm border border-slate-200/70 p-4 border-l-4 border-l-green-500">
            <div className="flex items-center justify-between mb-2">
              <Bot className="h-8 w-8 text-green-500" />
              <Activity className="h-5 w-5 text-green-500" />
            </div>
            <div className="text-2xl font-bold text-gray-900">{fmtValue(metrics.totalAgents)}</div>
            <div className="text-sm text-slate-500">Total Agents</div>
            <div className="mt-2 text-xs text-slate-500">
              {metrics.runningAgents === null
                ? 'Active count unavailable'
                : `${metrics.runningAgents} currently active`}
            </div>
          </div>

          <div className="bg-white rounded-md shadow-sm border border-slate-200/70 p-4 border-l-4 border-l-purple-500">
            <div className="flex items-center justify-between mb-2">
              <BarChart3 className="h-8 w-8 text-purple-500" />
              <TrendingUp className="h-5 w-5 text-green-500" />
            </div>
            <div className="text-2xl font-bold text-gray-900">{fmtCount(metrics.apiRequests)}</div>
            <div className="text-sm text-slate-500">Network Events</div>
            <div className="mt-2 text-xs text-red-600 flex items-center">
              {metrics.apiErrors === null
                ? 'Error count unavailable'
                : `${metrics.apiErrors} flagged errors`}
            </div>
          </div>

          <div className="bg-white rounded-md shadow-sm border border-slate-200/70 p-4 border-l-4 border-l-orange-500">
            <div className="flex items-center justify-between mb-2">
              <Building className="h-8 w-8 text-orange-500" />
              <Activity className="h-5 w-5 text-green-500" />
            </div>
            <div className="text-2xl font-bold text-gray-900">
              {fmtValue(metrics.totalWorkspaces)}
            </div>
            <div className="text-sm text-slate-500">Workspaces</div>
            <div className="mt-2 text-xs text-slate-500">
              {metrics.activeWorkspaces === null
                ? 'Active count unavailable'
                : `${metrics.activeWorkspaces} active`}
            </div>
          </div>
        </div>
      )}


      {deleteConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-channel-delete-title"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-lg shadow-xl border border-slate-200 w-full max-w-lg p-6">
            <h3 id="confirm-channel-delete-title" className="text-xl font-bold text-gray-900 mb-2">
              Confirm Channel Deletion
            </h3>
            <p className="text-sm text-slate-600 mb-3">
              This action is destructive. To confirm, type the exact channel name:
            </p>
            <p className="text-sm font-semibold text-gray-900 mb-3">{selectedChannelName}</p>
            <input
              type="text"
              aria-label="Confirm channel name"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="Type channel name to confirm"
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-gray-900 focus:ring-2 focus:ring-red-500 mb-4"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteConfirmOpen(false);
                  setDeleteConfirmText('');
                }}
                className="px-4 py-2 rounded-md bg-gray-200 text-gray-800 hover:bg-gray-300"
              >
                Cancel
              </button>
              <button
                onClick={() => void confirmDeleteChannel()}
                disabled={
                  actionBusy ||
                  !isSuperAdmin ||
                  !selectedChannel ||
                  deleteConfirmText.trim() !== selectedChannel.name.trim()
                }
                className="px-4 py-2 rounded-md bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
              >
                Delete Channel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
