const PREDICTION_BUCKETS = ['0-5', '6-10', '11+'];

function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  const completedOvers = Math.floor(safeBalls / 6);
  const remainder = safeBalls % 6;
  return `${completedOvers}.${remainder}`;
}

function computeRunRate(runs, legalBalls) {
  const safeRuns = Number(runs) || 0;
  const safeBalls = Number(legalBalls) || 0;
  if (safeBalls <= 0) return 0;
  return Number(((safeRuns * 6) / safeBalls).toFixed(2));
}

function getBucketForRuns(runs) {
  const r = Math.max(0, Number(runs) || 0);
  if (r <= 5) return '0-5';
  if (r <= 10) return '6-10';
  return '11+';
}

function scorePrediction(predictedBucket, actualRuns) {
  const predictedIdx = PREDICTION_BUCKETS.indexOf(predictedBucket);
  const actualBucket = getBucketForRuns(actualRuns);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);

  if (predictedIdx === -1) {
    return { actualBucket, points: 0 };
  }

  const diff = Math.abs(predictedIdx - actualIdx);
  if (diff === 0) return { actualBucket, points: 10 };
  if (diff === 1) return { actualBucket, points: 3 };
  return { actualBucket, points: 0 };
}

function getInningsTeams(match, innings) {
  if (!match || !match.teams) {
    return {
      batting: { code: 'T1', name: 'Team 1', batters: [], bowlers: [] },
      bowling: { code: 'T2', name: 'Team 2', batters: [], bowlers: [] },
    };
  }
  if (innings === 1) {
    return { batting: match.teams.teamA, bowling: match.teams.teamB };
  }
  return { batting: match.teams.teamB, bowling: match.teams.teamA };
}

