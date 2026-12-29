-- One website with a year of traffic: :rows page views by a quarter as many visitors.
insert into website (website_id, name, domain) values ('00000000-0000-0000-0000-000000000001', 'Shop', 'example.com');

--- until 08
insert into session (session_id, website_id, created_at, hostname, browser, os, device, screen, language, country, subdivision1, subdivision2, city)
select lpad(to_hex(n), 32, '0')::uuid, '00000000-0000-0000-0000-000000000001', now() - n % 525600 * interval '1 minute', 'example.com',
  (array['chrome', 'safari', 'firefox', 'edge'])[n % 4 + 1], (array['Windows 10', 'iOS', 'Mac OS', 'Android OS', 'Linux'])[n % 5 + 1],
  (array['desktop', 'mobile', 'laptop'])[n % 3 + 1], '1920x1080', (array['en-US', 'de-DE', 'hi-IN'])[n % 3 + 1],
  (array['US', 'DE', 'IN'])[n % 3 + 1], 'R-' || n % 50, 'District ' || n % 300, 'City ' || n % 900
from generate_series(1, :rows / 4) n;
--- from 09
insert into session (session_id, website_id, created_at, browser, os, device, screen, language, country, region, city)
select lpad(to_hex(n), 32, '0')::uuid, '00000000-0000-0000-0000-000000000001', now() - n % 525600 * interval '1 minute',
  (array['chrome', 'safari', 'firefox', 'edge'])[n % 4 + 1], (array['Windows 10', 'iOS', 'Mac OS', 'Android OS', 'Linux'])[n % 5 + 1],
  (array['desktop', 'mobile', 'laptop'])[n % 3 + 1], '1920x1080', (array['en-US', 'de-DE', 'hi-IN'])[n % 3 + 1],
  (array['US', 'DE', 'IN'])[n % 3 + 1], 'R-' || n % 50, 'City ' || n % 900
from generate_series(1, :rows / 4) n;

--- always
-- Every visitor looks at four pages, half a minute apart.
create temporary table view as
select n, lpad(to_hex(n), 32, '0')::uuid as event_id, lpad(to_hex((n - 1) / 4 + 1), 32, '0')::uuid as session_id,
  now() - ((n - 1) / 4 + 1) % 525600 * interval '1 minute' + n % 4 * interval '30 seconds' as created_at,
  '/products/' || n % 5000 as url_path, (array['google.com', 'news.example', null])[n % 3 + 1] as referrer_domain,
  'Product ' || n % 5000 || ' | Shop' as page_title
from generate_series(1, :rows) n;
--- until 04
insert into website_event (event_id, website_id, session_id, created_at, url_path, referrer_domain, page_title)
select event_id, '00000000-0000-0000-0000-000000000001', session_id, created_at, url_path, referrer_domain, page_title from view;
--- from 05
insert into website_event (event_id, website_id, session_id, visit_id, created_at, url_path, referrer_domain, page_title)
select event_id, '00000000-0000-0000-0000-000000000001', session_id, md5(session_id::text)::uuid, created_at, url_path, referrer_domain, page_title from view;

-- Every fourth page view carries a detail: a text, a number or a date.
--- until 01
insert into event_data (event_id, website_id, website_event_id, created_at, event_key, event_data_type, event_string_value, event_numeric_value, event_date_value)
--- from 02 until 05
insert into event_data (event_data_id, website_id, website_event_id, created_at, event_key, data_type, string_value, number_value, date_value)
--- from 06
insert into event_data (event_data_id, website_id, website_event_id, created_at, data_key, data_type, string_value, number_value, date_value)
--- always
select event_id, '00000000-0000-0000-0000-000000000001', event_id, created_at, (array['plan', 'price', 'due'])[n / 4 % 3 + 1],
  (array[1, 2, 4])[n / 4 % 3 + 1], case n / 4 % 3 when 0 then 'free' end, case n / 4 % 3 when 1 then n % 100 end, case n / 4 % 3 when 2 then created_at end
from view where n % 4 = 0;

-- Every visitor has a plan. One in a hundred has it twice, which old versions could cause when two requests came at once.
--- from 02 until 05
insert into session_data (session_data_id, website_id, session_id, session_key, data_type, string_value)
--- from 06
insert into session_data (session_data_id, website_id, session_id, data_key, data_type, string_value)
--- from 02
select gen_random_uuid(), '00000000-0000-0000-0000-000000000001', lpad(to_hex(n), 32, '0')::uuid, 'plan', 1, 'free'
from generate_series(1, :rows / 4) n, generate_series(1, case when n % 100 = 0 then 2 else 1 end);
