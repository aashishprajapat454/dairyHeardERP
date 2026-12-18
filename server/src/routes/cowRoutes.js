import express from 'express';
import {
  recordCalvingEvent,
  registerPurchasedAnimal,
  getCowProfile,
  updateCow,
  deleteCow
} from '../controllers/cowController.js';
import {
  getHerdList,
  recordInsemination,
  recordPregnancyCheck,
  markCowDry
} from '../controllers/breedingController.js';
import { protect } from '../middlewares/authMiddleware.js';

const router = express.Router();

router.use(protect);

// Herd directory & registration
router.get('/', getHerdList);
router.post('/purchase', registerPurchasedAnimal);
router.put('/:id', updateCow);
router.delete('/:id', deleteCow);
// Individual profile & lifecycle actions
router.get('/:id', getCowProfile);
router.post('/:id/ai', recordInsemination);
router.post('/:id/pd', recordPregnancyCheck);
router.post('/:id/dry-off', markCowDry);
router.post('/:damId/calving', recordCalvingEvent);

export default router;
