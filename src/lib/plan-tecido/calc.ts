import type { PtArvore, PtMaterial, PtSlot, PtVariante } from "./types";
import { ehReprovadoStatus } from "@/lib/reprovado";

/** Tecidos/forros já usados pelos cards da coleção (distinct artigo_id + papel), p/ a paleta. */
export function tecidosDaArvore(arvore: PtArvore): { artigo_id: string; papel: string }[] {
  const seen = new Set<string>();
  const out: { artigo_id: string; papel: string }[] = [];
  for (const sub of arvore.subcolecoes ?? [])
    for (const ln of sub.linhas ?? [])
      for (const slot of ln.slots ?? [])
        for (const m of slot.materiais ?? []) {
          if (!m.artigo_id) continue;
          const papel = m.tipo === "forro" ? "forro" : "tecido";
          const k = `${m.artigo_id}|${papel}`;
          if (seen.has(k)) continue;
          seen.add(k);
          out.push({ artigo_id: m.artigo_id, papel });
        }
  return out;
}

/** Custo previsto de materiais da vaga = Σ por material COM preço de `round2(preço/m × consumo × (1 + perda/100))` — espelho de `recomputeBlock`
 *  (`desenvolvimento/modelo-detail/types.ts`) e de `_custo_linha` (SQL, tolerância R-CD4 0,01): o custo da vaga SEM card e o do card batem
 *  (LOSS 17/dez). O servidor segue dono do custo gravado; esta conta só alimenta a tela (Resumo/poder de venda). Mesma ordem de multiplicação e
 *  mesmo arredondamento do `recomputeBlock` (não "simplifique": o teste compara bit a bit). */
export function custoMateriaisPrevisto(slot: PtSlot): number {
  return (slot.materiais ?? []).reduce((sum, mat) => {
    if (!mat.preco_por_metro) return sum;
    const custo = Number(mat.preco_por_metro) * (Number(mat.consumo) || 0) * (1 + (Number(mat.loss_percent) || 0) / 100);
    return sum + Math.round(custo * 100) / 100;
  }, 0);
}

/** Metragem para exibição — pt-BR, DECIMAL (até 2 casas), nunca arredonda pra inteiro (a metragem
 *  de tecido é fracionária: consumo m/pç × grade). Ex.: 126.8 → "126,8"; 900 → "900". */
