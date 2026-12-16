// Plan. Tecido × a CONTA ÚNICA da grade (frente E1, desenho 5.1/5.2/5.3) — operações PURAS sobre UMA cor (ou sobre as cores do
// Tecido 1 de um card). Quem edita a grade na tela (pç da cor, proporção do card, promover a cor "do grupo", "x") passa por aqui,
// e a conta é a MESMA do banco (`destrincharGrade` ⇄ `_e1_destrinchar`, src/lib/grade-proporcao.ts): o total nunca fica diferente
// da soma dos tamanhos por culpa da tela (o "104 × 1044"). Sem I/O, sem React.
//
// Cor "não usada" (D3/D4/P3 = B): 0 pç tem o MESMO efeito do "x" — pç 0 e tamanhos vazios. A cor FICA na vaga (apagadinha, editável);
// quem a tira do card é o Salvar (T4/T9, banco); digitar pç > 0 a devolve.
import type { PtSlot, PtVariante } from "./types";
import { destrincharGrade, foraDaProporcao, pesosDaGrade, sobraAceita, somaGrade, type Grade } from "@/lib/grade-proporcao";
import { estadoDaGrade, type EstadoGrade } from "@/lib/grade-sobra";
import { temDistribuicao } from "@/lib/distribuicao-produto";
import type { TamanhoTipo } from "@/lib/tamanho";
import { ehTecido1 } from "./atendimento";
import { varKey } from "./calc";

/** O que a conta única precisa do slot: a proporção do card (ou da vaga, se sem card) e o "Tamanho em". */
export type CtxGrade = Pick<PtSlot, "proporcoes" | "tamanho_tipo">;

const tipoDe = (s: CtxGrade): TamanhoTipo | null => (s.tamanho_tipo === "numero" || s.tamanho_tipo === "letra" ? s.tamanho_tipo : null);
/** O "Tamanho em" do slot como a conta o lê (nulo = letra). */
export const tipoDoSlot = tipoDe;

/** pç inteiro >= 0 (o banco recebe `integer`; lixo, NaN e negativo = 0 = cor não usada). */
function pcInteiro(pc: unknown): number {
  const n = Math.round(Number(pc));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Cor "não usada": 0 pç (ou ocultada pelo "x"). Mesma regra do desenho 5.2 — o "x" e o 0 não se distinguem no efeito. */
export const naoUsada = (v: Pick<PtVariante, "grade_total" | "oculta">): boolean => (Number(v.grade_total) || 0) <= 0 || !!v.oculta;

/** Refaz os tamanhos de uma cor COM peças pela conta única, sempre (sem olhar o que estava gravado). `comPc` decide SE refaz; `comProporcao`
 *  refaz sempre (a proporção mudou, o pç é o mesmo). */
function refazerTamanhos(v: PtVariante, n: number, slot: CtxGrade, tamanhos: string[]): PtVariante {
  const base = v.oculta ? { ...v, oculta: false } : v;
  return { ...base, grade_total: n, grades: destrincharGrade(n, slot.proporcoes, tamanhos, tipoDe(slot)) };
}

/** pç novo da cor → tamanhos pela CONTA NOVA da sobra (`destrincharGrade`, §13.1: w' = w ÷ mdc, tamanho = w'×⌊pç ÷ Σw'⌋ — a sobra NÃO é repartida: 74 em 1-2-3-3 = 8/16/24/24, sobram 2; sem proporção inteira
 *  cai no maior resto) sobre os `tamanhos` da loja e o "Tamanho em" do slot; o `grade_total` fica o pç DIGITADO (74). `pc <= 0` = cor
 *  NÃO USADA: `{ grade_total: 0, grades: {} }` (e sem distribuição por loja — uma cor sem peças não distribui nada). `pc > 0` devolve a cor
 *  à vida: a marca `oculta` sai. Nunca mexe na identidade da cor, no `id`, no `atende` nem na distribuição de quem segue com peças.
 *  Só refaz os tamanhos quando chega um pç DIFERENTE do gravado (desenho 5.1.3): pç igual ao da cor e tamanhos que somam esse pç = a grade
 *  feita à mão continua (a pessoa digitou o mesmo valor, ou saiu do campo sem mexer). Tamanhos vazios ou que não somam o pç são REFEITOS
 *  (é o reparo do "104 × 1044"). */
export function comPc(v: PtVariante, pc: number, slot: CtxGrade, tamanhos: string[]): PtVariante {
  const n = pcInteiro(pc);
  if (n <= 0) {
    const { distribuicao: _d, ...resto } = v;
    return { ...resto, grade_total: 0, grades: {} };
  }
  if (n === (Number(v.grade_total) || 0) && (somaGrade(v.grades) === n || sobraAceita(v.grades, n, slot.proporcoes, tamanhos, tipoDe(slot)))) return v.oculta ? { ...v, oculta: false } : v;
  return refazerTamanhos(v, n, slot, tamanhos);
}

/** Os pesos da conta (por tamanho da loja) de duas proporções são os mesmos? Só então os tamanhos gravados continuam valendo
 *  (desenho 5.1.3: o banco/tela só refazem os tamanhos quando a proporção MUDOU). */
function mesmosPesos(antes: Grade | null | undefined, depois: Grade | null | undefined, tamanhos: string[], tipo: TamanhoTipo | null): boolean {
  const a = pesosDaGrade(antes, tamanhos, tipo);
  const b = pesosDaGrade(depois, tamanhos, tipo);
  const chaves = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of chaves) if ((a[k] ?? 0) !== (b[k] ?? 0)) return false;
  return true;
}

