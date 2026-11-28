// Single source of truth for every CRUD screen and permission.
//  - perms.read/create/update/delete: roles allowed to perform the action
//  - columns: table columns (ref = foreign key to another table)
//  - label: SQL expression shown in dropdowns
//  - hooks: business rules (order totals, stock updates, password hashing)
const bcrypt = require('bcryptjs');

const ADMIN = ['ADMIN'];
const BOTH = ['ADMIN', 'USER'];
const adminOnly = { read: BOTH, create: ADMIN, update: ADMIN, delete: ADMIN };

const fail = (message) => {
  const e = new Error(message);
  e.status = 400;
  return e;
};

// --- Business rule helpers --------------------------------------------------

async function recalcOrderTotal(client, orderId) {
  if (orderId == null) return;
  await client.query(
    `UPDATE sales_order
        SET total_amount = COALESCE((SELECT SUM(subtotal) FROM sales_order_item
                                      WHERE sales_order_id = $1), 0)
      WHERE sales_order_id = $1`,
    [orderId]
  );
}

const effect = (m) => (m ? (m.movement_type === 'IN' ? 1 : -1) * Number(m.quantity) : 0);

async function applyStockChange(client, before, after) {
  const changes = new Map();
  const add = (id, d) => id != null && changes.set(id, (changes.get(id) || 0) + d);
  if (before) add(before.inventory_id, -effect(before)); // undo the old movement
  if (after) add(after.inventory_id, effect(after));      // apply the new one
  for (const [inventoryId, delta] of changes) {
    if (delta === 0) continue;
    await client.query(
      `UPDATE inventory
          SET quantity_on_hand = quantity_on_hand + $1, last_update = CURRENT_TIMESTAMP
        WHERE inventory_id = $2`,
      [delta, inventoryId]
    );
  }
}

// --- Table definitions ------------------------------------------------------