export const fmtMetros = (n: number): string =>
  (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** FONTE ÚNICA da conta de metros de tecido (LOSS no Plan. Tecido): consumo × (1 + perda/100) × grade × multiplicador, SEM arredondar.
 *  Espelho EXATO de `public._plan_tecido_metros_variante(consumo, loss, grade, mult)` (mesma ordem de parâmetros; anti-drift pela fixture
 *  `tests/fixtures/loss-tecido-casos.ts`). Como o SQL (`coalesce`): consumo/perda/grade inválidos valem 0 e o multiplicador AUSENTE
 *  (null/undefined) vale 1 — multiplicador 0 continua 0. Mudou a regra? Mude SQL, TS e a fixture. */
export const metrosVariante = (consumo: number, loss: number, grade: number, mult: number): number =>
  (Number(consumo) || 0) * (1 + (Number(loss) || 0) / 100) * (Number(grade) || 0) * (mult == null ? 1 : Number(mult) || 0);

/** Necessidade de UMA variante. O 4º parâmetro (perda, %) é opcional: sem ele = sem perda (os chamadores antigos seguem iguais). */
export const necessidadeVariante = (consumo: number, gradeTotal: number, mult: number, loss = 0): number =>
  metrosVariante(consumo, loss, gradeTotal, mult);

/** Arredonda a 2 casas DECIMAIS como o `numeric(5,2)` do banco (meio para cima, pela representação decimal digitada: 5,555 → 5,56; `Math.round(x * 100)` daria 5,55 por causa do ponto flutuante). */
const arredonda2 = (n: number): number => {
  const s = String(n);
  return s.includes("e") ? Math.round(n * 100) / 100 : Number(`${Math.round(Number(`${s}e2`))}e-2`);
};

/** Perda (%) válida: 0..100 com 2 casas (a coluna `loss_percent` é `numeric(5,2)`: a tela mostra o que o banco vai guardar); vazio/NaN/texto inválido = 0. A tela clampa ao digitar (o servidor não valida — paridade com o card). */
export const clampLoss = (n: unknown): number => arredonda2(Math.min(100, Math.max(0, Number(n) || 0)));

/** Metros de UMA variante NA TELA (a fonte única da necessidade ao vivo — LOSS no Plan. Tecido): card CORTADO conta pela metragem ENVIADA à Explosão
 *  (`metragem_enviada`, marcador SÓ de tela como `consumo_cad`: o Salvar não a manda; inclusive 0 = cor sem linha na Explosão, que o servidor conta como 0);
 *  sem ela (null/ausente) vale `consumo × (1 + perda/100) × grade × mult` (`metrosVariante`). Espelha o ramo (a)/(b) do `_plan_tecido_nec_variante_core`:
 *  é o que mantém `aComprarVivoVar(nec_viva == nec_servidor) == deficit_m` com card cortado. */
export const metrosDaVariante = (
  mat: Pick<PtMaterial, "consumo" | "loss_percent">,
  v: Pick<PtVariante, "grade_total" | "multiplicador" | "metragem_enviada">,
): number =>
  v.metragem_enviada != null ? Number(v.metragem_enviada) || 0 : metrosVariante(mat.consumo, mat.loss_percent, v.grade_total, v.multiplicador);

/** Metros de necessidade de UM slot, filtrando os materiais por papel (tecido/forro/qualquer). Com perda do material e, no card cortado, pela enviada (`metrosDaVariante`). */
export function slotMetros(slot: PtSlot, papel?: "tecido" | "forro"): number {
  let m = 0;
  for (const mat of slot.materiais ?? []) {
    if (papel === "tecido" && mat.tipo === "forro") continue;
    if (papel === "forro" && mat.tipo !== "forro") continue;
    for (const v of mat.variantes ?? []) m += metrosDaVariante(mat, v);
  }
  return m;
}

export const metrosParaKg = (metros: number, rendimento: number | null): number =>
  rendimento && rendimento > 0 ? (Number(metros) || 0) / rendimento : 0;

export const abaterEstoque = (necessidadeMetros: number, estoqueMetros: number): number =>
  Math.max(0, (Number(necessidadeMetros) || 0) - (Number(estoqueMetros) || 0));

/** Chave estável da variante — usa variante_tecido_id real ou, se cor só-planejada, cor+apelido. */
export const varKey = (v: PtVariante): string =>
  v.variante_tecido_id ?? `plan:${v.cor_id ?? ""}|${v.cor_apelido_id ?? ""}`;

/** Colapsa variantes duplicadas de UM material — mantém a de MAIOR grade_total (empate → a 1ª),
 *  renumerando `ordem` 1..n. Rede de proteção do FRONT que ESPELHA o dedup do servidor em
 *  `_salvar_plan_tecido_core` (migração 20260817130000): o auto-upgrade de cor planejada→real do
 *  MaterialBlock pode remapear 2 linhas distintas pra MESMA variante_tecido_id — sem colapsar, o card
 *  exibia/contava a cor 2× (inflava a Demanda dos painéis). Colapsa por identidade (mesma chave do
 *  `varKey`): cor real → variante_tecido_id; cor planejada → cor_id+cor_apelido_id. Linha SEM
 *  identidade (variante E cor ambos nulos) NUNCA colapsa — mantém linhas em branco sendo editadas.
 *  NUNCA soma grade_total (somar recriaria a inflação: a duplicata é uma anomalia "mesma cor 2×"). */
export function dedupVariantes(vs: PtVariante[]): PtVariante[] {
  const byKey = new Map<string, PtVariante>();
  const ordem: string[] = [];
  vs.forEach((v, i) => {
    const temIdentidade = !!v.variante_tecido_id || !!v.cor_id || !!v.cor_apelido_id;
    const k = temIdentidade ? varKey(v) : `__blank__:${i}`;
    const prev = byKey.get(k);
    if (!prev) {
      byKey.set(k, v);
      ordem.push(k);
    } else if ((Number(v.grade_total) || 0) > (Number(prev.grade_total) || 0)) {
      byKey.set(k, v);
    }
  });
  return ordem.map((k, i) => ({ ...byKey.get(k)!, ordem: i + 1 }));
}

// ─── P-198 A (dono 01/out, R15b): card REPROVADO fora da necessidade/Demanda ─────────────────────────────
// Card cujo `modelos.status_desenvolvimento` é `reprovado` continua VISÍVEL na vaga (selo "Reprovado"), mas
// NÃO conta na necessidade da coleção nem na Demanda/Sobra das OCs; saindo de Reprovado volta a contar (calculado
// na hora, nada é gravado). EXCEÇÃO (fix round 1, M2): reprovado JÁ ENVIADO AO CORTE (`cad.enviado_corte`) continua
// contando — o consumo dele é físico e real (mesma régua da reserva do `_estoque_tecido_core`). ESPELHO do servidor
// (anti-drift): `_plan_tecido_nec_variante_core` (→ prévia/"A comprar"/Fazer pedido/Modo Plano), o `comprometida_m`
// de `_plan_tecido_situacao_ocs_core` e o `oc_link` da prévia (migration 20261025400000) usam o MESMO predicado:
// `NOT ((lower(coalesce(status_desenvolvimento,'')) = 'reprovado' OR lower(coalesce(status_planejamento,'')) = 'reprovado')
//   AND NOT EXISTS (cad com enviado_corte))`. Reprovado = no Dev OU no Planejamento (P-213 A, a mesma regra da Integração).
// Vaga SEM card sempre conta. No Resumo, o card que sai também sai do Poder de venda e das Pendências (P-212 A).

/** Mesmo predicado do servidor (é o que acende o selo): `lower(coalesce(status_desenvolvimento,'')) = 'reprovado' OR
 *  lower(coalesce(status_planejamento,'')) = 'reprovado'` (P-213 A). Fonte única: `@/lib/reprovado` (delega). */
export const ehReprovado = (statusDesenvolvimento: string | null | undefined, statusPlanejamento?: string | null): boolean =>
  ehReprovadoStatus(statusDesenvolvimento, statusPlanejamento);

/** Status efetivo da vaga do Plan. Tecido (F2 C): com card DERIVA do card (fonte unica, ehReprovadoStatus — o
 *  chamador resolve `reprovadoDoCard`); sem card usa o status proprio da vaga (plan_tecido_slots.status). Nunca
 *  dois status divergentes gravados. */
export function statusEfetivoDaVaga(slot: PtSlot, reprovadoDoCard: boolean): "pendente" | "reprovado" {
  if (slot.modelo_id) return reprovadoDoCard ? "reprovado" : "pendente";
  return slot.status === "reprovado" ? "reprovado" : "pendente";
}

/** Filtro de status do Plan. Tecido (F2 D). "sem_reprovado" (DEFAULT) esconde so a EXIBICAO das vagas/cards
 *  reprovados (status efetivo via `statusEfetivoDaVaga` -> `ehReprovadoStatus`, fonte unica); flagados e pendentes
 *  aparecem. "todos" nao filtra. Nunca apaga dado — quem chama so poda o que renderiza. */
export function slotPassaFiltroStatus(
  slot: PtSlot, reprovadoDoCard: boolean, modo: "todos" | "sem_reprovado",
): boolean {
  if (modo === "todos") return true;
  return statusEfetivoDaVaga(slot, reprovadoDoCard) !== "reprovado";
}

/** Filtro de LINHA do Plan. Tecido (multi). Set vazio = todas (inclusive card sem linha). Com linhas marcadas passa
 *  so quem tem `slot.linha_id` no set; `null` no set = opcao "Sem linha" (mesmo idioma do "Sem categoria" do filtro
 *  de familia). So poda a EXIBICAO — nunca o estado/save. */
export function slotPassaFiltroLinha(slot: PtSlot, filtroLinhas: ReadonlySet<string | null>): boolean {
  if (filtroLinhas.size === 0) return true;
  return filtroLinhas.has(slot.linha_id ?? null);
}

/** Achata a arvore em slots COM os indices ORIGINAIS (subI/li/sli) e SO DEPOIS aplica a visibilidade (filtros de
 *  exibicao: status, familia). Os indices servem p/ o pai gravar no slot certo da arvore COMPLETA — por isso NUNCA
 *  podar `ln.slots` antes de achatar (o `filter` desloca `sli`; F2 D fix C1). Mesmo padrao do canvas das lanes. */
export function achatarSlotsVisiveis(
  arvore: PtArvore, slotVisivel?: (slot: PtSlot) => boolean,
): { slot: PtSlot; subI: number; li: number; sli: number }[] {
  return arvore.subcolecoes
    .flatMap((sub, subI) => sub.linhas.flatMap((ln, li) => ln.slots.map((slot, sli) => ({ slot, subI, li, sli }))))
    .filter((f) => slotVisivel?.(f.slot) ?? true);
}

/** Navegacao por teclado na grade do dialog "Distribuir por loja" (F2 D). "Linhas" = blocos loja x cor, em ordem de
 *  tela; "colunas" = Base + tamanhos (a linha de proporcao fica de fora). Enter desce (mesma coluna; Shift+Enter
 *  sobe); Tab anda a direita e estoura para a 1a coluna da proxima linha (Shift+Tab inverso). `null` = sem destino
 *  (borda da grade) — quem chama deixa o navegador seguir o fluxo natural. */
export function proximaCelulaTeclado(a: {
  tecla: "Enter" | "Tab"; comShift: boolean; linha: number; coluna: number; nLinhas: number; nColunas: number;
}): { linha: number; coluna: number } | null {
  const { linha: l0, coluna: c0, nLinhas, nColunas } = a;
  if (nLinhas <= 0 || nColunas <= 0 || l0 < 0 || l0 >= nLinhas || c0 < 0 || c0 >= nColunas) return null;
  if (a.tecla === "Enter") {
    const linha = l0 + (a.comShift ? -1 : 1);
    return linha >= 0 && linha < nLinhas ? { linha, coluna: c0 } : null;
  }
  let linha = l0, coluna = c0 + (a.comShift ? -1 : 1);
  if (coluna >= nColunas) { linha += 1; coluna = 0; }
  else if (coluna < 0) { linha -= 1; coluna = nColunas - 1; }
  return linha >= 0 && linha < nLinhas ? { linha, coluna } : null;
}

/** Transicao vaga->card (F2 C): dos cards recem-criados, quais herdam "reprovado" (so os de vaga que estava
 *  reprovada). Usado apos `plan_tecido_criar_cards` para migrar o status da vaga ao `modelos.status_planejamento`. */
export function modelosReprovadosDeVagas(
  criados: { slot_id: string; modelo_id: string }[],
  statusPorSlot: Record<string, "pendente" | "reprovado" | null | undefined>,
): string[] {
  return criados.filter((c) => statusPorSlot[c.slot_id] === "reprovado").map((c) => c.modelo_id);
}

/** O card SAI da necessidade/Demanda? Reprovado (Dev OU Planejamento) e AINDA NÃO enviado ao corte (o cortado já
 *  consumiu de verdade). */
export const reprovadoSaiDaDemanda = (
  statusDesenvolvimento: string | null | undefined,
  statusPlanejamento: string | null | undefined,
  enviadoCorte: boolean | null | undefined,
): boolean => ehReprovado(statusDesenvolvimento, statusPlanejamento) && !enviadoCorte;

/** O card já foi enviado ao corte? `cad` é to-many no embed (1 CAD por modelo garantido por TRIGGER, sem UNIQUE —
 *  invariante #7), então confere QUALQUER linha (`some`), nunca só a 1ª. */
export const cadEnviadoCorte = (cad: readonly { enviado_corte: boolean | null }[] | null | undefined): boolean =>
  (cad ?? []).some((c) => !!c.enviado_corte);

/** Bolinha de fornecedor de uma categoria no Resumo ("g" todos com fornecedor, "a" parte, "n" nenhum). P-212 A (fix
 *  round 3): o chamador passa só as vagas da VENDA (sem card reprovado, cortado ou não). */
export function statusFornecedorCategoria(slots: readonly PtSlot[], comFornecedor: (artigoId: string) => boolean): "g" | "a" | "n" {
  const comF = slots.filter((s) => { const t = tecido1Do(s.materiais); return !!t?.artigo_id && comFornecedor(t.artigo_id); });
  return comF.length === 0 ? "n" : comF.length === slots.length ? "g" : "a";
}

/** Pendências do Resumo (P-212 A: o chamador passa só as vagas que contam — sem o card reprovado). */
export function pendenciasResumo(
  slots: readonly PtSlot[],
  comFornecedor: (artigoId: string) => boolean,
): { semCategoria: number; semTecFornec: number; semCard: number } {
  const firstTec = (s: PtSlot) => tecido1Do(s.materiais);
  return {
    semCategoria: slots.filter((s) => !s.categoria_tecido_id).length,
    semTecFornec: slots.filter((s) => { const t = firstTec(s); return !t?.artigo_id || !comFornecedor(t.artigo_id); }).length,
    semCard: slots.filter((s) => !s.modelo_id).length,
  };
}

/** A vaga entra na necessidade/Demanda? Só sai a vaga cujo card está em `reprovados` = modelo_ids para os quais
 *  `reprovadoSaiDaDemanda` é verdadeiro (reprovado ainda não cortado). */
export const slotContaNaDemanda = (slot: PtSlot, reprovados?: ReadonlySet<string>): boolean =>
  !slot.modelo_id || !reprovados?.has(slot.modelo_id);

/** Necessidade por variante do RASCUNHO, no cliente — soma `metrosDaVariante` (consumo×(1+perda)×grade×mult, ou a enviada no card cortado) por variante real,
 *  pulando reprovado/oculto via slotContaNaDemanda. Retorna Map<variante_tecido_id, metros>. */
export function necessidadePorVarianteDaArvore(
  arvore: PtArvore,
  reprovados?: ReadonlySet<string>,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const sub of arvore.subcolecoes ?? [])
    for (const ln of sub.linhas ?? [])
      for (const slot of ln.slots ?? []) {
        if (!slotContaNaDemanda(slot, reprovados)) continue; // reprovado/oculto fora
        for (const mat of slot.materiais ?? [])
          for (const v of mat.variantes ?? []) {
            // cor oculta sai da conta; MENOS a de card CORTADO (tem `metragem_enviada`): o servidor conta a enviada mesmo com a cor oculta e o Resumo (necVivoPorVariante) também.
            if ((v.oculta && v.metragem_enviada == null) || !v.variante_tecido_id) continue;
            const m = metrosDaVariante(mat, v);
            if (m > 0) out.set(v.variante_tecido_id, (out.get(v.variante_tecido_id) ?? 0) + m);
          }
      }
  return out;
}

