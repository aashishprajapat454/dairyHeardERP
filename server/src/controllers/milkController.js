import mongoose from 'mongoose';
import Cow from '../models/cow.js';
import MilkLog from '../models/MilkLog.js';
import MilkQualityLog from '../models/MilkQualityLog.js';

// Helper: Get YYYY-MM-DD string
const toDateKey = (dateInput) => {
    const d = dateInput ? new Date(dateInput) : new Date();
    return d.toISOString().split('T')[0];
};

// 1. GET SHED MILKING SHEET (PRE-FILLED WITH YESTERDAY'S YIELD FOR FAST ENTRY)
export const getShedMilkingSheet = async (req, res, next) => {
    try {
        const dateKey = req.query.dateKey || toDateKey();
        const session = req.query.session || 'AM';

        // Calculate yesterday's dateKey
        const yesterday = new Date(dateKey);
        yesterday.setDate(yesterday.getDate() - 1);
        const yesterdayKey = toDateKey(yesterday);

        const [milkingCows, todayLogs, yesterdayLogs] = await Promise.all([
            Cow.find({ farmId: req.farmId, status: 'ACTIVE', lactationStatus: 'MILKING' })
                .select('tagNumber name breed parity lastCalvingDate activeWithdrawalUntil')
                .sort({ tagNumber: 1 }),
            MilkLog.find({ farmId: req.farmId, dateKey, session }),
            MilkLog.find({ farmId: req.farmId, dateKey: yesterdayKey, session })
        ]);

        const todayMap = new Map(todayLogs.map((l) => [l.cowId.toString(), l]));
        const yesterdayMap = new Map(yesterdayLogs.map((l) => [l.cowId.toString(), l]));

        const sheet = milkingCows.map((cow) => {
            const idStr = cow._id.toString();
            const todayEntry = todayMap.get(idStr);
            const prevEntry = yesterdayMap.get(idStr);
            const isWithdrawalActive = cow.activeWithdrawalUntil && new Date(cow.activeWithdrawalUntil) > new Date(dateKey);

            return {
                cowId: cow._id,
                tagNumber: cow.tagNumber,
                name: cow.name,
                breed: cow.breed,
                isWithdrawalActive,
                yesterdayLiters: prevEntry ? prevEntry.liters : 0,
                todayLiters: todayEntry ? todayEntry.liters : null,
                isDiscarded: todayEntry ? todayEntry.isDiscarded : isWithdrawalActive,
                alreadyLogged: Boolean(todayEntry)
            };
        });

        res.json({ success: true, dateKey, session, count: sheet.length, sheet });
    } catch (err) {
        next(err);
    }
};

// 2. SAVE BATCH MILK ENTRY (AM OR PM SESSION)
export const recordBatchMilk = async (req, res, next) => {
    try {
        const { dateKey, session, entries } = req.body;
        // entries = [{ cowId: "...", liters: 11.5, isDiscarded: false, notes: "" }]

        if (!dateKey || !session || !Array.isArray(entries) || entries.length === 0) {
            return res.status(400).json({ success: false, message: 'dateKey, session, and entries array are required' });
        }

        const bulkOps = entries.map((item) => ({
            updateOne: {
                filter: {
                    farmId: req.farmId,
                    cowId: new mongoose.Types.ObjectId(item.cowId),
                    dateKey,
                    session
                },
                update: {
                    $set: {
                        liters: Number(item.liters),
                        isDiscarded: Boolean(item.isDiscarded),
                        notes: item.notes || '',
                        recordedBy: req.user._id
                    }
                },
                upsert: true
            }
        }));

        const result = await MilkLog.bulkWrite(bulkOps);

        // Calculate session totals immediately for confirmation toast
        const usableLiters = entries
            .filter((e) => !e.isDiscarded)
            .reduce((sum, e) => sum + Number(e.liters), 0);
        const discardedLiters = entries
            .filter((e) => e.isDiscarded)
            .reduce((sum, e) => sum + Number(e.liters), 0);

        res.status(201).json({
            success: true,
            message: `${session} milk saved for ${entries.length} cows`,
            summary: {
                dateKey,
                session,
                usableLiters: Number(usableLiters.toFixed(2)),
                discardedLiters: Number(discardedLiters.toFixed(2)),
                upsertedCount: result.upsertedCount,
                modifiedCount: result.modifiedCount
            }
        });
    } catch (err) {
        next(err);
    }
};

// 3. RECORD MILK QUALITY (FAT / SNF / CLR)
export const recordMilkQuality = async (req, res, next) => {
    try {
        const { cowId, dateKey, session, fatPercent, snfPercent, clr, ratePerLiter } = req.body;

        const qualityLog = await MilkQualityLog.create({
            farmId: req.farmId,
            cowId: cowId || null,
            dateKey: dateKey || toDateKey(),
            session,
            fatPercent,
            snfPercent,
            clr,
            ratePerLiter,
            recordedBy: req.user._id
        });

        res.status(201).json({ success: true, qualityLog });
    } catch (err) {
        next(err);
    }
};

