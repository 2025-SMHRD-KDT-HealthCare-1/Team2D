require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const http = require('http');

const app = require('./app');
const { getCameraMode, getPort } = require('./config/env');
const pool = require('./config/db');
const { initSocket } = require('./socket');

const port = getPort();
const server = http.createServer(app);

server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    console.error(`[server] port ${port} is already in use. Stop the existing process or change PORT.`);
    process.exit(1);
  }
  console.error('[server] failed to start', error);
  process.exit(1);
});

async function bootstrap() {
  let connection;

  try {
    connection = await pool.getConnection();
    await connection.query('SELECT 1');
    console.log('✅ MySQL Connected');
  } catch (error) {
    console.error('❌ MySQL connection failed:', error);
    process.exit(1);
  } finally {
    if (connection) {
      connection.release();
    }
  }

  initSocket(server);
  console.log(`[server] camera mode: ${getCameraMode()}`);

  server.listen(port, '0.0.0.0', () => {
    console.log(`[server] listening on 0.0.0.0:${port}`);
  });
}

void bootstrap();