/** PLAN ao vivo de UMA linha da cobertura. Com a árvore da COLEÇÃO inteira disponível (`rascunhoCompleto`),
 *  variante com id que não está no mapa é variante ZERADA/removida no rascunho → 0 (não o `nec_m` salvo,
 *  que deixaria PLAN/EST/SOB/COMPR presos no valor velho). Sem id (cor só planejada) ou sem a árvore
 *  completa, cai no `nec_m` do servidor. */
export function planVivoDaLinha(
  varianteId: string | null | undefined,
  necViva: ReadonlyMap<string, number> | undefined,
  rascunhoCompleto: boolean,
  necMSalvo: unknown,
): number {
  if (varianteId && necViva) {
    const v = necViva.get(varianteId);
    if (v !== undefined) return v;
    if (rascunhoCompleto) return 0;
  }
  return Number(necMSalvo) || 0;
}

/** A árvore que entra nas CONTAS (necessidade, Demanda por OC, "a comprar" vivo): sem as vagas de card
 *  reprovado. A árvore original (com elas) segue para a EXIBIÇÃO. Sem reprovados → a mesma referência. */
export function arvoreDaDemanda(arvore: PtArvore, reprovados?: ReadonlySet<string>): PtArvore {
  if (!reprovados || reprovados.size === 0) return arvore;
  return {
    ...arvore,
    subcolecoes: (arvore.subcolecoes ?? []).map((sub) => ({
      ...sub,
      linhas: (sub.linhas ?? []).map((ln) => ({ ...ln, slots: (ln.slots ?? []).filter((s) => slotContaNaDemanda(s, reprovados)) })),
    })),
  };
}

export type NecTecido = {
  artigo_id: string;
  artigo_nome: string;
  unidade_medida: string | null;
  rendimento: number | null;
  variantes: { key: string; variante_tecido_id: string | null; label: string; cor_nome: string | null; metros: number }[];
  totalMetros: number;
};

export function necessidadePorTecido(arvore: PtArvore, filtroSlot?: (slot: PtSlot) => boolean): NecTecido[] {
  const byArtigo = new Map<string, NecTecido>();
  for (const sub of arvore.subcolecoes ?? []) {
    for (const ln of sub.linhas ?? []) {
      for (const slot of ln.slots ?? []) {
        if (filtroSlot && !filtroSlot(slot)) continue;
        for (const mat of slot.materiais ?? []) {
          if (!mat.artigo_id) continue;
          let t = byArtigo.get(mat.artigo_id);
          if (!t) {
            t = { artigo_id: mat.artigo_id, artigo_nome: mat.artigo_nome ?? "", unidade_medida: mat.unidade_medida ?? null, rendimento: mat.rendimento ?? null, variantes: [], totalMetros: 0 };
            byArtigo.set(mat.artigo_id, t);
          }
          for (const v of mat.variantes ?? []) {
            // forro tem grade PRÓPRIA por variante (não mais multiplicador do Tecido 1); com perda e, no card cortado, pela enviada
            const metros = metrosDaVariante(mat, v);
            if (metros <= 0) continue;
            const k = varKey(v);
            let vr = t.variantes.find((x) => x.key === k);
            if (!vr) { vr = { key: k, variante_tecido_id: v.variante_tecido_id, label: (v.label || v.cor_nome) ?? "", cor_nome: v.cor_nome ?? null, metros: 0 }; t.variantes.push(vr); }
            vr.metros += metros;
            t.totalMetros += metros;
          }
        }
      }
    }
  }
  return [...byArtigo.values()];
}

/** Contabilidade de UMA linha de OC (por OC no Resumo, por variante no Drawer) — FONTE ÚNICA da conta
 *  pra Resumo e Drawer decidirem IGUAL. Regra: o que foi USADO (comprometido enviado à explosão OU
 *  baixa real, o que for MAIOR) sai da reservada. `baixaDomina` = a baixa real é ≥ o comprometido
 *  (então a cor é vermelha "baixa real"; senão é âmbar "comprometido").
 *  SOBRA = ENTREGUE − Demanda (jul/2026, decisão do dono): o físico que sobra do que REALMENTE chegou
 *  (não da metragem pedida). Fica NEGATIVA quando o entregue ainda não cobre a demanda (déficit físico)
 *  — comportamento desejado. (Antes era `pedida − Demanda` = "sobra prevista", otimista.) */
export type ContabOc = { reservadaLivre: number; usada: number; sobra: number; baixaDomina: boolean };
export function contabilizarOc(total: number, comprometido: number, baixa: number, entregue: number): ContabOc {
  const t = Number(total) || 0, c = Number(comprometido) || 0, b = Number(baixa) || 0, e = Number(entregue) || 0;
  const usada = Math.max(c, b);
  return { reservadaLivre: Math.max(0, t - usada), usada, sobra: e - Math.max(t, usada), baixaDomina: b > 0 && b >= c };
}

/** D-1 (R9) — SOBRA de UMA OC como o Drawer a calcula: Σ POR COR (artigo × variante) de `contabilizarOc`
 *  (reservada/comprometida da `detalheOc` por OC×variante; entregue/baixa da Situação). Antes o Resumo aplicava
 *  `contabilizarOc` ao total da OC e o `max`/clamp por cor sumia — Resumo e Drawer discordavam quando uma cor
 *  estoura e outra sobra. O Resumo usa ESTE helper; o Drawer mostra as mesmas parcelas, cor a cor. */
export type SobraOcLinha = { oc_tecido_id: string; artigo_id: string; variante_tecido_id: string | null; entregue_m: number; usada_m: number };
export type DetalheOcSobra = Pick<DetalheOc, "reservPorOc" | "comprometidoPorOc" | "reservPorOcVar" | "comprometidoPorOcVar">;

/** Demanda de UMA OC que NÃO tem cor: parcela só-artigo (card sem cor escolhida) entra em `reservPorOc` mas em nenhum
 *  `reservPorOcVar`. É o resíduo `por OC − Σ por cor` (≥ 0) — também abate a Sobra (Resumo e Drawer, mesma fonte). */
export function demandaSemCor(ocId: string, det: DetalheOcSobra): { reservada: number; comprometida: number } {
  const somaVar = (m: Map<string, number>) => {
    let t = 0;
    const pre = `${ocId}|`;
    for (const [k, v] of m) if (k.startsWith(pre)) t += v;
    return t;
  };
  return {
    reservada: Math.max(0, (det.reservPorOc.get(ocId) ?? 0) - somaVar(det.reservPorOcVar)),
    comprometida: Math.max(0, (det.comprometidoPorOc.get(ocId) ?? 0) - somaVar(det.comprometidoPorOcVar)),
  };
}

