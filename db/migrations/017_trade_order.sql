-- Trades can be put in any order by dragging. Existing trades keep today's order (name, company) as the starting point.
ALTER TABLE trades ADD COLUMN sort_order integer NOT NULL DEFAULT 0;
UPDATE trades t SET sort_order = x.rn
  FROM (SELECT id, row_number() OVER (PARTITION BY project_id ORDER BY name, company, id) AS rn FROM trades) x
  WHERE t.id = x.id;
