const express = require('express');
const config = require('../config/env');
const Match = require('../models/Match');
const Ball = require('../models/Ball');
const Prediction = require('../models/Prediction');
const ChatMessage = require('../models/ChatMessage');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { createSlidingWindowRateLimiter } = require('../middleware/rateLimit');
const {
  PREDICTION_BUCKETS,
  computeScorecard,
  isOverLocked,
  buildMatchFacts,
} = require('../utils/cricket');
const {
  moderateChatMessage,
  answerMatchQuestion,
} = require('../services/aiService');
const {
  matchEngine,
  getLeaderboard,
  getMatchState,
} = require('../services/matchEngine');
const { wsHub } = require('../services/wsHub');

const router = express.Router();

const chatRateLimiter = createSlidingWindowRateLimiter({
  max: config.chatRateLimitMax,
  windowMs: config.chatRateLimitWindowMs,
  keyFn: (req) => `${req.params.id}:${req.user?.id || req.ip}`,
});

// GET /api/matches
router.get('/', async (req, res) => {
  const matches = await Match.find().sort({ matchId: 1 }).lean();
  const summaries = [];

  for (const match of matches) {
    const balls = await Ball.find({ matchId: match.matchId, cycle: match.currentCycle })
      .sort({ seq: 1 })
      .lean();
    const scorecard = computeScorecard(balls, match);
    summaries.push({
      id: match.matchId,
      matchId: match.matchId,
      title: match.title,
      subtitle: match.subtitle,
      venue: match.venue,
      format: match.format,
      toss: match.toss,
      status: match.status,
      statusText: match.statusText,
      oversPerInnings: match.oversPerInnings,
      simulatorRunning: match.simulatorRunning,
      teams: match.teams,
      currentCycle: match.currentCycle,
      currentInnings: match.currentInnings,
      lastSeq: match.lastSeq,
      target: match.target,
      winner: match.winner,
      inningsSummaries: (match.inningsSummaries || []).filter(
        (s) => s.cycle === match.currentCycle
      ),
      scorecard,
      viewers: wsHub.getClientCount(match.matchId),
    });
  }

  return res.json({ matches: summaries });
});

// GET /api/matches/:id
router.get('/:id', async (req, res) => {
  const state = await getMatchState(req.params.id);
  if (!state) {
    return res.status(404).json({ error: 'Match not found' });
  }
  const { match, scorecard } = state;
  return res.json({
    match: {
      id: match.matchId,
      matchId: match.matchId,
      title: match.title,
      subtitle: match.subtitle,
      venue: match.venue,
      format: match.format,
      toss: match.toss,
      status: match.status,
      statusText: match.statusText,
      oversPerInnings: match.oversPerInnings,
      simulatorRunning: match.simulatorRunning,
      teams: match.teams,
      currentCycle: match.currentCycle,
      currentInnings: match.currentInnings,
      lastSeq: match.lastSeq,
      target: match.target,
      winner: match.winner,
      inningsSummaries: (match.inningsSummaries || []).filter(
        (s) => s.cycle === match.currentCycle
      ),
      viewers: wsHub.getClientCount(match.matchId),
    },
    scorecard,
  });
});

// GET /api/matches/:id/balls?since=<seq>
router.get('/:id/balls', async (req, res) => {
  const matchId = req.params.id;
  const match = await Match.findOne({ matchId }).lean();
  if (!match) {
    return res.status(404).json({ error: 'Match not found' });
  }

  const rawSince = req.query.since;
  const since =
    rawSince !== undefined && rawSince !== '' && !Number.isNaN(Number(rawSince))
      ? Math.max(0, Math.floor(Number(rawSince)))
      : 0;

  const balls = await Ball.find({ matchId, seq: { $gt: since } })
    .sort({ seq: 1 })
    .limit(500)
    .lean();

  const formatted = balls.map((ball) => ({
    type: 'ball',
    id: ball._id.toString(),
    matchId: ball.matchId,
    cycle: ball.cycle,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    overLabel: ball.overLabel,
    legalBall: ball.legalBall,
    battingTeam: ball.battingTeam,
    bowlingTeam: ball.bowlingTeam,
    batter: ball.batter,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    outcomeLabel: ball.outcomeLabel,
    commentary: ball.commentary,
    commentarySource: ball.commentarySource,
    inningsEnded: ball.inningsEnded,
    matchEnded: ball.matchEnded,
    timestamp: ball.createdAt ? new Date(ball.createdAt).toISOString() : new Date().toISOString(),
  }));

  return res.json({ balls: formatted });
});

