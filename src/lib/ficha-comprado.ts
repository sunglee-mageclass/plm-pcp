// Ficha Técnica / Ficha de Corte do produto COMPRADO (revenda/importado) — regras puras (sem React/Supabase) usadas por
// `useFichaData`. O CAD "BARE" do comprado não tem `cad_tecidos` (a grade caía em "Variante N") e só ganha `cad_etiquetas` no
// RECEBIMENTO da OC (nunca `cad_aviamentos`); o que o produto tem desde o Planejamento é o BOM (`modelo_etiquetas`,
// `modelo_aviamentos`) e as variantes do produto espelho (cor base + apelido). Anti-drift das contas:
//   - rótulo: igual a CQ/Direcionamento (`expedicao.cq.$modeloId.tsx`, `expedicao.direcionamento.$modeloId.tsx`);
//   - insumo: `round(consumo × peças do insumo, 2)` com os helpers de `insumo-tamanho.ts`, SEM perda (`loss_percent`) — a mesma
//     conta do `_receber_item_oc_p_acabado_core` (migration 20261221150000) ao materializar `cad_etiquetas`;
//   - aviamento: `round(consumo × grade total geral, 4)` — a mesma do ramo "CAD novo" do `_enviar_modelo_para_cad_core`.
// Esses valores são a quantidade PLANEJADA (`modelo_grades`, antes do recebimento; depois dele o CAD tem a lista e ela vale). "Qtd a Enviar" é
// decisão da Explosão: linha que vem do BOM sai com ela em 0 (decisão do dono, 11/12 — "se não foi enviado à Explosão, como que a qtd a enviar
// fica no mesmo número do planejado? deveria vir como 0"); linha do CAD segue o valor gravado, byte a byte.
// INTERNO antes da Explosão (sem linha em `cad`, ver `ficha-antes-explosao.ts`): mesma lista do BOM, mas o insumo segue o que o Sheet grava em
// `cad_etiquetas` ao salvar o CAD (`montarCadPayload`, ficha-cad.ts): `round(consumo × pecasDoInsumo(tamanho efetivo), 4)` — 4 casas, não 2.
import { varianteLabel } from "@/lib/variante";
import { roundTo } from "@/lib/num";
import { gradeMapa, gradeTotal, pecasDoInsumo, type GradeLinha } from "@/lib/insumo-tamanho";

/** Produto espelho por origem comprada: tabela + variantes (só o que a ficha precisa: ordem, cor base, apelido). */
export const VARIANTES_COMPRADO_POR_ORIGEM: Record<"revenda" | "importado", { tabela: string; select: string }> = {
  revenda: {
    tabela: "produtos_acabados",
    select: "id, variantes:produto_acabado_variantes(ordem, cor:cor_id(nome), apelido:cor_apelido_id(nome))",
  },
  importado: {
    tabela: "produtos_importados",
    select: "id, variantes:produto_importado_variantes(ordem, cor:cor_id(nome), apelido:cor_apelido_id(nome))",
  },
};

export type VarianteCompradaRow = {
  ordem: number | string | null;
  cor?: { nome: string | null } | null;
  apelido?: { nome: string | null } | null;
};

/** `variante_numero` (= `ordem` da variante do produto) → "ordem - cor - apelido" (só "ordem" quando não há cor nem apelido). */
export function labelsVariantesCompradas(variantes: VarianteCompradaRow[] | null | undefined): Record<number, string> {
  const m: Record<number, string> = {};
  for (const v of variantes ?? []) {
    if (v.ordem == null) continue;
    const n = Number(v.ordem);
    const lbl = varianteLabel({ cor: v.cor?.nome, apelido: v.apelido?.nome });
    m[n] = lbl !== "—" ? `${n} - ${lbl}` : `${n}`;
  }
  return m;
}

/** Rótulos da grade: os do Tecido 1 do CAD; sem eles E comprado, os do produto. Interno fica como sempre foi (vazio => "Variante N"). */
export function labelsDaFicha(
  doTecido1: Record<number, string>,
  doProduto: Record<number, string>,
  ehComprado: boolean,
): Record<number, string> {
  return Object.keys(doTecido1).length === 0 && ehComprado ? doProduto : doTecido1;
}

/** Lista de insumos/aviamentos da ficha: a do CAD; SÓ se ela vem vazia E a origem é comprada, a do BOM. NUNCA soma as duas. */
export function listaDaFicha<T>(doCad: readonly T[], doBom: readonly T[], ehComprado: boolean): readonly T[] {
  return ehComprado && doCad.length === 0 ? doBom : doCad;
}

const num = (v: unknown): number => Number(v ?? 0) || 0;

// Mesmo guard do `etiquetas` de useFichaData: chave de PROTÓTIPO ("constructor") não é vínculo.
const vinculoDe = (mapa: Record<string, string | null> | undefined, etiquetaId: string | null | undefined): string | null =>
  mapa && etiquetaId != null && Object.prototype.hasOwnProperty.call(mapa, etiquetaId) ? (mapa[etiquetaId] ?? null) : null;

