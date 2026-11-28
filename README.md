[README.md](https://github.com/user-attachments/files/35550321/README.md)
# Product-Management-Project-
Database Management System Project for Product Management. 
# Product Management System
Made by: Pelin Su Yüksel, Ümmügülsüm Dinç, Havva Nur Keser

Database course project: product, inventory and sales management built with PostgreSQL,
Node.js (Express) and a plain HTML/JS front end (Bootstrap). It includes authentication
(bcrypt + JWT), role-based authorization (`ADMIN`, `USER`) and **Insert / Update / Delete / Read**
operations on every table.

## Requirements

- Docker and Docker Compose (Docker Desktop is enough)
- Internet access in the browser (Bootstrap and the font are loaded from a CDN)

## Run

```bash
git clone <repository-url>
cd product-management-project
docker compose up --build
```

This single command starts PostgreSQL, loads the tables and sample data from `db/init.sql`,
and then starts the web application. It is ready when the terminal prints
`Application running at http://localhost:3000`.

**Application URL:** http://localhost:3000

Press `Ctrl + C` to stop, or run `docker compose down` to remove the containers.

## Test users

| Role | Username | Email | Password |
|---|---|---|---|
| ADMIN | `admin` | admin@company.com | `Admin123!` |
| USER | `user` | user@company.com | `User123!` |
| USER | `mehmet` | mehmet.demir@company.com | `Mehmet123!` |

You can log in with either the username **or** the email.

## Roles and permissions

| Action | ADMIN | USER |
|---|---|---|
| View all business tables | Yes | Yes |
| **Add** sales orders, order items and stock movements | Yes | Yes |
| Add products, categories, suppliers, warehouses, inventory, customers, employees | Yes | No |
| **Update / delete** any record | Yes | No |
| View and manage the `App_User` table (Users) | Yes | No |

Permissions are enforced **on the server** (hidden buttons in the UI are only a convenience).
A `USER` attempting a forbidden action receives HTTP `403`.

## Business rules

- When an order item is saved, **subtotal = quantity x unit price**. If the unit price is left empty, the product's current price is used.
- The order's **total amount** is recalculated automatically whenever its items change.
- Adding, changing or deleting a stock movement (`IN` / `OUT`) automatically updates the **quantity on hand** of the inventory record. An outgoing movement that would make the stock negative is rejected.
- A record that is referenced by other records (e.g. a customer with orders) cannot be deleted; the UI shows a clear message.
- An admin cannot delete their own account or lower their own role.

## Security

- Passwords are hashed with **bcrypt**. The sample users are hashed in `db/init.sql` with PostgreSQL `pgcrypto` (`crypt(..., gen_salt('bf'))`); users created in the UI are hashed with `bcryptjs`. No plain-text passwords are stored in the database.
- Sessions use a JWT stored in an `httpOnly` cookie (8 hours). The user's role is re-read from the database on every request.
- All SQL queries are parameterized.
- In a real deployment, change `JWT_SECRET` (see `.env.example`).

## Resetting the database

`db/init.sql` runs only when the database volume is **first created**. To reset the schema and sample data:

```bash
docker compose down -v
docker compose up --build
```

To connect to the database directly:

```bash
docker compose exec db psql -U pms_user -d pms
```

### Connecting with DBeaver / pgAdmin

PostgreSQL is published on your computer's port `5432` (`DB_PORT` in `.env`).

| Field | Value |
|---|---|
| Host | `localhost` |
| Port | `5432` |
| Database | `pms` |
| Username | `pms_user` |
| Password | `pms_password` |

If you already have a local PostgreSQL using port 5432, set `DB_PORT=5433` in `.env` and use that port.

## Project structure

```
├── docker-compose.yml
├── README.md
├── .env.example
├── db/
│   └── init.sql              # Schema + sample data + test users
└── app/
    ├── Dockerfile
    ├── package.json
    ├── src/
    │   ├── server.js             # Express entry point
    │   ├── db.js                 # PostgreSQL connection pool
    │   ├── middleware/auth.js    # authenticate (JWT) + requireRole
    │   ├── routes/auth.js        # login / logout / me
    │   ├── routes/crud.js        # Generic CRUD endpoints
    │   └── config/tables.js      # Tables, columns, permissions and business rules
    └── public/                   # UI (login.html, index.html, js/, style.css)
```

## API summary

All endpoints except login require authentication. `:table` is one of `product`, `category`,
`supplier`, `inventory`, `warehouse`, `customer`, `sales_order`, `sales_order_item`,
`stock_movement`, `employee`, `app_user`.

| Method | Path | Description |
|---|---|---|
| POST | `/api/auth/login` | `{ "identifier": "...", "password": "..." }` |
| POST | `/api/auth/logout` | Log out |
| GET | `/api/auth/me` | Current user |
| GET | `/api/meta` | Tables the user can see, with their permissions |
| GET | `/api/:table` | List (Read) |
| GET | `/api/:table/:id` | Single record (Read) |
| POST | `/api/:table` | Insert |
| PUT | `/api/:table/:id` | Update |
| DELETE | `/api/:table/:id` | Delete |

## Troubleshooting

- **Port 3000 is in use:** copy `.env.example` to `.env` and change `APP_PORT`.
- **Changes to `init.sql` are not visible:** run `docker compose down -v` and start again.
- **The page has no styling:** the Bootstrap CDN is unreachable; check your internet connection.

