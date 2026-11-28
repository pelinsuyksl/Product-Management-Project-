const { Pool, types } = require('pg');

// Return DATE and TIMESTAMP values as plain strings instead of JS Date objects
// (avoids time-zone shifts). NUMERIC already arrives as a string.
types.setTypeParser(1082, (v) => v); // DATE
types.setTypeParser(1114, (v) => v); // TIMESTAMP

// Connection settings are read from the PGHOST, PGUSER, PGPASSWORD,
// PGDATABASE and PGPORT environment variables (set in docker-compose.yml).
module.exports = new Pool();
