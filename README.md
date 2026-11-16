# POD Commerce Foundation

This workspace contains the shared backend foundation, the Vietnam customer app, the admin shell, and a small shared frontend package. Product, order, payment, inventory, authentication, and production workflows are not implemented here.

## Start locally

1. Install Node.js 22 LTS and pnpm 11.
2. Run `pnpm install` from the repository root.
3. Copy `backend/.env.example` to `backend/.env` and set the Aiven `DATABASE_URL` if database checks are needed.
4. Copy each frontend `.env.example` to `.env.local` in its app directory.
5. Run `pnpm dev` to start the API, customer app, and admin app together.

See [Bootstrap_Setup.md](docs/backend/Bootstrap_Setup.md) for database, migration, test, and build commands.
