import { useState } from 'react';
import { ClipboardList } from 'lucide-react';

export default function ScorecardPanel({ scorecard }) {
  const [selectedInnings, setSelectedInnings] = useState(null);
  const activeNum = selectedInnings || scorecard?.currentInnings || 1;
  const inn = scorecard?.innings?.[activeNum];

  const maxOverRuns = Math.max(
    12,
    ...(inn?.oversBreakdown || []).map((o) => o.runs)
  );

  return (
    <section className="card" aria-label="Full match scorecard">
      <div className="card-header">
        <h2 className="card-title">
          <ClipboardList size={16} color="#7dd3fc" />
          Scorecard
        </h2>
        <div className="sub-tabs" role="tablist" aria-label="Select innings">
          {[1, 2].map((num) => (
            <button
              key={num}
              type="button"
              role="tab"
              aria-selected={activeNum === num}
              className={`sub-tab ${activeNum === num ? 'active' : ''}`}
              onClick={() => setSelectedInnings(num)}
            >
              {scorecard?.innings?.[num]?.battingTeam || `Inn ${num}`} ({num})
            </button>
          ))}
        </div>
      </div>

      <div className="card-body">
        {!inn || (inn.batting.length === 0 && inn.bowling.length === 0) ? (
          <div className="empty-state">
            Innings {activeNum} has not started yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: 6,
                  fontSize: '0.8rem',
                  fontWeight: 700,
                }}
              >
                <span>{inn.battingTeamName} Batting</span>
                <span className="tabular" style={{ color: 'var(--emerald-bright)' }}>
                  {inn.runs}/{inn.wickets} ({inn.overs} ov · RR {inn.runRate.toFixed(2)})
                </span>
              </div>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Batter</th>
                    <th className="num">R</th>
                    <th className="num">B</th>
                    <th className="num">4s</th>
                    <th className="num">6s</th>
                    <th className="num">SR</th>
                  </tr>
                </thead>
                <tbody>
                  {inn.batting.map((b) => (
                    <tr key={b.name}>
                      <td>
                        <strong>{b.name}</strong>
                        <span className="dismissal">{b.dismissal}</span>
                      </td>
                      <td className="num"><strong>{b.runs}</strong></td>
                      <td className="num">{b.balls}</td>
                      <td className="num">{b.fours}</td>
                      <td className="num">{b.sixes}</td>
                      <td className="num">{b.strikeRate.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ marginTop: 6, fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                Extras: <strong className="tabular">{inn.extras.total}</strong> (w {inn.extras.wide}, nb {inn.extras.noball})
              </div>
            </div>

            <div>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: 6 }}>
                {inn.bowlingTeamName} Bowling
              </div>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Bowler</th>
                    <th className="num">O</th>
                    <th className="num">R</th>
                    <th className="num">W</th>
                    <th className="num">Econ</th>
                  </tr>
                </thead>
                <tbody>
                  {inn.bowling.map((bw) => (
                    <tr key={bw.name}>
                      <td><strong>{bw.name}</strong></td>
                      <td className="num">{bw.overs}</td>
                      <td className="num">{bw.runs}</td>
                      <td className="num"><strong>{bw.wickets}</strong></td>
                      <td className="num">{bw.economy.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {inn.oversBreakdown?.length > 0 && (
              <div>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: 4 }}>
                  Runs per Over
                </div>
                <div className="over-bars" aria-label="Runs scored per over chart">
                  {inn.oversBreakdown.map((ov) => (
                    <div key={ov.over} className="over-bar-col">
                      <span className="over-bar-val tabular">{ov.runs}</span>
                      <div
                        className="over-bar-fill"
                        style={{
                          height: `${Math.max(8, Math.round((ov.runs / maxOverRuns) * 58))}px`,
                          background:
                            ov.wickets > 0
                              ? 'linear-gradient(180deg, #f87171, #dc2626)'
                              : undefined,
                        }}
                        title={`Over ${ov.over}: ${ov.runs} runs, ${ov.wickets} wicket(s)`}
                      />
                      <span>Ov {ov.over}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

