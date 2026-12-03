import mongoose from 'mongoose';

const chatSchema = new mongoose.Schema(
  {
    game: { type: mongoose.Schema.Types.ObjectId, ref: 'Game', required: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, maxlength: 200 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Oldest-first list of the latest `limit` messages of a game.
chatSchema.statics.recent = async function recent(gameId, limit = 50) {
  const rows = await this.find({ game: gameId }).sort({ createdAt: -1 }).limit(limit).lean();
  return rows.reverse();
};

export const Chat = mongoose.models.Chat || mongoose.model('Chat', chatSchema);
