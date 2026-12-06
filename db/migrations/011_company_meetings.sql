-- Meetings that belong to the company, not to one project (the production meeting): project_id stays empty.
-- Each minute item can be tagged with the project it is about.
ALTER TABLE meetings ALTER COLUMN project_id DROP NOT NULL;
CREATE UNIQUE INDEX meetings_company_number ON meetings (number) WHERE project_id IS NULL;
ALTER TABLE meeting_items ADD COLUMN project_id integer REFERENCES projects(id) ON DELETE SET NULL;
UPDATE meeting_items i SET project_id = m.project_id FROM meetings m WHERE m.id = i.meeting_id;
CREATE INDEX meeting_items_project ON meeting_items (project_id);
