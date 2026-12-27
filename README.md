# Krikbuzz Live

A real-time cricket match centre with AI. Fans follow an always-live demo match with a live scoreboard and ball-by-ball feed, predict the runs in the next over, climb a leaderboard, chat with other fans, and ask questions about the match.

## Feature status

| Feature | Status |
|---|---|
| Sign-up, login, fan and admin roles enforced on the server | Built |
| Live scoreboard and ball-by-ball feed, every ball stored with a sequence number | Built |
| WebSocket fan-out with reconnect replay of missed balls, in order | Built |
| Over predictions, locked when the over starts, with a live leaderboard | Built |
| Fan chat: 5 messages per 10 s, word list plus AI moderation (422), every message stored | Built |
| AI commentary on notable balls, never blocking the feed | Built |
| Ask the match by text or voice, answers only from stored data | Built |
| AI innings summary with 3 highlights | Built |
| Admin simulator page: create, start, pause, re-pace and restart matches | Built |
| One JSON shape for every error | Built |
| Deployment: EC2 with Docker Compose and Caddy, Vercel, Supabase | Built |
| Several backend instances with Redis pub/sub for the WebSocket hub | Not built: one instance today |
| Offline PWA scorecard | Not built |
| Push notifications for wickets | Not built |

## Try it

Live app: https://krikbuzz-live-omega-coral.vercel.app (API: https://krikbuzzz-api.duckdns.org/api/health). Use Chrome or Edge; Brave Shields blocks the live socket.

| Role | Email | Password | What to try |
|---|---|---|---|
| Fan | `judge.fan@example.com` | `qfUV6PzIzMdtsv` | Follow the match, call overs, chat, Ask the match, Highlights |
| Admin | `judge.admin@example.com` | `iuY09l2Yu4AUeH` | `/admin`: create, start, pause, re-pace and restart matches; `POST /api/matches/:id/simulate` |

These accounts exist only for testing. Anyone can also sign up as a fan.

## Features

- Home page with match cards for everyone: the live match as a scorebug updating ball by ball, earlier results below. Opening a match needs an account.
- Live scoreboard and ball-by-ball feed, updated within a second for every connected fan.
- Reconnect replay: a fan who drops off gets every missed ball, in order, before live ones.
- Full scorecard in a popup from the scorebug: batting and bowling cards, extras, fall of wickets, still to bat and runs by phase, updated every ball.
- Over predictions with a live leaderboard.
- Fan chat with rate limiting and AI moderation.
- AI commentary on the balls that matter (fours, sixes, wickets, the last ball of each over, the end of an innings) while at least one signed-in fan is watching; every other ball shows a line built from its own data. Lines are generated once, stored with the ball and sent on the live socket.
- AI innings summary: when an innings ends, one sentence and three highlights, written once from facts picked in code and shown in the Highlights tab and the scorecard.
- "Ask the match": signed-in fans ask questions and get answers built only from the match's stored data; a question the data cannot answer gets a plain refusal, and an answer with a number the data does not hold is never shown. Questions can also be asked aloud; the answer to a spoken question is read out.

## Stack

React (Vite, TanStack Query, Tailwind v4, shadcn/ui) on Vercel, NestJS (TypeScript) on AWS EC2 with Docker Compose and Caddy, PostgreSQL on Supabase with Prisma, plain WebSockets, managed as a pnpm workspace.

## Documentation