export function sobraOc(ocId: string, linhas: readonly SobraOcLinha[], det: DetalheOcSobra): number {
  const cores = new Map<string, { vid: string | null; entregue: number; usada: number }>();
  for (const r of linhas) {
    if (r.oc_tecido_id !== ocId) continue;
    const k = `${r.artigo_id}|${r.variante_tecido_id}`;
    const cur = cores.get(k) ?? { vid: r.variante_tecido_id, entregue: 0, usada: 0 };
    cur.entregue += Number(r.entregue_m) || 0;
    cur.usada += Number(r.usada_m) || 0;
    cores.set(k, cur);
  }
  let total = 0;
  for (const c of cores.values()) {
    const chave = `${ocId}|${c.vid}`;
    total += contabilizarOc(det.reservPorOcVar.get(chave) ?? 0, det.comprometidoPorOcVar.get(chave) ?? 0, c.usada, c.entregue).sobra;
  }
  // + demanda sem cor (só-artigo): sem entregue/baixa próprios → só abate.
  const sc = demandaSemCor(ocId, det);
  total += contabilizarOc(sc.reservada, sc.comprometida, 0, 0).sobra;
  return total;
}

/** PT gaveta "oc" (L7) — a conta de UMA cor (artigo × variante) somada sobre TODAS as OCs da coleção, OC a OC
 *  (`contabilizarOc` por OC e depois Σ — o mesmo `max`/clamp por cor do `sobraOc`), para Entregue − Demanda = Sobra
 *  fechar na linha e o total bater com a Σ da "Situação por OC" do Resumo. */
export type ContaCorColecao = { reservada: number; comprometida: number; usada: number; reservadaLivre: number; demanda: number; sobra: number; baixaDomina: boolean };

const contaVazia = (): ContaCorColecao & { baixa: number } => ({ reservada: 0, comprometida: 0, usada: 0, reservadaLivre: 0, demanda: 0, sobra: 0, baixaDomina: false, baixa: 0 });
function somarConta(acc: ContaCorColecao & { baixa: number }, reservada: number, comprometida: number, baixa: number, entregue: number): void {
  const c = contabilizarOc(reservada, comprometida, baixa, entregue);
  acc.reservada += reservada;
  acc.comprometida += comprometida;
  acc.baixa += baixa;
  acc.usada += c.usada;
  acc.reservadaLivre += c.reservadaLivre;
  acc.demanda += Math.max(reservada, c.usada);
  acc.sobra += c.sobra;
  acc.baixaDomina = acc.baixa > 0 && acc.baixa >= acc.comprometida;
}

/** Visão "oc" da gaveta (coleção inteira) pela MESMA fonte do Resumo e da gaveta por OC: as parcelas da `detalheOc`
 *  (repartição D5, sem reprovados, só os artigos/cores de cada OC) + a demanda SEM COR (`demandaSemCor`, só-artigo),
 *  que também abate. `porCor` key = `${artigo_id}|${variante_tecido_id}`; `sobraTotal` = Σ `sobraOc` de cada OC
 *  (= Σ das Sobras da Situação por OC) = Σ `porCor.sobra` + `semCor.sobra`. */
export function contaOcColecao(linhas: readonly SobraOcLinha[], det: DetalheOcSobra): {
  porCor: Map<string, ContaCorColecao>;
  semCor: ContaCorColecao;
  sobraTotal: number;
} {
  // OC × cor: entregue/baixa da Situação (como o `sobraOc`)
  const porOcCor = new Map<string, { oc: string; artigo: string; vid: string | null; entregue: number; usada: number }>();
  const ocIds: string[] = [];
  for (const r of linhas) {
    if (!ocIds.includes(r.oc_tecido_id)) ocIds.push(r.oc_tecido_id);
    const k = `${r.oc_tecido_id}|${r.artigo_id}|${r.variante_tecido_id}`;
    const cur = porOcCor.get(k) ?? { oc: r.oc_tecido_id, artigo: r.artigo_id, vid: r.variante_tecido_id, entregue: 0, usada: 0 };
    cur.entregue += Number(r.entregue_m) || 0;
    cur.usada += Number(r.usada_m) || 0;
    porOcCor.set(k, cur);
  }
  const porCor = new Map<string, ContaCorColecao & { baixa: number }>();
  for (const c of porOcCor.values()) {
    const chave = `${c.oc}|${c.vid}`;
    const k = `${c.artigo}|${c.vid}`;
    const acc = porCor.get(k) ?? contaVazia();
    somarConta(acc, det.reservPorOcVar.get(chave) ?? 0, det.comprometidoPorOcVar.get(chave) ?? 0, c.usada, c.entregue);
    porCor.set(k, acc);
  }
  const semCor = contaVazia();
  let sobraTotal = 0;
  for (const oc of ocIds) {
    const sc = demandaSemCor(oc, det);
    if (sc.reservada > 0 || sc.comprometida > 0) somarConta(semCor, sc.reservada, sc.comprometida, 0, 0);
    sobraTotal += sobraOc(oc, linhas, det);
  }
  return { porCor, semCor, sobraTotal };
}

/** prod #9 (L7): o pç da cor (`grade_total`) não bate com a soma dos tamanhos (`grades`)? Devolve a soma dos tamanhos
 *  quando o mapa tem valor e diverge do pç; senão `null`. Mapa vazio OU todo zerado (Σ = 0, ex. `{"34|PPP":0,…}` que o
 *  Planejamento grava sem a grade preenchida — fix round 1, M1) = o pç é distribuído pela proporção. Só avisa — nunca
 *  redistribui. */
export function somaTamanhosDivergente(v: { grade_total?: number | null; grades?: Record<string, number> | null }): number | null {
  const g = v.grades;
  if (!g || typeof g !== "object") return null;
  const vals = Object.values(g);
  if (vals.length === 0) return null;
  const soma = vals.reduce((s, x) => s + (Number(x) || 0), 0);
  if (soma === 0) return null;
  return soma === (Number(v.grade_total) || 0) ? null : soma;
}

/** Vínculo OC↔modelo com prioridade e quantidade (RPC `plan_tecido_vinculos_detalhe`, 1 linha por
 *  vínculo modelo×tipo×numero×variante×item da OC). */
export type VinculoDetalhe = {
  modelo_id: string;
  tipo: string;
  numero: number;
  ordem?: number | null;
  variante_tecido_id: string | null;
  oc_tecido_item_id: string;
  oc_tecido_id: string;
  artigo_id: string | null;
  prioridade: number | null;
  quantidade_m: number | null;
};

/** Reparte `metros` entre candidatos EM SEQUÊNCIA (igual ao corte, P-168 A): cada um leva
 *  `min(restante, livre, quantidade_m se > 0)`; a SOBRA vai para o ÚLTIMO. Σ das partes = metros
 *  (nunca N×). `capacidade` (chave → metros) menos `usado` (mutado) dá o `livre`; chave ausente =
 *  sem limite. Devolve as partes na ordem dos candidatos. */
export function repartirDemanda(
  metros: number,
  candidatos: { chave: string; quantidade_m?: number | null }[],
  capacidade: Map<string, number> | undefined,
  usado: Map<string, number>,
): number[] {
  const out = new Array<number>(candidatos.length).fill(0);
  let restante = Number(metros) || 0;
  if (!candidatos.length || restante <= 0) return out;
  for (let i = 0; i < candidatos.length; i++) {
    const c = candidatos[i];
    let parte: number;
    if (i === candidatos.length - 1) parte = restante;
    else {
      const cap = capacidade?.get(c.chave);
      const livre = cap === undefined ? Infinity : Math.max(0, cap - (usado.get(c.chave) ?? 0));
      const q = Number(c.quantidade_m) || 0;
      parte = Math.max(0, Math.min(restante, livre, q > 0 ? q : Infinity));
    }
    out[i] = parte;
    restante -= parte;
    usado.set(c.chave, (usado.get(c.chave) ?? 0) + parte);
  }
  return out;
}

/** Reservada/comprometida por OC — FONTE ÚNICA consumida pelo Resumo (por OC) e pelo Drawer
 *  (por OC×variante). "Comprometido" = demanda dos cards já ENVIADOS À EXPLOSÃO (enviado_cad); o
 *  comprometido SAI da reservada (ver contabilizarOc). OC efetiva do slot: o vínculo real do Dev
 *  (vinculoOcMap por modelo) vence o hint do plano (slotOcMap por slot).
 *  REPARTIÇÃO (P-168 A): a demanda de cada parcela (modelo×tipo×numero×variante, ou ×artigo quando
 *  ainda sem cor) é dividida ENTRE as OCs vinculadas, em sequência, como o corte consome
 *  (`repartirDemanda`): ordem por prioridade/oc_tecido_item_id, limite min(restante, livre,
 *  quantidade_m>0), sobra na ÚLTIMA OC. Σ por OC = demanda elegível (nunca N×). Cards: enviados à
 *  Explosão primeiro, depois `ordemD5` (created_at, modelo_id — D-3). Sem `vinculos` (detalhe não carregado/hint do plano):
 *  ordem do array, sem limite quantidade_m, mas sempre em sequência.
 *  ⚠️ Parcela sem variante_tecido_id conta no total por-OC mas não no por-variante.
 *  (O split "do estoque" — parcela de cards "usar estoque existente" — foi REMOVIDO com a
 *  aposentadoria do flag usar_estoque, decisão do dono 17/ago/2026: régua única = vínculo abate a
 *  Sobra, sem vínculo é compra; não há mais um 3º estado "consome físico sem comprar" separado do
 *  vínculo.) */
