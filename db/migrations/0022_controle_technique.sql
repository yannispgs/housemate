-- Le contrôle technique, dérivé de la 1re immatriculation (décision du
-- foyer, 12/12/2026) : 4 ans après elle, puis 2 ans après le dernier passé.
--
-- L'application crée cette échéance quand les infos d'un véhicule
-- changent (`deriver`). Les véhicules déjà saisis n'en ont pas encore :
-- celle-ci la leur ajoute, comme `deriver` le ferait — sauf s'ils en ont
-- déjà une, dérivée ou suivie à la main. Rien n'est modifié ni supprimé.
-- Un véhicule archivé n'en reçoit pas : une échéance vivante sous une
-- fiche archivée apparaîtrait dans les listes.
--
-- Retour arrière :
--   delete from app.echeances e
--   where e.recurrence->>'source' = '1re immatriculation'
--     and not exists (select from app.completions c where c.echeance_id = e.id)
--     and not exists (select from app.rappels r where r.echeance_id = e.id)
--     and not exists (
--       select from app.exceptions_push x where x.echeance_id = e.id);

-- La source, nommée une fois : sa clé dans la récurrence, et sa valeur.
with cle as (
  select 'source'::text as champ, '1re immatriculation'::text as source)
insert into app.echeances (
  foyer_id, fiche_id, titre, recurrence, tolerance_jours, preavis_jours,
  tenue, importance, cree_par)
select
  f.foyer_id, f.id, 'Contrôle technique — ' || f.titre,
  jsonb_build_object(
    'kind', 'sinceCompletion',
    'after', jsonb_build_object('count', 2, 'unit', 'year'),
    'firstOn', to_char((b.valeur + interval '4 years')::date, 'YYYY-MM-DD'),
    cle.champ, cle.source),
  0, 60, 'ferme', 'important', f.cree_par
from cle
cross join app.fiches f
cross join lateral (
  select a.valeur::date as valeur
  from jsonb_to_recordset(f.attributs) as a(libelle text, type text, valeur text)
  where a.libelle = cle.source and a.type = 'date'
  limit 1
) b
where f.nature = 'vehicule'
  and f.archivee_le is null
  and not exists (
    select from app.echeances e
    where e.fiche_id = f.id
      and (e.recurrence @> jsonb_build_object(cle.champ, cle.source)
        or (e.archivee_le is null
          and not coalesce(e.recurrence ? cle.champ, false)
          and e.titre ilike '%contr_le technique%')));
