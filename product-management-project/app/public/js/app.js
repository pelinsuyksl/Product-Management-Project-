// Generic CRUD interface driven by the table configuration.
// The menu, columns, forms and permissions come from the server's /api/meta response.
(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  let me, tables = [], t = null, rows = [], opts = {}, editingId = null, modal;

  function flash(msg, type = 'success') {
    const el = document.createElement('div');
    el.className = `alert alert-${type} alert-dismissible fade show`;
    el.setAttribute('role', 'alert');
    el.innerHTML = `${esc(msg)}<button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>`;
    $('#alerts').prepend(el);
    setTimeout(() => el.remove(), 6000);
  }

  // ---- Display ----
  function text(c, v) {
    if (v === null || v === undefined || v === '') return '';
    if (c.ref) {
      const o = (opts[c.ref] || []).find((x) => String(x.value) === String(v));
      return o ? o.label : String(v);
    }
    if (c.type === 'boolean') return v ? 'Yes' : 'No';
    if (c.type === 'datetime') return String(v).replace('T', ' ').slice(0, 16);
    if (c.type === 'decimal') {
      return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return String(v);
  }

  function cell(c, v) {
    const s = text(c, v);
    if (s === '') return '<span class="text-muted">—</span>';
    if (c.name === 'role') {
      return `<span class="badge ${v === 'ADMIN' ? 'text-bg-danger' : 'text-bg-secondary'}">${esc(s)}</span>`;
    }
    if (c.type === 'boolean') {
      return `<span class="badge ${v ? 'text-bg-success' : 'text-bg-secondary'}">${esc(s)}</span>`;
    }
    if (c.type === 'textarea') {
      return `<span class="d-inline-block text-truncate" style="max-width:240px" title="${esc(s)}">${esc(s)}</span>`;
    }
    return esc(s);
  }

  function render() {
    const cols = t.columns.filter((c) => c.type !== 'password');
    const showActions = t.canUpdate || t.canDelete;

    $('#thead').innerHTML = `<tr><th>ID</th>${cols.map((c) => `<th>${esc(c.label)}</th>`).join('')}` +
      `${showActions ? '<th class="text-end">Actions</th>' : ''}</tr>`;

    const term = $('#search').value.trim().toLocaleLowerCase('en');
    const list = term
      ? rows.filter((r) => [r[t.pk], ...cols.map((c) => text(c, r[c.name]))]
          .some((s) => String(s).toLocaleLowerCase('en').includes(term)))
      : rows;
    $('#count').textContent = `${list.length} records`;

    $('#tbody').innerHTML = list.length
      ? list.map((r) => `<tr><td class="text-muted">${esc(r[t.pk])}</td>` +
          cols.map((c) => `<td>${cell(c, r[c.name])}</td>`).join('') +
          (showActions
            ? `<td class="text-end text-nowrap">` +
              (t.canUpdate ? `<button class="btn btn-sm btn-outline-primary" data-edit="${esc(r[t.pk])}">Edit</button> ` : '') +
              (t.canDelete ? `<button class="btn btn-sm btn-outline-danger" data-del="${esc(r[t.pk])}">Delete</button>` : '') +
              `</td>`
            : '') +
          `</tr>`).join('')
      : `<tr><td colspan="${cols.length + 2}" class="text-center text-muted py-4">No records found.</td></tr>`;
  }

  async function load() {
    $('#tbody').innerHTML = '<tr><td colspan="99" class="text-center text-muted py-4">Loading…</td></tr>';
    try {
      const refKeys = [...new Set(t.columns.filter((c) => c.ref).map((c) => c.ref))];
      const [data, ...lists] = await Promise.all([
        api(`/api/${t.key}`),
        ...refKeys.map((k) => api(`/api/${k}/options`)),
      ]);
      rows = data;
      refKeys.forEach((k, i) => { opts[k] = lists[i]; });
      render();
    } catch (e) {
      flash(e.message, 'danger');
    }
  }

  function renderNav() {
    $('#nav').innerHTML = tables.map((x) =>
      `<a href="#${esc(x.key)}" class="list-group-item list-group-item-action ${t && t.key === x.key ? 'active' : ''}" data-key="${esc(x.key)}">${esc(x.label)}</a>`
    ).join('');
  }

  async function openTable(key) {
    t = tables.find((x) => x.key === key) || tables[0];
    history.replaceState(null, '', `#${t.key}`);
    $('#title').textContent = t.label;
    $('#addBtn').classList.toggle('d-none', !t.canCreate);
    $('#search').value = '';
    renderNav();
    await load();
  }

  // ---- Form ----
  function field(c, row) {
    const id = `f_${c.name}`;
    const v = row ? row[c.name] : (c.default ?? '');
    const required = c.required && !(c.type === 'password' && row);
    const star = c.required && !(c.type === 'password' && row) ? ' <span class="text-danger">*</span>' : '';
    const hint = c.hint ? `<div class="form-text">${esc(c.hint)}</div>` : '';

    if (c.type === 'boolean') {
      const checked = row ? v : true;
      return `<div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" id="${id}" ${checked ? 'checked' : ''}>` +
        `<label class="form-check-label" for="${id}">${esc(c.label)}</label></div>`;
    }

    let input;
    if (c.type === 'textarea') {
      input = `<textarea class="form-control" id="${id}" rows="3">${esc(v)}</textarea>`;
    } else if (c.type === 'select' || c.ref) {
      const list = c.ref ? (opts[c.ref] || []) : c.options.map((o) => ({ value: o, label: o }));
      input = `<select class="form-select" id="${id}" ${required ? 'required' : ''}><option value="">Select…</option>` +
        list.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? 'selected' : ''}>${esc(o.label)}</option>`).join('') +
        `</select>`;
    } else {
      const type = { number: 'number', decimal: 'number', date: 'date', password: 'password' }[c.type] || 'text';
      const step = c.type === 'decimal' ? ' step="0.01"' : c.type === 'number' ? ' step="1"' : '';
      const val = c.type === 'password' ? '' : v;
      input = `<input class="form-control" type="${type}"${step} id="${id}" value="${esc(val)}" ` +
        `${required ? 'required' : ''} ${c.type === 'password' ? 'autocomplete="new-password"' : ''}>`;
    }
    return `<div class="mb-3"><label class="form-label" for="${id}">${esc(c.label)}${star}</label>${input}${hint}</div>`;
  }

  async function openForm(row) {
    editingId = row ? row[t.pk] : null;
    $('#modalTitle').textContent = `${row ? 'Edit record' : 'New record'}: ${t.label}`;
    $('#formFields').innerHTML = t.columns.filter((c) => !c.readonly).map((c) => field(c, row)).join('');
    $('#formError').classList.add('d-none');
    modal.show();
  }

  async function submitForm(e) {
    e.preventDefault();
    const body = {};
    for (const c of t.columns.filter((x) => !x.readonly)) {
      const el = $(`#f_${c.name}`);
      body[c.name] = c.type === 'boolean' ? el.checked : el.value;
    }
    try {
      await api(editingId ? `/api/${t.key}/${editingId}` : `/api/${t.key}`,
        { method: editingId ? 'PUT' : 'POST', body });
      modal.hide();
      flash(editingId ? 'Record updated.' : 'Record added.');
      await load();
    } catch (err) {
      $('#formError').textContent = err.message;
      $('#formError').classList.remove('d-none');
    }
  }

  async function deleteRow(id) {
    if (!confirm('Are you sure you want to delete this record?')) return;
    try {
      await api(`/api/${t.key}/${id}`, { method: 'DELETE' });
      flash('Record deleted.');
      await load();
    } catch (err) {
      flash(err.message, 'danger');
    }
  }

  // ---- Start-up ----
  async function init() {
    me = await api('/api/auth/me');
    tables = await api('/api/meta');
    $('#userBadge').innerHTML = `${esc(me.username)} ` +
      `<span class="badge ${me.role === 'ADMIN' ? 'text-bg-danger' : 'text-bg-secondary'}">${esc(me.role)}</span>`;
    modal = new bootstrap.Modal($('#formModal'));

    $('#nav').addEventListener('click', (e) => {
      const a = e.target.closest('[data-key]');
      if (a) { e.preventDefault(); openTable(a.dataset.key); }
    });
    $('#tbody').addEventListener('click', (e) => {
      const ed = e.target.closest('[data-edit]');
      const del = e.target.closest('[data-del]');
      if (ed) openForm(rows.find((r) => String(r[t.pk]) === ed.dataset.edit));
      if (del) deleteRow(del.dataset.del);
    });
    $('#addBtn').addEventListener('click', () => openForm(null));
    $('#entityForm').addEventListener('submit', submitForm);
    $('#search').addEventListener('input', render);
    $('#logoutBtn').addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST' });
      location.href = '/login.html';
    });

    await openTable(location.hash.slice(1));
  }

  init().catch((e) => { if (e.message !== 'Oturum gerekli.') flash(e.message, 'danger'); });
})();