const TABLES = [
  {
    key: 'product', table: 'product', pk: 'product_id', label_text: 'Products',
    label: "product_name || ' (' || sku || ')'",
    perms: adminOnly,
    columns: [
      { name: 'product_name', label: 'Product name', type: 'text', required: true },
      { name: 'description', label: 'Description', type: 'textarea' },
      { name: 'unit_price', label: 'Unit price', type: 'decimal', required: true },
      { name: 'sku', label: 'SKU', type: 'text', required: true },
      { name: 'category_id', label: 'Category', type: 'ref', ref: 'category', required: true },
      { name: 'supplier_id', label: 'Supplier', type: 'ref', ref: 'supplier', required: true },
    ],
  },
  {
    key: 'category', table: 'category', pk: 'category_id', label_text: 'Categories',
    label: 'category_name',
    perms: adminOnly,
    columns: [
      { name: 'category_name', label: 'Category name', type: 'text', required: true },
      { name: 'description', label: 'Description', type: 'text' },
    ],
  },
  {
    key: 'supplier', table: 'supplier', pk: 'supplier_id', label_text: 'Suppliers',
    label: 'supplier_name',
    perms: adminOnly,
    columns: [
      { name: 'supplier_name', label: 'Supplier name', type: 'text', required: true },
      { name: 'contact_person', label: 'Contact person', type: 'text' },
      { name: 'phone', label: 'Phone', type: 'text', required: true },
      { name: 'email', label: 'Email', type: 'text' },
      { name: 'address', label: 'Address', type: 'textarea' },
    ],
  },
  {
    key: 'inventory', table: 'inventory', pk: 'inventory_id', label_text: 'Inventory',
    label: `(SELECT product_name FROM product p WHERE p.product_id = inventory.product_id)
            || ' @ ' ||
            (SELECT warehouse_name FROM warehouse w WHERE w.warehouse_id = inventory.warehouse_id)`,
    perms: adminOnly,
    columns: [
      { name: 'product_id', label: 'Product', type: 'ref', ref: 'product', required: true },
      { name: 'warehouse_id', label: 'Warehouse', type: 'ref', ref: 'warehouse', required: true },
      { name: 'quantity_on_hand', label: 'Quantity on hand', type: 'number', required: true },
      { name: 'reorder_level', label: 'Reorder level', type: 'number', required: true },
      { name: 'last_update', label: 'Last update', type: 'datetime', readonly: true },
    ],
    hooks: {
      beforeSave: async (client, values) => {
        values.last_update = new Date().toISOString().slice(0, 19).replace('T', ' ');
      },
    },
  },
  {
    key: 'warehouse', table: 'warehouse', pk: 'warehouse_id', label_text: 'Warehouses',
    label: 'warehouse_name',
    perms: adminOnly,
    columns: [
      { name: 'warehouse_name', label: 'Warehouse name', type: 'text', required: true },
      { name: 'city', label: 'City', type: 'text', required: true },
      { name: 'address', label: 'Address', type: 'text' },
      { name: 'capacity', label: 'Capacity', type: 'number' },
    ],
  },
  {
    key: 'customer', table: 'customer', pk: 'customer_id', label_text: 'Customers',
    label: 'customer_name',
    perms: adminOnly,
    columns: [
      { name: 'customer_name', label: 'Customer name', type: 'text', required: true },
      { name: 'phone', label: 'Phone', type: 'text' },
      { name: 'email', label: 'Email', type: 'text' },
      { name: 'address', label: 'Address', type: 'text' },
    ],
  },
  {
    key: 'sales_order', table: 'sales_order', pk: 'sales_order_id', label_text: 'Sales orders',
    label: "'#' || sales_order_id || ' - ' || order_date || ' (' || order_status || ')'",
    perms: { read: BOTH, create: BOTH, update: ADMIN, delete: ADMIN },
    defaults: { total_amount: 0 },
    columns: [
      { name: 'customer_id', label: 'Customer', type: 'ref', ref: 'customer', required: true },
      { name: 'employee_id', label: 'Sales representative', type: 'ref', ref: 'employee', required: true },
      { name: 'order_date', label: 'Order date', type: 'date', required: true },
      {
        name: 'order_status', label: 'Status', type: 'select', required: true, default: 'Pending',
        options: ['Pending', 'Confirmed', 'Shipped', 'Completed', 'Cancelled'],
      },
      { name: 'total_amount', label: 'Total amount', type: 'decimal', readonly: true },
    ],
  },
  {
    key: 'sales_order_item', table: 'sales_order_item', pk: 'sales_order_item_id',
    label_text: 'Order items',
    label: "'Item #' || sales_order_item_id",
    perms: { read: BOTH, create: BOTH, update: ADMIN, delete: ADMIN },
    columns: [
      { name: 'sales_order_id', label: 'Order', type: 'ref', ref: 'sales_order', required: true },
      { name: 'product_id', label: 'Product', type: 'ref', ref: 'product', required: true },
      { name: 'quantity', label: 'Quantity', type: 'number', required: true },
      {
        name: 'unit_price', label: 'Unit price', type: 'decimal',
        hint: "Leave empty to use the product's current price.",
      },
      { name: 'subtotal', label: 'Subtotal', type: 'decimal', readonly: true },
    ],
    hooks: {
      // Subtotal = quantity x unit price; the order total is recalculated from its items.
      beforeSave: async (client, values, { before }) => {
        const m = { ...(before || {}), ...values };
        const qty = Number(m.quantity);
        if (!Number.isInteger(qty) || qty <= 0) throw fail('Quantity must be a positive whole number.');
        let price = m.unit_price;
        if (price === null || price === undefined || price === '') {
          const { rows } = await client.query('SELECT unit_price FROM product WHERE product_id = $1', [m.product_id]);
          if (!rows[0]) throw fail('The selected product was not found.');
          price = rows[0].unit_price;
        }
        price = Number(price);
        if (!(price >= 0)) throw fail('Unit price is invalid.');
        values.unit_price = price.toFixed(2);
        values.subtotal = (Math.round(qty * price * 100) / 100).toFixed(2);
      },
      afterChange: async (client, { before, after }) => {
        const ids = new Set([before && before.sales_order_id, after && after.sales_order_id]);
        for (const id of ids) await recalcOrderTotal(client, id);
      },
    },
  },
  {
    key: 'stock_movement', table: 'stock_movement', pk: 'movement_id', label_text: 'Stock movements',
    label: "'Movement #' || movement_id",
    perms: { read: BOTH, create: BOTH, update: ADMIN, delete: ADMIN },
    columns: [
      { name: 'inventory_id', label: 'Inventory record', type: 'ref', ref: 'inventory', required: true },
      { name: 'employee_id', label: 'Employee', type: 'ref', ref: 'employee', required: true },
      {
        name: 'movement_type', label: 'Movement type', type: 'select', required: true, default: 'IN',
        options: ['IN', 'OUT'], hint: 'IN = stock in, OUT = stock out. The quantity on hand is updated automatically.',
      },
      { name: 'quantity', label: 'Quantity', type: 'number', required: true },
      { name: 'movement_date', label: 'Date', type: 'date', required: true },
    ],
    hooks: {
      afterChange: async (client, { before, after }) => applyStockChange(client, before, after),
    },
  },
  {
    key: 'employee', table: 'employee', pk: 'employee_id', label_text: 'Employees',
    label: "first_name || ' ' || last_name",
    perms: adminOnly,
    columns: [
      { name: 'first_name', label: 'First name', type: 'text', required: true },
      { name: 'last_name', label: 'Last name', type: 'text', required: true },
      { name: 'email', label: 'Email', type: 'text' },
      { name: 'phone', label: 'Phone', type: 'text' },
      { name: 'job_title', label: 'Job title', type: 'text' },
      { name: 'hire_date', label: 'Hire date', type: 'date' },
    ],
  },
  {
    key: 'app_user', table: 'app_user', pk: 'user_id', label_text: 'Users',
    label: 'username',
    perms: { read: ADMIN, create: ADMIN, update: ADMIN, delete: ADMIN },
    internalCols: ['password_hash'],
    columns: [
      { name: 'username', label: 'Username', type: 'text', required: true },
      { name: 'email', label: 'Email', type: 'text', required: true },
      {
        name: 'password', label: 'Password', type: 'password', required: true, virtual: true,
        hint: 'When editing, leave empty to keep the current password. At least 6 characters.',
      },
      { name: 'role', label: 'Role', type: 'select', required: true, default: 'USER', options: ['ADMIN', 'USER'] },
      { name: 'employee_id', label: 'Employee', type: 'ref', ref: 'employee' },
      { name: 'is_active', label: 'Active', type: 'boolean' },
      { name: 'created_at', label: 'Created at', type: 'datetime', readonly: true },
    ],
    hooks: {
      beforeSave: async (client, values, { req, op, before }) => {
        if (values.password) {
          if (values.password.length < 6) throw fail('Password must be at least 6 characters.');
          values.password_hash = await bcrypt.hash(values.password, 10); // never stored in plain text
        }
        delete values.password;
        if (values.role && !['ADMIN', 'USER'].includes(values.role)) throw fail('Invalid role.');
        if (op === 'update' && before.user_id === req.user.user_id &&
            ((values.role && values.role !== before.role) || values.is_active === false)) {
          throw fail('You cannot change your own role or deactivate your own account.');
        }
      },
      beforeDelete: async (client, { req, before }) => {
        if (before.user_id === req.user.user_id) throw fail('You cannot delete your own account.');
      },
    },
  },
];

const byKey = Object.fromEntries(TABLES.map((t) => [t.key, t]));

module.exports = { TABLES, byKey };
