import mongoose from 'mongoose';

const milkQualityLogSchema = new mongoose.Schema({
    farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    cowId: { type: mongoose.Schema.Types.ObjectId, ref: 'Cow', default: null }, // null = Bulk Tank test
    dateKey: { type: String, required: true, index: true },
    session: { type: String, enum: ['AM', 'PM'], required: true },
    fatPercent: { type: Number, required: true, min: 0, max: 15 },
    snfPercent: { type: Number, required: true, min: 0, max: 15 },
    clr: { type: Number, default: null }, // Corrected Lactometer Reading
    ratePerLiter: { type: Number, default: 0 },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

milkQualityLogSchema.index({ farmId: 1, dateKey: -1, session: 1 });

export default mongoose.model('MilkQualityLog', milkQualityLogSchema);
