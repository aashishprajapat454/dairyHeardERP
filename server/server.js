// server/server.js
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import connectDB from './src/config/db.js';
import authRoutes from './src/routes/authRoutes.js';
import cowRoutes from './src/routes/cowRoutes.js';
import milkRoutes from './src/routes/milkRoutes.js';
import healthRoutes from './src/routes/healthRoutes.js';
import feedRoutes from './src/routes/feedRoutes.js';
import financeRoutes from './src/routes/financeRoutes.js';
import settingsRoutes from './src/routes/settingsRoutes.js';
import { startLifecycleCron } from './src/services/lifecycleCron.js';
import { errorHandler } from './src/middlewares/errorHandler.js';

const app = express();
app.use(cors());
app.use(express.json());

// Routes
app.use('/api/milk', milkRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/cows', cowRoutes);
app.use('/api/health', healthRoutes);
app.use('/api/feed', feedRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/settings', settingsRoutes);
// Global error handler
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

connectDB().then(() => {
  startLifecycleCron();
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
});
