import { authFetch } from '@/utils/authToken';
import {
  Activity,
  AlertCircle,
  Bot,
  CheckCircle,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings,
  StopCircle,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

interface Agent {
  id: string;
  name: string;
  type: 'chatbot' | 'assistant' | 'automation' | 'analytics';
  status: 'running' | 'stopped' | 'error' | 'starting';
  uptime: string;
  requestsHandled: number;
  avgResponseTime: number;
  errorRate: number;
  lastActive: Date;
  cpuUsage: number;
  memoryUsage: number;
}

interface PerformancePoint {
  time: string;
  requests: number;
  responseTime: number;
  errors: number;
}

const normalizeAgentType = (value: unknown): Agent['type'] => {
  const normalized = String(value || '').toLowerCase();
  if (normalized === 'chatbot' || normalized === 'automation' || normalized === 'analytics') {
    return normalized;
  }
  return 'assistant';
};

const normalizeAgentStatus = (value: unknown): Agent['status'] => {
  const normalized = String(value || '').toLowerCase();
  if (normalized === 'running' || normalized === 'error' || normalized === 'starting') {
    return normalized;
  }
  return 'stopped';
};

const toFiniteNumber = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export default function AgentManagementFull() {
  const navigate = useNavigate();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [performanceData, setPerformanceData] = useState<PerformancePoint[]>([]);

  useEffect(() => {
    loadAgents();
    const interval = setInterval(loadAgents, 10000);
    return () => clearInterval(interval);
  }, []);

  const [stats, setStats] = useState({ total: 0, running: 0, error: 0 });

  const loadAgents = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [agentsRes, statsRes] = await Promise.all([
        authFetch('/api/admin/agents?limit=100'),
        authFetch('/api/admin/agents/stats'),
      ]);

      if (!agentsRes.ok || !statsRes.ok) throw new Error('Failed to fetch data');

      const agentsData = await agentsRes.json();
      const statsPayload = await statsRes.json();
      const statsData = statsPayload?.data ?? statsPayload;

      setStats({
        total: toFiniteNumber(statsData?.total),
        running: toFiniteNumber(statsData?.running),
        error: toFiniteNumber(statsData?.error),
      });

      const rows = Array.isArray(agentsData?.data)
        ? agentsData.data
        : Array.isArray(agentsData)
          ? agentsData
          : [];

      const mappedAgents: Agent[] = rows.map((a: any) => ({
        id: String(a?.id || ''),
        name: String(a?.name || 'Unnamed Agent'),
        type: normalizeAgentType(a?.type),
        status: normalizeAgentStatus(a?.status),
        uptime: String(a?.uptime || '0m'),
        requestsHandled: toFiniteNumber(a?.requestsHandled),
        avgResponseTime: toFiniteNumber(a?.avgResponseTime),
        errorRate: toFiniteNumber(a?.errorRate),
        lastActive: new Date(a?.updatedAt || Date.now()),
        cpuUsage: toFiniteNumber(a?.cpuUsage),
        memoryUsage: toFiniteNumber(a?.memoryUsage),
      }));

      setAgents(mappedAgents);

      // Build timeline snapshots from live aggregate values instead of synthetic chart data.
      const totals = mappedAgents.reduce(
        (acc, agent) => {
          acc.requests += agent.requestsHandled;
          acc.responseTime += agent.avgResponseTime;
          acc.errors += agent.errorRate;
          return acc;
        },
        { requests: 0, responseTime: 0, errors: 0 }
      );
      const avgResponseTime =
        mappedAgents.length > 0 ? totals.responseTime / mappedAgents.length : 0;
      const avgErrorRate = mappedAgents.length > 0 ? totals.errors / mappedAgents.length : 0;
      const point: PerformancePoint = {
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        requests: totals.requests,
        responseTime: Math.round(avgResponseTime),
        errors: Number(avgErrorRate.toFixed(2)),
      };
      setPerformanceData((prev) => [...prev.slice(-23), point]);
    } catch (error) {
      console.error('Error loading agents:', error);
      setAgents([]);
      setLoadError('Agent management endpoints are unavailable right now.');
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status: Agent['status']) => {
    const badges = {
      running: {
        bg: 'bg-emerald-500/15 border border-emerald-500/30',
        text: 'text-emerald-300',
        icon: CheckCircle,
      },
      stopped: {
        bg: 'bg-slate-500/15 border border-slate-500/30',
        text: 'text-slate-300',
        icon: StopCircle,
      },
      error: {
        bg: 'bg-red-500/15 border border-red-500/30',
        text: 'text-red-300',
        icon: XCircle,
      },
      starting: {
        bg: 'bg-amber-500/15 border border-amber-500/30',
        text: 'text-amber-300',
        icon: AlertCircle,
      },
    };
    return badges[status] || badges.stopped;
  };

  const getTypeBadge = (type: Agent['type']) => {
    const badges = {
      chatbot: 'bg-blue-500/15 border border-blue-500/30 text-blue-300',
      assistant: 'bg-purple-500/15 border border-purple-500/30 text-purple-300',
      automation: 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300',
      analytics: 'bg-orange-500/15 border border-orange-500/30 text-orange-300',
    };
    return badges[type] || badges.assistant;
  };

  const handleAgentAction = async (
    agentId: string,
    action: 'start' | 'stop' | 'restart' | 'delete'
  ) => {
    if (action === 'delete' && !confirm('Are you sure you want to delete this agent?')) {
      return;
    }

    try {
      const encodedId = encodeURIComponent(agentId);
      let response: Response;

      if (action === 'start') {
        response = await authFetch(`/api/agents/${encodedId}/activate`, { method: 'PUT' });
      } else if (action === 'stop') {
        response = await authFetch(`/api/agents/${encodedId}/deactivate`, { method: 'PUT' });
      } else if (action === 'restart') {
        response = await authFetch(`/api/agents/${encodedId}/deploy`, { method: 'POST' });
      } else {
        response = await authFetch(`/api/agents/${encodedId}`, { method: 'DELETE' });
      }

      if (!response.ok) {
        throw new Error(`Action "${action}" failed (${response.status})`);
      }

      await loadAgents();
      toast.success(`Agent ${action} completed`);
    } catch (error) {
      console.error(`Failed to ${action} agent ${agentId}:`, error);
      toast.error(error instanceof Error ? error.message : `Failed to ${action} agent`);
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-[1600px] mx-auto min-h-screen text-slate-100">
      {/* Header */}
      <div className="mb-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white mb-2 flex items-center">
              <Bot className="h-8 w-8 mr-3 text-blue-400" />
              Agent Management
            </h1>
            <p className="text-slate-400">Monitor and control AI agents across the platform</p>
          </div>
          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={loadAgents}
              className="px-4 py-2 border border-white/15 bg-slate-900/60 text-slate-200 rounded-md hover:bg-white/10 flex items-center transition-colors"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => navigate('/agents/new')}
              className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-500 flex items-center transition-colors"
            >
              <Plus className="h-4 w-4 mr-2" />
              Deploy Agent
            </button>
          </div>
        </div>
      </div>

      {loadError && (
        <div className="mb-6 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
          {loadError}
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-400">Total Agents</p>
              <p className="text-2xl font-bold text-white">{stats.total}</p>
            </div>
            <Bot className="h-12 w-12 text-blue-400 opacity-60" />
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-400">Running</p>
              <p className="text-2xl font-bold text-emerald-400">{stats.running}</p>
            </div>
            <Play className="h-12 w-12 text-emerald-400 opacity-60" />
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-400">With Errors</p>
              <p className="text-2xl font-bold text-red-400">{stats.error}</p>
            </div>
            <AlertCircle className="h-12 w-12 text-red-400 opacity-60" />
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-slate-400">Total Requests</p>
              <p className="text-2xl font-bold text-purple-400">
                {agents.reduce((sum, a) => sum + a.requestsHandled, 0).toLocaleString()}
              </p>
            </div>
            <Activity className="h-12 w-12 text-purple-400 opacity-60" />
          </div>
        </div>
      </div>

      {/* Agent List */}
      <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md overflow-hidden mb-8">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-white/10">
            <thead className="bg-slate-950/60">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Agent
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Type
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Status
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Uptime
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Requests
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Response Time
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Resources
                </th>
                <th className="px-3 py-2 text-right text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {agents.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-10 text-center text-slate-400">
                    {loading ? 'Loading agents...' : 'No agents available'}
                  </td>
                </tr>
              ) : (
                agents.map((agent) => {
                  const statusBadge = getStatusBadge(agent.status);
                  const StatusIcon = statusBadge.icon;
                  return (
                    <tr key={agent.id} className="hover:bg-white/5 transition-colors">
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="flex items-center">
                          <div className="flex-shrink-0 h-10 w-10 bg-blue-500/15 border border-blue-500/30 rounded-md flex items-center justify-center">
                            <Bot className="h-6 w-6 text-blue-400" />
                          </div>
                          <div className="ml-4">
                            <div className="text-sm font-medium text-white">{agent.name}</div>
                            <div className="text-xs text-slate-400">ID: {agent.id}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span
                          className={`px-2 py-1 inline-flex text-xs leading-5 font-semibold rounded-full ${getTypeBadge(agent.type)}`}
                        >
                          {agent.type}
                        </span>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span
                          className={`px-2 py-1 inline-flex items-center text-xs leading-5 font-semibold rounded-full ${statusBadge.bg} ${statusBadge.text}`}
                        >
                          <StatusIcon className="h-3 w-3 mr-1" />
                          {agent.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-300">
                        {agent.uptime}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-200">
                        {agent.requestsHandled.toLocaleString()}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="text-sm text-slate-200">{agent.avgResponseTime}ms</div>
                        <div className="text-xs text-slate-400">Error: {agent.errorRate}%</div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="text-xs text-slate-400">
                          <div>CPU: {agent.cpuUsage}%</div>
                          <div>Mem: {agent.memoryUsage}MB</div>
                        </div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-right text-sm font-medium">
                        <div className="flex items-center justify-end space-x-2">
                          {agent.status === 'running' ? (
                            <button
                              type="button"
                              onClick={() => handleAgentAction(agent.id, 'stop')}
                              className="text-amber-400 hover:text-amber-300 rounded p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                              title="Stop"
                              aria-label={`Stop agent ${agent.name}`}
                            >
                              <Pause className="h-4 w-4" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleAgentAction(agent.id, 'start')}
                              className="text-emerald-400 hover:text-emerald-300 rounded p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                              title="Start"
                              aria-label={`Start agent ${agent.name}`}
                            >
                              <Play className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleAgentAction(agent.id, 'restart')}
                            className="text-blue-400 hover:text-blue-300 rounded p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                            title="Restart"
                            aria-label={`Restart agent ${agent.name}`}
                          >
                            <RefreshCw className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate(`/agents/${agent.id}`)}
                            className="text-slate-300 hover:text-white rounded p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                            title="Settings"
                            aria-label={`Agent settings for ${agent.name}`}
                          >
                            <Settings className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAgentAction(agent.id, 'delete')}
                            className="text-red-400 hover:text-red-300 rounded p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                            title="Delete"
                            aria-label={`Delete agent ${agent.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Performance Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <h3 className="text-lg font-semibold text-white mb-4">Request Volume</h3>
          {performanceData.length === 0 && (
            <div className="pb-4 text-sm text-slate-400">
              No live metrics yet. Refresh after agents report activity.
            </div>
          )}
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={performanceData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
              <XAxis dataKey="time" stroke="#94a3b8" />
              <YAxis stroke="#94a3b8" />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: '0.5rem',
                  color: '#f8fafc',
                }}
              />
              <Legend />
              <Line type="monotone" dataKey="requests" stroke="#3b82f6" strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <h3 className="text-lg font-semibold text-white mb-4">Response Time & Errors</h3>
          {performanceData.length === 0 && (
            <div className="pb-4 text-sm text-slate-400">
              No live metrics yet. Refresh after agents report activity.
            </div>
          )}
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={performanceData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
              <XAxis dataKey="time" stroke="#94a3b8" />
              <YAxis yAxisId="left" stroke="#94a3b8" />
              <YAxis yAxisId="right" orientation="right" stroke="#94a3b8" />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: '0.5rem',
                  color: '#f8fafc',
                }}
              />
              <Legend />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="responseTime"
                stroke="#10b981"
                strokeWidth={2}
                name="Response Time (ms)"
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="errors"
                stroke="#ef4444"
                strokeWidth={2}
                name="Errors"
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
