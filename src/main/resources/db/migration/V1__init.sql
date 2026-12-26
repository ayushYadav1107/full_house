create table rehearsals (
    id          uuid primary key default gen_random_uuid(),
    plan        jsonb not null,
    status      text not null default 'QUEUED' check (status in ('QUEUED', 'RUNNING', 'DONE', 'FAILED')),
    phase       text, -- how far a running one has got, only to show it
    attempts    int not null default 0,
    report      jsonb check ((report is not null) = (status = 'DONE')),
    error       text check ((error is not null) = (status = 'FAILED')),
    created_at  timestamptz not null default now()
);

create index rehearsals_waiting on rehearsals (created_at) where status in ('QUEUED', 'RUNNING');
create index rehearsals_newest on rehearsals (created_at desc);