/**
 * Tamanhos que a ficha EXPLODE (uma linha por tamanho): os que têm célula com `Number(v) > 0` em ALGUMA variante, sem repetir, em ordem
 * alfabética. É a conta do `gradeTams` do `FichaTecnica` (que passou a chamar ESTA função) — fonte única, para o zero escrito em
 * `enviar_por_tamanho` cobrir exatamente os tamanhos que a ficha lê. NÃO é o `gradeMapa` do insumo (regex de número canônico; entra célula 0):
 * "1e1" ou " 7 " são peças para a ficha e não para o mapa.
 */
export function tamanhosComPecas(grades: readonly { grades?: Record<string, unknown> | null }[]): string[] {
  return Array.from(new Set(grades.flatMap((g) => Object.keys(g.grades ?? {}).filter((t) => (Number((g.grades as Record<string, unknown>)[t]) || 0) > 0)))).sort();
}

/**
 * `enviar_por_tamanho` de uma linha SEM envio: 0 em CADA tamanho que a ficha explode (`tamanhosComPecas`; vazio sem grade). A ficha explode o
 * insumo por tamanho com `enviarPorTamanho[t] ?? planej` — sem a chave a coluna "a enviar" voltaria à planejada, então o zero precisa estar escrito.
 */
export function zerosPorTamanho(grades: readonly { grades?: Record<string, unknown> | null }[]): Record<string, number> {
  return Object.fromEntries(tamanhosComPecas(grades).map((t) => [t, 0]));
}

/**
 * Linhas de `modelo_etiquetas` no formato das de `cad_etiquetas` (o mesmo mapeamento da ficha as consome): planejada =
 * round(consumo × peças do insumo, `casas`) — peças = grade inteira (sem vínculo) ou só as do tamanho vinculado. `casas`: 2 = comprado
 * (conta do recebimento da OC, padrão), 4 = interno antes da Explosão (conta do `montarCadPayload`). "A enviar" é decisão da Explosão:
 * `quantidade_enviar` = 0 e `enviar_por_tamanho` = 0 em cada tamanho que a ficha explode (`tamanhosComPecas`; vazio quando não há grade) — a explosão por tamanho da ficha
 * cai na planejada quando falta a chave (`?? planej`), então o zero precisa estar escrito. `vinculos` ainda não carregado (undefined) conta
 * como sem vínculo: a ficha só imprime com o mapa pronto (`isReady`). Não muta a entrada.
 */
export function linhasEtiquetaDoBom<T extends { etiqueta_id?: string | null; consumo?: unknown }>(
  bom: readonly T[],
  grades: GradeLinha[],
  vinculos: Record<string, string | null> | undefined,
  casas: 2 | 4 = 2,
): (T & { quantidade_planejada: number; quantidade_enviar: number; enviar_por_tamanho: Record<string, number> })[] {
  const mapa = gradeMapa(grades);
  const total = gradeTotal(grades);
  return bom.map((b) => {
    const q = roundTo(num(b.consumo) * pecasDoInsumo(vinculoDe(vinculos, b.etiqueta_id), mapa, total), casas);
    return { ...b, quantidade_planejada: q, quantidade_enviar: 0, enviar_por_tamanho: zerosPorTamanho(grades) };
  });
}

/**
 * Linhas de `modelo_aviamentos` no formato das de `cad_aviamentos`: "Quantidade Planejada" (`quantidade_enviar`) = round(consumo × total, 4);
 * "Quantidade a Enviar" (`quantidade_separar`) = 0 — decisão da Explosão.
 */
export function linhasAviamentoDoBom<T extends { consumo?: unknown }>(
  bom: readonly T[],
  gradeTotalGeral: number,
): (T & { quantidade_enviar: number; quantidade_separar: number })[] {
  return bom.map((b) => ({ ...b, quantidade_enviar: roundTo(num(b.consumo) * gradeTotalGeral, 4), quantidade_separar: 0 }));
}

/** Leitura (resultado de `useQuery`) que a ficha precisa p/ imprimir. */
export type LeituraFicha = { data: unknown; isError: boolean; isFetching: boolean; refetch: () => unknown };

/**
 * P-57 — "pronto" só com DADO (`data !== undefined`: `isFetched` também vale depois de falha, e "vazio" nunca pode ser decidido a partir
 * de uma leitura que falhou). "erro" = alguma leitura falhou na 1ª carga (sem dado) E nenhuma outra ainda está carregando/tentando de
 * novo: o aviso com "Tentar de novo" só sai quando TODA leitura sem dado já terminou em erro — o "tentar de novo" refaz todas elas de
 * uma vez (não deixa uma ainda no meio dos retries para falhar depois, sem ninguém para refazer). Refetch que falha mantendo o último
 * dado não é erro. Leitura inativa (`ativa: false`, ex.: query desligada) não conta.
 */
export function estadoLeituras(leituras: readonly { q: Pick<LeituraFicha, "data" | "isError">; ativa: boolean }[]): { pronto: boolean; erro: boolean } {
  let pronto = true;
  let falhou = false;
  let carregando = false;
  for (const { q, ativa } of leituras) {
    if (!ativa || q.data !== undefined) continue;
    pronto = false;
    if (q.isError) falhou = true;
    else carregando = true;
  }
  return { pronto, erro: falhou && !carregando };
}