export type DetalheOc = {
  reservPorOc: Map<string, number>;
  comprometidoPorOc: Map<string, number>;
  nPorOc: Map<string, number>;
  /** key = `${ocId}|${variante_tecido_id}` */
  reservPorOcVar: Map<string, number>;
  comprometidoPorOcVar: Map<string, number>;
};

/** 7º parâmetro de `detalheOc`. `capacidade`: `${ocId}|${variante_tecido_id}` → metros (entregue_m se a
 *  OC está recebida, senão pedida_m); `${ocId}|artigo:${artigo_id}` p/ parcela sem variante. */
export type DetalheOcOpts = {
  vinculos?: VinculoDetalhe[];
  capacidade?: Map<string, number>;
  /** true enquanto a situação das OCs (capacidade) ainda não carregou: não reparte (mapas vazios) em vez de
   *  deixar a 1ª OC levar tudo de forma visível. */
  aguardando?: boolean;
};

/** D-3 (L7): desempate da repartição D5 entre cards da MESMA leva (enviados ou não) — nunca pela posição da vaga na
 *  linha. A posição vinha da ordem em que os modelos chegam do banco (sem ORDER BY) e o Salvar a regravava
 *  (`slot_index`), então salvar podia trocar quem leva a capacidade de uma OC disputada. Fix round 1 (B3): o card mais
 *  ANTIGO corta primeiro — `criado_em` (= `modelos.created_at`, a MESMA ordem da consulta `plan-tecido-modelos`), depois
 *  `modelo_id`; card sem `criado_em` vai depois dos que têm. Card antes de vaga sem card; vaga sem card desempata pelo
 *  `id` da vaga. O D5 só é calculado aqui (o banco não reparte). */
export function ordemD5(a: PtSlot, b: PtSlot): number {
  if (!!a.modelo_id !== !!b.modelo_id) return a.modelo_id ? -1 : 1;
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  if (!a.modelo_id) return cmp(a.id ?? "", b.id ?? "");
  const ta = a.criado_em ? Date.parse(a.criado_em) : NaN;
  const tb = b.criado_em ? Date.parse(b.criado_em) : NaN;
  const na = Number.isNaN(ta), nb = Number.isNaN(tb);
  if (na !== nb) return na ? 1 : -1;
  if (!na && ta !== tb) return ta < tb ? -1 : 1;
  return cmp(a.modelo_id, b.modelo_id!);
}

export function detalheOc(
  arvore: PtArvore,
  vinculoOcMap: Record<string, string[]>,
  slotOcMap: Record<string, string[]>,
  enviadoCadSet?: Set<string>,
  /** OC → set de artigo_id dos ITENS dela (da RPC de situação). Com o mapa, cada OC reserva SÓ os
   *  metros dos materiais cujo artigo pertence a ela — antes o card INTEIRO (forro + outros tecidos)
   *  era reservado em cada OC vinculada, inflando a reserva e deflacionando a Sobra (auditoria
   *  jul/2026, decisão do dono). Sem o mapa (compat), comportamento antigo. */
  ocArtigos?: Map<string, Set<string>>,
  /** OC → set de variante_tecido_id dos ITENS dela. Refina o filtro acima: parcela COM variante só
   *  conta na OC se a COR existe nos itens dela (a OC não pode servir uma cor que não tem — o total
   *  por OC dizia 576 e a soma por variante 567,04 na mesma tela). Parcela SEM variante (cor ainda
   *  não escolhida) segue contando pelo artigo. Sem o mapa (compat), só o filtro por artigo. */
  ocVariantes?: Map<string, Set<string>>,
  opts?: DetalheOcOpts,
): DetalheOc {
  const reservPorOc = new Map<string, number>();
  const comprometidoPorOc = new Map<string, number>();
  const nPorOc = new Map<string, number>();
  const reservPorOcVar = new Map<string, number>();
  const comprometidoPorOcVar = new Map<string, number>();
  if (opts?.aguardando) return { reservPorOc, comprometidoPorOc, nPorOc, reservPorOcVar, comprometidoPorOcVar };
  const pertence = (ocId: string, artigoId: string | null | undefined): boolean => {
    const s = ocArtigos?.get(ocId);
    return !s ? true : (!!artigoId && s.has(artigoId));
  };
  const varPertence = (ocId: string, vid: string): boolean => {
    const s = ocVariantes?.get(ocId);
    return !s ? true : s.has(vid);
  };
  // vínculos do detalhe por (modelo|tipo|numero), já em ordem prioridade (NULL por último) → item
  const vinPorChave = new Map<string, VinculoDetalhe[]>();
  for (const v of opts?.vinculos ?? []) {
    const k = `${v.modelo_id}|${v.tipo}|${v.numero}`;
    let arr = vinPorChave.get(k);
    if (!arr) { arr = []; vinPorChave.set(k, arr); }
    arr.push(v);
  }
  for (const arr of vinPorChave.values())
    arr.sort((x, y) => {
      const px = x.prioridade ?? Number.POSITIVE_INFINITY, py = y.prioridade ?? Number.POSITIVE_INFINITY;
      if (px !== py) return px < py ? -1 : 1;
      return x.oc_tecido_item_id < y.oc_tecido_item_id ? -1 : x.oc_tecido_item_id > y.oc_tecido_item_id ? 1 : 0;
    });
  const usado = new Map<string, number>();

  type SlotInfo = { slot: PtSlot; ocIds: string[]; enviado: boolean };
  const slotsInfo: SlotInfo[] = [];
  for (const sub of arvore.subcolecoes ?? []) for (const ln of sub.linhas ?? []) for (const slot of ln.slots ?? []) {
    if (!slot.id) continue;
    const devOc = slot.modelo_id ? (vinculoOcMap[slot.modelo_id] ?? []) : [];
    const ocIds = devOc.length ? devOc : (slotOcMap[slot.id] ?? []);
    if (!ocIds.length) continue;
    slotsInfo.push({ slot, ocIds, enviado: !!slot.modelo_id && !!enviadoCadSet?.has(slot.modelo_id) });
  }
  // enviados à Explosão primeiro (já consumiram), depois o desempate ESTÁVEL de `ordemD5` (D-3: nunca a posição da vaga)
  slotsInfo.sort((a, b) => Number(b.enviado) - Number(a.enviado) || ordemD5(a.slot, b.slot));

  type ParcelaPlano = { vid: string | null; artigoId: string | null; tipo: string; numero: number; metros: number };
  const plano: { slot: PtSlot; ocIds: string[]; enviado: boolean; usaDetalhe: boolean; parcelas: ParcelaPlano[] }[] = [];
  for (const { slot, ocIds, enviado } of slotsInfo) {
    const usaDetalhe = !!slot.modelo_id && ocIds === (vinculoOcMap[slot.modelo_id] ?? []);
    type Parcela = { vid: string | null; artigoId: string | null; tipo: string; numero: number; metros: number };
    const parcelas = new Map<string, Parcela>();
    for (const mat of slot.materiais ?? []) for (const v of mat.variantes ?? []) {
      const metros = metrosDaVariante(mat, v);
      if (metros <= 0) continue;
      const tipo = mat.tipo ?? "tecido", numero = Number(mat.numero) || 1;
      if (v.variante_tecido_id) {
        const k = `${tipo}|${numero}|v:${v.variante_tecido_id}`;
        const cur = parcelas.get(k) ?? { vid: v.variante_tecido_id, artigoId: mat.artigo_id ?? null, tipo, numero, metros: 0 };
        cur.metros += metros;
        parcelas.set(k, cur);
      } else if (mat.artigo_id) {
        const k = `${tipo}|${numero}|a:${mat.artigo_id}`;
        const cur = parcelas.get(k) ?? { vid: null, artigoId: mat.artigo_id, tipo, numero, metros: 0 };
        cur.metros += metros;
        parcelas.set(k, cur);
      }
    }
    for (const ocId of ocIds) {
      reservPorOc.set(ocId, reservPorOc.get(ocId) ?? 0);
      nPorOc.set(ocId, (nPorOc.get(ocId) ?? 0) + 1);
    }
    plano.push({ slot, ocIds, enviado, usaDetalhe, parcelas: [...parcelas.values()] });
  }
  // 2 passes: primeiro TODAS as parcelas com variante, depois as só-artigo — o pool do artigo já enxerga
  // o que as variantes usaram (senão `oc|vid` poderia estourar a mesma OC depois). Dentro de cada passe
  // vale a ordem dos cards (enviados primeiro, depois `ordemD5`: o card mais antigo, depois o modelo_id).
  for (const fase of [true, false]) for (const { slot, ocIds, enviado, usaDetalhe, parcelas } of plano) {
    for (const p of parcelas) {
      if (!!p.vid !== fase) continue;
      // candidatos elegíveis (artigo/cor da OC) na ordem do vínculo (prioridade) ou do array
      const elegivel = (ocId: string) => pertence(ocId, p.artigoId) && (!p.vid || varPertence(ocId, p.vid));
      let cands: { ocId: string; chave: string; quantidade_m?: number | null }[] = [];
      const todasLinhas = usaDetalhe ? (vinPorChave.get(`${slot.modelo_id}|${p.tipo}|${p.numero}`) ?? []) : [];
      // `ordem` do vínculo é a da VARIANTE (não do material): a seleção é por variante_tecido_id, sem filtro por ordem
      const linhas = todasLinhas;
      const chaveDe = (ocId: string) => (p.vid ? `${ocId}|${p.vid}` : `${ocId}|artigo:${p.artigoId}`);
      if (linhas.length) {
        const sel = p.vid ? linhas.filter((l) => l.variante_tecido_id === p.vid) : linhas.filter((l) => !l.variante_tecido_id || l.artigo_id === p.artigoId);
        const vistos = new Set<string>();
        for (const l of sel) {
          if (!elegivel(l.oc_tecido_id) || !ocIds.includes(l.oc_tecido_id)) continue;
          if (!p.vid) { // sem variante: 1 candidato por OC, na ordem da menor prioridade (sem limite quantidade_m)
            if (vistos.has(l.oc_tecido_id)) continue;
            vistos.add(l.oc_tecido_id);
            cands.push({ ocId: l.oc_tecido_id, chave: chaveDe(l.oc_tecido_id) });
          } else cands.push({ ocId: l.oc_tecido_id, chave: chaveDe(l.oc_tecido_id), quantidade_m: l.quantidade_m });
        }
      }
      // sem detalhe: ordem determinística (oc_tecido_id), não a do array (que varia com o fetch)
      if (!cands.length) cands = [...ocIds].sort().filter(elegivel).map((ocId) => ({ ocId, chave: chaveDe(ocId) }));
      if (!cands.length) continue;
      const partes = repartirDemanda(p.metros, cands, opts?.capacidade, usado);
      cands.forEach((c, i) => {
        const m = partes[i];
        if (m <= 0) return;
        reservPorOc.set(c.ocId, (reservPorOc.get(c.ocId) ?? 0) + m);
        if (enviado) comprometidoPorOc.set(c.ocId, (comprometidoPorOc.get(c.ocId) ?? 0) + m);
        if (p.vid) {
          // a mesma OC tem UM estoque por artigo: o que a variante consome também sai do pool do artigo
          if (p.artigoId) {
            const ka = `${c.ocId}|artigo:${p.artigoId}`;
            usado.set(ka, (usado.get(ka) ?? 0) + m);
          }
          const k = `${c.ocId}|${p.vid}`;
          reservPorOcVar.set(k, (reservPorOcVar.get(k) ?? 0) + m);
          if (enviado) comprometidoPorOcVar.set(k, (comprometidoPorOcVar.get(k) ?? 0) + m);
        }
      });
    }
  }
  return { reservPorOc, comprometidoPorOc, nPorOc, reservPorOcVar, comprometidoPorOcVar };
}

