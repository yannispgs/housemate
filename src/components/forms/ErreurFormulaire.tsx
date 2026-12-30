/** What is wrong with the whole form, rather than with one of its fields. */
export function ErreurFormulaire({
  erreur,
}: Readonly<{ erreur: string | undefined }>) {
  return erreur === undefined ? null : (
    <span role="alert" className="text-[13px] text-ink-critical">
      {erreur}
    </span>
  );
}
