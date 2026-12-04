-- Project budget by cost code. The original budget comes from the estimate (imported), then it changes:
--   budget modifications (moving money between lines, contingency), approved changes (change orders) and pending changes,
-- while the costs (committed to subcontractors / suppliers, direct costs, pending cost changes) are entered against the lines.
CREATE TABLE budget_lines (
  id              serial PRIMARY KEY,
  project_id      integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  code            text NOT NULL,
  description     text NOT NULL,
  original_amount numeric(14,2) NOT NULL DEFAULT 0,       -- net of IVA
  manual_ftc      numeric(14,2),                          -- forecast to complete typed by hand (null = worked out)
  source          text,                                   -- where the original came from: estimator, import, manual
  sort_order      integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, code)
);

CREATE TABLE budget_mods (
  id          serial PRIMARY KEY,
  project_id  integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  line_id     integer NOT NULL REFERENCES budget_lines(id) ON DELETE CASCADE,
  amount      numeric(14,2) NOT NULL,                     -- plus or minus
  reason      text,
  transfer_id integer,                                    -- the two halves of a transfer share this
  mod_date    date NOT NULL DEFAULT CURRENT_DATE,
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX budget_mods_line ON budget_mods (line_id);

CREATE TABLE cost_entries (
  id          serial PRIMARY KEY,
  project_id  integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  line_id     integer NOT NULL REFERENCES budget_lines(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('committed','direct','pending')),
  description text NOT NULL,
  party       text,                                       -- subcontractor or supplier
  amount      numeric(14,2) NOT NULL,                     -- net of IVA
  entry_date  date NOT NULL DEFAULT CURRENT_DATE,
  created_by  integer REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cost_entries_line ON cost_entries (line_id);

-- a change (event / order) can point at the budget line it affects
ALTER TABLE changes ADD COLUMN budget_line_id integer REFERENCES budget_lines(id) ON DELETE SET NULL;
