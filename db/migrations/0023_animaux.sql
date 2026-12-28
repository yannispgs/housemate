-- Pets (decisions of the household, 14/12/2026): dated weighings, and a health
-- log built on the interventions of 0019. Everything here is additive: the
-- version of the app already deployed keeps working.
--
-- Down script (only while no weighing, no visit note and no visit attachment
-- has been recorded, otherwise they would be lost):
--   drop trigger pieces_dans_leur_intervention on app.pieces_jointes;
--   drop function app.verifie_piece_intervention();
--   alter table app.pieces_jointes drop column intervention_id;
--   alter table app.interventions drop column note;
--   alter table app.releves drop constraint releves_poids_check;
--   alter table app.releves drop constraint releves_attribut_check;
--   alter table app.releves add constraint releves_attribut_check
--     check (attribut in ('kilometrage'));

-- A weighing is a reading like the mileage, in grams: `valeur` is an integer.
alter table app.releves drop constraint releves_attribut_check;
alter table app.releves add constraint releves_attribut_check
  check (attribut in ('kilometrage', 'poids'));
alter table app.releves add constraint releves_poids_check
  check (attribut <> 'poids' or valeur between 1 and 200000);

-- What the vet said, for the whole visit.
alter table app.interventions
  add column note text check (length(trim(note)) between 1 and 2000);

-- The visit an attachment comes from: a prescription, an invoice.
alter table app.pieces_jointes
  add column intervention_id uuid references app.interventions;
create index on app.pieces_jointes (intervention_id);

-- An attachment joins only a visit of ITS fiche.
create function app.verifie_piece_intervention() returns trigger
  language plpgsql set search_path = ''
  as $$
  begin
    if new.intervention_id is not null and not exists (
      select from app.interventions
      where id = new.intervention_id and fiche_id = new.fiche_id
    ) then
      raise exception 'Une pièce jointe ne rejoint qu''une intervention de sa fiche.'
        using errcode = 'check_violation';
    end if;
    return new;
  end
  $$;

create trigger pieces_dans_leur_intervention
  before insert on app.pieces_jointes
  for each row execute function app.verifie_piece_intervention();