function computeInningsStats(balls, match, innings) {
  const { batting, bowling } = getInningsTeams(match, innings);
  const inningsBalls = balls
    .filter((b) => b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { total: 0, wide: 0, noball: 0, bye: 0, legbye: 0 };

  const battersMap = new Map();
  const bowlersMap = new Map();
  const oversMap = new Map();
  const fallOfWickets = [];

  const ensureBatter = (name) => {
    if (!battersMap.has(name)) {
      battersMap.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        out: false,
        dismissal: 'not out',
      });
    }
    return battersMap.get(name);
  };

  const ensureBowler = (name) => {
    if (!bowlersMap.has(name)) {
      bowlersMap.set(name, {
        name,
        legalBalls: 0,
        overs: '0.0',
        runs: 0,
        wickets: 0,
        wides: 0,
        noballs: 0,
        economy: 0,
      });
    }
    return bowlersMap.get(name);
  };

  for (const ball of inningsBalls) {
    runs += Number(ball.totalRuns) || 0;
    if (ball.legalBall) {
      legalBalls += 1;
    }

    const extraRuns = Number(ball.extras) || 0;
    if (extraRuns > 0) {
      extras.total += extraRuns;
      if (ball.extraType && extras[ball.extraType] !== undefined) {
        extras[ball.extraType] += extraRuns;
      }
    }

    // Batter stats (wides don't count as balls faced)
    const batter = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    const batRuns = Number(ball.runsOffBat) || 0;
    batter.runs += batRuns;
    if (batRuns === 4) batter.fours += 1;
    if (batRuns === 6) batter.sixes += 1;
    batter.strikeRate =
      batter.balls > 0 ? Number(((batter.runs * 100) / batter.balls).toFixed(1)) : 0;

    // Bowler stats
    const bowler = ensureBowler(ball.bowler);
    if (ball.legalBall) {
      bowler.legalBalls += 1;
      bowler.overs = formatOvers(bowler.legalBalls);
    }
    if (ball.extraType !== 'bye' && ball.extraType !== 'legbye') {
      bowler.runs += Number(ball.totalRuns) || 0;
    }
    if (ball.extraType === 'wide') bowler.wides += 1;
    if (ball.extraType === 'noball') bowler.noballs += 1;

    if (ball.isWicket) {
      wickets += 1;
      const dismissedName = ball.dismissedBatter || ball.batter;
      const dismissed = ensureBatter(dismissedName);
      dismissed.out = true;
      dismissed.dismissal =
        ball.wicketType === 'run out'
          ? 'run out'
          : `${ball.wicketType || 'out'} b ${ball.bowler}`;
      if (ball.wicketType !== 'run out') {
        bowler.wickets += 1;
      }
      fallOfWickets.push({
        wicket: wickets,
        runs,
        overs: formatOvers(legalBalls),
        batter: dismissedName,
      });
    }

    bowler.economy = computeRunRate(bowler.runs, bowler.legalBalls);

    // Over-by-over summary
    if (!oversMap.has(ball.over)) {
      oversMap.set(ball.over, {
        over: ball.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        completed: false,
        bowler: ball.bowler,
        balls: [],
      });
    }
    const overEntry = oversMap.get(ball.over);
    overEntry.runs += Number(ball.totalRuns) || 0;
    if (ball.isWicket) overEntry.wickets += 1;
    if (ball.legalBall) overEntry.legalBalls += 1;
    overEntry.completed = overEntry.legalBalls >= 6 || Boolean(ball.inningsEnded);
    overEntry.balls.push(ball.outcomeLabel);
  }

  const battingTable = Array.from(battersMap.values());
  const bowlingTable = Array.from(bowlersMap.values());
  const oversBreakdown = Array.from(oversMap.values()).sort((a, b) => a.over - b.over);

  // Determine current striker / non-striker / bowler from the latest ball if any
  const lastBall = inningsBalls[inningsBalls.length - 1] || null;
  let nextStriker = batting.batters?.[0] || 'Batter 1';
  let nextNonStriker = batting.batters?.[1] || 'Batter 2';
  let currentBowler = bowling.bowlers?.[0] || 'Bowler 1';

  if (lastBall) {
    let s = lastBall.batter;
    let ns = lastBall.nonStriker;
    const rotated = (Number(lastBall.runsOffBat) || 0) % 2 === 1;
    if (rotated) {
      [s, ns] = [ns, s];
    }
    if (lastBall.isWicket) {
      const dismissedName = lastBall.dismissedBatter || lastBall.batter;
      const used = new Set(battingTable.map((b) => b.name));
      const nextBatter = (batting.batters || []).find((n) => !used.has(n));
      if (nextBatter) {
        if (dismissedName === s) s = nextBatter;
        else ns = nextBatter;
      }
    }
    // Rotate strike at end of completed over
    const overJustFinished =
      lastBall.legalBall && legalBalls > 0 && legalBalls % 6 === 0;
    if (overJustFinished) {
      [s, ns] = [ns, s];
      const nextOverIdx = Math.floor(legalBalls / 6);
      const bowlers = bowling.bowlers || [];
      if (bowlers.length > 0) {
        currentBowler = bowlers[nextOverIdx % bowlers.length];
      }
    } else {
      currentBowler = lastBall.bowler;
    }
    nextStriker = s;
    nextNonStriker = ns;
  }

  const maxStartedOver =
    inningsBalls.length > 0 ? Math.max(...inningsBalls.map((b) => b.over)) : 0;

  return {
    innings,
    battingTeam: batting.code,
    battingTeamName: batting.name,
    bowlingTeam: bowling.code,
    bowlingTeamName: bowling.name,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: computeRunRate(runs, legalBalls),
    extras,
    batting: battingTable,
    bowling: bowlingTable,
    oversBreakdown,
    fallOfWickets,
    recentBalls: inningsBalls.slice(-12),
    startedOvers: maxStartedOver,
    striker: nextStriker,
    nonStriker: nextNonStriker,
    currentBowler,
    completed:
      legalBalls >= (match.oversPerInnings || 6) * 6 ||
      wickets >= Math.max(1, (batting.batters?.length || 11) - 1) ||
      Boolean(lastBall && lastBall.inningsEnded),
  };
}

