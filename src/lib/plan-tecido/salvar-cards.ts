// Salvar ÚNICO do Plan. Tecido (frente E1, T9; desenho 5.2/5.3/9): o Salvar grava o plano E os cards mexidos numa chamada só
// (`salvar_plan_tecido_cards`, T4) — tudo ou nada. PURO (sem React, sem rede): monta o que vai ao banco por card, diz quem está TRAVADO
// (só leitura com o motivo) e escreve os textos dos avisos que o banco devolve (R8). Substitui `buildMateriaisAplicar`/
// `materiaisParaAplicar`/`auto-aplicar` (o "Aplicar ao modelo" e o auto-aplicar saíram: o Salvar já faz).
//
// O que o banco faz com o que sai daqui (contrato da T4, `_e1_card_gravar_do_plano`): cada card chega com pç por cor + proporção e SEM tamanhos
// (o banco destrincha pela conta única só se o pç ou a proporção mudaram); a cor DISTRIBUÍDA por loja leva `grades` (= Σ das lojas) e o banco só
// confere total = soma; cor do Tecido 1 com 0 pç SAI do card e as seguintes são renumeradas ("0 = x", sem exceção, só card interno).
import type { PtArvore, PtMaterial, PtSlot, PtVariante } from "./types";
import { atendimentoDoBloco, complementaReal, ehTecido1, igual } from "./atendimento";
import { varKey } from "./calc";
import { marcasDe } from "./engine";
import { comPc, estadoDaCorPt, mapaIgual, naoUsada, proporcaoMudouNaBase, tipoDoSlot } from "./grade-cor";
import { slotDaBase } from "./tamanho-tocado";
import { temDistribuicao } from "@/lib/distribuicao-produto";
import { sobraDaProporcao } from "@/lib/grade-proporcao";
import type { ItemSobra } from "@/lib/grade-sobra";
import { parseTamanho } from "@/lib/tamanho";
import { parseSobraNaoConfirmada, textoGradeNaoFecha, textoSobraNaoConfirmada } from "@/lib/erro-mensagem";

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
  /** SÓ cor do Tecido 1 (E1 delta da sobra §13.2): `true` = a sobra pela proporção desta cor foi CONFIRMADA no diálogo deste Salvar (o servidor grava quem/quando por `auth.uid()`); `false` = não confirmada
   *  (o servidor recusa `sobra_nao_confirmada` se a cor terminar com sobra — a rede de segurança do diálogo). Forro/Tecido 2 não levam a chave. As marcas `sobra_confirmada_*`/`grade_total_*` NUNCA vão no payload. */
  confirma_sobra?: boolean;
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

/**
 * O `_slots[i]` do RPC `plan_tecido_criar_cards` (UM lugar só: o "Criar cards" em lote e o "Criar vaga vazia" montam a MESMA forma). Debugger O-6: o servidor só HERDA a família (o mix reservado pela
 * vaga, decisão 9) se o `mix_id` VIER no payload — `_plan_tecido_criar_card_core` lê `_slot->>'mix_id'` —, e a tela nunca o mandava: o card nascia com `modelos.mix_id` NULL, fora da família que a vaga
 * já tinha (a vaga seguia "na família", o card não). Pré-existente ao Deploy A (o 61º já era assim). `materiais` = o `materiaisDoSlot` do lote (a vaga vazia vai sem materiais).
 */
export function slotParaCriarCard(
  slot: PtSlot, subcolecaoId: string | null,
  o: { materiais: MaterialSalvar[]; vazio?: boolean },
) {
  const vazio = o.vazio === true;
  return {
    nome: vazio ? null : slot.nome ?? null, ref: vazio ? null : slot.ref ?? null, slot_id: slot.id ?? null,
    linha_id: slot.linha_id ?? null, categoria_id: vazio ? null : slot.categoria_id ?? null,
    subcolecao_id: subcolecaoId,
    // a família (mix) reservada pela vaga: o card nasce nela (null = a vaga não tem família)
    mix_id: slot.mix_id ?? null,
    preco_venda: vazio ? null : slot.preco_venda ?? null,
    custo_terceirizados_previsto: 0, // inerte: a MO nasce por-serviço no Planejamento (modelo_servico_mo)
    custo_simulado: vazio ? {} : slot.custo_simulado ?? {},
    referencia_paths: vazio ? [] : slot.referencia_paths ?? [],
    materiais: o.materiais,
    // "Tamanho em" da vaga (P-119 A): o servidor usa primeiro o valor SALVO da vaga (o ensureSaved já gravou); este é o fallback validado.
    tamanho_tipo: slot.tamanho_tipo ?? null,
  };
}

