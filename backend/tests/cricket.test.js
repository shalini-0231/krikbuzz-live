const test = require('node:test');
const assert = require('node:assert/strict');
const {
  formatOvers,
  computeRunRate,
  getBucketForRuns,
  scorePrediction,
  computeScorecard,
  isOverLocked,
  buildMatchFacts,
} = require('../src/utils/cricket');
const {
  areNumbersGrounded,
  isClearlyUnanswerable,
  moderateChatMessage,
  answerMatchQuestion,
} = require('../src/services/aiService');
const { DEMO_MATCH_DEF } = require('../src/services/seed');

test('formatOvers counts only legal deliveries', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(1), '0.1');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(14), '2.2');
});

test('computeRunRate handles zero legal balls and rounds to 2 decimals', () => {
  assert.equal(computeRunRate(5, 0), 0);
  assert.equal(computeRunRate(12, 6), 12);
  assert.equal(computeRunRate(10, 9), 6.67);
});

test('getBucketForRuns maps runs accurately', () => {
  assert.equal(getBucketForRuns(0), '0-5');
  assert.equal(getBucketForRuns(5), '0-5');
  assert.equal(getBucketForRuns(6), '6-10');
  assert.equal(getBucketForRuns(10), '6-10');
  assert.equal(getBucketForRuns(11), '11+');
  assert.equal(getBucketForRuns(24), '11+');
});

test('scorePrediction awards 10 exact, 3 adjacent, 0 opposite', () => {
  assert.deepEqual(scorePrediction('0-5', 4), { actualBucket: '0-5', points: 10 });
  assert.deepEqual(scorePrediction('0-5', 7), { actualBucket: '6-10', points: 3 });
  assert.deepEqual(scorePrediction('0-5', 14), { actualBucket: '11+', points: 0 });
  assert.deepEqual(scorePrediction('6-10', 3), { actualBucket: '0-5', points: 3 });
  assert.deepEqual(scorePrediction('6-10', 9), { actualBucket: '6-10', points: 10 });
  assert.deepEqual(scorePrediction('6-10', 12), { actualBucket: '11+', points: 3 });
  assert.deepEqual(scorePrediction('11+', 2), { actualBucket: '0-5', points: 0 });
  assert.deepEqual(scorePrediction('11+', 8), { actualBucket: '6-10', points: 3 });
  assert.deepEqual(scorePrediction('11+', 18), { actualBucket: '11+', points: 10 });
});

test('computeScorecard computes runs, wickets, legal overs, extras, and run rate accurately', () => {
  const match = { ...DEMO_MATCH_DEF, currentCycle: 1, currentInnings: 1, lastSeq: 4 };
  const balls = [
    {
      seq: 1, cycle: 1, innings: 1, over: 1, ballInOver: 1, overLabel: '0.1',
      legalBall: true, batter: 'Rohit Sharma', nonStriker: 'Shubman Gill', bowler: 'Mitchell Starc',
      runsOffBat: 4, extras: 0, extraType: null, totalRuns: 4, isWicket: false, outcomeLabel: '4',
    },
    {
      seq: 2, cycle: 1, innings: 1, over: 1, ballInOver: 2, overLabel: '0.1',
      legalBall: false, batter: 'Shubman Gill', nonStriker: 'Rohit Sharma', bowler: 'Mitchell Starc',
      runsOffBat: 0, extras: 1, extraType: 'wide', totalRuns: 1, isWicket: false, outcomeLabel: 'WD',
    },
    {
      seq: 3, cycle: 1, innings: 1, over: 1, ballInOver: 2, overLabel: '0.2',
      legalBall: true, batter: 'Rohit Sharma', nonStriker: 'Shubman Gill', bowler: 'Mitchell Starc',
      runsOffBat: 6, extras: 0, extraType: null, totalRuns: 6, isWicket: false, outcomeLabel: '6',
    },
    {
      seq: 4, cycle: 1, innings: 1, over: 1, ballInOver: 3, overLabel: '0.3',
      legalBall: true, batter: 'Rohit Sharma', nonStriker: 'Shubman Gill', bowler: 'Mitchell Starc',
      runsOffBat: 0, extras: 0, extraType: null, totalRuns: 0, isWicket: true,
      wicketType: 'bowled', dismissedBatter: 'Rohit Sharma', outcomeLabel: 'W',
    },
  ];

  const sc = computeScorecard(balls, match);
  assert.equal(sc.runs, 11);
  assert.equal(sc.wickets, 1);
  assert.equal(sc.legalBalls, 3);
  assert.equal(sc.overs, '0.3'); // wide did NOT count as a legal ball
  assert.equal(sc.runRate, 22);
  assert.equal(isOverLocked(sc, 1, 1), true); // over 1 started
  assert.equal(isOverLocked(sc, 1, 2), false); // over 2 still open

  const facts = buildMatchFacts(sc, match);
  assert.equal(facts.topScorers[0].name, 'Rohit Sharma');
  assert.equal(facts.topScorers[0].runs, 10);
  assert.equal(facts.topWicketTakers[0].name, 'Mitchell Starc');
  assert.equal(facts.topWicketTakers[0].wickets, 1);
});

test('AI grounding verifier rejects hallucinated numbers', () => {
  const facts = { score: 'IND 11/1', runs: 11, wickets: 1, topScorers: [{ name: 'Rohit Sharma', runs: 10 }] };
  assert.equal(areNumbersGrounded('Rohit Sharma leads with 10 runs as IND are 11/1.', facts), true);
  assert.equal(areNumbersGrounded('Rohit Sharma has scored 74 runs off 32 balls.', facts), false);
});

test('AI refusal guardrail catches unanswerable out-of-match questions', async () => {
  assert.equal(isClearlyUnanswerable('What will the weather be tomorrow?'), true);
  assert.equal(isClearlyUnanswerable('What is Rohit Sharma salary?'), true);
  assert.equal(isClearlyUnanswerable('Who is the top scorer?'), false);

  const facts = {
    title: 'India vs Australia',
    innings1: { batting: [{ name: 'Rohit Sharma', runs: 10, balls: 3, fours: 1, sixes: 1, strikeRate: 333.3, dismissal: 'not out' }], bowling: [], extras: 1, fallOfWickets: [], oversBreakdown: [] },
    innings2: { batting: [], bowling: [], extras: 0, fallOfWickets: [], oversBreakdown: [] },
    topScorers: [{ name: 'Rohit Sharma', team: 'IND', runs: 10, balls: 3, fours: 1, sixes: 1, strikeRate: 333.3 }],
    topWicketTakers: [],
  };

  const refused = await answerMatchQuestion('Will it rain during the second innings?', facts);
  assert.equal(refused.refused, true);
  assert.equal(refused.grounded, true);

  const answered = await answerMatchQuestion('Who is the top scorer?', facts);
  assert.equal(answered.refused, false);
  assert.match(answered.answer, /Rohit Sharma/);
  assert.match(answered.answer, /10/);
});

test('Chat moderation blocks abuse and obfuscated profanity while allowing normal banter', async () => {
  const clean = await moderateChatMessage('What a shot by Kohli! IND looking strong!');
  assert.equal(clean.allowed, true);

  const abusive = await moderateChatMessage('You are an idiot shut up');
  assert.equal(abusive.allowed, false);

  const obfuscated = await moderateChatMessage('go f*ck yourself');
  assert.equal(obfuscated.allowed, false);
});

