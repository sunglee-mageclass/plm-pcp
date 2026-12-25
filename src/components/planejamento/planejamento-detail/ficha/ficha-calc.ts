// F3.2 (Planejamento unificado) — contas PURAS do BOM no Sheet do Planejamento de Produto.
// PORTADAS (cópia) do `PanelContent` do Desenvolvimento (src/components/desenvolvimento/
// ModeloDetailPanel.tsx), que fica INTOCADO até a F5 (decisão travada 8). Cada bloco cita a faixa
// de origem. Sem React e sem Supabase — testadas em tests/unit/ficha-calc.test.ts.
import { somaCustosAdicionais } from "@/lib/custo";
import { lossInicial } from "@/lib/loss-qtd";
import {
  makeEmptyBlocks,
  type AviamentoRow,
  type GradeRow,
  type ModeloEtiquetaRow,
  type OcAlloc,
  type TecidoBlock,
} from "@/components/desenvolvimento/modelo-detail/types";
import type { GradeVarianteInfo } from "@/components/desenvolvimento/modelo-detail/ModeloGradeSection";
import { proporcaoDoTamanho, temDistribuicao, type Distribuicao } from "@/lib/distribuicao-produto";
import { somaGravada } from "@/lib/grade-proporcao";
import { estadoDaGrade, type EstadoGrade, type ItemSobra } from "@/lib/grade-sobra";
import type { TamanhoTipo } from "@/lib/tamanho";
// Só TIPO (apagado no build): ficha-cad importa FUNÇÕES daqui — sem ciclo em tempo de execução.
import type { CadCapturado } from "./ficha-cad";

/** Estado editável do BOM (o que o Sheet mostra e o Salvar grava). */
export type EstadoBom = {
  blocks: TecidoBlock[];
  aviamentos: AviamentoRow[];
  etiquetas: ModeloEtiquetaRow[];
  grades: GradeRow[];
};

/** Marcadores do #Erro nas etapas seguintes (`marcar_revisao_por_mudanca`, Dev :2198-2204). */
export type FlagsBom = { grade: boolean; consumo: boolean; aviamentos: boolean };

// Linhas cruas do banco — MESMOS selects do Dev (ModeloDetailPanel.tsx:433-514).
export type TecidoRowDb = { id: string; tipo: string; numero: number; artigo_id: string | null; consumo: number | null; loss_percent: number | null; custo_previsto: number | null };
export type VarianteRowDb = { modelo_tecido_id: string; variante_tecido_id: string | null; ordem: number | null; multiplicador: number | null; complementa_variante_ids: string[] | null; variantes_tecido?: { artigo_id: string | null } | null };
export type OcLinkRowDb = { tipo: string; numero: number; ordem: number; oc_tecido_item_id: string; quantidade_m: number | null; prioridade: number | null };
export type AviamentoRowDb = { id: string; aviamento_id: string | null; variante_aviamento_id: string | null; consumo: number | null; loss_percent: number | null; custo_previsto: number | null };
export type EtiquetaRowDb = { id: string; etiqueta_id: string | null; cor_id: string | null; consumo: number | null; loss_percent: number | null; custo_previsto: number | null };
/** E1 (delta da sobra, §13.2/§13.7) — as 4 MARCAS são do SERVIDOR e só de leitura: quem confirmou a sobra (`sobra_confirmada_*`) e quem colocou o total (`grade_total_*`). Moram SÓ aqui (nunca em
 *  `GradeRow`): não entram no snapshot do "não salvo", na assinatura do BOM nem no payload do Salvar — o banco as grava (auth.uid()/relógio dele) e ignora qualquer valor vindo do cliente. */
export type GradeRowDb = {
  variante_numero: number; grades: Record<string, number> | null; grade_total: number | null;
  sobra_confirmada_por?: string | null; sobra_confirmada_em?: string | null; grade_total_por?: string | null; grade_total_em?: string | null;
};

// ── "Não salvo" ──────────────────────────────────────────────────────────────────────────────
/**
 * Serializa o BOM IGNORANDO `id` (ids de LINHA voláteis: `salvar_modelo_bom` apaga e re-insere a
 * cada save — Dev :86-94) e `custo_previsto` (DERIVADO de preço × consumo × loss; os preços chegam
 * em queries próprias e recalculam o custo DEPOIS da carga — não é edição do usuário).
 */
export function snapshotBom(e: EstadoBom): string {
  try {
    return JSON.stringify(e, (k, v) => (k === "id" || k === "custo_previsto" ? undefined : v));
  } catch {
    return String(e);
  }
}

/**
 * F3.2 micro-fix M2 — helper PURO extraído da expressão inline de `useFichaTecnica.capturar`
 * ("tocado E sujo NA CAPTURA", ver `BomCapturado.sujoNaCaptura` abaixo): tocou E (não há baseline
 * ainda OU o snapshot atual difere do baseline). Sem baseline (`base === null`) conta como sujo
 * (mesmo critério de `bomDivergeDaReferencia`, "sem referência = diverge") — cobre a 1ª carga,
 * antes de `guarda.baselineRef` ser semeado.
 */
export function bomSujoNaCaptura(tocado: boolean, snap: string, base: string | null): boolean {
  return tocado && (base === null || snap !== base);
}

/**
 * Fix pós-rebase I1 (IMPORTANTE) — "CAD sujo" NÃO pode depender de `podeEditar`. A versão anterior
 * (`cadGravavelRef.current && bomSujoNaCaptura(...)`) usava `cadGravavel = podeEditar && (cadExiste ||
 * ordemEnviada)` como gate — e `podeEditar` inclui a trava ÚNICA (permissão/enviado). Cenário: o usuário
 * mexe só em folhas/metragem/tamanho da folha (campos que não passam pro BOM); ANTES do Salvar, outra
 * pessoa envia à Explosão ou a permissão cai — `podeEditar` vira `false` NO MEIO do caminho.
 * `cadGravavelRef.current` (lido DEPOIS) também vira `false`, então `cadSujo` saía `false` mesmo com o CAD
 * tocado e divergente do baseline: `sujoNaCaptura=false` (se o BOM também não sujou), `limparTocado` roda, a
 * recarga traz o CAD do servidor e a edição some com "Modelo salvo" — sem aviso e sem chance de tentar de
 * novo (a mesma classe do bug que `deveLimparTocadoAposSalvar` já cobre pro BOM).
 * Fix: o gate correto é só D2 — "o CAD era ESPERADO" (`cadExiste || ordemEnviada`, o MESMO predicado de
 * `deveGravarCad` acima, sem o `podeEditar` dele) — não "pode editar AGORA". Antes da Ordem sem CAD
 * existente, não há CAD pra sujar (D2: o Planejamento nem cria a seção); com CAD esperado, o toque conta
 * mesmo que a trava tenha chegado depois — é exatamente o caso que o usuário precisa ser avisado.
 */
export function cadSujoNaCaptura(cadEsperado: boolean, tocado: boolean, snap: string, base: string | null): boolean {
  return cadEsperado && bomSujoNaCaptura(tocado, snap, base);
}

// ── Decisão da carga (F3.2, fix round 1 — I1/I2) ─────────────────────────────────────────────
/**
 * "Hidrata agora?" — extraída de `useFichaBom` (o efeito único de carga) p/ ser testável sem
 * montar hooks. As 5 queries do BOM podem resolver em commits separados (`bomFetching`); com
 * QUALQUER uma delas em refetch, a carga não deve mexer no estado (nem hidratar, nem comparar
 * com `aoRecarregarComTocado`) — senão mistura o cache velho de umas com o novo de outra. Regras,
 * em ordem: desabilitada ⇒ não; alguma query em refetch ⇒ não; algum dos 5 arrays de dados ainda
 * não chegou (`undefined`, primeira carga) ⇒ não; senão ⇒ sim (o chamador decide comparar
 * [tocado] ou hidratar [não tocado] — os dois ramos exigem o BOM estável).
 */
