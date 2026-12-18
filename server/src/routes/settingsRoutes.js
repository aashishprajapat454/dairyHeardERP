// server/src/routes/settingsRoutes.js
import express from 'express';
import FarmSettings from '../models/FarmSettings.js';
import { protect, restrictRoles } from '../middlewares/authMiddleware.js';

const router = express.Router();
router.use(protect);

router.get('/', async (req, res, next) => {
  try {
    const settings = await FarmSettings.findOne({ farmId: req.farmId });
    res.json({ success: true, settings });
  } catch (err) {
    next(err);
  }
});

router.put('/', restrictRoles('OWNER', 'MANAGER'), async (req, res, next) => {
  try {
    const settings = await FarmSettings.findOneAndUpdate(
      { farmId: req.farmId },
      { $set: req.body },
      { new: true, upsert: true, runValidators: true }
    );
    res.json({ success: true, settings });
  } catch (err) {
    next(err);
  }
});

export default router;
