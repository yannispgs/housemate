-- The e-mails sent when the Content-Security-Policy blocks something. Anyone
-- can post a report, so the limits are held here, in one place for every
-- server instance (decisions of the owner, 28/12/2026):
-- - one e-mail per kind of violation (directive + blocked origin), then
--   silence for 30 days;
-- - an attempt counts as sent once confirmed only: failed, or cut short, its
--   kind may be tried again after an hour;
-- - three attempts per 24 hours, all kinds together, sent or not;
-- - a row per attempt and rows purged after 30 days: 90 rows at most.
--
-- Additive: the version of the app already deployed keeps working.
--
-- Down script (loses only the memory of the alerts already sent):
--   drop function app.confirmer_alerte_csp(integer);
--   drop function app.reserver_alerte_csp(text, text);
--   drop table app.alertes_csp;
create table app.alertes_csp (
  id integer primary key generated always as identity,
  directive text not null check (length(directive) between 1 and 40),
  -- An origin or a keyword (`inline`…), never a path.
  origine text not null check (length(origine) between 1 and 100),
  tentee_le timestamptz not null,
  -- The e-mail left: its kind is silent for 30 days, and not for an hour.
  envoyee boolean not null default false
);

-- No grant and no policy: only the two functions below touch it.
alter table app.alertes_csp enable row level security;

-- Reserves one e-mail about this kind of violation and returns the attempt's
-- number, or null if none may leave. One reservation at a time, until the end
-- of the transaction; the time is read once the lock is held, so that a
-- request that waited sees the previous one in the past. A refusal writes
-- nothing.
create function app.reserver_alerte_csp(
  directive_bloquee text, origine_bloquee text
) returns integer
  language plpgsql security definer set search_path = ''
  as $$
  declare
    maintenant timestamptz;
    numero integer;
  begin
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('alertes_csp', 0));

    maintenant := pg_catalog.clock_timestamp();

    delete from app.alertes_csp a
    where a.tentee_le <= maintenant - interval '30 days';

    if (
      select count(*) >= 3 from app.alertes_csp a
      where a.tentee_le > maintenant - interval '24 hours'
    ) or exists (
      select from app.alertes_csp a
      where a.directive = directive_bloquee
        and a.origine = origine_bloquee
        and (a.envoyee or a.tentee_le > maintenant - interval '1 hour')
    ) then
      return null;
    end if;

    insert into app.alertes_csp (directive, origine, tentee_le)
    values (directive_bloquee, origine_bloquee, maintenant)
    returning id into numero;

    return numero;
  end
  $$;

-- The e-mail of this attempt left.
create function app.confirmer_alerte_csp(numero integer) returns void
  language sql security definer set search_path = ''
  as $$
    update app.alertes_csp set envoyee = true where id = numero
  $$;

revoke execute on function app.reserver_alerte_csp(text, text) from public;
revoke execute on function app.confirmer_alerte_csp(integer) from public;
grant execute on function app.reserver_alerte_csp(text, text) to portier;
grant execute on function app.confirmer_alerte_csp(integer) to portier;
