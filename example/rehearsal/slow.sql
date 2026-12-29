-- Optional: a report that is already running when the migration starts.
select status, count(*) from orders group by status;
