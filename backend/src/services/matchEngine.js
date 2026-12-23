const config = require('../config/env');
const Match = require('../models/Match');
const Ball = require('../models/Ball');
const Prediction = require('../models/Prediction');
const {
  computeScorecard,
  computeInningsStats,
  scorePrediction,
  formatOvers,
  generateBallCommentaryFallback,
} = require('../utils/cricket');
const {
  generateBallCommentary,
  generateInningsSummary,
  getConfiguredProvider,
} = require('./aiService');
const { wsHub } = require('./wsHub');

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'caught behind', 'run out'];

// Realistic weighted delivery generator
function pickRandomOutcome() {
  const r = Math.random();
  if (r < 0.24) return '0';
  if (r < 0.56) return '1';
  if (r < 0.69) return '2';
  if (r < 0.72) return '3';
  if (r < 0.84) return '4';
  if (r < 0.91) return '6';
  if (r < 0.955) return 'W';
  if (r < 0.985) return 'WD';
  return 'NB';
}

function buildDeliveryFromOutcome(outcome) {
  const key = String(outcome || pickRandomOutcome()).toUpperCase().trim();
  switch (key) {
    case '0':
      return { runsOffBat: 0, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, outcomeLabel: '0' };
    case '1':
      return { runsOffBat: 1, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, outcomeLabel: '1' };
    case '2':
      return { runsOffBat: 2, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, outcomeLabel: '2' };
    case '3':
      return { runsOffBat: 3, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, outcomeLabel: '3' };
    case '4':
      return { runsOffBat: 4, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, outcomeLabel: '4' };
    case '6':
      return { runsOffBat: 6, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, outcomeLabel: '6' };
    case 'W': {
      const wicketType = WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)];
      return { runsOffBat: 0, extras: 0, extraType: null, legalBall: true, isWicket: true, wicketType, outcomeLabel: 'W' };
    }
    case 'WD':
      return { runsOffBat: 0, extras: 1, extraType: 'wide', legalBall: false, isWicket: false, wicketType: null, outcomeLabel: 'WD' };
    case 'NB':
      return { runsOffBat: 1, extras: 1, extraType: 'noball', legalBall: false, isWicket: false, wicketType: null, outcomeLabel: 'NB+1' };
    default:
      return buildDeliveryFromOutcome(pickRandomOutcome());
  }
}

async function getLeaderboard(matchId, cycle) {
  const matchFilter = { matchId };
  if (cycle !== undefined && cycle !== null) {
    matchFilter.cycle = cycle;
  }

  const rows = await Prediction.aggregate([
    { $match: matchFilter },
    {
      $group: {
        _id: '$userId',
        name: { $last: '$userName' },
        points: { $sum: '$points' },
        exactHits: {
          $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] },
        },
        closeHits: {
          $sum: { $cond: [{ $eq: ['$points', 3] }, 1, 0] },
        },
        totalPredictions: { $sum: 1 },
        scoredPredictions: { $sum: { $cond: ['$scored', 1, 0] } },
      },
    },
    { $sort: { points: -1, exactHits: -1, closeHits: -1, name: 1 } },
    { $limit: 50 },
  ]);

  return rows.map((row, idx) => ({
    rank: idx + 1,
    userId: row._id.toString(),
    name: row.name,
    points: row.points,
    exactHits: row.exactHits,
    closeHits: row.closeHits,
    totalPredictions: row.totalPredictions,
    scoredPredictions: row.scoredPredictions,
  }));
}

async function getMatchState(matchId) {
  const match = await Match.findOne({ matchId }).lean();
  if (!match) return null;
  const balls = await Ball.find({ matchId, cycle: match.currentCycle })
    .sort({ seq: 1 })
    .lean();
  const scorecard = computeScorecard(balls, match);
  return { match, balls, scorecard };
}

async function scoreOverPredictions(matchId, cycle, innings, over) {
  const overBalls = await Ball.find({ matchId, cycle, innings, over }).lean();
  if (overBalls.length === 0) return null;

  const actualRuns = overBalls.reduce((sum, b) => sum + (Number(b.totalRuns) || 0), 0);
  const pending = await Prediction.find({ matchId, cycle, innings, over, scored: false });
  if (pending.length === 0) return null;

  let actualBucket = '0-5';
  const ops = pending.map((pred) => {
    const scored = scorePrediction(pred.bucket, actualRuns);
    actualBucket = scored.actualBucket;
    return {
      updateOne: {
        filter: { _id: pred._id },
        update: {
          $set: {
            scored: true,
            actualRuns,
            actualBucket: scored.actualBucket,
            points: scored.points,
          },
        },
      },
    };
  });

  await Prediction.bulkWrite(ops);

  const leaderboard = await getLeaderboard(matchId, cycle);
  wsHub.broadcast(matchId, {
    type: 'leaderboard',
    matchId,
    cycle,
    scoredOver: { innings, over, actualRuns, actualBucket },
    leaderboard,
  });

  return { innings, over, actualRuns, actualBucket, count: pending.length };
}

