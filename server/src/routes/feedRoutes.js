// server/src/routes/feedRoutes.js
import express from 'express';
import {
  addIngredient,
  getIngredients,
  recordFeedPurchase,
  createRecipe,
  getRecipes,
  mixFeedBatch
} from '../controllers/feedController.js';
import { updateIngredient, deleteIngredient, deleteRecipe } from '../controllers/feedController.js';
import { protect } from '../middlewares/authMiddleware.js';

const router = express.Router();

router.use(protect);

router.get('/ingredients', getIngredients);
router.post('/ingredients', addIngredient);
router.post('/purchase', recordFeedPurchase);

router.get('/recipes', getRecipes);
router.post('/recipes', createRecipe);
router.post('/mix', mixFeedBatch);

router.put('/ingredients/:id', updateIngredient);
router.delete('/ingredients/:id', deleteIngredient);
router.delete('/recipes/:id', deleteRecipe);

export default router;
