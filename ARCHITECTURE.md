# Krikbuzz Live: architecture

This document describes how Krikbuzz Live is built and how its parts talk to each other. It is updated as the design evolves.

## System overview

```mermaid
flowchart LR
    subgraph Client["Fan's browser (React + Vite, on Vercel)"]
        UI["Scoreboard, ball feed,<br/>predictions, chat, Ask the match"]
    end

    subgraph Server["NestJS backend (always-on host)"]
        API["REST API<br/>/api/*"]
        HUB["WebSocket hub<br/>/ws"]
        SIM["Ball simulator<br/>match demo"]
    end

    DB[("PostgreSQL<br/>via Prisma")]
    LLM["AI models<br/>(Groq, Google AI Studio)"]

    UI -- "HTTPS + Bearer token" --> API
    UI <-- "WebSocket, JSON messages" --> HUB
    SIM -- "1. insert ball" --> DB
    SIM -- "2. broadcast ball" --> HUB
    API --> DB
    HUB -- "replay: memory first,<br/>DB on a miss" --> DB
    HUB -. "ball event" .-> COM["Commentary<br/>service"]
    COM -. "a line per notable ball,<br/>while a signed-in fan watches" .-> LLM
    COM -- "UPDATE commentary" --> DB
    COM -- "commentary frame" --> HUB
    API -. "Ask the match, moderation" .-> LLM
    HUB -. "innings ended" .-> SUM["Innings summary<br/>service"]
    SUM -. "one call per innings" .-> LLM
    SUM -- "INSERT once" --> DB
    SUM -- "innings-summary frame" --> HUB
```

## Technology

| Layer | Choice |
|---|---|
| Frontend | React built with Vite, deployed on Vercel; TanStack Query, Tailwind v4, shadcn/ui (Radix) |
| Backend | NestJS on Node.js, TypeScript |
| Realtime | Plain WebSocket through `WsAdapter` (`@nestjs/platform-ws`), not Socket.IO |
| Validation | DTOs with `class-validator`, global `ValidationPipe` |
| Database | PostgreSQL on Supabase (free plan); PostgreSQL 17 in Docker for development |
| ORM | Prisma, with `$queryRaw` for complex queries |
| Repository | One pnpm workspace holding the frontend, backend and shared code |
| Backend hosting | One always-on EC2 server with Docker Compose and Caddy; not a host that sleeps when idle |

## Components

| Component | Responsibility |
|---|---|
| Simulator | `SimulatorService`: one runner per live match, a ball every 2-2.8 s (at most 3 s apart), `demo` looping forever. Admins create, start, stop and restart matches. |
| Probability engine | `engine/outcome-model.ts`: phase base rates scaled by skill and situation; `engine/bowler-selection.ts`. |
| Rules engine | `engine/match-engine.ts`: ICC rules, ball by ball, with no randomness, so stored balls rebuild the same match. |
| Match state | Each runner holds its match's state and every ball event in memory; a restart rebuilds them from `ball_records`. |
| Database layer | `MatchesRepository`: each ball, with the innings and over rows it opens or closes, in one transaction; `seq` from a PostgreSQL sequence. |
| WebSocket hub | `LiveGateway` and `LiveHubService`: rooms by match id or slug, join-buffer-flush replay, heartbeat and slow-socket drop. |
| Read side | `MatchesService`: live matches from memory, finished ones from an LRU cache, a miss loads once however many fans ask. |
| Event bus | `MatchEventsService`: the in-process channel from simulator to hub, cache and AI services; Redis pub/sub plugs in here to run more than one instance. |
| AI client | `core/ai`: one client from `GEMINI_API_KEY`, `GROQ_API_KEY` and `AI_MODELS` (a list tried in order; `groq:` names go to Groq), null with neither key. A 429 or 503 pauses that model and the next one answers; when every model is paused it raises `RateLimitedError`. No retries otherwise. |
| Commentary | `CommentaryService`: listens to the bus; while a signed-in fan watches (a socket that sent its token), asks the model for a line on each notable ball (4, 6, wicket, end of an over, innings or match), checks it against the ball's facts, writes it once on the ball row and publishes a `commentary` frame; up to two requests per match at once; the AI client skips a model for 60 s after a 429 or 30 s after a 503 and tries the next. |
| Scorecard | `MatchesService.scorecard()`: the full scorecard from the match view, cached per match and latest `seq`; served at `GET /api/matches/:id/scorecard` and shown in the scorebug's popup. Ask sends the same object to its model. |
| Ask the match | `AskService`: builds a scorecard JSON from the match view (cards, fall of wickets, per-over and per-phase totals, the chase), sends it with the question to its own models (`ASK_MODELS`: two Groq models, then Gemma; 6 s each, a failure moves on), and replaces any answer holding a number the scorecard lacks with a fixed refusal. Answers cached by match, last `seq` and question; 5 questions per fan a minute; 503 with `Retry-After` while the models are busy. |
| Innings summary | `InningsSummaryService`: listens to the bus; when a ball ends an innings, picks the facts in code (`factsOf`), asks its models (`SUMMARY_MODELS`, the same chain as Ask) for a sentence and three highlights, checks the shape and every number, stores the result once in `innings_summaries` and publishes an `innings-summary` frame. A summary that failed is retried when a fan opens it, at most once a minute per innings. |
| REST API | Auth, matches, balls, predictions, leaderboard, chat, Ask the match, innings summaries. Every error leaves through `HttpErrorFilter` (`core/http`) in one JSON shape: `statusCode`, `error`, `message`, optional `details` and `code`, `path`, `timestamp`; a 500 is logged and its cause never sent. |
| Frontend | Loads the match and its balls over HTTP, then follows the WebSocket from the newest `seq`; each ball updates the feed, the over strip and the scorebug. The call card works out the open over from the latest ball; the table and the fan's calls are refetched after each over; chat has its own socket while it is on screen. |

