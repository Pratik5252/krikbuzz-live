-- Krikbuzz seed data: user roles, India and Australia T20I squads with simulator
-- skills, and the admin promotion (D29, D31).
--
-- Safe to run more than once: every insert updates the existing row instead of
-- duplicating it, so editing a skill here and re-running re-tunes the simulator.
--
-- Local Docker (from backend/):
--   docker compose cp seed/seed.sql db:/tmp/seed.sql
--   docker compose exec db psql -U krikbuzz -d krikbuzz -v ON_ERROR_STOP=1 -f /tmp/seed.sql
-- Supabase: paste this file into the SQL editor, or
--   psql "<DIRECT_URL from .env.supabase>" -v ON_ERROR_STOP=1 -f seed/seed.sql
--
-- Enums (PlayerType, BowlingStyle, MatchStatus, ...) are text columns with CHECK
-- constraints, not tables, so they have no rows to seed. user_types is the only
-- lookup table.
--
-- Names, roles, batting orders and bowling styles are real T20I line-ups.
-- Skills (0-100) are our own estimates for the simulator, not official ratings.
-- Ids are fixed UUIDv7 literals: PostgreSQL 17 has no uuidv7(), and fixed ids
-- keep reruns stable.

BEGIN;

-- ---------- Roles ----------

INSERT INTO user_types (type) VALUES ('FAN'), ('ADMIN')
ON CONFLICT (type) DO NOTHING;

-- ---------- Teams ----------

INSERT INTO teams (id, name, code, updated_at) VALUES
  ('01950000-0000-7000-8000-000000000001', 'India',     'IND', now()),
  ('01950000-0000-7000-8000-000000000002', 'Australia', 'AUS', now())
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, active = true, updated_at = now();

-- ---------- Players and skills ----------
-- bowling_order: 1-5 for the five bowlers who share the 20 overs (4 each); null
-- for players who don't bowl in this line-up (D26).
-- Columns: id, team, batting_order, name, type, bowling_order,
--          batting, aggression, bowling, control, bowling_style

CREATE TEMP TABLE seed_players (
  id uuid, team text, batting_order int, name text, type text, bowling_order int,
  batting int, aggression int, bowling int, control int, bowling_style text
) ON COMMIT DROP;

