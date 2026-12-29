-- :rows messages in 2,000 channels, one every half a minute.
insert into posts (id, createat, updateat, editat, deleteat, ispinned, userid, channelid, rootid, originalid, message, type, props, hashtags, filenames, fileids, hasreactions)
select lpad(to_hex(n), 26, '0'), at, at, 0, 0, false, lpad(to_hex(n % 5000), 26, '0'), lpad(to_hex(n % 2000), 26, '0'),
  case when n % 5 = 0 and n > 2000 then lpad(to_hex(n - 2000), 26, '0') else '' end, '',
  'Can someone ' || (array['review', 'merge', 'deploy', 'test', 'roll back'])[n % 5 + 1] || ' ticket ' || n % 9000 || ' before the '
    || (array['call', 'release', 'demo', 'weekend'])[n % 4 + 1] || '? It is about the ' || (array['login', 'invoice', 'search', 'upload', 'export', 'report'])[n % 6 + 1] || ' page.',
  '', '{}', '', '[]', '[]', false
from (select n, (extract(epoch from now()) * 1000)::bigint - (:rows - n)::bigint * 30000 as at from generate_series(1, :rows) n) message;