// GET /api/matches/:id/predictions/me
router.get('/:id/predictions/me', requireAuth, async (req, res) => {
  const match = await Match.findOne({ matchId: req.params.id }).lean();
  if (!match) {
    return res.status(404).json({ error: 'Match not found' });
  }

  const predictions = await Prediction.find({
    matchId: match.matchId,
    cycle: match.currentCycle,
    userId: req.user.id,
  })
    .sort({ innings: 1, over: 1 })
    .lean();

  return res.json({
    predictions: predictions.map((p) => ({
      id: p._id.toString(),
      innings: p.innings,
      over: p.over,
      bucket: p.bucket,
      scored: p.scored,
      actualRuns: p.actualRuns,
      actualBucket: p.actualBucket,
      points: p.points,
      createdAt: p.createdAt,
    })),
  });
});

// POST /api/matches/:id/predictions { innings, over, bucket }
router.post('/:id/predictions', requireAuth, async (req, res) => {
  const matchId = req.params.id;
  const { innings, over, bucket } = req.body || {};

  const parsedInnings = Number(innings);
  const parsedOver = Number(over);
  const cleanBucket = String(bucket || '').trim();

  if (![1, 2].includes(parsedInnings)) {
    return res.status(400).json({ error: 'innings must be 1 or 2' });
  }
  if (!Number.isInteger(parsedOver) || parsedOver < 1) {
    return res.status(400).json({ error: 'over must be a positive integer' });
  }
  if (!PREDICTION_BUCKETS.includes(cleanBucket)) {
    return res.status(400).json({
      error: `bucket must be one of: ${PREDICTION_BUCKETS.join(', ')}`,
    });
  }

  const state = await getMatchState(matchId);
  if (!state) {
    return res.status(404).json({ error: 'Match not found' });
  }
  const { match, scorecard } = state;

  if (parsedOver > match.oversPerInnings) {
    return res.status(400).json({
      error: `over must be between 1 and ${match.oversPerInnings}`,
    });
  }

  if (isOverLocked(scorecard, parsedInnings, parsedOver)) {
    return res.status(409).json({
      error: `Predictions for innings ${parsedInnings}, over ${parsedOver} are locked because that over has already started`,
    });
  }

  try {
    const prediction = await Prediction.create({
      matchId,
      cycle: match.currentCycle,
      userId: req.user.id,
      userName: req.user.name,
      innings: parsedInnings,
      over: parsedOver,
      bucket: cleanBucket,
    });

    return res.status(201).json({
      prediction: {
        id: prediction._id.toString(),
        matchId: prediction.matchId,
        cycle: prediction.cycle,
        innings: prediction.innings,
        over: prediction.over,
        bucket: prediction.bucket,
        scored: prediction.scored,
        points: prediction.points,
        createdAt: prediction.createdAt,
      },
    });
  } catch (err) {
    if (err && err.code === 11000) {
      return res.status(409).json({
        error: `You have already submitted a prediction for innings ${parsedInnings}, over ${parsedOver}`,
      });
    }
    throw err;
  }
});

