-- Project controls and site logs: trades, RFIs, submittals, changes, meetings, milestones, safety ledger, weather ledger.

CREATE TABLE trades (
  id               serial PRIMARY KEY,
  project_id       integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name             text NOT NULL,              -- the trade, e.g. Electrical
  company          text,                       -- who does it on this job
  contact          text,
  phone            text,
  email            text,
  licence_no       text,
  insurance_expiry date,
  active           boolean NOT NULL DEFAULT true,
  notes            text,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trades_project ON trades (project_id);

-- one thread of comments / official answers / status events for any record (rfi, submittal, change)
CREATE TABLE record_notes (
  id          serial PRIMARY KEY,
  project_id  integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  record_type text NOT NULL,
  record_id   integer NOT NULL,
  user_id     integer REFERENCES users(id) ON DELETE SET NULL,
  kind        text NOT NULL DEFAULT 'comment' CHECK (kind IN ('comment','official','event')),
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX record_notes_rec ON record_notes (record_type, record_id, created_at);

-- files can hang off any record too
ALTER TABLE files ADD COLUMN record_type text;
ALTER TABLE files ADD COLUMN record_id integer;
CREATE INDEX files_record ON files (record_type, record_id);

CREATE TABLE rfis (
  id              serial PRIMARY KEY,
  project_id      integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number          integer NOT NULL,
  subject         text NOT NULL,
  question        text,
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','closed','void')),
  ball_in_court   integer REFERENCES users(id) ON DELETE SET NULL,
  trade_id        integer REFERENCES trades(id) ON DELETE SET NULL,
  spec_section    text,
  drawing_ref     text,
  location_id     integer REFERENCES locations(id) ON DELETE SET NULL,
  due_date        date,
  cost_impact     text NOT NULL DEFAULT 'tbd' CHECK (cost_impact IN ('none','yes','tbd')),
  cost_amount     numeric(14,2),
  schedule_impact text NOT NULL DEFAULT 'tbd' CHECK (schedule_impact IN ('none','yes','tbd')),
  schedule_days   integer,
  answered_at     timestamptz,
  closed_at       timestamptz,
  created_by      integer REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number)
);

CREATE TABLE submittals (
  id               serial PRIMARY KEY,
  project_id       integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number           integer NOT NULL,
  title            text NOT NULL,
  spec_section     text,
  kind             text NOT NULL DEFAULT 'product_data',
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','in_review','approved','approved_noted','revise','rejected','closed')),
  revision         integer NOT NULL DEFAULT 0,
  trade_id         integer REFERENCES trades(id) ON DELETE SET NULL,
  ball_in_court    integer REFERENCES users(id) ON DELETE SET NULL,
  submit_by        date,
  due_date         date,                       -- when the reviewer must respond
  required_on_site date,
  lead_time_days   integer,
  description      text,
  created_by       integer REFERENCES users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number)
);

-- Change events become change orders when approved
CREATE TABLE changes (
  id            serial PRIMARY KEY,
  project_id    integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number        integer NOT NULL,
  title         text NOT NULL,
  description   text,
  reason        text NOT NULL DEFAULT 'other',
  scope         text NOT NULL DEFAULT 'tbd' CHECK (scope IN ('in_scope','out_of_scope','tbd')),
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected','void')),
  trade_id      integer REFERENCES trades(id) ON DELETE SET NULL,
  rfi_id        integer REFERENCES rfis(id) ON DELETE SET NULL,
  rom           numeric(14,2),                 -- rough order of magnitude, used until there are line items
  schedule_days integer,
  co_number     integer,                       -- assigned when approved
  due_date      date,
  decided_at    timestamptz,
  created_by    integer REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number)
);
CREATE TABLE change_lines (
  id          serial PRIMARY KEY,
  change_id   integer NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
  description text NOT NULL,
  qty         numeric(14,3) NOT NULL DEFAULT 1,
  unit        text,
  unit_cost   numeric(14,2) NOT NULL DEFAULT 0
);

CREATE TABLE meetings (
  id           serial PRIMARY KEY,
  project_id   integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number       integer NOT NULL,
  title        text NOT NULL,
  series       text,                           -- e.g. Weekly site meeting
  meeting_date date NOT NULL,
  start_time   time,
  end_time     time,
  location     text,
  status       text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','held','cancelled')),
  notes        text,
  created_by   integer REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number)
);
CREATE TABLE meeting_attendees (
  id         serial PRIMARY KEY,
  meeting_id integer NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  user_id    integer REFERENCES users(id) ON DELETE SET NULL,
  name       text NOT NULL,
  company    text,
  present    boolean NOT NULL DEFAULT false
);
CREATE TABLE meeting_items (
  id          serial PRIMARY KEY,
  meeting_id  integer NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('agenda','action')),
  topic       text NOT NULL,
  notes       text,
  assignee_id integer REFERENCES users(id) ON DELETE SET NULL,
  due_date    date,
  done        boolean NOT NULL DEFAULT false,
  carried     boolean NOT NULL DEFAULT false  -- an open action that was copied to the next meeting
);
CREATE INDEX meeting_items_m ON meeting_items (meeting_id, id);

CREATE TABLE milestones (
  id           serial PRIMARY KEY,
  project_id   integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name         text NOT NULL,
  due_date     date NOT NULL,
  completed_on date,
  color        text NOT NULL DEFAULT '#8e4ec6',
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE milestone_tasks (
  milestone_id integer NOT NULL REFERENCES milestones(id) ON DELETE CASCADE,
  task_id      integer NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (milestone_id, task_id)
);

CREATE TABLE safety_entries (
  id                serial PRIMARY KEY,
  project_id        integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number            integer NOT NULL,
  entry_date        date NOT NULL,
  kind              text NOT NULL,
  severity          text CHECK (severity IN ('low','medium','high','critical')),
  title             text NOT NULL,
  description       text,
  location          text,
  trade_id          integer REFERENCES trades(id) ON DELETE SET NULL,
  people            text,                       -- who was involved / who attended
  attendees         integer,                    -- head count for toolbox talks and training
  injury            boolean NOT NULL DEFAULT false,
  lost_days         integer NOT NULL DEFAULT 0,
  corrective_action text,
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  closed_on         date,
  reported_by       integer REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number)
);
CREATE INDEX safety_project_date ON safety_entries (project_id, entry_date DESC);

CREATE TABLE weather_log (
  id          serial PRIMARY KEY,
  project_id  integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  log_date    date NOT NULL,
  conditions  text NOT NULL,
  temp_high   numeric(5,1),
  temp_low    numeric(5,1),
  wind_kph    numeric(5,1),
  rain_mm     numeric(6,1),
  work_impact text NOT NULL DEFAULT 'none' CHECK (work_impact IN ('none','delayed','stopped')),
  hours_lost  numeric(4,1) NOT NULL DEFAULT 0,
  notes       text,
  recorded_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, log_date)
);