/** Linha da Situação (RPC `plan_tecido_situacao_ocs`) com o mínimo que a repartição usa. */
export type SituacaoItemOc = { oc_tecido_id: string; artigo_id: string; variante_tecido_id: string | null };

/** OC → artigos e OC → variantes dos ITENS dela (filtros do `detalheOc`), a partir da Situação. */
export function ocItensDaSituacao(situacao: readonly SituacaoItemOc[]): { ocArtigos: Map<string, Set<string>>; ocVariantes: Map<string, Set<string>> } {
  const ocArtigos = new Map<string, Set<string>>();
  const ocVariantes = new Map<string, Set<string>>();
  for (const r of situacao) {
    let s = ocArtigos.get(r.oc_tecido_id);
    if (!s) { s = new Set(); ocArtigos.set(r.oc_tecido_id, s); }
    s.add(r.artigo_id);
    let v = ocVariantes.get(r.oc_tecido_id);
    if (!v) { v = new Set(); ocVariantes.set(r.oc_tecido_id, v); }
    if (r.variante_tecido_id) v.add(r.variante_tecido_id);
  }
  return { ocArtigos, ocVariantes };
}

/** Reparte a Demanda da COLEÇÃO entre as OCs — FONTE ÚNICA do Resumo (Situação por OC), do Drawer e da Paleta:
 *  `detalheOc` sobre a árvore SEM os cards reprovados (P-198 A), filtrado pelos itens de cada OC da Situação. */
export function detalheOcColecao(
  colecaoArvore: PtArvore,
  situacao: readonly SituacaoItemOc[],
  vinculoOcMap: Record<string, string[]>,
  slotOcMap: Record<string, string[]>,
  enviadoCadSet: Set<string> | undefined,
  opts?: DetalheOcOpts & { reprovados?: ReadonlySet<string> },
): DetalheOc {
  const { ocArtigos, ocVariantes } = ocItensDaSituacao(situacao);
  return detalheOc(arvoreDaDemanda(colecaoArvore, opts?.reprovados), vinculoOcMap, slotOcMap, enviadoCadSet, ocArtigos, ocVariantes, opts);
}

/** OC agrupada da Situação (forma de `agruparPorOc` em useSituacaoOcs.ts). */
export type OcAgrupada = { oc_tecido_id: string; numero: string | null; status: string | null; tecidos: string[]; pedida: number; entregue: number; usada: number };
export type OcSituacaoResumo = OcAgrupada & {
  /** nº de cards (vagas) que apontam a OC */
  nModelos: number;
  reservadaTotal: number;
  comprometido: number;
  reservadaLivre: number;
  /** em produção = max(comprometido, baixa real) */
  usadaEfetiva: number;
  baixaDomina: boolean;
  /** Demanda exibida = max(reservada, em produção) */
  demanda: number;
  /** Σ por cor (D-1) */
  sobra: number;
};

/** est #12 / P-189 A — a conta de CADA OC da "Situação por OC" (Pedida · Entregue · Demanda · Sobra), FONTE ÚNICA
 *  do Resumo e da Paleta ("OCs que cobrem"): mesma LISTA (as OCs da Situação = união das 4 fontes) e mesmos METROS
 *  (Demanda repartida pela prioridade do vínculo, D5). Mantém a ordem de `ocs`. */
export function resumoOcsColecao(ocs: readonly OcAgrupada[], linhas: readonly SobraOcLinha[], det: DetalheOc): OcSituacaoResumo[] {
  return ocs.map((o) => {
    const reservadaTotal = det.reservPorOc.get(o.oc_tecido_id) ?? 0;
    const comprometido = det.comprometidoPorOc.get(o.oc_tecido_id) ?? 0; // enviado à explosão (laranja)
    const { reservadaLivre, usada, baixaDomina } = contabilizarOc(reservadaTotal, comprometido, o.usada, o.entregue);
    return {
      ...o,
      nModelos: det.nPorOc.get(o.oc_tecido_id) ?? 0,
      reservadaTotal,
      comprometido,
      reservadaLivre,
      usadaEfetiva: usada,
      baixaDomina,
      demanda: Math.max(reservadaTotal, usada),
      sobra: sobraOc(o.oc_tecido_id, linhas, det),
    };
  });
}

// ─── "A comprar" AO VIVO (real-time) ──────────────────────────────────────────────────────────────
// O painel "A comprar" (Resumo) e o drawer 'comprar' mostravam o déficit do plano SALVO (prévia do
// servidor). O dono quer que MUDAR A QUANTIDADE no card mova o "a comprar" NA HORA, sem salvar.
// Desenho híbrido: necessidade AO VIVO do rascunho (front) − COBERTURA do servidor (estável entre
// saves, muda só com vínculos/OC/estoque, que já invalidam a prévia). Fonte ÚNICA p/ Resumo E drawer.

/** Linha de cobertura por variante vinda da prévia do servidor (chave `cobertura` de
 *  plan_tecido_previa_pedido) — TODAS as variantes reais da coleção, inclusive déficit 0. */