// GET /api/matches/:id/leaderboard
router.get('/:id/leaderboard', async (req, res) => {
  const match = await Match.findOne({ matchId: req.params.id }).lean();
  if (!match) {
    return res.status(404).json({ error: 'Match not found' });
  }

  const leaderboard = await getLeaderboard(match.matchId, match.currentCycle);
  return res.json({ leaderboard, cycle: match.currentCycle });
});

// GET /api/matches/:id/chat
router.get('/:id/chat', async (req, res) => {
  const match = await Match.findOne({ matchId: req.params.id }).lean();
  if (!match) {
    return res.status(404).json({ error: 'Match not found' });
  }

  const docs = await ChatMessage.find({ matchId: match.matchId })
    .sort({ createdAt: -1 })
    .limit(60)
    .lean();

  const messages = docs.reverse().map((m) => ({
    type: 'chat',
    id: m._id.toString(),
    matchId: m.matchId,
    userId: m.userId.toString(),
    userName: m.userName,
    userRole: m.userRole,
    text: m.text,
    createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : new Date().toISOString(),
  }));

  return res.json({ messages });
});

// POST /api/matches/:id/chat { text }
router.post('/:id/chat', requireAuth, async (req, res, next) => {
  const match = await Match.findOne({ matchId: req.params.id }).lean();
  if (!match) {
    return res.status(404).json({ error: 'Match not found' });
  }

  const rawText = String(req.body?.text || '').trim();
  if (!rawText) {
    return res.status(400).json({ error: 'Message text cannot be empty' });
  }
  if (rawText.length > 300) {
    return res.status(400).json({ error: 'Message must be 300 characters or fewer' });
  }

  // M5: Run moderation before consuming the user's 5-per-10s delivery quota
  const mod = await moderateChatMessage(rawText);
  if (!mod.allowed) {
    return res.status(422).json({
      error: mod.reason || 'Message blocked by moderation',
      moderated: true,
      source: mod.source,
    });
  }

  // M5: Rate limit clean messages (5 messages per 10 seconds -> HTTP 429)
  return chatRateLimiter(req, res, async (err) => {
    if (err) return next(err);
    try {
      const msg = await ChatMessage.create({
        matchId: match.matchId,
        userId: req.user.id,
        userName: req.user.name,
        userRole: req.user.role,
        text: rawText,
      });

      const payload = msg.toEventJSON();
      wsHub.broadcast(match.matchId, payload);

      return res.status(201).json({ message: payload });
    } catch (createErr) {
      return next(createErr);
    }
  });
});

// POST /api/matches/:id/ask { question }
router.post('/:id/ask', async (req, res) => {
  const question = String(req.body?.question || '').trim();
  if (!question) {
    return res.status(400).json({ error: 'question is required' });
  }

  const state = await getMatchState(req.params.id);
  if (!state) {
    return res.status(404).json({ error: 'Match not found' });
  }

  const facts = buildMatchFacts(state.scorecard, state.match);
  const result = await answerMatchQuestion(question, facts);

  return res.json({
    answer: result.answer,
    grounded: result.grounded,
    refused: result.refused,
    source: result.source,
  });
});

// POST /api/matches/:id/simulate (admin only)
router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
  const matchId = req.params.id;
  const { outcome, action } = req.body || {};

  const exists = await Match.findOne({ matchId }).lean();
  if (!exists) {
    return res.status(404).json({ error: 'Match not found' });
  }

  if (action === 'pause') {
    const updated = await matchEngine.setSimulatorRunning(matchId, false);
    return res.json({ ok: true, simulatorRunning: updated.simulatorRunning });
  }
  if (action === 'resume') {
    const updated = await matchEngine.setSimulatorRunning(matchId, true);
    return res.json({ ok: true, simulatorRunning: updated.simulatorRunning });
  }
  if (action === 'reset') {
    const reset = await matchEngine.resetCycle(matchId);
    return res.json({ ok: true, ...reset });
  }

  const result = await matchEngine.deliverNextBall(matchId, { outcome });
  return res.status(201).json(result);
});

module.exports = router;
