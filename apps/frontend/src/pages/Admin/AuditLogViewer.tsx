// @ts-nocheck
import { authFetch } from '@/utils/authToken';
import {
  Activity,
  AlertCircle,
  CheckCircle,
  Download,
  Eye,
  FileText,
  RefreshCw,
  Search,
  Shield,
  User,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';

interface AuditLog {
  id: string;
  timestamp: Date;
  type: 'user' | 'system' | 'security' | 'admin';
  action: string;
  user: string;
  ipAddress: string;
  resource: string;
  status: 'success' | 'warning' | 'error';
  details: string;
}

export default function AuditLogViewer() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [dateRange, setDateRange] = useState<'today' | 'week' | 'month' | 'all'>('today');
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  useEffect(() => {
    setPage(1);
  }, [searchTerm, selectedType, selectedStatus, dateRange]);

  useEffect(() => {
    loadLogs();
  }, [dateRange, selectedType, selectedStatus]);

  const loadLogs = async () => {
    setLoading(true);
    try {
      // Build query parameters
      const params = new URLSearchParams();
      params.append('limit', '100');

      if (dateRange !== 'all') {
        const now = new Date();
        let startDate: Date;

        switch (dateRange) {
          case 'today':
            startDate = new Date(now.setHours(0, 0, 0, 0));
            break;
          case 'week':
            startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
            break;
          case 'month':
            startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
            break;
          default:
            startDate = new Date(0);
        }

        params.append('startDate', startDate.toISOString());
      }

      if (selectedStatus !== 'all') {
        params.append('status', selectedStatus);
      }

      const response = await authFetch(`/api/admin/audit-logs?${params.toString()}`);

      if (!response.ok) {
        throw new Error(`Failed to fetch audit logs: ${response.statusText}`);
      }

      const data = await response.json();

      // Transform API response to match UI interface
      const transformedLogs: AuditLog[] = data.map((log: any) => ({
        id: log.id,
        timestamp: new Date(log.createdAt),
        type: (log.resourceType || 'system') as AuditLog['type'],
        action: log.action,
        user: log.userId || 'system',
        ipAddress: log.ipAddress || 'N/A',
        resource: log.resourceId || 'N/A',
        status: log.status === 'success' ? 'success' : log.status === 'error' ? 'error' : 'warning',
        details: log.errorMessage || JSON.stringify(log.details) || 'No details available',
      }));

      setLogs(transformedLogs);
    } catch (error) {
      console.error('Error loading logs:', error);
      setLogs([]);
    } finally {
      setLoading(false);
    }
  };

  const filteredLogs = logs.filter((log) => {
    const matchesSearch =
      log.action.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.user.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.resource.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesType = selectedType === 'all' || log.type === selectedType;
    const matchesStatus = selectedStatus === 'all' || log.status === selectedStatus;
    return matchesSearch && matchesType && matchesStatus;
  });

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedLogs = filteredLogs.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleExportLogs = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      filters: {
        searchTerm,
        selectedType,
        selectedStatus,
        dateRange,
      },
      totalMatching: filteredLogs.length,
      logs: filteredLogs.map((log) => ({
        ...log,
        timestamp: log.timestamp instanceof Date ? log.timestamp.toISOString() : log.timestamp,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tnf-audit-logs-${dateRange}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredLogs.length} audit log(s)`);
  };

  const getTypeBadge = (type: AuditLog['type']) => {
    const badges = {
      user: {
        bg: 'bg-blue-500/15 border border-blue-500/30',
        text: 'text-blue-300',
        icon: User,
      },
      system: {
        bg: 'bg-slate-500/15 border border-slate-500/30',
        text: 'text-slate-300',
        icon: Activity,
      },
      security: {
        bg: 'bg-red-500/15 border border-red-500/30',
        text: 'text-red-300',
        icon: Shield,
      },
      admin: {
        bg: 'bg-purple-500/15 border border-purple-500/30',
        text: 'text-purple-300',
        icon: Shield,
      },
    };
    return badges[type] || badges.system;
  };

  const getStatusIcon = (status: AuditLog['status']) => {
    const icons = {
      success: <CheckCircle className="h-5 w-5 text-emerald-400" />,
      warning: <AlertCircle className="h-5 w-5 text-amber-400" />,
      error: <XCircle className="h-5 w-5 text-red-400" />,
    };
    return icons[status] || icons.warning;
  };

  const formatTimestamp = (date: Date) => {
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  return (
    <div className="p-4 md:p-6 max-w-[1600px] mx-auto min-h-screen text-slate-100">
      {/* Header */}
      <div className="mb-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white mb-2 flex items-center">
              <FileText className="h-8 w-8 mr-3 text-blue-400" />
              Audit Log Viewer
            </h1>
            <p className="text-slate-400">Track and monitor system activity and user actions</p>
          </div>
          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={loadLogs}
              className="px-4 py-2 border border-white/15 bg-slate-900/60 text-slate-200 rounded-md hover:bg-white/10 flex items-center transition-colors"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExportLogs}
              className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-500 flex items-center transition-colors"
            >
              <Download className="h-4 w-4 mr-2" />
              Export Logs
            </button>
          </div>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="text-sm text-slate-400">Total Events</div>
          <div className="text-2xl font-bold text-white">{logs.length}</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="text-sm text-slate-400">Security Events</div>
          <div className="text-2xl font-bold text-red-400">
            {logs.filter((l) => l.type === 'security').length}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="text-sm text-slate-400">Admin Actions</div>
          <div className="text-2xl font-bold text-purple-400">
            {logs.filter((l) => l.type === 'admin').length}
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4">
          <div className="text-sm text-slate-400">Errors</div>
          <div className="text-2xl font-bold text-red-400">
            {logs.filter((l) => l.status === 'error').length}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          <div className="md:col-span-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                type="text"
                aria-label="Search audit logs"
                placeholder="Search logs..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-slate-950/90 border border-white/15 text-white placeholder:text-slate-500 rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <select
              aria-label="Filter by log type"
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="w-full px-4 py-2 bg-slate-950/90 border border-white/15 text-white rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
            >
              <option value="all">All Types</option>
              <option value="user">User</option>
              <option value="system">System</option>
              <option value="security">Security</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <div>
            <select
              aria-label="Filter by status"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full px-4 py-2 bg-slate-950/90 border border-white/15 text-white rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="success">Success</option>
              <option value="warning">Warning</option>
              <option value="error">Error</option>
            </select>
          </div>
          <div>
            <select
              aria-label="Filter by date range"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as any)}
              className="w-full px-4 py-2 bg-slate-950/90 border border-white/15 text-white rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
            >
              <option value="today">Today</option>
              <option value="week">This Week</option>
              <option value="month">This Month</option>
              <option value="all">All Time</option>
            </select>
          </div>
        </div>
      </div>

      {/* Logs Table */}
      <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-white/10">
            <thead className="bg-slate-950/60">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Timestamp
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Type
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Action
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  User
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  IP Address
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Resource
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Status
                </th>
                <th className="px-3 py-2 text-right text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-3 py-12 text-center">
                    <RefreshCw className="h-8 w-8 animate-spin text-blue-400 mx-auto mb-2" />
                    <p className="text-slate-400">Loading logs...</p>
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-12 text-center">
                    <FileText className="h-12 w-12 text-slate-500 mx-auto mb-2" />
                    <p className="text-slate-400">No logs found</p>
                  </td>
                </tr>
              ) : (
                paginatedLogs.map((log) => {
                  const typeBadge = getTypeBadge(log.type);
                  const TypeIcon = typeBadge.icon;
                  return (
                    <tr key={log.id} className="hover:bg-white/5 transition-colors">
                      <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-200">
                        {formatTimestamp(log.timestamp)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span
                          className={`px-2 py-1 inline-flex items-center text-xs leading-5 font-semibold rounded-full ${typeBadge.bg} ${typeBadge.text}`}
                        >
                          <TypeIcon className="h-3 w-3 mr-1" />
                          {log.type}
                        </span>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-sm font-medium text-white">
                        {log.action}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-200">
                        {log.user}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-400 font-mono">
                        {log.ipAddress}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-400 font-mono">
                        {log.resource}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{getStatusIcon(log.status)}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-right text-sm font-medium">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(log)}
                          aria-label={`Inspect audit log ${log.action}`}
                          className="text-blue-400 hover:text-blue-300 rounded p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        >
                          <Eye className="h-5 w-5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="bg-slate-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10">
          <div className="text-sm text-slate-300">
            Showing {paginatedLogs.length} of {filteredLogs.length} matching logs ({logs.length}{' '}
            total)
          </div>
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
              disabled={safePage <= 1}
              className="px-3 py-1 border border-white/15 bg-slate-900/60 text-slate-200 rounded hover:bg-white/10 disabled:opacity-40 disabled:pointer-events-none text-sm"
            >
              Previous
            </button>
            <span className="px-3 py-1 bg-blue-600 text-white rounded text-sm">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
              disabled={safePage >= totalPages}
              className="px-3 py-1 border border-white/15 bg-slate-900/60 text-slate-200 rounded hover:bg-white/10 disabled:opacity-40 disabled:pointer-events-none text-sm"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Log Details Modal */}
      {selectedLog && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-log-details-title"
        >
          <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-white/15 rounded-xl shadow-2xl p-6 max-w-2xl w-full">
            <h2
              id="audit-log-details-title"
              className="text-2xl font-bold text-slate-900 dark:text-white mb-4"
            >
              Log Details
            </h2>
            <div className="space-y-4">
              <div>
                <div className="text-sm text-muted-foreground">Timestamp</div>
                <div className="text-lg font-medium">{selectedLog.timestamp.toLocaleString()}</div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Action</div>
                <div className="text-lg font-medium">{selectedLog.action}</div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">User</div>
                <div className="text-lg font-medium">{selectedLog.user}</div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">IP Address</div>
                <div className="text-lg font-mono">{selectedLog.ipAddress}</div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Resource</div>
                <div className="text-lg font-mono">{selectedLog.resource}</div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Details</div>
                <div className="text-sm text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-white/10 p-4 rounded-md">
                  {selectedLog.details}
                </div>
              </div>
            </div>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="px-4 py-2 bg-slate-700 text-white rounded-md hover:bg-slate-600 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
