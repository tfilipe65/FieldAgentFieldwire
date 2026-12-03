-- the exact page the record was taken from (a forecast or history page), as evidence
ALTER TABLE weather_log ADD COLUMN source_url text;
