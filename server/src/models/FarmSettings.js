import mongoose from 'mongoose';

const farmSettingsSchema = new mongoose.Schema({
    farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, unique: true },
    weaningDays: { type: Number, default: 90 },
    heiferStartDays: { type: Number, default: 180 },       // 6 months: Calf -> Heifer
    breedingReadyDays: { type: Number, default: 420 },     // 14 months: Heifer breeding alert
    gestationDays: { type: Number, default: 283 },         // Expected calving countdown
    dryOffBeforeCalvingDays: { type: Number, default: 60 },
    calfTagPrefix: { type: String, default: 'CALF' }
}, { timestamps: true });

export default mongoose.model('FarmSettings', farmSettingsSchema);