export function deveHidratarCarga(i: {
  habilitada: boolean;
  bomFetching: boolean;
  tecidosData: unknown;
  ocLinksData: unknown;
  aviamentosData: unknown;
  etiquetasData: unknown;
  gradesData: unknown;
  /** F3.3 — o CAD do modelo já chegou (`plan-ficha-cad`; `null` = "sem CAD" também é chegou). Ausente = não espera. */
  cadPronto?: boolean;
}): boolean {
  if (!i.habilitada) return false;
  if (i.bomFetching) return false;
  if (!i.tecidosData || !i.ocLinksData || !i.aviamentosData || !i.etiquetasData || !i.gradesData) return false;
  // F3.3 — a carga do CAD vai JUNTO com a do BOM (useFichaCad segue `cargaSeq`): sem o CAD, nenhum dos dois hidrata.
  if (i.cadPronto === false) return false;
  return true;
}

// ── Carga (Dev :870-946, :948-957, :976-984, :1029-1038) ────────────────────────────────────
export function hidratarBlocos(i: {
  tecidos: TecidoRowDb[];
  variantes: VarianteRowDb[];
  ocLinks: OcLinkRowDb[];
  planejados: string[];
}): TecidoBlock[] {
  const empty = makeEmptyBlocks();
  const linksByKey = new Map<string, OcAlloc[]>();
  for (const l of i.ocLinks) {
    const key = `${l.tipo}-${l.numero}-${l.ordem}`;
    const arr = linksByKey.get(key) ?? [];
    arr.push({ oc_tecido_item_id: l.oc_tecido_item_id, quantidade_m: Number(l.quantidade_m ?? 0), prioridade: Number(l.prioridade ?? 1) });
    linksByKey.set(key, arr);
  }
  linksByKey.forEach((arr) => arr.sort((a, b) => a.prioridade - b.prioridade));
  for (const t of i.tecidos) {
    const idx = empty.findIndex((b) => b.tipo === t.tipo && b.numero === t.numero);
    if (idx < 0) continue;
    const variantes = Array(10).fill(null) as (string | null)[];
    const multiplicadores = Array(10).fill(1) as number[];
    const oc_links = Array.from({ length: 10 }, () => [] as OcAlloc[]);
    const complementas = Array(10).fill(null) as (string[] | null)[];
    const varArtigos = new Set<string>();
    for (const v of i.variantes.filter((x) => x.modelo_tecido_id === t.id)) {
      const ord = (v.ordem ?? 1) - 1;
      if (ord >= 0 && ord < 10) {
        variantes[ord] = v.variante_tecido_id;
        multiplicadores[ord] = Number(v.multiplicador ?? 1) || 1;
        oc_links[ord] = linksByKey.get(`${t.tipo}-${t.numero}-${v.ordem ?? ord + 1}`) ?? [];
        complementas[ord] = Array.isArray(v.complementa_variante_ids) && v.complementa_variante_ids.length ? v.complementa_variante_ids : null;
      }
      const aid = v.variantes_tecido?.artigo_id;
      if (aid) varArtigos.add(aid);
    }
    // Substitutos: TODO artigo de variante salva que não é o principal (pool estrito, Dev :915-922).
    const artigoIdsExtra = t.tipo === "tecido" || t.tipo === "forro"
      ? Array.from(varArtigos).filter((aid) => aid && aid !== t.artigo_id)
      : [];
    empty[idx] = {
      id: t.id, tipo: t.tipo as TecidoBlock["tipo"], numero: t.numero,
      artigo_id: t.artigo_id, artigoIdsExtra,
      consumo: Number(t.consumo ?? 0), loss_percent: Number(t.loss_percent ?? 0), custo_previsto: Number(t.custo_previsto ?? 0),
      variantes, multiplicadores, oc_links, complementas,
    };
  }
  // G-mockup R5 — o Dev (:935-944) pré-preenche Tecido N com `tecidos_planejados[N-1]` SEMPRE que o
  // bloco está vazio; como a lista derivada inclui substitutos, um card com substituto reabria com
  // "Tecido 2" fantasma. Aqui SÓ quando o BOM está VAZIO (card do Planejamento que ainda não tem BOM).
  if (i.tecidos.length === 0) {
    i.planejados.forEach((artigoId, k) => {
      const idx = empty.findIndex((b) => b.tipo === "tecido" && b.numero === k + 1);
      if (idx >= 0 && artigoId && !empty[idx].artigo_id) empty[idx] = { ...empty[idx], artigo_id: artigoId };
    });
  }
  return empty;
}

export function hidratarAviamentos(rows: AviamentoRowDb[]): AviamentoRow[] {
  return rows.map((a) => ({
    id: a.id, aviamento_id: a.aviamento_id, variante_aviamento_id: a.variante_aviamento_id ?? null,
    consumo: Number(a.consumo ?? 0), loss_percent: Number(a.loss_percent ?? 0), custo_previsto: Number(a.custo_previsto ?? 0),
  }));
}

export function hidratarEtiquetas(rows: EtiquetaRowDb[]): ModeloEtiquetaRow[] {
  return rows.map((e) => ({
    id: e.id, etiqueta_id: e.etiqueta_id, cor_id: e.cor_id,
    consumo: Number(e.consumo ?? 0), loss_percent: Number(e.loss_percent ?? 0), custo_previsto: Number(e.custo_previsto ?? 0),
  }));
}

export function hidratarGrades(rows: GradeRowDb[]): GradeRow[] {
  return rows.map((g) => ({ variante_numero: g.variante_numero, grades: (g.grades ?? {}) as Record<string, number>, grade_total: g.grade_total ?? 0 }));
}

// ── Grade (Dev :1430-1468) ───────────────────────────────────────────────────────────────────
/** As cores do Tecido 1 em ordem de SLOT, com o NÚMERO da cor = posição do slot (1..10) = `modelo_tecido_variantes.ordem` = `modelo_grades.variante_numero`.
 *  E1 (desenho 5.2, "buraco na numeração"): NÃO para no 1º buraco — um card legado com as cores 1–7 e 9 mostra as 8 (a cor 9 continua sendo o número 9, que é
 *  onde está a grade dela). A renumeração da E1 (e o "— Remover —" da tela, que desloca as seguintes) não deixa buraco novo; os legados saem na correção única. */
export function tecido1Slots(blocks: TecidoBlock[]): { numero: number; id: string }[] {
  const t1 = blocks.find((b) => b.tipo === "tecido" && b.numero === 1);
  if (!t1) return [];
  const out: { numero: number; id: string }[] = [];
  t1.variantes.forEach((v, i) => { if (v) out.push({ numero: i + 1, id: v }); });
  return out;
}

/** Variantes do Tecido 1 em ordem (as colunas da grade) — sem parar no buraco: ver `tecido1Slots`. */
export function tecido1VarianteIds(blocks: TecidoBlock[]): string[] {
  return tecido1Slots(blocks).map((s) => s.id);
}

/** O número de cada cor de `tecido1VarianteIds` (mesma ordem): 1..N sem buraco; com buraco legado pula o número que falta. */
export function tecido1VarianteNumeros(blocks: TecidoBlock[]): number[] {
  return tecido1Slots(blocks).map((s) => s.numero);
}

/** Variante ACRESCENTADA pelo usuário na sessão HERDA a grade da 1ª com quantidade; monotônica (devolve `prev` se nada muda). `cores` = quantas cores
 *  (1..N) OU a lista dos números a herdar (nunca o buraco). E1 (Ruling 56): isto vale SÓ para a cor que o usuário acabou de pôr — AO CARREGAR o card a
 *  cor sem linha de grade fica VAZIA (D4: sem linha = sem peças; copiar a 1ª linha fabricaria dado que o Salvar gravaria). */
