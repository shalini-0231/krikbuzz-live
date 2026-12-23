import { Flame, MapPin, Trophy, Zap } from 'lucide-react';
import { getBallPillClass } from '../lib/format';

export default function Scoreboard({ match, scorecard, alertBanner, lastUpdatedAt }) {
  if (!match || !scorecard) {
    return (
      <section className="card scoreboard-hero" aria-label="Loading scoreboard">
        <div className="scoreboard-main">
          <div className="skeleton" style={{ height: 22, width: 180 }} />
          <div className="skeleton" style={{ height: 56, width: 220 }} />
          <div className="skeleton" style={{ height: 42, width: '100%' }} />
        </div>
      </section>
    );
  }

  const inn1 = scorecard.innings?.[1];
  const activeInn = scorecard.innings?.[scorecard.currentInnings] || inn1;
  const strikerStats = activeInn?.batting?.find((b) => b.name === scorecard.striker);
  const nonStrikerStats = activeInn?.batting?.find((b) => b.name === scorecard.nonStriker);
  const bowlerStats = activeInn?.bowling?.find((b) => b.name === scorecard.currentBowler);

  return (
    <section className="card scoreboard-hero" aria-label="Live scoreboard">
      <div className="scoreboard-top">
        <div className="match-meta-badges">
          <span className="badge emerald">{match.format}</span>
          <span className="badge">Cycle #{scorecard.cycle}</span>
          <span>
            <MapPin size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            {match.venue || 'Demo Stadium'}
          </span>
        </div>
        <div className="tabular">
          {lastUpdatedAt ? `Updated ${new Date(lastUpdatedAt).toLocaleTimeString()}` : 'Waiting for ball…'}
        </div>
      </div>

      <div className="scoreboard-main">
        {alertBanner && (
          <div
            className={`event-toast ${alertBanner.type}`}
            role="alert"
            aria-live="assertive"
          >
            {alertBanner.type === 'wicket' ? (
              <Flame size={18} />
            ) : alertBanner.type === 'six' || alertBanner.type === 'four' ? (
              <Zap size={18} />
            ) : (
              <Trophy size={18} />
            )}
            <div>
              {alertBanner.text}
              {alertBanner.subtext && <small>{alertBanner.subtext}</small>}
            </div>
          </div>
        )}

        <div className="score-row">
          <div className="team-score-block" aria-live="polite" aria-atomic="true">
            <div className="team-line">
              <span className="team-code-pill">{scorecard.battingTeam}</span>
              <span className="vs-text">vs {scorecard.bowlingTeam}</span>
              <span className="badge sky">Innings {scorecard.currentInnings}</span>
            </div>
            <div className="big-score tabular">
              {scorecard.runs}/{scorecard.wickets}
              <span className="big-overs tabular">
                ({scorecard.overs} / {scorecard.oversPerInnings}.0 ov)
              </span>
            </div>
            {scorecard.currentInnings === 2 && inn1 && (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }} className="tabular">
                {inn1.battingTeam}: {inn1.runs}/{inn1.wickets} ({inn1.overs} ov)
              </div>
            )}
          </div>

          <div className="metrics-grid">
            <div className="metric-box">
              <div className="label">CRR</div>
              <div className="value tabular">{scorecard.runRate.toFixed(2)}</div>
            </div>
            {scorecard.target !== null ? (
              <>
                <div className="metric-box">
                  <div className="label">Target</div>
                  <div className="value tabular">{scorecard.target}</div>
                </div>
                <div className="metric-box">
                  <div className="label">RRR</div>
                  <div className="value tabular" style={{ color: '#fcd34d' }}>
                    {scorecard.requiredRunRate.toFixed(2)}
                  </div>
                </div>
              </>
            ) : (
              <div className="metric-box">
                <div className="label">Seq</div>
                <div className="value tabular">#{scorecard.lastSeq}</div>
              </div>
            )}
          </div>
        </div>

        <div className="status-banner" role="status">
          <span>{scorecard.statusText || match.statusText || 'Match live'}</span>
          {scorecard.target !== null && scorecard.status !== 'completed' && (
            <span className="tabular">
              Need {scorecard.runsNeeded} off {scorecard.ballsRemaining}b
            </span>
          )}
        </div>

        <div className="crease-strip">
          <div className="crease-box">
            <div>
              <span className="role">On Strike *</span>
              <span className="name">{scorecard.striker}</span>
            </div>
            <span className="stat tabular">
              {strikerStats ? `${strikerStats.runs} (${strikerStats.balls})` : '0 (0)'}
            </span>
          </div>

          <div className="crease-box">
            <div>
              <span className="role">Non-Striker</span>
              <span className="name">{scorecard.nonStriker}</span>
            </div>
            <span className="stat tabular" style={{ color: 'var(--text-secondary)' }}>
              {nonStrikerStats ? `${nonStrikerStats.runs} (${nonStrikerStats.balls})` : '0 (0)'}
            </span>
          </div>

          <div className="crease-box">
            <div>
              <span className="role">Bowling</span>
              <span className="name">{scorecard.currentBowler}</span>
            </div>
            <span className="stat tabular" style={{ color: '#7dd3fc' }}>
              {bowlerStats
                ? `${bowlerStats.wickets}/${bowlerStats.runs} (${bowlerStats.overs})`
                : '0/0 (0.0)'}
            </span>
          </div>
        </div>

        <div className="recent-balls-strip" aria-label="Recent deliveries">
          <span className="recent-label">Recent</span>
          {scorecard.recentBalls?.length ? (
            scorecard.recentBalls.map((b) => (
              <span
                key={b.seq}
                className={`ball-pill tabular ${getBallPillClass(b.outcomeLabel, b.isWicket, b.extraType)}`}
                aria-label={`Over ${b.overLabel}: ${b.outcomeLabel}`}
                title={`Over ${b.overLabel} (seq #${b.seq})`}
              >
                {b.outcomeLabel}
              </span>
            ))
          ) : (
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Waiting for the opening delivery…
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