function computeScorecard(balls, match) {
  const cycleBalls = balls.filter((b) =>
    match.currentCycle ? b.cycle === match.currentCycle : true
  );
  const innings1 = computeInningsStats(cycleBalls, match, 1);
  const innings2 = computeInningsStats(cycleBalls, match, 2);

  const activeInningsNum =
    match.currentInnings === 2 || innings2.recentBalls.length > 0 ? 2 : 1;
  const active = activeInningsNum === 2 ? innings2 : innings1;
  const oversPerInnings = match.oversPerInnings || 6;
  const maxLegalBalls = oversPerInnings * 6;

  const target =
    activeInningsNum === 2 ? match.target || innings1.runs + 1 : null;
  const runsNeeded = target !== null ? Math.max(0, target - active.runs) : null;
  const ballsRemaining =
    activeInningsNum === 2 ? Math.max(0, maxLegalBalls - active.legalBalls) : null;
  const requiredRunRate =
    activeInningsNum === 2 && ballsRemaining > 0 && runsNeeded > 0
      ? computeRunRate(runsNeeded, ballsRemaining)
      : 0;

  // Next open prediction over (must not have started yet)
  let nextPredictionTarget = null;
  if (match.status !== 'completed') {
    const candidateOver = active.startedOvers + 1;
    if (candidateOver <= oversPerInnings) {
      nextPredictionTarget = {
        innings: activeInningsNum,
        over: candidateOver,
      };
    } else if (activeInningsNum === 1) {
      nextPredictionTarget = {
        innings: 2,
        over: 1,
      };
    }
  }

  return {
    matchId: match.matchId,
    cycle: match.currentCycle || 1,
    status: match.status,
    statusText: match.statusText,
    winner: match.winner || null,
    oversPerInnings,
    currentInnings: activeInningsNum,
    battingTeam: active.battingTeam,
    battingTeamName: active.battingTeamName,
    bowlingTeam: active.bowlingTeam,
    bowlingTeamName: active.bowlingTeamName,
    runs: active.runs,
    wickets: active.wickets,
    legalBalls: active.legalBalls,
    overs: active.overs,
    runRate: active.runRate,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    striker: active.striker,
    nonStriker: active.nonStriker,
    currentBowler: active.currentBowler,
    recentBalls: active.recentBalls.map((b) => ({
      seq: b.seq,
      overLabel: b.overLabel,
      outcomeLabel: b.outcomeLabel,
      totalRuns: b.totalRuns,
      isWicket: b.isWicket,
      extraType: b.extraType,
    })),
    nextPredictionTarget,
    innings: {
      1: innings1,
      2: innings2,
    },
    lastSeq: match.lastSeq || 0,
  };
}

function isOverLocked(scorecard, innings, over) {
  if (!scorecard) return true;
  if (scorecard.status === 'completed') return true;
  if (innings < scorecard.currentInnings) return true;
  if (innings > scorecard.currentInnings) {
    // Allow predicting over 1+ of innings 2 while still in innings 1
    return false;
  }
  const activeInnings = scorecard.innings[innings];
  if (!activeInnings) return true;
  // Once any ball of `over` has been bowled (startedOvers >= over), it is locked
  return activeInnings.startedOvers >= over;
}

function buildMatchFacts(scorecard, match) {
  const allBatters = [];
  const allBowlers = [];

  for (const innNum of [1, 2]) {
    const inn = scorecard.innings[innNum];
    if (!inn) continue;
    for (const b of inn.batting) {
      allBatters.push({ ...b, team: inn.battingTeam, innings: innNum });
    }
    for (const bw of inn.bowling) {
      allBowlers.push({ ...bw, team: inn.bowlingTeam, innings: innNum });
    }
  }

  const maxRuns = allBatters.reduce((m, b) => Math.max(m, b.runs), -1);
  const topScorers =
    maxRuns >= 0 && allBatters.length > 0
      ? allBatters.filter((b) => b.runs === maxRuns)
      : [];

  const maxWickets = allBowlers.reduce((m, b) => Math.max(m, b.wickets), -1);
  const topWicketTakers =
    maxWickets > 0 ? allBowlers.filter((b) => b.wickets === maxWickets) : [];

  const bestEconomyBowler =
    allBowlers.filter((b) => b.legalBalls >= 1).sort((a, b) => a.economy - b.economy)[0] ||
    null;

  const totalFours = allBatters.reduce((s, b) => s + b.fours, 0);
  const totalSixes = allBatters.reduce((s, b) => s + b.sixes, 0);
  const totalExtras =
    (scorecard.innings[1]?.extras?.total || 0) +
    (scorecard.innings[2]?.extras?.total || 0);

  return {
    matchId: match.matchId,
    title: match.title,
    venue: match.venue,
    toss: match.toss,
    format: match.format,
    oversPerInnings: scorecard.oversPerInnings,
    status: scorecard.status,
    statusText: scorecard.statusText,
    winner: scorecard.winner,
    currentInnings: scorecard.currentInnings,
    score: `${scorecard.battingTeam} ${scorecard.runs}/${scorecard.wickets} (${scorecard.overs} ov)`,
    runs: scorecard.runs,
    wickets: scorecard.wickets,
    overs: scorecard.overs,
    runRate: scorecard.runRate,
    target: scorecard.target,
    runsNeeded: scorecard.runsNeeded,
    ballsRemaining: scorecard.ballsRemaining,
    requiredRunRate: scorecard.requiredRunRate,
    striker: scorecard.striker,
    nonStriker: scorecard.nonStriker,
    currentBowler: scorecard.currentBowler,
    totalFours,
    totalSixes,
    totalExtras,
    topScorers,
    topWicketTakers,
    bestEconomyBowler,
    innings1: {
      team: scorecard.innings[1].battingTeam,
      runs: scorecard.innings[1].runs,
      wickets: scorecard.innings[1].wickets,
      overs: scorecard.innings[1].overs,
      runRate: scorecard.innings[1].runRate,
      extras: scorecard.innings[1].extras.total,
      batting: scorecard.innings[1].batting,
      bowling: scorecard.innings[1].bowling,
      oversBreakdown: scorecard.innings[1].oversBreakdown,
      fallOfWickets: scorecard.innings[1].fallOfWickets,
    },
    innings2: {
      team: scorecard.innings[2].battingTeam,
      runs: scorecard.innings[2].runs,
      wickets: scorecard.innings[2].wickets,
      overs: scorecard.innings[2].overs,
      runRate: scorecard.innings[2].runRate,
      extras: scorecard.innings[2].extras.total,
      batting: scorecard.innings[2].batting,
      bowling: scorecard.innings[2].bowling,
      oversBreakdown: scorecard.innings[2].oversBreakdown,
      fallOfWickets: scorecard.innings[2].fallOfWickets,
    },
    lastSixBalls: scorecard.recentBalls.slice(-6).map((b) => b.outcomeLabel),
  };
}

