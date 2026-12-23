import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, buildWsUrl } from '../lib/api';

const CACHE_KEY_PREFIX = 'krikbuzz_cache_';

function readCachedState(matchId) {
  try {
    const raw = localStorage.getItem(`${CACHE_KEY_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeCachedState(matchId, data) {
  try {
    localStorage.setItem(`${CACHE_KEY_PREFIX}${matchId}`, JSON.stringify(data));
  } catch {
    // storage quota ignored
  }
}

export function useMatchLive(matchId, token, notificationsEnabled) {
  const [initialCache] = useState(() => readCachedState(matchId));

  const [match, setMatch] = useState(initialCache?.match || null);
  const [scorecard, setScorecard] = useState(initialCache?.scorecard || null);
  const [balls, setBalls] = useState(initialCache?.balls || []);
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [inningsSummaries, setInningsSummaries] = useState(
    initialCache?.match?.inningsSummaries || []
  );
  const [loading, setLoading] = useState(!initialCache);
  const [error, setError] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [alertBanner, setAlertBanner] = useState(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(initialCache?.savedAt || null);

  const lastSeqRef = useRef(initialCache?.lastSeq || 0);
  const latestBallsRef = useRef(initialCache?.balls || []);
  const hasCacheRef = useRef(Boolean(initialCache));
  const wsRef = useRef(null);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef(null);
  const alertTimerRef = useRef(null);
  const notifyEnabledRef = useRef(notificationsEnabled);

  useEffect(() => {
    notifyEnabledRef.current = notificationsEnabled;
  }, [notificationsEnabled]);

  const showAlert = useCallback((type, text, subtext) => {
    if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
    setAlertBanner({ type, text, subtext, id: Date.now() });
    alertTimerRef.current = setTimeout(() => setAlertBanner(null), 4200);
  }, []);

  const persistCache = useCallback(
    (nextMatch, nextScorecard, nextBalls, nextSeq) => {
      const savedAt = new Date().toISOString();
      setLastUpdatedAt(savedAt);
      const ballsToSave = (nextBalls || latestBallsRef.current || []).slice(-60);
      latestBallsRef.current = ballsToSave;
      writeCachedState(matchId, {
        match: nextMatch,
        scorecard: nextScorecard,
        balls: ballsToSave,
        lastSeq: nextSeq,
        savedAt,
      });
    },
    [matchId]
  );

  const refreshMyPredictions = useCallback(async () => {
    if (!token) return [];
    try {
      const res = await apiFetch(`/api/matches/${matchId}/predictions/me`, { token });
      const list = res.predictions || [];
      setMyPredictions(list);
      return list;
    } catch {
      return [];
    }
  }, [matchId, token]);

  const loadInitialSnapshot = useCallback(async () => {
    setError(null);
    try {
      const [matchRes, lbRes, chatRes] = await Promise.all([
        apiFetch(`/api/matches/${matchId}`),
        apiFetch(`/api/matches/${matchId}/leaderboard`),
        apiFetch(`/api/matches/${matchId}/chat`),
      ]);

      const nextMatch = matchRes.match;
      const nextScorecard = matchRes.scorecard;

      setMatch(nextMatch);
      setScorecard(nextScorecard);
      setInningsSummaries(nextMatch.inningsSummaries || []);
      setLeaderboard(lbRes.leaderboard || []);
      setChatMessages(chatRes.messages || []);

      const ballsRes = await apiFetch(`/api/matches/${matchId}/balls?since=0`);
      const allBalls = ballsRes.balls || [];
      const currentCycleBalls = allBalls.filter((b) => b.cycle === nextMatch.currentCycle);
      setBalls(currentCycleBalls);
      latestBallsRef.current = currentCycleBalls;

      const maxSeq = allBalls.reduce((m, b) => Math.max(m, b.seq), nextMatch.lastSeq || 0);
      lastSeqRef.current = maxSeq;

      persistCache(nextMatch, nextScorecard, currentCycleBalls, maxSeq);
      hasCacheRef.current = true;
      setLoading(false);
      return maxSeq;
    } catch (err) {
      setLoading(false);
      if (!navigator.onLine) {
        setConnectionStatus('offline');
      }
      setError(
        hasCacheRef.current
          ? 'Showing cached offline scorecard. Waiting to reconnect…'
          : err.message || 'Unable to load match data.'
      );
      return lastSeqRef.current;
    }
  }, [matchId, persistCache]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    apiFetch(`/api/matches/${matchId}/predictions/me`, { token })
      .then((res) => {
        if (active) setMyPredictions(res.predictions || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [matchId, token]);

  useEffect(() => {
    let unmounted = false;

    const handleSocketEvent = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'ball') {
        if (msg.seq > lastSeqRef.current) {
          lastSeqRef.current = msg.seq;
        }

        let updatedBalls = latestBallsRef.current;
        if (!updatedBalls.some((b) => b.seq === msg.seq)) {
          const sameCycle =
            !msg.replay &&
            updatedBalls.length > 0 &&
            updatedBalls[updatedBalls.length - 1].cycle !== msg.cycle
              ? [msg]
              : [...updatedBalls, msg];
          updatedBalls = sameCycle.sort((a, b) => a.seq - b.seq).slice(-80);
          latestBallsRef.current = updatedBalls;
          setBalls(updatedBalls);
        }

        if (msg.scorecard) {
          setScorecard(msg.scorecard);
          setMatch((prev) => {
            if (!prev) return prev;
            const next = {
              ...prev,
              status: msg.scorecard.status,
              statusText: msg.scorecard.statusText,
              currentCycle: msg.scorecard.cycle,
              currentInnings: msg.scorecard.currentInnings,
              target: msg.scorecard.target,
              winner: msg.scorecard.winner,
              lastSeq: Math.max(prev.lastSeq || 0, msg.seq),
            };
            persistCache(next, msg.scorecard, updatedBalls, lastSeqRef.current);
            return next;
          });
        }

        if (!msg.replay) {
          if (msg.isWicket) {
            const headline = `WICKET! ${msg.batter} out (${msg.wicketType || 'out'})`;
            const sub = `${msg.overLabel} · ${msg.bowler} strikes for ${msg.bowlingTeam}`;
            showAlert('wicket', headline, sub);

            if (
              notifyEnabledRef.current &&
              typeof Notification !== 'undefined' &&
              Notification.permission === 'granted'
            ) {
              try {
                new Notification(`Krikbuzz Live · ${headline}`, {
                  body: `${msg.battingTeam} ${msg.scorecard?.runs ?? ''}/${msg.scorecard?.wickets ?? ''} (${msg.overLabel} ov) — ${sub}`,
                  icon: '/icon.svg',
                  tag: `wicket-${msg.matchId}-${msg.seq}`,
                });
              } catch {
                // ignore notification failure on restricted contexts
              }
            }
          } else if (msg.runsOffBat === 6) {
            showAlert('six', `MAXIMUM! ${msg.batter} smashes a SIX!`, `${msg.overLabel} · off ${msg.bowler}`);
          } else if (msg.runsOffBat === 4) {
            showAlert('four', `FOUR! ${msg.batter} finds the rope`, `${msg.overLabel} · off ${msg.bowler}`);
          }
        }
        return;
      }

      if (msg.type === 'commentary') {
        const nextBalls = latestBallsRef.current.map((b) =>
          b.seq === msg.seq
            ? { ...b, commentary: msg.commentary, commentarySource: msg.commentarySource }
            : b
        );
        latestBallsRef.current = nextBalls;
        setBalls(nextBalls);
        return;
      }

      if (msg.type === 'chat') {
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg].slice(-100);
        });
        return;
      }

      if (msg.type === 'leaderboard') {
        setLeaderboard(msg.leaderboard || []);
        refreshMyPredictions();
        if (msg.scoredOver) {
          showAlert(
            'score',
            `Over ${msg.scoredOver.over} scored: ${msg.scoredOver.actualRuns} runs (${msg.scoredOver.actualBucket})`,
            'Prediction leaderboard updated!'
          );
        }
        return;
      }

      if (msg.type === 'innings_summary' && msg.summary) {
        setInningsSummaries((prev) => {
          const exists = prev.some(
            (s) => s.cycle === msg.summary.cycle && s.innings === msg.summary.innings
          );
          if (exists) return prev;
          return [...prev, msg.summary];
        });
        return;
      }

      if (msg.type === 'scorecard' && msg.scorecard) {
        setScorecard(msg.scorecard);
        return;
      }

      if (msg.type === 'match_reset' && msg.scorecard) {
        latestBallsRef.current = [];
        setScorecard(msg.scorecard);
        setBalls([]);
        setInningsSummaries([]);
        setLeaderboard([]);
        setMyPredictions([]);
        setMatch((prev) =>
          prev
            ? {
                ...prev,
                currentCycle: msg.cycle,
                currentInnings: 1,
                status: 'live',
                statusText: msg.scorecard.statusText,
                target: null,
                winner: null,
              }
            : prev
        );
        showAlert('info', 'New Match Cycle Started!', 'Live feed continues seamlessly.');
      }
    };

    const connectWs = () => {
      if (unmounted) return;
      if (!navigator.onLine) {
        setConnectionStatus('offline');
        retryTimerRef.current = setTimeout(connectWs, 3000);
        return;
      }

      const url = buildWsUrl(matchId, lastSeqRef.current);
      setConnectionStatus(retryCountRef.current === 0 ? 'connecting' : 'reconnecting');

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) return;
        retryCountRef.current = 0;
        setConnectionStatus('live');
        setError(null);
      };

      ws.onmessage = handleSocketEvent;
      ws.onerror = () => {};

      ws.onclose = () => {
        if (unmounted) return;
        const delay = Math.min(10000, 1000 * Math.pow(2, retryCountRef.current));
        retryCountRef.current += 1;
        setConnectionStatus(navigator.onLine ? 'reconnecting' : 'offline');
        retryTimerRef.current = setTimeout(connectWs, delay);
      };
    };

    const onOnline = () => {
      retryCountRef.current = 0;
      if (wsRef.current) wsRef.current.close();
      connectWs();
    };
    const onOffline = () => setConnectionStatus('offline');

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    (async () => {
      await loadInitialSnapshot();
      connectWs();
    })();

    return () => {
      unmounted = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [matchId, loadInitialSnapshot, persistCache, refreshMyPredictions, showAlert]);

  const reload = useCallback(async () => {
    setLoading(true);
    await loadInitialSnapshot();
    await refreshMyPredictions();
  }, [loadInitialSnapshot, refreshMyPredictions]);

  return {
    match,
    scorecard,
    balls,
    chatMessages,
    leaderboard,
    myPredictions,
    inningsSummaries,
    loading,
    error,
    connectionStatus,
    alertBanner,
    lastUpdatedAt,
    reload,
    refreshMyPredictions,
    setMyPredictions,
    setMatch,
  };
}
