'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  getCmsUsers,
  unlockCmsUser,
  updateCmsUserStatus,
  resetCmsUserPassword,
  updateCmsUserRole,
} from '@/lib/main-design/api';
import { getCookieValue } from './client-security';

export default function CmsUsersPanel({
  initialUsers = [],
  initialMeta = { total: 0, page: 1, limit: 30, totalPages: 1 },
  initialStats = { total: 0, active: 0, suspended: 0, locked: 0 },
  accessToken,
  currentUserId = null,
}) {
  const getActiveToken = () => accessToken || (typeof document !== 'undefined' ? getCookieValue('hes_access_token') : '');
  const [users, setUsers] = useState(initialUsers);
  const [meta, setMeta] = useState(initialMeta);
  const [stats, setStats] = useState(initialStats);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [feedback, setFeedback] = useState(null);

  // Password reset modal state
  const [resetModalUser, setResetModalUser] = useState(null);
  const [customPassword, setCustomPassword] = useState('');
  const [generatedPasswordResult, setGeneratedPasswordResult] = useState(null);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Role change modal state
  const [roleModalUser, setRoleModalUser] = useState(null);
  const [selectedRole, setSelectedRole] = useState('MEMBER');
  const [isUpdatingRole, setIsUpdatingRole] = useState(false);

  // Fetch users whenever filters change
  const fetchUsersList = async (targetPage = page, query = searchQuery, status = statusFilter, role = roleFilter) => {
    setIsLoading(true);
    try {
      const activeToken = getActiveToken();
      const res = await getCmsUsers(activeToken, {
        q: query.trim() || undefined,
        status,
        role,
        page: targetPage,
        limit: 30,
      });

      if (res.error) {
        setFeedback({ type: 'error', message: res.error });
      } else {
        setUsers(res.users);
        setMeta(res.meta);
        setStats(res.stats);
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Error al cargar usuarios' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    fetchUsersList(1, searchQuery, statusFilter, roleFilter);
  };

  const handleStatusFilterChange = (newStatus) => {
    setStatusFilter(newStatus);
    setPage(1);
    fetchUsersList(1, searchQuery, newStatus, roleFilter);
  };

  const handleRoleFilterChange = (newRole) => {
    setRoleFilter(newRole);
    setPage(1);
    fetchUsersList(1, searchQuery, statusFilter, newRole);
  };

  const handlePageChange = (newPage) => {
    setPage(newPage);
    fetchUsersList(newPage, searchQuery, statusFilter, roleFilter);
  };

  // Action: Unlock failed login attempts
  const handleUnlockAttempts = async (user) => {
    if (!confirm(`¿Desbloquear los intentos de inicio de sesión de "${user.displayName || user.email}"? Esto le permitirá iniciar sesión de inmediato.`)) {
      return;
    }

    setActionLoadingId(user.id);
    try {
      await unlockCmsUser(getActiveToken(), user.id);
      setUsers((prev) =>
        prev.map((u) =>
          u.id === user.id ? { ...u, failedLoginCount: 0, lockedUntil: null, isLocked: false } : u
        )
      );
      setStats((prev) => ({ ...prev, locked: Math.max(0, prev.locked - 1) }));
      setFeedback({
        type: 'success',
        message: `Intentos fallidos de "${user.displayName || user.email}" restablecidos a 0. Usuario desbloqueado exitosamente.`,
      });
    } catch (err) {
      alert('Error al desbloquear usuario: ' + (err.message || err));
    } finally {
      setActionLoadingId(null);
    }
  };

  // Action: Toggle block/unblock (SUSPENDED / ACTIVE)
  const handleToggleStatus = async (user) => {
    const isCurrentlyActive = user.status === 'ACTIVE';
    const newStatus = isCurrentlyActive ? 'SUSPENDED' : 'ACTIVE';

    if (isCurrentlyActive && user.id === currentUserId) {
      alert('No puedes suspender tu propia cuenta de administrador.');
      return;
    }

    const message = isCurrentlyActive
      ? `¿Estás seguro de BLOQUEAR/SUSPENDER la cuenta de "${user.displayName || user.email}"? El usuario no podrá iniciar sesión y sus sesiones activas serán canceladas inmediatamente.`
      : `¿Reactivar y desbloquear la cuenta de "${user.displayName || user.email}"? El usuario podrá volver a acceder.`;

    if (!confirm(message)) return;

    setActionLoadingId(user.id);
    try {
      await updateCmsUserStatus(getActiveToken(), user.id, newStatus);
      setUsers((prev) =>
        prev.map((u) =>
          u.id === user.id
            ? {
                ...u,
                status: newStatus,
                isLocked: newStatus === 'ACTIVE' ? false : u.isLocked,
                failedLoginCount: newStatus === 'ACTIVE' ? 0 : u.failedLoginCount,
                lockedUntil: newStatus === 'ACTIVE' ? null : u.lockedUntil,
              }
            : u
        )
      );

      // Update stats counters
      setStats((prev) => ({
        ...prev,
        active: isCurrentlyActive ? Math.max(0, prev.active - 1) : prev.active + 1,
        suspended: isCurrentlyActive ? prev.suspended + 1 : Math.max(0, prev.suspended - 1),
        locked: isCurrentlyActive ? prev.locked : Math.max(0, prev.locked - (user.isLocked ? 1 : 0)),
      }));

      setFeedback({
        type: 'success',
        message: isCurrentlyActive
          ? `Cuenta de "${user.displayName || user.email}" suspendida.`
          : `Cuenta de "${user.displayName || user.email}" reactivada con éxito.`,
      });
    } catch (err) {
      alert('Error al actualizar estado del usuario: ' + (err.message || err));
    } finally {
      setActionLoadingId(null);
    }
  };

  // Action: Open password reset modal
  const handleOpenResetModal = (user) => {
    setResetModalUser(user);
    setCustomPassword('');
    setGeneratedPasswordResult(null);
    setCopiedPassword(false);
  };

  // Action: Submit password reset
  const handleConfirmResetPassword = async (e) => {
    e.preventDefault();
    if (!resetModalUser) return;

    if (customPassword && customPassword.length < 8) {
      alert('La contraseña personalizada debe contener al menos 8 caracteres.');
      return;
    }

    setIsResetting(true);
    try {
      const res = await resetCmsUserPassword(getActiveToken(), resetModalUser.id, customPassword || null);
      const tempPass = res?.data?.tempPassword || customPassword;
      setGeneratedPasswordResult(tempPass);

      // Update user in local state (unlocked + passwordChangedAt updated)
      setUsers((prev) =>
        prev.map((u) =>
          u.id === resetModalUser.id
            ? {
                ...u,
                failedLoginCount: 0,
                lockedUntil: null,
                isLocked: false,
                passwordChangedAt: new Date().toISOString(),
              }
            : u
        )
      );

      setFeedback({
        type: 'success',
        message: `Contraseña restablecida exitosamente para "${resetModalUser.displayName || resetModalUser.email}".`,
      });
    } catch (err) {
      alert('Error al restablecer contraseña: ' + (err.message || err));
    } finally {
      setIsResetting(false);
    }
  };

  // Copy password to clipboard
  const handleCopyPassword = () => {
    if (!generatedPasswordResult) return;
    navigator.clipboard.writeText(generatedPasswordResult);
    setCopiedPassword(true);
    setTimeout(() => setCopiedPassword(false), 3000);
  };

  // Action: Open role modal
  const handleOpenRoleModal = (user) => {
    setRoleModalUser(user);
    setSelectedRole(user.roles?.[0] || 'MEMBER');
  };

  // Action: Submit role change
  const handleConfirmRoleChange = async (e) => {
    e.preventDefault();
    if (!roleModalUser) return;

    if (roleModalUser.id === currentUserId && selectedRole !== 'ADMIN') {
      alert('No puedes removerte tu propio rol de administrador.');
      return;
    }

    setIsUpdatingRole(true);
    try {
      await updateCmsUserRole(getActiveToken(), roleModalUser.id, selectedRole);
      setUsers((prev) =>
        prev.map((u) => (u.id === roleModalUser.id ? { ...u, roles: [selectedRole] } : u))
      );
      setFeedback({
        type: 'success',
        message: `Rol de "${roleModalUser.displayName || roleModalUser.email}" actualizado a ${selectedRole}.`,
      });
      setRoleModalUser(null);
    } catch (err) {
      alert('Error al actualizar rol: ' + (err.message || err));
    } finally {
      setIsUpdatingRole(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      {/* Header & Breadcrumbs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8 border-b border-terminal-gray/40 pb-6">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <Link href="/cms" className="text-terminal-gray hover:text-white text-xs font-mono">
              CMS
            </Link>
            <span className="text-terminal-gray text-xs">/</span>
            <span className="text-system-red text-xs font-mono uppercase font-bold">Seguridad & Usuarios</span>
          </div>
          <h1 className="text-2xl font-black text-white font-mono uppercase tracking-wider flex items-center gap-3">
            <span className="material-symbols-outlined text-system-red text-3xl">manage_accounts</span>
            Gestor de Usuarios & Cuentas
          </h1>
          <p className="text-terminal-gray text-xs mt-1">
            Administra accesos, bloquea y reactiva usuarios, restablece contraseñas y desbloquea cuentas bloqueadas por intentos fallidos de login.
          </p>
        </div>

        <div className="flex gap-3">
          <button
            onClick={() => fetchUsersList(page, searchQuery, statusFilter, roleFilter)}
            disabled={isLoading}
            className="border border-terminal-gray px-4 py-2.5 text-xs font-mono font-bold text-white hover:border-white transition-colors flex items-center gap-2"
          >
            <span className={`material-symbols-outlined text-[16px] ${isLoading ? 'animate-spin' : ''}`}>
              refresh
            </span>
            Refrescar
          </button>
          <Link
            href="/cms"
            className="bg-terminal-gray/20 border border-terminal-gray px-4 py-2.5 text-xs font-mono font-bold text-white hover:border-system-red hover:text-system-red transition-colors flex items-center gap-2"
          >
            <span className="material-symbols-outlined text-[16px]">arrow_back</span>
            Volver al CMS
          </Link>
        </div>
      </div>

      {/* Feedback Toast */}
      {feedback && (
        <div
          className={`mb-6 p-4 border text-xs font-mono flex items-center justify-between transition-all ${
            feedback.type === 'error'
              ? 'bg-system-red/10 border-system-red text-system-red'
              : 'bg-green-500/10 border-green-500 text-green-400'
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">
              {feedback.type === 'error' ? 'error' : 'check_circle'}
            </span>
            <span>{feedback.message}</span>
          </div>
          <button onClick={() => setFeedback(null)} className="text-white hover:underline text-xs">
            Cerrar
          </button>
        </div>
      )}

      {/* Stat Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <div className="border border-terminal-gray/60 bg-black/40 p-4">
          <div className="flex items-center justify-between text-terminal-gray mb-1">
            <span className="text-[10px] font-mono uppercase tracking-wider">Total Registrados</span>
            <span className="material-symbols-outlined text-lg">group</span>
          </div>
          <div className="text-2xl font-mono font-bold text-white">{stats.total}</div>
        </div>

        <div className="border border-terminal-gray/60 bg-black/40 p-4">
          <div className="flex items-center justify-between text-terminal-gray mb-1">
            <span className="text-[10px] font-mono uppercase tracking-wider">Activos</span>
            <span className="material-symbols-outlined text-lg text-green-400">verified_user</span>
          </div>
          <div className="text-2xl font-mono font-bold text-green-400">{stats.active}</div>
        </div>

        <div className="border border-terminal-gray/60 bg-black/40 p-4">
          <div className="flex items-center justify-between text-terminal-gray mb-1">
            <span className="text-[10px] font-mono uppercase tracking-wider">Suspendidos / Bloqueados</span>
            <span className="material-symbols-outlined text-lg text-system-red">block</span>
          </div>
          <div className="text-2xl font-mono font-bold text-system-red">{stats.suspended}</div>
        </div>

        <div
          onClick={() => handleStatusFilterChange('LOCKED')}
          className={`border p-4 cursor-pointer transition-all ${
            stats.locked > 0
              ? 'border-yellow-500 bg-yellow-500/10 hover:bg-yellow-500/20'
              : 'border-terminal-gray/60 bg-black/40 hover:border-terminal-gray'
          }`}
        >
          <div className="flex items-center justify-between text-terminal-gray mb-1">
            <span className="text-[10px] font-mono uppercase tracking-wider">Bloqueo por Intentos</span>
            <span
              className={`material-symbols-outlined text-lg ${
                stats.locked > 0 ? 'text-yellow-400 animate-pulse' : 'text-terminal-gray'
              }`}
            >
              lock_clock
            </span>
          </div>
          <div className={`text-2xl font-mono font-bold ${stats.locked > 0 ? 'text-yellow-400' : 'text-white'}`}>
            {stats.locked}
          </div>
          {stats.locked > 0 && (
            <span className="text-[9px] font-mono text-yellow-400 underline block mt-1">
              Clic para filtrar bloqueados
            </span>
          )}
        </div>
      </div>

      {/* Filter Tabs & Search Bar */}
      <div className="border border-terminal-gray/60 bg-black/60 p-4 mb-6">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
          {/* Status Tabs */}
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'ALL', label: 'Todos', count: stats.total },
              { id: 'ACTIVE', label: 'Activos', count: stats.active },
              { id: 'SUSPENDED', label: 'Suspendidos', count: stats.suspended },
              { id: 'LOCKED', label: 'Bloqueados por Intentos', count: stats.locked },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => handleStatusFilterChange(tab.id)}
                className={`px-3 py-2 text-xs font-mono font-bold uppercase transition-all flex items-center gap-1.5 ${
                  statusFilter === tab.id
                    ? tab.id === 'LOCKED'
                      ? 'bg-yellow-500 text-black'
                      : 'bg-system-red text-white'
                    : 'bg-terminal-gray/10 text-white/70 hover:bg-terminal-gray/30 hover:text-white border border-terminal-gray/40'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                    statusFilter === tab.id ? 'bg-black/20 text-current' : 'bg-white/10 text-white/60'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {/* Role Filter & Search */}
          <div className="flex flex-col sm:flex-row items-center gap-3">
            {/* Role dropdown */}
            <select
              value={roleFilter}
              onChange={(e) => handleRoleFilterChange(e.target.value)}
              className="w-full sm:w-auto bg-black border border-terminal-gray px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-system-red"
            >
              <option value="ALL">Todos los roles</option>
              <option value="ADMIN">ADMIN</option>
              <option value="EDITOR">EDITOR</option>
              <option value="AUTHOR">AUTHOR</option>
              <option value="MEMBER">MEMBER</option>
            </select>

            {/* Search input form */}
            <form onSubmit={handleSearchSubmit} className="flex items-center w-full sm:w-72">
              <div className="relative w-full">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar nombre, correo o usuario..."
                  className="w-full bg-black border border-terminal-gray px-3 py-2 pl-9 text-xs font-mono text-white placeholder-terminal-gray focus:outline-none focus:border-system-red"
                />
                <span className="material-symbols-outlined text-[16px] text-terminal-gray absolute left-2.5 top-2.5">
                  search
                </span>
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      fetchUsersList(1, '', statusFilter, roleFilter);
                    }}
                    className="absolute right-2.5 top-2.5 text-terminal-gray hover:text-white text-xs font-mono"
                  >
                    ✕
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="bg-terminal-gray/20 hover:bg-terminal-gray/40 text-white border border-l-0 border-terminal-gray px-3 py-2 text-xs font-mono font-bold"
              >
                Buscar
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Users Table / List */}
      <div className="border border-terminal-gray/60 bg-black/40 overflow-hidden">
        {isLoading ? (
          <div className="py-20 text-center font-mono text-sm text-terminal-gray flex flex-col items-center justify-center gap-3">
            <span className="material-symbols-outlined text-3xl animate-spin text-system-red">
              progress_activity
            </span>
            <span>Cargando usuarios desde la base de datos...</span>
          </div>
        ) : users.length === 0 ? (
          <div className="py-16 text-center font-mono text-xs text-terminal-gray">
            <span className="material-symbols-outlined text-4xl text-terminal-gray/50 mb-2 block">
              person_off
            </span>
            No se encontraron usuarios con los filtros aplicados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs text-white">
              <thead className="bg-terminal-gray/20 border-b border-terminal-gray/60 text-terminal-gray uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Usuario</th>
                  <th className="py-3 px-4">Correo</th>
                  <th className="py-3 px-4">Rol</th>
                  <th className="py-3 px-4">Estado & Bloqueo</th>
                  <th className="py-3 px-4">Actividad</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-terminal-gray/30">
                {users.map((user) => {
                  const isCurrent = user.id === currentUserId;
                  const isActionLoading = actionLoadingId === user.id;
                  const avatarUrl = user.profile?.avatarUrl || user.avatarMedia?.url;
                  const userInitial = (user.displayName || user.email || 'U')[0].toUpperCase();
                  const roleName = user.roles?.[0] || 'MEMBER';

                  return (
                    <tr
                      key={user.id}
                      className={`hover:bg-white/[0.02] transition-colors ${
                        user.isLocked ? 'bg-yellow-500/[0.04]' : user.status === 'SUSPENDED' ? 'bg-system-red/[0.03]' : ''
                      }`}
                    >
                      {/* User Info & Avatar */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {avatarUrl ? (
                            <img
                              src={avatarUrl}
                              alt={user.displayName}
                              className="w-9 h-9 rounded-full object-cover border border-terminal-gray"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-terminal-gray/30 border border-terminal-gray flex items-center justify-center font-bold text-white text-xs">
                              {userInitial}
                            </div>
                          )}
                          <div>
                            <div className="font-bold flex items-center gap-2">
                              <span>{user.displayName || 'Sin nombre'}</span>
                              {isCurrent && (
                                <span className="bg-system-red/20 text-system-red border border-system-red/40 px-1.5 py-0.2 text-[9px] rounded font-bold">
                                  TÚ
                                </span>
                              )}
                            </div>
                            <div className="text-terminal-gray text-[11px]">
                              @{user.username || 'sin_usuario'}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Email */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 text-white/90">
                          <span>{user.email}</span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(user.email);
                              alert('Correo copiado al portapapeles');
                            }}
                            title="Copiar correo"
                            className="text-terminal-gray hover:text-white"
                          >
                            <span className="material-symbols-outlined text-[13px]">content_copy</span>
                          </button>
                        </div>
                        <div className="text-[10px] text-terminal-gray">
                          ID: {user.id.slice(0, 8)}...
                        </div>
                      </td>

                      {/* Role */}
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => handleOpenRoleModal(user)}
                          title="Clic para cambiar rol"
                          className="group flex items-center gap-1"
                        >
                          <span
                            className={`px-2 py-0.5 text-[10px] font-bold rounded border uppercase ${
                              roleName === 'ADMIN'
                                ? 'bg-yellow-500/10 border-yellow-500/60 text-yellow-400'
                                : roleName === 'EDITOR'
                                ? 'bg-cyan-500/10 border-cyan-500/60 text-cyan-400'
                                : roleName === 'AUTHOR'
                                ? 'bg-purple-500/10 border-purple-500/60 text-purple-400'
                                : 'bg-terminal-gray/20 border-terminal-gray text-terminal-gray'
                            }`}
                          >
                            {roleName}
                          </span>
                          <span className="material-symbols-outlined text-[12px] text-terminal-gray group-hover:text-white transition-colors">
                            edit
                          </span>
                        </button>
                      </td>

                      {/* Status & Lockout indicator */}
                      <td className="py-3 px-4">
                        <div className="flex flex-col gap-1 items-start">
                          {/* Account status badge */}
                          {user.status === 'ACTIVE' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold bg-green-500/10 border border-green-500/50 text-green-400 rounded">
                              <span className="w-1.5 h-1.5 rounded-full bg-green-400"></span>
                              ACTIVO
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold bg-system-red/10 border border-system-red/60 text-system-red rounded">
                              <span className="w-1.5 h-1.5 rounded-full bg-system-red"></span>
                              SUSPENDIDO
                            </span>
                          )}

                          {/* Lockout indicator (failed login attempts) */}
                          {user.isLocked ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold bg-yellow-500/20 border border-yellow-500 text-yellow-300 rounded animate-pulse">
                              <span className="material-symbols-outlined text-[13px]">lock</span>
                              BLOQUEADO ({user.failedLoginCount || 5} intentos)
                            </span>
                          ) : user.failedLoginCount > 0 ? (
                            <span className="text-[10px] text-terminal-gray">
                              {user.failedLoginCount} fallo(s) registrado(s)
                            </span>
                          ) : null}
                        </div>
                      </td>

                      {/* Activity & Stats */}
                      <td className="py-3 px-4 text-terminal-gray text-[11px]">
                        <div>
                          Reg: {new Date(user.createdAt).toLocaleDateString('es-DO', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </div>
                        <div>
                          Último login:{' '}
                          {user.lastLoginAt
                            ? new Date(user.lastLoginAt).toLocaleDateString('es-DO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
                            : 'Nunca'}
                        </div>
                        <div className="text-[10px] text-white/60 mt-0.5">
                          {user._count?.posts || 0} posts • {user._count?.comments || 0} comentarios
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-2 flex-wrap">
                          {/* Unlock failed attempts button */}
                          {user.isLocked && (
                            <button
                              type="button"
                              onClick={() => handleUnlockAttempts(user)}
                              disabled={isActionLoading}
                              title="Desbloquear intentos fallidos de inicio de sesión"
                              className="bg-yellow-500 text-black hover:bg-yellow-400 font-bold px-2.5 py-1 text-[10px] uppercase flex items-center gap-1 transition-colors"
                            >
                              <span className="material-symbols-outlined text-[14px]">lock_open</span>
                              Desbloquear Intentos
                            </button>
                          )}

                          {/* Block / Unblock account */}
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(user)}
                            disabled={isActionLoading || (user.status === 'ACTIVE' && isCurrent)}
                            title={
                              user.status === 'ACTIVE'
                                ? isCurrent
                                  ? 'No puedes suspender tu propia cuenta'
                                  : 'Suspender cuenta de usuario'
                                : 'Reactivar cuenta de usuario'
                            }
                            className={`px-2.5 py-1 text-[10px] font-bold uppercase transition-colors flex items-center gap-1 border ${
                              user.status === 'ACTIVE'
                                ? isCurrent
                                  ? 'opacity-40 cursor-not-allowed border-terminal-gray text-terminal-gray'
                                  : 'border-system-red/60 text-system-red hover:bg-system-red hover:text-black'
                                : 'border-green-500/60 text-green-400 hover:bg-green-500 hover:text-black'
                            }`}
                          >
                            <span className="material-symbols-outlined text-[14px]">
                              {user.status === 'ACTIVE' ? 'block' : 'check_circle'}
                            </span>
                            {user.status === 'ACTIVE' ? 'Bloquear' : 'Reactivar'}
                          </button>

                          {/* Reset password button */}
                          <button
                            type="button"
                            onClick={() => handleOpenResetModal(user)}
                            disabled={isActionLoading}
                            title="Restablecer contraseña del usuario"
                            className="border border-terminal-gray text-white hover:border-white px-2.5 py-1 text-[10px] font-bold uppercase transition-colors flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[14px]">key</span>
                            Clave
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Bar */}
        {meta.totalPages > 1 && (
          <div className="p-4 border-t border-terminal-gray/40 flex items-center justify-between text-xs font-mono text-terminal-gray">
            <div>
              Página {meta.page} de {meta.totalPages} ({meta.total} usuarios totales)
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handlePageChange(meta.page - 1)}
                disabled={meta.page <= 1 || isLoading}
                className="border border-terminal-gray px-3 py-1 text-white hover:border-white disabled:opacity-30 disabled:cursor-not-allowed"
              >
                Anterior
              </button>
              <button
                type="button"
                onClick={() => handlePageChange(meta.page + 1)}
                disabled={meta.page >= meta.totalPages || isLoading}
                className="border border-terminal-gray px-3 py-1 text-white hover:border-white disabled:opacity-30 disabled:cursor-not-allowed"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: Restablecer Contraseña */}
      {resetModalUser && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-black border border-terminal-gray max-w-md w-full p-6 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-terminal-gray/50 pb-3 mb-4">
              <h3 className="text-base font-bold text-white font-mono flex items-center gap-2">
                <span className="material-symbols-outlined text-system-red">key</span>
                Restablecer Contraseña
              </h3>
              <button
                type="button"
                onClick={() => setResetModalUser(null)}
                className="text-terminal-gray hover:text-white font-mono text-sm"
              >
                ✕
              </button>
            </div>

            <p className="text-xs font-mono text-terminal-gray mb-4">
              Usuario:{' '}
              <span className="text-white font-bold">
                {resetModalUser.displayName} ({resetModalUser.email})
              </span>
            </p>

            {generatedPasswordResult ? (
              <div className="space-y-4">
                <div className="bg-green-500/10 border border-green-500 p-4">
                  <div className="text-[11px] font-mono text-green-400 font-bold uppercase mb-1">
                    ✓ Contraseña generada con éxito
                  </div>
                  <div className="bg-black border border-green-500/40 p-3 flex items-center justify-between mt-2">
                    <span className="font-mono text-base font-bold text-white tracking-widest select-all">
                      {generatedPasswordResult}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyPassword}
                      className="bg-green-500 hover:bg-green-400 text-black px-3 py-1.5 text-xs font-mono font-bold uppercase flex items-center gap-1 transition-colors"
                    >
                      <span className="material-symbols-outlined text-[14px]">
                        {copiedPassword ? 'check' : 'content_copy'}
                      </span>
                      {copiedPassword ? '¡Copiada!' : 'Copiar'}
                    </button>
                  </div>
                </div>

                <div className="text-xs font-mono text-terminal-gray bg-white/[0.02] p-3 border border-terminal-gray/30 space-y-1">
                  <p className="text-white font-bold">Instrucciones:</p>
                  <p>1. Copia la contraseña temporal y compártela de forma segura con el usuario (vía WhatsApp o email).</p>
                  <p>2. Todas las sesiones activas del usuario fueron cerradas de inmediato.</p>
                  <p>3. Los intentos fallidos de login fueron reseteados a 0.</p>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={() => setResetModalUser(null)}
                    className="bg-white text-black font-mono font-bold px-4 py-2 text-xs uppercase hover:bg-white/80"
                  >
                    Entendido / Cerrar
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleConfirmResetPassword} className="space-y-4">
                <div>
                  <label className="block text-xs font-mono text-terminal-gray mb-1">
                    Contraseña personalizada (Opcional)
                  </label>
                  <input
                    type="text"
                    value={customPassword}
                    onChange={(e) => setCustomPassword(e.target.value)}
                    placeholder="Dejar en blanco para generar una segura automáticamente"
                    className="w-full bg-black border border-terminal-gray px-3 py-2 text-xs font-mono text-white placeholder-terminal-gray/60 focus:outline-none focus:border-system-red"
                  />
                  <span className="text-[10px] font-mono text-terminal-gray block mt-1">
                    Si se deja vacío, el sistema creará una contraseña aleatoria como <span className="text-white font-bold">HES-A91B!2026</span>.
                  </span>
                </div>

                <div className="text-[11px] font-mono text-yellow-400/90 bg-yellow-500/10 border border-yellow-500/30 p-3 flex items-start gap-2">
                  <span className="material-symbols-outlined text-[16px] flex-shrink-0 mt-0.5">warning</span>
                  <span>
                    Al restablecer la contraseña, se revocarán todas las sesiones activas en web y app móvil y se desbloquearán posibles bloqueos por intentos fallidos.
                  </span>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setResetModalUser(null)}
                    className="border border-terminal-gray text-terminal-gray hover:text-white px-4 py-2 text-xs font-mono uppercase"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isResetting}
                    className="bg-system-red hover:bg-white hover:text-black text-white font-mono font-bold px-4 py-2 text-xs uppercase flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    {isResetting ? (
                      <>
                        <span className="material-symbols-outlined text-[16px] animate-spin">
                          progress_activity
                        </span>
                        Restableciendo...
                      </>
                    ) : (
                      <>
                        <span className="material-symbols-outlined text-[16px]">sync_lock</span>
                        Restablecer Ahora
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAL: Cambiar Rol */}
      {roleModalUser && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-black border border-terminal-gray max-w-sm w-full p-6 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-terminal-gray/50 pb-3 mb-4">
              <h3 className="text-base font-bold text-white font-mono flex items-center gap-2">
                <span className="material-symbols-outlined text-cyan-400">badge</span>
                Cambiar Rol de Usuario
              </h3>
              <button
                type="button"
                onClick={() => setRoleModalUser(null)}
                className="text-terminal-gray hover:text-white font-mono text-sm"
              >
                ✕
              </button>
            </div>

            <p className="text-xs font-mono text-terminal-gray mb-4">
              Usuario: <span className="text-white font-bold">{roleModalUser.displayName || roleModalUser.email}</span>
            </p>

            <form onSubmit={handleConfirmRoleChange} className="space-y-4">
              <div className="space-y-2">
                {[
                  { role: 'ADMIN', desc: 'Acceso total a CMS, gestión de usuarios, finanzas y configuración' },
                  { role: 'EDITOR', desc: 'Revisión y publicación de artículos, moderación y categorías' },
                  { role: 'AUTHOR', desc: 'Redacción y envío de artículos a revisión' },
                  { role: 'MEMBER', desc: 'Usuario estándar (lectura, comentarios y comunidad)' },
                ].map((item) => (
                  <label
                    key={item.role}
                    className={`block border p-3 cursor-pointer transition-colors ${
                      selectedRole === item.role
                        ? 'border-cyan-400 bg-cyan-500/10'
                        : 'border-terminal-gray/50 hover:border-terminal-gray'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="userRole"
                        value={item.role}
                        checked={selectedRole === item.role}
                        onChange={() => setSelectedRole(item.role)}
                        className="text-cyan-400 focus:ring-0"
                      />
                      <span className="font-mono text-xs font-bold text-white uppercase">{item.role}</span>
                    </div>
                    <div className="text-[10px] font-mono text-terminal-gray mt-1 pl-5">
                      {item.desc}
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex items-center justify-end gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setRoleModalUser(null)}
                  className="border border-terminal-gray text-terminal-gray hover:text-white px-4 py-2 text-xs font-mono uppercase"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingRole}
                  className="bg-cyan-500 hover:bg-cyan-400 text-black font-mono font-bold px-4 py-2 text-xs uppercase flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {isUpdatingRole ? 'Guardando...' : 'Guardar Rol'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
