-- Costs are of three kinds: subcontractors, suppliers (materials, equipment) and direct (our own direct costs).
-- Before: committed / direct cost / pending cost change.  Mapping: committed -> subcontractor, direct -> supplier, pending -> direct.
ALTER TABLE cost_entries DROP CONSTRAINT IF EXISTS cost_entries_kind_check;
UPDATE cost_entries SET kind = CASE kind WHEN 'committed' THEN 'subcontractor' WHEN 'direct' THEN 'supplier' WHEN 'pending' THEN 'direct' ELSE kind END;
ALTER TABLE cost_entries ADD CONSTRAINT cost_entries_kind_check CHECK (kind IN ('subcontractor','supplier','direct'));
