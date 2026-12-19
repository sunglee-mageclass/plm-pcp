// "A separar" (aviamento) e "a enviar" (insumo) da Explosão: VAZIO é vazio, 0 é 0.
//
// Desenho `docs/superpowers/specs/2026-12-18-loss-planejado-e-padrao-design.md` §12 (decisões E1–E4 do dono, 18/dez):
//   • o campo NASCE VAZIO — nada é copiado da necessária (nem da base, nem da com perda); o botão "Usar planejada" é que preenche;
//   • NULL = ninguém conferiu; número, INCLUSIVE 0, = conferido (0 é uma resposta: "não vai nada deste item");
//   • `cad_aviamentos.quantidade_separar` e `cad_etiquetas.quantidade_enviar` guardam esse marcador (NULL = vazio).
//
// Aviamento: o campo é do GRUPO aviamento × variante, mas o CAD pode ter VÁRIAS linhas do mesmo par. Regra única (TS aqui ⇄ SQL
// `_explosao_exige_conferencia`, mesma fixture `tests/fixtures/explosao-conferencia-casos.ts`): o grupo é VAZIO só se TODAS as
// linhas do CAD são NULL; senão vale a SOMA, e a linha vazia dentro de grupo já conferido conta 0.
//
// Puro e sem React → testável isoladamente (tests/unit/explosao-conferencia).

/** Valor do campo: `null` = vazio (ninguém conferiu); número (inclusive 0) = conferido. */
export type Conferido = number | null;

type Cru = number | string | null | undefined;

/** Valor do GRUPO a partir das linhas do CAD: vazio só se TODAS são vazias (ou se não há linha); senão a soma, com vazio = 0. */
export function valorDoGrupo(linhas: ReadonlyArray<Cru>): Conferido {
  let algum = false;
  let soma = 0;
  for (const v of linhas) {
    if (v == null) continue;
    algum = true;
    soma += Number(v) || 0;
  }
  return algum ? soma : null;
}

/**
 * O que a pessoa digitou → valor do campo. Texto vazio = vazio (NÃO é 0); "0" = conferido 0; vírgula ou ponto decimal; negativo vira 0
 * (o campo nunca guardou negativo); o que não é número (digitação pela metade: "-", ".") = vazio.
 */
export function conferidoDeTexto(texto: string): Conferido {
  const t = texto.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, n);
}

/** Soma dos valores para o TOTAL da seção: vazio conta 0 (o total é só informativo; quem decide "falta conferir" é `semConferencia`). */
export function somaConferidos(valores: ReadonlyArray<Conferido>): number {
  let s = 0;
  for (const v of valores) s += v ?? 0;
  return s;
}

/**
 * As linhas que AINDA estão vazias e que dá para conferir. `conferivel === false` (ex.: grupo de aviamento sem linha no CAD — não há onde
 * gravar até o card ser salvo no Planejamento) não conta como pendente aqui: a tela explica o motivo no próprio campo.
 */
export function semConferencia<T extends { valor: Conferido; conferivel?: boolean }>(linhas: ReadonlyArray<T>): T[] {
  return linhas.filter((l) => l.conferivel !== false && l.valor == null);
}
