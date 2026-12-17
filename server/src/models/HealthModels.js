import mongoose from 'mongoose';

// 1. Shed Medical Kit Inventory
const medicineSchema = new mongoose.Schema({
    farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    name: { type: String, required: true, trim: true }, // e.g., "Oxytetracycline", "Albendazole"
    category: {
        type: String,
        enum: ['ANTIBIOTIC', 'DEWORMER', 'VACCINE', 'PAINKILLER', 'VITAMIN_MINERAL', 'TOPICAL', 'OTHER'],
        default: 'OTHER'
    },
    unit: { type: String, enum: ['ML', 'BOLUS', 'TABLET', 'DOSE', 'GRAM', 'BOTTLE'], default: 'ML' },
    stockQty: { type: Number, default: 0, min: 0 },
    lowStockThreshold: { type: Number, default: 10 },
    expiryDate: { type: Date, default: null },
    defaultWithdrawalDays: { type: Number, default: 0 }, // Default milk discard period
    isPregnancySafe: { type: Boolean, default: true },
    notes: { type: String, default: '' }
}, { timestamps: true });

// 2. Treatment & Illness Log (Individual Cow)
const healthLogSchema = new mongoose.Schema({
    farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    cowId: { type: mongoose.Schema.Types.ObjectId, ref: 'Cow', required: true, index: true },
    recordType: {
        type: String,
        enum: ['TREATMENT', 'VACCINATION', 'DEWORMING', 'CHECKUP'],
        required: true
    },
    date: { type: Date, default: Date.now, index: true },
    diagnosisOrName: { type: String, required: true, trim: true }, // e.g., "Mastitis", "FMD Vaccine"
    medicineId: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine', default: null },
    medicineName: { type: String, default: '' },
    dosageUsed: { type: Number, default: 0 },
    withdrawalDays: { type: Number, default: 0 },
    withdrawalUntil: { type: Date, default: null },
    nextDueDate: { type: Date, default: null }, // For booster vaccines / next deworming
    vetName: { type: String, default: '' },
    cost: { type: Number, default: 0 },
    notes: { type: String, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

healthLogSchema.index({ farmId: 1, date: -1 });
healthLogSchema.index({ farmId: 1, nextDueDate: 1 });

export const Medicine = mongoose.model('Medicine', medicineSchema);
export const HealthLog = mongoose.model('HealthLog', healthLogSchema);
