import mongoose from 'mongoose';
import Cow from '../models/cow.js';
import TimelineEvent from '../models/TimelineEvent.js';
import FarmSettings from '../models/FarmSettings.js';

// Helper: Generate temporary shed tag like CALF-2026-014
async function generateTempCalfTag(farmId, prefix = 'CALF') {
    const year = new Date().getFullYear();
    const count = await Cow.countDocuments({
        farmId,
        tagNumber: { $regex: `^${prefix}-${year}-` }
    });
    return `${prefix}-${year}-${String(count + 1).padStart(3, '0')}`;
}

// 1. LOG CALVING -> AUTO-CREATE CALF PROFILE(S) + SHIFT HEIFER TO COW
export const recordCalvingEvent = async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { damId } = req.params;
        const { calvingDate, calves, notes } = req.body;
        // calves = [{ sex: 'FEMALE', breed: 'HF Cross', birthWeightKg: 28, name: '' }]

        const mother = await Cow.findOne({ _id: damId, farmId: req.farmId }).session(session);
        if (!mother) {
            throw Object.assign(new Error('Mother cow/heifer not found'), { statusCode: 404 });
        }

        const settings = await FarmSettings.findOne({ farmId: req.farmId }).session(session);
        const wasHeifer = mother.lifeStage === 'HEIFER';
        const cDate = calvingDate ? new Date(calvingDate) : new Date();

        // Update mother: Parity +1, shift HEIFER -> COW, set MILKING
        mother.parity += 1;
        mother.lifeStage = 'COW';
        mother.lactationStatus = 'MILKING';
        mother.reproStatus = 'OPEN';
        mother.lastCalvingDate = cDate;
        mother.expectedCalvingDate = null;
        await mother.save({ session });

        const createdCalves = [];

        for (let i = 0; i < calves.length; i++) {
            const calfInput = calves[i];
            const tempTag = await generateTempCalfTag(req.farmId, settings?.calfTagPrefix || 'CALF');

            const [newCalf] = await Cow.create([{
                farmId: req.farmId,
                tagNumber: calfInput.tagNumber || tempTag,
                name: calfInput.name || '',
                sex: calfInput.sex,
                breed: calfInput.breed || mother.breed,
                dob: cDate,
                origin: 'FARM_BORN',
                damId: mother._id,
                sireInfo: calfInput.sireInfo || '',
                lifeStage: 'CALF',
                lactationStatus: 'NOT_APPLICABLE',
                reproStatus: 'IMMATURE',
                parity: 0
            }], { session });

            createdCalves.push(newCalf);

            // Log BIRTH on Calf's timeline
            await TimelineEvent.create([{
                farmId: req.farmId,
                cowId: newCalf._id,
                eventType: 'BIRTH',
                eventDate: cDate,
                title: `Born on farm (Dam: ${mother.tagNumber})`,
                description: calfInput.birthWeightKg ? `Birth weight: ${calfInput.birthWeightKg} kg` : '',
                metadata: { damId: mother._id, birthWeightKg: calfInput.birthWeightKg },
                createdBy: req.user._id
            }], { session });
        }

        // Log STAGE_SHIFT if mother was a Heifer
        if (wasHeifer) {
            await TimelineEvent.create([{
                farmId: req.farmId,
                cowId: mother._id,
                eventType: 'STAGE_SHIFT',
                eventDate: cDate,
                title: 'Promoted from Heifer to Adult Cow',
                description: 'Automatic transition triggered by first calving.',
                createdBy: req.user._id
            }], { session });
        }

        // Log CALVING on Mother's timeline
        await TimelineEvent.create([{
            farmId: req.farmId,
            cowId: mother._id,
            eventType: 'CALVING',
            eventDate: cDate,
            title: `Calved (${createdCalves.map(c => `${c.sex} - ${c.tagNumber}`).join(', ')})`,
            description: notes || '',
            metadata: { calfIds: createdCalves.map(c => c._id), parity: mother.parity },
            createdBy: req.user._id
        }], { session });

        await session.commitTransaction();
        res.status(201).json({
            success: true,
            message: 'Calving recorded and calf profile(s) generated automatically',
            mother,
            calves: createdCalves
        });
    } catch (err) {
        await session.abortTransaction();
        next(err);
    } finally {
        session.endSession();
    }
};