export function herdarGrades(prev: GradeRow[], cores: number | number[]): GradeRow[] {
  const numeros = Array.isArray(cores) ? cores : Array.from({ length: Math.max(0, cores) }, (_, i) => i + 1);
  if (numeros.length === 0 || prev.length === 0) return prev;
  // Rodada 3: só uma linha COM quantidade é base (sem o antigo `?? prev[0]`: uma linha de total 0 virava "base" e a cor ficava vazia para sempre).
  const base = prev.find((g) => (g.grade_total || 0) > 0);
  if (!base) return prev;
  let changed = false;
  const next = [...prev];
  for (const n of numeros) {
    if (!next.some((g) => g.variante_numero === n)) {
      next.push({ variante_numero: n, grades: { ...base.grades }, grade_total: base.grade_total });
      changed = true;
    }
  }
  return changed ? next.sort((a, b) => a.variante_numero - b.variante_numero) : prev;
}

const mesmaLinha = (a: GradeRow, b: GradeRow): boolean => {
  if ((a.grade_total || 0) !== (b.grade_total || 0)) return false;
  const ga = a.grades ?? {};
  const gb = b.grades ?? {};
  const ka = Object.keys(ga);
  return ka.length === Object.keys(gb).length && ka.every((k) => k in gb && (ga[k] ?? 0) === (gb[k] ?? 0));
};

/** E1 (Ruling 56 + 59) — as cores ACRESCENTADAS pelo usuário e AINDA NÃO EDITADAS (`seguidoras`) ACOMPANHAM a linha-base: a linha de cada uma é sempre a CÓPIA ATUAL
 *  da base, enquanto o usuário não editar a própria linha. Base = a 1ª linha (por número) COM quantidade (`grade_total > 0`) que NÃO é seguidora — a tecla "9" de "90" no total
 *  da cor 1 não deixa o resto para trás, e uma linha de total 0 nunca é base (sem o antigo fallback `prev[0]`). Sem base (ainda não existe ou voltou a 0) as seguidoras
 *  voltam a "sem linha" (vazias). Devolve `prev` (a MESMA referência) quando nada muda — idempotente, sem render extra. */
export function acompanharBase(prev: GradeRow[], seguidoras: number[]): GradeRow[] {
  if (seguidoras.length === 0) return prev;
  const seg = new Set(seguidoras);
  const base = [...prev]
    .sort((a, b) => a.variante_numero - b.variante_numero)
    .find((g) => !seg.has(g.variante_numero) && (g.grade_total || 0) > 0);
  const copia = (n: number): GradeRow => ({ variante_numero: n, grades: { ...base!.grades }, grade_total: base!.grade_total });
  let changed = false;
  const next: GradeRow[] = [];
  for (const g of prev) {
    if (!seg.has(g.variante_numero)) { next.push(g); continue; }
    if (!base) { changed = true; continue; } // a base sumiu: a seguidora volta a "sem linha"
    if (mesmaLinha(g, base)) { next.push(g); continue; }
    next.push(copia(g.variante_numero));
    changed = true;
  }
  if (base) {
    for (const n of seguidoras) {
      if (prev.some((g) => g.variante_numero === n)) continue;
      next.push(copia(n));
      changed = true;
    }
  }
  return changed ? next.sort((a, b) => a.variante_numero - b.variante_numero) : prev;
}

// ── Estado da cor e SOBRA pela proporção (E1, delta da sobra §13) ───────────────────────────────

/** As 4 marcas do servidor por cor (`variante_numero`) — só leitura, para o estado da cor e o nome de quem confirmou/colocou o total. */
export function marcasPorCor(rows: GradeRowDb[] | null | undefined): Map<number, GradeRowDb> {
  return new Map((rows ?? []).map((r) => [r.variante_numero, r]));
}

/** Os ids dos usuários que aparecem nas marcas (alimenta `useNomesUsuarios`). */
export function idsDasMarcas(rows: GradeRowDb[] | null | undefined): string[] {
  const ids: string[] = [];
  for (const r of rows ?? []) { if (r.sobra_confirmada_por) ids.push(r.sobra_confirmada_por); if (r.grade_total_por) ids.push(r.grade_total_por); }
  return ids;
}

const celulaNum = (v: unknown): number => Number(v) || 0;
const mesmosTamanhos = (a: Record<string, number> | null | undefined, b: Record<string, number> | null | undefined): boolean => {
  const ga = a ?? {}; const gb = b ?? {};
  for (const k of new Set([...Object.keys(ga), ...Object.keys(gb)])) if (celulaNum(ga[k]) !== celulaNum(gb[k])) return false;
  return true;
};
const mesmaProporcao = (a: Record<string, number> | null | undefined, b: Record<string, number> | null | undefined, tamanhos: string[]): boolean =>
  tamanhos.every((t) => proporcaoDoTamanho(a, t) === proporcaoDoTamanho(b, t));

/**
 * Debugger C-009/C-015 (Deploy A): mudar a PROPORÇÃO do card com uma cor de sobra CONFIRMADA no servidor torna a marca incoerente (a marca só vale com a proporção em que foi dada) — mas a proporção é coluna do
 * cabeçalho e fica FORA do snapshot do BOM, então com o "Cálculo automático" desligado (as células não se mexem) o BOM não ficava "sujo": o Salvar ia com `_bom: null`, gravava a proporção calado e a linha
 * ficava com uma marca que a trava do banco já recusa. Esta é a condição para o BOM IR JUNTO nesse Salvar — o servidor (`_e1_grade_gravar`) confere a marca contra a proporção do card e recusa com
 * `grade_nao_fecha` (cor + os dois números). `proporcoesBase` ausente/nula = a proporção do servidor não é conhecida aqui: não decide (false). Sem nenhuma marca no servidor, a proporção sozinha nunca
 * deixa uma linha incoerente (total = soma não depende dela), então o BOM não precisa ir.
 */
export function proporcaoMudouComMarca(i: {
  proporcoes: Record<string, number> | null | undefined; proporcoesBase: Record<string, number> | null | undefined; tamanhos: string[]; marcas: GradeRowDb[] | null | undefined;
}): boolean {
  if (!i.proporcoesBase) return false;
  if (mesmaProporcao(i.proporcoes, i.proporcoesBase, i.tamanhos)) return false;
  return (i.marcas ?? []).some((r) => !!r.sobra_confirmada_em);
}

/** A linha da tela é IGUAL à linha que o servidor tem (total e tamanhos)? */
function igualABase(linha: GradeRow, base: GradeRowDb): boolean {
  return Math.round(celulaNum(linha.grade_total)) === Math.round(celulaNum(base.grade_total)) && mesmosTamanhos(linha.grades, base.grades);
}

/**
 * A CONFIRMAÇÃO do servidor vale para a linha da tela? SÓ quando total, tamanhos E proporção são iguais aos da base lida do servidor (74 → 75 dá os MESMOS tamanhos 8/16/24/24 e, com a marca do 74,
 * sairia "confirmada" — errado: o servidor apaga a marca quando o total muda). `proporcoesBase` ausente/nula = a proporção do servidor não é conhecida aqui e só total + tamanhos contam.
 * Sem marca gravada = null.
 */
export function marcaDaLinha(i: {
  linha: GradeRow; base: GradeRowDb | undefined; proporcoes: Record<string, number> | null | undefined;
  proporcoesBase?: Record<string, number> | null; tamanhos: string[];
}): { por: string | null; em: string } | null {
  const b = i.base;
  if (!b || !b.sobra_confirmada_em) return null;
  if (!igualABase(i.linha, b)) return null;
  if (i.proporcoesBase && !mesmaProporcao(i.proporcoes, i.proporcoesBase, i.tamanhos)) return null;
  return { por: b.sobra_confirmada_por ?? null, em: b.sobra_confirmada_em };
}

