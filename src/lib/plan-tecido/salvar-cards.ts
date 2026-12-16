// Salvar ÚNICO do Plan. Tecido (frente E1, T9; desenho 5.2/5.3/9): o Salvar grava o plano E os cards mexidos numa chamada só
// (`salvar_plan_tecido_cards`, T4) — tudo ou nada. PURO (sem React, sem rede): monta o que vai ao banco por card, diz quem está TRAVADO
// (só leitura com o motivo) e escreve os textos dos avisos que o banco devolve (R8). Substitui `buildMateriaisAplicar`/
// `materiaisParaAplicar`/`auto-aplicar` (o "Aplicar ao modelo" e o auto-aplicar saíram: o Salvar já faz).
//
// O que o banco faz com o que sai daqui (contrato da T4, `_e1_card_gravar_do_plano`): cada card chega com pç por cor + proporção e SEM tamanhos
// (o banco destrincha pela conta única só se o pç ou a proporção mudaram); a cor DISTRIBUÍDA por loja leva `grades` (= Σ das lojas) e o banco só
// confere total = soma; cor do Tecido 1 com 0 pç SAI do card e as seguintes são renumeradas ("0 = x", sem exceção, só card interno).
import type { PtArvore, PtMaterial, PtSlot, PtVariante } from "./types";
import { atendimentoDoBloco, complementaReal, ehTecido1 } from "./atendimento";
import { varKey } from "./calc";
import { naoUsada } from "./grade-cor";
import { slotDaBase } from "./tamanho-tocado";
import { temDistribuicao } from "@/lib/distribuicao-produto";
import { parseTamanho } from "@/lib/tamanho";
import { textoGradeNaoFecha } from "@/lib/erro-mensagem";

// ───────────────────────────────────────────── card travado (só leitura com o motivo) ─────────────────────────────────────────────

/** Por que o card NÃO recebe o que o Plan. Tecido manda (e a tela o mostra só leitura). */
export type MotivoTravado = "lancado" | "enviado_cad" | "custo_fechado";

/** Motivo do trava de UM card; precedência = a do banco (`_salvar_plan_tecido_cards_core`): lançado > enviado à Explosão > custo fechado. null = editável. */
export function motivoTravado(m: { lancado?: boolean | null; enviado_cad?: boolean | null; custo_fechado_em?: string | null } | null | undefined): MotivoTravado | null {
  if (!m) return null;
  if (m.lancado) return "lancado";
  if (m.enviado_cad) return "enviado_cad";
  if (m.custo_fechado_em) return "custo_fechado";
  return null;
}

/** O rótulo que o dono lê no card e no aviso ("lançado" / "na Explosão" / "custo fechado"). */
export function rotuloTravado(m: MotivoTravado): string {
  return m === "lancado" ? "lançado" : m === "enviado_cad" ? "na Explosão" : "custo fechado";
}

// ───────────────────────────────────────────── o que vai ao banco ─────────────────────────────────────────────

export type VarianteSalvar = {
  variante_tecido_id: string;
  ordem: number;
  multiplicador: number;
  grade_total: number;
  /** SÓ cor do Tecido 1 distribuída por loja: os tamanhos = Σ das lojas. */
  grades?: Record<string, number>;
  /** SÓ cor de forro/Tecido 2, SÓ com o módulo da distribuição ligado (sem o módulo a chave nem vai: o servidor preserva o casamento do BOM). */
  complementa_variante_ids?: string[];
};
export type MaterialSalvar = { tipo: "tecido" | "forro"; numero: number; artigo_id: string | null; consumo: number; loss_percent: number; variantes: VarianteSalvar[] };
export type CardSalvar = {
  slot_id: string;
  modelo_id: string;
  /** A proporção do card (null = vazia: o banco não mexe). */
  proporcoes: Record<string, number> | null;
  /** O dono já confirmou "tiraria todas as cores / zeraria a grade" para este card. */
  confirmar: boolean;
  materiais: MaterialSalvar[];
};

