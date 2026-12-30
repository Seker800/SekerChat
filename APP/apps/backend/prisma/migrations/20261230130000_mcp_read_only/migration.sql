-- Retire legacy approvals without touching completed handoff references.
UPDATE "McpAction"
SET "status" = CASE WHEN "status" = 'pending' THEN 'cancelled' ELSE 'check_required' END,
    "preview" = NULL, "updatedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
WHERE "status" IN ('pending', 'running');

UPDATE "McpGrant"
SET "scopes" = array_remove(array_remove("scopes", 'message'), 'state')
WHERE "scopes" && ARRAY['message', 'state']::text[];
