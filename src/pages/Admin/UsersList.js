import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { USERINFO_URL, USERID_URL } from '../../redux/Utils/constants';
import { useSelector, useDispatch } from 'react-redux';
import { setcredentials } from '../../redux/Slices/authSlice';
import Loader from '../../components/Loader';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/Table';
import PageTransition from '../PageTransition';
import { toast } from 'react-toastify';
import { Pencil, Trash2, X, Search, AlertTriangle } from 'lucide-react';
import { ACCESS_ROLES, getUserRole, getRoleMeta, isAdminUser } from '../../utils/roles';

const UserList = () => {
  const [users, setUsers] = useState([]);
  const [error, setError] = useState(0);
  const [loading, setLoading] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');

  // Edit role modal state
  const [editingUser, setEditingUser] = useState(null);
  const [selectedRole, setSelectedRole] = useState('Executive');
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete confirm modal state
  const [deletingUser, setDeletingUser] = useState(null);
  const [submittingDelete, setSubmittingDelete] = useState(false);

  const { userinfo } = useSelector((state) => state.auth);
  const dispatch = useDispatch();

  const isAdmin = isAdminUser(userinfo);
  const currentUserId = userinfo?._id || userinfo?.id || '';

  const fetchUsers = useCallback(async () => {
    setError(0);
    try {
      const res = await apiConnector(USERINFO_URL, 'GET', null, {
        Authorization: `Bearer ${userinfo?.token}`,
      });
      setUsers(res.data?.users || []);
      setLoading(0);
    } catch (err) {
      setError(1);
      setLoading(0);
      console.error(err);
    }
  }, [userinfo?.token]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (users || []).filter((u) => {
      const userRole = getUserRole(u);
      if (roleFilter !== 'ALL' && userRole !== roleFilter) return false;
      if (!q) return true;
      return (
        String(u.fname || '').toLowerCase().includes(q) ||
        String(u.email || '').toLowerCase().includes(q) ||
        userRole.toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, roleFilter]);

  const roleCounts = useMemo(() => {
    const counts = {};
    (users || []).forEach((u) => {
      const r = getUserRole(u);
      counts[r] = (counts[r] || 0) + 1;
    });
    return counts;
  }, [users]);

  const openEditModal = (user) => {
    if (!isAdmin) return;
    setEditingUser(user);
    setSelectedRole(getUserRole(user));
  };

  const handleSaveRole = async (e) => {
    e.preventDefault();
    if (!isAdmin || !editingUser) return;

    try {
      setSavingEdit(true);
      const res = await apiConnector(
        `${USERID_URL}${editingUser._id}`,
        'PUT',
        { role: selectedRole },
        { Authorization: `Bearer ${userinfo?.token}` }
      );
      if (res.data?.success && res.data?.user) {
        const updated = res.data.user;
        setUsers((prev) => prev.map((u) => (u._id === updated._id ? updated : u)));

        if (String(updated._id) === String(currentUserId)) {
          dispatch(
            setcredentials({
              ...userinfo,
              role: updated.role,
              isAdmin: updated.isAdmin,
            })
          );
        }

        toast.success('Access role updated successfully');
        setEditingUser(null);
      } else {
        toast.error(res.data?.message || 'Failed to update access role');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to update access role');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!isAdmin || !deletingUser) return;
    try {
      setSubmittingDelete(true);
      const res = await apiConnector(
        `${USERID_URL}${deletingUser._id}`,
        'DELETE',
        null,
        { Authorization: `Bearer ${userinfo?.token}` }
      );
      if (res.data?.success) {
        setUsers((prev) => prev.filter((u) => u._id !== deletingUser._id));
        toast.success('User deleted successfully');
        setDeletingUser(null);
      } else {
        toast.error(res.data?.message || 'Failed to delete user');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to delete user');
    } finally {
      setSubmittingDelete(false);
    }
  };

  const selectedRoleMeta = getRoleMeta(selectedRole);

  return (
    <PageTransition>
      <div className="w-full min-h-screen bg-black text-white py-6 px-4 sm:px-6 lg:px-8">
        <div className="w-full space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="px-2.5 py-0.5 rounded-full text-[13px] font-semibold tracking-wider uppercase bg-primary/10 text-primary border border-primary/20">
                  Administration
                </span>
                <span className="text-zinc-500 text-xs font-mono">• Security &amp; Access</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                User Management Directory
              </h1>
              <p className="text-zinc-400 text-xs sm:text-sm mt-1">
                All registered operators, administrators, and viewers with role-based portal access.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <span className="px-3.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-zinc-300 text-xs font-mono">
                {filteredUsers.length} / {users?.length || 0} Users
              </span>
            </div>
          </div>

          {/* Search & Role Filter Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, email, or role..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0d0d0d] border border-white/10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-primary/60 transition-colors"
              />
            </div>

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="px-3.5 py-2.5 rounded-xl bg-[#0d0d0d] border border-white/10 text-sm text-zinc-200 focus:outline-none focus:border-primary/60 cursor-pointer"
            >
              <option value="ALL">All Access Roles ({users.length})</option>
              {ACCESS_ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label} ({roleCounts[r.value] || 0})
                </option>
              ))}
            </select>
          </div>

          {error ? (
            <div className="w-full p-12 text-center bg-rose-500/10 border border-rose-500/20 rounded-2xl">
              <p className="text-lg font-bold text-rose-400">Unable to load users</p>
              <p className="text-sm text-zinc-400 mt-1">Please verify network connection and authorization privileges.</p>
            </div>
          ) : loading ? (
            <Loader />
          ) : (
            <div className="w-full rounded-2xl border border-white/10 bg-[#0d0d0d]/90 overflow-hidden shadow-2xl backdrop-blur-xl">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-white/5 border-b border-white/10">
                      <TableHead className="text-zinc-400 font-mono text-xs uppercase tracking-wider py-4">#</TableHead>
                      <TableHead className="text-zinc-400 font-mono text-xs uppercase tracking-wider py-4">Name</TableHead>
                      <TableHead className="text-zinc-400 font-mono text-xs uppercase tracking-wider py-4">Email Address</TableHead>
                      <TableHead className="text-zinc-400 font-mono text-xs uppercase tracking-wider py-4">Registered Date</TableHead>
                      <TableHead className="text-zinc-400 font-mono text-xs uppercase tracking-wider py-4">Access Role</TableHead>
                      {isAdmin && (
                        <TableHead className="text-zinc-400 font-mono text-xs uppercase tracking-wider py-4 text-right">
                          Actions
                        </TableHead>
                      )}
                    </TableRow>
                  </TableHeader>

                  <TableBody>
                    {filteredUsers.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={isAdmin ? 6 : 5} className="text-center py-10 text-zinc-500 text-sm">
                          No users match the current search or role filter.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredUsers.map((val, ind) => {
                        const roleName = getUserRole(val);
                        const roleMeta = getRoleMeta(roleName);
                        const isSelf = String(val._id) === String(currentUserId);
                        return (
                          <TableRow key={val._id || ind} className="border-b border-white/5 hover:bg-white/[0.02] transition-colors">
                            <TableCell className="font-mono text-xs text-zinc-500 py-3.5">{ind + 1}</TableCell>
                            <TableCell className="font-semibold text-white py-3.5">
                              <div className="flex items-center gap-2">
                                <span>{val.fname}</span>
                                {isSelf && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-white/10 text-zinc-300 border border-white/10">
                                    You
                                  </span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-zinc-300 font-mono text-xs py-3.5">{val.email}</TableCell>
                            <TableCell className="text-zinc-400 font-mono text-xs py-3.5">
                              {val.createdAt?.substring(0, 10) || '—'}
                            </TableCell>
                            <TableCell className="py-3.5">
                              <span
                                title={roleMeta.description}
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border font-mono ${roleMeta.badgeClass}`}
                              >
                                {roleMeta.label}
                              </span>
                            </TableCell>
                            {isAdmin && (
                              <TableCell className="py-3.5">
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(val)}
                                    title="Edit access role"
                                    className="p-2 rounded-lg bg-white/5 hover:bg-primary/20 border border-white/10 hover:border-primary/40 text-zinc-300 hover:text-primary transition-all"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isSelf}
                                    onClick={() => !isSelf && setDeletingUser(val)}
                                    title={isSelf ? 'Cannot delete your own account' : 'Delete user'}
                                    className="p-2 rounded-lg bg-white/5 hover:bg-rose-500/20 border border-white/10 hover:border-rose-500/40 text-zinc-300 hover:text-rose-400 transition-all disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-white/5 disabled:hover:text-zinc-300 disabled:hover:border-white/10"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Admin Edit Access Role Modal (Role Only) */}
      {editingUser && isAdmin && typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => !savingEdit && setEditingUser(null)}
          >
            <div
              className="bg-[#0e0e11] border border-white/15 rounded-2xl w-full max-w-sm p-6 shadow-2xl space-y-5 text-white"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between border-b border-white/10 pb-3.5">
                <div>
                  <h3 className="text-base font-bold text-white">Edit Access Role</h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {editingUser.fname} <span className="font-mono text-zinc-500">({editingUser.email})</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !savingEdit && setEditingUser(null)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveRole} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                    Access Role
                  </label>
                  <select
                    value={selectedRole}
                    onChange={(e) => setSelectedRole(e.target.value)}
                    disabled={String(editingUser._id) === String(currentUserId)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-black border border-white/15 text-white text-sm focus:outline-none focus:border-primary disabled:opacity-60"
                  >
                    {ACCESS_ROLES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                  <div className="mt-2.5 p-2.5 rounded-xl bg-white/[0.03] border border-white/10 text-[11px] text-zinc-400 leading-relaxed">
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border mr-2 ${selectedRoleMeta.badgeClass}`}>
                      {selectedRoleMeta.label}
                    </span>
                    {selectedRoleMeta.description}
                    {String(editingUser._id) === String(currentUserId) && (
                      <p className="text-amber-400 mt-1">Your own Admin role cannot be changed here.</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={() => setEditingUser(null)}
                    className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 text-xs font-semibold transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit || String(editingUser._id) === String(currentUserId)}
                    className="px-5 py-2 rounded-xl bg-primary hover:bg-amber-400 text-black text-xs font-bold shadow-lg shadow-primary/20 transition-all disabled:opacity-50"
                  >
                    {savingEdit ? 'Saving...' : 'Update Role'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Admin Delete Confirmation Modal */}
      {deletingUser && isAdmin && typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => !submittingDelete && setDeletingUser(null)}
          >
            <div
              className="bg-[#0e0e11] border border-rose-500/30 rounded-2xl w-full max-w-sm p-6 shadow-2xl space-y-4 text-white"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Delete User Account</h3>
                  <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                    Are you sure you want to permanently remove <strong className="text-white">{deletingUser.fname}</strong> (
                    <span className="font-mono text-zinc-300">{deletingUser.email}</span>)? This action cannot be undone.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
                <button
                  type="button"
                  disabled={submittingDelete}
                  onClick={() => setDeletingUser(null)}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 text-xs font-semibold transition-all"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submittingDelete}
                  onClick={handleConfirmDelete}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-lg shadow-rose-500/20 transition-all disabled:opacity-50"
                >
                  {submittingDelete ? 'Deleting...' : 'Delete User'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </PageTransition>
  );
};

export default UserList;
