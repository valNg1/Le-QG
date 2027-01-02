-- LEG-0020 lot 3 — read-only pre-check to run BEFORE 20270103090000_leg_document_validation.sql.
-- Lists the stored documents that the new limits would refuse, by owner and key with a reason. It never
-- returns a document value. The migration adds a CHECK constraint, which PostgreSQL validates against existing
-- rows: if this query returns a row the migration aborts as a whole (nothing is applied) until the rows are
-- dealt with by the data owner. Same limits as public.leg_document_payload_error(); self-contained on purpose.
-- Expected result before a clean migration: zero rows.
select d.owner_id, d.document_key, r.reason
from public.leg_documents d
cross join lateral (
  select case
    when pg_catalog.jsonb_typeof(d.payload) is distinct from 'object' then 'not_object'
    when pg_catalog.octet_length(d.payload::text) > 262144 then 'too_large'
    when pg_catalog.jsonb_path_exists(d.payload, 'strict $.**{17 to last} ? (@.type() == "object" || @.type() == "array")') then 'too_deep'
    when pg_catalog.jsonb_path_exists(d.payload, '$.**."__proto__"')
      or pg_catalog.jsonb_path_exists(d.payload, '$.**."constructor"')
      or pg_catalog.jsonb_path_exists(d.payload, '$.**."prototype"') then 'forbidden_name'
  end as reason
) r
where r.reason is not null
order by d.owner_id, d.document_key;
