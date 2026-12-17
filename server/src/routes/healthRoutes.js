// server/src/routes/healthRoutes.js
import express from 'express';
import {
  addMedicine,
  getMedicalKit,
  recordHealthEvent,
  recordBulkCampaign,
  getHealthAlerts
} from '../controllers/healthController.js';
import { protect } from '../middlewares/authMiddleware.js';

const router = express.Router();

router.use(protect);

router.get('/kit', getMedicalKit);
router.post('/kit', addMedicine);
router.get('/alerts', getHealthAlerts);
router.post('/event', recordHealthEvent);
router.post('/campaign', recordBulkCampaign);

export default router;
