// Insumo (etiqueta/aviamento de grade) vinculado a UM tamanho (urg R1): a Explosao conta so as
// pecas daquele tamanho em vez da grade inteira. Modulo PURO (sem React/Supabase) — espelho TS da
// regra SQL (`_estoque_etiqueta_core`, CTE `ce_sem`). Anti-drift: tests/fixtures/insumo-tamanho-casos.ts.
// Mudou a regra? Mude TS, SQL e a fixture.
// Regras (a fixture as fixa): "trim" = SO espacos ASCII, como btrim(x) do Postgres (tab/NBSP/quebra de linha NAO
// sao espaco — NAO usar String.prototype.trim); `formato` e comparado exato com 'nenhum' (null = nao-'nenhum');
// o fator NAO e limitado a 1; chave da grade e propriedade PROPRIA do objeto.

export type InsumoTamanhoInfo = {
  tamanho_vinculado: string | null;
  formato_tamanho: string | null;
  variantes: { tamanho: string | null }[];
};

export type GradeLinha = {
  grades: Record<string, unknown> | null;
  grade_total: number | null;
};

// MESMO criterio do `ce_sem` do `_estoque_etiqueta_core`: o valor, como texto, casa numero >= 0.
const NUMERO_NAO_NEGATIVO = /^[0-9]+(\.[0-9]+)?$/;

// Equivalente a btrim(x): tira SO espacos (U+0020) das pontas.
const trimEspacos = (s: string): string => s.replace(/^ +| +$/g, "");

const temChave = (mapa: Record<string, number>, tam: string): boolean =>
  Object.prototype.hasOwnProperty.call(mapa, tam);

/** 'nenhum' OU nenhuma variante com tamanho (apos btrim: so espacos) = o insumo nao tem tamanho proprio. */
export function insumoSemTamanho(
  formato: string | null,
  variantes: { tamanho: string | null }[],
): boolean {
  if (formato === "nenhum") return true;
  return !variantes.some((v) => v.tamanho != null && trimEspacos(v.tamanho) !== "");
}

/** O vinculo so vale se o insumo nao tem tamanho proprio; vazio ou so espacos = sem vinculo; espacos das pontas caem. */
export function tamanhoEfetivoInsumo(i: InsumoTamanhoInfo): string | null {
  const t = i.tamanho_vinculado == null ? "" : trimEspacos(i.tamanho_vinculado);
  if (t === "") return null;
  return insumoSemTamanho(i.formato_tamanho, i.variantes) ? t : null;
}

/** Soma por tamanho; so entram valores numericos >= 0 (regex do SQL). */
export function gradeMapa(linhas: GradeLinha[]): Record<string, number> {
  const mapa: Record<string, number> = Object.create(null);
  for (const l of linhas) {
    if (!l.grades) continue;
    for (const [tam, v] of Object.entries(l.grades)) {
      if (v == null || (typeof v !== "number" && typeof v !== "string")) continue;
      const s = String(v);
      if (!NUMERO_NAO_NEGATIVO.test(s)) continue;
      mapa[tam] = (temChave(mapa, tam) ? mapa[tam] : 0) + Number(s);
    }
  }
  return mapa;
}

/**
 * Soma de `grade_total` do que o CHAMADOR entrega — a função é neutra quanto ao lado (E1, delta da sobra, §13.4): o custo (`ficha-cad.ts`, espelho do `_custo_calcular`) passa as
 * linhas do card (`modelo_grades`, total DIGITADO: 74) e rateia o tamanho sobre o total do card; a Explosão e as fichas de corte/produção passam as linhas do CAD
 * (`cad_grades`, ou o `useFichaData`, que já traz a SOMA DOS TAMANHOS: 72). Quem chama escolhe o lado; aqui nada muda.
 */
export function gradeTotal(linhas: GradeLinha[]): number {
  return linhas.reduce((acc, l) => acc + (l.grade_total ?? 0), 0);
}

/** Pecas que o insumo cobre: sem tamanho -> o total; com tamanho -> a soma daquele tamanho (ausente = 0). */
export function pecasDoInsumo(tam: string | null, mapa: Record<string, number>, total: number): number {
  if (tam == null) return total;
  return temChave(mapa, tam) ? mapa[tam] : 0;
}

