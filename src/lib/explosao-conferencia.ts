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

/** O que o banco devolve (numeric em texto, número ou NULL) → valor do campo: NULL/ausente = vazio; número (inclusive 0) = conferido. */
export function conferidoDoBanco(v: Cru): Conferido {
  return v == null ? null : Number(v) || 0;
}

/**
 * Fichas impressas: uma linha por linha do CAD, mas a regra do vazio é a do GRUPO (aviamento × variante). `grupo: null` = linha sem aviamento
 * (vale o que tem). Devolve, na ordem de entrada, o que a ficha imprime em cada linha: vazio (`null`, sai em branco) só quando o grupo INTEIRO
 * é vazio; linha vazia dentro de grupo já conferido conta 0 (o mesmo que o servidor soma); número e 0 ficam como estão.
 */
export function aSepararPorLinha(linhas: ReadonlyArray<{ grupo: string | null; valor: Cru }>): Conferido[] {
  const porGrupo = new Map<string, Cru[]>();
  for (const l of linhas) {
    if (l.grupo == null) continue;
    const g = porGrupo.get(l.grupo);
    if (g) g.push(l.valor);
    else porGrupo.set(l.grupo, [l.valor]);
  }
  return linhas.map((l) => {
    const v = conferidoDoBanco(l.valor);
    if (v !== null || l.grupo == null) return v;
    return valorDoGrupo(porGrupo.get(l.grupo) ?? []) === null ? null : 0;
  });
}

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
