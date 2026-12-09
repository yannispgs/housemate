-- Supprimer une fiche vide (décision du foyer, 07/12/2026 ; SPEC § 4.5).
--
-- Une fiche créée par erreur, en double, mal nommée, n'a rien à garder :
-- elle se supprime. Une fiche qui a des données (échéances, et donc leurs
-- complétions ; pièces jointes ; consommables ; relevés ; interventions du
-- carnet ; choix d'anniversaire…) ne se supprime
-- pas : elle s'archive, et son historique reste consultable.
--
-- « Vide » tient aux clés étrangères. Toutes celles qui visent `app.fiches`
-- sont en NO ACTION (un test d'intégration y veille), et leur contrôle
-- ignore la RLS : supprimer une fiche dont dépend une donnée, même invisible
-- pour qui supprime (échéance masquée, privée), échoue (23503) et la fiche
-- survit. Une clé en CASCADE effacerait au contraire, sans bruit, les
-- données des autres membres.
--
-- Le journal de la veille gel (`meteo.nuits_gel_plantes`) n'a pas de clé
-- vers les fiches, à dessein : il garde une photo de la plante ce soir-là,
-- que la suppression de la fiche n'efface pas (migration 0014).
--
-- Les échéances, elles, restent impossibles à supprimer : on les archive.

create policy supprimables on app.fiches for delete to authenticated
  using (app.visible(foyer_id, masque_pour, prive, cree_par));

-- L'écran propose « Supprimer » ou « Archiver » selon que la fiche est vide.
-- Lue sous la RLS, une fiche dont la seule donnée m'est masquée paraîtrait
-- vide, et « Supprimer » échouerait sans fin. Cette fonction voit donc tout
-- (SECURITY DEFINER) mais ne rend qu'un booléen, et seulement pour une fiche
-- que je vois. Elle suit les clés étrangères elles-mêmes : une table
-- rattachée plus tard compte d'office, sans retoucher ce code.
create function app.fiche_vide(fiche uuid) returns boolean
  language plpgsql stable security definer set search_path = ''
  as $$
    declare
      cle record;
      trouve boolean;
    begin
      if not exists (
        select from app.fiches f
        where f.id = fiche
          and app.visible(f.foyer_id, f.masque_pour, f.prive, f.cree_par)
      ) then
        return null;
      end if;

      for cle in
        select c.conrelid::regclass as tab, a.attname as col
        from pg_catalog.pg_constraint c
        join pg_catalog.pg_attribute a
          on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
        where c.contype = 'f'
          and c.confrelid = 'app.fiches'::regclass
      loop
        execute format('select exists (select from %s where %I = $1)',
          cle.tab, cle.col)
          into trouve using fiche;

        if trouve then
          return false;
        end if;
      end loop;

      return true;
    end
  $$;

revoke execute on function app.fiche_vide(uuid) from public;
grant execute on function app.fiche_vide(uuid) to authenticated;

-- Une fiche archivée arrête ses échéances (§ 4.5) pour tout le foyer, y
-- compris pour un membre qui ne la voit pas (privée, masquée) mais voit
-- l'une de ses échéances : lue sous la RLS, la fiche lui paraîtrait absente,
-- donc pas archivée. Cette fonction lit l'archivage sans la RLS, mais ne
-- rend qu'un booléen, et seulement pour une fiche du foyer.
create function app.fiche_archivee(fiche uuid) returns boolean
  language sql stable security definer set search_path = ''
  as $$
    select exists (
      select from app.fiches f
      where f.id = fiche
        and f.foyer_id = app.foyer_courant()
        and f.archivee_le is not null)
  $$;

revoke execute on function app.fiche_archivee(uuid) from public;
grant execute on function app.fiche_archivee(uuid) to authenticated;
