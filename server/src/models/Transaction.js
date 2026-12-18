import mongoose from 'mongoose';

const transactionSchema = new mongoose.Schema({
    farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    type: { type: String, enum: ['INCOME', 'EXPENSE'], required: true, index: true },
    category: {
        type: String,
        enum: [
            'MILK_SALE',
            'CATTLE_SALE',
            'MANURE_SALE',
            'FEED_FODDER',
            'VET_MEDICINE',
            'LABOR_WAGES',
            'ELECTRICITY_UTILITIES',
            'MAINTENANCE_REPAIR',
            'EQUIPMENT',
            'TRANSPORT',
            'OTHER'
        ],
        required: true
    },
    amount: { type: Number, required: true, min: 0 },
    date: { type: Date, default: Date.now, index: true },
    description: { type: String, default: '' },
    paymentMode: { type: String, enum: ['CASH', 'UPI', 'BANK_TRANSFER', 'CREDIT'], default: 'CASH' },
    partyName: { type: String, default: '' }, // Customer / vendor name
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

transactionSchema.index({ farmId: 1, date: -1 });

export default mongoose.model('Transaction', transactionSchema);
