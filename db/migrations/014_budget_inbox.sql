-- Budgets sent by the Offsider Estimator, waiting for somebody to choose the project and import them.
CREATE TABLE budget_inbox (
  id          serial PRIMARY KEY,
  source      text NOT NULL DEFAULT 'offsider',
  job_no      text,
  job_name    text,
  rows        jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  handled_at  timestamptz
);
