-- an unfinished item loaded into a later meeting remembers which meeting it came from
ALTER TABLE meeting_items ADD COLUMN carried_from integer REFERENCES meetings(id) ON DELETE SET NULL;
