import { authFetch } from '@/utils/authToken';
import {
  Check,
  Edit,
  Eye,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  Unlock,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';

interface User {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'user' | 'moderator' | 'viewer';
  status: 'active' | 'inactive' | 'suspended';
  createdAt: Date;
  lastLogin: Date;
  emailVerified: boolean;
  workspaces: number;
  agents: number;
}

interface ApiUserResponse {
  id: string;
  email: string;
  name?: string;
  username?: string;
  role: string;
  isActive: boolean;
  createdAt: string;
  lastLogin?: string;
  emailVerified?: boolean;
  workspaceCount: number;
  agentCount: number;
}

export default function UserManagementFull() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRole, setSelectedRole] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedUsers, setSelectedUsers] = useState<Set<string>>(new Set());
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [detailUser, setDetailUser] = useState<User | null>(null);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [totalUsers, setTotalUsers] = useState(0);
  const [stats, setStats] = useState({ active: 0, inactive: 0, admins: 0 });
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    loadUsers();
  }, []);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const response = await authFetch(`/api/admin/users?page=${page}&limit=${limit}`);

      if (!response.ok) {
        throw new Error(`Failed to fetch users: ${response.statusText}`);
      }

      const data = await response.json();

      // Transform API response to match UI interface
      const transformedUsers: User[] = (data.data as ApiUserResponse[]).map((apiUser) => ({
        id: apiUser.id,
        email: apiUser.email,
        name: apiUser.name || apiUser.username || 'Unknown',
        role: apiUser.role.toLowerCase() as User['role'],
        status: apiUser.isActive ? 'active' : 'inactive',
        createdAt: new Date(apiUser.createdAt),
        lastLogin: apiUser.lastLogin ? new Date(apiUser.lastLogin) : new Date(apiUser.createdAt),
        emailVerified: apiUser.emailVerified || false,
        workspaces: apiUser.workspaceCount ?? 0,
        agents: apiUser.agentCount ?? 0,
      }));

      setUsers(transformedUsers);
      setTotalUsers(data.pagination?.total || transformedUsers.length);
      if (data.stats) {
        setStats(data.stats);
      }
    } catch (error) {
      console.error('Error loading users:', error);
      setUsers([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, [page, limit]);

  const filteredUsers = users.filter((user) => {
    const matchesSearch =
      user.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      user.email.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesRole = selectedRole === 'all' || user.role === selectedRole;
    const matchesStatus = selectedStatus === 'all' || user.status === selectedStatus;
    return matchesSearch && matchesRole && matchesStatus;
  });

  const getRoleBadge = (role: User['role']) => {
    const badges = {
      admin: 'bg-purple-500/15 border border-purple-500/30 text-purple-300',
      moderator: 'bg-blue-500/15 border border-blue-500/30 text-blue-300',
      user: 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300',
      viewer: 'bg-slate-500/15 border border-slate-500/30 text-slate-300',
    };
    return badges[role] || badges.viewer;
  };

  const getStatusBadge = (status: User['status']) => {
    const badges = {
      active: 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300',
      inactive: 'bg-amber-500/15 border border-amber-500/30 text-amber-300',
      suspended: 'bg-red-500/15 border border-red-500/30 text-red-300',
    };
    return badges[status] || badges.inactive;
  };

  const formatDate = (date: Date) => {
    return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const formatLastLogin = (date: Date) => {
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const hours = Math.floor(diff / (1000 * 60 * 60));

    if (hours < 1) return 'Just now';
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    return `${months}mo ago`;
  };

  const handleSelectUser = (userId: string) => {
    const newSelected = new Set(selectedUsers);
    if (newSelected.has(userId)) {
      newSelected.delete(userId);
    } else {
      newSelected.add(userId);
    }
    setSelectedUsers(newSelected);
  };

  const handleSelectAll = () => {
    if (selectedUsers.size === filteredUsers.length) {
      setSelectedUsers(new Set());
    } else {
      setSelectedUsers(new Set(filteredUsers.map((u) => u.id)));
    }
  };

  const handleDeleteUser = async (userId: string) => {
    if (confirm('Are you sure you want to delete this user?')) {
      try {
        const response = await authFetch(`/api/admin/users/${userId}`, { method: 'DELETE' });

        if (!response.ok) {
          throw new Error(`Failed to delete user: ${response.statusText}`);
        }

        // Remove from local state
        setUsers(users.filter((u) => u.id !== userId));
        toast.success('User deleted');
      } catch (error) {
        console.error('Error deleting user:', error);
        toast.error('Failed to delete user. Please try again.');
      }
    }
  };

  const handleBulkAction = async (action: string) => {
    if (selectedUsers.size === 0) return;
    setIsProcessing(true);
    try {
      const ids = Array.from(selectedUsers);
      let response;

      if (action === 'delete') {
        if (!confirm(`Are you sure you want to delete ${ids.length} users?`)) return;
        response = await authFetch('/api/admin/users/bulk-delete', {
          method: 'POST',
          body: JSON.stringify({ ids }),
        });
      } else if (action === 'activate' || action === 'suspend') {
        const isActive = action === 'activate';
        response = await authFetch('/api/admin/users/bulk-status', {
          method: 'PATCH',
          body: JSON.stringify({ ids, isActive }),
        });
      }

      if (response && response.ok) {
        await loadUsers();
        setSelectedUsers(new Set());
        toast.success(`Updated ${ids.length} user(s)`);
      } else {
        throw new Error('Bulk action failed');
      }
    } catch (error) {
      console.error('Error performing bulk action:', error);
      toast.error('Failed to perform bulk action. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCreateUser = async (userData: any) => {
    setIsProcessing(true);
    try {
      const response = await authFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(userData),
      });

      if (!response.ok) throw new Error('Failed to create user');

      setShowCreateModal(false);
      await loadUsers();
      toast.success('User created');
    } catch (error) {
      console.error('Error creating user:', error);
      toast.error('Failed to create user.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUpdateUser = async (userId: string, userData: any) => {
    setIsProcessing(true);
    try {
      const response = await authFetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify(userData),
      });

      if (!response.ok) throw new Error('Failed to update user');

      setShowEditModal(false);
      setSelectedUser(null);
      await loadUsers();
      toast.success('User updated');
    } catch (error) {
      console.error('Error updating user:', error);
      toast.error('Failed to update user.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-[1600px] mx-auto min-h-screen text-slate-100">
      {/* Header */}
      <div className="mb-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white mb-2 flex items-center">
              <Users className="h-8 w-8 mr-3 text-blue-400" />
              User Management
            </h1>
            <p className="text-slate-400">
              Manage users, roles, and permissions across the platform
            </p>
          </div>
          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={loadUsers}
              className="px-4 py-2 border border-white/15 bg-slate-900/60 text-slate-200 rounded-md hover:bg-white/10 flex items-center transition-colors"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-500 flex items-center transition-colors"
            >
              <Plus className="h-4 w-4 mr-2" />
              Add User
            </button>
          </div>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-6 transition-all hover:border-white/20">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-400 uppercase tracking-wider">
                Total Users
              </p>
              <p className="text-3xl font-extrabold text-white mt-1">{totalUsers}</p>
            </div>
            <div className="h-14 w-14 bg-blue-500/15 border border-blue-500/30 rounded-2xl flex items-center justify-center">
              <Users className="h-8 w-8 text-blue-400" />
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-6 transition-all hover:border-white/20">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-400 uppercase tracking-wider">
                Active
              </p>
              <p className="text-3xl font-extrabold text-emerald-400 mt-1">{stats.active}</p>
            </div>
            <div className="h-14 w-14 bg-emerald-500/15 border border-emerald-500/30 rounded-2xl flex items-center justify-center">
              <Check className="h-8 w-8 text-emerald-400" />
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-6 transition-all hover:border-white/20">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-400 uppercase tracking-wider">
                Admins
              </p>
              <p className="text-3xl font-extrabold text-violet-400 mt-1">{stats.admins}</p>
            </div>
            <div className="h-14 w-14 bg-violet-500/15 border border-violet-500/30 rounded-2xl flex items-center justify-center">
              <Shield className="h-8 w-8 text-violet-400" />
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-6 transition-all hover:border-white/20">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-400 uppercase tracking-wider">
                Inactive
              </p>
              <p className="text-3xl font-extrabold text-amber-400 mt-1">{stats.inactive}</p>
            </div>
            <div className="h-14 w-14 bg-amber-500/15 border border-amber-500/30 rounded-2xl flex items-center justify-center">
              <UserX className="h-8 w-8 text-amber-400" />
            </div>
          </div>
        </div>
      </div>

      {/* Filters and Search */}
      <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md p-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                type="text"
                aria-label="Search users by name or email"
                placeholder="Search users by name or email..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-slate-950/90 border border-white/15 text-white placeholder:text-slate-500 rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <select
              aria-label="Filter by role"
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value)}
              className="w-full px-4 py-2 bg-slate-950/90 border border-white/15 text-white rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
            >
              <option value="all">All Roles</option>
              <option value="admin">Admin</option>
              <option value="moderator">Moderator</option>
              <option value="user">User</option>
              <option value="viewer">Viewer</option>
            </select>
          </div>
          <div>
            <select
              aria-label="Filter by status"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full px-4 py-2 bg-slate-950/90 border border-white/15 text-white rounded-md focus:ring-2 focus:ring-blue-500 focus:outline-none"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
        </div>

        {/* Bulk Actions */}
        {selectedUsers.size > 0 && (
          <div className="mt-4 p-4 bg-blue-500/10 border border-blue-500/30 rounded-md flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium text-white">
                {selectedUsers.size} user(s) selected
              </span>
              <button
                type="button"
                onClick={() => handleBulkAction('activate')}
                className="text-sm px-3 py-1 bg-emerald-600 text-white rounded hover:bg-emerald-500"
              >
                <Unlock className="h-3 w-3 inline mr-1" />
                Activate
              </button>
              <button
                type="button"
                onClick={() => handleBulkAction('suspend')}
                className="text-sm px-3 py-1 bg-amber-600 text-white rounded hover:bg-amber-500"
              >
                <Lock className="h-3 w-3 inline mr-1" />
                Suspend
              </button>
              <button
                type="button"
                onClick={() => handleBulkAction('delete')}
                className="text-sm px-3 py-1 bg-red-600 text-white rounded hover:bg-red-500"
              >
                <Trash2 className="h-3 w-3 inline mr-1" />
                Delete
              </button>
            </div>
            <button
              type="button"
              onClick={() => setSelectedUsers(new Set())}
              className="text-sm text-slate-300 hover:text-white"
            >
              Clear Selection
            </button>
          </div>
        )}
      </div>

      {/* Users Table */}
      <div className="rounded-xl border border-white/10 bg-slate-900/60 backdrop-blur-xl shadow-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-white/10">
            <thead className="bg-slate-950/60">
              <tr>
                <th className="px-3 py-2 text-left">
                  <input
                    type="checkbox"
                    aria-label="Select all visible users"
                    checked={
                      selectedUsers.size === filteredUsers.length && filteredUsers.length > 0
                    }
                    onChange={handleSelectAll}
                    className="h-4 w-4 text-blue-500 rounded bg-slate-950 border-white/20"
                  />
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  User
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Role
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Status
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Workspaces/Agents
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Last Login
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">
                  Created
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
                    <p className="text-slate-400">Loading users...</p>
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-12 text-center">
                    <Users className="h-12 w-12 text-slate-500 mx-auto mb-2" />
                    <p className="text-slate-400">No users found</p>
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => (
                  <tr key={user.id} className="hover:bg-white/5 transition-colors">
                    <td className="px-3 py-2 whitespace-nowrap">
                      <input
                        type="checkbox"
                        aria-label={`Select user ${user.name}`}
                        checked={selectedUsers.has(user.id)}
                        onChange={() => handleSelectUser(user.id)}
                        className="h-4 w-4 text-blue-500 rounded bg-slate-950 border-white/20"
                      />
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="flex items-center">
                        <div className="flex-shrink-0 h-10 w-10 bg-blue-500/15 border border-blue-500/30 rounded-full flex items-center justify-center">
                          <span className="text-blue-300 font-semibold">
                            {user.name.charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <div className="ml-4">
                          <div className="text-sm font-medium text-white flex items-center">
                            {user.name}
                            {user.emailVerified && (
                              <Check className="h-4 w-4 text-emerald-400 ml-1" />
                            )}
                          </div>
                          <div className="text-sm text-slate-400">{user.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span
                        className={`px-2 py-1 inline-flex text-xs leading-5 font-semibold rounded-full ${getRoleBadge(user.role)}`}
                      >
                        {user.role}
                      </span>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span
                        className={`px-2 py-1 inline-flex text-xs leading-5 font-semibold rounded-full ${getStatusBadge(user.status)}`}
                      >
                        {user.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-300">
                      {user.workspaces} / {user.agents}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-300">
                      {formatLastLogin(user.lastLogin)}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-sm text-slate-300">
                      {formatDate(user.createdAt)}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-right text-sm font-medium">
                      <div className="flex items-center justify-end space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedUser(user);
                            setShowEditModal(true);
                          }}
                          className="text-blue-400 hover:text-blue-300 p-1 rounded"
                          title="Edit"
                          aria-label={`Edit ${user.name}`}
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailUser(user)}
                          className="text-emerald-400 hover:text-emerald-300 p-1 rounded"
                          title="View Details"
                          aria-label={`View details for ${user.name}`}
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(user.id)}
                          className="text-red-400 hover:text-red-300 p-1 rounded"
                          title="Delete"
                          aria-label={`Delete ${user.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="bg-slate-950/40 px-6 py-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10">
          <span className="text-sm text-slate-300 font-medium">
            Showing <span className="text-white font-bold">{filteredUsers.length}</span> of{' '}
            <span className="text-white font-bold">{totalUsers}</span> users
          </span>
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="px-4 py-2 text-sm font-semibold text-slate-200 bg-slate-900/60 border border-white/15 rounded-lg hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              Previous
            </button>
            <div className="flex items-center space-x-1">
              {[...Array(Math.min(5, Math.max(1, Math.ceil(totalUsers / limit))))].map((_, i) => {
                const pageNum = i + 1;
                return (
                  <button
                    type="button"
                    key={pageNum}
                    onClick={() => setPage(pageNum)}
                    className={`px-3.5 py-2 text-sm font-bold rounded-lg transition-all ${
                      page === pageNum
                        ? 'bg-blue-600 text-white shadow-md'
                        : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setPage((p) => p + 1)}
              disabled={page >= Math.ceil(totalUsers / limit)}
              className="px-4 py-2 text-sm font-semibold text-slate-200 bg-slate-900/60 border border-white/15 rounded-lg hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Create User Modal */}
      {showCreateModal && (
        <UserModal
          title="Create New User"
          isProcessing={isProcessing}
          onClose={() => setShowCreateModal(false)}
          onSave={handleCreateUser}
        />
      )}

      {/* Edit User Modal */}
      {showEditModal && selectedUser && (
        <UserModal
          title="Edit User"
          user={selectedUser}
          isProcessing={isProcessing}
          onClose={() => {
            setShowEditModal(false);
            setSelectedUser(null);
          }}
          onSave={(data) => handleUpdateUser(selectedUser.id, data)}
        />
      )}

      {/* View User Details Modal */}
      {detailUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-details-modal-title"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
        >
          <div className="bg-slate-900 border border-white/15 text-slate-100 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-slate-950/60">
              <h2 id="user-details-modal-title" className="text-xl font-bold text-white">
                User Details
              </h2>
              <button
                type="button"
                onClick={() => setDetailUser(null)}
                aria-label="Close user details"
                className="p-2 hover:bg-white/10 rounded-full transition-colors text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Name
                </div>
                <div className="text-base font-semibold text-white">{detailUser.name}</div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Email
                </div>
                <div className="text-sm text-slate-200">{detailUser.email}</div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Role
                  </div>
                  <div className="text-sm font-medium text-white capitalize">{detailUser.role}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Status
                  </div>
                  <div className="text-sm font-medium text-white capitalize">
                    {detailUser.status}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Workspaces
                  </div>
                  <div className="text-sm text-slate-200">{detailUser.workspaces}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Agents
                  </div>
                  <div className="text-sm text-slate-200">{detailUser.agents}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Email Verified
                  </div>
                  <div className="text-sm text-slate-200">
                    {detailUser.emailVerified ? 'Verified' : 'Unverified'}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Created
                  </div>
                  <div className="text-sm text-slate-200">{formatDate(detailUser.createdAt)}</div>
                </div>
              </div>
              <div className="pt-4 flex justify-end gap-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUser(detailUser);
                    setDetailUser(null);
                    setShowEditModal(true);
                  }}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-500"
                >
                  Edit User
                </button>
                <button
                  type="button"
                  onClick={() => setDetailUser(null)}
                  className="px-4 py-2 border border-white/15 bg-slate-950/60 text-slate-200 rounded-lg text-sm font-semibold hover:bg-white/10"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface UserModalProps {
  title: string;
  user?: User;
  onClose: () => void;
  onSave: (data: any) => void;
  isProcessing: boolean;
}

function UserModal({ title, user, onClose, onSave, isProcessing }: UserModalProps) {
  const [formData, setFormData] = useState({
    name: user?.name || '',
    email: user?.email || '',
    role: user?.role || 'user',
    password: '',
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(formData);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-modal-title"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div className="bg-slate-900 border border-white/15 text-slate-100 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-slate-950/60">
          <h2 id="user-modal-title" className="text-xl font-bold text-white">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 hover:bg-white/10 rounded-full transition-colors text-slate-400 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label
              htmlFor="user-full-name"
              className="block text-sm font-bold text-slate-300 mb-1 uppercase tracking-wider"
            >
              Full Name
            </label>
            <input
              id="user-full-name"
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-4 py-2 bg-slate-950/90 border border-white/15 text-white placeholder:text-slate-500 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none transition-all"
              placeholder="John Doe"
            />
          </div>
          <div>
            <label
              htmlFor="user-email-address"
              className="block text-sm font-bold text-slate-300 mb-1 uppercase tracking-wider"
            >
              Email Address
            </label>
            <input
              id="user-email-address"
              type="email"
              required
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              className="w-full px-4 py-2 bg-slate-950/90 border border-white/15 text-white placeholder:text-slate-500 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none transition-all"
              placeholder="john@example.com"
            />
          </div>
          {!user && (
            <div>
              <label
                htmlFor="user-initial-password"
                className="block text-sm font-bold text-slate-300 mb-1 uppercase tracking-wider"
              >
                Initial Password
              </label>
              <input
                id="user-initial-password"
                type="password"
                required
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                className="w-full px-4 py-2 bg-slate-950/90 border border-white/15 text-white placeholder:text-slate-500 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                placeholder="••••••••"
              />
            </div>
          )}
          <div>
            <label
              htmlFor="user-system-role"
              className="block text-sm font-bold text-slate-300 mb-1 uppercase tracking-wider"
            >
              System Role
            </label>
            <select
              id="user-system-role"
              value={formData.role}
              onChange={(e) => setFormData({ ...formData, role: e.target.value as any })}
              className="w-full px-4 py-2 bg-slate-950/90 border border-white/15 text-white rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
            >
              <option value="admin">Admin</option>
              <option value="moderator">Moderator</option>
              <option value="user">User</option>
              <option value="viewer">Viewer</option>
            </select>
          </div>
          <div className="pt-4 flex items-center justify-end space-x-3">
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2 border border-white/15 bg-slate-950/60 rounded-lg text-sm font-bold text-slate-200 hover:bg-white/10 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isProcessing}
              className="px-6 py-2 bg-blue-600 text-white rounded-lg text-sm font-bold hover:bg-blue-500 disabled:opacity-50 flex items-center transition-colors"
            >
              {isProcessing && <RefreshCw className="h-4 w-4 mr-2 animate-spin" />}
              {user ? 'Save Changes' : 'Create User'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
