-- The breakup behind a budget line: the estimate lines the Offsider Estimator's section total is made of.
CREATE TABLE budget_items (
  id          serial PRIMARY KEY,
  line_id     integer NOT NULL REFERENCES budget_lines(id) ON DELETE CASCADE,
  sort_order  integer NOT NULL DEFAULT 0,
  code        text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  unit        text NOT NULL DEFAULT '',
  qty         numeric(14,2),
  rate        numeric(14,2),
  amount      numeric(14,2) NOT NULL DEFAULT 0,       -- net of IVA, before markups
  is_group    boolean NOT NULL DEFAULT false,         -- a heading whose amount is the total of the sub-items below it
  level       integer NOT NULL DEFAULT 0              -- 1 = sub-item
);
CREATE INDEX budget_items_line ON budget_items (line_id, sort_order);
