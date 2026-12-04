import { Button, Card } from '@/components/ui';
import { SystemHealth, SystemHealthService } from '@/services/SystemHealthService';
import { Activity, RefreshCw, Server } from 'lucide-react';
import { useEffect, useState } from 'react';

const SystemMonitoring = () => {
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadHealth = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await SystemHealthService.getSystemHealth();
      setHealth(data);
    } catch (e) {
      console.error(e);
      setHealth(null);
      setLoadError('System health telemetry endpoint is unavailable');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHealth();
    const interval = setInterval(loadHealth, 30000); // Poll every 30s
    return () => clearInterval(interval);
  }, []);

  if (loading && !health) {
    return (
      <div className="p-4 flex justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="p-4 max-w-7xl mx-auto space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Activity className="h-6 w-6 text-blue-600" />
            System Monitoring
          </h1>
          <p className="text-muted-foreground">Real-time system performance and service status</p>
        </div>
        <Button variant="outline" onClick={loadHealth} disabled={loading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>
      {loadError && (
        <Card className="p-4 border border-amber-500/30 bg-amber-500/10">
          <p className="text-sm text-amber-200">{loadError}. Retry after backend recovery.</p>
        </Card>
      )}
      {!health && !loading ? (
        <Card className="p-4 text-sm text-muted-foreground">No live system metrics available.</Card>
      ) : (
        <>
          {/* Key Metrics */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Card className="p-4">
              <h3 className="text-sm font-medium text-muted-foreground">CPU Usage</h3>
              <div className="mt-2 flex items-baseline">
                <span className="text-2xl font-semibold text-foreground">{health?.cpuUsage}%</span>
              </div>
              <div className="w-full bg-white/10 rounded-full h-2 mt-4">
                <div
                  className="bg-blue-500 h-2 rounded-full"
                  style={{ width: `${health?.cpuUsage}%` }}
                ></div>
              </div>
            </Card>
            <Card className="p-4">
              <h3 className="text-sm font-medium text-muted-foreground">Memory Usage</h3>
              <div className="mt-2 flex items-baseline">
                <span className="text-2xl font-semibold text-foreground">
                  {health?.memoryUsage}%
                </span>
              </div>
              <div className="w-full bg-white/10 rounded-full h-2 mt-4">
                <div
                  className="bg-purple-500 h-2 rounded-full"
                  style={{ width: `${health?.memoryUsage}%` }}
                ></div>
              </div>
            </Card>
            <Card className="p-4">
              <h3 className="text-sm font-medium text-muted-foreground">Disk Usage</h3>
              <div className="mt-2 flex items-baseline">
                <span className="text-2xl font-semibold text-foreground">{health?.diskUsage}%</span>
              </div>
              <div className="w-full bg-white/10 rounded-full h-2 mt-4">
                <div
                  className="bg-orange-500 h-2 rounded-full"
                  style={{ width: `${health?.diskUsage}%` }}
                ></div>
              </div>
            </Card>
            <Card className="p-4">
              <h3 className="text-sm font-medium text-muted-foreground">Uptime</h3>
              <div className="mt-2 flex items-baseline">
                <span className="text-2xl font-semibold text-foreground">
                  {health ? Math.floor(health.uptime / 3600) : 0}h
                </span>
                <span className="ml-2 text-sm text-muted-foreground">
                  {health ? Math.floor((health.uptime % 3600) / 60) : 0}m
                </span>
              </div>
            </Card>
          </div>

          {/* Service Status */}
          <Card className="overflow-hidden">
            <div className="px-3 py-2 border-b border-white/10 bg-transparent">
              <h3 className="text-lg font-medium leading-6 text-foreground">Services Status</h3>
            </div>
            <ul className="divide-y divide-border/50">
              {health?.services.map((service, index) => (
                <li key={index} className="px-3 py-2 flex items-center justify-between">
                  <div className="flex items-center">
                    <Server className="h-5 w-5 text-slate-400 mr-3" />
                    <div>
                      <p className="text-sm font-medium text-foreground">{service.name}</p>
                      <p className="text-xs text-muted-foreground">Latency: {service.latency}ms</p>
                    </div>
                  </div>
                  <span
                    className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full capitalize
                                ${
                                  service.status === 'healthy'
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                    : service.status === 'degraded'
                                      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                      : 'bg-red-500/15 text-red-300 border border-red-500/30'
                                }`}
                  >
                    {service.status}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
};

export default SystemMonitoring;
