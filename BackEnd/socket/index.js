const { Server } = require('socket.io');

let ioInstance;

function parseOrigins() {
  if (process.env.SOCKET_ALLOW_ALL === 'true') {
    return true;
  }

  const defaults =
    process.env.NODE_ENV === 'production' ? [] : ['http://localhost:5173', 'http://localhost:5174'];
  const extra = [];

  if (process.env.SOCKET_ORIGINS) {
    extra.push(...process.env.SOCKET_ORIGINS.split(',').map((v) => v.trim()).filter(Boolean));
  }

  const corsOriginEnv = process.env.CORS_ORIGINS || process.env.CORS_ORIGIN;
  if (corsOriginEnv === '*') {
    return true;
  }
  if (corsOriginEnv && corsOriginEnv !== '*') {
    extra.push(...corsOriginEnv.split(',').map((v) => v.trim()).filter(Boolean));
  }

  return Array.from(new Set([...defaults, ...extra]));
}

function initSocket(server) {
  const origins = parseOrigins();

  ioInstance = new Server(server, {
    cors: {
      origin: origins,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  ioInstance.on('connection', (socket) => {
    console.log(`[socket] connected: ${socket.id}`);

    socket.on('ping', (payload) => {
      socket.emit('pong', {
        ok: true,
        ts: new Date().toISOString(),
        payload: payload ?? null,
      });
    });

    socket.on('join', ({ userId } = {}) => {
      if (!userId) {
        socket.emit('join:error', { message: 'userId is required' });
        return;
      }

      const room = `user:${userId}`;
      socket.join(room);
      socket.emit('join:ok', { room });
      console.log(`[socket] ${socket.id} joined ${room}`);
    });

    socket.on('join:subject', ({ subjectId } = {}) => {
      const normalized = String(subjectId || '').trim();
      if (!normalized) {
        socket.emit('join:subject:error', { message: 'subjectId is required' });
        return;
      }
      const room = `subject:${normalized}`;
      socket.join(room);
      socket.emit('join:subject:ok', { room });
      console.log(`[socket] ${socket.id} joined ${room}`);
    });

    socket.on('join_subject', (payload = {}) => {
      const normalized = String(payload.subject_id ?? payload.subjectId ?? '').trim();
      if (!normalized) {
        socket.emit('join_subject:error', { message: 'subject_id is required' });
        return;
      }
      const room = `subject:${normalized}`;
      socket.join(room);
      socket.emit('join_subject:ok', { room });
      console.log(`[socket] ${socket.id} joined ${room}`);
    });

    socket.on('disconnect', (reason) => {
      console.log(`[socket] disconnected: ${socket.id} (${reason})`);
    });
  });

  const originLabel = Array.isArray(origins) ? origins.join(', ') : String(origins);
  console.log(`[socket] Socket.IO initialized (origins: ${originLabel})`);
  return ioInstance;
}

function getIO() {
  if (!ioInstance) {
    throw new Error('Socket.io not initialized');
  }
  return ioInstance;
}

module.exports = {
  initSocket,
  getIO,
};
