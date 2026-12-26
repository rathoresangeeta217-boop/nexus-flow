import { useState, useEffect } from 'react';
import {
  UserProfile,
  UserRole,
  PortalTabName,
  PORTAL_TAB_DEFINITIONS,
  ALL_PORTAL_TABS,
  getDefaultTabsForRole,
  getEffectiveAllowedTabs,
  hasCustomTabPermissions,
  canAccessTab,
} from '../lib/users';
import { getFirebaseBearerHeaders } from '../lib/authHeaders';
import { useAuth } from '../contexts/AuthContext';
import {
  UserCheck,
  UserX,
  Loader2,
  User,
  UserPlus,
  X,
  Trash2,
  SlidersHorizontal,
  Check,
  RotateCcw,
  EyeOff,
  Lock,
} from 'lucide-react';

const SALES_PRESET_TABS: PortalTabName[] = [
  'Orders',
  'Quotations',
  'Showroom',
  'Dispatched',
  'Payments',
];

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  sales_executive: 'Sales Executive',
  employee: 'Employee',
  viewer: 'Viewer',
};

export function UsersTab() {
  const { profile, refreshProfile } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('admin');
  const [useCustomNewUserTabs, setUseCustomNewUserTabs] = useState(false);
  const [newUserTabs, setNewUserTabs] = useState<PortalTabName[]>(() => getDefaultTabsForRole('admin'));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [userPendingDelete, setUserPendingDelete] = useState<UserProfile | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);

  // Per-user Tab Access Modal state
  const [editingTabsUser, setEditingTabsUser] = useState<UserProfile | null>(null);
  const [draftTabs, setDraftTabs] = useState<PortalTabName[]>([]);
  const [isSavingTabs, setIsSavingTabs] = useState(false);

  const callAdminUsersApi = async (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    body?: Record<string, any>
  ) => {
    const headers = await getFirebaseBearerHeaders(
      body ? { 'Content-Type': 'application/json' } : {}
    );
    if (!headers) {
      throw new Error('Please sign in with an approved super_admin account.');
    }
    const res = await fetch('/api/admin/users', {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      throw new Error(data?.error || `Request failed (${res.status})`);
    }
    return data;
  };

  const fetchUsers = async () => {
    try {
      const data = await callAdminUsersApi('GET');
      const allUsers = Array.isArray(data.users) ? (data.users as UserProfile[]) : [];
      allUsers.sort((a, b) => (a.displayName || a.email || '').localeCompare(b.displayName || b.email || ''));
      setUsers(allUsers);
    } catch (err: any) {
      console.error('Error fetching users', err);
      setActionError(err?.message || 'Could not load users from server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const showSuccess = (msg: string) => {
    setActionError(null);
    setActionSuccess(msg);
    setTimeout(() => {
      setActionSuccess((current) => (current === msg ? null : current));
    }, 4000);
  };

  const handleToggleActive = async (uid: string, currentStatus: boolean | undefined) => {
    try {
      setActionError(null);
      await callAdminUsersApi('PATCH', { uid, isActive: !currentStatus });
      fetchUsers();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to update user status.');
    }
  };

  const handleRoleChange = async (uid: string, newRole: UserRole) => {
    try {
      setActionError(null);
      await callAdminUsersApi('PATCH', { uid, role: newRole });
      fetchUsers();
      showSuccess('Updated user role and Firebase Auth custom claim.');
    } catch (err: any) {
      setActionError(err?.message || 'Failed to update user role.');
    }
  };

  const openTabsModal = (targetUser: UserProfile) => {
    setActionError(null);
    setEditingTabsUser(targetUser);
    setDraftTabs(getEffectiveAllowedTabs(targetUser));
  };

  const toggleDraftTab = (tab: PortalTabName) => {
    if (!editingTabsUser) return;
    // Prevent the signed-in admin from locking themselves out of Users management
    if (editingTabsUser.uid === profile?.uid && tab === 'Users') return;
    setDraftTabs((prev) =>
      prev.includes(tab) ? prev.filter((t) => t !== tab) : ALL_PORTAL_TABS.filter((t) => t === tab || prev.includes(t))
    );
  };

  const applyPreset = (preset: 'all' | 'default' | 'sales' | 'none') => {
    if (!editingTabsUser) return;
    const isSelf = editingTabsUser.uid === profile?.uid;
    let next: PortalTabName[] = [];
    if (preset === 'all') {
      next = [...ALL_PORTAL_TABS];
    } else if (preset === 'default') {
      next = getDefaultTabsForRole(editingTabsUser.role);
    } else if (preset === 'sales') {
      next = [...SALES_PRESET_TABS];
    } else {
      next = [];
    }
    if (isSelf && !next.includes('Users')) {
      next = [...next, 'Users'];
    }
    setDraftTabs(ALL_PORTAL_TABS.filter((t) => next.includes(t)));
  };

  const handleSaveTabs = async () => {
    if (!editingTabsUser) return;
    setIsSavingTabs(true);
    setActionError(null);
    try {
      const isSelf = editingTabsUser.uid === profile?.uid;
      const finalTabs: PortalTabName[] =
        isSelf && !draftTabs.includes('Users') ? [...draftTabs, 'Users'] : draftTabs;
      await callAdminUsersApi('PATCH', { uid: editingTabsUser.uid, allowedTabs: finalTabs });
      setUsers((prev) =>
        prev.map((u) => (u.uid === editingTabsUser.uid ? { ...u, allowedTabs: ALL_PORTAL_TABS.filter((t) => finalTabs.includes(t)) } : u))
      );
      if (isSelf) {
        await refreshProfile();
      }
      const label = editingTabsUser.displayName || editingTabsUser.email;
      setEditingTabsUser(null);
      showSuccess(`Updated visible tabs for ${label} (${finalTabs.length} of ${ALL_PORTAL_TABS.length} tabs enabled).`);
    } catch (err: any) {
      console.error('Failed to save tab permissions:', err);
      setActionError(err?.message || 'Failed to save tab permissions.');
    } finally {
      setIsSavingTabs(false);
    }
  };

  const handleResetTabsToDefault = async () => {
    if (!editingTabsUser) return;
    setIsSavingTabs(true);
    setActionError(null);
    try {
      await callAdminUsersApi('PATCH', { uid: editingTabsUser.uid, allowedTabs: null });
      setUsers((prev) =>
        prev.map((u) => {
          if (u.uid !== editingTabsUser.uid) return u;
          const next = { ...u };
          delete next.allowedTabs;
          return next;
        })
      );
      if (editingTabsUser.uid === profile?.uid) {
        await refreshProfile();
      }
      const label = editingTabsUser.displayName || editingTabsUser.email || 'user';
      setEditingTabsUser(null);
      showSuccess(`Reset ${label} back to ${ROLE_LABELS[editingTabsUser.role] || editingTabsUser.role || 'default'} default tabs.`);
    } catch (err: any) {
      console.error('Failed to reset tab permissions:', err);
      setActionError(err?.message || 'Failed to reset tab permissions.');
    } finally {
      setIsSavingTabs(false);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!userPendingDelete || userPendingDelete.uid === profile?.uid) return;
    setIsDeletingUser(true);
    setActionError(null);
    try {
      await callAdminUsersApi('DELETE', { uid: userPendingDelete.uid });
      setUsers((prev) => prev.filter((u) => u.uid !== userPendingDelete.uid));
      setUserPendingDelete(null);
    } catch (err: any) {
      console.error('Failed to delete user:', err);
      setActionError(err?.message || 'Failed to delete user.');
    } finally {
      setIsDeletingUser(false);
    }
  };

  const handleNewUserRoleChange = (nextRole: UserRole) => {
    setRole(nextRole);
    if (!useCustomNewUserTabs) {
      setNewUserTabs(getDefaultTabsForRole(nextRole));
    }
  };

  const toggleNewUserTab = (tab: PortalTabName) => {
    setNewUserTabs((prev) =>
      prev.includes(tab) ? prev.filter((t) => t !== tab) : ALL_PORTAL_TABS.filter((t) => t === tab || prev.includes(t))
    );
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      await callAdminUsersApi('POST', {
        name,
        email,
        password,
        role,
        ...(useCustomNewUserTabs ? { allowedTabs: newUserTabs } : {}),
      });
      setIsAddModalOpen(false);
      setName('');
      setEmail('');
      setPassword('');
      setRole('admin');
      setUseCustomNewUserTabs(false);
      setNewUserTabs(getDefaultTabsForRole('admin'));
      fetchUsers();
      showSuccess('User created with server-verified custom claims.');
    } catch (err: any) {
      setError(err?.message || 'Failed to create user.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!canAccessTab(profile, 'Users')) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-slate-500">You do not have permission to view this page.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold text-slate-800">User Management</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Control roles, account status, and exactly which portal tabs each user can see.
          </p>
        </div>
        <button
          onClick={() => setIsAddModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white font-semibold rounded-xl hover:bg-indigo-700 transition-colors shadow-sm cursor-pointer"
        >
          <UserPlus className="w-5 h-5" />
          Add New User
        </button>
      </div>

      {actionError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center justify-between gap-3 text-sm font-medium">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="p-1 text-rose-500 hover:bg-rose-100 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {actionSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-between gap-3 text-sm font-medium">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{actionSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionSuccess(null)}
            className="p-1 text-emerald-600 hover:bg-emerald-100 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="px-6 py-4 text-sm font-semibold text-slate-600">User</th>
                <th className="px-6 py-4 text-sm font-semibold text-slate-600">Role</th>
                <th className="px-6 py-4 text-sm font-semibold text-slate-600">Visible Tabs</th>
                <th className="px-6 py-4 text-sm font-semibold text-slate-600">Status</th>
                <th className="px-6 py-4 text-sm font-semibold text-slate-600 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((user) => {
                const effectiveTabs = getEffectiveAllowedTabs(user);
                const isCustom = hasCustomTabPermissions(user);
                const isMutedAll = effectiveTabs.length === 0;
                const isAllTabs = effectiveTabs.length === ALL_PORTAL_TABS.length;
                const previewTabs = effectiveTabs.slice(0, 3).join(', ');
                const extraCount = Math.max(0, effectiveTabs.length - 3);

                return (
                  <tr key={user.uid} className="hover:bg-slate-50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 shrink-0 font-bold">
                          {user.displayName ? user.displayName.charAt(0).toUpperCase() : <User className="w-5 h-5" />}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-medium text-slate-900">{user.displayName || user.email}</p>
                            {user.uid === profile?.uid && (
                              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                You
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-slate-500">{user.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <select
                        value={user.role}
                        onChange={(e) => handleRoleChange(user.uid, e.target.value as UserRole)}
                        disabled={user.uid === profile?.uid}
                        className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
                      >
                        <option value="super_admin">Super Admin</option>
                        <option value="admin">Admin</option>
                        <option value="sales_executive">Sales Executive</option>
                        <option value="employee">Employee</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    </td>
                    <td className="px-6 py-4">
                      <button
                        type="button"
                        onClick={() => openTabsModal(user)}
                        className="text-left group cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isMutedAll ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                              <EyeOff className="w-3 h-3" />
                              Muted (0 tabs)
                            </span>
                          ) : isCustom ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              Custom · {effectiveTabs.length}/{ALL_PORTAL_TABS.length} tabs
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-700">
                              Role Default · {effectiveTabs.length}/{ALL_PORTAL_TABS.length} tabs
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-1 group-hover:text-indigo-600 transition-colors">
                          {isMutedAll
                            ? 'All portal tabs hidden'
                            : isAllTabs
                            ? 'All portal tabs visible'
                            : `${previewTabs}${extraCount > 0 ? ` +${extraCount} more` : ''}`}
                        </p>
                      </button>
                    </td>
                    <td className="px-6 py-4">
                      {user.isActive ? (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700">
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
                          Pending Approval
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openTabsModal(user)}
                          className="inline-flex items-center px-3 py-1.5 rounded-lg text-sm font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer"
                        >
                          <SlidersHorizontal className="w-4 h-4 mr-1.5" />
                          Set Tabs
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(user.uid, user.isActive)}
                          disabled={user.uid === profile?.uid}
                          className={`inline-flex items-center px-3 py-1.5 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer ${
                            user.isActive
                              ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                              : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                          }`}
                        >
                          {user.isActive ? (
                            <>
                              <UserX className="w-4 h-4 mr-1.5" /> Suspend
                            </>
                          ) : (
                            <>
                              <UserCheck className="w-4 h-4 mr-1.5" /> Approve
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setUserPendingDelete(user)}
                          disabled={user.uid === profile?.uid}
                          title={user.uid === profile?.uid ? 'You cannot delete your own account' : 'Delete User'}
                          className="inline-flex items-center px-3 py-1.5 rounded-lg text-sm font-medium bg-rose-50 text-rose-600 hover:bg-rose-100 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4 mr-1.5" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-slate-500">
                    No users found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manage Per-User Tab Visibility Modal */}
      {editingTabsUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-4">
              <div>
                <h3 className="font-bold text-slate-900 text-lg">
                  Visible Tabs — {editingTabsUser.displayName || editingTabsUser.email}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingTabsUser.email} · {ROLE_LABELS[editingTabsUser.role] || editingTabsUser.role || 'Staff'} ·{' '}
                  <span className="font-semibold text-indigo-600">
                    {draftTabs.length} of {ALL_PORTAL_TABS.length} tabs selected
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTabsUser(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 overflow-y-auto space-y-5 custom-scrollbar">
              {/* Quick Presets */}
              <div className="flex items-center justify-between gap-2 flex-wrap bg-slate-50 border border-slate-200/80 rounded-xl p-3">
                <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">Quick Presets</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => applyPreset('all')}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:border-indigo-300 hover:text-indigo-700 transition-colors cursor-pointer"
                  >
                    All Tabs ({ALL_PORTAL_TABS.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('sales')}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:border-indigo-300 hover:text-indigo-700 transition-colors cursor-pointer"
                  >
                    Sales Preset
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('default')}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:border-indigo-300 hover:text-indigo-700 transition-colors cursor-pointer"
                  >
                    Role Default
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset('none')}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                  >
                    Mute All
                  </button>
                </div>
              </div>

              {/* Tab Sections */}
              {(['Operations', 'Analytics'] as const).map((section) => {
                const sectionTabs = PORTAL_TAB_DEFINITIONS.filter((t) => t.section === section);
                return (
                  <div key={section} className="space-y-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                      {section === 'Analytics' ? 'Analytics & Administration' : section}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {sectionTabs.map((tab) => {
                        const isChecked = draftTabs.includes(tab.name);
                        const isLockedSelfUsers = editingTabsUser.uid === profile?.uid && tab.name === 'Users';

                        return (
                          <button
                            key={tab.name}
                            type="button"
                            disabled={isLockedSelfUsers}
                            onClick={() => toggleDraftTab(tab.name)}
                            className={`flex items-start gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer disabled:cursor-not-allowed ${
                              isChecked
                                ? 'bg-indigo-50/70 border-indigo-300 shadow-xs'
                                : 'bg-white border-slate-200 hover:border-slate-300 opacity-75 hover:opacity-100'
                            }`}
                          >
                            <div
                              className={`mt-0.5 w-5 h-5 rounded-md flex items-center justify-center shrink-0 border transition-colors ${
                                isChecked
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'bg-white border-slate-300 text-transparent'
                              }`}
                            >
                              {isLockedSelfUsers ? <Lock className="w-3 h-3" /> : <Check className="w-3.5 h-3.5" />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`text-sm font-semibold ${
                                    isChecked ? 'text-slate-900' : 'text-slate-600'
                                  }`}
                                >
                                  {tab.label}
                                </span>
                                <span
                                  className={`text-[10px] font-bold uppercase tracking-wide ${
                                    isLockedSelfUsers
                                      ? 'text-slate-500'
                                      : isChecked
                                      ? 'text-indigo-600'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {isLockedSelfUsers ? 'Required' : isChecked ? 'Visible' : 'Hidden'}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5 leading-snug">{tab.description}</p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/80 flex items-center justify-between gap-3 flex-wrap">
              <button
                type="button"
                disabled={isSavingTabs || !hasCustomTabPermissions(editingTabsUser)}
                onClick={handleResetTabsToDefault}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                title="Remove custom override and follow role defaults"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Use Role Default
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={isSavingTabs}
                  onClick={() => setEditingTabsUser(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSavingTabs}
                  onClick={handleSaveTabs}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors disabled:opacity-60 inline-flex items-center gap-2 cursor-pointer"
                >
                  {isSavingTabs && <Loader2 className="w-4 h-4 animate-spin" />}
                  Save Tab Access
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal for adding user */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in duration-150">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-800 text-lg">Add New User</h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="p-6 space-y-4 overflow-y-auto custom-scrollbar">
              {error && (
                <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-lg text-sm">
                  {error}
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Display Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Mahesh"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Email Address *</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. mahesh@srkmodular.com"
                  required
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Password *</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  required
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Role</label>
                <select
                  value={role}
                  onChange={(e) => handleNewUserRoleChange(e.target.value as UserRole)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="super_admin">Super Admin</option>
                  <option value="admin">Admin</option>
                  <option value="sales_executive">Sales Executive</option>
                  <option value="employee">Employee</option>
                  <option value="viewer">Viewer</option>
                </select>
              </div>

              {/* Optional custom visible tabs on creation */}
              <div className="pt-1 border-t border-slate-100">
                <label className="flex items-center gap-2.5 cursor-pointer select-none py-1">
                  <input
                    type="checkbox"
                    checked={useCustomNewUserTabs}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      setUseCustomNewUserTabs(enabled);
                      if (enabled) {
                        setNewUserTabs(getDefaultTabsForRole(role));
                      }
                    }}
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="text-sm font-medium text-slate-700">Choose specific visible tabs now</span>
                </label>

                {useCustomNewUserTabs && (
                  <div className="mt-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>{newUserTabs.length} of {ALL_PORTAL_TABS.length} tabs selected</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setNewUserTabs([...ALL_PORTAL_TABS])}
                          className="text-indigo-600 font-semibold hover:underline cursor-pointer"
                        >
                          All
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewUserTabs([])}
                          className="text-rose-600 font-semibold hover:underline cursor-pointer"
                        >
                          None
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {PORTAL_TAB_DEFINITIONS.map((tab) => {
                        const checked = newUserTabs.includes(tab.name);
                        return (
                          <button
                            key={tab.name}
                            type="button"
                            onClick={() => toggleNewUserTab(tab.name)}
                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-medium text-left transition-colors cursor-pointer ${
                              checked
                                ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
                                : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 border ${
                                checked
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'border-slate-300 bg-white text-transparent'
                              }`}
                            >
                              <Check className="w-2.5 h-2.5" />
                            </span>
                            <span className="truncate">{tab.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg text-sm font-medium transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-semibold hover:bg-indigo-700 transition-colors disabled:opacity-50 flex items-center gap-2 cursor-pointer"
                >
                  {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  Create User
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      {userPendingDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Delete User?</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Are you sure you want to remove{' '}
                  <strong>{userPendingDelete.displayName || userPendingDelete.email}</strong> ({userPendingDelete.email}
                  ) from the Admin Panel?
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isDeletingUser}
                onClick={() => setUserPendingDelete(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingUser}
                onClick={handleConfirmDeleteUser}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
              >
                {isDeletingUser ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>{isDeletingUser ? 'Deleting...' : 'Yes, Delete User'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


