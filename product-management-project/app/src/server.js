const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const pool = require('./db');

const app = express();
app.disable('x-powered-by');
app.use(express.json());
app.use(cookieParser());

app.use('/api/auth', require('./routes/auth'));
app.use('/api', require('./routes/crud'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// no-cache: browsers always revalidate, so UI changes show up after a rebuild
app.use(express.static(path.join(__dirname, '..', 'public'), {
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache'),
}));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  console.error(err);
  res.status(500).json({ error: 'Server error.' });
});

// Wait until the database is ready (extra safety for docker compose start-up order)
async function waitForDb(retries = 30) {
  for (let i = 1; i <= retries; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (e) {
      console.log(`Waiting for the database... (${i}/${retries})`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error('Could not connect to the database.');
}

const PORT = process.env.PORT || 3000;
waitForDb()
  .then(() => app.listen(PORT, '0.0.0.0', () => console.log(`Application running at http://localhost:${PORT}`)))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