// 4. GET DAILY & PER-COW MILK ANALYTICS (LAST N DAYS)
export const getMilkSummary = async (req, res, next) => {
    try {
        const days = Number(req.query.days) || 7;
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - days);
        const startKey = toDateKey(startDate);

        // Daily AM vs PM trend
        const dailyTrend = await MilkLog.aggregate([
            {
                $match: {
                    farmId: new mongoose.Types.ObjectId(req.farmId),
                    dateKey: { $gte: startKey },
                    isDiscarded: false,
                    cowId: { $ne: null } // Exclude whole-tank bulk entries from individual cow rankings
                }
            },
            {
                $group: {
                    _id: { dateKey: '$dateKey', session: '$session' },
                    totalLiters: { $sum: '$liters' },
                    cowCount: { $sum: 1 }
                }
            },
            { $sort: { '_id.dateKey': 1 } }
        ]);

        // Per-cow average yield ranking
        const perCowStats = await MilkLog.aggregate([
            {
                $match: {
                    farmId: new mongoose.Types.ObjectId(req.farmId),
                    dateKey: { $gte: startKey },
                    isDiscarded: false
                }
            },
            {
                $group: {
                    _id: '$cowId',
                    totalLiters: { $sum: '$liters' },
                    sessionsLogged: { $sum: 1 }
                }
            },
            {
                $lookup: {
                    from: 'cows',
                    localField: '_id',
                    foreignField: '_id',
                    as: 'cow'
                }
            },
            { $unwind: '$cow' },
            {
                $project: {
                    tagNumber: '$cow.tagNumber',
                    name: '$cow.name',
                    totalLiters: { $round: ['$totalLiters', 2] },
                    avgPerSession: { $round: [{ $divide: ['$totalLiters', '$sessionsLogged'] }, 2] }
                }
            },
            { $sort: { totalLiters: -1 } }
        ]);

        res.json({ success: true, days, dailyTrend, perCowStats });
    } catch (err) {
        next(err);
    }

};


// 5. SAVE WHOLE-HERD BULK MILK WEIGHT (WHEN INDIVIDUAL COWS AREN'T WEIGHED)
export const recordBulkMilk = async (req, res, next) => {
    try {
        const { dateKey, session, totalLiters, isDiscarded, notes } = req.body;

        if (!dateKey || !session || totalLiters === undefined) {
            return res.status(400).json({
                success: false,
                message: 'dateKey, session (AM/PM), and totalLiters are required'
            });
        }

        // Automatically count active milking cows so you still know herd average per cow
        const activeMilkingCount = await Cow.countDocuments({
            farmId: req.farmId,
            status: 'ACTIVE',
            lactationStatus: 'MILKING'
        });

        const bulkLog = await MilkLog.findOneAndUpdate(
            {
                farmId: req.farmId,
                dateKey,
                session,
                cowId: null
            },
            {
                $set: {
                    entryMode: 'BULK_TOTAL',
                    liters: Number(totalLiters),
                    milkingCowCount: activeMilkingCount,
                    isDiscarded: Boolean(isDiscarded),
                    notes: notes || '',
                    recordedBy: req.user._id
                }
            },
            { upsert: true, new: true }
        );

        res.status(201).json({
            success: true,
            message: `Bulk ${session} milk (${totalLiters} L) saved`,
            bulkLog,
            estimatedAvgPerCow: activeMilkingCount > 0
                ? Number((Number(totalLiters) / activeMilkingCount).toFixed(2))
                : 0
        });
    } catch (err) {
        next(err);
    }
};
// DELETE A MISTAKEN MILK LOG
export const deleteMilkLog = async (req, res, next) => {
    try {
        const log = await MilkLog.findOneAndDelete({ _id: req.params.id, farmId: req.farmId });
        if (!log) return res.status(404).json({ success: false, message: 'Milk log not found' });
        res.json({ success: true, message: 'Milk log deleted' });
    } catch (err) {
        next(err);
    }
};

// UPDATE QUALITY LOG
export const updateMilkQuality = async (req, res, next) => {
    try {
        const log = await MilkQualityLog.findOneAndUpdate(
            { _id: req.params.id, farmId: req.farmId },
            { $set: req.body },
            { new: true, runValidators: true }
        );
        if (!log) return res.status(404).json({ success: false, message: 'Quality log not found' });
        res.json({ success: true, qualityLog: log });
    } catch (err) {
        next(err);
    }
};

// DELETE QUALITY LOG
export const deleteMilkQuality = async (req, res, next) => {
    try {
        const log = await MilkQualityLog.findOneAndDelete({ _id: req.params.id, farmId: req.farmId });
        if (!log) return res.status(404).json({ success: false, message: 'Quality log not found' });
        res.json({ success: true, message: 'Quality log deleted' });
    } catch (err) {
        next(err);
    }
};

