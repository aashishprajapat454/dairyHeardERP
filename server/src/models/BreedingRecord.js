import mongoose from 'mongoose';

const breedingRecordSchema = new mongoose.Schema({
    farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    cowId: { type: mongoose.Schema.Types.ObjectId, ref: 'Cow', required: true, index: true },
    serviceType: { type: String, enum: ['AI', 'NATURAL'], default: 'AI' },
    serviceDate: { type: Date, required: true },
    sireInfo: { type: String, required: true, trim: true }, // Bull name / straw batch code
    sireBreed: { type: String, trim: true },
    technicianName: { type: String, trim: true },

    // Auto-calculated milestone dates
    heatCheckDate: { type: Date },       // +21 days from serviceDate
    pdDueDate: { type: Date },           // +45 to 60 days from serviceDate

    // Pregnancy Diagnosis (PD) Result
    pdStatus: {
        type: String,
        enum: ['PENDING', 'PREGNANT', 'NOT_PREGNANT'],
        default: 'PENDING'
    },
    pdDate: { type: Date },
    expectedCalvingDate: { type: Date }, // +283 days from serviceDate
    expectedDryOffDate: { type: Date },  // expectedCalvingDate - 60 days

    notes: { type: String, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

breedingRecordSchema.index({ cowId: 1, serviceDate: -1 });

export default mongoose.model('BreedingRecord', breedingRecordSchema);
