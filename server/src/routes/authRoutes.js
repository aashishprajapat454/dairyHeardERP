// server/src/routes/authRoutes.js
import express from 'express';
import { registerOwner, login, getMe, addFarmMember } from '../controllers/authController.js';
import { protect, restrictRoles } from '../middlewares/authMiddleware.js';

const router = express.Router();

router.post('/register', registerOwner);
router.post('/login', login);
router.get('/me', protect, getMe);
router.post('/members', protect, restrictRoles('OWNER', 'MANAGER'), addFarmMember);

export default router;
