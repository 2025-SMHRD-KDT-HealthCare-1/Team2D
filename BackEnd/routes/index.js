const express = require('express');

const healthRoutes = require('./health');
const homeRoutes = require('./home');
const authRoutes = require('./auth');
const adminRoutes = require('./admin');
const subjectsRoutes = require('./subjects');
const alertsRoutes = require('./alerts');
const falsePositivesRoutes = require('./falsePositives');
const statsRoutes = require('./stats');
const realtimeRoutes = require('./realtime');
const aiRoutes = require('./ai');
const { requireRole } = require('../middlewares/auth');

const router = express.Router();

router.use('/health', healthRoutes);
router.use('/home', homeRoutes);
router.use('/auth', authRoutes);
router.use('/admin', requireRole('ADMIN'), adminRoutes);
router.use('/ai', aiRoutes);
router.use('/', subjectsRoutes);
router.use('/', alertsRoutes);
router.use('/', falsePositivesRoutes);
router.use('/', statsRoutes);
router.use('/', realtimeRoutes);

module.exports = router;