/** O payload `materiais` de UM card (Salvar único e "Criar card" — a mesma conta). Só tecido e forro (a entretela nunca é do Plan. Tecido, P2 = A).
 *
 *  Tecido 1: a cor com peças vai com `grade_total` e SEM tamanhos (o banco destrincha). A cor NÃO USADA (0 pç ou "x") NÃO ENTRA NO CARD (P3 = B): vai com
 *  `grade_total: 0` e sem tamanhos — é o gesto que o banco lê como "0 = x" (a cor sai do card, as seguintes são renumeradas) e, de quebra, é o que o
 *  mantém ciente da cor que saiu para o forro que SÓ a atendia continuar ligado a ela (sem isso a ligação cairia e a reserva ligaria o forro "pela posição"
 *  a outra cor do Tecido 1 — T4, `v_t1_ids`). Cor planejada sem variante real não vai (nada a gravar).
 *  Forro/Tecido 2: a cor OCULTA não vai (o banco a ressuscitaria); a de 0 pç vai (é a amarração que a leva a 0).
 *  `sobraConfirmadas` (E1 delta da sobra): chaves `slotId|varKey` das cores cuja sobra pela proporção foi confirmada no diálogo — cada cor do Tecido 1 leva `confirma_sobra` true nelas e false nas demais. */