/**
 * O ESTADO da cor `linha` do Tecido 1 no Sheet (`estadoDaGrade`, src/lib/grade-sobra.ts — as 5 mensagens em ordem fixa) com a marca do servidor só quando a linha é igual à base (`marcaDaLinha`) e o
 * autor do total (`grade_total_por`) só quando o TOTAL é o da base (se a pessoa mudou o total, o autor é ela mesma e o texto vai sem nome). Cor DISTRIBUÍDA por loja (`distribuicao`, do plano da vaga —
 * Ruling 50) fica fora de sobra/confirmada/não encaixa; sem a grade da loja carregada só o "não fecha" vale. `distribuicaoPronta` falso (carregando/erro) = DESCONHECIDO, não "fora": o âmbar espera.
 * Sem linha = ok (cor vazia).
 */
export function estadoDaCorDaLinha(i: {
  linha: GradeRow | undefined; base: GradeRowDb | undefined;
  proporcoes: Record<string, number> | null | undefined; proporcoesBase?: Record<string, number> | null;
  tamanhos: string[]; tamanhoTipo: TamanhoTipo | null | undefined;
  distribuicao: Distribuicao | null | undefined; distribuicaoPronta: boolean;
}): EstadoGrade {
  const linha = i.linha;
  if (!linha) return { tipo: "ok" };
  const total = Math.round(celulaNum(linha.grade_total));
  if (i.tamanhos.length === 0) {
    const soma = somaGravada(linha.grades);
    return total !== soma ? { tipo: "nao_fecha", soma } : { tipo: "ok" };
  }
  const distribuida = temDistribuicao(i.distribuicao);
  const e = estadoDaGrade({
    grades: linha.grades, total, proporcoes: i.proporcoes ?? {}, tamanhos: i.tamanhos, tipo: i.tamanhoTipo ?? null,
    distribuida,
    celulaManualDist: distribuida && Object.values(i.distribuicao ?? {}).some((l) => (l?.manuais?.length ?? 0) > 0),
    marca: marcaDaLinha({ linha, base: i.base, proporcoes: i.proporcoes, proporcoesBase: i.proporcoesBase, tamanhos: i.tamanhos }),
    totalPor: i.base && Math.round(celulaNum(i.base.grade_total)) === total ? (i.base.grade_total_por ?? null) : null,
  });
  if (!i.distribuicaoPronta && (e.tipo === "fora" || e.tipo === "nao_encaixa")) return { tipo: "ok" };
  return e;
}

/**
 * As cores do Tecido 1 que PEDEM CONFIRMAÇÃO neste Salvar = as que estão no estado "sobra" (vermelho "Sobram X peças…": tamanhos = a conta nova, total > Σ, e SEM confirmação válida — linha
 * editada ≠ base, ou carregada sem marca). A "não encaixa" (âmbar, linhas que o sistema já tinha repartido) NÃO abre diálogo: nunca é refeita sem a pessoa mexer. Cor distribuída por loja
 * (`distribuidas`) nunca (a soma das lojas fecha o total) e, com `distribuicaoPronta: false`, nada se pergunta (desconhecido). Ordem = a da grade.
 */
export function coresComSobraPendente(
  grades: GradeRow[], base: GradeRowDb[] | null | undefined, proporcoes: Record<string, number> | null | undefined,
  tamanhos: string[], tipo: TamanhoTipo | null | undefined,
  opcoes?: { proporcoesBase?: Record<string, number> | null; distribuidas?: ReadonlySet<number>; distribuicaoPronta?: boolean },
): number[] {
  // Ruling 85 (P-57): com a distribuição por loja AINDA não carregada não se sabe quais cores são distribuídas — nenhuma pergunta (o Salvar espera a distribuição chegar).
  if (opcoes?.distribuicaoPronta === false) return [];
  const marcas = marcasPorCor(base);
  return [...grades].sort((a, b) => a.variante_numero - b.variante_numero)
    .filter((g) => !opcoes?.distribuidas?.has(g.variante_numero)
      && estadoDaCorDaLinha({
        linha: g, base: marcas.get(g.variante_numero), proporcoes, proporcoesBase: opcoes?.proporcoesBase, tamanhos, tamanhoTipo: tipo,
        distribuicao: undefined, distribuicaoPronta: true,
      }).tipo === "sobra")
    .map((g) => g.variante_numero);
}

/** Os itens do DIÁLOGO da sobra (`ConfirmarSobraDialog`): foto pela hierarquia do dono (`fotoPrincipal(draft)`), nome, SKU (= REF do card; Ruling 63, o "SKU até a cor", segue como concern), nome da cor,
 *  proporção, "Tamanho em" e o total digitado. `chave` = o número da cor (texto). */
export function itensSobraDoCard(i: {
  numeros: number[]; grades: GradeRow[]; proporcoes: Record<string, number> | null | undefined; tamanhos: string[]; tipo: TamanhoTipo | null | undefined;
  nomeDaCor: (numero: number) => string | null; card: { fotoPath: string | null; nome: string; ref: string | null };
}): ItemSobra[] {
  return i.numeros.map((n) => ({
    chave: String(n), fotoPath: i.card.fotoPath, nome: i.card.nome, sku: i.card.ref?.trim() ? i.card.ref.trim() : null,
    cor: i.nomeDaCor(n) ?? `Cor ${n}`, proporcoes: i.proporcoes ?? {}, tamanhos: i.tamanhos, tipo: i.tipo ?? null,
    total: Math.round(celulaNum(i.grades.find((g) => g.variante_numero === n)?.grade_total)),
  }));
}

/** A "foto" da linha da cor no instante da confirmação: total + tamanhos (sem zeros) + a proporção que vale agora. `confirma_sobra: true` só vai se a linha de AGORA ainda tem a MESMA foto — cobre o retry
 *  do P0409 (a proporção veio de um merge) e a tecla digitada em voo. */
export function assinaturaSobra(linha: GradeRow | undefined, proporcoes: Record<string, number> | null | undefined, tamanhos: string[]): string | null {
  if (!linha) return null;
  const cel = Object.entries(linha.grades ?? {}).map(([k, v]) => [k, celulaNum(v)] as const).filter(([, v]) => v !== 0).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify([Math.round(celulaNum(linha.grade_total)), cel, tamanhos.map((t) => proporcaoDoTamanho(proporcoes, t))]);
}

/**
 * O estado da leitura da DISTRIBUIÇÃO por loja do plano (Ruling 85 / P-57, padrão do sistema): `pronta` = chegou ALGUMA vez (`data !== undefined`) — um refetch que falha DEPOIS de carregar mantém o último
 * dado bom e NÃO trava de novo; `erro` = a 1ª carga falhou (depois do retry) E continua sem dado, inclusive durante o "Tentar de novo" (o RQ zera `isError` ao começar a releitura de uma query sem dado — o
 * `errorUpdateCount` guarda que já errou); `tentando` = a releitura da 1ª carga em curso. Sem dado o Salvar espera e a seção Grade fica travada.
 */
export function estadoDaDistribuicao(q: { data: unknown; isError: boolean; isFetching: boolean; errorUpdateCount?: number }): { pronta: boolean; erro: boolean; tentando: boolean } {
  const pronta = q.data !== undefined;
  const jaErrou = q.isError || (q.errorUpdateCount ?? 0) > 0;
  return { pronta, erro: !pronta && jaErrou, tentando: !pronta && jaErrou && q.isFetching };
}

/** As cores confirmadas no diálogo que SEGUEM com a mesma linha (`assinaturaSobra` de agora = a da confirmação): só nelas o Salvar manda `confirma_sobra: true`, e só elas saem da lista do diálogo. */
export function confirmadasVigentes(
  grades: GradeRow[], confirmadas: ReadonlyMap<number, string> | null | undefined, proporcoes: Record<string, number> | null | undefined, tamanhos: string[],
): Set<number> {
  const vigentes = new Set<number>();
  if (!confirmadas || confirmadas.size === 0) return vigentes;
  for (const g of grades) if (confirmadas.get(g.variante_numero) === assinaturaSobra(g, proporcoes, tamanhos)) vigentes.add(g.variante_numero);
  return vigentes;
}