## Live path: one ball reaches every fan

The ball is written before it is broadcast, so a fan can never see a ball that replay cannot return. Fan-out reads nothing from the database: the ball is already in memory.

```mermaid
sequenceDiagram
    participant S as Simulator
    participant DB as PostgreSQL
    participant H as WebSocket hub
    participant F as Fans of demo

    S->>S: generate delivery
    S->>DB: INSERT ball (seq from sequence)
    DB-->>S: committed, seq = 103
    S->>H: broadcast ball 103
    loop every socket in rooms["demo"]
        H->>F: {"type": "ball", "seq": 103, ...}
    end
```

If the insert fails, nothing is broadcast. The `seq` value is used up and leaves a gap, which is harmless because replay selects `seq > since`.

## AI commentary: a line per notable ball, after the ball

The ball is already stored and sent when commentary starts, so the model never delays the feed.

```mermaid
sequenceDiagram
    participant S as Simulator
    participant B as Event bus
    participant H as WebSocket hub
    participant C as Commentary
    participant M as Gemini
    participant DB as PostgreSQL
    participant F as Signed-in fan

    S->>B: ball 103 (already in DB)
    B->>H: ball 103
    H->>F: {"type":"ball","seq":103,"text":"...","commentary":null}
    B->>C: ball 103
    C->>C: signed-in watcher? none running? not paused?
    C->>M: system prompt + ball facts as JSON (3 s timeout)
    M-->>C: one line
    C->>C: check: one line, 20 words, numbers and names from the facts
    C->>DB: UPDATE ball_records SET commentary WHERE seq = 103 AND commentary IS NULL
    C->>B: commentary for ball 103
    B->>H: commentary frame
    H->>F: {"type":"commentary","ballSeq":103,"text":"..."}
```

A socket opts in after it opens by sending `{"type":"commentary","token":"..."}`; the token is checked like a bearer token and counts until it expires. Replay returns stored lines with their balls, and the first opt-in also sends the line of the `since` ball.

## Reconnect replay: missed balls, in order, before live ones

A reconnecting fan opens `/ws?matchId=demo&since=<last seq>`. The socket joins the match first and buffers live balls while the history is read, so no ball is lost and none arrives out of order. For a running match the history comes from the simulator's memory; only a finished match not yet cached is read from the database.

```mermaid
sequenceDiagram
    participant C as Reconnecting fan
    participant H as WebSocket hub
    participant DB as PostgreSQL
    participant S as Simulator

    C->>H: connect /ws?matchId=demo&since=100
    H->>H: add socket to rooms["demo"], mode = replaying
    H->>DB: balls WHERE seq > 100 (memory first)
    S->>H: live ball 103 arrives
    H->>H: hold 103 in this socket's buffer
    DB-->>H: balls 101, 102 (or 101, 102, 103)
    H->>C: 101, 102 (and 103 if returned)
    H->>H: flush buffer, skip seq <= last sent
    H->>C: 103 (only if not already sent)
    H->>H: mode = live
```

