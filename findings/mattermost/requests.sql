-- What the version before the upgrade does when people use the chat.
-- Open a channel, open a message, write one, and answer in a thread.
select * from posts where channelid = lpad(to_hex(:id % 2000), 26, '0') and deleteat = 0 order by createat desc limit 60;
select * from posts where id = lpad(to_hex(:id), 26, '0') and deleteat = 0;
--- until 65
insert into posts (id, createat, updateat, editat, deleteat, ispinned, userid, channelid, rootid, parentid, originalid, message, type, props, hashtags, filenames, fileids, hasreactions, remoteid)
values (left(md5(random()::text), 26), extract(epoch from now()) * 1000, extract(epoch from now()) * 1000, 0, 0, false, lpad('1', 26, '0'), lpad(to_hex(:id % 2000), 26, '0'), '', '', '', 'Thanks, looks good', '', '{}', '', '[]', '[]', false, null);
--- from 66
insert into posts (id, createat, updateat, editat, deleteat, ispinned, userid, channelid, rootid, originalid, message, type, props, hashtags, filenames, fileids, hasreactions, remoteid)
values (left(md5(random()::text), 26), extract(epoch from now()) * 1000, extract(epoch from now()) * 1000, 0, 0, false, lpad('1', 26, '0'), lpad(to_hex(:id % 2000), 26, '0'), '', '', 'Thanks, looks good', '', '{}', '', '[]', '[]', false, null);
--- always
update posts set updateat = extract(epoch from now()) * 1000 where id = lpad(to_hex(:id), 26, '0');