// ── Casar variantes (Dev :1488-1564) ─────────────────────────────────────────────────────────
export function paresComplementares(blocks: TecidoBlock[]): { t1id: string; compVarId: string }[] {
  const out: { t1id: string; compVarId: string }[] = [];
  blocks.forEach((b) => {
    if (b.tipo === "tecido" && b.numero === 1) return;
    (b.complementas ?? []).forEach((t1ids, i) => {
      const compVarId = b.variantes[i];
      if (!compVarId || !t1ids) return;
      t1ids.forEach((t1id) => { if (t1id) out.push({ t1id, compVarId }); });
    });
  });
  return out;
}

export function tecido1VariantesInfo(i: {
  ids: string[];
  /** O número de cada cor de `ids` (mesma ordem; `tecido1VarianteNumeros`). Omitido = 1..N (sem buraco). */
  numeros?: number[];
  labels: Record<string, string>;
  varianteArtigoMap: Record<string, string>;
  nomeArtigo: (artigoId: string | undefined) => string | undefined;
  pares: { t1id: string; compVarId: string }[];
  compLabels: Record<string, string>;
}): GradeVarianteInfo[] {
  const artigosNoPool = new Set(i.ids.map((id) => i.varianteArtigoMap[id]).filter(Boolean));
  const multiTecido = artigosNoPool.size > 1;
  return i.ids.map((id, k) => {
    const partes = Array.from(new Set(
      i.pares
        .filter((p) => p.t1id === id)
        .map((p) => [i.nomeArtigo(i.varianteArtigoMap[p.compVarId]), i.compLabels[p.compVarId]].filter(Boolean).join(" · "))
        .filter(Boolean),
    ));
    return {
      numero: i.numeros?.[k] ?? k + 1,
      label: i.labels[id] ?? "",
      tecido: multiTecido ? (i.nomeArtigo(i.varianteArtigoMap[id]) ?? undefined) : undefined,
      complemento: partes.length > 0 ? partes.join(", ") : undefined,
    };
  });
}

// ── Totais (Dev :1388-1401) ──────────────────────────────────────────────────────────────────
export type TotaisBom = {
  tecido: number; forro: number; entretela: number; aviamento: number; etiqueta: number;
  custosAdicionais: number;
  /** Materiais do BOM (tecido+forro+entretela+aviamento+etiqueta) — SEM custos adicionais e SEM M.O. */
  materiaisBom: number;
  terceirizados: number;
  /** Custo de 1 Peça (Dev): materiais + M.O. + custos adicionais. */
  peca: number;
};

export function totaisBom(i: {
  blocks: TecidoBlock[]; aviamentos: AviamentoRow[]; etiquetas: ModeloEtiquetaRow[];
  custosAdicionais: unknown; maoObra: number;
}): TotaisBom {
  const sum = (tipo: TecidoBlock["tipo"]) => i.blocks.filter((b) => b.tipo === tipo).reduce((s, b) => s + (b.custo_previsto || 0), 0);
  const tecido = sum("tecido");
  const forro = sum("forro");
  const entretela = sum("entretela");
  const aviamento = i.aviamentos.reduce((s, r) => s + (r.custo_previsto || 0), 0);
  const etiqueta = i.etiquetas.reduce((s, r) => s + (r.custo_previsto || 0), 0);
  const custosAdicionais = somaCustosAdicionais(i.custosAdicionais);
  const terceirizados = Number(i.maoObra) || 0;
  const t = { tecido, forro, entretela, aviamento, etiqueta, custosAdicionais, materiaisBom: tecido + forro + entretela + aviamento + etiqueta, terceirizados, peca: 0 };
  return { ...t, peca: pecaCom(t, terceirizados) };
}

/** Custo de 1 Peça com OUTRA mão de obra — mesma ordem de soma do Dev (:1399). */
export function pecaCom(t: Pick<TotaisBom, "tecido" | "forro" | "entretela" | "aviamento" | "etiqueta" | "custosAdicionais">, maoObra: number): number {
  return t.tecido + t.forro + t.entretela + t.aviamento + t.etiqueta + (Number(maoObra) || 0) + t.custosAdicionais;
}

// ── Derivações do Salvar (Dev :1937-1948, :1973-2025, :2038-2060) ────────────────────────────
/** `tecidos_planejados` DERIVADO: principais dos blocos Tecido (por número) + substitutos usados. */
export function tecidosPlanejadosDerivados(blocks: TecidoBlock[], varianteArtigoMap: Record<string, string>): string[] {
  const out: string[] = [];
  const push = (id?: string | null) => { if (id && !out.includes(id)) out.push(id); };
  blocks.filter((b) => b.tipo === "tecido" && !!b.artigo_id).sort((a, b) => a.numero - b.numero).forEach((b) => push(b.artigo_id));
  blocks.filter((b) => b.tipo === "tecido").sort((a, b) => a.numero - b.numero).forEach((b) => b.variantes.forEach((v) => push(v ? varianteArtigoMap[v] : null)));
  return out;
}

export type TecidoPayload = {
  artigo_id: string; numero: number; tipo: TecidoBlock["tipo"];
  consumo: number; loss_percent: number; custo_previsto: number;
  variantes: (string | null)[]; multiplicadores: number[]; complementas: (string[] | null)[];
  oc_links: { ordem: number; variante_tecido_id: string; oc_tecido_item_id: string; quantidade_m: number; prioridade: number }[];
};

export function montarTecidosPayload(blocks: TecidoBlock[]): TecidoPayload[] {
  return blocks.filter((b) => b.artigo_id).map((b) => {
    const t1 = b.tipo === "tecido" && b.numero === 1;
    return {
      artigo_id: b.artigo_id as string, numero: b.numero, tipo: b.tipo,
      consumo: b.consumo || 0, loss_percent: b.loss_percent || 0, custo_previsto: b.custo_previsto || 0,
      variantes: b.variantes,
      // Tecido 1 é sempre 1:1 (âncora) e nunca casa; complementares levam multiplicador e casamento.
      multiplicadores: t1 ? b.variantes.map(() => 1) : b.multiplicadores.map((m) => Number(m) || 1),
      complementas: t1 ? b.variantes.map(() => null) : b.variantes.map((_, i) => {
        const a = b.complementas?.[i];
        return a && a.length ? a : null;
      }),
      oc_links: b.variantes.flatMap((vid, i) => {
        const allocs = b.oc_links?.[i] ?? [];
        if (!vid) return [];
        return allocs.filter((al) => al.oc_tecido_item_id).map((al) => ({
          ordem: i + 1, variante_tecido_id: vid, oc_tecido_item_id: al.oc_tecido_item_id,
          quantidade_m: al.quantidade_m ?? 0, prioridade: al.prioridade ?? 1,
        }));
      }),
    };
  });
}

export type AviamentoPayload = { aviamento_id: string; variante_aviamento_id: string | null; numero: number; consumo: number; loss_percent: number; custo_previsto: number };

export function montarAviamentosPayload(rows: AviamentoRow[]): AviamentoPayload[] {
  return rows.filter((r) => r.aviamento_id).map((r, i) => ({
    aviamento_id: r.aviamento_id as string, variante_aviamento_id: r.variante_aviamento_id || null, numero: i + 1,
    consumo: r.consumo || 0, loss_percent: r.loss_percent || 0, custo_previsto: r.custo_previsto || 0,
  }));
}

/** Uma linha de grade como o servidor a recebe: as 3 colunas de sempre + `confirma_sobra` (E1, delta da sobra). As MARCAS (`sobra_confirmada_*`, `grade_total_*`) NUNCA vão no payload. */
export type GradePayload = GradeRow & { confirma_sobra?: boolean };