class MatchEngine {
  constructor() {
    this.locks = new Map(); // matchId -> Promise chain
    this.timers = new Map(); // matchId -> timeout handle
    this.stopped = false;
  }

  withLock(matchId, fn) {
    const prev = this.locks.get(matchId) || Promise.resolve();
    const next = prev.then(fn, fn);
    this.locks.set(
      matchId,
      next.finally(() => {
        if (this.locks.get(matchId) === next) {
          this.locks.delete(matchId);
        }
      })
    );
    return next;
  }

  async resetCycle(matchId) {
    return this.withLock(matchId, async () => {
      const match = await Match.findOne({ matchId });
      if (!match) return null;

      match.currentCycle += 1;
      match.currentInnings = 1;
      match.target = null;
      match.winner = null;
      match.status = 'live';
      match.statusText = `${match.teams.teamA.code} won the toss and opted to bat`;
      // Keep lastSeq strictly increasing across cycles!
      await match.save();

      const scorecard = computeScorecard([], match.toObject());
      wsHub.broadcast(matchId, {
        type: 'match_reset',
        matchId,
        cycle: match.currentCycle,
        scorecard,
      });

      return { match: match.toObject(), scorecard };
    });
  }

  async startSecondInnings(matchId) {
    return this.withLock(matchId, async () => {
      const match = await Match.findOne({ matchId });
      if (!match || match.status !== 'innings_break') return null;

      match.currentInnings = 2;
      match.status = 'live';
      match.statusText = `${match.teams.teamB.code} need ${match.target} to win in ${match.oversPerInnings} overs`;
      await match.save();

      const balls = await Ball.find({ matchId, cycle: match.currentCycle }).sort({ seq: 1 }).lean();
      const scorecard = computeScorecard(balls, match.toObject());
      wsHub.broadcast(matchId, {
        type: 'scorecard',
        matchId,
        scorecard,
      });
      return scorecard;
    });
  }

  async generateAndBroadcastSummary(matchId, cycle, inningsStats) {
    try {
      const { highlights, source } = await generateInningsSummary(inningsStats);
      const summary = {
        cycle,
        innings: inningsStats.innings,
        battingTeam: inningsStats.battingTeam,
        runs: inningsStats.runs,
        wickets: inningsStats.wickets,
        overs: inningsStats.overs,
        highlights,
        source,
        createdAt: new Date(),
      };

      await Match.updateOne(
        { matchId },
        { $push: { inningsSummaries: { $each: [summary], $slice: -10 } } }
      );

      wsHub.broadcast(matchId, {
        type: 'innings_summary',
        matchId,
        summary,
      });
    } catch (err) {
      console.error('Failed to generate innings summary:', err.message);
    }
  }