INSERT INTO seed_players VALUES
  -- India
  ('01950000-0001-7000-8000-000000000001', 'IND',  1, 'Abhishek Sharma',      'BATTER',        NULL, 82, 95, 40, 55, 'SPIN'),
  ('01950000-0001-7000-8000-000000000002', 'IND',  2, 'Shubman Gill',         'BATTER',        NULL, 86, 70,  5, 20, 'SPIN'),
  ('01950000-0001-7000-8000-000000000003', 'IND',  3, 'Suryakumar Yadav',     'BATTER',        NULL, 88, 92,  5, 20, 'SPIN'),
  ('01950000-0001-7000-8000-000000000004', 'IND',  4, 'Tilak Varma',          'BATTER',        NULL, 82, 80, 30, 50, 'SPIN'),
  ('01950000-0001-7000-8000-000000000005', 'IND',  5, 'Sanju Samson',         'WICKET_KEEPER', NULL, 80, 88,  0,  0, 'SPIN'),
  ('01950000-0001-7000-8000-000000000006', 'IND',  6, 'Hardik Pandya',        'ALL_ROUNDER',      3, 78, 88, 72, 70, 'PACE'),
  ('01950000-0001-7000-8000-000000000007', 'IND',  7, 'Shivam Dube',          'ALL_ROUNDER',   NULL, 72, 90, 45, 50, 'PACE'),
  ('01950000-0001-7000-8000-000000000008', 'IND',  8, 'Axar Patel',           'ALL_ROUNDER',      4, 65, 75, 80, 85, 'SPIN'),
  ('01950000-0001-7000-8000-000000000009', 'IND',  9, 'Arshdeep Singh',       'BOWLER',           2, 15, 40, 84, 78, 'PACE'),
  ('01950000-0001-7000-8000-00000000000a', 'IND', 10, 'Varun Chakaravarthy',  'BOWLER',           5,  8, 30, 85, 80, 'SPIN'),
  ('01950000-0001-7000-8000-00000000000b', 'IND', 11, 'Jasprit Bumrah',       'BOWLER',           1, 15, 30, 96, 94, 'PACE'),
  -- Australia
  ('01950000-0002-7000-8000-000000000001', 'AUS',  1, 'Travis Head',          'BATTER',        NULL, 85, 94, 30, 50, 'SPIN'),
  ('01950000-0002-7000-8000-000000000002', 'AUS',  2, 'Mitchell Marsh',       'ALL_ROUNDER',   NULL, 80, 88, 55, 55, 'PACE'),
  ('01950000-0002-7000-8000-000000000003', 'AUS',  3, 'Josh Inglis',          'WICKET_KEEPER', NULL, 78, 85,  0,  0, 'SPIN'),
  ('01950000-0002-7000-8000-000000000004', 'AUS',  4, 'Glenn Maxwell',        'ALL_ROUNDER',      5, 78, 95, 68, 65, 'SPIN'),
  ('01950000-0002-7000-8000-000000000005', 'AUS',  5, 'Tim David',            'BATTER',        NULL, 72, 95, 10, 20, 'SPIN'),
  ('01950000-0002-7000-8000-000000000006', 'AUS',  6, 'Marcus Stoinis',       'ALL_ROUNDER',   NULL, 74, 88, 62, 60, 'PACE'),
  ('01950000-0002-7000-8000-000000000007', 'AUS',  7, 'Cameron Green',        'ALL_ROUNDER',   NULL, 75, 78, 65, 62, 'PACE'),
  ('01950000-0002-7000-8000-000000000008', 'AUS',  8, 'Pat Cummins',          'BOWLER',           2, 35, 55, 86, 84, 'PACE'),
  ('01950000-0002-7000-8000-000000000009', 'AUS',  9, 'Nathan Ellis',         'BOWLER',           3, 20, 45, 80, 78, 'PACE'),
  ('01950000-0002-7000-8000-00000000000a', 'AUS', 10, 'Adam Zampa',           'BOWLER',           4, 10, 30, 86, 84, 'SPIN'),
  ('01950000-0002-7000-8000-00000000000b', 'AUS', 11, 'Josh Hazlewood',       'BOWLER',           1, 10, 25, 88, 90, 'PACE');

-- Teams are matched by code, so this works even if a team row was created
-- elsewhere with another id. A player's slot is (team, batting_order).
INSERT INTO players (id, name, team_id, type, batting_order, bowling_order, updated_at)
SELECT s.id, s.name, t.id, s.type, s.batting_order, s.bowling_order, now()
FROM seed_players s
JOIN teams t ON t.code = s.team
ON CONFLICT (team_id, batting_order) DO UPDATE SET
  name = EXCLUDED.name,
  type = EXCLUDED.type,
  bowling_order = EXCLUDED.bowling_order,
  active = true,
  updated_at = now();

INSERT INTO player_skills (player_id, batting, aggression, bowling, control, bowling_style, updated_at)
SELECT p.id, s.batting, s.aggression, s.bowling, s.control, s.bowling_style, now()
FROM seed_players s
JOIN teams t ON t.code = s.team
JOIN players p ON p.team_id = t.id AND p.batting_order = s.batting_order
ON CONFLICT (player_id) DO UPDATE SET
  batting = EXCLUDED.batting,
  aggression = EXCLUDED.aggression,
  bowling = EXCLUDED.bowling,
  control = EXCLUDED.control,
  bowling_style = EXCLUDED.bowling_style,
  updated_at = now();

-- ---------- Admin (D29) ----------
-- password_hash must be a scrypt hash made by the app, so the admin first signs
-- up through POST /api/auth/signup. This only promotes that account.

DO $$
BEGIN
  UPDATE users
  SET user_type_id = (SELECT id FROM user_types WHERE type = 'ADMIN'), updated_at = now()
  WHERE email = 'admin01@gamil.com';
  IF NOT FOUND THEN
    RAISE NOTICE 'admin01@gamil.com has not signed up yet: sign up, then run this file again';
  END IF;
END $$;

COMMIT;
