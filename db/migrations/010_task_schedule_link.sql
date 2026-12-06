-- a field task can belong to an activity of the schedule; the Schedule chart then shows it under that activity
ALTER TABLE tasks ADD COLUMN schedule_item_id integer REFERENCES schedule_items(id) ON DELETE SET NULL;
