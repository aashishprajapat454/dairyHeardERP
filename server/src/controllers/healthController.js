import mongoose from 'mongoose';
import { Medicine, HealthLog } from '../models/HealthModels.js';
import Cow from '../models/cow.js';
import TimelineEvent from '../models/TimelineEvent.js';

const addDays = (date, days) => {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
};

// 1. ADD MEDICINE TO SHED MEDICAL KIT
export const addMedicine = async (req, res, next) => {
    try {
        const medicine = await Medicine.create({
            ...req.body,
            farmId: req.farmId
        });
        res.status(201).json({ success: true, medicine });
    } catch (err) {
        next(err);
    }
};

// 2. GET MEDICAL KIT INVENTORY (WITH LOW-STOCK & EXPIRY FLAGS)
export const getMedicalKit = async (req, res, next) => {
    try {
        const items = await Medicine.find({ farmId: req.farmId }).sort({ name: 1 });
        const now = new Date();

        const inventory = items.map((item) => ({
            ...item.toObject(),
            isLowStock: item.stockQty <= item.lowStockThreshold,
            isExpired: item.expiryDate ? new Date(item.expiryDate) < now : false
        }));

        res.json({ success: true, count: inventory.length, inventory });
    } catch (err) {
        next(err);
    }
};

// 3. RECORD INDIVIDUAL TREATMENT / CHECKUP (AUTO-DEDUCTS STOCK + SETS MILK WITHDRAWAL)
export const recordHealthEvent = async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const {
            cowId, recordType, date, diagnosisOrName,
            medicineId, medicineName, dosageUsed,
            withdrawalDays, nextDueDate, vetName, cost, notes
        } = req.body;

        const cow = await Cow.findOne({ _id: cowId, farmId: req.farmId }).session(session);
        if (!cow) {
            throw Object.assign(new Error('Animal not found'), { statusCode: 404 });
        }

        const eventDate = date ? new Date(date) : new Date();
        let resolvedMedicineName = medicineName || '';
        let resolvedWithdrawalDays = Number(withdrawalDays) || 0;
        let pregnancyWarning = null;

        // Atomic stock deduction if using a medicine from the Shed Medical Kit
        if (medicineId) {
            const med = await Medicine.findOne({ _id: medicineId, farmId: req.farmId }).session(session);
            if (!med) {
                throw Object.assign(new Error('Medicine not found in Medical Kit'), { statusCode: 404 });
            }

            if (cow.reproStatus === 'PREGNANT' && !med.isPregnancySafe) {
                pregnancyWarning = `Warning: ${med.name} is marked NOT pregnancy-safe.`;
            }

            const qtyToDeduct = Number(dosageUsed) || 0;
            if (qtyToDeduct > 0) {
                const updatedMed = await Medicine.findOneAndUpdate(
                    { _id: medicineId, farmId: req.farmId, stockQty: { $gte: qtyToDeduct } },
                    { $inc: { stockQty: -qtyToDeduct } },
                    { new: true, session }
                );
                if (!updatedMed) {
                    throw Object.assign(new Error(`Insufficient stock for ${med.name}`), { statusCode: 400 });
                }
            }

            resolvedMedicineName = med.name;
            if (!withdrawalDays && med.defaultWithdrawalDays > 0) {
                resolvedWithdrawalDays = med.defaultWithdrawalDays;
            }
        }

        // Calculate milk withdrawal lock date
        let withdrawalUntil = null;
        if (resolvedWithdrawalDays > 0) {
            withdrawalUntil = addDays(eventDate, resolvedWithdrawalDays);
            if (!cow.activeWithdrawalUntil || withdrawalUntil > cow.activeWithdrawalUntil) {
                cow.activeWithdrawalUntil = withdrawalUntil;
                await cow.save({ session });
            }
        }

        const [healthLog] = await HealthLog.create([{
            farmId: req.farmId,
            cowId: cow._id,
            recordType: recordType || 'TREATMENT',
            date: eventDate,
            diagnosisOrName,
            medicineId: medicineId || null,
            medicineName: resolvedMedicineName,
            dosageUsed: Number(dosageUsed) || 0,
            withdrawalDays: resolvedWithdrawalDays,
            withdrawalUntil,
            nextDueDate: nextDueDate ? new Date(nextDueDate) : null,
            vetName: vetName || '',
            cost: Number(cost) || 0,
            notes: notes || '',
            createdBy: req.user._id
        }], { session });

        // Push summary to unified Cow Timeline
        await TimelineEvent.create([{
            farmId: req.farmId,
            cowId: cow._id,
            eventType: recordType === 'VACCINATION' ? 'VACCINATION' : 'TREATMENT',
            eventDate,
            title: `${recordType || 'TREATMENT'}: ${diagnosisOrName}`,
            description: [
                resolvedMedicineName && `Medicine: ${resolvedMedicineName} (${dosageUsed || 0})`,
                withdrawalUntil && `Milk withdrawal until: ${withdrawalUntil.toDateString()}`,
                nextDueDate && `Next due: ${new Date(nextDueDate).toDateString()}`
            ].filter(Boolean).join(' | '),
            metadata: { healthLogId: healthLog._id, cost, withdrawalUntil },
            createdBy: req.user._id
        }], { session });

        await session.commitTransaction();
        res.status(201).json({
            success: true,
            healthLog,
            activeWithdrawalUntil: cow.activeWithdrawalUntil,
            ...(pregnancyWarning && { pregnancyWarning })
        });
    } catch (err) {
        await session.abortTransaction();
        next(err);
    } finally {
        session.endSession();
    }
};