## Data model

The schema is defined in `backend/src/prisma/contract.prisma`. `ball_records` is the event log; scores and stats are derived from it. Each `demo` loop is a new `matches` row found by `slug`.

```mermaid
erDiagram
    user_types ||--o{ users : "role"
    users ||--o{ auth_sessions : "refresh tokens, rotated per login family"
    teams ||--o{ players : "squad"
    players ||--o| player_skills : "simulator inputs"
    teams ||--o{ matches : "team A / team B / toss / result"
    matches ||--o{ innings : "1st, 2nd"
    teams ||--o{ innings : "batting / bowling"
    innings ||--o{ overs : "1..20"
    players ||--o{ overs : "bowler"
    overs ||--o{ ball_records : "deliveries"
    innings ||--o{ ball_records : ""
    matches ||--o{ ball_records : "replay by seq"
    players ||--o{ ball_records : "batter / non-striker / dismissed"
    users ||--o{ predictions : "one call per over"
    matches ||--o{ predictions : ""
    users ||--o{ match_scores : "points per match"
    matches ||--o{ match_scores : "leaderboard"
    users ||--o{ chat_messages : "author"
    matches ||--o{ chat_messages : "kept for good"
    matches ||--o{ innings_summaries : "one per innings, written once"
```

## Repository layout

```
Krikbuzz/
├── backend/                 NestJS API
│   ├── src/
│   │   ├── core/            shared infrastructure, no feature code
│   │   │   ├── ws/          close codes, query parsing, heartbeat, socket rooms
│   │   │   ├── redis/       one optional connection from REDIS_URL (null without it)
│   │   │   ├── ai/          one optional text model from GEMINI_API_KEY (null without it)
│   │   │   ├── http/        the global error filter: one JSON shape for every error
│   │   │   └── cache/       LRU cache
│   │   ├── modules/         one folder per feature, as in the frontend
│   │   │   ├── auth/        signup, login, refresh, logout, me; RolesGuard
│   │   │   ├── users/       users and roles repository
│   │   │   ├── health/      GET /api/health
│   │   │   ├── matches/     simulator engine, match and ball routes, /ws
│   │   │   ├── predictions/ over calls, scoring, leaderboard
│   │   │   ├── chat/        send route with moderation, /ws/chat, bounded history
│   │   │   ├── commentary/  one AI line per notable ball, checked and stored
│   │   │   ├── ask/         Ask the match: scorecard, prompt, number check
│   │   │   └── summary/     AI innings summary: facts in code, written once
│   │   └── prisma/          contract.prisma, db client, PrismaModule (shared, not a feature)
│   ├── migrations/app/      Prisma migrations
│   ├── seed/seed.sql        roles, IND and AUS squads, admin promotion
│   └── test/                e2e tests
├── frontend/                React + Vite
│   └── src/
│       ├── app/             router, app shell, not-found page
│       ├── modules/         one folder per feature
│       │   ├── auth/        auth store (token in memory), form, sheet, pages
│       │   ├── admin/       simulator page for admins
│       │   └── match/       match page: scorebug, feed, call card, table, chat
│       ├── components/      shared components; ui/ holds shadcn components
│       └── lib/             API client
├── deploy/                  production: docker-compose.yml (API, Caddy, Redis), Caddyfile, deploy.sh
├── ARCHITECTURE.md          this document
└── pnpm-workspace.yaml      backend, frontend, packages/* (empty: shared code later)
```

### Inside a backend module

Each module keeps `<name>.module.ts` at its root. Controllers, services, types, DTOs, utils, guards and decorators each go in a folder named for their kind; everything else (repositories, stores, providers) sits directly in the module folder. A module creates only the folders it uses. Tests sit beside the file they test as `*.spec.ts`.

| Folder | What it holds |
| --- | --- |
| `controllers/` | HTTP routes: read the request, call a service, pick the status code |
| `services/` | Business logic; no HTTP objects |
| `types/` | Interfaces and types the module shares |
| `dto/` | Request bodies and queries, validated at runtime |
| `guards/`, `decorators/` | Route guards and their decorators |
| module root | `*.repository.ts` and `*.store.ts` (the only files that query the database), `*.provider.ts` |
| `utils/` | Small helpers with no state |
| `engine/` | Pure logic with no NestJS or database code (the simulator in `matches`) |

