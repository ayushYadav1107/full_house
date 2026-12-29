-- Someone opens the dashboard for the last twelve months just before the upgrade.
--- until 04
select sum(t.c), count(distinct t.session_id), sum(case when t.c = 1 then 1 else 0 end), sum(t.time)
from (
  select session_id, date_trunc('hour', created_at), count(*) c, floor(extract(epoch from max(created_at) - min(created_at))) as time
  from website_event
  where event_type = 1 and website_id = '00000000-0000-0000-0000-000000000001' and created_at between now() - interval '1 year' and now()
  group by 1, 2) t;
--- from 05
select sum(t.c), count(distinct t.session_id), count(distinct t.visit_id), sum(case when t.c = 1 then 1 else 0 end), sum(floor(extract(epoch from t.max_time - t.min_time)))
from (
  select session_id, visit_id, count(*) c, min(created_at) min_time, max(created_at) max_time
  from website_event
  where event_type = 1 and website_id = '00000000-0000-0000-0000-000000000001' and created_at between now() - interval '1 year' and now()
  group by 1, 2) t;