/** Fator aplicado ao custo: sem tamanho ou total <= 0 -> 1; senao pecas do tamanho / total. */
export function fatorCustoInsumo(tam: string | null, mapa: Record<string, number>, total: number): number {
  if (tam == null || total <= 0) return 1;
  return pecasDoInsumo(tam, mapa, total) / total;
}

/** Tamanho vinculado que nao tem pecas na grade (so avisa quando ha grade: total > 0). */
export function tamanhoForaDaGrade(tam: string | null, mapa: Record<string, number>, total: number): boolean {
  return !!tam && total > 0 && !(pecasDoInsumo(tam, mapa, total) > 0);
}

/** "40|M" -> "M · 40" (mesmo fmtTamInsumo da aba Estoque do OC Insumo). */
export function rotuloTamanho(tam: string): string {
  const [n, s] = tam.split("|");
  return s ? `${s} · ${n}` : tam;
}

/** Switch "Vincular a um tamanho" habilitado so para insumo sem tamanho proprio ('nenhum' ou nenhum tamanho marcado nos blocos). */
export function vinculoDisponivel(formato: string | null, blocos: { tamanhos: string[] }[]): boolean {
  const variantes: { tamanho: string | null }[] = [];
  for (const b of blocos) {
    if (b.tamanhos.length === 0) variantes.push({ tamanho: null });
    else for (const t of b.tamanhos) variantes.push({ tamanho: t });
  }
  return insumoSemTamanho(formato, variantes);
}

/** Ao editar: o toggle comeca ligado quando `tamanho_vinculado` nao e vazio apos o trim de espacos. */
export function vinculoAtivoDoRegistro(tamanhoVinculado: string | null | undefined): boolean {
  return tamanhoVinculado != null && trimEspacos(tamanhoVinculado) !== "";
}

/**
 * Valor de `etiquetas.tamanho_vinculado` a gravar no Salvar (Ruling A2: o Salvar limpa o vinculo que nao vale):
 * toggle desligado, tamanho vazio ou algum tamanho marcado nos blocos (com formato != 'nenhum') => null.
 */
export function tamanhoVinculadoParaSalvar(p: {
  ativo: boolean;
  tamanho: string | null | undefined;
  formato: string | null;
  blocos: { tamanhos: string[] }[];
}): string | null {
  if (!p.ativo || p.tamanho == null) return null;
  const t = trimEspacos(p.tamanho);
  if (t === "") return null;
  return vinculoDisponivel(p.formato, p.blocos) ? t : null;
}

/** Switch ligado (e valendo) mas sem tamanho escolhido: o Salvar deve ser bloqueado em vez de gravar null calado. */
export function vinculoLigadoSemTamanho(p: {
  ativo: boolean;
  tamanho: string | null | undefined;
  formato: string | null;
  blocos: { tamanhos: string[] }[];
}): boolean {
  if (!p.ativo || !vinculoDisponivel(p.formato, p.blocos)) return false;
  return p.tamanho == null || trimEspacos(p.tamanho) === "";
}

// ── Explosão e fichas impressas (urg R1 T8) ──────────────────────────────────────────────────────────────────────
// Puro (sem React/Supabase). A Explosão e as duas fichas contam, para o insumo vinculado, só as peças do tamanho.

/** Linha de `etiquetas` (+ variantes) como o hook `useTamanhoVinculadoInsumos` lê. */
export type EtiquetaTamanhoRow = {
  id: string;
  tamanho_vinculado: string | null;
  formato_tamanho: string | null;
  variantes_etiqueta: { tamanho: string | null }[] | null;
};

/** `etiqueta_id` → tamanho EFETIVO (vínculo que vale; null = sem vínculo). Só o que o hook devolve. */
export function mapaTamanhoVinculado(rows: EtiquetaTamanhoRow[]): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const r of rows) {
    out[r.id] = tamanhoEfetivoInsumo({
      tamanho_vinculado: r.tamanho_vinculado ?? null,
      formato_tamanho: r.formato_tamanho ?? null,
      variantes: (r.variantes_etiqueta ?? []).map((v) => ({ tamanho: v.tamanho ?? null })),
    });
  }
  return out;
}

const vinculoDe = (mapa: Record<string, string | null>, etiquetaId: string | null | undefined): string | null =>
  etiquetaId != null && Object.prototype.hasOwnProperty.call(mapa, etiquetaId) ? (mapa[etiquetaId] ?? null) : null;