  async deliverNextBall(matchId, options = {}) {
    return this.withLock(matchId, async () => {
      let match = await Match.findOne({ matchId });
      if (!match) {
        throw Object.assign(new Error(`Match '${matchId}' not found`), { status: 404 });
      }

      // If match was in innings break or completed, transition cleanly first
      if (match.status === 'innings_break') {
        match.currentInnings = 2;
        match.status = 'live';
        match.statusText = `${match.teams.teamB.code} chasing ${match.target}`;
        await match.save();
      } else if (match.status === 'completed') {
        match.currentCycle += 1;
        match.currentInnings = 1;
        match.target = null;
        match.winner = null;
        match.status = 'live';
        match.statusText = `${match.teams.teamA.code} won the toss and opted to bat`;
        await match.save();
      }

      const cycleBalls = await Ball.find({ matchId, cycle: match.currentCycle })
        .sort({ seq: 1 })
        .lean();

      const preScorecard = computeScorecard(cycleBalls, match.toObject());
      const inningsNum = match.currentInnings;
      const preInnings = preScorecard.innings[inningsNum];

      const delivery = buildDeliveryFromOutcome(options.outcome);
      const totalRuns = delivery.runsOffBat + delivery.extras;

      const overNumber = Math.floor(preInnings.legalBalls / 6) + 1;
      const nextLegalBalls = preInnings.legalBalls + (delivery.legalBall ? 1 : 0);
      const ballInOver = delivery.legalBall
        ? ((nextLegalBalls - 1) % 6) + 1
        : (preInnings.legalBalls % 6) + 1;
      const overLabel = formatOvers(nextLegalBalls);

      const maxLegalBalls = match.oversPerInnings * 6;
      const maxWickets = Math.max(
        1,
        ((inningsNum === 1 ? match.teams.teamA.batters.length : match.teams.teamB.batters.length) || 11) - 1
      );

      const projectedRuns = preInnings.runs + totalRuns;
      const projectedWickets = preInnings.wickets + (delivery.isWicket ? 1 : 0);
      const targetChased = inningsNum === 2 && match.target !== null && projectedRuns >= match.target;
      const allOut = projectedWickets >= maxWickets;
      const oversDone = nextLegalBalls >= maxLegalBalls;

      const inningsEnded = targetChased || allOut || oversDone;
      const matchEnded = inningsNum === 2 && inningsEnded;

      // Atomically increment monotonic sequence number
      const updatedMatch = await Match.findOneAndUpdate(
        { matchId },
        { $inc: { lastSeq: 1 } },
        { returnDocument: 'after' }
      );
      const seq = updatedMatch.lastSeq;

      const baseBallData = {
        matchId,
        cycle: updatedMatch.currentCycle,
        seq,
        innings: inningsNum,
        over: overNumber,
        ballInOver,
        overLabel,
        legalBall: delivery.legalBall,
        battingTeam: preInnings.battingTeam,
        bowlingTeam: preInnings.bowlingTeam,
        batter: preInnings.striker,
        nonStriker: preInnings.nonStriker,
        bowler: preInnings.currentBowler,
        runsOffBat: delivery.runsOffBat,
        extras: delivery.extras,
        extraType: delivery.extraType,
        totalRuns,
        isWicket: delivery.isWicket,
        wicketType: delivery.wicketType,
        dismissedBatter: delivery.isWicket ? preInnings.striker : null,
        outcomeLabel: delivery.outcomeLabel,
        inningsEnded,
        matchEnded,
      };

      const fallbackCommentary = generateBallCommentaryFallback(baseBallData);

      const ballDoc = await Ball.create({
        ...baseBallData,
        commentary: fallbackCommentary,
        commentarySource: 'grounded-template',
      });

      const ballObj = ballDoc.toObject();
      const postBalls = [...cycleBalls, ballObj];

      // Update match status on innings / match completion
      let matchUpdates = {};
      if (inningsEnded && inningsNum === 1) {
        const target = projectedRuns + 1;
        updatedMatch.target = target;
        updatedMatch.status = 'innings_break';
        updatedMatch.statusText = `Innings break · ${updatedMatch.teams.teamB.code} need ${target} runs to win`;
        matchUpdates = {
          target: updatedMatch.target,
          status: updatedMatch.status,
          statusText: updatedMatch.statusText,
        };
      } else if (matchEnded) {
        const teamACode = updatedMatch.teams.teamA.code;
        const teamBCode = updatedMatch.teams.teamB.code;
        const target = updatedMatch.target || 0;
        let winner;
        let statusText;
        if (projectedRuns >= target) {
          const wicketsLeft = Math.max(1, maxWickets - projectedWickets);
          winner = teamBCode;
          statusText = `${teamBCode} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
        } else if (projectedRuns === target - 1) {
          winner = 'TIE';
          statusText = 'Match tied!';
        } else {
          const runMargin = target - 1 - projectedRuns;
          winner = teamACode;
          statusText = `${teamACode} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
        }
        updatedMatch.winner = winner;
        updatedMatch.status = 'completed';
        updatedMatch.statusText = statusText;
        matchUpdates = {
          winner,
          status: 'completed',
          statusText,
        };
      } else if (inningsNum === 2 && updatedMatch.target !== null) {
        const needed = Math.max(0, updatedMatch.target - projectedRuns);
        const ballsLeft = Math.max(0, maxLegalBalls - nextLegalBalls);
        updatedMatch.statusText = `${updatedMatch.teams.teamB.code} need ${needed} from ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'}`;
        matchUpdates = { statusText: updatedMatch.statusText };
      } else {
        updatedMatch.statusText = `${preInnings.battingTeam} batting · Over ${overNumber}`;
        matchUpdates = { statusText: updatedMatch.statusText };
      }

      if (Object.keys(matchUpdates).length > 0) {
        await Match.updateOne({ matchId }, { $set: matchUpdates });
      }

      const postScorecard = computeScorecard(postBalls, updatedMatch.toObject());
      const ballEvent = {
        ...ballDoc.toEventJSON(),
        scorecard: postScorecard,
      };

      // M3: Broadcast ball IMMEDIATELY (never blocked by AI commentary!)
      wsHub.broadcast(matchId, ballEvent);

      // M4: Score predictions if this over just completed (6 legal balls or innings ended)
      const overCompleted =
        (delivery.legalBall && nextLegalBalls > 0 && nextLegalBalls % 6 === 0) ||
        inningsEnded;
      if (overCompleted) {
        await scoreOverPredictions(matchId, updatedMatch.currentCycle, inningsNum, overNumber);
      }

      // G2: Generate 3-highlight AI innings summary when innings ends
      if (inningsEnded) {
        const completedStats = computeInningsStats(postBalls, updatedMatch.toObject(), inningsNum);
        // Non-blocking background generation
        setImmediate(() => {
          this.generateAndBroadcastSummary(matchId, updatedMatch.currentCycle, completedStats);
        });
      }

      // M6a: Optional async LLM commentary enhancement (never delays live feed)
      if (getConfiguredProvider()) {
        setImmediate(async () => {
          try {
            const enhanced = await generateBallCommentary(ballObj, postScorecard);
            if (enhanced.source !== 'grounded-template') {
              await Ball.updateOne(
                { _id: ballDoc._id },
                { $set: { commentary: enhanced.commentary, commentarySource: enhanced.source } }
              );
              wsHub.broadcast(matchId, {
                type: 'commentary',
                matchId,
                seq,
                commentary: enhanced.commentary,
                commentarySource: enhanced.source,
              });
            }
          } catch {
            // Keep grounded fallback silently
          }
        });
      }

      return { ball: ballDoc.toEventJSON(), scorecard: postScorecard, overCompleted, inningsEnded, matchEnded };
    });
  }

