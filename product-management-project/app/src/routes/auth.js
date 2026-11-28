const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db');
const { authenticate, SECRET } = require('../middleware/auth');

const router = express.Router();

// bcrypt comparison runs even when the user does not exist (prevents guessing
// usernames through timing differences).
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 10);

router.post('/login', async (req, res, next) => {
  try {
    const { identifier, password } = req.body || {};
    if (!identifier || !password) {
      return res.status(400).json({ error: 'Username/email and password are required.' });
    }

    const { rows } = await pool.query(
      `SELECT user_id, username, email, role, password_hash, is_active
         FROM App_User
        WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($1)`,
      [String(identifier).trim()]
    );
    const user = rows[0];

    const ok = await bcrypt.compare(String(password), user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok || !user.is_active) {
      return res.status(401).json({ error: 'Incorrect username/email or password.' });
    }

    const token = jwt.sign({ role: user.role }, SECRET, {
      subject: String(user.user_id),
      expiresIn: '8h',
    });
    res.cookie('token', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.COOKIE_SECURE === 'true',
      maxAge: 8 * 60 * 60 * 1000,
    });
    res.json({
      user_id: user.user_id,
      username: user.username,
      email: user.email,
      role: user.role,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ ok: true });
});

router.get('/me', authenticate, (req, res) => {
  const { user_id, username, email, role } = req.user;
  res.json({ user_id, username, email, role });
});

module.exports = router;
