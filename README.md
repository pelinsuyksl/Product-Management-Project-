# Product Management System

Made by: Pelin Su Yüksel, Ümmügülsüm Dinç, Havva Nur Keser

Database course project: product, inventory and sales management built with PostgreSQL,
Node.js (Express) and a plain HTML/JS front end (Bootstrap). It includes authentication
(bcrypt + JWT), role-based authorization (`ADMIN`, `USER`) and **Insert / Update / Delete / Read**
operations on every table.

**Live deployment (AWS EC2):** http://13.60.248.240

## Requirements

- Docker and Docker Compose (Docker Desktop is enough)
- Internet access in the browser (Bootstrap and the font are loaded from a CDN)

## Run locally

```bash
git clone https://github.com/pelinsuyksl/Product-Management-Project-.git
cd Product-Management-Project-/product-management-project
docker compose up --build
```

This single command starts PostgreSQL, loads the tables and sample data from `db/init.sql`,
and then starts the web application. It is ready when the terminal prints
`Application running at http://localhost:3000`.

**Application URL (local):** http://localhost:3000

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
- Secrets (`POSTGRES_PASSWORD`, `JWT_SECRET`) are read from a `.env` file that is **not** committed to Git (see `.env.example`).

## Deployment (AWS EC2)

The application runs on an AWS EC2 virtual machine and is reachable at http://13.60.248.240.

| Item | Value |
|---|---|
| Provider | AWS EC2 |
| OS | Amazon Linux 2023 |
| Instance type | t3.micro |
| Software | Docker + Docker Compose |
| Public port | 80 (mapped to the app's port 3000 inside the container) |

**Security group (firewall):**

| Port | Source | Purpose |
|---|---|---|
| 22 (SSH) | My IP only | Administration |
| 80 (HTTP) | 0.0.0.0/0 | Web access |
| 5432 (PostgreSQL) | not open | The database is reachable only inside the Docker network |

**Deployment steps:**

1. Create the EC2 instance and open ports 22 and 80 in its security group.
2. Connect with SSH: `ssh -i pms-key.pem ec2-user@13.60.248.240`
3. Install Docker and Docker Compose.
4. Clone the repository and go to the project folder:
   ```bash
   git clone https://github.com/pelinsuyksl/Product-Management-Project-.git
   cd Product-Management-Project-/product-management-project
   ```
5. Create the `.env` file (not stored in Git):
   ```
   POSTGRES_DB=pms
   POSTGRES_USER=pms_user
   POSTGRES_PASSWORD=<strong random password>
   JWT_SECRET=<long random string>
   APP_PORT=80
   ```
6. Start the application: `docker compose up -d --build`
7. Open `http://<server-public-ip>` in a browser.

**Updating the server:**

```bash
cd Product-Management-Project-/product-management-project
git pull
docker compose up -d --build
```

The containers use `restart: unless-stopped`, so they start again after a server reboot.
Note: the public IP of an EC2 instance changes if the instance is *stopped* and started again.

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

### Connecting with DBeaver / pgAdmin (local run)

PostgreSQL is published on `127.0.0.1:5432` of your computer (`DB_PORT` in `.env`).

| Field | Value |
|---|---|
| Host | `localhost` |
| Port | `5432` |
| Database | `pms` |
| Username | `pms_user` |
| Password | `pms_password` |

If you already have a local PostgreSQL using port 5432, set `DB_PORT=5433` in `.env` and use that port.

## Repository structure

```
├── README.md
└── product-management-project/
    ├── docker-compose.yml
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
