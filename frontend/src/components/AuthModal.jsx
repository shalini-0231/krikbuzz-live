import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../lib/api';

export default function AuthModal({ onClose, onSuccess }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const path = mode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const body =
        mode === 'login' ? { email, password } : { name, email, password };
      const res = await apiFetch(path, { method: 'POST', body });
      onSuccess(res.token, res.user);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="card-header">
          <h2 id="auth-modal-title" className="card-title">
            {mode === 'login' ? 'Sign in to Krikbuzz Live' : 'Create fan account'}
          </h2>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label="Close sign in dialog"
          >
            <X size={16} />
          </button>
        </div>

        <div className="card-body">
          <div className="sub-tabs" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', marginBottom: 16 }}>
            <button
              type="button"
              className={`sub-tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Log In
            </button>
            <button
              type="button"
              className={`sub-tab ${mode === 'signup' ? 'active' : ''}`}
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            {mode === 'signup' && (
              <div className="form-field">
                <label htmlFor="auth-name">Display name</label>
                <input
                  id="auth-name"
                  type="text"
                  className="text-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Virat Fan"
                  required
                  minLength={2}
                />
              </div>
            )}

            <div className="form-field">
              <label htmlFor="auth-email">Email address</label>
              <input
                id="auth-email"
                type="email"
                className="text-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
                autoComplete="email"
              />
            </div>

            <div className="form-field">
              <label htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                className="text-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                required
                minLength={6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </div>

            {error && <div className="inline-error" role="alert" style={{ marginBottom: 10 }}>{error}</div>}

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', padding: '10px 14px' }}
              disabled={busy}
            >
              {busy ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Join as Fan'}
            </button>
          </form>

          <p style={{ margin: '12px 0 0', fontSize: '0.72rem', color: 'var(--text-muted)', textAlign: 'center' }}>
            New accounts always receive the <strong>fan</strong> role. Admin actions are enforced on the server.
          </p>
        </div>
      </div>
    </div>
  );
}

