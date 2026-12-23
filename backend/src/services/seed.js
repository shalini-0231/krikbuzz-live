const bcrypt = require('bcryptjs');
const config = require('../config/env');
const User = require('../models/User');
const Match = require('../models/Match');

const DEMO_MATCH_DEF = {
  matchId: 'demo',
  title: 'India vs Australia',
  subtitle: 'Krikbuzz Live Demo · T6 Thriller',
  venue: 'Wankhede Stadium, Mumbai',
  format: 'T6',
  oversPerInnings: config.oversPerInnings,
  status: 'live',
  statusText: 'IND won the toss and opted to bat',
  toss: 'IND won the toss and opted to bat',
  currentCycle: 1,
  currentInnings: 1,
  lastSeq: 0,
  target: null,
  winner: null,
  simulatorRunning: true,
  teams: {
    teamA: {
      code: 'IND',
      name: 'India',
      color: '#2563eb',
      batters: [
        'Rohit Sharma',
        'Shubman Gill',
        'Virat Kohli',
        'Suryakumar Yadav',
        'Hardik Pandya',
        'Ravindra Jadeja',
        'Rishabh Pant',
        'Jasprit Bumrah',
        'Arshdeep Singh',
        'Kuldeep Yadav',
        'Mohammed Siraj',
      ],
      bowlers: [
        'Jasprit Bumrah',
        'Arshdeep Singh',
        'Hardik Pandya',
        'Kuldeep Yadav',
        'Ravindra Jadeja',
        'Mohammed Siraj',
      ],
    },
    teamB: {
      code: 'AUS',
      name: 'Australia',
      color: '#eab308',
      batters: [
        'Travis Head',
        'David Warner',
        'Mitchell Marsh',
        'Glenn Maxwell',
        'Steve Smith',
        'Marcus Stoinis',
        'Josh Inglis',
        'Pat Cummins',
        'Mitchell Starc',
        'Adam Zampa',
        'Josh Hazlewood',
      ],
      bowlers: [
        'Mitchell Starc',
        'Pat Cummins',
        'Josh Hazlewood',
        'Adam Zampa',
        'Glenn Maxwell',
        'Marcus Stoinis',
      ],
    },
  },
};

async function seedAdmin() {
  const email = config.adminEmail.toLowerCase().trim();
  const existing = await User.findOne({ email });
  if (existing) {
    if (existing.role !== 'admin') {
      existing.role = 'admin';
      await existing.save();
    }
    return existing;
  }

  const passwordHash = await bcrypt.hash(config.adminPassword, 10);
  const admin = await User.create({
    email,
    passwordHash,
    name: config.adminName,
    role: 'admin',
  });
  return admin;
}

async function seedDemoMatch() {
  let match = await Match.findOne({ matchId: 'demo' });
  if (!match) {
    match = await Match.create(DEMO_MATCH_DEF);
  }
  return match;
}

async function seedAll() {
  await seedAdmin();
  await seedDemoMatch();
}

module.exports = { DEMO_MATCH_DEF, seedAdmin, seedDemoMatch, seedAll };

