const adminService = require('../services/adminService');

async function getOverview(req, res, next) {
  try {
    const result = await adminService.getOverview(req.auth || null);
    res.json(result);
  } catch (err) {
    console.error('[admin][overview] failed', err?.message || err);
    res.status(200).json(adminService.emptyOverview());
  }
}

async function getDashboardSummary(req, res, next) {
  try {
    const result = await adminService.getDashboardSummary(req.auth || null);
    res.json(result);
  } catch (err) {
    console.error('[admin][dashboard-summary] failed', err?.message || err);
    res.status(200).json(adminService.emptyDashboardSummary());
  }
}

async function getEvents(req, res, next) {
  try {
    const result = await adminService.getEvents(req.query || {}, req.auth || null);
    res.json(result);
  } catch (err) {
    console.error('[admin][events] failed', err?.message || err);
    const hasHistoryQuery = ['from', 'to', 'type', 'page', 'pageSize'].some((key) => req.query?.[key] !== undefined);
    res.status(200).json(hasHistoryQuery ? adminService.emptyEventHistory(req.query?.page, req.query?.pageSize) : []);
  }
}

async function getTargets(req, res, next) {
  try {
    const result = await adminService.getTargets();
    res.json(result);
  } catch (err) {
    console.error('[admin][targets] failed', err?.message || err);
    res.status(200).json([]);
  }
}

async function getStatistics(req, res, next) {
  try {
    const result = await adminService.getStatistics(req.query.period);
    res.json(result);
  } catch (err) {
    console.error('[admin][statistics] failed', err?.message || err);
    res.status(200).json(adminService.emptyStatistics(req.query.period));
  }
}

async function getTriage(req, res, next) {
  try {
    const result = await adminService.getTriage(req.query?.limit);
    res.json(result);
  } catch (err) {
    console.error('[admin][triage] failed', err?.message || err);
    res.status(200).json([]);
  }
}

module.exports = {
  getDashboardSummary,
  getOverview,
  getEvents,
  getTargets,
  getStatistics,
  getTriage,
};
