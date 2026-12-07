// Forme d'une traduction : mêmes clés que le français (listes comprises),
// valeurs en texte. Chaque fichier anglais est déclaré
// « satisfies Translation<typeof fr> » : une clé oubliée ou en trop fait
// échouer la compilation, comme dans apps/web.
export type Translation<T> = T extends string
  ? string
  : T extends readonly (infer U)[]
    ? readonly Translation<U>[]
    : { [K in keyof T]: Translation<T[K]> };
