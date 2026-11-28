// Generic CRUD routes driven by the table configuration (config/tables.js).
// Table and column names come only from the configuration (no SQL injection);
// values are always sent as query parameters.
const express = require('express');
const pool = require('../db');
const { authenticate } = require('../middleware/auth');
const { TABLES, byKey } = require('../config/tables');

const router = express.Router();
router.use(authenticate);

const can = (t, action, user) => (t.perms[action] || []).includes(user.role);
const q = (name) => `"${name}"`;
const dataCols = (t) => t.columns.filter((c) => !c.virtual).map((c) => c.name);
const selectList = (t) => [t.pk, ...dataCols(t)].map(q).join(', ');
const allowedCols = (t) => new Set([...dataCols(t), ...(t.internalCols || [])]);

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function handleError(res, err, op) {
  if (err.status) return res.status(err.status).json({ error: err.message });
  switch (err.code) {
    case '23505':
      return res.status(409).json({ error: 'This value already exists (a field that must be unique is duplicated).' });
    case '23503':
      return res.status(409).json({
        error: op === 'delete'
          ? 'This record is used by other records and cannot be deleted.'
          : 'The selected related record was not found.',
      });
    case '23514':
      return res.status(400).json({
        error: err.constraint === 'chk_inventory_qty'
          ? 'Insufficient stock: quantity on hand cannot be negative.'
          : 'The value violates a database rule (e.g. a negative number or an invalid value).',
      });
    case '23502':
      return res.status(400).json({ error: 'A required field cannot be empty.' });
    case '22P02': case '22003': case '22007': case '22008':
      return res.status(400).json({ error: 'An invalid or out-of-range value was entered.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Server error.' });
}

async function withTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// Takes only the editable columns from the request body and validates them.
function buildValues(t, body, op) {
  body = body || {};
  const values = {};
  for (const c of t.columns) {
    if (c.readonly) continue;
    let v = body[c.name];
    if (v === undefined && op === 'update') continue;
    if (typeof v === 'string' && c.type !== 'password') v = v.trim();
    if (v === undefined || v === '') v = null;
    if (c.type === 'boolean') {
      if (v === null) continue;
      v = v === true || v === 'true';
    }
    if (c.type === 'password' && op === 'update' && v === null) continue;
    if (v === null && c.required) throw httpError(400, `"${c.label}" is required.`);
    values[c.name] = v;
  }
  return values;
}

function parseId(req) {
  const id = Number(req.params.id);
  return Number.isInteger(id) ? id : null;
}

// ---- Table parameter: unknown table -> 404, no read permission -> 403 ----
router.param('key', (req, res, next, key) => {
  const t = byKey[key];
  if (!t) return res.status(404).json({ error: 'Unknown table.' });
  if (!can(t, 'read', req.user)) return res.status(403).json({ error: 'You do not have access to this table.' });
  req.t = t;
  next();
});

// ---- Table metadata the UI uses to build the menu and forms ----
router.get('/meta', (req, res) => {
  const list = TABLES.filter((t) => can(t, 'read', req.user)).map((t) => ({
    key: t.key,
    label: t.label_text,
    pk: t.pk,
    canCreate: can(t, 'create', req.user),
    canUpdate: can(t, 'update', req.user),
    canDelete: can(t, 'delete', req.user),
    columns: t.columns.map(({ name, label, type, required, readonly, ref, options, hint, default: def }) => ({
      name, label, type, required: !!required, readonly: !!readonly, ref, options, hint, default: def,
    })),
  }));
  res.json(list);
});

// ---- READ (list) ----
router.get('/:key', async (req, res) => {
  const t = req.t;
  try {
    const { rows } = await pool.query(`SELECT ${selectList(t)} FROM ${t.table} ORDER BY ${q(t.pk)}`);
    res.json(rows);
  } catch (e) {
    handleError(res, e, 'read');
  }
});

// ---- Dropdown options ----
router.get('/:key/options', async (req, res) => {
  const t = req.t;
  try {
    const { rows } = await pool.query(
      `SELECT ${q(t.pk)} AS value, (${t.label}) AS label FROM ${t.table} ORDER BY 2`
    );
    res.json(rows);
  } catch (e) {
    handleError(res, e, 'read');
  }
});

// ---- READ (single record) ----
router.get('/:key/:id', async (req, res) => {
  const t = req.t;
  const id = parseId(req);
  if (id === null) return res.status(404).json({ error: 'Record not found.' });
  try {
    const { rows } = await pool.query(`SELECT ${selectList(t)} FROM ${t.table} WHERE ${q(t.pk)} = $1`, [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Record not found.' });
    res.json(rows[0]);
  } catch (e) {
    handleError(res, e, 'read');
  }
});

// ---- INSERT ----
router.post('/:key', async (req, res) => {
  const t = req.t;
  if (!can(t, 'create', req.user)) return res.status(403).json({ error: 'You do not have permission to insert records.' });
  try {
    const row = await withTx(async (client) => {
      const values = buildValues(t, req.body, 'insert');
      if (t.hooks && t.hooks.beforeSave) await t.hooks.beforeSave(client, values, { req, op: 'insert' });
      for (const [k, v] of Object.entries(t.defaults || {})) if (!(k in values)) values[k] = v;

      const allowed = allowedCols(t);
      const cols = Object.keys(values).filter((k) => allowed.has(k));
      const sql = cols.length
        ? `INSERT INTO ${t.table} (${cols.map(q).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING ${selectList(t)}`
        : `INSERT INTO ${t.table} DEFAULT VALUES RETURNING ${selectList(t)}`;
      const { rows } = await client.query(sql, cols.map((c) => values[c]));
      if (t.hooks && t.hooks.afterChange) {
        await t.hooks.afterChange(client, { req, op: 'insert', before: null, after: rows[0] });
      }
      return rows[0];
    });
    res.status(201).json(row);
  } catch (e) {
    handleError(res, e, 'save');
  }
});

// ---- UPDATE ----
router.put('/:key/:id', async (req, res) => {
  const t = req.t;
  if (!can(t, 'update', req.user)) return res.status(403).json({ error: 'You do not have permission to update records.' });
  const id = parseId(req);
  if (id === null) return res.status(404).json({ error: 'Record not found.' });
  try {
    const row = await withTx(async (client) => {
      const { rows: found } = await client.query(
        `SELECT ${selectList(t)} FROM ${t.table} WHERE ${q(t.pk)} = $1 FOR UPDATE`, [id]
      );
      const before = found[0];
      if (!before) throw httpError(404, 'Record not found.');

      const values = buildValues(t, req.body, 'update');
      if (t.hooks && t.hooks.beforeSave) await t.hooks.beforeSave(client, values, { req, op: 'update', before });

      const allowed = allowedCols(t);
      const cols = Object.keys(values).filter((k) => allowed.has(k));
      if (!cols.length) throw httpError(400, 'There are no fields to update.');

      const sets = cols.map((c, i) => `${q(c)} = $${i + 1}`).join(', ');
      const { rows } = await client.query(
        `UPDATE ${t.table} SET ${sets} WHERE ${q(t.pk)} = $${cols.length + 1} RETURNING ${selectList(t)}`,
        [...cols.map((c) => values[c]), id]
      );
      if (t.hooks && t.hooks.afterChange) {
        await t.hooks.afterChange(client, { req, op: 'update', before, after: rows[0] });
      }
      return rows[0];
    });
    res.json(row);
  } catch (e) {
    handleError(res, e, 'save');
  }
});

// ---- DELETE ----
router.delete('/:key/:id', async (req, res) => {
  const t = req.t;
  if (!can(t, 'delete', req.user)) return res.status(403).json({ error: 'You do not have permission to delete records.' });
  const id = parseId(req);
  if (id === null) return res.status(404).json({ error: 'Record not found.' });
  try {
    await withTx(async (client) => {
      const { rows: found } = await client.query(
        `SELECT ${selectList(t)} FROM ${t.table} WHERE ${q(t.pk)} = $1 FOR UPDATE`, [id]
      );
      const before = found[0];
      if (!before) throw httpError(404, 'Record not found.');
      if (t.hooks && t.hooks.beforeDelete) await t.hooks.beforeDelete(client, { req, before });
      await client.query(`DELETE FROM ${t.table} WHERE ${q(t.pk)} = $1`, [id]);
      if (t.hooks && t.hooks.afterChange) {
        await t.hooks.afterChange(client, { req, op: 'delete', before, after: null });
      }
    });
    res.json({ ok: true });
  } catch (e) {
    handleError(res, e, 'delete');
  }
});

module.exports = router;