/** O payload `materiais` de UM card (Salvar único e "Criar card" — a mesma conta). Só tecido e forro (a entretela nunca é do Plan. Tecido, P2 = A).
 *
 *  Tecido 1: a cor com peças vai com `grade_total` e SEM tamanhos (o banco destrincha). A cor NÃO USADA (0 pç ou "x") NÃO ENTRA NO CARD (P3 = B): vai com
 *  `grade_total: 0` e sem tamanhos — é o gesto que o banco lê como "0 = x" (a cor sai do card, as seguintes são renumeradas) e, de quebra, é o que o
 *  mantém ciente da cor que saiu para o forro que SÓ a atendia continuar ligado a ela (sem isso a ligação cairia e a reserva ligaria o forro "pela posição"
 *  a outra cor do Tecido 1 — T4, `v_t1_ids`). Cor planejada sem variante real não vai (nada a gravar).
 *  Forro/Tecido 2: a cor OCULTA não vai (o banco a ressuscitaria); a de 0 pç vai (é a amarração que a leva a 0). */
export function materiaisDoSlot(slot: PtSlot, ligado: boolean): MaterialSalvar[] {
  const t1 = (slot.materiais ?? []).find(ehTecido1);
  return (slot.materiais ?? [])
    .filter((m) => m.tipo === "tecido" || m.tipo === "forro")
    .map((m: PtMaterial): MaterialSalvar => {
      const doT1 = ehTecido1(m);
      const at = ligado && !doT1 && t1 ? atendimentoDoBloco(t1.variantes, m.variantes) : null;
      const variantes = (m.variantes ?? [])
        .filter((v) => !!v.variante_tecido_id && (doT1 || !v.oculta))
        .map((v: PtVariante): VarianteSalvar => {
          const naoUsadaT1 = doT1 && naoUsada(v);
          const out: VarianteSalvar = {
            variante_tecido_id: v.variante_tecido_id as string,
            ordem: v.ordem,
            multiplicador: v.multiplicador,
            grade_total: naoUsadaT1 ? 0 : v.grade_total,
          };
          if (doT1 && !naoUsadaT1 && temDistribuicao(v.distribuicao)) out.grades = v.grades;
          if (at) out.complementa_variante_ids = complementaReal(at.porCor.get(varKey(v)) ?? []);
          return out;
        });
      return { tipo: m.tipo, numero: m.numero, artigo_id: m.artigo_id, consumo: m.consumo, loss_percent: m.loss_percent, variantes };
    });
}

/** As vagas que o Salvar manda ao banco: com card, TOCADAS (ids de vaga) e NÃO travadas. Fonte única da elegibilidade. */
function vagasDoSalvar(arvore: PtArvore, tocados: ReadonlySet<string>, travado: (modeloId: string) => MotivoTravado | null): PtSlot[] {
  const out: PtSlot[] = [];
  for (const sub of arvore.subcolecoes)
    for (const ln of sub.linhas)
      for (const slot of ln.slots) {
        if (!slot.id || !slot.modelo_id || !tocados.has(slot.id)) continue;
        if (travado(slot.modelo_id)) continue;
        out.push(slot);
      }
  return out;
}

/** O `_cards` do `salvar_plan_tecido_cards`: só a vaga com card, tocada e não travada. `ligado` = módulo da distribuição (casamento do forro);
 *  `confirmados` = vagas cujo "tiraria todas as cores" o dono já confirmou. */
export function cardsParaSalvar(
  arvore: PtArvore,
  tocados: ReadonlySet<string>,
  travado: (modeloId: string) => MotivoTravado | null,
  ligado: boolean,
  confirmados: ReadonlySet<string>,
): CardSalvar[] {
  return vagasDoSalvar(arvore, tocados, travado).map((slot) => ({
    slot_id: slot.id as string,
    modelo_id: slot.modelo_id as string,
    proporcoes: slot.proporcoes && Object.keys(slot.proporcoes).length > 0 ? slot.proporcoes : null,
    confirmar: confirmados.has(slot.id as string),
    materiais: materiaisDoSlot(slot, ligado),
  }));
}

/** O Salvar parou ANTES de gravar para perguntar: os cards (vaga + nome) cujo Tecido 1 ficaria sem nenhuma cor com peças. Não é erro — a tela abre a
 *  confirmação e, confirmada, salva de novo com `confirmar` neles (mesmo padrão do `ApagarTudoPendenteError` das listas da Camada). */
export class SobrescritaPendenteError extends Error {
  constructor(public readonly lista: { slotId: string; nome: string }[]) {
    super("sobrescrita_pendente");
    this.name = "SobrescritaPendenteError";
  }
}