export type CoberturaVarRow = {
  artigo_id: string;
  variante_tecido_id: string | null;
  nec_m: number;
  deficit_m: number;
  /** F3: recebido (bruto), a chegar (pedido) e DISPONÍVEL (`fisico` = recebido − baixas, já desconta corte/ajuste/peça-teste) da variante, em metros (opcionais — chamadores antigos seguem válidos). */
  recebido_m?: number;
  prev_receb_m?: number;
  fisico_m?: number;
  /** Reservado por OUTRAS coleções (só exibição do EST; a compra/`deficit_m` não usa). */
  reserva_outras_m?: number;
  /** LOSS (17/dez): tudo que os cards CORTADOS da seleção já baixaram desta variante (só EXIBIÇÃO e a conta do Resumo ao vivo) e a parte disso que o servidor já
   *  creditou no déficit (a baixa que a pedida bruta não cobre: rolo, OC fora do vínculo). Aditivas: prévia de servidor antigo não traz — conta 0. */
  cortado_baixado_m?: number;
  cortado_credito_m?: number;
};

/** Cobertura ESTÁVEL de UMA variante, derivada da prévia do servidor: `max(0, nec_servidor −
 *  deficit_servidor)`. Como `deficit = max(0, nec − supply − rolo)`, isto é `min(nec_salvo, supply+rolo)`
 *  — depende só de OC/rolo/estoque (muda quando a prévia é invalidada), NÃO do rascunho de grade. */
export const coberturaVar = (necServidor: number, deficitServidor: number): number =>
  Math.max(0, (Number(necServidor) || 0) - (Number(deficitServidor) || 0));

/** "A comprar" AO VIVO de UMA variante: `max(0, nec_vivo − cobertura)`. Clampa em ≥0 POR VARIANTE
 *  (antes de qualquer soma — `Σ max(0,·) ≠ max(0,Σ)`). Quando `nec_vivo == nec_servidor` (rascunho ==
 *  salvo) devolve EXATAMENTE o `deficit_servidor` (paridade provada no teste). Unidade = METROS nos
 *  dois lados (o servidor mantém nec/deficit em metros; kg→m só entra no `qtd` do pedido). */
export const aComprarVivoVar = (necVivo: number, necServidor: number, deficitServidor: number): number =>
  Math.max(0, (Number(necVivo) || 0) - coberturaVar(necServidor, deficitServidor));

/** Necessidade VIVA do rascunho por `variante_tecido_id` (só cor REAL — cor planejada sem id fica de
 *  fora, igual à prévia do servidor, que não a cobre). Chave = a mesma do `varKey` p/ cor real. */
export function necVivoPorVariante(arvore: PtArvore): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of necessidadePorTecido(arvore))
    for (const v of t.variantes)
      if (v.variante_tecido_id) m.set(v.variante_tecido_id, (m.get(v.variante_tecido_id) ?? 0) + v.metros);
  return m;
}

/** "A comprar" AO VIVO agregado por ARTIGO: soma, POR VARIANTE (clamp antes de somar), o
 *  `aComprarVivoVar` de cada linha de cobertura do servidor, usando a necessidade viva do rascunho.
 *  Variante planejada por cor (sem `variante_tecido_id`) fica de fora — paridade com o servidor.
 *  Quando o rascunho == salvo, cada linha rende o próprio `deficit_m` ⇒ o total por artigo == o
 *  déficit do servidor por artigo (teste `paridade`). */
export function aComprarVivoPorArtigo(
  cobertura: CoberturaVarRow[],
  necVivoPorVar: Map<string, number>,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of cobertura) {
    if (!c.variante_tecido_id) continue;
    const ac = aComprarVivoVar(necVivoPorVar.get(c.variante_tecido_id) ?? 0, c.nec_m, c.deficit_m);
    if (ac <= 0) continue;
    out.set(c.artigo_id, (out.get(c.artigo_id) ?? 0) + ac);
  }
  return out;
}

/** F3 (transparência do Resumo): estoque do ARTIGO = soma, por variante da cobertura do servidor, do
 *  recebido (bruto), do a chegar (pedido) e do `fisico` (DISPONÍVEL = recebido − baixas; é o que o Resumo mostra). Já em METROS (o core do servidor converte kg→m). Campo
 *  ausente/nulo (variante sem OC) conta 0. Só LEITURA — não entra em nec./a comprar. */
export function estoqueDoArtigo(
  cobertura: CoberturaVarRow[] | null | undefined,
  artigoId: string,
): { recebido: number; prevReceb: number; fisico: number; reservaOutras: number; estLivre: number; cortadoBaixado: number } {
  let recebido = 0, prevReceb = 0, fisico = 0, reservaOutras = 0, livre = 0, cortadoBaixado = 0;
  for (const c of cobertura ?? []) {
    if (c.artigo_id !== artigoId) continue;
    recebido += Number(c.recebido_m) || 0;
    prevReceb += Number(c.prev_receb_m) || 0;
    fisico += Number(c.fisico_m) || 0;
    reservaOutras += Number(c.reserva_outras_m) || 0;
    cortadoBaixado += Number(c.cortado_baixado_m) || 0; // LOSS: só exibição (hover); linha sem a chave conta 0
    // EST do artigo = soma do `estLivre` POR VARIANTE (clampa cada uma em 0) — igual ao total do Modo Plano.
    livre += estLivre({ fisico_m: Number(c.fisico_m) || 0, prev_receb_m: Number(c.prev_receb_m) || 0, reserva_outras_m: Number(c.reserva_outras_m) || 0 });
  }
  return { recebido, prevReceb, fisico, reservaOutras, estLivre: livre, cortadoBaixado };
}

/** Outras coleções (mesma loja) que usam o artigo — da chave `outras_colecoes` da prévia. Sem entrada ⇒ [].
 *  F3.1: `papel` = o papel do tecido NAQUELA coleção ('principal' = artigo do material; 'substituto' = variante de outro artigo).
 *  O mesmo artigo pode vir 2x na mesma coleção (uma linha por papel). */
export type OutraColecaoPapel = "principal" | "substituto";
export type OutraColecaoItem = { colecao_id: string; colecao_nome: string; nec_m: number; papel: OutraColecaoPapel };
export function outrasColecoesDoTecido(
  outras: { artigo_id: string; colecoes: OutraColecaoItem[] }[] | null | undefined,
  artigoId: string,
): OutraColecaoItem[] {
  return (outras ?? []).find((o) => o.artigo_id === artigoId)?.colecoes ?? [];
}

/** "Nome (N m) — principal, Nome (N m) — substituto" — vazio ⇒ "" (o "i" do Resumo não renderiza).
 *  F3.1: sufixo " — <papel>"; sem `papel` (prévia de servidor antigo) o sufixo some. */
export const textoOutrasColecoes = (lista: OutraColecaoItem[], fmt: (n: number) => string): string =>
  lista.map((c) => `${c.colecao_nome} (${fmt(c.nec_m)} m)${c.papel ? ` — ${c.papel}` : ""}`).join(", ");

/** Rateio do déficit da COLEÇÃO para uma SUBCOLEÇÃO, por artigo: parte proporcional à necessidade
 *  da sub sobre a da coleção, limitada à necessidade da sub. nec 0 ⇒ 0 (a sub não deve nada);
 *  Σ dos rateios das subs = déficit da coleção. (Auditoria jul/2026: "nec 0 · a comprar 1.591,68"
 *  era o déficit da coleção inteira exibido no painel da subcoleção.) */
export function rateioDeficitSub(deficitColecao: number, necSub: number, necColecao: number): number {
  const d = Number(deficitColecao) || 0, ns = Number(necSub) || 0, nc = Number(necColecao) || 0;
  if (d <= 0 || ns <= 0) return 0;
  if (nc <= 0) return Math.min(ns, d);
  return Math.min(ns, (d * ns) / nc);
}

/** O "Tecido 1" de um slot para quem o MOSTRA (nome do grupo no Modo Plano, união das cores do grupo, o bloco que recebe os fantasmas, os artigos do
 *  resumo): o bloco `tecido` COM artigo de MENOR `numero` — o nº 1 do BOM quando ele tem artigo (E1, Ruling 25: não o que chegou primeiro no array).
 *  Nenhum tecido com artigo: o nº 1 e, sem ele, o 1º tecido (a vaga não esconde o único tecido que tem; o servidor, sem nº 1, não deriva Tecido 1).
 *  Para quem DECIDE (grade do card, atendimento, distribuição) o Tecido 1 é só `tecido` nº 1 (`ehTecido1`, atendimento.ts). */
export function tecido1Do<T extends Pick<PtMaterial, "tipo" | "numero" | "artigo_id">>(materiais: readonly T[]): T | undefined {
  const tecidos = materiais.filter((m) => m.tipo === "tecido");
  const e1 = (m: T) => Number(m.numero) === 1;
  return tecidos.find((m) => e1(m) && m.artigo_id) ?? tecidos.find((m) => m.artigo_id) ?? tecidos.find(e1) ?? tecidos[0];
}

