-- Every project gets the standard set of plan folders (the same list is in lib/controls.ts, DEFAULT_PLAN_FOLDERS).
-- Folders a project made for itself are kept, after the standard ones.
UPDATE plan_folders SET sort = sort + 100
 WHERE sort < 100 AND name NOT IN ('Architectural','Structural','Electrical & ITED','Water','Sewer','Stormwater','Thermal & Acoustic','HVAC','Gas','Others');

INSERT INTO plan_folders (project_id, name, sort)
SELECT p.id, d.name, d.sort
  FROM projects p
 CROSS JOIN (VALUES ('Architectural',1),('Structural',2),('Electrical & ITED',3),('Water',4),('Sewer',5),('Stormwater',6),('Thermal & Acoustic',7),('HVAC',8),('Gas',9),('Others',10)) AS d(name, sort)
 WHERE NOT EXISTS (SELECT 1 FROM plan_folders f WHERE f.project_id = p.id AND f.name = d.name);

UPDATE plan_folders f SET sort = d.sort
  FROM (VALUES ('Architectural',1),('Structural',2),('Electrical & ITED',3),('Water',4),('Sewer',5),('Stormwater',6),('Thermal & Acoustic',7),('HVAC',8),('Gas',9),('Others',10)) AS d(name, sort)
 WHERE f.name = d.name;