/** Cor do Tecido 1 que sobra no card depois do Salvar = a que tem peças e não está oculta. */
const temCorComPecas = (slot: PtSlot | undefined): boolean => !!slot?.materiais?.some((m) => ehTecido1(m) && m.variantes.some((v) => !naoUsada(v)));

/** "Isto tiraria todas as cores / zeraria a grade do card": o card TINHA cor com peças (a `base` = o que o servidor tinha na última carga) e o Salvar
 *  deixa o Tecido 1 sem nenhuma. O banco recusa isso sem a confirmação e a recusa não diz de que card é — por isso a pergunta vem ANTES do Salvar.
 *  Só entra quem de fato vai ao banco (vaga com card, tocada, não travada) e ainda não foi confirmada. */
export function slotsParaConfirmar(
  arvore: PtArvore,
  base: PtArvore | null | undefined,
  tocados: ReadonlySet<string>,
  travado: (modeloId: string) => MotivoTravado | null,
  confirmados: ReadonlySet<string>,
): { slotId: string; nome: string }[] {
  return vagasDoSalvar(arvore, tocados, travado)
    .filter((slot) => !confirmados.has(slot.id as string))
    .filter((slot) => !temCorComPecas(slot) && temCorComPecas(slotDaBase(base, slot)))
    .map((slot) => ({ slotId: slot.id as string, nome: slot.nome ?? slot.ref ?? "Modelo" }));
}

/** Rede de segurança da pergunta acima: o banco recusou o Salvar com `plan_tecido_sobrescrita` (o card tinha cor/grade que o Salvar apagaria e o front não viu —
 *  a base da tela estava velha, ou o card só tinha cor com 0 pç) e a recusa não diz de que card é. Os suspeitos = os cards que foram SEM nenhuma cor com
 *  peças no Tecido 1 e sem confirmação — é exatamente o que o banco conta como "esvaziar". A tela abre a MESMA pergunta com eles. */
export function cardsSemCorComPecas(cards: readonly CardSalvar[], arvore: PtArvore | null | undefined): { slotId: string; nome: string }[] {
  const nomes = new Map<string, string>();
  for (const sub of arvore?.subcolecoes ?? []) for (const ln of sub.linhas) for (const sl of ln.slots) if (sl.id) nomes.set(sl.id, sl.nome ?? sl.ref ?? "Modelo");
  return cards
    .filter((c) => !c.confirmar && !c.materiais.some((m) => m.tipo === "tecido" && m.numero === 1 && m.variantes.some((v) => v.grade_total > 0)))
    .map((c) => ({ slotId: c.slot_id, nome: nomes.get(c.slot_id) ?? "Modelo" }));
}

// ───────────────────────────────────────────── o que o Salvar devolve (R8) ─────────────────────────────────────────────

type GradeEtotal = { grades: Record<string, number>; total: number };
/** Avisos devolvidos pelo `salvar_plan_tecido_cards` (T4, R8). */
export type AvisoSalvar =
  | { tipo: "grade_refeita"; modelo_id: string; nome: string; variante_numero: number; cor: string | null; antes: GradeEtotal; depois: GradeEtotal }
  | { tipo: "distribuicao_refeita"; modelo_id: string; nome: string; cor: string | null };
export type PuladoSalvar = { modelo_id: string; motivo: string };

const LETRAS = ["PPP", "PP", "P", "M", "G", "GG", "G1", "G2", "G3", "XG", "XGG"];
/** Ordem de leitura dos tamanhos: a grade da loja, quando vem; senão pelo número do tamanho e, nas letras, PPP…GG (o jsonb do banco devolve as chaves fora de ordem). */
function ordemTamanhos(chaves: string[], tamanhos: readonly string[]): string[] {
  const pos = new Map(tamanhos.map((t, i) => [t, i]));
  const sub = (k: string): [number, number] => {
    const { numero, letra } = parseTamanho(k);
    const n = numero !== null && /^[0-9]+$/.test(numero) ? Number(numero) : Number.POSITIVE_INFINITY;
    const l = letra === null ? -1 : LETRAS.indexOf(letra.toUpperCase());
    return [n, l < 0 ? 999 : l];
  };
  return [...chaves].sort((a, b) => {
    const pa = pos.get(a), pb = pos.get(b);
    if (pa !== undefined || pb !== undefined) return (pa ?? 1e9) - (pb ?? 1e9);
    const [na, la] = sub(a), [nb, lb] = sub(b);
    return na !== nb ? (na < nb ? -1 : 1) : la - lb;
  });
}

