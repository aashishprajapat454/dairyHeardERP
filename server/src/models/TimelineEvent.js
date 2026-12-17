import mongoose from 'mongoose';

const timelineEventSchema = new mongoose.Schema({
    farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    cowId: { type: mongoose.Schema.Types.ObjectId, ref: 'Cow', required: true, index: true },
    eventType: {
        type: String,
        enum: [
            'BIRTH',
            'PURCHASE',
            'STAGE_SHIFT',
            'AI_BREEDING',
            'PREGNANCY_CHECK',
            'DRY_OFF',
            'CALVING',
            'VACCINATION',
            'TREATMENT',
            'NOTE'
        ],
        required: true
    },
    eventDate: { type: Date, default: Date.now, index: true },
    title: { type: String, required: true },
    description: { type: String, default: '' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} }, // e.g., { calfId, bullCode, withdrawalDays }
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

timelineEventSchema.index({ cowId: 1, eventDate: -1 });

export default mongoose.model('TimelineEvent', timelineEventSchema);
