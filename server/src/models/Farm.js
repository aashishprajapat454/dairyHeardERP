import mongoose from 'mongoose';

const farmMemberSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    role: {
        type: String,
        enum: ['OWNER', 'MANAGER', 'WORKER', 'VET'],
        default: 'WORKER'
    },
    joinedAt: { type: Date, default: Date.now }
}, { _id: false });

const farmSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true },
    location: { type: String, trim: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    members: [farmMemberSchema]
}, { timestamps: true });

export default mongoose.model('Farm', farmSchema);
