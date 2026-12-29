-- Fills the tables. The migrations on the main branch have already created them. :rows is set in the workflow.
insert into orders
select n, n % 1000, 'paid', 18
from generate_series(1, :rows) n;