/** "10/20/30/31": só os tamanhos com peças (antes OU depois), na ordem da grade. */
function tamanhosEmTexto(g: Record<string, number>, chaves: string[]): string {
  return chaves.map((k) => Number(g[k]) || 0).join("/");
}

const rotuloCardCor = (nome: string, cor: string | null) => (cor ? `${nome} · ${cor}` : nome);

/** O texto que o Salvar mostra ao dono (null = nada a avisar). `tamanhos` = a grade da loja (a ordem em que os tamanhos são lidos). */
export function textoAvisos(avisos: readonly AvisoSalvar[], tamanhos: readonly string[] = []): string | null {
  const grades = avisos.filter((a): a is Extract<AvisoSalvar, { tipo: "grade_refeita" }> => a.tipo === "grade_refeita");
  const dists = avisos.filter((a) => a.tipo === "distribuicao_refeita");
  const partes: string[] = [];
  if (grades.length > 0) {
    const itens = grades.map((a) => {
      const chaves = ordemTamanhos(
        [...new Set([...Object.keys(a.antes.grades ?? {}), ...Object.keys(a.depois.grades ?? {})])]
          .filter((k) => (Number(a.antes.grades?.[k]) || 0) > 0 || (Number(a.depois.grades?.[k]) || 0) > 0),
        tamanhos,
      );
      return `${rotuloCardCor(a.nome, a.cor)} (era ${tamanhosEmTexto(a.antes.grades ?? {}, chaves)}, agora ${tamanhosEmTexto(a.depois.grades ?? {}, chaves)})`;
    });
    partes.push(`Grade feita à mão no Planejamento refeita pela proporção: ${itens.join("; ")}`);
  }
  if (dists.length > 0) partes.push(`Distribuição por loja refeita: ${dists.map((a) => rotuloCardCor(a.nome, a.cor)).join("; ")}`);
  return partes.length > 0 ? partes.join(". ") : null;
}

/** Card que o banco NÃO gravou por estar travado (lançado / na Explosão / custo fechado): aviso NEUTRO, não erro — o plano dele volta a ser o do card. */
export function textoPulados(pulados: readonly PuladoSalvar[], nomeDe: (modeloId: string) => string): string | null {
  if (pulados.length === 0) return null;
  const itens = pulados.map((p) => {
    const rotulo = p.motivo === "lancado" || p.motivo === "enviado_cad" || p.motivo === "custo_fechado" ? ` (${rotuloTravado(p.motivo)})` : "";
    return `${nomeDe(p.modelo_id)}${rotulo}`;
  });
  return `Só leitura, não gravado no card: ${itens.join(", ")}. O plano ${pulados.length === 1 ? "dele volta" : "deles volta"} a ser o do card.`;
}

/** `grade_nao_fecha: vN total T soma S` com o NOME da cor: o banco diz só o número (vN = a N-ésima cor COM peças do Tecido 1 que foi no payload — a não
 *  usada o banco tira antes de numerar, e a cor só planejada nem vai) e não diz de que card. O chamador resolve: só quando o Salvar levou UM card. null = não deu para saber
 *  (cai no texto genérico do `mensagemBackend`). */
export function textoErroGradeNaoFecha(msg: string, cards: readonly CardSalvar[], arvore: PtArvore | null | undefined): string | null {
  const m = /^\s*grade_nao_fecha:\s*v(\d+)\s+total\s+(-?\d+)\s+soma\s+(-?\d+)/.exec(msg);
  if (!m || cards.length !== 1 || !arvore) return null;
  const n = Number(m[1]);
  for (const sub of arvore.subcolecoes)
    for (const ln of sub.linhas)
      for (const slot of ln.slots) {
        if (slot.id !== cards[0].slot_id) continue;
        const t1 = slot.materiais.find(ehTecido1);
        const cor = t1?.variantes.filter((v) => !!v.variante_tecido_id && !naoUsada(v))[n - 1]; // a cor planejada (sem variante real) não vai: não é numerada
        const nome = cor?.label ?? cor?.cor_nome ?? null;
        return nome ? textoGradeNaoFecha(nome, Number(m[2]), Number(m[3])) : null;
      }
  return null;
}
