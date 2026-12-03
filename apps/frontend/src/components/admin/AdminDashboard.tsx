import React, { useEffect, useState } from 'react';
import { FiActivity, FiAlertCircle, FiMessageSquare, FiServer, FiUsers } from 'react-icons/fi';

export const AdminDashboard: React.FC = () => {
  const [stats, setStats] = useState({
    totalUsers: 0,
    activeUsers: 0,
    totalAgents: 0,
    activeAgents: 0,
    systemHealth: 0,
    userGrowth: 0,
    agentGrowth: 0,
  });

  const [recentActivities, setRecentActivities] = useState<
    Array<{
      id: string;
      type: string;
      user: string;
      action: string;
      timestamp: Date;
    }>
  >([]);

  const [alerts, setAlerts] = useState<
    Array<{
      id: string;
      level: 'info' | 'warning' | 'error';
      message: string;
      timestamp: Date;
    }>
  >([]);

  // Simulate fetching data
  useEffect(() => {
    // In a real implementation, this would fetch data from an API
    setStats({
      totalUsers: 256,
      activeUsers: 124,
      totalAgents: 78,
      activeAgents: 42,
      systemHealth: 98,
      userGrowth: 12,
      agentGrowth: 24,
    });

    setRecentActivities([
      {
        id: '1',
        type: 'user',
        user: 'John Doe',
        action: 'Created a new workspace',
        timestamp: new Date(Date.now() - 1000 * 60 * 5), // 5 minutes ago
      },
      {
        id: '2',
        type: 'agent',
        user: 'Research Assistant',
        action: 'Completed a task',
        timestamp: new Date(Date.now() - 1000 * 60 * 15), // 15 minutes ago
      },
      {
        id: '3',
        type: 'system',
        user: 'System',
        action: 'Backup completed',
        timestamp: new Date(Date.now() - 1000 * 60 * 30), // 30 minutes ago
      },
      {
        id: '4',
        type: 'user',
        user: 'Jane Smith',
        action: 'Updated profile',
        timestamp: new Date(Date.now() - 1000 * 60 * 45), // 45 minutes ago
      },
      {
        id: '5',
        type: 'agent',
        user: 'Code Assistant',
        action: 'Generated code',
        timestamp: new Date(Date.now() - 1000 * 60 * 60), // 1 hour ago
      },
    ]);

    setAlerts([
      {
        id: '1',
        level: 'info',
        message: 'System update scheduled for tomorrow',
        timestamp: new Date(Date.now() - 1000 * 60 * 120), // 2 hours ago
      },
      {
        id: '2',
        level: 'warning',
        message: 'High CPU usage detected',
        timestamp: new Date(Date.now() - 1000 * 60 * 180), // 3 hours ago
      },
    ]);
  }, []);

  // Format timestamp
  const formatTime = (date: Date) => {
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / (1000 * 60));

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins} min${diffMins === 1 ? '' : 's'} ago`;

    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours} hour${diffHours === 1 ? '' : 's'} ago`;

    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white mb-6">Admin Dashboard</h1>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <div className="p-4 rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md">
          <div className="text-sm text-slate-400">Total Users</div>
          <div className="flex items-center mt-1">
            <FiUsers className="mr-2 text-blue-400" />
            <div className="text-2xl font-bold text-white">{stats.totalUsers}</div>
          </div>
          <div className="text-sm text-slate-400 mt-1">
            <span className="text-emerald-400">↑</span>
            {stats.userGrowth}% since last month
          </div>
        </div>

        <div className="p-4 rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md">
          <div className="text-sm text-slate-400">Active Users</div>
          <div className="text-2xl font-bold text-white mt-1">{stats.activeUsers}</div>
          <div className="text-sm text-slate-400 mt-1">
            {stats.totalUsers > 0 ? Math.round((stats.activeUsers / stats.totalUsers) * 100) : 0}%
            of total users
          </div>
        </div>

        <div className="p-4 rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md">
          <div className="text-sm text-slate-400">Total Agents</div>
          <div className="flex items-center mt-1">
            <FiMessageSquare className="mr-2 text-emerald-400" />
            <div className="text-2xl font-bold text-white">{stats.totalAgents}</div>
          </div>
          <div className="text-sm text-slate-400 mt-1">
            <span className="text-emerald-400">↑</span>
            {stats.agentGrowth}% since last month
          </div>
        </div>

        <div className="p-4 rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md">
          <div className="text-sm text-slate-400">System Health</div>
          <div className="flex items-center mt-1">
            <FiServer className="mr-2 text-purple-400" />
            <div className="text-2xl font-bold text-white">{stats.systemHealth}%</div>
          </div>
          <div className="w-full bg-white/10 rounded-full h-2.5 mt-2">
            <div
              className="bg-emerald-500 h-2.5 rounded-full"
              style={{ width: `${stats.systemHealth}%` }}
            ></div>
          </div>
        </div>
      </div>

      {/* Recent Activity and Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md">
          <div className="p-4 border-b border-white/10">
            <h2 className="text-lg font-semibold text-white">Recent Activity</h2>
          </div>
          <div className="p-4">
            <div className="divide-y divide-white/10">
              {recentActivities.map((activity) => (
                <div key={activity.id} className="py-2">
                  <div className="flex justify-between gap-2">
                    <div className="flex">
                      <FiActivity
                        className={`mr-3 mt-1 shrink-0 ${activity.type === 'user' ? 'text-blue-400' : activity.type === 'agent' ? 'text-emerald-400' : 'text-slate-400'}`}
                      />
                      <div>
                        <div className="font-semibold text-white">{activity.user}</div>
                        <div className="text-sm text-slate-400">{activity.action}</div>
                      </div>
                    </div>
                    <div className="text-sm text-slate-400 shrink-0">
                      {formatTime(activity.timestamp)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md">
          <div className="p-4 border-b border-white/10">
            <h2 className="text-lg font-semibold text-white">System Alerts</h2>
          </div>
          <div className="p-4">
            <div className="space-y-4">
              {alerts.map((alert) => (
                <div
                  key={alert.id}
                  className={`p-4 rounded-md border flex items-start ${
                    alert.level === 'info'
                      ? 'bg-blue-500/10 border-blue-500/20 text-blue-200'
                      : alert.level === 'warning'
                        ? 'bg-amber-500/10 border-amber-500/20 text-amber-200'
                        : 'bg-red-500/10 border-red-500/20 text-red-200'
                  }`}
                >
                  <FiAlertCircle className="mr-3 mt-1 shrink-0" />
                  <div>
                    <div className="font-semibold">
                      {alert.level.charAt(0).toUpperCase() + alert.level.slice(1)}
                    </div>
                    <div className="text-sm">{alert.message}</div>
                    <div className="text-xs mt-1">{formatTime(alert.timestamp)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