```
backend/src/modules/
├── auth/
│   ├── auth.module.ts
│   ├── controllers/auth.controller.ts       /api/auth/signup, login, refresh, logout, me
│   ├── services/credentials.service.ts      sign up and sign in
│   ├── auth-session.store.ts                refresh tokens in auth_sessions
│   ├── jwt-auth.provider.ts                 loads the user for each Bearer token
│   ├── guards/roles.guard.ts                @Roles() check, with its spec
│   ├── decorators/roles.decorator.ts
│   ├── utils/refresh-cookie.ts
│   ├── types/auth.types.ts
│   └── dto/                                 signup.dto.ts, login.dto.ts
├── users/
│   ├── users.module.ts
│   ├── users.repository.ts                  users and roles
│   └── types/user.types.ts                  AuthUser, Role
├── health/
│   └── controllers/health.controller.ts     /api/health, with its spec
└── matches/
    ├── matches.module.ts
    ├── controllers/                         matches.controller.ts: /api/matches, /:id, /:id/balls
    │                                        simulation.controller.ts: admin create and /:id/simulate
    ├── services/                            simulator.service.ts: runs live matches, one ball per tick
    │                                        matches.service.ts: read side, memory then LRU then DB
    │                                        live-hub.service.ts: rooms, replay, commentary opt-in, frames; match-events.service.ts: bus
    │                                        teams.service.ts: line-ups, read once
    ├── matches.repository.ts                matches, innings, overs, ball_records
    ├── live.gateway.ts                      WS /ws?matchId=&since=, commentary opt-in message
    ├── types/match.types.ts                 the ball event and match responses
    ├── utils/                               ball-event.ts, rebuild.ts, summary.ts
    ├── dto/                                 create-match, simulate, balls query
    └── engine/                              pure TypeScript
        ├── match-engine.ts                  laws of the game, ball by ball
        ├── outcome-model.ts                 odds of each outcome
        ├── bowler-selection.ts              bowler per over
        ├── formats.ts                       T20 and ODI rules, base rates
        ├── snapshot.ts                      scoreboard numbers
        ├── play.ts, rng.ts, types.ts, test-teams.ts
        └── match-engine.spec.ts
├── predictions/
│   ├── predictions.module.ts
│   ├── controllers/                         predictions.controller.ts: POST and GET /:id/predictions
│   │                                        leaderboard.controller.ts: GET /:id/leaderboard
│   ├── services/                            predictions.service.ts: the lock, checked before and after the insert
│   │                                        scoring.service.ts: scores each over, one at a time per match
│   │                                        leaderboard.service.ts: top 20 cached per match, your rank
│   ├── predictions.repository.ts            predictions, match_scores (scoring is one raw SQL statement)
│   ├── utils/                               buckets.ts (points), open-over.ts (which over is open)
│   ├── types/prediction.types.ts
│   └── dto/create-prediction.dto.ts
└── chat/
    ├── chat.module.ts
    ├── chat-messages.repository.ts          chat_messages: insert ON CONFLICT DO NOTHING
    ├── controllers/chat.controller.ts       POST and GET /:id/chat
    ├── chat.gateway.ts                      WS /ws/chat?matchId=
    ├── services/                            chat.service.ts: moderate, store, send, history, expiry after the match
    │                                        chat-archive.service.ts: insert, retry queue (Redis, then memory)
    │                                        moderation.service.ts: word list, then the model's verdict
    │                                        chat-hub.service.ts: rooms, history then live, no repeats
    │                                        redis-chat.store.ts: LPUSH + LTRIM + EXPIRE, memory as fallback
    │                                        memory-chat.store.ts: bounded list per match
    ├── guards/user-throttler.guard.ts       rate limit per fan, not per IP
    ├── utils/                               word-filter.ts (whole words, disguises undone), moderation-prompt.ts
    ├── types/chat.types.ts                  ChatMessage, frames, the ChatStore interface
    └── dto/create-chat-message.dto.ts
└── commentary/
    ├── commentary.module.ts
    ├── services/commentary.service.ts       gates, model call, check, store, publish
    ├── utils/                               facts.ts (what a line may use), prompt.ts, validate.ts
    └── types/commentary.types.ts            CommentaryFacts
└── summary/
    ├── summary.module.ts
    ├── controllers/innings-summary.controller.ts  GET /:id/innings/:n/summary (public)
    ├── services/innings-summary.service.ts  innings end, single-flight attempt, cooldown, store, publish
    ├── innings-summary.repository.ts        innings_summaries: insert ON CONFLICT DO NOTHING, read back
    ├── utils/                               facts.ts (what the summary may use), prompt.ts (format and checks)
    └── types/summary.types.ts               InningsSummaryView, the frame

backend/src/core/
├── ws/                                      close-codes.ts, socket-query.ts, heartbeat.ts, socket-rooms.ts
├── redis/                                   redis.module.ts (global, token REDIS), redis.factory.ts
├── ai/                                      ai.module.ts (global, token AI), ai.factory.ts, chain.model.ts, groq.ts, grounding.ts, ai.types.ts
├── http/                                    http-error.filter.ts: one JSON shape for every error, with its spec
└── cache/lru-cache.ts
```

