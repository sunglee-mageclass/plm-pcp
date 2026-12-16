// Plan. Tecido × a CONTA ÚNICA da grade (frente E1, desenho 5.1/5.2/5.3) — operações PURAS sobre UMA cor (ou sobre as cores do
// Tecido 1 de um card). Quem edita a grade na tela (pç da cor, proporção do card, promover a cor "do grupo", "x") passa por aqui,
// e a conta é a MESMA do banco (`destrincharGrade` ⇄ `_e1_destrinchar`, src/lib/grade-proporcao.ts): o total nunca fica diferente
// da soma dos tamanhos por culpa da tela (o "104 × 1044"). Sem I/O, sem React.
//
// Cor "não usada" (D3/D4/P3 = B): 0 pç tem o MESMO efeito do "x" — pç 0 e tamanhos vazios. A cor FICA na vaga (apagadinha, editável);
// quem a tira do card é o Salvar (T4/T9, banco); digitar pç > 0 a devolve.
import type { PtSlot, PtVariante } from "./types";
import { destrincharGrade, foraDaProporcao, pesosDaGrade, somaGrade, type Grade } from "@/lib/grade-proporcao";
import { temDistribuicao } from "@/lib/distribuicao-produto";
import type { TamanhoTipo } from "@/lib/tamanho";
import { ehTecido1 } from "./atendimento";

/** O que a conta única precisa do slot: a proporção do card (ou da vaga, se sem card) e o "Tamanho em". */
export type CtxGrade = Pick<PtSlot, "proporcoes" | "tamanho_tipo">;

const tipoDe = (s: CtxGrade): TamanhoTipo | null => (s.tamanho_tipo === "numero" || s.tamanho_tipo === "letra" ? s.tamanho_tipo : null);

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

/** pç novo da cor → tamanhos pela conta única (maior resto sobre os `tamanhos` da loja e o "Tamanho em" do slot). `pc <= 0` = cor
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
  if (n === (Number(v.grade_total) || 0) && somaGrade(v.grades) === n) return v.oculta ? { ...v, oculta: false } : v;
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
