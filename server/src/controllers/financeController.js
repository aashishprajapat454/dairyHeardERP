import mongoose from 'mongoose';
import Transaction from '../models/Transaction.js';
import Cow from '../models/cow.js';
import MilkLog from '../models/MilkLog.js';
import { HealthLog, Medicine } from '../models/HealthModels.js';
import { FeedIngredient, FeedPurchase } from '../models/FeedModels.js';

const toDateKey = (dateInput) => {
    const d = dateInput ? new Date(dateInput) : new Date();
    return d.toISOString().split('T')[0];
};

// 1. ADD MANUAL INCOME OR EXPENSE
export const addTransaction = async (req, res, next) => {
    try {
        const transaction = await Transaction.create({
            ...req.body,
            farmId: req.farmId,
            recordedBy: req.user._id
        });
        res.status(201).json({ success: true, transaction });
    } catch (err) {
        next(err);
    }
};

// 2. LIST TRANSACTIONS (WITH OPTIONAL TYPE / DATE FILTERS)
export const getTransactions = async (req, res, next) => {
    try {
        const { type, category, startDate, endDate } = req.query;
        const filter = { farmId: req.farmId };

        if (type) filter.type = type;
        if (category) filter.category = category;
        if (startDate || endDate) {
            filter.date = {};
            if (startDate) filter.date.$gte = new Date(startDate);
            if (endDate) filter.date.$lte = new Date(endDate);
        }

        const transactions = await Transaction.find(filter).sort({ date: -1 }).limit(200);
        res.json({ success: true, count: transactions.length, transactions });
    } catch (err) {
        next(err);
    }
};

// 3. UNIFIED MONTHLY P&L SUMMARY (AUTO-AGGREGATES FEED, VET & MANUAL LEDGER)
export const getPnLSummary = async (req, res, next) => {
    try {
        const now = new Date();
        const year = Number(req.query.year) || now.getFullYear();
        const month = Number(req.query.month) || now.getMonth() + 1; // 1–12

        const startDate = new Date(year, month - 1, 1);
        const endDate = new Date(year, month, 0, 23, 59, 59, 999);
        const farmObjectId = new mongoose.Types.ObjectId(req.farmId);

        const [txSummary, feedTotals, vetTotals] = await Promise.all([
            Transaction.aggregate([
                {
                    $match: {
                        farmId: farmObjectId,
                        date: { $gte: startDate, $lte: endDate }
                    }
                },
                {
                    $group: {
                        _id: { type: '$type', category: '$category' },
                        total: { $sum: '$amount' }
                    }
                }
            ]),
            FeedPurchase.aggregate([
                {
                    $match: {
                        farmId: farmObjectId,
                        date: { $gte: startDate, $lte: endDate }
                    }
                },
                { $group: { _id: null, total: { $sum: '$totalCost' } } }
            ]),
            HealthLog.aggregate([
                {
                    $match: {
                        farmId: farmObjectId,
                        date: { $gte: startDate, $lte: endDate }
                    }
                },
                { $group: { _id: null, total: { $sum: '$cost' } } }
            ])
        ]);

        let totalIncome = 0;
        let manualExpenses = 0;
        const incomeBreakdown = {};
        const expenseBreakdown = {};

        for (const row of txSummary) {
            if (row._id.type === 'INCOME') {
                totalIncome += row.total;
                incomeBreakdown[row._id.category] = Number(row.total.toFixed(2));
            } else {
                manualExpenses += row.total;
                expenseBreakdown[row._id.category] = Number(row.total.toFixed(2));
            }
        }

        const feedPurchaseCost = feedTotals[0]?.total || 0;
        const vetHealthCost = vetTotals[0]?.total || 0;

        if (feedPurchaseCost > 0) {
            expenseBreakdown.FEED_PURCHASES_AUTO = Number(feedPurchaseCost.toFixed(2));
        }
        if (vetHealthCost > 0) {
            expenseBreakdown.VET_HEALTH_AUTO = Number(vetHealthCost.toFixed(2));
        }

        const totalExpenses = manualExpenses + feedPurchaseCost + vetHealthCost;
        const netProfit = totalIncome - totalExpenses;

        res.json({
            success: true,
            period: { year, month },
            summary: {
                totalIncome: Number(totalIncome.toFixed(2)),
                totalExpenses: Number(totalExpenses.toFixed(2)),
                netProfit: Number(netProfit.toFixed(2)),
                profitMarginPercent: totalIncome > 0
                    ? Number(((netProfit / totalIncome) * 100).toFixed(2))
                    : 0
            },
            incomeBreakdown,
            expenseBreakdown
        });
    } catch (err) {
        next(err);
    }
};

