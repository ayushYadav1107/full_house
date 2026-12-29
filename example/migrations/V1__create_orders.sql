create table orders (
  id bigint primary key,
  customer_id bigint not null,
  status text not null,
  tax_rate numeric(5,2)
);
