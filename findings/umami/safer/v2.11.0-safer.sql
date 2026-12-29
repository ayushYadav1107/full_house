-- The same change as Umami's 05_add_visit_id, without stopping anyone.
-- Run it with psql, not inside a transaction: it saves its work as it goes.

-- Changes a table without making others wait in line: gives up after a moment, lets them through, and tries again.
create procedure pg_temp.patiently(command text) language plpgsql as $$
begin
  for attempt in 1..200 loop
    begin
      set local lock_timeout = '100ms';
      execute command;
      return;
    exception when lock_not_available then
      perform pg_sleep(0.3);
    end;
  end loop;
  raise exception 'Could not get the lock';
end $$;

-- 1. Add the column. The version that is still running does not know it, so the database fills it in for new rows.
call pg_temp.patiently('alter table website_event add column visit_id uuid, alter column visit_id set default gen_random_uuid()');

-- 2. Fill in the old rows, a small part of the table at a time. The original compares the whole table with itself to give
--    page views by one visitor in one hour the same id. Here the id is made from the visitor and the hour instead.
do $$
declare
  part constant int := 100; -- pages of 8 kB
  pages bigint := pg_relation_size('website_event') / 8192;
begin
  for page in 0..pages by part loop
    update website_event set visit_id = md5(session_id::text || date_trunc('hour', created_at)::text)::uuid
    where ctid >= format('(%s,0)', page)::tid and ctid < format('(%s,0)', page + part)::tid and visit_id is null;
    commit;
  end loop;
end $$;

-- 3. Build the indexes while others keep writing.
create index concurrently website_event_visit_id_idx on website_event (visit_id);
create index concurrently website_event_website_id_visit_id_created_at_idx on website_event (website_id, visit_id, created_at);

-- 4. Make the column required. The check looks at all rows without stopping others, and then "set not null" does not have to.
--    Dropping the check in the same command would undo that: PostgreSQL drops it first.
call pg_temp.patiently('alter table website_event add constraint visit_id_filled check (visit_id is not null) not valid');
alter table website_event validate constraint visit_id_filled;
call pg_temp.patiently('alter table website_event alter column visit_id set not null');
call pg_temp.patiently('alter table website_event drop constraint visit_id_filled');

-- 5. Later, when no old version is running any more:
-- alter table website_event alter column visit_id drop default;