// 4. SHED COMMAND DASHBOARD (ONE CALL FOR HOME SCREEN)
export const getDashboardOverview = async (req, res, next) => {
    try {
        const now = new Date();
        const todayKey = toDateKey(now);
        const in14Days = new Date(now);
        in14Days.setDate(in14Days.getDate() + 14);
        const farmObjectId = new mongoose.Types.ObjectId(req.farmId);

        const [
            herdCounts,
            todayMilk,
            upcomingCalvings,
            activeWithdrawals,
            lowStockFeed,
            lowStockMeds
        ] = await Promise.all([
            Cow.aggregate([
                { $match: { farmId: farmObjectId, status: 'ACTIVE' } },
                {
                    $group: {
                        _id: null,
                        totalActive: { $sum: 1 },
                        cows: { $sum: { $cond: [{ $eq: ['$lifeStage', 'COW'] }, 1, 0] } },
                        heifers: { $sum: { $cond: [{ $eq: ['$lifeStage', 'HEIFER'] }, 1, 0] } },
                        calves: { $sum: { $cond: [{ $eq: ['$lifeStage', 'CALF'] }, 1, 0] } },
                        milking: { $sum: { $cond: [{ $eq: ['$lactationStatus', 'MILKING'] }, 1, 0] } },
                        dry: { $sum: { $cond: [{ $eq: ['$lactationStatus', 'DRY'] }, 1, 0] } },
                        pregnant: { $sum: { $cond: [{ $eq: ['$reproStatus', 'PREGNANT'] }, 1, 0] } }
                    }
                }
            ]),
            MilkLog.aggregate([
                { $match: { farmId: farmObjectId, dateKey: todayKey, isDiscarded: false } },
                { $group: { _id: '$session', totalLiters: { $sum: '$liters' } } }
            ]),
            Cow.find({
                farmId: req.farmId,
                status: 'ACTIVE',
                expectedCalvingDate: { $gte: now, $lte: in14Days }
            }).select('tagNumber name expectedCalvingDate').sort({ expectedCalvingDate: 1 }),
            Cow.find({
                farmId: req.farmId,
                status: 'ACTIVE',
                activeWithdrawalUntil: { $gt: now }
            }).select('tagNumber name activeWithdrawalUntil'),
            FeedIngredient.find({
                farmId: req.farmId,
                $expr: { $lte: ['$stockKg', '$lowStockKg'] }
            }).select('name stockKg lowStockKg'),
            Medicine.find({
                farmId: req.farmId,
                $expr: { $lte: ['$stockQty', '$lowStockThreshold'] }
            }).select('name stockQty lowStockThreshold unit')
        ]);

        const milkMap = new Map(todayMilk.map((m) => [m._id, m.totalLiters]));
        const amLiters = Number((milkMap.get('AM') || 0).toFixed(2));
        const pmLiters = Number((milkMap.get('PM') || 0).toFixed(2));

        res.json({
            success: true,
            dateKey: todayKey,
            herd: herdCounts[0] || {
                totalActive: 0, cows: 0, heifers: 0, calves: 0, milking: 0, dry: 0, pregnant: 0
            },
            todayMilk: {
                amLiters,
                pmLiters,
                totalLiters: Number((amLiters + pmLiters).toFixed(2))
            },
            alerts: {
                upcomingCalvings,
                activeWithdrawals,
                lowStockFeed,
                lowStockMeds
            }
        });
    } catch (err) {
        next(err);
    }
};
export const updateTransaction = async (req, res, next) => {
    try {
        const transaction = await Transaction.findOneAndUpdate(
            { _id: req.params.id, farmId: req.farmId },
            { $set: req.body },
            { new: true, runValidators: true }
        );
        if (!transaction) return res.status(404).json({ success: false, message: 'Transaction not found' });
        res.json({ success: true, transaction });
    } catch (err) {
        next(err);
    }
};

// DELETE TRANSACTION
export const deleteTransaction = async (req, res, next) => {
    try {
        const transaction = await Transaction.findOneAndDelete({ _id: req.params.id, farmId: req.farmId });
        if (!transaction) return res.status(404).json({ success: false, message: 'Transaction not found' });
        res.json({ success: true, message: 'Transaction deleted' });
    } catch (err) {
        next(err);
    }
};