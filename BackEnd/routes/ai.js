const express = require('express');

const { insertAiEvent, buildSocketPayload, emitAiEvent } = require('../services/aiEventService');
const { getSubjectStatus, emitSubjectStatus } = require('../services/subjectStatusService');

const router = express.Router();

function getExpectedAiKey() {
  return String(process.env.AI_SHARED_KEY || '').trim();
}

router.post('/events', async (req, res, next) => {
  try {
    const expectedKey = getExpectedAiKey();
    const providedKey = String(req.header('X-AI-KEY') || '').trim();

    if (!expectedKey || providedKey !== expectedKey) {
      return res.status(401).json({ ok: false, message: 'Unauthorized AI event request.' });
    }

    const result = await insertAiEvent(req.body || {});
    const payload = buildSocketPayload(result);
    emitAiEvent(payload);

    const subjectStatus = await getSubjectStatus(result.event.subjectId);
    emitSubjectStatus(result.event.subjectId, subjectStatus);

    return res.json({ ok: true });
  } catch (error) {
    console.error('[ai-event] failed to handle request', error);
    return next(error);
  }
});

module.exports = router;