/** `grade_total` = o total DIGITADO (pode ser maior que a soma dos tamanhos: a sobra pela proporção). Com `confirmadas` (interno), TODA linha leva `confirma_sobra` booleano — `true` só nas cores que a pessoa
 *  confirmou no diálogo, `false` nas demais (assim o servidor RECUSA sobra calada em vez de cair no "caminho antigo" = maior resto, que é o que a chave ausente significa). Sem `confirmadas` (comprado,
 *  Duplicar sem marca, comparações) a chave NÃO vai. */
export function montarGradesPayload(grades: GradeRow[], confirmadas?: ReadonlySet<number>): GradePayload[] {
  return grades.map((g) => ({
    variante_numero: g.variante_numero, grades: g.grades, grade_total: g.grade_total,
    ...(confirmadas ? { confirma_sobra: confirmadas.has(g.variante_numero) } : {}),
  }));
}

export type EtiquetaRowPayload = { modelo_id: string; etiqueta_id: string; cor_id: string | null; numero: number; consumo: number; loss_percent: number; custo_previsto: number };
export type OpEtiqueta = { tipo: "atualizar"; id: string; row: EtiquetaRowPayload } | { tipo: "inserir"; row: EtiquetaRowPayload };

/** Diff por id de `modelo_etiquetas` (etiqueta não reserva estoque — fora da RPC do BOM, como no Dev). */
export function planoEtiquetas(rows: ModeloEtiquetaRow[], idsServidor: string[], modeloId: string): { ops: OpEtiqueta[]; apagar: string[] } {
  const validas = rows.filter((r) => r.etiqueta_id);
  const mantidos = new Set(validas.filter((r) => r.id).map((r) => r.id as string));
  const ops: OpEtiqueta[] = validas.map((r, i) => {
    const row: EtiquetaRowPayload = {
      modelo_id: modeloId, etiqueta_id: r.etiqueta_id as string, cor_id: r.cor_id || null, numero: i + 1,
      consumo: r.consumo || 0, loss_percent: r.loss_percent || 0, custo_previsto: r.custo_previsto || 0,
    };
    return r.id ? { tipo: "atualizar", id: r.id, row } : { tipo: "inserir", row };
  });
  return { ops, apagar: idsServidor.filter((id) => !mantidos.has(id)) };
}

// ── Card novo / Duplicar (G-mockup R3, decisão F3 #9) ────────────────────────────────────────
/** Artigo dos blocos Tecido, por número (sem substitutos, sem forro/entretela). */
export function artigosTecidoPrincipais(blocks: TecidoBlock[]): string[] {
  return blocks.filter((b) => b.tipo === "tecido" && !!b.artigo_id).sort((a, b) => a.numero - b.numero).map((b) => b.artigo_id as string);
}

/** BOM inicial = Tecido 1..3 só com o artigo (o Dev só mostra 3 blocos por tipo). `lossPadrao` = % Loss padrão da loja (loss-geral T9): a linha NASCE com ele; ausente = 0. */
export function blocosTecidosIniciais(artigoIds: string[], lossPadrao?: number): TecidoPayload[] {
  return artigoIds.filter(Boolean).slice(0, 3).map((artigo_id, i) => ({
    artigo_id, numero: i + 1, tipo: "tecido",
    consumo: 0, loss_percent: lossInicial(lossPadrao), custo_previsto: 0,
    variantes: [], multiplicadores: [], complementas: [], oc_links: [],
  }));
}

// ── Linha NOVA nasce com o % Loss padrão da loja (loss-geral T9, spec §4.3) ────────────────────────
// Só onde a linha é CRIADA — a carga (`hidratar*`: `Number(x ?? 0)`) e o CAD (`loss_percent_cad` nasce 0) NÃO passam por aqui, e cópia
// (Replicar/Duplicar/Importar de modelo) mantém o loss da origem. `lossPadrao` ausente (carregando/erro/loja sem padrão) = 0, como antes.
/** "+ linha" de Aviamentos no Sheet. */
export function aviamentoNovo(lossPadrao?: number): AviamentoRow {
  return { aviamento_id: null, variante_aviamento_id: null, consumo: 0, loss_percent: lossInicial(lossPadrao), custo_previsto: 0 };
}
/** "+ linha" de Insumos no Sheet e "+ insumo" do "+ Novo". */
export function insumoNovo(lossPadrao?: number): ModeloEtiquetaRow {
  return { etiqueta_id: null, cor_id: null, consumo: 0, loss_percent: lossInicial(lossPadrao), custo_previsto: 0 };
}
/**
 * Bloco de tecido do Sheet: as vagas existem desde sempre (`makeEmptyBlocks`), então "nascer" = escolher o 1º artigo num bloco VAZIO. Devolve o patch com
 * o padrão em `loss_percent` SÓ nesse caso: bloco que já tem artigo (troca), patch que já traz a perda, bloco vazio com perda já digitada (o campo é
 * editável antes do artigo) e loja sem padrão (0/ausente) devolvem o MESMO patch (mesma referência) — nenhum efeito colateral novo.
 */
export function comLossDeNascimento(atual: Pick<TecidoBlock, "artigo_id" | "loss_percent">, patch: Partial<TecidoBlock>, lossPadrao?: number): Partial<TecidoBlock> {
  const padrao = lossInicial(lossPadrao);
  if (padrao <= 0 || !patch.artigo_id || patch.loss_percent !== undefined) return patch;
  if (atual.artigo_id || (atual.loss_percent || 0) !== 0) return patch;
  return { ...patch, loss_percent: padrao };
}

// ── Selos e pools ────────────────────────────────────────────────────────────────────────────
export type ResumoBom = { nTecidos: number; todosBlocosComArtigoTemVariante: boolean; nAviamentos: number; nInsumos: number; gradeTotalGeral: number };

export function resumoBom(e: EstadoBom): ResumoBom {
  return {
    nTecidos: e.blocks.filter((b) => b.tipo === "tecido" && !!b.artigo_id).length,
    todosBlocosComArtigoTemVariante: e.blocks.filter((b) => !!b.artigo_id).every((b) => b.variantes.some((v) => !!v)),
    nAviamentos: e.aviamentos.filter((r) => !!r.aviamento_id).length,
    nInsumos: e.etiquetas.filter((x) => !!x.etiqueta_id).length,
    gradeTotalGeral: e.grades.reduce((s, g) => s + (g.grade_total || 0), 0),
  };
}

/** Artigos cujas variantes o Sheet precisa conhecer (Dev :780-790): lista + forros/entretelas + blocos. */
export function relevantArtigoIds(i: { planejados: string[]; extras: string[]; blocks: TecidoBlock[] }): string[] {
  const s = new Set<string>();
  i.planejados.forEach((id) => id && s.add(id));
  i.extras.forEach((id) => id && s.add(id));
  i.blocks.forEach((b) => {
    if (b.artigo_id) s.add(b.artigo_id);
    (b.artigoIdsExtra ?? []).forEach((x) => x && s.add(x));
  });
  return Array.from(s).sort();
}

// ── Captura do Salvar ────────────────────────────────────────────────────────────────────────
/** F3.4 — o que o Salvar passa à captura sobre a grade cor × tamanho do COMPRADO (fonte única — decisão F3 #4). */
export type GradeExternaCaptura = {
  /** Linhas do rascunho da grade (`linhasGradeComprado`). */
  rascunho: GradeRow[];
  /** O rascunho difere do semeado (`gradeRevendaDirty`). */
  editada: boolean;
  /** JSON do rascunho neste instante (vira o baseline se a grade gravar pelo BOM). */
  estadoJson: string;
  /** JSON do baseline semeado (`gradeRevendaBaseRef.current`) — p/ conferir se o servidor mudou (importado). */
  baseJson: string;
  /** Importado: a grade grava PELO BOM (a revenda grava por `salvar_grade_revenda`, que recusa origem ≠ revenda). */
  gravaPeloBom: boolean;
  /** R1 do G-plano F3.4 — a grade do SERVIDOR lida no PRÓPRIO Salvar (`lerGradeServidorComprado`: `rev` + grade num SELECT
   *  só). NUNCA o cache `plan-ficha-grades`. null = não lida (card novo) — num comprado que grava o BOM, a captura LANÇA. */
  servidor: GradeRowDb[] | null;
};