- [Architecture](ARCHITECTURE.md): components, data flow and diagrams.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Returns `{ "status": "ok" }` |
| POST | `/api/auth/signup` | Create an account, returns a token and the user |
| POST | `/api/auth/login` | Log in, returns a token and the user |
| POST | `/api/auth/refresh` | New access token from the refresh cookie; rotates the cookie |
| POST | `/api/auth/logout` | Revokes the refresh token, clears the cookie (204) |
| GET | `/api/auth/me` | The signed-in user and role |
| GET | `/api/teams` | The teams a match can be created between |
| GET | `/api/matches` | Live and upcoming matches, then the 20 latest finished ones |
| GET | `/api/matches/:id` | The match and its scoreboard; `:id` is a match id or a slug such as `demo`. A finished match read by id is cacheable for a day (`immutable`) |
| GET | `/api/matches/:id/balls?since=<seq>` | Every ball after `seq`, in order: `{ "balls": [...] }` |
| WS | `/ws?matchId=<id>&since=<seq>` | Live balls, with missed balls replayed first. A signed-in client may send `{"type":"commentary","token":"<access token>"}` to also get AI lines |
| WS | `/ws/chat?matchId=<id>` | Fan chat: one `chat-history` frame with the latest messages, then a `chat` frame per new message |
| GET | `/api/matches/:id/scorecard` | The full scorecard `{matchId, lastSeq, scorecard}`: per innings, batting and bowling cards, extras, fall of wickets, runs per over and per phase. Built once per ball; a finished match read by id is cacheable |
| POST | `/api/matches/:id/predictions` | Signed in: call the runs of the open over `{innings, over, bucket}`, bucket `0-5`, `6-10` or `11+`. 201; 409 when the over is not open or already called |
| GET | `/api/matches/:id/predictions` | The over open for calls and, signed in, your own calls with their points |
| GET | `/api/matches/:id/leaderboard` | Top 20 of the match's table, the number of fans in it and, signed in, your own rank |
| POST | `/api/matches/:id/chat` | Signed in: send `{text}` (1-280 characters). 201; 409 after the match; 422 when moderation blocks it; 429 with `Retry-After` past 5 messages in 10 s; 503 with `Retry-After` when moderation cannot check it now |
| GET | `/api/matches/:id/chat` | The latest messages of the match, oldest first |
| POST | `/api/matches/:id/ask` | Signed in: `{question}` (1-300 characters). 200 `{answer}`, which is "The match data doesn't cover that." when the data cannot answer; 429 with `Retry-After` past 5 questions a minute; 503 when Ask is off, or with `Retry-After` while the models are busy |
| GET | `/api/matches/:id/innings/:n/summary` | The AI summary of innings `n` (1 or 2): `{summary: {matchId, innings, summary, highlights, createdAt}}`. 400 for another `n`; 404 while the innings is in play or for an unknown match; 503 with `Retry-After` when no summary could be written yet, without it when summaries are off |
| POST | `/api/matches` | Admin only: create a match `{teamA, teamB, format?, slug?, start?, minDelayMs?, maxDelayMs?}` |
| POST | `/api/matches/:id/simulate` | Admin only: `{action: start \| stop \| restart, format?, minDelayMs?, maxDelayMs?}`; an empty body starts the match |

Every error has the same JSON body:

```json
{ "statusCode": 400, "error": "Bad Request", "message": "The request is not valid.",
  "details": ["email must be an email", "password must be longer than or equal to 8 characters"],
  "path": "/api/auth/signup", "timestamp": "2026-12-27T17:40:00.000Z" }
```

`message` is one sentence; `details` lists each problem when there are several (validation); `code` appears when the auth guard gives a reason for a 401. `Retry-After` comes as a header on 429 and 503. A 500 never shows its cause; it is logged on the server.

## Setup

You need Node.js 20 or later, pnpm and Docker. Commands below run in a terminal; on Windows PowerShell, use `copy` where it says `cp`.

1. **Clone and install** every workspace package from the repo root:

   ```bash
   git clone https://github.com/Pratik5252/krikbuzz-live.git
   cd krikbuzz-live
   pnpm install
   ```

2. **Start PostgreSQL and Redis** in Docker (PostgreSQL 17 on port 5442, Redis on 6378):

   ```bash
   cd backend
   docker compose up -d
   ```

3. **Create `backend/.env`** from the example, then set `JWT_SECRET` to a random value of at least 32 bytes:

   ```bash
   cp .env.example .env
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

   Everything else has a working local default. AI features stay off until you add `GEMINI_API_KEY` or `GROQ_API_KEY` and turn each one on (see the AI sections below).

4. **Create the tables:**

   ```bash
   pnpm prisma db migrate
   ```

5. **Load the seed data** (roles and the India and Australia squads); the simulator needs it:

   ```bash
   docker compose cp seed/seed.sql db:/tmp/seed.sql
   docker compose exec db psql -U krikbuzz -d krikbuzz -v ON_ERROR_STOP=1 -f /tmp/seed.sql
   ```

6. **Start the backend.** It starts the `demo` match on its own; http://localhost:3000/api/health should answer `{"status":"ok"}`.

   ```bash
   pnpm start:dev
   ```

7. **Start the web app** in a second terminal. Vite proxies `/api` and `/ws` to the backend, so the frontend needs no configuration locally.

   ```bash
   cd frontend
   pnpm dev
   ```

   Open http://localhost:5173 and sign up to follow the match.

8. **Optional: make yourself an admin** to control the simulator at `/admin`; see [Create an admin](#create-an-admin).

For production, set `VITE_API_URL` (the backend's origin) and `VITE_WS_URL` (`wss://<backend>/ws`) on Vercel; see `frontend/.env.example`. Auth calls go through the Vercel rewrite in `frontend/vercel.json`, and everything else goes to the backend directly.

