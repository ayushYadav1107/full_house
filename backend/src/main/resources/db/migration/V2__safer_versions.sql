alter table rehearsals
    add column safer_for   uuid references rehearsals (id), -- set on a suggestion: the rehearsal it should improve on
    add column explanation text; -- what the suggestion does differently, once there is one

-- Asking twice at the same time gives one suggestion.
create unique index rehearsals_suggesting on rehearsals (safer_for) where status in ('QUEUED', 'RUNNING');
create index rehearsals_suggestions on rehearsals (safer_for, created_at) where safer_for is not null;
