/**
 * Markup Avançado — "Copiar configurações de…" (T6).
 *
 * Decisão do dono (04/dez): a cópia de arquitetura entre escopos é um RASCUNHO feito NO FRONT
 * (a tela lê a arquitetura do escopo-origem via `markup_matriz` e mapeia POR COMBINAÇÃO para o
 * escopo atual) — sem RPC de cópia no banco. A pessoa revê e Salva (nunca grava automático).
 *
 * Regra do mapeamento (cross-nível): aplica markup / preço mín / preço máx / modelos-alvo / ocasião
 * da combinação-origem na combinação de MESMA CHAVE do destino. Combinação que não existe no destino
 * é ignorada; combinação do destino sem par na origem fica como está. "Micro × macro" casa pela chave
 * das 6 (ou 5) dimensões — logo, copiar de um escopo macro para um micro casa só a parte macro comum
 * (a dimensão sub-tecido entra na chave e, estando nula na origem macro, não bate com o micro). A
 * função é PURA: recebe a lista de combinações da origem e a do destino e devolve um mapa
 * `chave → campos a aplicar`, que a tela funde no estado em edição.
 */

/** Campos de arquitetura que "Copiar de…" transporta de uma combinação para a outra. */
export type CamposArquitetura = {
  markup: number | null;
  preco_min: number | null;
  preco_max: number | null;
  modelos_alvo: number | null;
  ocasiao: string | null;
};

/** As 6 dimensões que identificam uma combinação (sub-tecido só no micro; null no macro). */
export type DimsCombinacao = {
  linha_id: string | null;
  grupo_id: string | null;
  categoria_id: string | null;
  subcategoria1_id: string | null;
  categoria_tecido_id: string | null;
  subcategoria_tecido_id: string | null;
};

const NIL = "00000000-0000-0000-0000-000000000000";
const u = (v: string | null | undefined): string => (v == null || v === "" ? NIL : String(v));

/** Chave canônica de uma combinação (espelha a chave única COALESCE-sentinela do banco). */
export function chaveCombinacao(d: DimsCombinacao): string {
  return [
    u(d.linha_id),
    u(d.grupo_id),
    u(d.categoria_id),
    u(d.subcategoria1_id),
    u(d.categoria_tecido_id),
    u(d.subcategoria_tecido_id),
  ].join("|");
}

/** Uma combinação qualquer (dimensões + os campos de arquitetura que podem vir preenchidos). */
export type ComboArquitetura = DimsCombinacao & Partial<CamposArquitetura>;

