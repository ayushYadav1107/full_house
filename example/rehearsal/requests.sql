-- What the app keeps asking the database. :id becomes a random number from 1 to :rows.
select * from orders where id = :id;
update orders set status = 'shipped' where id = :id;