// 2. ADD PURCHASED ANIMAL -> MANUAL PROFILE CREATION
export const registerPurchasedAnimal = async (req, res, next) => {
    try {
        const {
            tagNumber, name, sex, breed, dob, estimatedAgeMonths,
            lifeStage, lactationStatus, reproStatus, parity,
            purchaseDate, purchasePrice, sellerName
        } = req.body;

        // Back-calculate DOB if only estimated months provided
        let resolvedDob = dob ? new Date(dob) : new Date();
        let isDobEstimated = false;
        if (!dob && estimatedAgeMonths) {
            resolvedDob = new Date();
            resolvedDob.setDate(resolvedDob.getDate() - Math.round(estimatedAgeMonths * 30.4));
            isDobEstimated = true;
        }

        const animal = await Cow.create({
            farmId: req.farmId,
            tagNumber,
            name,
            sex,
            breed,
            dob: resolvedDob,
            isDobEstimated,
            origin: 'PURCHASED',
            lifeStage,
            lactationStatus: lifeStage === 'COW' ? (lactationStatus || 'MILKING') : 'NOT_APPLICABLE',
            reproStatus: reproStatus || (lifeStage === 'CALF' ? 'IMMATURE' : 'OPEN'),
            parity: lifeStage === 'COW' ? (parity || 1) : 0,
            purchaseDetails: {
                purchaseDate: purchaseDate || new Date(),
                purchasePrice,
                sellerName
            }
        });

        await TimelineEvent.create({
            farmId: req.farmId,
            cowId: animal._id,
            eventType: 'PURCHASE',
            eventDate: purchaseDate || new Date(),
            title: `Purchased & added as ${lifeStage}`,
            description: purchasePrice ? `Price: ₹${purchasePrice}${sellerName ? ` from ${sellerName}` : ''}` : '',
            metadata: { purchasePrice, sellerName },
            createdBy: req.user._id
        });

        res.status(201).json({ success: true, animal });
    } catch (err) {
        next(err);
    }
};

// 3. GET INDIVIDUAL COW PROFILE + UNIFIED TIMELINE
export const getCowProfile = async (req, res, next) => {
    try {
        const cow = await Cow.findOne({ _id: req.params.id, farmId: req.farmId })
            .populate('damId', 'tagNumber name breed');
        if (!cow) return res.status(404).json({ success: false, message: 'Animal not found' });

        const [offspring, timeline] = await Promise.all([
            Cow.find({ damId: cow._id, farmId: req.farmId }).select('tagNumber name sex dob lifeStage status'),
            TimelineEvent.find({ cowId: cow._id, farmId: req.farmId }).sort({ eventDate: -1 }).limit(100)
        ]);

        res.json({ success: true, cow, offspring, timeline });
    } catch (err) {
        next(err);
    }
};
export const updateCow = async (req, res, next) => {
    try {
        const allowedFields = [
            'tagNumber', 'name', 'breed', 'dob', 'isDobEstimated',
            'photoUrl', 'sireInfo', 'status', 'lactationStatus', 'reproStatus'
        ];
        const updates = {};
        for (const key of allowedFields) {
            if (req.body[key] !== undefined) updates[key] = req.body[key];
        }

        const cow = await Cow.findOneAndUpdate(
            { _id: req.params.id, farmId: req.farmId },
            { $set: updates },
            { new: true, runValidators: true }
        );

        if (!cow) {
            return res.status(404).json({ success: false, message: 'Animal not found' });
        }

        res.json({ success: true, cow });
    } catch (err) {
        next(err);
    }
};

// HARD DELETE COW (use only for mistaken entries; prefer PUT status: "SOLD" for real history)
export const deleteCow = async (req, res, next) => {
    try {
        const cow = await Cow.findOneAndDelete({ _id: req.params.id, farmId: req.farmId });
        if (!cow) {
            return res.status(404).json({ success: false, message: 'Animal not found' });
        }
        await TimelineEvent.deleteMany({ cowId: cow._id, farmId: req.farmId });
        res.json({ success: true, message: `Deleted ${cow.tagNumber}` });
    } catch (err) {
        next(err);
    }
};