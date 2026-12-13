-- « Mise en circulation » devient « 1re immatriculation » (décision du
-- foyer, 12/12/2026) : la carte grise l'appelle ainsi, case B, à côté des
-- autres cases désormais saisies (I, P.3, P.6, P.2, E).
--
-- Les infos d'une fiche se retrouvent par leur libellé : sans ce
-- renommage, la date déjà saisie sortirait des infos du véhicule et
-- passerait dans ses champs libres. Seul le libellé change ; la valeur, le
-- type et l'ordre des attributs restent.
--
-- Retour arrière : la même requête, libellés inversés.

update app.fiches
set attributs = (
  select jsonb_agg(
    case
      when a->>'libelle' = 'Mise en circulation' and a->>'type' = 'date'
        then jsonb_set(a, '{libelle}', '"1re immatriculation"')
      else a
    end
    order by n
  )
  from jsonb_array_elements(attributs) with ordinality as t(a, n)
)
where nature = 'vehicule'
  and attributs @> '[{"libelle": "Mise en circulation", "type": "date"}]';
