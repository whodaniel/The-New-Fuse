// @ts-nocheck
import { GlassCard } from '@/components/ui/premium/GlassCard';
import { PremiumButton } from '@/components/ui/premium/PremiumButton';
import { useApi } from '@/hooks/useApi';
import {
  Activity,
  Box,
  Cpu,
  Globe,
  Layout,
  Play,
  RotateCcw,
  Search,
  Settings,
  Shield,
  Square,
  X,
  Zap,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';

interface MCPServer {
  id: string;
  name: string;
  status: 'running' | 'stopped' | 'starting' | 'error';
  type: string;
  tools: number;
  resources: number;
  lastActive?: string;
}

export const MCPHub: React.FC = () => {
  const { api } = useApi();
  const navigate = useNavigate();
  const [servers, setServers] = useState<MCPServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [showDeployModal, setShowDeployModal] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [newServerName, setNewServerName] = useState('');
  const [newServerType, setNewServerType] = useState<'local' | 'remote'>('local');
  const [newServerEndpoint, setNewServerEndpoint] = useState('');
  const [selectedServer, setSelectedServer] = useState<MCPServer | null>(null);

  const fetchServers = async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const response = await api.get('/mcp/servers');
      if (response?.success && Array.isArray(response.data)) {
        setServers(response.data);
      } else {
        setServers([]);
        setFetchError('MCP server inventory endpoint is unavailable');
      }
    } catch (error) {
      console.error('Failed to fetch MCP servers:', error);
      setServers([]);
      setFetchError('MCP server inventory endpoint is unavailable');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchServers();
  }, []);

  const handleStartServer = async (id: string) => {
    try {
      await api.post(`/mcp/servers/${id}/start`);
      toast.success('MCP server start requested');
      await fetchServers();
    } catch (error) {
      console.error('Failed to start MCP server:', error);
      toast.error('Failed to start MCP server');
    }
  };

  const handleStopServer = async (id: string) => {
    try {
      await api.post(`/mcp/servers/${id}/stop`);
      toast.success('MCP server stop requested');
      await fetchServers();
    } catch (error) {
      console.error('Failed to stop MCP server:', error);
      toast.error('Failed to stop MCP server');
    }
  };

  const handleDeployServer = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newServerName.trim();
    if (!trimmedName) {
      toast.error('Server name is required');
      return;
    }

    setDeploying(true);
    try {
      await api.post('/mcp/servers', {
        name: trimmedName,
        type: newServerType,
        endpoint: newServerEndpoint.trim() || undefined,
      });
      toast.success(`Registered MCP server "${trimmedName}"`);
      setNewServerName('');
      setNewServerEndpoint('');
      setShowDeployModal(false);
      await fetchServers();
    } catch (error) {
      console.error('Failed to deploy MCP server:', error);
      toast.error('MCP deploy endpoint unavailable — run `pnpm tnf:mcp:generate` in CLI');
    } finally {
      setDeploying(false);
    }
  };

  const filteredServers = servers.filter(
    (s) =>
      s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.type.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-4xl font-bold text-white bg-gradient-to-r from-blue-400 to-purple-400 bg-clip-text text-transparent">
            MCP Orchestration Hub
          </h1>
          <p className="text-gray-400 mt-2">
            Manage, monitor, and scale your Model Context Protocol infrastructure.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PremiumButton onClick={fetchServers} variant="secondary">
            <RotateCcw className="w-4 h-4 mr-2" /> Refresh
          </PremiumButton>
          <PremiumButton variant="primary" onClick={() => setShowDeployModal(true)}>
            <Zap className="w-4 h-4 mr-2" /> Deploy New Server
          </PremiumButton>
        </div>
      </div>
      {fetchError && (
        <GlassCard className="p-4 border border-amber-500/40 bg-amber-500/10">
          <p className="text-amber-200 text-sm">{fetchError}. Live data could not be loaded.</p>
        </GlassCard>
      )}

      {/* Metrics Bar */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <MetricCard
          icon={<Cpu className="text-blue-400" />}
          label="Active Servers"
          value={servers.filter((s) => s.status === 'running').length.toString()}
        />
        <MetricCard
          icon={<Zap className="text-yellow-400" />}
          label="Total Tools"
          value={servers.reduce((acc, s) => acc + s.tools, 0).toString()}
        />
        <MetricCard
          icon={<Box className="text-purple-400" />}
          label="Shared Resources"
          value={servers.reduce((acc, s) => acc + s.resources, 0).toString()}
        />
        <MetricCard
          icon={<Activity className="text-green-400" />}
          label="System Uptime"
          value="99.98%"
        />
      </div>

      {/* Control Panel */}
      <GlassCard className="p-4">
        <div className="flex items-center gap-4 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Filter by name, type, or tool..."
              className="w-full bg-black/20 border border-white/10 rounded-md pl-10 pr-4 py-2 text-white placeholder-gray-500"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <PremiumButton
            variant="outline"
            className="h-10 px-4"
            aria-label="Open API and MCP configuration"
            onClick={() => navigate('/settings/api')}
          >
            <Settings className="w-4 h-4" />
          </PremiumButton>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="text-left text-muted-foreground text-sm border-b border-white/10">
                <th className="pb-3 font-semibold">Server Identity</th>
                <th className="pb-3 font-semibold">Status</th>
                <th className="pb-3 font-semibold">Capabilities</th>
                <th className="pb-3 font-semibold">System Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-gray-400 animate-pulse">
                    Synchronizing with MCP Bridge...
                  </td>
                </tr>
              ) : filteredServers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-gray-400">
                    {fetchError ? (
                      <div className="max-w-md mx-auto space-y-4 text-left">
                        <p className="text-center font-medium text-amber-300/90">{fetchError}</p>
                        <ul className="text-sm space-y-2 list-disc pl-5">
                          <li>
                            Ensure the API server is running (
                            <code className="font-mono text-xs">
                              pnpm --filter @the-new-fuse/api start
                            </code>
                            )
                          </li>
                          <li>
                            Generate client MCP configs:{' '}
                            <code className="font-mono text-xs">pnpm tnf:mcp:generate</code>
                          </li>
                          <li>Desktop marketplace: open Tauri → MCP Marketplace</li>
                          <li>
                            CLI: <code className="font-mono text-xs">tnf doctor</code> → MCP panel
                          </li>
                        </ul>
                        <div className="flex justify-center pt-2">
                          <PremiumButton variant="outline" size="sm" onClick={fetchServers}>
                            <RotateCcw className="w-4 h-4 mr-2" />
                            Retry
                          </PremiumButton>
                        </div>
                      </div>
                    ) : (
                      'No active MCP servers found matching your criteria.'
                    )}
                  </td>
                </tr>
              ) : (
                filteredServers.map((server) => (
                  <tr key={server.id} className="hover:bg-white/5 transition-colors group">
                    <td className="py-2">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-md bg-gradient-to-br from-blue-600/20 to-purple-600/20 flex items-center justify-center border border-white/10">
                          {server.type === 'remote' ? (
                            <Globe className="w-5 h-5 text-blue-400" />
                          ) : (
                            <Layout className="w-5 h-5 text-purple-400" />
                          )}
                        </div>
                        <div>
                          <div className="text-white font-medium">{server.name}</div>
                          <div className="text-xs text-muted-foreground font-mono capitalize">
                            {server.type} Protocol
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2">
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-2 h-2 rounded-full ${
                            server.status === 'running'
                              ? 'bg-green-500 animate-pulse'
                              : server.status === 'error'
                                ? 'bg-red-500'
                                : 'bg-gray-500'
                          }`}
                        />
                        <span className="text-sm text-gray-300 capitalize">{server.status}</span>
                      </div>
                    </td>
                    <td className="py-2">
                      <div className="flex gap-4">
                        <div className="text-center">
                          <div className="text-white font-semibold">{server.tools}</div>
                          <div className="text-[10px] text-muted-foreground uppercase tracking-tighter">
                            Tools
                          </div>
                        </div>
                        <div className="text-center">
                          <div className="text-white font-semibold">{server.resources}</div>
                          <div className="text-[10px] text-muted-foreground uppercase tracking-tighter">
                            Res.
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2">
                      <div className="flex items-center gap-2 opacity-80 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        {server.status === 'running' ? (
                          <button
                            type="button"
                            onClick={() => handleStopServer(server.id)}
                            className="p-2 rounded-md bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-all"
                            title="Stop Instance"
                            aria-label={`Stop ${server.name}`}
                          >
                            <Square className="w-4 h-4 fill-current" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleStartServer(server.id)}
                            className="p-2 rounded-md bg-green-500/10 text-green-400 hover:bg-green-500/20 transition-all"
                            title="Start Instance"
                            aria-label={`Start ${server.name}`}
                          >
                            <Play className="w-4 h-4 fill-current" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedServer(server)}
                          className="p-2 rounded-md bg-white/10 text-white hover:bg-white/20 transition-all"
                          title="Configure Tools"
                          aria-label={`Configure tools for ${server.name}`}
                        >
                          <Settings className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {/* Advanced Features Hub */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FeatureLink
          icon={<Shield className="text-green-400" />}
          title="Security Sandbox"
          description="Manage ACLs and permissions for tools executing on host machine."
          action="Manage Policies"
          onClick={() => navigate('/settings/api')}
        />
        <FeatureLink
          icon={<Globe className="text-blue-400" />}
          title="Distributed Relays"
          description="Connect to remote MCP servers over WebSocket or SSE tunnels."
          action="Manage Tunnels"
          onClick={() => navigate('/workflows/nexus?layer=topology')}
        />
      </div>

      {showDeployModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="deploy-mcp-title"
        >
          <div className="w-full max-w-md rounded-xl border border-white/15 bg-slate-900 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="deploy-mcp-title" className="text-lg font-bold text-white">
                Deploy MCP Server
              </h2>
              <button
                type="button"
                aria-label="Close deploy modal"
                onClick={() => setShowDeployModal(false)}
                className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleDeployServer} className="space-y-4">
              <div>
                <label
                  htmlFor="mcp-server-name"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Server Name
                </label>
                <input
                  id="mcp-server-name"
                  type="text"
                  required
                  placeholder="e.g. google-workspace"
                  value={newServerName}
                  onChange={(e) => setNewServerName(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label
                  htmlFor="mcp-server-type"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Transport Mode
                </label>
                <select
                  id="mcp-server-type"
                  value={newServerType}
                  onChange={(e) => setNewServerType(e.target.value as 'local' | 'remote')}
                  className="w-full rounded-md border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="local">Local (stdio)</option>
                  <option value="remote">Remote (SSE / Streamable HTTP)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="mcp-server-endpoint"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Endpoint URL or Command
                </label>
                <input
                  id="mcp-server-endpoint"
                  type="text"
                  placeholder={
                    newServerType === 'remote'
                      ? 'https://mcp.example.com/sse'
                      : 'npx -y @modelcontextprotocol/server-filesystem'
                  }
                  value={newServerEndpoint}
                  onChange={(e) => setNewServerEndpoint(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <PremiumButton
                  type="button"
                  variant="ghost"
                  onClick={() => setShowDeployModal(false)}
                >
                  Cancel
                </PremiumButton>
                <PremiumButton type="submit" variant="primary" disabled={deploying}>
                  {deploying ? 'Deploying...' : 'Register Server'}
                </PremiumButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedServer && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="inspect-mcp-title"
        >
          <div className="w-full max-w-md rounded-xl border border-white/15 bg-slate-900 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="inspect-mcp-title" className="text-lg font-bold text-white">
                {selectedServer.name}
              </h2>
              <button
                type="button"
                aria-label="Close server inspector"
                onClick={() => setSelectedServer(null)}
                className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-sm text-slate-300">
              <p>
                <span className="text-slate-400">Status:</span>{' '}
                <span className="capitalize font-medium text-white">{selectedServer.status}</span>
              </p>
              <p>
                <span className="text-slate-400">Transport:</span>{' '}
                <span className="capitalize font-medium text-white">{selectedServer.type}</span>
              </p>
              <p>
                <span className="text-slate-400">Exposed Tools:</span> {selectedServer.tools}
              </p>
              <p>
                <span className="text-slate-400">Resources:</span> {selectedServer.resources}
              </p>
              {selectedServer.lastActive && (
                <p>
                  <span className="text-slate-400">Last Active:</span> {selectedServer.lastActive}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <PremiumButton variant="outline" onClick={() => navigate('/settings/api')}>
                ACL Settings
              </PremiumButton>
              <PremiumButton
                variant="primary"
                onClick={() => {
                  const id = selectedServer.id;
                  const running = selectedServer.status === 'running';
                  setSelectedServer(null);
                  if (running) {
                    void handleStopServer(id);
                  } else {
                    void handleStartServer(id);
                  }
                }}
              >
                {selectedServer.status === 'running' ? 'Stop Server' : 'Start Server'}
              </PremiumButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const MetricCard: React.FC<{ icon: React.ReactNode; label: string; value: string }> = ({
  icon,
  label,
  value,
}) => (
  <GlassCard className="p-4 flex items-center gap-4">
    <div className="w-12 h-12 rounded-md bg-white/5 flex items-center justify-center border border-white/10">
      {icon}
    </div>
    <div>
      <div className="text-xs text-muted-foreground uppercase font-bold tracking-wider">
        {label}
      </div>
      <div className="text-2xl font-bold text-white">{value}</div>
    </div>
  </GlassCard>
);

const FeatureLink: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action: string;
  onClick?: () => void;
}> = ({ icon, title, description, action, onClick }) => (
  <GlassCard className="p-4 flex flex-col items-start gap-4">
    <div className="p-3 rounded-md bg-white/5 border border-white/10">{icon}</div>
    <div>
      <h3 className="text-xl font-bold text-white">{title}</h3>
      <p className="text-gray-400 text-sm mt-1">{description}</p>
    </div>
    <PremiumButton variant="outline" className="mt-2 text-xs h-9 px-4" onClick={onClick}>
      {action}
    </PremiumButton>
  </GlassCard>
);

export default MCPHub;
