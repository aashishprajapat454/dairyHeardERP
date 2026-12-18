// server/src/routes/financeRoutes.js
import express from 'express';
import {
    addTransaction,
    getTransactions,
    getPnLSummary,
    getDashboardOverview
} from '../controllers/financeController.js';
import { updateTransaction, deleteTransaction } from '../controllers/financeController.js';
import { protect, restrictRoles } from '../middlewares/authMiddleware.js';

const router = express.Router();

router.use(protect);

// Shed Command Home Screen (all farm members)
router.get('/dashboard', getDashboardOverview);

// Financial Ledger & P&L (Owner & Manager only)
router.get('/transactions', restrictRoles('OWNER', 'MANAGER'), getTransactions);
router.post('/transactions', restrictRoles('OWNER', 'MANAGER'), addTransaction);
router.get('/pnl', restrictRoles('OWNER', 'MANAGER'), getPnLSummary);

router.put('/transactions/:id', restrictRoles('OWNER', 'MANAGER'), updateTransaction);
router.delete('/transactions/:id', restrictRoles('OWNER', 'MANAGER'), deleteTransaction);

export default router;
