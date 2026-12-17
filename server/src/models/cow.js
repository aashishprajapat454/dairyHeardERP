import mongoose from 'mongoose';

const cowSchema = new mongoose.Schema({
    farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    tagNumber: { type: String, required: true, trim: true }, // Permanent or temp CALF-YYYY-NNN
    name: { type: String, trim: true },
    sex: { type: String, enum: ['FEMALE', 'MALE'], required: true },
    breed: { type: String, required: true, trim: true },
    dob: { type: Date, required: true },
    isDobEstimated: { type: Boolean, default: false },
    photoUrl: { type: String, default: '' },

    // Origin & Lineage
    origin: { type: String, enum: ['FARM_BORN', 'PURCHASED'], required: true },
    damId: { type: mongoose.Schema.Types.ObjectId, ref: 'Cow', default: null },
    sireInfo: { type: String, default: '' }, // Bull ID / Straw code
    purchaseDetails: {
        purchaseDate: Date,
        purchasePrice: Number,
        sellerName: String
    },

    // Lifecycle & Production State
    lifeStage: {
        type: String,
        enum: ['CALF', 'HEIFER', 'COW', 'BULL_YOUNGSTOCK'],
        required: true,
        index: true
    },
    status: {
        type: String,
        enum: ['ACTIVE', 'SOLD', 'DECEASED'],
        default: 'ACTIVE',
        index: true
    },
    lactationStatus: {
        type: String,
        enum: ['NOT_APPLICABLE', 'MILKING', 'DRY'],
        default: 'NOT_APPLICABLE'
    },
    reproStatus: {
        type: String,
        enum: ['IMMATURE', 'OPEN', 'INSEMINATED', 'PREGNANT'],
        default: 'IMMATURE'
    },
    parity: { type: Number, default: 0 }, // 0 = Calf/Heifer, 1+ = Cow
    lastCalvingDate: { type: Date, default: null },
    expectedCalvingDate: { type: Date, default: null },
    activeWithdrawalUntil: { type: Date, default: null } // Medicine milk-discard alert
}, {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

// Compound index: tagNumber unique per farm
cowSchema.index({ farmId: 1, tagNumber: 1 }, { unique: true });

// Virtual: Live exact age in days
cowSchema.virtual('ageInDays').get(function () {
    if (!this.dob) return 0;
    return Math.max(0, Math.floor((Date.now() - new Date(this.dob).getTime()) / (1000 * 60 * 60 * 24)));
});

// Virtual: Human-readable age string
cowSchema.virtual('ageLabel').get(function () {
    const days = this.ageInDays;
    const years = Math.floor(days / 365);
    const months = Math.floor((days % 365) / 30);
    const remDays = days % 30;
    return years > 0 ? `${years}y ${months}m (${days}d)` : `${months}m ${remDays}d (${days}d)`;
});

export default mongoose.models.Cow || mongoose.model('Cow', cowSchema);