### Tests

From `backend/`:

```powershell
pnpm test                        # unit tests
pnpm test:e2e                    # the app in-process against local Postgres
pnpm test:contract               # the running API from outside, over HTTP and WebSockets
```

Contract tests import nothing from the app: they call a running server the way any client does, so they also check a deployment (proxy, TLS, `wss://`, environment). They cover every public route and socket: health, sign-up and login, matches and balls since a `seq`, reconnect replay in order before live balls, one ball reaching 50 sockets within 1 second, predictions (one per fan per open over), the leaderboard, chat (422 for abuse, 429 past 5 in 10 s), Ask the match and the admin-only simulate route. The server must be bowling the demo match. Each run signs up one new fan and posts a prediction and a few chat messages.

```powershell
$env:CONTRACT_URL = "https://<api-host>"                                   # default http://localhost:3000
$env:CONTRACT_ADMIN_EMAIL = "..."; $env:CONTRACT_ADMIN_PASSWORD = "..."    # optional: the admin case
$env:CONTRACT_AI = "on"                                                    # optional: Ask must answer, not 503
pnpm test:contract
```

### Seed data

Roles, the India and Australia squads and the admin promotion are in [backend/seed/seed.sql](backend/seed/seed.sql), one SQL file run by hand. It is safe to run again: rows that already exist are updated, not duplicated. From `backend/`:

```powershell
docker compose cp seed/seed.sql db:/tmp/seed.sql
docker compose exec db psql -U krikbuzz -d krikbuzz -v ON_ERROR_STOP=1 -f /tmp/seed.sql
```

For Supabase, paste the file into the SQL editor.

### Create an admin

Every signup is a fan; admins are made only in the database, so no endpoint or setting can create one. Sign up through `POST /api/auth/signup`, then run against the database:

```sql
UPDATE users
SET user_type_id = (SELECT id FROM user_types WHERE type = 'ADMIN')
WHERE email = 'admin01@gamil.com';
```

The role is read from the database on every request, so the next call with that user's token is already an admin.

### The simulator

Admins land on `/admin` after signing in. It lists every match with its state and score and lets them start, pause, re-pace and restart it, or create a new one. Admins can still open the fan screen; the header switches between the two.

On startup the backend resumes every live match from its stored balls and starts the `demo` match (IND v AUS, T20) if none is live, so seed the data first. The demo bowls a ball every 2-2.8 seconds, so fans see one at least every 3 seconds even when a save is slow, and starts a new match when one ends. Set `SIMULATOR_ENABLED=false` to run an instance that serves reads and sockets but bowls nothing (for tests, or a second instance later). Predictions are accepted only by the instance that bowls the match.

### Redis (optional)

Every chat message is stored for good in Postgres (`chat_messages`). If the insert fails it waits in a retry queue (a Redis list, or memory when Redis is down too) and is stored once the database answers, still in send order and never twice. On top of that, chat keeps the latest `CHAT_HISTORY_SIZE` messages per match (default 100) for the chat socket's opening history. With `REDIS_URL` set they live in Redis, shared by every instance and kept across a deploy; without it, or while Redis is down, they live in the API's memory and chat keeps working. Locally, add `REDIS_URL=redis://localhost:6378` to `backend/.env` to use the Redis from `docker compose`. In production `REDIS_URL` carries a password (`rediss://` for TLS) and belongs only in the host's environment; keep the Redis port closed to the internet.

### AI commentary (optional)

Each ball carries `text`, a line built from its own data. With AI on, a ball also gets one AI-written line, generated after the ball is stored and sent, so the live feed never waits for it. The line is written once into the ball's row (`commentary`), so every fan sees the same line and replay returns it.

Only notable balls get an AI line: a four, a six, a wicket, the last ball of an over, and the ball that ends an innings or the match, about a third of all balls. This is a deliberate trade-off: free model quotas (15 requests a minute and 500 a day per model) cannot cover a ball every 2.4 s for long, so the AI goes where it adds the most. Up to two requests per match wait at once, and each model is warmed with one tiny request at startup. The model runs only while at least one signed-in fan is watching the match; balls bowled with no signed-in fan watching keep only their data-built line. A client without a token gets every ball live, with data-built lines.

Every line is checked before it is stored: one sentence of at most 20 words, no markup, and every number and player name must come from the ball's facts. A line that fails, a timeout (3 s) or a rate limit leaves the data-built line.

Set in `backend/.env`:

