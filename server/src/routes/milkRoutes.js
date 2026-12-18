// server/src/routes/milkRoutes.js
import express from 'express';
import {
  getShedMilkingSheet,
  recordBatchMilk,
  recordBulkMilk,
  recordMilkQuality,
  getMilkSummary
} from '../controllers/milkController.js';
import { deleteMilkLog, updateMilkQuality, deleteMilkQuality } from '../controllers/milkController.js';
import { protect } from '../middlewares/authMiddleware.js';

const router = express.Router();

router.use(protect);

router.get('/sheet', getShedMilkingSheet);
router.post('/batch', recordBatchMilk);
router.post('/bulk', recordBulkMilk);
router.post('/quality', recordMilkQuality);
router.get('/summary', getMilkSummary);
router.put('/quality/:id', updateMilkQuality);
router.delete('/quality/:id', deleteMilkQuality);
router.delete('/:id', deleteMilkLog);

export default router;
