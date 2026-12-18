import mongoose from 'mongoose';
import {
    FeedIngredient,
    FeedRecipe,
    FeedPurchase,
    FeedBatchLog
} from '../models/FeedModels.js';

// 1. ADD OR LIST RAW INGREDIENTS
export const addIngredient = async (req, res, next) => {
    try {
        const ingredient = await FeedIngredient.create({
            ...req.body,
            farmId: req.farmId
        });
        res.status(201).json({ success: true, ingredient });
    } catch (err) {
        next(err);
    }
};

export const getIngredients = async (req, res, next) => {
    try {
        const items = await FeedIngredient.find({ farmId: req.farmId }).sort({ category: 1, name: 1 });
        const inventory = items.map((item) => ({
            ...item.toObject(),
            isLowStock: item.stockKg <= item.lowStockKg
        }));
        res.json({ success: true, count: inventory.length, inventory });
    } catch (err) {
        next(err);
    }
};

// 2. LOG FEED PURCHASE (AUTO-ADDS STOCK + UPDATES COST PER KG)
export const recordFeedPurchase = async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { ingredientId, qtyKg, totalCost, ratePerKg, date, supplierName, paymentStatus, notes } = req.body;

        const ingredient = await FeedIngredient.findOne({ _id: ingredientId, farmId: req.farmId }).session(session);
        if (!ingredient) {
            throw Object.assign(new Error('Feed ingredient not found'), { statusCode: 404 });
        }

        const qty = Number(qtyKg);
        const resolvedTotal = totalCost !== undefined ? Number(totalCost) : qty * Number(ratePerKg);
        const resolvedRate = Number((resolvedTotal / qty).toFixed(2));

        // Update stock and latest price
        ingredient.stockKg = Number((ingredient.stockKg + qty).toFixed(2));
        ingredient.costPerKg = resolvedRate;
        if (supplierName) ingredient.supplierName = supplierName;
        await ingredient.save({ session });

        const [purchase] = await FeedPurchase.create([{
            farmId: req.farmId,
            ingredientId: ingredient._id,
            ingredientName: ingredient.name,
            date: date ? new Date(date) : new Date(),
            qtyKg: qty,
            ratePerKg: resolvedRate,
            totalCost: Number(resolvedTotal.toFixed(2)),
            supplierName: supplierName || ingredient.supplierName,
            paymentStatus: paymentStatus || 'PAID',
            notes: notes || '',
            recordedBy: req.user._id
        }], { session });

        await session.commitTransaction();
        res.status(201).json({ success: true, purchase, updatedIngredient: ingredient });
    } catch (err) {
        await session.abortTransaction();
        next(err);
    } finally {
        session.endSession();
    }
};

// 3. CREATE CONCENTRATE RECIPE (AUTO-CALCULATES CP%, TDN%, COST/KG)
export const createRecipe = async (req, res, next) => {
    try {
        const { name, targetGroup, ingredients, notes } = req.body;
        // ingredients = [{ ingredientId: "...", percentage: 40 }, ...]

        if (!Array.isArray(ingredients) || ingredients.length === 0) {
            return res.status(400).json({ success: false, message: 'Ingredients list is required' });
        }

        const ids = ingredients.map((i) => i.ingredientId);
        const dbIngredients = await FeedIngredient.find({ _id: { $in: ids }, farmId: req.farmId });
        const ingMap = new Map(dbIngredients.map((i) => [i._id.toString(), i]));

        let totalPercentage = 0;
        let cpSum = 0;
        let tdnSum = 0;
        let costPerKg = 0;

        const resolvedItems = ingredients.map((item) => {
            const dbIng = ingMap.get(String(item.ingredientId));
            if (!dbIng) {
                throw Object.assign(new Error(`Ingredient not found: ${item.ingredientId}`), { statusCode: 404 });
            }
            const pct = Number(item.percentage);
            totalPercentage += pct;
            cpSum += (dbIng.cpPercent * pct) / 100;
            tdnSum += (dbIng.tdnPercent * pct) / 100;
            costPerKg += (dbIng.costPerKg * pct) / 100;

            return {
                ingredientId: dbIng._id,
                ingredientName: dbIng.name,
                percentage: pct
            };
        });

        const recipe = await FeedRecipe.create({
            farmId: req.farmId,
            name,
            targetGroup: targetGroup || 'MILKING_HIGH',
            ingredients: resolvedItems,
            totalPercentage: Number(totalPercentage.toFixed(2)),
            estimatedCpPercent: Number(cpSum.toFixed(2)),
            estimatedTdnPercent: Number(tdnSum.toFixed(2)),
            estimatedCostPerKg: Number(costPerKg.toFixed(2)),
            notes: notes || ''
        });

        res.status(201).json({ success: true, recipe });
    } catch (err) {
        next(err);
    }
};

