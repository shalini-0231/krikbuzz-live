const mongoose = require('mongoose');

const chatMessageSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    userRole: { type: String, enum: ['fan', 'admin'], default: 'fan' },
    text: { type: String, required: true, maxlength: 300 },
  },
  { timestamps: true }
);

chatMessageSchema.index({ matchId: 1, createdAt: -1 });

chatMessageSchema.methods.toEventJSON = function toEventJSON() {
  return {
    type: 'chat',
    id: this._id.toString(),
    matchId: this.matchId,
    userId: this.userId.toString(),
    userName: this.userName,
    userRole: this.userRole,
    text: this.text,
    createdAt: this.createdAt ? this.createdAt.toISOString() : new Date().toISOString(),
  };
};

module.exports = mongoose.models.ChatMessage || mongoose.model('ChatMessage', chatMessageSchema);

