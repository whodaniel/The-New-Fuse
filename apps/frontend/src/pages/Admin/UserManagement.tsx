import { Button, Card } from '@/components/ui';
import { User, UserService } from '@/services/UserService';
import { Users } from 'lucide-react';
import { useEffect, useState } from 'react';

// Simple Table Component if shared DataTable is complex to integrate without viewing,
// but let's try to build a clean Tailwind table here directly for guaranteed function.
const UserTable = ({
  users,
  onEdit,
  onDelete,
}: {
  users: User[];
  onEdit: (u: User) => void;
  onDelete: (id: string) => void;
}) => (
  <div className="overflow-x-auto">
    <table className="min-w-full divide-y divide-border/50">
      <thead className="bg-transparent">
        <tr>
          <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
            User
          </th>
          <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Role
          </th>
          <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Status
          </th>
          <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Created
          </th>
          <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Actions
          </th>
        </tr>
      </thead>
      <tbody className="bg-transparent divide-y divide-border/50">
        {users.map((user) => (
          <tr key={user.id}>
            <td className="px-3 py-2 whitespace-nowrap">
              <div className="flex items-center">
                <div className="flex-shrink-0 h-10 w-10">
                  <div className="h-10 w-10 rounded-full bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-300 font-bold">
                    {user.name.charAt(0)}
                  </div>
                </div>
                <div className="ml-4">
                  <div className="text-sm font-medium text-foreground">{user.name}</div>
                  <div className="text-sm text-muted-foreground">{user.email}</div>
                </div>
              </div>
            </td>
            <td className="px-3 py-2 whitespace-nowrap">
              <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-slate-500/15 border border-slate-500/30 text-slate-300 capitalize">
                {user.role}
              </span>
            </td>
            <td className="px-3 py-2 whitespace-nowrap">
              <span
                className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full capitalize ${
                  user.status === 'active'
                    ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                    : 'bg-red-500/15 border border-red-500/30 text-red-300'
                }`}
              >
                {user.status}
              </span>
            </td>
            <td className="px-3 py-2 whitespace-nowrap text-sm text-muted-foreground">
              {new Date(user.createdAt).toLocaleDateString()}
            </td>
            <td className="px-3 py-2 whitespace-nowrap text-right text-sm font-medium">
              <button
                type="button"
                onClick={() => onEdit(user)}
                className="text-indigo-400 hover:text-indigo-300 mr-4"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => onDelete(user.id)}
                className="text-red-400 hover:text-red-300"
              >
                Delete
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const UserManagement = () => {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadUsers();
  }, []);

  const loadUsers = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await UserService.getUsers();
      setUsers(data ?? []);
    } catch (error) {
      console.error('Failed to load users', error);
      setUsers([]);
      setError('Failed to load users from the API.');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm('Are you sure you want to delete this user?')) {
      await UserService.deleteUser(id);
      loadUsers();
    }
  };

  const handleEdit = (user: User) => {
    // Placeholder for edit modal
    console.log('Edit user', user);
  };

  if (loading) {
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
            <Users className="h-6 w-6 text-blue-600" />
            User Management
          </h1>
          <p className="text-muted-foreground">Manage system users and permissions</p>
        </div>
        <Button>Add User</Button>
      </div>

      <Card className="overflow-hidden">
        {error && (
          <div className="p-4 text-sm text-red-700 bg-red-50 border-b border-red-100">{error}</div>
        )}
        {users.length === 0 ? (
          <div className="p-4 text-sm text-muted-foreground">No users returned by the API.</div>
        ) : (
          <UserTable users={users} onEdit={handleEdit} onDelete={handleDelete} />
        )}
      </Card>
    </div>
  );
};

export default UserManagement;