## Deployment

```mermaid
flowchart LR
    Fan["Fan's phone"] -- "static files, /api/auth/*" --> Vercel["Vercel<br/>React build"]
    Vercel -- "rewrite /api/auth/*" --> Caddy
    Fan -- "other /api (Bearer) and wss /ws" --> Caddy
    subgraph EC2["EC2 t4g.small, ap-south-1 (Docker Compose)"]
        Caddy["Caddy<br/>HTTPS :443, Let's Encrypt"] --> API["NestJS API :3000"]
        API --> Redis[("Redis<br/>chat history")]
    end
    API --> PG[("Supabase PostgreSQL<br/>ap-south-1")]
```

The backend runs on one EC2 server at the DuckDNS name `krikbuzzz-api.duckdns.org`. Docker Compose runs Caddy, the API and Redis; only Caddy publishes ports (80, 443). Caddy holds the TLS certificate, so fans connect with `https://` and `wss://`, and forwards to the API on the Compose network. A redeploy is `deploy/deploy.sh`: pull, rebuild the image on the server, restart.

The frontend and backend are on different domains, so NestJS allows the Vercel origin through CORS, and the frontend reads the API and WebSocket URLs from configuration.

Auth calls (`/api/auth/*`) go through a Vercel rewrite so the httpOnly refresh cookie is first-party to the frontend's site; Safari would otherwise drop it as a third-party cookie. Every other API call carries the Bearer access token straight to the backend, and the WebSocket connects directly. In production the frontend reads the backend's origin from `VITE_API_URL` and the socket from `VITE_WS_URL`. Locally, Vite's dev-server proxy forwards all of `/api` and `/ws`.

## Trade-offs

| Choice | What it buys | What it costs |
|---|---|---|
| Store each ball before broadcasting it | Replay can never miss a ball a fan saw; `seq` comes from a PostgreSQL sequence, so order is total | One database round trip before fan-out; a failed insert means the ball is not sent and leaves a harmless `seq` gap |
| Replay from memory, join first and buffer live balls | A reconnect reads nothing from the database for a running match, and no ball arrives twice or out of order | Each live match keeps every ball in memory; a finished match not yet cached is read from the database once |
| One backend instance | Simulator, hub and match state share one process: no coordination, simple deploys | One server is a single point of failure and a ceiling. The event bus is the seam where Redis pub/sub plugs in to run more |
| Plain WebSocket, not Socket.IO | Small frames, any client can connect, the message format is ours | Rooms, heartbeats, replay and reconnect backoff are written by hand |
| AI runs after the ball, never before | The feed never waits for a model; a slow or failing model only means a plain line | Commentary only on notable balls, and only while a signed-in fan watches, to stay within free quotas |
| Ask the match sends the whole scorecard and checks every number | No vector database; an answer with a number the data lacks is replaced by a refusal | Fair questions are sometimes refused; a long match makes a bigger prompt |
| Chat moderation: word list, then a model on every message, failing closed | Abuse is never shown and then taken back | Chat stops with 503 while no model can answer; the quota caps messages per minute |
| Chat stored in Postgres with a retry queue (Redis, then memory) | Every message is kept, in order, never twice, through a database blip | A restart during a database outage loses what was queued in memory |
| Innings summary from facts picked in code, written once | Few tokens, no sums done by the model, every fan reads the same text | If every model fails, there is no summary until a fan opens it after a one-minute cooldown |
| Access token in memory, refresh token in an httpOnly cookie behind a Vercel rewrite | Tokens are out of reach of page scripts; Safari keeps the cookie | Auth calls take an extra hop through Vercel |
| A new match row for every demo loop | Each match has its own clean feed, table and chat | The leaderboard and chat start empty every loop |
| DuckDNS name for the API | Free HTTPS without buying a domain | Some ad blockers (Brave Shields) block the socket; a custom domain fixes it |
