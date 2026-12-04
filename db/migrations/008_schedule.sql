-- The programme: a work-breakdown schedule (phases with sub-tasks), drawn as a Gantt chart on the Schedule page.
-- A row with sub-tasks is a phase: its dates and progress are worked out from the rows under it.
CREATE TABLE schedule_items (
  id               serial PRIMARY KEY,
  project_id       integer NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_id        integer REFERENCES schedule_items(id) ON DELETE SET NULL,
  sort_order       integer NOT NULL DEFAULT 0,
  name             text NOT NULL,
  start_date       date,
  finish_date      date,
  percent_complete integer NOT NULL DEFAULT 0 CHECK (percent_complete BETWEEN 0 AND 100),
  milestone        boolean NOT NULL DEFAULT false,
  resource         text,                -- who does it: a company or person
  notes            text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (finish_date IS NULL OR start_date IS NULL OR finish_date >= start_date)
);
CREATE INDEX schedule_items_project ON schedule_items (project_id, sort_order, start_date);
