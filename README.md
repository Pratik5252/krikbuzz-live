# Krikbuzz Live

A real-time cricket match centre with AI. Fans follow an always-live demo match with a live scoreboard and ball-by-ball feed, predict the runs in the next over, climb a leaderboard, chat with other fans, and ask questions about the match.

> Status: in design. The architecture is being decided step by step; application code has not landed yet.

## Features

- Live scoreboard and ball-by-ball feed, updated within a second for every connected fan.
- Reconnect replay: a fan who drops off gets every missed ball, in order, before live ones.
- Over predictions with a live leaderboard.
- Fan chat with rate limiting and AI moderation.
- AI commentary for every ball and "Ask the match" answers grounded in stored data.

## Stack

React (Vite, TanStack Query, Tailwind v4, shadcn/ui) on Vercel, NestJS (TypeScript) on an always-on host, PostgreSQL on Supabase with Prisma, plain WebSockets, managed as a pnpm workspace.

## Documentation

- [Architecture](docs/architecture.md): components, data flow and diagrams.
- [Decisions](docs/decisions.md): every architecture decision with its reasoning and trade-offs.

## API

The contest tests use this contract.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Returns `{ "status": "ok" }` |
| POST | `/api/auth/signup` | Create an account, returns a token and the user |
| POST | `/api/auth/login` | Log in, returns a token and the user |
| POST | `/api/auth/refresh` | New access token from the refresh cookie; rotates the cookie |
| POST | `/api/auth/logout` | Revokes the refresh token, clears the cookie (204) |
| GET | `/api/auth/me` | The signed-in user and role |
| GET | `/api/matches` | List matches |
| GET | `/api/matches/:id/balls?since=<seq>` | Every ball after `seq` |
| WS | `/ws?matchId=<id>&since=<seq>` | Live balls, with missed balls replayed first |
| POST | `/api/matches/:id/predictions` | Predict the runs bucket for an over |
| GET | `/api/matches/:id/leaderboard` | Prediction leaderboard |
| POST | `/api/matches/:id/chat` | Send a chat message |
| POST | `/api/matches/:id/ask` | Ask a question about the match |
| POST | `/api/matches/:id/simulate` | Admin only |

## Getting started

Requires Node.js, pnpm and Docker.

```powershell
pnpm install                     # install every workspace package (repo root)
cd backend
docker compose up -d             # start local PostgreSQL 17 on port 5442
copy .env.example .env           # local DATABASE_URL
pnpm start:dev                   # NestJS in watch mode
```

### Seed data

Roles, the India and Australia squads and the admin promotion are in [backend/seed/seed.sql](backend/seed/seed.sql) (decision 31). It is safe to run again. From `backend/`:

```powershell
docker compose cp seed/seed.sql db:/tmp/seed.sql
docker compose exec db psql -U krikbuzz -d krikbuzz -v ON_ERROR_STOP=1 -f /tmp/seed.sql
```

For Supabase, paste the file into the SQL editor.

### Create an admin

Every signup is a fan; admins are made only in the database (decision 29). Sign up through `POST /api/auth/signup`, then run against the database:

```sql
UPDATE users
SET user_type_id = (SELECT id FROM user_types WHERE type = 'ADMIN')
WHERE email = 'admin01@gamil.com';
```

The role is read from the database on every request, so the next call with that user's token is already an admin.

Hosted Supabase connection strings go in `backend/.env.supabase`, which git ignores. See decisions 19 and 20 in [docs/decisions.md](docs/decisions.md).