function generateBallCommentaryFallback(ball) {
  const { overLabel, bowler, batter, runsOffBat, extraType, isWicket, wicketType } = ball;
  if (isWicket) {
    return `${overLabel}: WICKET! ${bowler} gets ${batter} (${wicketType || 'out'})! Huge moment for ${ball.bowlingTeam}.`;
  }
  if (extraType === 'wide') {
    return `${overLabel}: Wide from ${bowler} — 1 extra added to ${ball.battingTeam}'s total.`;
  }
  if (extraType === 'noball') {
    return `${overLabel}: No-ball by ${bowler}! ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} added and a free hit is coming up.`;
  }
  if (runsOffBat === 6) {
    return `${overLabel}: SIX! ${batter} launches ${bowler} cleanly over the rope for 6 runs!`;
  }
  if (runsOffBat === 4) {
    return `${overLabel}: FOUR! Crisp stroke by ${batter} off ${bowler} races away to the boundary.`;
  }
  if (runsOffBat === 0) {
    return `${overLabel}: Dot ball — tight delivery from ${bowler}, ${batter} defends with no run.`;
  }
  return `${overLabel}: ${batter} works ${bowler} for ${runsOffBat} run${runsOffBat === 1 ? '' : 's'} to keep the board ticking.`;
}

function buildInningsHighlightsFallback(inningsStats) {
  const highlights = [];
  highlights.push(
    `${inningsStats.battingTeam} posted ${inningsStats.runs}/${inningsStats.wickets} in ${inningsStats.overs} overs at a run rate of ${inningsStats.runRate}.`
  );
  const topBat = [...inningsStats.batting].sort((a, b) => b.runs - a.runs)[0];
  if (topBat) {
    highlights.push(
      `${topBat.name} led the batting with ${topBat.runs} off ${topBat.balls} balls (${topBat.fours} fours, ${topBat.sixes} sixes).`
    );
  } else {
    highlights.push(`No batters reached the crease during this innings.`);
  }
  const topBowl = [...inningsStats.bowling].sort(
    (a, b) => b.wickets - a.wickets || a.economy - b.economy
  )[0];
  if (topBowl) {
    highlights.push(
      `${topBowl.name} returned ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs (econ ${topBowl.economy}).`
    );
  } else {
    highlights.push(`Extras accounted for ${inningsStats.extras.total} runs.`);
  }
  return highlights.slice(0, 3);
}

module.exports = {
  PREDICTION_BUCKETS,
  formatOvers,
  computeRunRate,
  getBucketForRuns,
  scorePrediction,
  getInningsTeams,
  computeInningsStats,
  computeScorecard,
  isOverLocked,
  buildMatchFacts,
  generateBallCommentaryFallback,
  buildInningsHighlightsFallback,
};