export type BomCapturado = {
  estado: EstadoBom;
  snapshot: string;
  /** O baseline do BOM (`snapshotBom` do que o servidor tinha quando a ficha foi semeada) NO INSTANTE da captura; null = ainda sem referência. Só a prévia dos campos obrigatórios o lê (quais blocos mudaram). */
  snapshotBase?: string | null;
  /** Vai gravar o BOM? = pode editar E tocou E difere do baseline ("carregado E sujo"). */
  gravar: boolean;
  /**
   * Fix final ROUND 2, item 1 (M1) — "tocado E sujo NA CAPTURA" (tocou E o snapshot difere do baseline no
   * INSTANTE do `capturar()`), SEM exigir `podeEditarRef.current` (diferente de `gravar` acima). Cenários que
   * tocam sem sujar de verdade — tocar e desfazer, ou `updateProporcao`/`toggleGradeAuto` com grade
   * zerada/`oldSum=0` (marcam tocado mas não mudam o snapshot, porque a grade não tinha nada a redistribuir)
   * — saem `false` aqui mesmo com `colecoesTouchadasRef.current=true`; usado por `deveLimparTocadoAposSalvar`
   * em vez do `tocado` cru (ver `useFichaTecnica.aposSalvar`).
   *
   * Fix T9 I2 da F3.3 (rebase F3.3→3adfbd3 — UM campo só): "havia algo NÃO SALVO na captura?" = BOM sujo OU CAD sujo
   * (o CAD só quando é gravável/esperado — `cadGravavel`, D2 não conta), os dois pela MESMA fórmula
   * (`bomSujoNaCaptura`, acima) lida das refs — não de `guarda.dirty`/`guardaCad.dirty` (STATE, um render atrasado).
   */
  sujoNaCaptura: boolean;
  flags: FlagsBom;
  idsEtiquetasServidor: string[];
  tecidosPlanejados: string[];
  /** Totais SEM mão de obra (a MO entra no Salvar). null = ficha não carregada / sem permissão / somente leitura. */
  totais: TotaisBom | null;
  /** F3.3 — o CAD que este Salvar grava (`deveGravarCad`; decisão F3 #7 "todo Salvar regrava", com guardas). */
  cad: CadCapturado;
  /** F3.4 — comprado: o `_grades` do `salvar_modelo_bom` (a grade cor × tamanho — ele APAGA todas). null = interno (`estado.grades`). */
  gradesPayload: GradeRow[] | null;
  /** F3.4 — importado: a grade cor × tamanho grava por ESTE BOM; o JSON do rascunho enviado vira o baseline dela. */
  gradeExterna: { estadoJson: string } | null;
  /** F3.4 — importado: a grade do SERVIDOR mudou desde a abertura (outra pessoa) ⇒ o Salvar não grava (P0409 + recarga). */
  gradeConflito: boolean;
  /** E1 (delta da sobra) — as cores que a pessoa CONFIRMOU no diálogo e cuja linha segue igual à foto da confirmação: vão com `confirma_sobra: true` (BOM e CAD); as demais, `false`. Vazio no comprado. */
  sobraConfirmadas: ReadonlySet<number>;
  /**
   * Item C (fix round 2; SUBSTITUÍDO como fonte no fix round 3) — `motivoSomenteLeitura === "enviado"` no
   * INSTANTE da captura. Mantido por compatibilidade (a interface só GANHA campos) mas não é mais a fonte de
   * `retryBloqueadoPorEnvio`: "permissao" tem precedência sobre "enviado" na trava ÚNICA, e o "Editar"
   * (`editandoDev=true` no PD) zera o motivo mesmo com o card enviado — nos dois casos este campo fica
   * `false` mesmo com `modelos.enviado_cad=true`. A fonte real (round 3) é `enviado_cad` bruto, lido do cache
   * de `["modelo", modeloId]` dentro do `usePlanejamentoSave.ts` — ver `retryBloqueadoPorEnvio`
   * (save-ficha.ts) e o campo `enviadoCadNaCaptura` do `enviadoRef` lá.
   */
  enviadoNaCaptura: boolean;
};

// ── R5 (G-plano conjunto) — o BOM do SERVIDOR mudou de verdade? ─────────────────────────────────────
/**
 * Estado do BOM como a CARGA do Sheet o monta a partir das linhas do servidor (hidratação + herança de grade —
 * as MESMAS funções da carga), p/ comparar com o estado do servidor sobre o qual o usuário está editando.
 */
export function estadoBomDoServidor(i: {
  tecidos: TecidoRowDb[]; variantes: VarianteRowDb[]; ocLinks: OcLinkRowDb[];
  aviamentos: AviamentoRowDb[]; etiquetas: EtiquetaRowDb[]; grades: GradeRowDb[]; planejados: string[];
}): EstadoBom {
  const blocks = hidratarBlocos({ tecidos: i.tecidos, variantes: i.variantes, ocLinks: i.ocLinks, planejados: i.planejados });
  return {
    blocks,
    aviamentos: hidratarAviamentos(i.aviamentos),
    etiquetas: hidratarEtiquetas(i.etiquetas),
    // Ruling 56 (E1): a carga NÃO herda grade — cor do Tecido 1 sem linha fica sem linha (a herança é só da cor que o usuário acrescenta na sessão).
    grades: hidratarGrades(i.grades),
  };
}