/** F1 B2: artigos do Tecido 1 do grupo = principal + substitutos (`artigo_ids_extra`) de cada card.
 *  O resumo lateral passa a cobrir o tecido substituto (nao so o principal). Dedup por id.
 *  Substituto e ALTERNATIVA: entra como artigo adicional de COBERTURA (linhas proprias por
 *  variante real, cada uma com `variante_tecido_id` unico), NAO soma a demanda do produto 2x. */
export function artigosTec1DoGrupo(itens: { slot: PtSlot }[]): string[] {
  const ids = new Set<string>();
  for (const { slot } of itens) {
    const m = tecido1Do(slot.materiais);
    if (!m?.artigo_id) continue;
    ids.add(m.artigo_id);
    for (const e of m.artigo_ids_extra ?? []) if (e) ids.add(e);
  }
  return [...ids];
}

/** F1 B1/B2: rotulo do GRUPO por tecido (artigo) — o MESMO texto no card (MaterialBlock) e no
 *  resumo lateral (ModoPlanoView), p/ os cabecalhos casarem em numero e ordem (alinhamento
 *  linha-a-linha). Nome do tecido + fornecedor (mantem a distincao de artigos homonimos). */
export function rotuloGrupoTecido(nome: string, fornecedor: string | null | undefined): string {
  return fornecedor ? `${nome} · ${fornecedor}` : nome;
}

/** EST exibido no Resumo do Modo Plano = disponível (físico) + a chegar (pedido) − reservado por OUTRAS coleções
 *  (a reserva desta coleção NÃO entra: ela já é o PLAN). Só exibição — a COMPRA (`deficit_m`) não usa isto.
 *  Clampa em 0 (nunca mostra EST negativo). */
export const estLivre = (v: { fisico_m: number; prev_receb_m: number; reserva_outras_m: number }): number =>
  Math.max(0, (Number(v.fisico_m) || 0) + (Number(v.prev_receb_m) || 0) - (Number(v.reserva_outras_m) || 0));

/** Linha do Resumo AO VIVO: PLAN = necessidade do RASCUNHO (cliente); EST = `estLivre` do SERVIDOR (físico/a chegar/reserva
 *  de outras coleções — não mudam com o rascunho). SOB/COMPR recalculam só para EXIBIÇÃO; a COMPRA real (wizard) segue o
 *  `deficit_m` do servidor, salvo.
 *  LOSS (17/dez): `cortado_baixado_m` = o que os cards CORTADOS desta cor já baixaram do estoque — esse metro já saiu do EST (o `fisico` já o descontou) e
 *  AINDA está no PLAN bruto (a enviada); contar os dois cobraria 2×. Então o que falta cobrir é o PLAN em ABERTO: `planAberto = max(0, plan − cortado)`;
 *  `sob`/`compr` saem dele. O `plan` exibido continua o BRUTO (a enviada) e o `cortado` volta para o hover ("já cortado (baixado)").
 *  Sem a chave (prévia de servidor antigo / cor nova do rascunho) = a conta de antes. */
export function linhaResumoAoVivo(x: {
  planRascunho: number; fisico_m: number; prev_receb_m: number; reserva_outras_m: number; cortado_baixado_m?: number;
}): { plan: number; est: number; sob: number; compr: number; cortado: number } {
  const plan = Number(x.planRascunho) || 0;
  const est = estLivre(x);
  const cortado = Math.max(0, Number(x.cortado_baixado_m) || 0);
  const planAberto = Math.max(0, plan - cortado);
  return { plan, est, sob: Math.max(0, est - planAberto), compr: Math.max(0, planAberto - est), cortado };
}

/** Cor NOVA do rascunho (ainda não salva ⇒ fora da `cobertura` do servidor). */
export type VarianteNovaRascunho = { variante_tecido_id: string; artigo_id: string | null; label: string | null };

/** Variantes REAIS (com `variante_tecido_id`) do rascunho que NÃO estão na cobertura do servidor — cores novas
 *  ("+ adicionar cor") que, sem isto, nunca viravam linha no Resumo. Pula oculta e vaga reprovada (mesmo critério da
 *  necessidade). Inclui PLAN 0 (cor recém-adicionada, sem grade) p/ casar 1-a-1 com o card. Dedup por variante_tecido_id
 *  (1ª aparição vence); `artigo_id` = `variante_artigo_id` ?? artigo do material. */
export function variantesNovasDoRascunho(
  arvore: PtArvore,
  reprovados: ReadonlySet<string> | undefined,
  jaNaCobertura: ReadonlySet<string>,
): VarianteNovaRascunho[] {
  const out = new Map<string, VarianteNovaRascunho>();
  for (const sub of arvore.subcolecoes ?? [])
    for (const ln of sub.linhas ?? [])
      for (const slot of ln.slots ?? []) {
        if (!slotContaNaDemanda(slot, reprovados)) continue;
        for (const mat of slot.materiais ?? [])
          for (const v of mat.variantes ?? []) {
            const id = v.variante_tecido_id;
            if (v.oculta || !id || jaNaCobertura.has(id) || out.has(id)) continue;
            out.set(id, { variante_tecido_id: id, artigo_id: v.variante_artigo_id ?? mat.artigo_id ?? null, label: v.label ?? v.cor_nome ?? null });
          }
      }
  return [...out.values()];
}

/** Linha de `plan_tecido_estoque` (RPC existente) p/ uma variante. */
export type EstoqueVarianteRpc = { variante_tecido_id: string; fisico: number; a_receber: number; reservado: number; previsto?: number };

/** Linha de cobertura (mesmo formato da prévia) p/ cada cor NOVA. `nec_m`/`deficit_m` = 0 (o PLAN vem do rascunho; a COMPRA
 *  real segue o servidor, salvo). Reserva DESTA coleção = 0 (não salvou) ⇒ `reserva_outras_m` = `reservado` inteiro.
 *  Sem linha na RPC (sem estoque algum) ⇒ tudo 0. Dedup por variante_tecido_id (a cobertura vence); sem artigo ⇒ pula. */
export function linhasCorNova(
  novas: readonly VarianteNovaRascunho[],
  estoque: readonly EstoqueVarianteRpc[] | null | undefined,
  jaNaCobertura: ReadonlySet<string>,
) {
  const est = new Map((estoque ?? []).map((e) => [e.variante_tecido_id, e]));
  const vistos = new Set<string>();
  const out: {
    artigo_id: string; artigo_nome: string; variante_tecido_id: string; label: string | null;
    nec_m: number; estoque_m: number; deficit_m: number; recebido_m: number;
    prev_receb_m: number; fisico_m: number; reserva_outras_m: number;
  }[] = [];
  for (const n of novas) {
    if (!n.artigo_id || jaNaCobertura.has(n.variante_tecido_id) || vistos.has(n.variante_tecido_id)) continue;
    vistos.add(n.variante_tecido_id);
    const e = est.get(n.variante_tecido_id);
    const fisico = Number(e?.fisico) || 0, aReceber = Number(e?.a_receber) || 0, reservado = Number(e?.reservado) || 0;
    out.push({
      artigo_id: n.artigo_id, artigo_nome: "", variante_tecido_id: n.variante_tecido_id, label: n.label,
      nec_m: 0, deficit_m: 0, recebido_m: fisico,
      fisico_m: fisico, prev_receb_m: aReceber, reserva_outras_m: reservado,
      estoque_m: estLivre({ fisico_m: fisico, prev_receb_m: aReceber, reserva_outras_m: reservado }),
    });
  }
  return out;
}

/** UNIÃO p/ o Resumo (Modo Plano e Resumo comum): cobertura do servidor (vence, dedup por variante_tecido_id) + linhas das
 *  variantes do rascunho FORA dela (card existente/cor nova ainda não salvos no plano), com o EST REAL da RPC `plan_tecido_estoque`.
 *  `extra.artigoDe` = artigo REAL de cada variante nova (a recém-adicionada no card não traz `variante_artigo_id`). Sem novas ⇒ a própria cobertura. */
export function coberturaComCorNova<T extends { variante_tecido_id: string | null }>(
  cobertura: readonly T[] | null | undefined,
  novas: readonly VarianteNovaRascunho[],
  extra: { estoque?: readonly EstoqueVarianteRpc[]; artigoDe?: Readonly<Record<string, string>> } | null | undefined,
): (T | ReturnType<typeof linhasCorNova>[number])[] {
  const base = (cobertura ?? []) as T[];
  if (novas.length === 0) return base;
  const ja = new Set(base.map((c) => c.variante_tecido_id).filter((x): x is string => !!x));
  const comArtigo = novas.map((n) => ({ ...n, artigo_id: extra?.artigoDe?.[n.variante_tecido_id] ?? n.artigo_id }));
  return [...base, ...linhasCorNova(comArtigo, extra?.estoque, ja)];
}
