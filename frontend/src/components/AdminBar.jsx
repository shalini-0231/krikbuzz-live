import { useState } from 'react';
import { Pause, Play, RotateCcw, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';

const OUTCOMES = ['0', '1', '2', '4', '6', 'W', 'WD', 'NB'];

export default function AdminBar({ matchId, match, token, onMatchUpdated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const sendSim = async (body) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/matches/${matchId}/simulate`, {
        method: 'POST',
        token,
        body,
      });
      if (typeof res.simulatorRunning === 'boolean') {
        onMatchUpdated((prev) =>
          prev ? { ...prev, simulatorRunning: res.simulatorRunning } : prev
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const running = match?.simulatorRunning !== false;

  return (
    <section className="admin-bar" aria-label="Admin simulator controls">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', fontWeight: 700, color: '#ddd6fe' }}>
        <ShieldCheck size={16} />
        <span>Admin Simulator</span>
      </div>

      <div className="admin-controls">
        {OUTCOMES.map((o) => (
          <button
            key={o}
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={() => sendSim({ outcome: o })}
          >
            {o}
          </button>
        ))}
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={busy}
          onClick={() => sendSim({})}
        >
          Ball
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          onClick={() => sendSim({ action: running ? 'pause' : 'resume' })}
        >
          {running ? <Pause size={13} /> : <Play size={13} />}
          {running ? 'Pause' : 'Resume'}
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          onClick={() => sendSim({ action: 'reset' })}
          title="Start a fresh match cycle (seq keeps increasing)"
        >
          <RotateCcw size={13} />
          Reset
        </button>
      </div>

      {error && (
        <div className="inline-error" style={{ width: '100%', marginTop: 0 }} role="alert">
          {error}
        </div>
      )}
    </section>
  );
}

