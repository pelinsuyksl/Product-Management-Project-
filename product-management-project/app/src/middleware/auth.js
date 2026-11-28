const jwt = require('jsonwebtoken');
const pool = require('../db');

const SECRET = process.env.JWT_SECRET || 'dev-only-secret-change-me';

// 1) Authentication: verifies the JWT in the httpOnly cookie and loads the user
//    from the database on every request, so role changes, deactivation
//    or deletion take effect immediately.
async function authenticate(req, res, next) {
  const token = req.cookies && req.cookies.token;
  if (!token) return res.status(401).json({ error: 'You need to log in.' });

  let payload;
  try {
    payload = jwt.verify(token, SECRET);
  } catch (e) {
    return res.status(401).json({ error: 'Your session is invalid or has expired.' });
  }

  try {
    const { rows } = await pool.query(
      'SELECT user_id, username, email, role, is_active FROM App_User WHERE user_id = $1',
      [payload.sub]
    );
    const user = rows[0];
    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'Account not found or inactive.' });
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

// 2) Authorization: allows only the given roles.
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission for this action.' });
    }
    next();
  };
}

module.exports = { authenticate, requireRole, SECRET };
