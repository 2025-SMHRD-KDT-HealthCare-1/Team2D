const express = require('express');
const {
  getDashboardSummary,
  getOverview,
  getEvents,
  getTargets,
  getStatistics,
  getTriage,
} = require('../controllers/adminController');

const router = express.Router();

router.get('/dashboard/summary', getDashboardSummary);
router.get('/overview', getOverview);
router.get('/events', getEvents);
router.get('/targets', getTargets);
router.get('/statistics', getStatistics);
router.get('/triage', getTriage);

module.exports = router;
