-- What the version before the upgrade does for a page view, and on the page that shows who is online.
-- It asks for every column by name, so a column that is gone or renamed is an error.
--- until 03
select website_id, name, domain, share_id, reset_at, user_id, created_at, updated_at, deleted_at from website where website_id = '00000000-0000-0000-0000-000000000001';
--- from 04 until 14
select website_id, name, domain, share_id, reset_at, user_id, team_id, created_by, created_at, updated_at, deleted_at from website where website_id = '00000000-0000-0000-0000-000000000001';
--- from 20
select website_id, name, domain, reset_at, user_id, team_id, created_by, created_at, updated_at, deleted_at, recorder_enabled, replay_config from website where website_id = '00000000-0000-0000-0000-000000000001';

--- until 08
insert into session (session_id, website_id, hostname, browser, os, device, screen, language, country, subdivision1, subdivision2, city)
values (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 'example.com', 'chrome', 'Windows 10', 'desktop', '1920x1080', 'en-US', 'IN', 'IN-DL', null, 'Delhi');
--- from 10
insert into session (session_id, website_id, browser, os, device, screen, language, country, region, city, distinct_id)
values (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', 'chrome', 'Windows 10', 'desktop', '1920x1080', 'en-US', 'IN', 'IN-DL', 'Delhi', null)
on conflict (session_id) do nothing;

--- until 04
insert into website_event (event_id, website_id, session_id, url_path, page_title, event_type)
values (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', lpad(to_hex((:id - 1) / 4 + 1), 32, '0')::uuid, '/products/1', 'Product 1 | Shop', 1);
--- from 05 until 06
insert into website_event (event_id, website_id, session_id, visit_id, url_path, page_title, event_type)
values (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', lpad(to_hex((:id - 1) / 4 + 1), 32, '0')::uuid, gen_random_uuid(), '/products/1', 'Product 1 | Shop', 1);
--- from 07 until 08
insert into website_event (event_id, website_id, session_id, visit_id, url_path, page_title, event_type, tag)
values (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', lpad(to_hex((:id - 1) / 4 + 1), 32, '0')::uuid, gen_random_uuid(), '/products/1', 'Product 1 | Shop', 1, null);
--- from 09
insert into website_event (event_id, website_id, session_id, visit_id, url_path, page_title, event_type, tag, hostname)
values (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', lpad(to_hex((:id - 1) / 4 + 1), 32, '0')::uuid, gen_random_uuid(), '/products/1', 'Product 1 | Shop', 1, null, 'example.com');

--- until 01
insert into event_data (event_id, website_id, website_event_id, event_key, event_string_value, event_data_type)
values (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', gen_random_uuid(), 'plan', 'free', 1);
--- from 02 until 05
insert into event_data (event_data_id, website_id, website_event_id, event_key, string_value, data_type)
values (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', gen_random_uuid(), 'plan', 'free', 1);
--- from 06
insert into event_data (event_data_id, website_id, website_event_id, data_key, string_value, data_type)
values (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', gen_random_uuid(), 'plan', 'free', 1);

--- from 02 until 05
update session_data set string_value = 'pro' where session_id = lpad(to_hex((:id - 1) / 4 + 1), 32, '0')::uuid and session_key = 'plan';
--- from 06
update session_data set string_value = 'pro' where session_id = lpad(to_hex((:id - 1) / 4 + 1), 32, '0')::uuid and data_key = 'plan';

--- always
select count(distinct session_id) from website_event
where website_id = '00000000-0000-0000-0000-000000000001' and created_at >= now() - interval '5 minutes';
