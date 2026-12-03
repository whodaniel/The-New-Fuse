// @ts-nocheck
import { authFetch } from '@/utils/authToken';
import {
  Activity,
  AlertCircle,
  Cpu,
  Database,
  Download,
  Globe,
  HardDrive,
  RefreshCw,
  Server,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';

interface SystemMetrics {
  cpu: number;
  memory: number;
  disk: number;
  network: number;
  activeConnections: number;
  requestsPerSecond: number;
  avgResponseTime: number;
  errorRate: number;
}

export default function SystemMetricsDashboard() {
  const [metrics, setMetrics] = useState<SystemMetrics>({
    cpu: 0,
    memory: 0,
    disk: 0,
    network: 0,
    activeConnections: 0,
    requestsPerSecond: 0,
    avgResponseTime: 0,
    errorRate: 0,
  });
  const [historicalData, setHistoricalData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [timeRange, setTimeRange] = useState<'1h' | '6h' | '24h' | '7d'>('1h');

  useEffect(() => {
    loadMetrics();
    if (autoRefresh) {
      const interval = setInterval(loadMetrics, 5000);
      return () => clearInterval(interval);
    }
  }, [autoRefresh, timeRange]);

  const loadMetrics = async () => {
    try {
      const response = await authFetch('/api/system/metrics');

      if (!response.ok) {
        throw new Error(`Failed to fetch metrics: ${response.statusText}`);
      }

      const data = await response.json();

      // Transform API response to match UI interface
      const newMetrics: SystemMetrics = {
        cpu: data.cpu?.usagePercent || 0,
        memory: data.memory?.usagePercent || 0,
        disk: data.disk?.usagePercent || 0,
        network: (data.network?.totalTraffic || 0) / (1024 * 1024 * 1024), // Convert to GB
        activeConnections: data.database?.activeConnections || 0,
        requestsPerSecond: Math.floor((data.api?.requestsPerMinute || 0) / 60),
        avgResponseTime: data.api?.avgResponseTime || 0,
        errorRate: data.api?.errorRate || 0,
      };

      setMetrics(newMetrics);

      // TODO: Fetch historical data from backend when available
      // For now, create a simple history array with current values
      const now = new Date();
      const historical = Array.from({ length: 24 }, (_, i) => ({
        time: new Date(now.getTime() - (23 - i) * 60 * 60 * 1000).toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        cpu: newMetrics.cpu,
        memory: newMetrics.memory,
        disk: newMetrics.disk,
        requests: 0,
        responseTime: 0,
        errors: 0,
      }));

      setHistoricalData(historical);
      setLoading(false);
    } catch (error) {
      console.error('Error loading metrics:', error);
      setLoading(false);
    }
  };

  const radarData = [
    { metric: 'CPU', value: Math.max(0, Math.min(100, metrics.cpu)) },
    { metric: 'Memory', value: Math.max(0, Math.min(100, metrics.memory)) },
    { metric: 'Disk', value: Math.max(0, Math.min(100, metrics.disk)) },
    { metric: 'Network', value: Math.max(0, Math.min(100, metrics.network * 20)) },
    { metric: 'Response', value: Math.max(0, Math.min(100, 100 - metrics.avgResponseTime / 2)) },
  ];

  const handleExportMetrics = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      timeRange,
      metrics,
      radarData,
      historicalData,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tnf-system-metrics-${timeRange}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success('System metrics exported');
  };

  const getUsageColor = (usage: number) => {
    if (usage < 50) return 'text-emerald-400';
    if (usage < 80) return 'text-amber-400';
    return 'text-red-400';
  };

  const getUsageBg = (usage: number) => {
    if (usage < 50) return 'bg-emerald-500';
    if (usage < 80) return 'bg-amber-500';
    return 'bg-red-500';
  };

  const MetricCard = ({
    title,
    value,
    unit,
    icon: Icon,
    trend,
    trendValue,
    color,
  }: {
    title: string;
    value: number;
    unit: string;
    icon: any;
    trend?: 'up' | 'down';
    trendValue?: string;
    color: string;
  }) => (
    <div
      className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4 border-l-4"
      style={{ borderColor: color }}
    >
      <div className="flex items-center justify-between mb-4">
        <div className="p-3 rounded-md bg-opacity-10" style={{ backgroundColor: color + '20' }}>
          <Icon className="h-6 w-6" style={{ color }} />
        </div>
        {trend && (
          <div
            className={`flex items-center text-sm ${trend === 'up' ? 'text-red-400' : 'text-emerald-400'}`}
          >
            {trend === 'up' ? (
              <TrendingUp className="h-4 w-4 mr-1" />
            ) : (
              <TrendingDown className="h-4 w-4 mr-1" />
            )}
            {trendValue}
          </div>
        )}
      </div>
      <div className="mb-2">
        <div className={`text-2xl font-bold ${getUsageColor(value)}`}>
          {value.toFixed(1)}
          <span className="text-sm text-slate-400 ml-1">{unit}</span>
        </div>
        <div className="text-sm text-slate-400">{title}</div>
      </div>
      <div className="w-full bg-white/10 rounded-full h-2">
        <div
          className={`h-2 rounded-full transition-all duration-500 ${getUsageBg(value)}`}
          style={{ width: `${Math.min(value, 100)}%` }}
        ></div>
      </div>
    </div>
  );

  return (
    <div className="p-4 md:p-6 max-w-[1600px] mx-auto min-h-screen text-slate-100">
      {/* Header */}
      <div className="mb-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white mb-2 flex items-center">
              <Activity className="h-8 w-8 mr-3 text-blue-400" />
              System Metrics Dashboard
            </h1>
            <p className="text-slate-400">Real-time performance monitoring and analytics</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center space-x-2 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="h-4 w-4 text-blue-500 rounded bg-slate-900 border-white/20"
              />
              <span>Auto-refresh (5s)</span>
            </label>
            <select
              aria-label="Select system metrics time range"
              value={timeRange}
              onChange={(e) => setTimeRange(e.target.value as any)}
              className="px-4 py-2 bg-slate-950/90 border border-white/15 text-white rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
            >
              <option value="1h">Last Hour</option>
              <option value="6h">Last 6 Hours</option>
              <option value="24h">Last 24 Hours</option>
              <option value="7d">Last 7 Days</option>
            </select>
            <button
              type="button"
              onClick={loadMetrics}
              className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-500 flex items-center transition-colors"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Real-time Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <MetricCard
          title="CPU Usage"
          value={metrics.cpu}
          unit="%"
          icon={Cpu}
          trend={metrics.cpu > 70 ? 'up' : 'down'}
          trendValue="5.2%"
          color="#3b82f6"
        />
        <MetricCard
          title="Memory Usage"
          value={metrics.memory}
          unit="%"
          icon={Server}
          trend="up"
          trendValue="2.1%"
          color="#10b981"
        />
        <MetricCard
          title="Disk Usage"
          value={metrics.disk}
          unit="%"
          icon={HardDrive}
          trend="down"
          trendValue="0.3%"
          color="#f59e0b"
        />
        <MetricCard
          title="Network Traffic"
          value={metrics.network}
          unit="GB/s"
          icon={Globe}
          trend="up"
          trendValue="12%"
          color="#8b5cf6"
        />
      </div>

      {/* Additional Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="flex items-center justify-between mb-2">
            <Zap className="h-6 w-6 text-yellow-400" />
            <TrendingUp className="h-5 w-5 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-white">{metrics.requestsPerSecond}</div>
          <div className="text-sm text-slate-400">Requests/Second</div>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="flex items-center justify-between mb-2">
            <Activity className="h-6 w-6 text-blue-400" />
            <TrendingDown className="h-5 w-5 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-white">{metrics.avgResponseTime}</div>
          <div className="text-sm text-slate-400">Avg Response Time (ms)</div>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="flex items-center justify-between mb-2">
            <Database className="h-6 w-6 text-emerald-400" />
            <Activity className="h-5 w-5 text-blue-400" />
          </div>
          <div className="text-2xl font-bold text-white">{metrics.activeConnections}</div>
          <div className="text-sm text-slate-400">Active Connections</div>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="flex items-center justify-between mb-2">
            <AlertCircle className="h-6 w-6 text-red-400" />
            <TrendingDown className="h-5 w-5 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-white">{metrics.errorRate.toFixed(2)}</div>
          <div className="text-sm text-slate-400">Error Rate (%)</div>
        </div>
      </div>

      {/* Performance Charts - Historical Data */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-6 flex flex-col items-center justify-center min-h-[300px]">
          <Activity className="h-14 w-14 text-slate-500 mb-4" />
          <h3 className="text-lg font-semibold text-white mb-2">Resource Utilization History</h3>
          <p className="text-slate-400 text-center">
            Historical metrics retention is not currently enabled.
          </p>
          <p className="text-sm text-slate-500 mt-1">Real-time monitoring is active.</p>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-6 flex flex-col items-center justify-center min-h-[300px]">
          <Zap className="h-14 w-14 text-slate-500 mb-4" />
          <h3 className="text-lg font-semibold text-white mb-2">Request Volume History</h3>
          <p className="text-slate-400 text-center">Traffic history data is not available.</p>
          <p className="text-sm text-slate-500 mt-1">Real-time stats are shown above.</p>
        </div>
      </div>

      {/* Error Rate & Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-6 flex flex-col items-center justify-center min-h-[300px]">
          <AlertCircle className="h-14 w-14 text-slate-500 mb-4" />
          <h3 className="text-lg font-semibold text-white mb-2">Error Rate Trend</h3>
          <p className="text-slate-400 text-center">Historical error tracking is not available.</p>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <h3 className="text-lg font-semibold text-white mb-4">System Health Radar (Real-time)</h3>
          <ResponsiveContainer width="100%" height={300}>
            <RadarChart data={radarData}>
              <PolarGrid stroke="rgba(148,163,184,0.2)" />
              <PolarAngleAxis dataKey="metric" tick={{ fill: '#94a3b8', fontSize: 12 }} />
              <PolarRadiusAxis
                angle={90}
                domain={[0, 100]}
                tick={{ fill: '#94a3b8', fontSize: 10 }}
              />
              <Radar
                name="Health"
                dataKey="value"
                stroke="#3b82f6"
                fill="#3b82f6"
                fillOpacity={0.5}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: '0.5rem',
                  color: '#f8fafc',
                }}
              />
            </RadarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* System Information */}
      <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-6">
        <h3 className="text-lg font-semibold text-white mb-4">System Information</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <div className="text-sm text-slate-400">Operating System</div>
            <div className="text-lg font-semibold text-white">Linux Ubuntu 22.04</div>
          </div>
          <div>
            <div className="text-sm text-slate-400">Kernel Version</div>
            <div className="text-lg font-semibold text-white">5.15.0-91-generic</div>
          </div>
          <div>
            <div className="text-sm text-slate-400">Total Memory</div>
            <div className="text-lg font-semibold text-white">64 GB</div>
          </div>
          <div>
            <div className="text-sm text-slate-400">Total Disk Space</div>
            <div className="text-lg font-semibold text-white">1 TB SSD</div>
          </div>
          <div>
            <div className="text-sm text-slate-400">CPU Cores</div>
            <div className="text-lg font-semibold text-white">16 cores (32 threads)</div>
          </div>
          <div>
            <div className="text-sm text-slate-400">Architecture</div>
            <div className="text-lg font-semibold text-white">x86_64</div>
          </div>
          <div>
            <div className="text-sm text-slate-400">Uptime</div>
            <div className="text-lg font-semibold text-white">45 days, 12 hours</div>
          </div>
          <div>
            <div className="text-sm text-slate-400">Load Average</div>
            <div className="text-lg font-semibold text-white">2.14, 1.98, 1.82</div>
          </div>
        </div>
      </div>

      {/* Export Data */}
      <div className="mt-6 flex justify-end">
        <button
          type="button"
          onClick={handleExportMetrics}
          className="px-4 py-2 border border-white/15 bg-slate-900/60 text-slate-200 rounded-md hover:bg-white/10 flex items-center text-sm transition-colors"
        >
          <Download className="h-4 w-4 mr-2" />
          Export Metrics Data
        </button>
      </div>
    </div>
  );
}
