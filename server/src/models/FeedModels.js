import mongoose from 'mongoose';

// 1. Raw Ingredient & Fodder Stock
const feedIngredientSchema = new mongoose.Schema({
    farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    name: { type: String, required: true, trim: true }, // e.g., "Maize Crushed", "Mustard DOC", "Soybean Meal"
    category: {
        type: String,
        enum: ['GRAIN_ENERGY', 'PROTEIN_CAKE', 'BYPRODUCT', 'MINERAL_ADDITIVE', 'GREEN_FODDER', 'DRY_FODDER', 'SILAGE', 'COMMERCIAL_FEED'],
        default: 'GRAIN_ENERGY'
    },
    stockKg: { type: Number, default: 0, min: 0 },
    lowStockKg: { type: Number, default: 50 },
    costPerKg: { type: Number, default: 0, min: 0 },
    cpPercent: { type: Number, default: 0, min: 0, max: 100 },  // Crude Protein %
    tdnPercent: { type: Number, default: 0, min: 0, max: 100 }, // Total Digestible Nutrients %
    supplierName: { type: String, default: '' }
}, { timestamps: true });

feedIngredientSchema.index({ farmId: 1, name: 1 }, { unique: true });

// 2. Saved Concentrate Ration Formula (Recipe)
const recipeItemSchema = new mongoose.Schema({
    ingredientId: { type: mongoose.Schema.Types.ObjectId, ref: 'FeedIngredient', required: true },
    ingredientName: { type: String, required: true },
    percentage: { type: Number, required: true, min: 0, max: 100 } // Share in 100 kg mix
}, { _id: false });

const feedRecipeSchema = new mongoose.Schema({
    farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    name: { type: String, required: true, trim: true }, // e.g., "High-Yield Milking Mix"
    targetGroup: {
        type: String,
        enum: ['MILKING_HIGH', 'MILKING_MID', 'DRY_PREGNANT', 'HEIFER', 'CALF_STARTER'],
        default: 'MILKING_HIGH'
    },
    ingredients: [recipeItemSchema],
    // Auto-calculated on save
    totalPercentage: { type: Number, default: 0 },
    estimatedCpPercent: { type: Number, default: 0 },
    estimatedTdnPercent: { type: Number, default: 0 },
    estimatedCostPerKg: { type: Number, default: 0 },
    notes: { type: String, default: '' }
}, { timestamps: true });

// 3. Feed Purchase & Supplier Ledger
const feedPurchaseSchema = new mongoose.Schema({
    farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    ingredientId: { type: mongoose.Schema.Types.ObjectId, ref: 'FeedIngredient', required: true },
    ingredientName: { type: String, required: true },
    date: { type: Date, default: Date.now, index: true },
    qtyKg: { type: Number, required: true, min: 0.1 },
    ratePerKg: { type: Number, required: true, min: 0 },
    totalCost: { type: Number, required: true, min: 0 },
    supplierName: { type: String, default: '' },
    paymentStatus: { type: String, enum: ['PAID', 'PENDING'], default: 'PAID' },
    notes: { type: String, default: '' },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

// 4. Batch Mixing Log (History of mixed concentrate batches)
const feedBatchLogSchema = new mongoose.Schema({
    farmId: { type: mongoose.Schema.Types.ObjectId, ref: 'Farm', required: true, index: true },
    recipeId: { type: mongoose.Schema.Types.ObjectId, ref: 'FeedRecipe', required: true },
    recipeName: { type: String, required: true },
    date: { type: Date, default: Date.now, index: true },
    batchSizeKg: { type: Number, required: true, min: 1 },
    totalBatchCost: { type: Number, required: true },
    costPerKg: { type: Number, required: true },
    deductedItems: [{
        ingredientId: mongoose.Schema.Types.ObjectId,
        ingredientName: String,
        qtyUsedKg: Number
    }],
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

export const FeedIngredient = mongoose.model('FeedIngredient', feedIngredientSchema);
export const FeedRecipe = mongoose.model('FeedRecipe', feedRecipeSchema);
export const FeedPurchase = mongoose.model('FeedPurchase', feedPurchaseSchema);
export const FeedBatchLog = mongoose.model('FeedBatchLog', feedBatchLogSchema);
