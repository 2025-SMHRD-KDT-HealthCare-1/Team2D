const SUPPORTED_EVENT_TYPES = ['FALL', 'WANDER', 'INACTIVE'];

const EVENT_TYPE_LABELS = {
  FALL: '낙상',
  WANDER: '배회',
  INACTIVE: '무활동',
};

function normalizeEventType(value) {
  const normalized = String(value || '').trim().toUpperCase();
  return SUPPORTED_EVENT_TYPES.includes(normalized) ? normalized : '';
}

function isSupportedEventType(value) {
  return Boolean(normalizeEventType(value));
}

module.exports = {
  SUPPORTED_EVENT_TYPES,
  EVENT_TYPE_LABELS,
  normalizeEventType,
  isSupportedEventType,
};