/** Proporção nova do card → refaz os tamanhos de TODAS as cores do Tecido 1 que têm peças e NÃO são distribuídas por loja (a distribuída
 *  acompanha a proporção pela normalização da distribuição; a não usada não tem o que refazer; forro/Tecido 2 não têm grade própria).
 *  Se os pesos não mudaram (digitou o mesmo valor) NADA é refeito — a grade feita à mão continua. Devolve o slot com a proporção nova. */
export function comProporcao(slot: PtSlot, prop: Grade, tamanhos: string[]): PtSlot {
  if (mesmosPesos(slot.proporcoes, prop, tamanhos, tipoDe(slot))) return { ...slot, proporcoes: prop };
  const novo: CtxGrade = { proporcoes: prop, tamanho_tipo: slot.tamanho_tipo };
  let mudou = false;
  const materiais = slot.materiais.map((m) => {
    if (!ehTecido1(m)) return m;
    let mMudou = false;
    const variantes = m.variantes.map((v) => {
      if (naoUsada(v) || temDistribuicao(v.distribuicao)) return v;
      mMudou = true;
      return refazerTamanhos(v, pcInteiro(v.grade_total), novo, tamanhos);
    });
    if (!mMudou) return m;
    mudou = true;
    return { ...m, variantes };
  });
  return { ...slot, proporcoes: prop, materiais: mudou ? materiais : slot.materiais };
}

/** Promove a cor "do grupo" (fantasma do Modo Plano) a cor real do material: nasce LIMPA — só a IDENTIDADE da cor + o pç digitado, com os
 *  tamanhos pela conta única. NÃO leva `id`, `grades`, `distribuicao`, `atende` nem `oculta` do card vizinho de onde a cor veio (era o
 *  "duplicava" que o dono viu). `ordem` fica 0 (quem insere renumera). */
export function promoverLimpa(v: PtVariante, pc: number, slot: CtxGrade, tamanhos: string[]): PtVariante {
  const nova: PtVariante = {
    variante_tecido_id: v.variante_tecido_id,
    ...(v.variante_artigo_id !== undefined ? { variante_artigo_id: v.variante_artigo_id } : {}),
    cor_id: v.cor_id ?? null,
    cor_apelido_id: v.cor_apelido_id ?? null,
    ...(v.label !== undefined ? { label: v.label } : {}),
    cor_nome: v.cor_nome ?? null,
    ordem: 0,
    multiplicador: 1,
    grades: {},
    grade_total: 0,
  };
  return comPc(nova, pc, slot, tamanhos);
}

// ───────────────────────────────────────────── o ESTADO da cor (E1 delta da sobra, §13.3/§13.7) ─────────────────────────────────────────────

/** Igualdade de dois mapas numéricos (tamanho → peças) como o BANCO a lê para decidir se a marca ainda vale (jsonb cru): mesmas chaves e valores, sem olhar a ordem; ausente/nulo = `{}`. */
export function mapaIgual(a: Record<string, number> | null | undefined, b: Record<string, number> | null | undefined): boolean {
  const x = a ?? {};
  const y = b ?? {};
  const ks = Object.keys(x);
  return ks.length === Object.keys(y).length && ks.every((k) => k in y && Number(x[k]) === Number(y[k]));
}

/** A proporção do slot (não vazia) é DIFERENTE da que a base tinha, em jsonb cru? É exatamente o `v_prop_mudou` do gravador do servidor (`_proporcoes IS DISTINCT FROM` a gravada): ele refaz TODA linha do card pela conta nova —
 *  mesmo quando os PESOS são os mesmos (`comProporcao` não refaz nesse caso: adicionar uma chave de peso 0, por exemplo). Sem base = false (não dá para afirmar). */
export function proporcaoMudouNaBase(baseSlot: Pick<PtSlot, "proporcoes"> | null | undefined, slot: Pick<PtSlot, "proporcoes">): boolean {
  if (!baseSlot || Object.keys(slot.proporcoes ?? {}).length === 0) return false;
  return !mapaIgual(baseSlot.proporcoes, slot.proporcoes);
}