/** Só os campos de arquitetura, normalizados (number|null / string|null). */
function camposDe(c: Partial<CamposArquitetura>): CamposArquitetura {
  const num = (v: unknown): number | null => {
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const oc = typeof c.ocasiao === "string" && c.ocasiao.trim() !== "" ? c.ocasiao : null;
  return {
    markup: num(c.markup),
    preco_min: num(c.preco_min),
    preco_max: num(c.preco_max),
    modelos_alvo: num(c.modelos_alvo),
    ocasiao: oc,
  };
}

/** Uma combinação da origem "tem algo para copiar"? (todos os campos vazios = nada a aplicar). */
export function temConteudo(c: Partial<CamposArquitetura>): boolean {
  const k = camposDe(c);
  return k.markup != null || k.preco_min != null || k.preco_max != null || k.modelos_alvo != null || k.ocasiao != null;
}

export type ResultadoCopia = {
  /** chave de combinação → campos a aplicar no destino (só as que existem no destino E têm conteúdo na origem) */
  aplicar: Map<string, CamposArquitetura>;
  /** nº de combinações do destino que receberão algo (= aplicar.size) */
  afetadas: number;
};

/**
 * Mapeia a arquitetura da ORIGEM para o DESTINO por combinação.
 * - Só entram as combinações cuja chave existe no destino (evita sujar o estado com combinações
 *   que o escopo atual nem tem).
 * - Só entram as combinações cuja origem tem ALGUM campo preenchido (combinação "vazia" não
 *   sobrescreve a do destino com nulls).
 */
export function mapearCopia(
  origem: readonly ComboArquitetura[],
  destino: readonly ComboArquitetura[],
): ResultadoCopia {
  const chavesDestino = new Set(destino.map((d) => chaveCombinacao(d)));
  const aplicar = new Map<string, CamposArquitetura>();
  for (const o of origem) {
    const chave = chaveCombinacao(o);
    if (!chavesDestino.has(chave)) continue;
    if (!temConteudo(o)) continue;
    aplicar.set(chave, camposDe(o));
  }
  return { aplicar, afetadas: aplicar.size };
}

/**
 * Quantas combinações do destino JÁ têm conteúdo próprio (seriam sobrescritas por `aplicar`)?
 * Alimenta o AlertDialog de aviso — só avisa quando há o que sobrescrever (o uso comum é destino
 * vazio, que não precisa de aviso).
 */
export function combinacoesASobrescrever(
  destino: readonly ComboArquitetura[],
  aplicar: ReadonlyMap<string, CamposArquitetura>,
): number {
  let n = 0;
  for (const d of destino) {
    const chave = chaveCombinacao(d);
    if (aplicar.has(chave) && temConteudo(d)) n += 1;
  }
  return n;
}

// ---------------------------------------------------------------------------
// "Copiar markup das Configurações" (ajuste 5, 04/dez)
// ---------------------------------------------------------------------------

/** O markup-base de cada Linha (a mesma fonte da aba Config: `linhas.markup`). */
export type MarkupBaseLinha = { id: string; markup: number | null };

/**
 * Mapeia o markup-BASE de cada Linha (de `linhas.markup`) nas combinações do destino, casando
 * SÓ por Linha: toda combinação cuja `linha_id = X` recebe o markup-base da Linha X.
 *
 * - Alcance: todas as combinações cuja Linha TEM um markup-base de verdade (> 0). As demais são
 *   PULADAS (não entram no mapa) — assim uma lista de linhas vazia/incompleta NUNCA apaga markup
 *   que já existe na combinação (fail-safe: só aplica onde há base real; espelha o P-57).
 * - Só o campo `markup` muda; preço mín/máx, modelos-alvo e ocasião são PRESERVADOS (a função
 *   reemite os campos atuais da combinação trocando só o markup). A tela funde o resultado no
 *   estado em edição (rascunho — revê e Salva).
 * - Combinação sem `linha_id`, Linha não cadastrada, ou Linha com markup-base ausente/`null`/≤0 →
 *   PULADA (nada a aplicar; o markup atual da combinação fica como está).
 *
 * Função PURA: recebe os markups-base das linhas e as combinações do destino (dimensões + campos
 * atuais) e devolve `chave → campos a aplicar` (markup novo + os demais campos preservados).
 */
export function mapearMarkupPorLinha(
  linhas: readonly MarkupBaseLinha[],
  destino: readonly (DimsCombinacao & Partial<CamposArquitetura>)[],
): Map<string, CamposArquitetura> {
  const num = (v: unknown): number | null => {
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const markupPorLinha = new Map<string, number>();
  for (const l of linhas) {
    const n = num(l.markup);
    if (n != null) markupPorLinha.set(String(l.id), n);
  }

  const aplicar = new Map<string, CamposArquitetura>();
  for (const d of destino) {
    const base = d.linha_id != null ? markupPorLinha.get(String(d.linha_id)) : undefined;
    if (base == null) continue; // sem markup-base real → PULA (nunca apaga markup existente)
    const chave = chaveCombinacao(d);
    aplicar.set(chave, { ...camposDe(d), markup: base });
  }
  return aplicar;
}

/**
 * Quantas combinações que RECEBERÃO o markup-base (estão em `aplicar`) já têm markup definido —
 * ou seja, seriam sobrescritas. Alimenta o AlertDialog de aviso. Combinação pulada (sem base) não
 * conta, mesmo que tenha markup (não será tocada).
 */
export function combinacoesComMarkup(
  destino: readonly (DimsCombinacao & Partial<CamposArquitetura>)[],
  aplicar: ReadonlyMap<string, CamposArquitetura>,
): number {
  let n = 0;
  for (const d of destino) {
    const chave = chaveCombinacao(d);
    if (aplicar.has(chave) && camposDe(d).markup != null) n += 1;
  }
  return n;
}
