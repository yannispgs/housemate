-- Uploads authorised but not yet confirmed, counted in the quota of THEIR
-- household. Until now the quota added up the whole waiting area of the
-- storage: one household's uploads blocked the others, and links requested
-- at the same time, not yet used, counted for nothing.
--
-- A reservation is released when the file is saved. Otherwise it lasts one
-- day, like the waiting area itself (lifecycle rule of the bucket): a link
-- given out, or a refused file, cannot be used to go around the quota.
create table app.envois_en_attente (
  -- Transient, unlike the rest of the schema: it goes with its household.
  foyer_id uuid not null references app.foyers on delete cascade,
  -- The key of the object in the waiting area.
  cle text not null,
  taille integer not null check (taille > 0),
  reserve_le timestamptz not null default now(),
  primary key (foyer_id, cle)
);

-- No grant and no policy: only the two functions below touch it.
alter table app.envois_en_attente enable row level security;

-- Reserves the room of an upload in the household's quota; `false` if there is
-- not enough left. For a key already reserved, its size replaces the previous
-- one. SECURITY DEFINER: the total includes the attachments of the fiches that
-- the person does not see. One reservation at a time per household, until the
-- end of the transaction: two simultaneous requests cannot both take the last
-- of the room.
create function app.reserver_envoi(
  cle_envoi text, taille_envoi integer, quota bigint
) returns boolean
  language plpgsql security definer set search_path = ''
  as $$
  declare
    foyer uuid := app.foyer_courant();
    reserve bigint;
  begin
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('envois:' || foyer::text, 0));

    delete from app.envois_en_attente e
    where e.foyer_id = foyer
      and e.reserve_le < pg_catalog.now() - interval '1 day';

    select coalesce(sum(e.taille), 0) into reserve
    from app.envois_en_attente e
    where e.foyer_id = foyer and e.cle <> cle_envoi;

    if app.volume_pieces_jointes() + reserve + taille_envoi > quota then
      return false;
    end if;

    insert into app.envois_en_attente (foyer_id, cle, taille)
    values (foyer, cle_envoi, taille_envoi)
    on conflict (foyer_id, cle) do update set taille = excluded.taille;

    return true;
  end
  $$;

-- The upload is saved: it now counts among the attachments.
create function app.liberer_envoi(cle_envoi text) returns void
  language sql security definer set search_path = ''
  as $$
    delete from app.envois_en_attente
    where foyer_id = app.foyer_courant() and cle = cle_envoi
  $$;

revoke execute on function app.reserver_envoi(text, integer, bigint) from public;
revoke execute on function app.liberer_envoi(text) from public;
grant execute on function app.reserver_envoi(text, integer, bigint)
  to authenticated;
grant execute on function app.liberer_envoi(text) to authenticated;