/** A variante da BASE (o que o servidor tinha na última carga) casada com `v` pela chave de cor (`variante_tecido_id`, ou cor+apelido da planejada), no Tecido 1 do slot da base. */
export function varianteDaBase(base: Pick<PtSlot, "materiais"> | null | undefined, v: PtVariante): PtVariante | undefined {
  const t1 = base?.materiais?.find(ehTecido1);
  if (!t1) return undefined;
  const alvo = varKey(v);
  return t1.variantes.find((x) => varKey(x) === alvo);
}

/** O ESTADO da cor do Tecido 1 no Plan. Tecido (`estadoDaGrade`, `src/lib/grade-sobra.ts`) — as 5 mensagens em ordem fixa (não fecha > sobra > confirmada > não encaixa > fora). O pç da cor é o TOTAL digitado
 *  (`grade_total`); os tamanhos são os gravados. Cor DISTRIBUÍDA por loja: os tamanhos são a soma das lojas pelo maior resto — nunca vira sobra/confirmada (Ruling 50: só acende "fora" com célula corrigida à mão).
 *
 *  ⚠️ A MARCA (`sobra_confirmada_*`, lida do servidor) só vale enquanto a linha é IGUAL à `base` (a variante que o servidor tinha): mesmo total, mesmos tamanhos e a MESMA proporção em JSON (o servidor apaga a marca quando
 *  total/proporção mudam, e a restaura só com igualdade crua — "mesmos pesos" não basta: 1-2-3-3 → 2-4-6-6 refaria a conta e o servidor recusaria). Sem `base` (vaga nova, sem leitura) = sem marca. Cor sem peças, oculta ("x")
 *  ou grade da loja ainda não carregada = "ok" (nada a dizer). `baseSlot` = o slot da base (`slotDaBase`); o quem-colocou-o-total vem da base quando o total não mudou. */
export function estadoDaCorPt(v: PtVariante, slot: CtxGrade, tamanhos: string[], baseSlot?: Pick<PtSlot, "proporcoes" | "materiais"> | null): EstadoGrade {
  if (v.oculta || tamanhos.length === 0) return { tipo: "ok" };
  const total = Number(v.grade_total) || 0;
  if (total <= 0) return { tipo: "ok" };
  const bv = baseSlot ? varianteDaBase(baseSlot, v) : undefined;
  const igualBase = !!bv && (Number(bv.grade_total) || 0) === total && mapaIgual(bv.grades, v.grades) && mapaIgual(baseSlot?.proporcoes, slot.proporcoes);
  const dist = temDistribuicao(v.distribuicao);
  return estadoDaGrade({
    grades: v.grades,
    total,
    proporcoes: slot.proporcoes,
    tamanhos,
    tipo: tipoDe(slot),
    distribuida: dist,
    celulaManualDist: dist && Object.values(v.distribuicao ?? {}).some((l) => (l?.manuais?.length ?? 0) > 0),
    marca: igualBase && bv?.sobra_confirmada_em ? { por: bv.sobra_confirmada_por ?? null, em: bv.sobra_confirmada_em } : null,
    totalPor: bv && (Number(bv.grade_total) || 0) === total ? (bv.grade_total_por ?? null) : null, // total diferente da base = o autor de agora não é o da marca velha
  });
}

/** O sinal âmbar "fora da proporção" no pç da cor (D2, 5.1.4): os tamanhos gravados diferem do que a conta única daria para o pç e a
 *  proporção do card. Só as cores do Tecido 1 têm grade própria — quem chama decide (o bloco do forro nunca pergunta). Não acende sem peças,
 *  sem tamanhos gravados, sem a grade da loja carregada, nem quando os tamanhos não somam o pç (esse caso tem o aviso vermelho "os tamanhos
 *  somam …"). Cor DISTRIBUÍDA por loja: cada loja já usa a conta única dentro dela e a soma das lojas arredonda por loja — não é "fora"; só
 *  acende com célula corrigida à mão (desenho 5.3, "cor distribuída por loja"). */
export function foraDaProporcaoDaCor(v: Pick<PtVariante, "grade_total" | "grades" | "oculta" | "distribuicao">, slot: CtxGrade, tamanhos: string[]): boolean {
  if (v.oculta) return false;
  const total = Number(v.grade_total) || 0;
  if (total <= 0 || tamanhos.length === 0) return false;
  if (temDistribuicao(v.distribuicao)) return Object.values(v.distribuicao ?? {}).some((l) => (l?.manuais?.length ?? 0) > 0);
  const soma = somaGrade(v.grades);
  if (soma <= 0 || soma !== total) return false;
  return foraDaProporcao(v.grades, total, slot.proporcoes, tamanhos, tipoDe(slot));
}
