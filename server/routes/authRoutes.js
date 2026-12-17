import express from 'express';
import { login, changePasswordHandler } from '../controllers/authController.js';
import { authenticateToken } from '../middlewares/authMiddleware.js';

const router = express.Router();

router.post('/login', login);
router.put('/change-password', authenticateToken, changePasswordHandler);
router.patch('/change-password', authenticateToken, changePasswordHandler);

export default router;
