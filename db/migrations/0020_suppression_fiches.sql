-- Supprimer une fiche vide (décision du foyer, 07/12/2026 ; SPEC § 4.5).
--
-- Une fiche créée par erreur, en double, mal nommée, n'a rien à garder :
-- elle se supprime. Une fiche qui a des données (échéances, et donc leurs
-- complétions ; pièces jointes ; consommables ; relevés) ne se supprime
-- pas : elle s'archive, et son historique reste consultable.
--
-- La règle « vide » n'est pas écrite ici : elle tient aux clés étrangères.
-- Toutes celles qui visent `app.fiches` sont en NO ACTION, et leur contrôle
-- ignore la RLS. Supprimer une fiche qui a une donnée, même invisible pour
-- qui supprime (échéance masquée, privée), échoue donc (23503) et la fiche
-- survit. Une nouvelle table rattachée à une fiche doit garder une clé en
-- NO ACTION, sinon une suppression l'effacerait sans bruit.
--
-- Le journal de la veille gel (`meteo.nuits_gel_plantes`) n'a pas de clé
-- vers les fiches, à dessein : il garde une photo de la plante ce soir-là,
-- que la suppression de la fiche n'efface pas (migration 0014).
--
-- Les échéances, elles, restent impossibles à supprimer : on les archive.

create policy supprimables on app.fiches for delete to authenticated
  using (app.visible(foyer_id, masque_pour, prive, cree_par));
