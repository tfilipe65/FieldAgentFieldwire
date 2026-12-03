-- which website a weather record was taken from, so it can back up a delay claim
ALTER TABLE weather_log ADD COLUMN source text;