| Variable | Default | Meaning |
|---|---|---|
| `GEMINI_API_KEY` | unset | Google AI Studio key. Never commit it |
| `GROQ_API_KEY` | unset | Groq key (free at https://console.groq.com/keys), used by Ask the match. With neither key the app runs without AI. Never commit it |
| `AI_MODELS` | `gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemma-4-26b-a4b-it` | Models for every AI feature, tried in order. A model that answers 429 (rate limited) or 503 (overloaded) is skipped for 60 s or 30 s and the next one answers; each has its own free-tier quota |
| `COMMENTARY_ENABLED` | `false` | `true` turns AI commentary on |
| `COMMENTARY_MODELS` | `AI_MODELS` | A different model list for commentary only |

On Google's free tier, requests are used to improve Google's products, and the daily quota is shown at https://aistudio.google.com/rate-limit.

### Ask the match (optional)

A fan's question is answered from the match's stored data, never from the model's memory:

1. The backend builds a compact scorecard from the match state and every ball: batting and bowling cards, fall of wickets, extras, boundaries, runs per over and per phase, and the chase. Totals are worked out in code, so the model reads numbers and never adds them up.
2. The scorecard and the question go to the model, which is told to answer only from the scorecard and otherwise reply "The match data doesn't cover that."
3. Every number in the answer, in digits or words, must appear in the scorecard. An answer with any other number is replaced by that refusal.

Fans can also ask aloud with the microphone button, using the browser's own speech recognition (Chrome, Edge and Safari; the button is hidden in Firefox and Brave, which have no speech service). The words fill the box as they are heard, the question is sent when the fan stops speaking, and the answer is read out. In Chrome the audio goes to Google's speech service; no audio reaches this backend.

No vector database: a whole match fits in one prompt. Answers are cached per match, last ball and question, so the same question between two balls costs one request.

Ask runs on Groq by default, a provider commentary does not use, so questions never spend commentary's quota. Each model gets at most 6 s; a timeout, an error or a rate limit moves on to the next model, within 15 s in all. Models whose provider has no key are skipped.

| Variable | Default | Meaning |
|---|---|---|
| `ASK_ENABLED` | `false` | `true` turns Ask the match on (needs `GROQ_API_KEY` or `GEMINI_API_KEY`) |
| `ASK_MODELS` | `groq:openai/gpt-oss-120b,groq:openai/gpt-oss-20b,gemma-4-31b-it` | Models for questions, tried in order; `groq:<model>` goes to Groq. Each Groq model has its own free daily quota, and Gemma on Google is the last resort |

### Innings summary (optional)

When a ball ends an innings, the backend writes a summary of it:

1. Code picks the facts from the scorecard: total, overs, run rate, boundaries, extras, the top two batters, the best bowling, the biggest over, the top partnership, runs per phase, and the target or result.
2. The model gets only those facts and writes one sentence and three highlights in a fixed format.
3. The reply is checked: exactly three highlights, short lines, and every number must appear in the facts. A reply that fails is not stored.

A summary is stored once per innings and never regenerated; every fan reads the same text. It is sent on the live socket as an `innings-summary` frame and can be read any time from `GET /api/matches/:id/innings/:n/summary`. If writing it failed, the first fan to open it starts a new attempt, at most once a minute per innings.

| Variable | Default | Meaning |
|---|---|---|
| `SUMMARY_ENABLED` | `false` | `true` turns innings summaries on (needs `GROQ_API_KEY` or `GEMINI_API_KEY`) |
| `SUMMARY_MODELS` | `groq:openai/gpt-oss-120b,groq:openai/gpt-oss-20b,gemma-4-31b-it` | Models for summaries, tried in order. Each model gets 6 s, within 15 s in all |

### Chat moderation (optional model layer)

Every message is checked before anyone sees it, in two layers:

1. A word list in code (English and Hindi in Latin letters) blocks obvious abuse at once with 422, without a model call. It matches whole words after undoing disguises (`f*ck`, `sh1t`, `fuuuck`, `f u c k`), so names such as Cummins are never caught.
2. Every message that passes goes to the moderation models, whose verdict is final: blocked messages get 422 and are never stored or sent.

The fan waits for the verdict, so a message is never shown and then taken back. When no model can answer, the message is refused with 503 and `Retry-After` instead of being let through unchecked; the text stays in the fan's input. Verdicts are cached by text, so repeated messages cost one call. Without `MODERATION_ENABLED=true` only the word list runs.

| Variable | Default | Meaning |
|---|---|---|
| `MODERATION_ENABLED` | `false` | `true` turns the model layer on (needs `GROQ_API_KEY` or `GEMINI_API_KEY`) |
| `MODERATION_MODELS` | `groq:openai/gpt-oss-safeguard-20b,gemini-3.1-flash-lite,groq:openai/gpt-oss-20b` | Models for chat checks, tried in order. Each model gets 2.5 s, within 5 s in all |

On free tiers the model quota caps how many messages a minute chat can accept: past it, fans get 503 until a model frees up.

### WebSocket messages

Balls arrive as `type: "ball"`:

```json
{ "type": "ball", "seq": 4821, "matchId": "…", "innings": 1, "over": 12, "ball": 3, "overBall": "11.3",
  "bowler": { "id": "…", "name": "Jasprit Bumrah" }, "batter": { "id": "…", "name": "Travis Head" },
  "batterRuns": 4, "extras": 0, "extraType": null, "wicketType": null, "label": "4",
  "text": "11.3 Jasprit Bumrah to Travis Head, FOUR", "score": { "runs": 98, "wickets": 2, "overs": "11.3" },
  "scorebug": {
    "striker": { "playerId": "…", "name": "Travis Head", "runs": 34, "balls": 21, "fours": 5, "sixes": 1, "strikeRate": 161.9 },
    "nonStriker": { "playerId": "…", "name": "Steve Smith", "runs": 12, "balls": 15, "fours": 1, "sixes": 0, "strikeRate": 80 },
    "bowler": { "playerId": "…", "name": "Jasprit Bumrah", "overs": "2.3", "runs": 18, "wickets": 1, "economy": 7.2 },
    "partnership": { "runs": 41, "balls": 30 }, "runRate": 8.52, "projected": 170,
    "target": null, "required": null, "freeHit": false } }
```

`scorebug` holds the figures after the ball, for that ball's innings, so a live scoreboard updates from the feed alone. `striker` is the batter on strike for the next ball. `commentary` is the ball's AI line, or `null`.

After a client sends `{"type":"commentary","token":"<access token>"}`, it also receives each ball's AI line, after the ball:

```json
{ "type": "commentary", "matchId": "…", "ballSeq": 4821, "text": "Head steps out and lofts Bumrah over long-on for four." }
```

`ballSeq` names the ball; these frames carry no `seq`, so they never change the ball order. The first opt-in also sends the line of the `since` ball, which a client may have missed while disconnected. The client sends the message again with a fresh token before the old one expires (15 minutes).

When an innings summary is written, every socket of the match receives it once:

```json
{ "type": "innings-summary", "matchId": "…", "innings": 1, "summary": "…", "highlights": ["…", "…", "…"], "createdAt": "…" }
```

It carries no `seq` either, and a reconnecting client reads a summary it missed over HTTP.

For migrations against hosted Supabase, put its session-pooler URL in `backend/.env` as `DIRECT_URL` and pass it with `pnpm prisma db migrate --db`. Keep `DATABASE_URL` there pointed at local Postgres.

## Deploying

The backend runs on one Linux server with Docker Compose (`deploy/`): the API, Caddy for HTTPS and WebSocket proxying (it gets the Let's Encrypt certificate itself), and Redis. Only Caddy publishes ports (80 and 443). The frontend deploys to Vercel.

On the server (Docker installed, ports 80 and 443 open, a DNS name pointing at it):

```bash
git clone https://github.com/Pratik5252/krikbuzz-live.git ~/krikbuzz && cd ~/krikbuzz
cp deploy/.env.example deploy/.env   # fill in the secrets; never commit it
docker compose -f deploy/docker-compose.yml up -d --build
```

Redeploy after a push with `deploy/deploy.sh` (pull, rebuild, restart). The API restarts for a few seconds; fans' sockets reconnect and replay the balls they missed.

| Variable (`deploy/.env`) | Purpose |
|---|---|
| `API_HOST` | The server's DNS name; Caddy gets the certificate for it |
| `FRONTEND_ORIGIN` | The Vercel URL, allowed by CORS |
| `DATABASE_URL`, `JWT_SECRET` | As in `backend/.env` |
| `REDIS_PASSWORD` | Password for the Redis container, which is not reachable from outside |
| AI variables | As in `backend/.env`; optional (`ASK_*`, `COMMENTARY_*`, `MODERATION_*`, `SUMMARY_*`) |

Compose sets `TRUST_PROXY_HOPS=1` so rate limits see the client's address behind Caddy. On Vercel, set the project root to `frontend`, `VITE_API_URL=https://<API_HOST>` and `VITE_WS_URL=wss://<API_HOST>/ws`, and point the `/api/auth` rewrite in `frontend/vercel.json` at the same host.
