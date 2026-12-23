import { useState } from 'react';
import { Lock, Target, Trophy } from 'lucide-react';
import { apiFetch } from '../lib/api';

const BUCKETS = [
  { id: '0-5', label: '0–5', desc: 'Quiet over' },
  { id: '6-10', label: '6–10', desc: 'Steady over' },
  { id: '11+', label: '11+', desc: 'Big over!' },
];

export default function PredictionsPanel({
  matchId,
  scorecard,
  user,
  token,
  leaderboard,
  myPredictions,
  onPredictionSaved,
  onRequireAuth,
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const target = scorecard?.nextPredictionTarget;
  const existingForTarget = target
    ? myPredictions.find(
        (p) => p.innings === target.innings && p.over === target.over
      )
    : null;

  const submitBucket = async (bucket) => {
    setError(null);
    setSuccess(null);
    if (!token) {
      onRequireAuth();
      return;
    }
    if (!target) return;

    setSubmitting(true);
    try {
      await apiFetch(`/api/matches/${matchId}/predictions`, {
        method: 'POST',
        token,
        body: {
          innings: target.innings,
          over: target.over,
          bucket,
        },
      });
      setSuccess(`Locked in ${bucket} runs for Innings ${target.innings}, Over ${target.over}!`);
      await onPredictionSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="card" aria-label="Over predictions and leaderboard">
      <div className="card-header">
        <h2 className="card-title">
          <Target size={16} color="#fcd34d" />
          Over Predictions
        </h2>
        <span className="badge gold">10 exact · 3 next</span>
      </div>

      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          {target ? (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: '0.82rem',
                }}
              >
                <strong>
                  Predict Innings {target.innings}, Over {target.over}
                </strong>
                <span className="badge emerald">Open</span>
              </div>
              <div className="bucket-grid">
                {BUCKETS.map((b) => {
                  const isPicked = existingForTarget?.bucket === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      className={`bucket-btn ${isPicked ? 'selected' : ''}`}
                      disabled={submitting || Boolean(existingForTarget)}
                      onClick={() => submitBucket(b.id)}
                      aria-pressed={isPicked}
                    >
                      <strong className="tabular">{b.label}</strong>
                      <span>{isPicked ? 'Your pick' : b.desc}</span>
                    </button>
                  );
                })}
              </div>
              {existingForTarget && (
                <div className="inline-success">
                  You picked <strong>{existingForTarget.bucket}</strong> runs for Over{' '}
                  {target.over}. Points score automatically when the over ends!
                </div>
              )}
              {!user && (
                <div style={{ marginTop: 8, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={onRequireAuth}
                  >
                    Sign in to predict
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="inline-error" style={{ background: 'var(--gold-soft)', borderColor: 'rgba(245,158,11,0.3)', color: '#fde68a' }}>
              <Lock size={14} />
              All overs for this cycle are locked. Next cycle opens soon!
            </div>
          )}

          {error && <div className="inline-error" role="alert">{error}</div>}
          {success && <div className="inline-success" role="status">{success}</div>}
        </div>

        {myPredictions.length > 0 && (
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 6, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Your Picks
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {myPredictions.slice(-6).map((p) => (
                <span
                  key={p.id}
                  className={`badge tabular ${
                    p.scored
                      ? p.points === 10
                        ? 'emerald'
                        : p.points === 3
                        ? 'gold'
                        : 'red'
                      : 'sky'
                  }`}
                >
                  I{p.innings}·O{p.over}: {p.bucket}
                  {p.scored ? ` → ${p.actualRuns}r (+${p.points})` : ' (pending)'}
                </span>
              ))}
            </div>
          </div>
        )}

        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.82rem',
              fontWeight: 700,
              marginBottom: 8,
            }}
          >
            <Trophy size={14} color="#fcd34d" />
            Live Leaderboard
          </div>

          {leaderboard.length === 0 ? (
            <div className="empty-state" style={{ padding: '14px 10px' }}>
              No predictions yet in this cycle. Be the first on the board!
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {leaderboard.slice(0, 8).map((row) => (
                <div
                  key={row.userId}
                  className={`leaderboard-row ${user && row.userId === user.id ? 'me' : ''}`}
                >
                  <div>
                    <span className="rank-num tabular">{row.rank}</span>
                    <strong>{row.name}</strong>
                    <span style={{ marginLeft: 8, fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      {row.exactHits} exact · {row.closeHits} close
                    </span>
                  </div>
                  <strong className="tabular" style={{ color: 'var(--emerald-bright)' }}>
                    {row.points} pts
                  </strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

