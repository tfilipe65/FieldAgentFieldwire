-- Minute items live from week to week: every item has a status, an area (the site / lot it is about), a stable number
-- within its regular meeting series, and a thread key that links the same item in every weekly meeting until it is closed.
ALTER TABLE meetings ADD COLUMN series_no integer;                 -- meeting number inside its series: Production meeting no. 3
ALTER TABLE meeting_items ADD COLUMN status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','on_hold','closed'));
ALTER TABLE meeting_items ADD COLUMN area text;                    -- site / lot the item is about (groups the minutes)
ALTER TABLE meeting_items ADD COLUMN item_key integer;             -- same item in several meetings
ALTER TABLE meeting_items ADD COLUMN ref_no integer;               -- item number inside the series, never changes: #12
ALTER TABLE meeting_items ADD COLUMN closed_on date;

UPDATE meeting_items SET status = 'closed' WHERE done;
UPDATE meeting_items SET item_key = id;

UPDATE meetings m SET series_no = s.rn
  FROM (SELECT id, row_number() OVER (PARTITION BY project_id, COALESCE(series, '') ORDER BY meeting_date, number) AS rn FROM meetings) s
 WHERE s.id = m.id;

UPDATE meeting_items i SET ref_no = s.rn
  FROM (SELECT i2.id, row_number() OVER (PARTITION BY m.project_id, COALESCE(m.series, '') ORDER BY i2.id) AS rn
          FROM meeting_items i2 JOIN meetings m ON m.id = i2.meeting_id) s
 WHERE s.id = i.id;

CREATE UNIQUE INDEX meeting_items_thread ON meeting_items (meeting_id, item_key);
