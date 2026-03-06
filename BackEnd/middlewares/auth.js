function requireAuth(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ message: 'Unauthorized', code: 'UNAUTHORIZED' });
  }

  const status = String(req.session.user.status || 'ACTIVE').toUpperCase();
  if (status !== 'ACTIVE') {
    return res.status(403).json({ message: 'Account is not active.', code: 'ACCOUNT_NOT_ACTIVE' });
  }

  req.session.user.status = status;
  req.auth = req.session.user;
  return next();
}

function normalizeRole(role) {
  return String(role || '').trim().toUpperCase();
}

function requireRole(role, options = {}) {
  const requiredRole = normalizeRole(role);
  const forbiddenMessage = String(options.message || 'Forbidden');
  const forbiddenCode = String(options.code || 'FORBIDDEN');
  return (req, res, next) => {
    if (!req.session || !req.session.user) {
      return res.status(401).json({ message: 'Unauthorized', code: 'UNAUTHORIZED' });
    }

    const status = String(req.session.user.status || 'ACTIVE').toUpperCase();
    if (status !== 'ACTIVE') {
      return res.status(403).json({ message: 'Account is not active.', code: 'ACCOUNT_NOT_ACTIVE' });
    }

    req.session.user.status = status;
    req.session.user.role = normalizeRole(req.session.user.role);
    if (req.session.user.role !== requiredRole) {
      return res.status(403).json({ message: forbiddenMessage, code: forbiddenCode });
    }

    req.auth = req.session.user;
    return next();
  };
}

module.exports = {
  requireAuth,
  requireRole,
};
