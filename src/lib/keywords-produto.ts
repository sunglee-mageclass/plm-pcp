// Keywords (SEO) por produto — apoio à tela (sem espelho SQL). `modelos.keywords` NULL (ou '') = o produto HERDA,
// AO VIVO, o padrão da loja (`tenant_config.keywords`); texto = keywords próprias do produto. Molde: `titulo-pagina.ts`.

/** O que o campo mostra: o próprio do produto; NULL = o padrão da loja (ao vivo); sem nenhum = vazio. */
export function keywordsExibido(proprio: string | null, loja: string | null): string {
  return proprio ?? loja ?? "";
}
/** Digitar nas Keywords: igual ao padrão da loja continua HERDADO (NULL); senão vira próprio do produto. */
export function keywordsAoDigitar(v: string, loja: string | null): string | null {
  return v === loja ? null : v;
}
/** Sair do campo (onBlur): aparado; vazio, ou igual ao padrão da loja aparado, volta a HERDAR (NULL); senão o aparado. */
export function keywordsAoSair(v: string | null, loja: string | null): string | null {
  if (v === null) return null;
  const t = v.trim();
  return t === "" || t === (loja ?? "").trim() ? null : t;
}
