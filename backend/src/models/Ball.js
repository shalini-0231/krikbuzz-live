const mongoose = require('mongoose');

const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    cycle: { type: Number, required: true, default: 1 },
    seq: { type: Number, required: true },
    innings: { type: Number, required: true, enum: [1, 2] },
    // 1-indexed over (e.g. over 1 = legal balls 1..6)
    over: { type: Number, required: true },
    // 1..6 for legal balls (or current delivery number within the over for extras)
    ballInOver: { type: Number, required: true },
    // Display notation like "0.1", "0.2", ..., "1.0"
    overLabel: { type: String, required: true },
    legalBall: { type: Boolean, required: true, default: true },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    batter: { type: String, required: true },
    nonStriker: { type: String, required: true },
    bowler: { type: String, required: true },
    runsOffBat: { type: Number, required: true, default: 0 },
    extras: { type: Number, required: true, default: 0 },
    extraType: { type: String, enum: [null, 'wide', 'noball', 'bye', 'legbye'], default: null },
    totalRuns: { type: Number, required: true, default: 0 },
    isWicket: { type: Boolean, required: true, default: false },
    wicketType: { type: String, default: null },
    dismissedBatter: { type: String, default: null },
    outcomeLabel: { type: String, required: true },
    commentary: { type: String, default: '' },
    commentarySource: { type: String, default: 'pending' },
    inningsEnded: { type: Boolean, default: false },
    matchEnded: { type: Boolean, default: false },
  },
  { timestamps: true }
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, seq: 1 });

ballSchema.methods.toEventJSON = function toEventJSON() {
  return {
    type: 'ball',
    id: this._id.toString(),
    matchId: this.matchId,
    cycle: this.cycle,
    seq: this.seq,
    innings: this.innings,
    over: this.over,
    ballInOver: this.ballInOver,
    overLabel: this.overLabel,
    legalBall: this.legalBall,
    battingTeam: this.battingTeam,
    bowlingTeam: this.bowlingTeam,
    batter: this.batter,
    nonStriker: this.nonStriker,
    bowler: this.bowler,
    runsOffBat: this.runsOffBat,
    extras: this.extras,
    extraType: this.extraType,
    totalRuns: this.totalRuns,
    isWicket: this.isWicket,
    wicketType: this.wicketType,
    dismissedBatter: this.dismissedBatter,
    outcomeLabel: this.outcomeLabel,
    commentary: this.commentary,
    commentarySource: this.commentarySource,
    inningsEnded: this.inningsEnded,
    matchEnded: this.matchEnded,
    timestamp: this.createdAt ? this.createdAt.toISOString() : new Date().toISOString(),
  };
};

module.exports = mongoose.models.Ball || mongoose.model('Ball', ballSchema);