  scheduleNextTick(matchId, delayMs) {
    if (this.stopped) return;
    if (this.timers.has(matchId)) {
      clearTimeout(this.timers.get(matchId));
    }
    const timer = setTimeout(() => this.runTick(matchId), delayMs);
    if (timer.unref) timer.unref();
    this.timers.set(matchId, timer);
  }

  async runTick(matchId) {
    if (this.stopped) return;
    let nextDelay = config.simIntervalMs;
    try {
      const match = await Match.findOne({ matchId }).lean();
      if (!match) return;

      if (!match.simulatorRunning) {
        this.scheduleNextTick(matchId, 1500);
        return;
      }

      if (match.status === 'innings_break') {
        await this.startSecondInnings(matchId);
        nextDelay = config.simIntervalMs;
      } else if (match.status === 'completed') {
        await this.resetCycle(matchId);
        nextDelay = config.simIntervalMs;
      } else {
        const result = await this.deliverNextBall(matchId);
        if (result.matchEnded) {
          nextDelay = config.matchResetPauseMs;
        } else if (result.inningsEnded) {
          nextDelay = config.inningsPauseMs;
        } else {
          nextDelay = config.simIntervalMs;
        }
      }
    } catch (err) {
      console.error(`Simulator error for ${matchId}:`, err.message);
      nextDelay = config.simIntervalMs;
    }

    this.scheduleNextTick(matchId, nextDelay);
  }

  startSimulator(matchId = 'demo') {
    if (!config.enableSimulator) return;
    this.stopped = false;
    // Start swiftly so live match always feels active immediately on boot
    this.scheduleNextTick(matchId, 1200);
    console.log(`Ball simulator started for '${matchId}' (${config.simIntervalMs}ms interval)`);
  }

  async setSimulatorRunning(matchId, running) {
    const match = await Match.findOneAndUpdate(
      { matchId },
      { $set: { simulatorRunning: Boolean(running) } },
      { returnDocument: 'after' }
    );
    return match;
  }

  stopAll() {
    this.stopped = true;
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}

const matchEngine = new MatchEngine();

module.exports = {
  matchEngine,
  MatchEngine,
  getLeaderboard,
  getMatchState,
  scoreOverPredictions,
  buildDeliveryFromOutcome,
};