function gradeOrdenada(g: Record<string, number> | null | undefined): Record<string, number> {
  return Object.fromEntries(Object.entries(g ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

// ── T2/T7 m3 — a assinatura arredonda como o BANCO guarda ──────────────────────────────────────
/**
 * Arredondamento determinístico idêntico ao `numeric` do Postgres (`round(x, n)`): meio para longe
 * do zero (half-away-from-zero) — NÃO o "half to even"/round-to-even do `Math.round` de negativos e
 * NÃO o binário do float puro. Sem isso, a assinatura local (JS) e o eco relido do servidor (que já
 * passou pelo `numeric` do Postgres) podem arredondar o MESMO valor de formas diferentes na borda
 * .5 e acender um "Tecidos & BOM" falso.
 *
 * Re-review A (fix round 2): `Math.round(abs*10**n)/10**n` erra empates decimais por causa da
 * representação binária do float (ex.: `1.005*100` não é exatamente `100.5` — é um pouco menos —,
 * então `Math.round` arredonda pra BAIXO, 1.00, enquanto o `numeric` do Postgres, que é decimal
 * exato, dá 1.01). Trocado pelo arredondamento via string com expoente (`Number(x + "e" + n)`):
 * o parser decimal do JS lê o valor na base 10 sem o erro de multiplicação binária, e
 * `Math.round` aplicado a ELE cai exatamente na borda .5 certa. Testado nos empates: 1.005→1.01,
 * 1.255→1.26, 0.145→0.15, 0.00015→0.0002 (4 casas), e o caso negativo −1.005→−1.01.
 *
 * Item A (fix round 3, menor — bordas do arredondamento): a concatenação `abs + "e" + casas` (round 2)
 * pressupõe que `String(abs)` é decimal simples ("1.005"), mas o JS imprime números MUITO pequenos já em
 * notação científica (`String(1e-7) === "1e-7"`), e concatenar mais um `"e" + casas` produz uma string
 * inválida (`"1e-7e2"` → `Number(...)` = `NaN`). O mesmo vale pra resíduos de ponto flutuante de contas
 * anteriores (ex.: `5.55e-17`, sobra de subtrações) e pra `±Infinity` (`String(Infinity) === "Infinity"`,
 * concatenado vira `"Infinitye2"` → `NaN`). Um `NaN` na assinatura vira `null` no `JSON.stringify` — e o
 * servidor, que nunca vê um valor tão extremo sobreviver ao `numeric` da coluna, daria 0 — divergência
 * (conflito "Tecidos & BOM" falso) exatamente pela função de arredondamento que deveria EVITAR isso.
 * Fix: decompõe `abs` em mantissa/expoente via `toExponential()` ANTES de concatenar — a mantissa de
 * `toExponential()` é SEMPRE "D" ou "D.DDDD" (nunca outra notação científica aninhada), e soma-se `casas`
 * ao PRÓPRIO expoente (em vez de concatenar direto no valor) para deslocar a vírgula corretamente
 * independente de quão grande/pequeno `abs` seja. Não-finito (`Infinity`/`NaN`) e `-0` viram `0` (mesmo
 * valor que o `numeric` do Postgres armazenaria nesses casos — não há coluna que guarde infinito).
 *
 * Fix round 1 (revisão Opus das T5+T6, M1) — a mesma armadilha do item A reaparece do OUTRO lado pra valores
 * MUITO grandes (1e19+ com poucas casas): `Math.round(Number(mantissa + "e" + (expoente+casas)))` pode devolver
 * um número tão grande que o PRÓPRIO JS o imprime em notação científica ao concatenar (`1e21`), e a concatenação
 * seguinte (`arredondado + "e-" + casas`) vira de novo notação científica ANINHADA (`"1e+21e-2"`) → `Number(...)`
 * = `NaN`. O algoritmo de arredondamento dos casos normais não muda — só a rede de segurança final: o resultado
 * SEMPRE passa por `Number.isFinite` antes de sair; não-finito (incluindo um `NaN` que escapou da concatenação)
 * vira `0`, nunca `NaN` cru.
 */
export function roundNumeric(x: number, casas: number): number {
  const n = Number(x);
  if (!Number.isFinite(n) || n === 0) return 0;
  const abs = Math.abs(n);
  // "D" ou "D.DDDD" + "e" + expoente inteiro (com sinal) — nunca notação científica ANINHADA, ao contrário
  // de `String(abs)` pra valores muito pequenos/grandes.
  const [mantissa, expoenteStr] = abs.toExponential().split("e");
  const arredondado = Number(Math.round(Number(mantissa + "e" + (Number(expoenteStr) + casas))) + "e-" + casas);
  if (!Number.isFinite(arredondado)) return 0; // valores enormes (1e19+): a concatenação final também pode aninhar notação científica → NaN.
  const resultado = Math.sign(n) * arredondado;
  return Number.isFinite(resultado) && resultado !== 0 ? resultado : 0; // −0 (n negativo arredondando a 0) ⇒ 0, igual ao numeric do banco.
}

/** `modelo_tecidos`/`modelo_aviamentos`.consumo e `modelo_etiquetas`.consumo — NUMERIC(10,4). */
const r4 = (x: number) => roundNumeric(Number(x) || 0, 4);
/** `modelo_tecidos`/`modelo_aviamentos`.loss_percent — NUMERIC(5,2); `modelo_etiquetas`.loss_percent — NUMERIC(10,2) (mesma escala de 2 casas). */
const r2 = (x: number) => roundNumeric(Number(x) || 0, 2);

/** A grade "tem valor" pelo MESMO critério do RPC (`_salvar_modelo_bom_core`, funcoes.sql:7695-7717):
 *  `grade_total > 0` OU alguma célula > 0. Linha sem valor é DESCARTADA pelo INSERT — não pode entrar
 *  na assinatura (senão a herança que a recria no eco, ou a ausência dela no enviado, vira falso conflito). */
export function gradeTemValor(g: GradeRow): boolean {
  if ((g.grade_total || 0) > 0) return true;
  return Object.values(g.grades ?? {}).some((v) => Number(v) > 0);
}

/** Slot NÃO-nulo do bloco (M1, fix round 1): ordem + variante + multiplicador + casamento. Um slot SEM
 *  variante nunca é lido pelo RPC (que só grava `modelo_tecido_variantes` para índices com variante —
 *  `_salvar_modelo_bom_core`), então multiplicador/casamento "velhos" sobrando num slot vazio (troca de
 *  artigo do bloco só zera `variantes`, `ModeloTecidosSection.tsx:360`; ou substituto removido) não podem
 *  entrar na assinatura — o próprio banco os ignora. */
function slotsDoBloco(t: TecidoPayload): { ordem: number; variante: string; multiplicador: number; complemento: string[] | null }[] {
  return t.variantes
    .map((v, i) => (v ? { ordem: i + 1, variante: v, multiplicador: t.multiplicadores[i] ?? 1, complemento: t.complementas[i] ?? null } : null))
    .filter((s): s is { ordem: number; variante: string; multiplicador: number; complemento: string[] | null } => s !== null);
}

/**
 * "Assinatura" do BOM = o que `salvar_modelo_bom` + etiquetas GRAVARIAM (as MESMAS funções do Salvar), sem os custos
 * derivados e com as chaves da grade em ordem estável (o jsonb do servidor reordena). Linha vazia, casamento vazio e
 * alocação de OC sem OC somem dos dois lados — só acusa diferença que o banco de fato guarda.
 *
 * M1 (fix round 1, R5 falso-positivo pós-Salvar): a referência aqui é o estado ENVIADO, mas o RPC NORMALIZA o
 * que grava — o eco relido nunca é byte-a-byte igual ao payload enviado, mesmo sem ninguém mais ter mexido.
 * Dois casos concretos: (a) grade de uma variante zerada é DESCARTADA pelo INSERT (`gradeTemValor`) e a
 * herança de grade (`estadoBomDoServidor`) a RECRIA copiando a 1ª — filtramos pelo MESMO critério do RPC
 * ANTES de reaplicar a herança dos dois lados, então a linha "some" nos dois. (b) multiplicador/casamento
 * ficam num slot SEM variante (troca de artigo zera só `variantes`; substituto removido) — o RPC nunca lê
 * esse slot, então a assinatura só considera slots com variante (`slotsDoBloco`).
 */
export function assinaturaBom(e: EstadoBom): string {
  // Ruling 56 (E1): sem herança aqui — o mesmo critério da carga (`estadoBomDoServidor`): linha sem peças é descartada pelo Salvar e NÃO volta copiada da 1ª.
  const gradesComValor = e.grades.filter(gradeTemValor);
  return JSON.stringify({
    tecidos: montarTecidosPayload(e.blocks).map((t) => ({
      artigo_id: t.artigo_id, numero: t.numero, tipo: t.tipo,
      consumo: r4(t.consumo), loss_percent: r2(t.loss_percent),
      slots: slotsDoBloco(t),
      oc_links: t.oc_links,
    })),
    aviamentos: montarAviamentosPayload(e.aviamentos).map(({ custo_previsto: _c, consumo, loss_percent, ...a }) => ({
      ...a, consumo: r4(consumo), loss_percent: r2(loss_percent),
    })),
    etiquetas: e.etiquetas.filter((r) => r.etiqueta_id).map((r) => ({
      etiqueta_id: r.etiqueta_id, cor_id: r.cor_id || null, consumo: r4(r.consumo || 0), loss_percent: r2(r.loss_percent || 0),
    })),
    grades: montarGradesPayload(gradesComValor)
      .map((g) => ({ variante_numero: g.variante_numero, grades: gradeOrdenada(g.grades), grade_total: g.grade_total }))
      .sort((a, b) => a.variante_numero - b.variante_numero),
  });
}

/** O BOM do servidor diverge da referência (o que o usuário tinha do servidor ao editar)? Sem referência = diverge. */
export function bomDivergeDaReferencia(referencia: string | null, servidor: EstadoBom): boolean {
  return referencia === null || assinaturaBom(servidor) !== referencia;
}
