import { Activity, Sparkles } from 'lucide-react';
import { getBallPillClass } from '../lib/format';

export default function BallFeed({ balls, inningsSummaries, loading }) {
  const reversed = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <section className="card" aria-label="Ball-by-ball commentary feed">
      <div className="card-header">
        <h2 className="card-title">
          <Activity size={16} color="var(--emerald-bright)" />
          Ball-by-Ball Commentary
        </h2>
        <span className="badge tabular">{balls.length} balls</span>
      </div>

      {inningsSummaries && inningsSummaries.length > 0 && (
        <div>
          {inningsSummaries.map((s) => (
            <div key={`${s.cycle}-${s.innings}`} className="summary-card">
              <h4>
                <Sparkles size={14} />
                Innings {s.innings} AI Summary · {s.battingTeam} {s.runs}/{s.wickets} ({s.overs} ov)
              </h4>
              <ul>
                {(s.highlights || []).map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {loading ? (
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="skeleton" style={{ height: 48 }} />
          <div className="skeleton" style={{ height: 48 }} />
          <div className="skeleton" style={{ height: 48 }} />
        </div>
      ) : reversed.length === 0 ? (
        <div className="empty-state">
          No deliveries yet in this cycle. The first ball is on its way!
        </div>
      ) : (
        <div className="feed-list" role="log" aria-live="polite" aria-relevant="additions">
          {reversed.map((ball) => (
            <article key={ball.seq} className="feed-item">
              <div className="feed-over tabular">
                {ball.overLabel}
                <div style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>
                  Inn {ball.innings}
                </div>
              </div>
              <div>
                <span
                  className={`ball-pill tabular ${getBallPillClass(
                    ball.outcomeLabel,
                    ball.isWicket,
                    ball.extraType
                  )}`}
                  aria-label={`Outcome ${ball.outcomeLabel}`}
                >
                  {ball.outcomeLabel}
                </span>
              </div>
              <div>
                <div className="feed-commentary">{ball.commentary}</div>
                <div className="feed-meta">
                  <span>
                    {ball.bowler} to {ball.batter}
                  </span>
                  <span className="tabular">seq #{ball.seq}</span>
                  {ball.commentarySource && ball.commentarySource !== 'grounded-template' && (
                    <span className="badge emerald" style={{ fontSize: '0.6rem', padding: '1px 5px' }}>
                      <Sparkles size={10} /> AI
                    </span>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