// 4. BULK HERD VACCINATION / DEWORMING CAMPAIGN
export const recordBulkCampaign = async (req, res, next) => {
    try {
        const { cowIds, recordType, campaignName, date, nextDueDate, vetName, totalCost, notes } = req.body;
        // If cowIds is omitted, applies to ALL ACTIVE animals on the farm
        const eventDate = date ? new Date(date) : new Date();

        const targetCows = Array.isArray(cowIds) && cowIds.length > 0
            ? await Cow.find({ _id: { $in: cowIds }, farmId: req.farmId, status: 'ACTIVE' }).select('_id tagNumber')
            : await Cow.find({ farmId: req.farmId, status: 'ACTIVE' }).select('_id tagNumber');

        if (targetCows.length === 0) {
            return res.status(400).json({ success: false, message: 'No active animals found for campaign' });
        }

        const costPerHead = totalCost ? Number((Number(totalCost) / targetCows.length).toFixed(2)) : 0;

        const healthDocs = targetCows.map((cow) => ({
            farmId: req.farmId,
            cowId: cow._id,
            recordType: recordType || 'VACCINATION',
            date: eventDate,
            diagnosisOrName: campaignName,
            nextDueDate: nextDueDate ? new Date(nextDueDate) : null,
            vetName: vetName || '',
            cost: costPerHead,
            notes: notes || '',
            createdBy: req.user._id
        }));

        const timelineDocs = targetCows.map((cow) => ({
            farmId: req.farmId,
            cowId: cow._id,
            eventType: 'VACCINATION',
            eventDate,
            title: `${recordType || 'VACCINATION'}: ${campaignName}`,
            description: nextDueDate ? `Next due: ${new Date(nextDueDate).toDateString()}` : 'Herd campaign',
            createdBy: req.user._id
        }));

        await Promise.all([
            HealthLog.insertMany(healthDocs),
            TimelineEvent.insertMany(timelineDocs)
        ]);

        res.status(201).json({
            success: true,
            message: `${campaignName} logged for ${targetCows.length} animals`,
            count: targetCows.length
        });
    } catch (err) {
        next(err);
    }
};

// 5. GET UPCOMING VACCINATION / DEWORMING ALERTS & ACTIVE WITHDRAWALS
export const getHealthAlerts = async (req, res, next) => {
    try {
        const now = new Date();
        const upcomingLimit = addDays(now, 14);

        const [activeWithdrawals, upcomingDues] = await Promise.all([
            Cow.find({
                farmId: req.farmId,
                status: 'ACTIVE',
                activeWithdrawalUntil: { $gt: now }
            }).select('tagNumber name activeWithdrawalUntil'),
            HealthLog.find({
                farmId: req.farmId,
                nextDueDate: { $gte: now, $lte: upcomingLimit }
            })
                .populate('cowId', 'tagNumber name lifeStage')
                .sort({ nextDueDate: 1 })
        ]);

        res.json({ success: true, activeWithdrawals, upcomingDues });
    } catch (err) {
        next(err);
    }
};
export const updateMedicine = async (req, res, next) => {
    try {
        const medicine = await Medicine.findOneAndUpdate(
            { _id: req.params.id, farmId: req.farmId },
            { $set: req.body },
            { new: true, runValidators: true }
        );
        if (!medicine) return res.status(404).json({ success: false, message: 'Medicine not found' });
        res.json({ success: true, medicine });
    } catch (err) {
        next(err);
    }
};

// DELETE MEDICINE
export const deleteMedicine = async (req, res, next) => {
    try {
        const medicine = await Medicine.findOneAndDelete({ _id: req.params.id, farmId: req.farmId });
        if (!medicine) return res.status(404).json({ success: false, message: 'Medicine not found' });
        res.json({ success: true, message: 'Medicine deleted' });
    } catch (err) {
        next(err);
    }
};

// DELETE MISTAKEN HEALTH LOG
export const deleteHealthLog = async (req, res, next) => {
    try {
        const log = await HealthLog.findOneAndDelete({ _id: req.params.id, farmId: req.farmId });
        if (!log) return res.status(404).json({ success: false, message: 'Health log not found' });
        res.json({ success: true, message: 'Health log deleted' });
    } catch (err) {
        next(err);
    }
};