export function materiaisDoSlot(slot: PtSlot, ligado: boolean, sobraConfirmadas: ReadonlySet<string> = new Set()): MaterialSalvar[] {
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
          if (doT1) out.confirma_sobra = !naoUsadaT1 && !!slot.id && sobraConfirmadas.has(chaveSobra(slot.id, v)); // true só nas confirmadas no diálogo; as demais `false` (o servidor recusa sobra sem confirmar)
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
  sobraConfirmadas: ReadonlySet<string> = new Set(),
): CardSalvar[] {
  return vagasDoSalvar(arvore, tocados, travado).map((slot) => ({
    slot_id: slot.id as string,
    modelo_id: slot.modelo_id as string,
    proporcoes: slot.proporcoes && Object.keys(slot.proporcoes).length > 0 ? slot.proporcoes : null,
    confirmar: confirmados.has(slot.id as string),
    materiais: materiaisDoSlot(slot, ligado, sobraConfirmadas),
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

// ───────────────────────────────────────────── a SOBRA pela proporção (E1 delta §13) ─────────────────────────────────────────────
//
// A sobra NÃO é repartida: 74 em 1-2-3-3 = 8/16/24/24 (72), o total digitado (74) fica gravado e só vale CONFIRMADO no diálogo (`ConfirmarSobraDialog`), que vem ANTES do Salvar (e do "Criar card").
// Quem confirma o quê: vaga COM card pelo `_cards[].materiais[].variantes[].confirma_sobra` (o gravador do card audita); vaga SEM card pelo `_arvore` (`arvoreComConfirmacoes`); a vaga com card
// NUNCA confirma pelo `_arvore` (o servidor ignora). As marcas (`sobra_confirmada_*`, `grade_total_*`) são do servidor — `semMarcasDeSobra` as tira do payload.

/** A chave de uma cor do Tecido 1 de uma vaga/card nas confirmações e no diálogo (`ItemSobra.chave`): `slotId|varKey`. */
export const chaveSobra = (slotId: string, v: PtVariante): string => `${slotId}|${varKey(v)}`;

/** O Salvar (ou o "Criar card") parou ANTES de gravar para pedir a confirmação da sobra: as cores (`ItemSobra`) com sobra pela proporção sem confirmação. Não é erro — a tela abre o diálogo e, confirmado, repete
 *  com `confirma_sobra: true` nelas (mesmo padrão do `SobrescritaPendenteError`). */
export class SobraPendenteError extends Error {
  constructor(public readonly lista: ItemSobra[]) {
    super("sobra_pendente");
    this.name = "SobraPendenteError";
  }
}

export type CtxSobra = {
  /** a grade da loja (`tenant_config.tamanhos_grade`) */
  tamanhos: string[];
  /** o caminho da foto pela hierarquia modelo > croqui > desenho técnico > referência (`fotoPrincipal`): quem chama lê as 4 colunas CRUAS do card (vaga sem card: `{ fotos_referencia: slot.referencia_paths }`) */
  fotoDe: (slot: PtSlot) => string | null;
  /** `salvar` (padrão) = a cor está em "sobra" (vermelho: total digitado agora, sem marca válida) — e, na vaga COM card, também a cor com total que não se encaixa quando a proporção do card mudou em jsonb cru (o
   *  servidor refaz TODA linha do card pela conta nova nesse caso, mesmo com os mesmos pesos, e recusa a sobra sem confirmação). `criar` = o "Criar card": o card NOVO refaz a conta pelo servidor, então toda cor com
   *  sobra que não tem a confirmação VÁLIDA da vaga (a que o card herdaria) pergunta — inclusive a que hoje é "não se encaixa" (total = soma repartida, sem marca). `revalidar` = a rede de segurança depois do
   *  `sobra_nao_confirmada` do servidor: TODA cor tocada cujo total não se encaixa na proporção (vermelha, confirmada, "não se encaixa" ou "não fecha"), ignorando as confirmações já dadas. */
  modo?: "salvar" | "criar" | "revalidar";
  /** as vagas COM card que realmente vão ao banco neste Salvar (`vagasParaCards`); as outras com card não perguntam (o servidor nem as recebe). Ausente = sem esse filtro. */
  comCardQueVao?: ReadonlySet<string>;
  /** Cards LACRADOS (ids de modelo): a grade deles não muda, então a pergunta da sobra (que é sobre o total da grade) não vale para eles. Ausente = ninguém lacrado. */
  lacrados?: ReadonlySet<string>;
};

/** As cores do Tecido 1 que PRECISAM de confirmação para gravar (vagas `tocados`, com e sem card, não travadas): cada uma vira um `ItemSobra` (chave `slotId|varKey`) que o diálogo lista. Pula cor sem peças/oculta,
 *  cor DISTRIBUÍDA por loja (os tamanhos são a soma das lojas no maior resto: nunca vira sobra) e a já confirmada neste Salvar (`confirmadas`). Vaga COM card só entra com variante real (a planejada não vai ao card). */
export function sobraPendentes(
  arvore: PtArvore,
  base: PtArvore | null | undefined,
  tocados: ReadonlySet<string>,
  travado: (modeloId: string) => MotivoTravado | null,
  confirmadas: ReadonlySet<string>,
  ctx: CtxSobra,
): ItemSobra[] {
  const modo = ctx.modo ?? "salvar";
  const out: ItemSobra[] = [];
  for (const sub of arvore.subcolecoes)
    for (const ln of sub.linhas)
      for (const slot of ln.slots) {
        if (!slot.id || !tocados.has(slot.id)) continue;
        const comCard = !!slot.modelo_id;
        if (comCard && (travado(slot.modelo_id as string) || (ctx.comCardQueVao && !ctx.comCardQueVao.has(slot.id)))) continue;
        if (comCard && ctx.lacrados?.has(slot.modelo_id as string)) continue; // lacrado: a grade não muda, não há total a confirmar
        const t1 = (slot.materiais ?? []).find(ehTecido1);
        if (!t1) continue;
        const baseSlot = slotDaBase(base, slot);
        const propMudou = comCard && proporcaoMudouNaBase(baseSlot, slot);
        for (const v of t1.variantes) {
          if (naoUsada(v) || temDistribuicao(v.distribuicao)) continue;
          if (comCard && !v.variante_tecido_id) continue;
          const chave = chaveSobra(slot.id, v);
          if (modo !== "revalidar" && confirmadas.has(chave)) continue;
          const estado = estadoDaCorPt(v, slot, ctx.tamanhos, baseSlot);
          const total = Number(v.grade_total) || 0;
          const tipo = tipoDoSlot(slot);
          const sobra = sobraDaProporcao(total, slot.proporcoes, ctx.tamanhos, tipo);
          const pergunta =
            modo === "salvar" ? estado.tipo === "sobra" || (propMudou && sobra > 0)
            : modo === "criar" ? estado.tipo !== "confirmada" && sobra > 0
            : sobra > 0;
          if (!pergunta) continue;
          out.push({
            chave,
            fotoPath: ctx.fotoDe(slot),
            nome: slot.nome ?? slot.ref ?? "Modelo",
            sku: comCard ? (slot.ref ?? null) : null,
            cor: v.label ?? v.cor_nome ?? "cor",
            proporcoes: slot.proporcoes ?? {},
            tamanhos: ctx.tamanhos,
            tipo,
            total,
          });
        }
      }
  return out;
}

/** Aplica na árvore os TOTAIS editados no diálogo (chave `slotId|varKey` → total novo): cada um pela MESMA conta do campo pç (`comPc`: tamanhos pela conta nova, `grade_total` = o total digitado). Cor que não existe mais = ignorada. */
export function aplicarTotaisSobra(arvore: PtArvore, totais: Readonly<Record<string, number>>, tamanhos: string[]): PtArvore {
  if (Object.keys(totais).length === 0) return arvore;
  return {
    ...arvore,
    subcolecoes: arvore.subcolecoes.map((sub) => ({
      ...sub,
      linhas: sub.linhas.map((ln) => ({
        ...ln,
        slots: ln.slots.map((slot) => {
          if (!slot.id) return slot;
          let mudou = false;
          const materiais = slot.materiais.map((m) => {
            if (!ehTecido1(m)) return m;
            return {
              ...m,
              variantes: m.variantes.map((v) => {
                const novo = totais[chaveSobra(slot.id as string, v)];
                if (novo === undefined) return v;
                mudou = true;
                return comPc(v, novo, slot, tamanhos);
              }),
            };
          });
          return mudou ? { ...slot, materiais } : slot;
        }),
      })),
    })),
  };
}

/** O `_arvore` do Salvar com a confirmação da sobra nas cores do Tecido 1 das vagas SEM card (`confirma_sobra: true` nas chaves `slotId|varKey` de `sobraConfirmadas`). A vaga COM card NÃO é marcada aqui — ela confirma pelo
 *  `_cards` (o servidor ignora a chave no `_arvore` dela). Só para o PAYLOAD: nunca volta ao estado local. */
export function arvoreComConfirmacoes(arvore: PtArvore, sobraConfirmadas: ReadonlySet<string>): PtArvore {
  if (sobraConfirmadas.size === 0) return arvore;
  return {
    ...arvore,
    subcolecoes: arvore.subcolecoes.map((sub) => ({
      ...sub,
      linhas: sub.linhas.map((ln) => ({
        ...ln,
        slots: ln.slots.map((slot) => {
          if (slot.modelo_id || !slot.id) return slot;
          let mudou = false;
          const materiais = slot.materiais.map((m) => {
            if (!ehTecido1(m)) return m;
            return {
              ...m,
              variantes: m.variantes.map((v) => {
                if (!sobraConfirmadas.has(chaveSobra(slot.id as string, v))) return v;
                mudou = true;
                return { ...v, confirma_sobra: true } as PtVariante;
              }),
            };
          });
          return mudou ? { ...slot, materiais } : slot;
        }),
      })),
    })),
  };
}

/** Tira do payload as 4 colunas de MARCA (`sobra_confirmada_por/_em`, `grade_total_por/_em`) de toda variante: elas chegam pela árvore lida, mas são do servidor (grava por `auth.uid()`) e NUNCA vão ao banco. */
export function semMarcasDeSobra(arvore: PtArvore): PtArvore {
  const limpa = (v: PtVariante): PtVariante => {
    if (v.sobra_confirmada_por === undefined && v.sobra_confirmada_em === undefined && v.grade_total_por === undefined && v.grade_total_em === undefined) return v;
    const { sobra_confirmada_por: _a, sobra_confirmada_em: _b, grade_total_por: _c, grade_total_em: _d, ...resto } = v;
    return resto;
  };
  return {
    ...arvore,
    subcolecoes: arvore.subcolecoes.map((sub) => ({
      ...sub,
      linhas: sub.linhas.map((ln) => ({
        ...ln,
        slots: ln.slots.map((slot) => ({ ...slot, materiais: (slot.materiais ?? []).map((m) => ({ ...m, variantes: (m.variantes ?? []).map(limpa) })) })),
      })),
    })),
  };
}

/** Como o "Criar card(s)" terminou: `criou` (RPC feita), `aguardando_sobra` (parou no diálogo da sobra — a seleção FICA e o pedido segue guardado até Confirmar/Cancelar), `falhou` (Salvar prévio recusado por outro motivo). */
export type ResultadoCriarCards = "criou" | "aguardando_sobra" | "falhou";

/** O PASSO A PASSO do "Criar card(s)" com a pergunta da sobra (E1 delta §13.2), sem React: (1) garante o plano salvo (`garantirSalvo` = o Salvar único, que pode PARAR no diálogo da sobra — então
 *  `dialogoDaSobraAberto()` diz que a pergunta está na tela e o pedido espera: `aguardando_sobra`, nada se perde); (2) com o plano salvo, `sobrasDoCriar()` lista as cores do card NOVO que pedem confirmação (o servidor refaz a
 *  conta) — se há, abre o diálogo e espera; (3) sem pergunta, `criar()` (o RPC). Confirmar no diálogo repete o passo (já com as confirmações); Cancelar = quem chama solta o pedido, nada foi criado. `criar()` que
 *  lança propaga o erro (o chamador mostra o toast). */
export async function conduzirCriarCards(d: {
  garantirSalvo: () => Promise<boolean>;
  dialogoDaSobraAberto: () => boolean;
  sobrasDoCriar: () => ItemSobra[];
  abrirDialogo: (itens: ItemSobra[]) => void;
  criar: () => Promise<void>;
}): Promise<ResultadoCriarCards> {
  if (!(await d.garantirSalvo())) return d.dialogoDaSobraAberto() ? "aguardando_sobra" : "falhou";
  const sobras = d.sobrasDoCriar();
  if (sobras.length > 0) {
    d.abrirDialogo(sobras);
    return "aguardando_sobra";
  }
  await d.criar();
  return "criou";
}

/** TRAVA de execução única do "Criar card(s)" (fix round 2): se já há uma passada em andamento (a chamada `plan_tecido_criar_cards` ainda não voltou, ou o Salvar prévio está no ar), uma 2ª entrada — um 2º Confirmar do
 *  diálogo, por exemplo — SAI LOGO, sem efeito (`"ocupado"`): `_plan_tecido_criar_card_core` recusa vaga que já tem card (`vaga_ja_tem_card`, E1 revisão final) e desfaz o LOTE INTEIRO da chamada (tudo ou nada) — esta trava evita o erro e o lote perdido do clique duplo/2º Confirmar na MESMA aba (a corrida entre 2 abas quem barra é o banco). `trava` é um ref (`{ current }`) que sobrevive aos renders;
 *  é solto sempre ao fim da passada, mesmo com erro. A passada que PARA no diálogo da sobra (`aguardando_sobra`) também solta a trava — Confirmar entra de novo, de propósito. */
export async function criarCardsSeLivre<T>(trava: { current: boolean }, passada: () => Promise<T>): Promise<T | "ocupado"> {
  if (trava.current) return "ocupado";
  trava.current = true;
  try {
    return await passada();
  } finally {
    trava.current = false;
  }
}

/** Os ids de usuário das marcas (`sobra_confirmada_por`, `grade_total_por`) das cores do Tecido 1 da árvore — alimentam `useNomesUsuarios` (1 consulta para a tela toda: "Confirmado por …", "{nome}, esta cor está com total…"). */
export function idsDosAutoresDaSobra(arvore: PtArvore | null | undefined): string[] {
  const ids: string[] = [];
  for (const sub of arvore?.subcolecoes ?? [])
    for (const ln of sub.linhas)
      for (const slot of ln.slots)
        for (const m of slot.materiais ?? [])
          if (ehTecido1(m)) for (const v of m.variantes) ids.push(v.sobra_confirmada_por ?? "", v.grade_total_por ?? "");
  return ids.filter(Boolean);
}

/** Depois do Salvar: leva para `alvo` (a árvore local / a nova base) as MARCAS que o servidor devolveu na `servidor` (a árvore do plano já derivada). A marca só passa para a cor cujo total e tamanhos são IGUAIS aos do servidor
 *  (a pessoa pode ter seguido digitando durante o Salvar); a cor cuja linha difere perde a marca velha — nunca mostra "Confirmado por <outra pessoa> em <outra data>" para o total novo. Casa o slot por `id` e a cor por `varKey`. */
export function comMarcasDoServidor(alvo: PtArvore, servidor: PtArvore | null | undefined): PtArvore {
  if (!servidor) return alvo;
  const doServidor = new Map<string, PtSlot>();
  for (const sub of servidor.subcolecoes) for (const ln of sub.linhas) for (const sl of ln.slots) if (sl.id) doServidor.set(sl.id, sl);
  return {
    ...alvo,
    subcolecoes: alvo.subcolecoes.map((sub) => ({
      ...sub,
      linhas: sub.linhas.map((ln) => ({
        ...ln,
        slots: ln.slots.map((slot) => {
          const srv = slot.id ? doServidor.get(slot.id) : undefined;
          if (!srv) return slot;
          const t1srv = srv.materiais.find(ehTecido1);
          let mudou = false;
          const materiais = slot.materiais.map((m) => {
            if (!ehTecido1(m)) return m;
            return {
              ...m,
              variantes: m.variantes.map((v) => {
                const sv = t1srv?.variantes.find((x) => varKey(x) === varKey(v));
                const valida = !!sv && (Number(sv.grade_total) || 0) === (Number(v.grade_total) || 0) && mapaIgual(sv.grades, v.grades);
                const { sobra_confirmada_por: _a, sobra_confirmada_em: _b, grade_total_por: _c, grade_total_em: _d, ...resto } = v;
                const novo: PtVariante = { ...resto, ...(valida ? marcasDe(sv) : {}) };
                if (igual(novo, v)) return v;
                mudou = true;
                return novo;
              }),
            };
          });
          return mudou ? { ...slot, materiais } : slot;
        }),
      })),
    })),
  };
}

/** `sobra_nao_confirmada` (a rede de segurança — o diálogo vem antes) com o NOME do card/vaga e da cor: "<card>: A cor Azul tem 2 peça(s) que sobram pela proporção e precisa ser confirmada antes de salvar."
 *  Com `vaga <id>` o banco diz a vaga e a ordem da cor; sem ela (card) diz só vN = a N-ésima cor COM peças do Tecido 1 que foi no payload — só dá para saber quando o Salvar levou UM card (como `textoErroGradeNaoFecha`).
 *  null = não deu para saber (cai no texto genérico do `mensagemBackend`). */
export function textoErroSobraNaoConfirmada(msg: string, cards: readonly CardSalvar[], arvore: PtArvore | null | undefined): string | null {
  const p = parseSobraNaoConfirmada(msg);
  if (!p || !arvore) return null;
  const alvoId = p.vaga ?? (cards.length === 1 ? cards[0].slot_id : null);
  if (!alvoId) return null;
  for (const sub of arvore.subcolecoes)
    for (const ln of sub.linhas)
      for (const slot of ln.slots) {
        if (slot.id !== alvoId) continue;
        const t1 = slot.materiais.find(ehTecido1);
        const cores = t1?.variantes ?? [];
        // vaga: `vN` = a `ordem` da cor no plano; card: a N-ésima cor com peças que foi (a planejada sem variante real não vai)
        const cor = p.vaga ? (cores.find((v) => v.ordem === p.cor) ?? cores[p.cor - 1]) : cores.filter((v) => !!v.variante_tecido_id && !naoUsada(v))[p.cor - 1];
        const nomeCor = cor?.label ?? cor?.cor_nome ?? null;
        if (!nomeCor) return null;
        const quem = slot.nome ?? slot.ref ?? null;
        return `${quem ? `${quem}: ` : ""}${textoSobraNaoConfirmada(nomeCor, p.sobra)}`;
      }
  return null;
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
    // §13: o aviso vale também para as linhas que o sistema repartiu antes (a conta nova refaz a grade): "refeita pela proporção", sem "feita à mão". O D8 (Manual) usa o MESMO texto.
    partes.push(`Grade refeita pela proporção: ${itens.join("; ")}`);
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
