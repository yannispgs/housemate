/**
 * The height the « new version » banner takes at the top of the screen. It is
 * drawn once in the page and again in every open modal: the tallest one counts,
 * and none leaves no room. Pure: the writing is handed in.
 */
export function registreHauteurs(ecrire: (hauteur: number | null) => void) {
  const hauteurs = new Map<object, number>();

  const dire = () => {
    ecrire(hauteurs.size === 0 ? null : Math.max(...hauteurs.values()));
  };

  return {
    poser(bandeau: object, hauteur: number) {
      hauteurs.set(bandeau, hauteur);
      dire();
    },
    retirer(bandeau: object) {
      hauteurs.delete(bandeau);
      dire();
    },
  };
}
