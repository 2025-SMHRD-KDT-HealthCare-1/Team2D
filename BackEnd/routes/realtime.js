const express = require('express');
const { requireAuth } = require('../middlewares/auth');
const { getIO } = require('../socket');
const { listEvents, saveEvent } = require('../services/eventService');
const { assertSubjectAccess } = require('../services/accessService');
const { ackEvent, getSubjectStatus, emitSubjectStatus, getEventForAck } = require('../services/subjectStatusService');

const router = express.Router();

router.get('/events', requireAuth, async (req, res, next) => {
  try {
    const requestedSubjectId = req.query?.subject_id ?? req.query?.subjectId ?? null;
    let resolvedSubjectId = requestedSubjectId;

    if (requestedSubjectId) {
      await assertSubjectAccess(req.auth.user_id, requestedSubjectId);
    } else if (String(req.auth?.role || '').trim().toUpperCase() !== 'ADMIN') {
      const linkedSubjects = await listEvents({
        subjectId: null,
        limit: 1,
        userId: req.auth.user_id,
      });
      resolvedSubjectId = linkedSubjects[0]?.subject_id || null;
    }

    const items = await listEvents({
      subjectId: resolvedSubjectId,
      limit: req.query?.limit ?? 20,
      userId: req.auth.user_id,
    });
    res.json({ items });
  } catch (error) {
    next(error);
  }
});

router.post('/events', async (req, res, next) => {
  try {
    const savedEvent = await saveEvent(req.body || {});
    const subjectStatus = savedEvent.subject_id ? await getSubjectStatus(savedEvent.subject_id) : null;

    try {
      const io = getIO();
      io.emit('event:new', savedEvent);
      io.emit('admin:alert_update', savedEvent);
      io.emit('admin:triage_update', savedEvent);
      if (savedEvent.subject_id) {
        io.to(`subject:${savedEvent.subject_id}`).emit('event:new', savedEvent);
        if (subjectStatus) {
          emitSubjectStatus(savedEvent.subject_id, subjectStatus);
        }
      }
    } catch (_socketError) {
      // Ignore socket emission failures.
    }

    res.status(201).json(savedEvent);
  } catch (error) {
    next(error);
  }
});

router.post('/events/:eventId/ack', requireAuth, async (req, res, next) => {
  try {
    const matched = await getEventForAck(req.params.eventId, req.auth || null);
    if (!matched?.subject_id) {
      return next(Object.assign(new Error('Event not found.'), { statusCode: 404, code: 'EVENT_NOT_FOUND' }));
    }
    await assertSubjectAccess(req.auth.user_id, matched.subject_id);
    const result = await ackEvent(req.params.eventId, req.body || {}, req.auth || null);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