export const getRecipes = async (req, res, next) => {
    try {
        const recipes = await FeedRecipe.find({ farmId: req.farmId }).sort({ createdAt: -1 });
        res.json({ success: true, count: recipes.length, recipes });
    } catch (err) {
        next(err);
    }
};

// 4. MIX A CONCENTRATE BATCH (ATOMICALLY DEDUCTS RAW STOCK)
export const mixFeedBatch = async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { recipeId, batchSizeKg, date } = req.body;
        const sizeKg = Number(batchSizeKg);

        const recipe = await FeedRecipe.findOne({ _id: recipeId, farmId: req.farmId }).session(session);
        if (!recipe) {
            throw Object.assign(new Error('Feed recipe not found'), { statusCode: 404 });
        }

        let totalBatchCost = 0;
        const deductedItems = [];

        for (const item of recipe.ingredients) {
            const qtyUsedKg = Number(((sizeKg * item.percentage) / 100).toFixed(2));

            const updatedIng = await FeedIngredient.findOneAndUpdate(
                { _id: item.ingredientId, farmId: req.farmId, stockKg: { $gte: qtyUsedKg } },
                { $inc: { stockKg: -qtyUsedKg } },
                { new: true, session }
            );

            if (!updatedIng) {
                throw Object.assign(
                    new Error(`Insufficient stock for ${item.ingredientName} (need ${qtyUsedKg} kg)`),
                    { statusCode: 400 }
                );
            }

            totalBatchCost += qtyUsedKg * updatedIng.costPerKg;
            deductedItems.push({
                ingredientId: item.ingredientId,
                ingredientName: item.ingredientName,
                qtyUsedKg
            });
        }

        const [batchLog] = await FeedBatchLog.create([{
            farmId: req.farmId,
            recipeId: recipe._id,
            recipeName: recipe.name,
            date: date ? new Date(date) : new Date(),
            batchSizeKg: sizeKg,
            totalBatchCost: Number(totalBatchCost.toFixed(2)),
            costPerKg: Number((totalBatchCost / sizeKg).toFixed(2)),
            deductedItems,
            recordedBy: req.user._id
        }], { session });

        await session.commitTransaction();
        res.status(201).json({
            success: true,
            message: `Mixed ${sizeKg} kg of ${recipe.name}`,
            batchLog
        });
    } catch (err) {
        await session.abortTransaction();
        next(err);
    } finally {
        session.endSession();
    }
};
export const updateIngredient = async (req, res, next) => {
    try {
        const ingredient = await FeedIngredient.findOneAndUpdate(
            { _id: req.params.id, farmId: req.farmId },
            { $set: req.body },
            { new: true, runValidators: true }
        );
        if (!ingredient) return res.status(404).json({ success: false, message: 'Ingredient not found' });
        res.json({ success: true, ingredient });
    } catch (err) {
        next(err);
    }
};

// DELETE INGREDIENT
export const deleteIngredient = async (req, res, next) => {
    try {
        const ingredient = await FeedIngredient.findOneAndDelete({ _id: req.params.id, farmId: req.farmId });
        if (!ingredient) return res.status(404).json({ success: false, message: 'Ingredient not found' });
        res.json({ success: true, message: 'Ingredient deleted' });
    } catch (err) {
        next(err);
    }
};

// DELETE RECIPE
export const deleteRecipe = async (req, res, next) => {
    try {
        const recipe = await FeedRecipe.findOneAndDelete({ _id: req.params.id, farmId: req.farmId });
        if (!recipe) return res.status(404).json({ success: false, message: 'Recipe not found' });
        res.json({ success: true, message: 'Recipe deleted' });
    } catch (err) {
        next(err);
    }
};