export type LinhaInsumoExplosao = {
  consumo: number;
  /**
   * Qtd NECESSÁRIA, COM perda: consumo × peças do insumo × fator do par (Σ consumo×(1+perda) ÷ Σ consumo, lido do BOM — `src/lib/loss-qtd.ts`).
   * `null` = o mapa de vínculos OU a leitura da perda ainda não chegou (a tela mostra "—": nunca o número sem perda como se fosse o certo).
   * Só leitura: NÃO preenche nem muda o "a enviar".
   */
  quantidade: number | null;
  /** consumo × peças do insumo, SEM perda (a BASE); `null` = o mapa de vínculos ainda não carregou. Só leitura: NÃO é o valor inicial do "a enviar" (esse nasce vazio). */
  quantidadeBase: number | null;
  tamanhoVinculado: string | null;
  foraDaGrade: boolean;
  /**
   * `quantidade_enviar` GRAVADO (Ruling A6: nada retroativo), inclusive 0 = conferido. `null` = VAZIO: ninguém conferiu (decisões E1–E4, 18/dez:
   * o campo nasce vazio, nunca com a necessária; `src/lib/explosao-conferencia.ts`). Não depende dos vínculos nem do BOM.
   */
  aEnviar: number | null;
};

/**
 * Uma linha de `cad_etiquetas` na Explosão. `tamPorEtiqueta === undefined` = o hook de vínculos ainda não respondeu:
 * NÃO decide "sem vínculo" (necessária fica null); o salvo continua valendo. `grades` = as grades planejadas semeadas.
 * `fator` = o fator do par (etiqueta × cor) vindo do BOM (`mapaFatorPorPar`; par sem linha no BOM = 1); `undefined` = a leitura da perda
 * ainda não chegou (a necessária fica null — nunca o número sem perda). O fator só entra em `quantidade`: o "a enviar" (o gravado, ou vazio)
 * não depende dele.
 */
export function linhaInsumoExplosao(
  e: { etiqueta_id?: string | null; consumo?: unknown; quantidade_enviar?: unknown },
  tamPorEtiqueta: Record<string, string | null> | undefined,
  grades: GradeLinha[],
  fator: number | undefined,
): LinhaInsumoExplosao {
  const consumo = Number(e.consumo ?? 0) || 0;
  const salvo = e.quantidade_enviar == null ? null : Number(e.quantidade_enviar) || 0;
  if (tamPorEtiqueta === undefined) {
    return { consumo, quantidade: null, quantidadeBase: null, tamanhoVinculado: null, foraDaGrade: false, aEnviar: salvo };
  }
  const mapa = gradeMapa(grades);
  const total = gradeTotal(grades);
  const tam = vinculoDe(tamPorEtiqueta, e.etiqueta_id);
  const quantidadeBase = consumo * pecasDoInsumo(tam, mapa, total);
  return {
    consumo,
    quantidade: fator === undefined ? null : quantidadeBase * fator,
    quantidadeBase,
    tamanhoVinculado: tam,
    foraDaGrade: tamanhoForaDaGrade(tam, mapa, total),
    aEnviar: salvo,
  };
}

/**
 * Insumo vinculado nas fichas impressas: UMA linha (Tamanho = rótulo; fora da grade ganha o sufixo). `planejada` = consumo × peças do tamanho
 * × `fator` (o fator do par vindo do BOM; 1 = sem perda / par sem linha no BOM); `enviar` é o gravado, sem mudar: `null` = vazio (ninguém
 * conferiu; a ficha imprime em branco), 0 = conferido (loss-geral T16).
 */
export function linhaImpressaoInsumoVinculado(
  e: { consumo?: unknown; quantidade_enviar?: unknown },
  tam: string,
  grades: GradeLinha[],
  fator: number,
): { tamanho: string; planejada: number; enviar: number | null; foraDaGrade: boolean } {
  const mapa = gradeMapa(grades);
  const total = gradeTotal(grades);
  const fora = tamanhoForaDaGrade(tam, mapa, total);
  return {
    tamanho: fora ? `${rotuloTamanho(tam)} (fora da grade)` : rotuloTamanho(tam),
    planejada: (Number(e.consumo ?? 0) || 0) * pecasDoInsumo(tam, mapa, total) * fator,
    enviar: e.quantidade_enviar == null ? null : Number(e.quantidade_enviar) || 0,
    foraDaGrade: fora,
  };
}
