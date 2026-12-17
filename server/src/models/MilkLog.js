import mongoose from 'mongoose';

const milkLogSchema = new mongoose.Schema({
  farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
  cowId: { type: mongoose.Schema.Types.ObjectId, ref: 'Cow', default: null, index: true },
  entryMode: {
    type: String,
    enum: ['INDIVIDUAL', 'BULK_TOTAL'],
    default: 'INDIVIDUAL'
  },
  dateKey: { type: String, required: true, index: true }, // "YYYY-MM-DD"
  session: { type: String, enum: ['AM', 'PM'], required: true },
  liters: { type: Number, required: true, min: 0 },
  milkingCowCount: { type: Number, default: null }, // Optional: how many cows contributed to the bulk total
  isDiscarded: { type: Boolean, default: false },
  notes: { type: String, default: '' },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

// Unique per farm + date + session + cowId (when cowId is null, prevents duplicate BULK_TOTAL for same session)
milkLogSchema.index({ farmId: 1, dateKey: 1, session: 1, cowId: 1 }, { unique: true });

export default mongoose.model('MilkLog', milkLogSchema);
