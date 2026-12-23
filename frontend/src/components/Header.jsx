import { Bell, BellOff, LogIn, LogOut, Radio, ShieldCheck, User } from 'lucide-react';

export default function Header({
  user,
  connectionStatus,
  notificationsEnabled,
  onToggleNotifications,
  onOpenAuth,
  onLogout,
}) {
  const statusLabel = {
    live: 'Live',
    connecting: 'Connecting',
    reconnecting: 'Reconnecting',
    offline: 'Offline cache',
  }[connectionStatus] || 'Connecting';

  return (
    <header className="top-header" role="banner">
      <div className="header-inner">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <Radio size={18} />
          </div>
          <div className="brand-text">
            <h1>Krikbuzz Live</h1>
            <span>Real-time match centre</span>
          </div>
        </div>

        <div className="header-actions">
          <div
            className={`status-pill ${connectionStatus}`}
            role="status"
            aria-live="polite"
            title={`WebSocket status: ${statusLabel}`}
          >
            <span className="pulse-dot" aria-hidden="true" />
            <span>{statusLabel}</span>
          </div>

          <button
            type="button"
            className={`btn btn-icon ${notificationsEnabled ? 'active' : ''}`}
            onClick={onToggleNotifications}
            aria-label={notificationsEnabled ? 'Disable wicket notifications' : 'Enable wicket notifications'}
            title={notificationsEnabled ? 'Wicket alerts ON' : 'Enable wicket alerts'}
          >
            {notificationsEnabled ? <Bell size={16} /> : <BellOff size={16} />}
          </button>

          {user ? (
            <>
              <div className="user-chip hide-mobile" title={user.email}>
                {user.role === 'admin' ? <ShieldCheck size={14} color="#c4b5fd" /> : <User size={14} />}
                <span>{user.name}</span>
                {user.role === 'admin' && <span className="role-badge">Admin</span>}
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={onLogout}
                aria-label="Log out"
              >
                <LogOut size={14} />
                <span className="hide-mobile">Log out</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onOpenAuth}
            >
              <LogIn size={14} />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
