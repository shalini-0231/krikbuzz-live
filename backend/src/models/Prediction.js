const mongoose = require('mongoose');

const predictionSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    cycle: { type: Number, required: true, default: 1 },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    innings: { type: Number, required: true, enum: [1, 2] },
    over: { type: Number, required: true, min: 1 },
    bucket: { type: String, required: true, enum: ['0-5', '6-10', '11+'] },
    scored: { type: Boolean, default: false },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, default: null },
    points: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Strictly enforce one prediction per fan per over per match cycle at the DB level
predictionSchema.index(
  { matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 },
  { unique: true }
);

module.exports = mongoose.models.Prediction || mongoose.model('Prediction', predictionSchema);

