const mysql = require('mysql2/promise');
const { getDbConfig } = require('./env');

const pool = mysql.createPool({
  ...getDbConfig(),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

module.exports = pool;
