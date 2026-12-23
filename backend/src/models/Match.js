const mongoose = require('mongoose');

const teamSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    color: { type: String, default: '#16c784' },
    batters: [{ type: String }],
    bowlers: [{ type: String }],
  },
  { _id: false }
);

const inningsSummarySchema = new mongoose.Schema(
  {
    cycle: { type: Number, required: true },
    innings: { type: Number, required: true },
    battingTeam: { type: String, required: true },
    runs: { type: Number, required: true },
    wickets: { type: Number, required: true },
    overs: { type: String, required: true },
    highlights: [{ type: String }],
    source: { type: String, default: 'deterministic' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    subtitle: { type: String, default: '' },
    venue: { type: String, default: '' },
    format: { type: String, default: 'T6' },
    oversPerInnings: { type: Number, default: 6 },
    status: {
      type: String,
      enum: ['live', 'innings_break', 'completed'],
      default: 'live',
    },
    statusText: { type: String, default: '' },
    toss: { type: String, default: '' },
    teams: {
      teamA: { type: teamSchema, required: true },
      teamB: { type: teamSchema, required: true },
    },
    currentCycle: { type: Number, default: 1 },
    currentInnings: { type: Number, default: 1 },
    // Strictly monotonically increasing sequence number across the match's entire lifetime
    lastSeq: { type: Number, default: 0 },
    target: { type: Number, default: null },
    winner: { type: String, default: null },
    simulatorRunning: { type: Boolean, default: true },
    inningsSummaries: [inningsSummarySchema],
  },
  { timestamps: true }
);

module.exports = mongoose.models.Match || mongoose.model('Match', matchSchema);

