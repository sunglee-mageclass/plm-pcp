// @vitest-environment happy-dom
// E1 delta da SOBRA (§13) no PLAN. TECIDO (tarefa D6) — a sobra pela proporção NÃO é repartida: 74 em 1-2-3-3 = 8/16/24/24 (72), o total digitado (74) fica gravado, e só grava CONFIRMADO no diálogo.
//  - a conta e o ESTADO da cor (`estadoDaCorPt`: vermelho "Sobram X", cinza "Confirmado por …", âmbar "não se encaixa"), com a MARCA do servidor só quando a linha é igual à base;
//  - quem pergunta (`sobraPendentes`: vagas tocadas com e sem card, não travadas; "criar card" e a rede de segurança), o payload (`confirma_sobra` por cor; vaga SEM card pelo `_arvore`; marcas NUNCA no payload) e os textos;
//  - o card manda (O4): as 4 marcas do `modelo_grades` entram na cor da vaga com card;
//  - a tela (MaterialBlock): uma mensagem por cor, sem o aviso de "tamanhos somam" para a sobra.
// Funções puras + 1 render do MaterialBlock; o diálogo em si (`ConfirmarSobraDialog`) tem teste próprio.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GRADE_6 } from "../fixtures/grade-unica-casos";
import { comPc, comProporcao, estadoDaCorPt } from "@/lib/plan-tecido/grade-cor";
import { destrincharGrade, destrincharMaiorResto } from "@/lib/grade-proporcao";
import { slotDeModeloReal, comGradeDoPlano, type ModeloReal } from "@/lib/plan-tecido/engine";
import {
  aplicarTotaisSobra, arvoreComConfirmacoes, cardsParaSalvar, chaveSobra, comMarcasDoServidor, conduzirCriarCards, criarCardsSeLivre, idsDosAutoresDaSobra, materiaisDoSlot, semMarcasDeSobra, SobraPendenteError, sobraPendentes,
  textoErroSobraNaoConfirmada, type CardSalvar, type MotivoTravado,
} from "@/lib/plan-tecido/salvar-cards";
import type { Distribuicao } from "@/lib/distribuicao-produto";
import type { ItemSobra } from "@/lib/grade-sobra";
import { textoSobraNaoConfirmada } from "@/lib/erro-mensagem";
import type { PtArvore, PtMaterial, PtSlot, PtVariante } from "@/lib/plan-tecido/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// O MaterialBlock lê o cadastro por react-query: o mock devolve sempre "nada" (data: []), sem rede.
vi.mock("@/integrations/supabase/client", () => {
  const cadeia: any = new Proxy(function () {}, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => void) => res({ data: [], error: null }) : () => cadeia),
    apply: () => cadeia,
  });
  return { supabase: { from: () => cadeia, rpc: () => cadeia } };
});

const GRADE = GRADE_6;
/** 1-2-3-3-0-0 (Σ = 9): 74 = 8 × 9 + 2. */
const P1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
/** 2-4-6-6-0-0: os MESMOS pesos reduzidos de P1233, mas o jsonb gravado é OUTRO (o servidor compara cru). */
const P2466 = { "34|PPP": 2, "36|PP": 4, "38|P": 6, "40|M": 6, "42|G": 0, "44|GG": 0 };
const CTX = { proporcoes: P1233 as Record<string, number>, tamanho_tipo: "letra" as const };
const emOrdem = (g: Record<string, number>) => GRADE.map((t) => g[t]);

const MARCA = { sobra_confirmada_por: "u-ana", sobra_confirmada_em: "2026-12-15T15:30:00Z", grade_total_por: "u-ana", grade_total_em: "2026-12-15T15:29:00Z" };

const cor = (o: Partial<PtVariante> = {}): PtVariante => ({
  variante_tecido_id: "vt-azul", cor_id: "c-azul", cor_apelido_id: null, ordem: 1, multiplicador: 1, grades: {}, grade_total: 0, label: "Azul", cor_nome: "Azul", ...o,
});
const mat = (tipo: "tecido" | "forro", numero: number, variantes: PtVariante[]): PtMaterial =>
  ({ artigo_id: `art-${tipo}${numero}`, tipo, numero, consumo: 1.4, loss_percent: 5, ordem: 0, variantes }) as PtMaterial;
const slot = (variantes: PtVariante[], extra: Partial<PtSlot> = {}): PtSlot =>
  ({ id: "s1", modelo_id: "m1", nome: "VESTIDO X", ref: "VX001", proporcoes: P1233, tamanho_tipo: "letra", materiais: [mat("tecido", 1, variantes)], ...extra }) as PtSlot;
const arv = (...slots: PtSlot[]): PtArvore => ({ colecao_id: "c", subcolecoes: [{ subcolecao_id: null, ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots }] }] });
/** uma cor com sobra "de verdade" (a forma da conta nova), sem marca */
const comSobra = (total: number, o: Partial<PtVariante> = {}): PtVariante => comPc(cor(o), total, CTX, GRADE);
/** a mesma cor como o servidor a devolve DEPOIS de confirmada */
const confirmada = (total: number, o: Partial<PtVariante> = {}): PtVariante => ({ ...comSobra(total, o), ...MARCA });

const LIVRE = (): MotivoTravado | null => null;
const NADA = new Set<string>();
const CTX_SOBRA = { tamanhos: GRADE, fotoDe: (s: PtSlot) => (s.modelo_id ? "foto-do-card.jpg" : "foto-da-vaga.jpg") };

describe("pç 74 em 1-2-3-3: a conta e o estado da cor", () => {
  it("pç 74 em 1-2-3-3 → grades 8/16/24/24, grade_total 74, estado sobra 2", () => {
    const r = comPc(cor(), 74, CTX, GRADE);
    expect(emOrdem(r.grades)).toEqual([8, 16, 24, 24, 0, 0]);
    expect(r.grade_total).toBe(74); // o total DIGITADO fica (necessidade de tecido/pedido leem 74); os tamanhos somam 72
    expect(estadoDaCorPt(r, CTX, GRADE)).toEqual({ tipo: "sobra", sobra: 2 });
  });

  it("pç que se encaixa (72 = 8 × 9): sem sobra, sem estado; 0 pç e cor oculta: nada a dizer; grade da loja ainda vazia: nada a dizer", () => {
    expect(estadoDaCorPt(comPc(cor(), 72, CTX, GRADE), CTX, GRADE)).toEqual({ tipo: "ok" });
    expect(estadoDaCorPt(comPc(cor({ grade_total: 74 }), 0, CTX, GRADE), CTX, GRADE)).toEqual({ tipo: "ok" });
    expect(estadoDaCorPt(cor({ grade_total: 74, grades: { "34|PPP": 8 }, oculta: true }), CTX, GRADE)).toEqual({ tipo: "ok" });
    expect(estadoDaCorPt(comSobra(74), CTX, [])).toEqual({ tipo: "ok" });
  });

  it("cor carregada com marca → confirmada; mexida para 75 → sobra 3 pendente (a marca é do total 74, não do 75)", () => {
    const base = slot([confirmada(74)]);
    // carregada = igual à base → a confirmação do servidor vale
    expect(estadoDaCorPt(base.materiais[0].variantes[0], CTX, GRADE, base)).toEqual({ tipo: "confirmada", sobra: 2, por: "u-ana", em: "2026-12-15T15:30:00Z" });
    // 74 → 75: os MESMOS tamanhos 8/16/24/24, mas o servidor apaga a marca — a tela espelha (senão ficaria "confirmada" para o total novo)
    const mexida = comPc(base.materiais[0].variantes[0], 75, CTX, GRADE);
    expect(mexida.grades).toEqual(base.materiais[0].variantes[0].grades);
    expect(estadoDaCorPt(mexida, CTX, GRADE, base)).toEqual({ tipo: "sobra", sobra: 3 });
    // voltou para 74 = igual à base de novo: a marca volta a valer (o servidor mantém a linha como está)
    expect(estadoDaCorPt(comPc(mexida, 74, CTX, GRADE), CTX, GRADE, base).tipo).toBe("confirmada");
  });

  it("sem base (vaga nova, sem leitura) nunca é 'confirmada'; marca da base SEM `em` também não", () => {
    const c = confirmada(74);
    expect(estadoDaCorPt(c, CTX, GRADE).tipo).toBe("sobra");
    const semEm = slot([{ ...comSobra(74), sobra_confirmada_por: "u-ana", sobra_confirmada_em: null }]);
    expect(estadoDaCorPt(semEm.materiais[0].variantes[0], CTX, GRADE, semEm).tipo).toBe("sobra");
  });

  it("as linhas que o sistema já tinha repartido (74 = 8/16/25/25, Σ = total) = âmbar 'não se encaixa', com quem colocou o total", () => {
    const antiga = cor({ grade_total: 74, grades: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 }, grade_total_por: "u-bia" });
    const base = slot([antiga]);
    expect(estadoDaCorPt(antiga, CTX, GRADE, base)).toEqual({ tipo: "nao_encaixa", sobra: 2, por: "u-bia" });
    expect(estadoDaCorPt(antiga, CTX, GRADE)).toMatchObject({ tipo: "nao_encaixa", sobra: 2 }); // sem base também (não depende da marca)
  });

  it("a MARCA só vale com a proporção IGUAL em jsonb cru: 1-2-3-3 → 2-4-6-6 (mesmos pesos reduzidos) já não é 'confirmada' (o servidor refaz a conta e apaga a marca)", () => {
    const base = slot([confirmada(74)]);
    const v = base.materiais[0].variantes[0];
    expect(estadoDaCorPt(v, { proporcoes: P2466, tamanho_tipo: "letra" }, GRADE, base).tipo).toBe("sobra");
    expect(estadoDaCorPt(v, { proporcoes: { ...P1233 }, tamanho_tipo: "letra" }, GRADE, base).tipo).toBe("confirmada"); // mesma proporção, outro objeto
  });

  it("cor distribuída por loja: a soma das lojas fecha o pç (maior resto) e NUNCA vira sobra/confirmada/não encaixa", () => {
    const dist: Distribuicao = { A: { base: 6, pc: 40, grades: destrincharMaiorResto(40, P1233, GRADE, "letra"), manuais: [] }, B: { base: 4, pc: 34, grades: destrincharMaiorResto(34, P1233, GRADE, "letra"), manuais: [] } };
    const g: Record<string, number> = {};
    for (const l of Object.values(dist)) for (const [t, q] of Object.entries(l.grades)) g[t] = (g[t] ?? 0) + q;
    const d = cor({ grade_total: 74, grades: g, distribuicao: dist, ...MARCA });
    expect(Object.values(g).reduce((s, x) => s + x, 0)).toBe(74);
    expect(estadoDaCorPt(d, CTX, GRADE, slot([d]))).toEqual({ tipo: "ok" });
  });
});

describe("sobraPendentes — quem precisa de confirmação", () => {
  it("vaga com card e sem card, ignora travada e não tocada", () => {
    const comCard = slot([comSobra(74)], { id: "s-card", modelo_id: "m-card", nome: "COM CARD", ref: "CC1" });
    const semCard = slot([comSobra(76)], { id: "s-vaga", modelo_id: null, nome: "VAGA", ref: null, referencia_paths: ["ref.jpg"] });
    const travada = slot([comSobra(74)], { id: "s-trav", modelo_id: "m-trav", nome: "TRAVADA" });
    const naoTocada = slot([comSobra(74)], { id: "s-nt", modelo_id: "m-nt", nome: "NAO TOCADA" });
    const a = arv(comCard, semCard, travada, naoTocada);
    const travado = (m: string): MotivoTravado | null => (m === "m-trav" ? "enviado_cad" : null);
    const r = sobraPendentes(a, null, new Set(["s-card", "s-vaga", "s-trav"]), travado, NADA, CTX_SOBRA);
    expect(r.map((i) => i.chave)).toEqual([chaveSobra("s-card", comCard.materiais[0].variantes[0]), chaveSobra("s-vaga", semCard.materiais[0].variantes[0])]);
    expect(r[0]).toMatchObject({ nome: "COM CARD", sku: "CC1", cor: "Azul", total: 74, fotoPath: "foto-do-card.jpg", tipo: "letra" });
    expect(r[0].proporcoes).toEqual(P1233);
    expect(r[0].tamanhos).toEqual(GRADE);
    expect(r[1]).toMatchObject({ nome: "VAGA", sku: null, total: 76, fotoPath: "foto-da-vaga.jpg" }); // vaga sem card: SKU "—" e a referência da vaga
  });

  it("já confirmada neste Salvar não pergunta de novo; cor com marca VÁLIDA da base (confirmada) nunca pergunta", () => {
    const s = slot([comSobra(74)]);
    const chave = chaveSobra("s1", s.materiais[0].variantes[0]);
    expect(sobraPendentes(arv(s), null, new Set(["s1"]), LIVRE, new Set([chave]), CTX_SOBRA)).toEqual([]);
    const base = slot([confirmada(74)]);
    expect(sobraPendentes(arv(base), arv(base), new Set(["s1"]), LIVRE, NADA, CTX_SOBRA)).toEqual([]);
    // mexida para 75: a marca não vale → pergunta
    const mexida = slot([comPc(base.materiais[0].variantes[0], 75, CTX, GRADE)]);
    expect(sobraPendentes(arv(mexida), arv(base), new Set(["s1"]), LIVRE, NADA, CTX_SOBRA).map((i) => i.total)).toEqual([75]);
  });

  it("trocar a proporção da vaga → todas as cores com sobra ficam pendentes (a marca vale só para aquela proporção)", () => {
    const azul = confirmada(74);
    const verde = confirmada(75, { variante_tecido_id: "vt-verde", cor_id: "c-verde", label: "Verde", cor_nome: "Verde", ordem: 2 });
    const exata = comPc(cor({ variante_tecido_id: "vt-rosa", cor_id: "c-rosa", label: "Rosa", cor_nome: "Rosa", ordem: 3 }), 72, CTX, GRADE); // 72 = 8 × 9: sem sobra em 1-2-3-3
    const base = slot([azul, verde, exata]);
    // a pessoa troca a proporção para 1-1-1-1 (Σ 4): 74 → sobra 2, 75 → sobra 3, 72 → exata (18 × 4)
    const nova = { "34|PPP": 1, "36|PP": 1, "38|P": 1, "40|M": 1, "42|G": 0, "44|GG": 0 };
    const tocada = comProporcao(base, nova, GRADE);
    const r = sobraPendentes(arv(tocada), arv(base), new Set(["s1"]), LIVRE, NADA, CTX_SOBRA);
    expect(r.map((i) => [i.cor, i.total])).toEqual([["Azul", 74], ["Verde", 75]]);
    expect(r.every((i) => JSON.stringify(i.proporcoes) === JSON.stringify(nova))).toBe(true);
  });

  it("cor distribuída por loja, cor não usada/oculta e forro nunca são pendentes", () => {
    const dist: Distribuicao = { A: { base: 1, pc: 74, grades: destrincharMaiorResto(74, P1233, GRADE, "letra"), manuais: [] } };
    const distribuida = cor({ grade_total: 74, grades: destrincharMaiorResto(74, P1233, GRADE, "letra"), distribuicao: dist });
    const zerada = cor({ variante_tecido_id: "vt-z", cor_id: "c-z", ordem: 2, grade_total: 0, grades: {} });
    const oculta = { ...comSobra(74, { variante_tecido_id: "vt-o", cor_id: "c-o", ordem: 3 }), oculta: true };
    const forro = mat("forro", 1, [comSobra(74, { variante_tecido_id: "vt-f", cor_id: "c-f" })]);
    const s = slot([distribuida, zerada, oculta]);
    s.materiais.push(forro);
    expect(sobraPendentes(arv(s), null, new Set(["s1"]), LIVRE, NADA, CTX_SOBRA)).toEqual([]);
  });

  it("vaga com card só pergunta pelas cores que vão ao card (variante real) e só se ela VAI ao banco (`comCardQueVao`); a vaga sem card pergunta por qualquer cor", () => {
    const planejada = comSobra(74, { variante_tecido_id: null, cor_id: "c-plan", label: "Planejada" });
    const comCard = slot([planejada], { id: "sc", modelo_id: "mc" });
    const semCard = slot([planejada], { id: "sv", modelo_id: null });
    const r = sobraPendentes(arv(comCard, semCard), null, new Set(["sc", "sv"]), LIVRE, NADA, CTX_SOBRA);
    expect(r.map((i) => i.chave.split("|")[0])).toEqual(["sv"]);
    const real = slot([comSobra(74)], { id: "sc2", modelo_id: "mc2" });
    expect(sobraPendentes(arv(real), null, new Set(["sc2"]), LIVRE, NADA, { ...CTX_SOBRA, comCardQueVao: new Set<string>() })).toEqual([]);
    expect(sobraPendentes(arv(real), null, new Set(["sc2"]), LIVRE, NADA, { ...CTX_SOBRA, comCardQueVao: new Set(["sc2"]) })).toHaveLength(1);
  });

  it("'criar card': a vaga cujo total não se encaixa pergunta MESMO sendo 'não se encaixa' (total = soma repartida); a com confirmação válida (a que o card herda) não", () => {
    const antiga = cor({ grade_total: 74, grades: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 } });
    const v1 = slot([antiga], { id: "v1", modelo_id: null });
    const baseConf = slot([confirmada(76)], { id: "v2", modelo_id: null });
    const a = arv(v1, baseConf);
    const criar = { ...CTX_SOBRA, modo: "criar" as const };
    expect(sobraPendentes(a, a, new Set(["v1", "v2"]), LIVRE, NADA, criar).map((i) => i.chave.split("|")[0])).toEqual(["v1"]);
    // no Salvar comum a de total = soma não pergunta (a linha não mudou: o servidor a mantém como está)
    expect(sobraPendentes(a, a, new Set(["v1", "v2"]), LIVRE, NADA, CTX_SOBRA)).toEqual([]);
  });

  it("rede de segurança (`revalidar`): toda cor tocada cujo total não se encaixa — vermelha, 'confirmada' OU 'não se encaixa' (linha repartida) — ignorando as confirmações já dadas", () => {
    const antiga = cor({ variante_tecido_id: "vt-r", cor_id: "c-r", label: "Rosa", ordem: 3, grade_total: 74, grades: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 } });
    const base = slot([confirmada(74), comSobra(75, { variante_tecido_id: "vt-v", cor_id: "c-v", label: "Verde", ordem: 2 }), antiga, comPc(cor({ variante_tecido_id: "vt-e", cor_id: "c-e", label: "Exata", ordem: 4 }), 72, CTX, GRADE)]);
    const a = arv(base);
    const chaves = new Set(base.materiais[0].variantes.map((v) => chaveSobra("s1", v)));
    const r = sobraPendentes(a, a, new Set(["s1"]), LIVRE, chaves, { ...CTX_SOBRA, modo: "revalidar" });
    expect(r.map((i) => i.cor)).toEqual(["Azul", "Verde", "Rosa"]); // a "Exata" (72 = 8 × 9) não tem sobra: fora
  });

  it("proporção do card MUDOU em jsonb cru com os MESMOS pesos (ex.: entrou a chave 42|G: 0): `comProporcao` não refaz nada, mas o servidor refaz toda linha do card — a linha repartida (74 = 8/16/25/25) já pergunta ANTES", () => {
    const antiga = cor({ grade_total: 74, grades: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 } });
    const { "42|G": _g, ...semChave } = P1233;
    const base = slot([antiga], { proporcoes: semChave });
    const mesmosPesosOutroJson = comProporcao(base, { ...semChave, "42|G": 0 }, GRADE);
    expect(mesmosPesosOutroJson.materiais[0].variantes[0].grades).toEqual(antiga.grades); // a tela não refez (os pesos são os mesmos)…
    const r = sobraPendentes(arv(mesmosPesosOutroJson), arv(base), new Set(["s1"]), LIVRE, NADA, CTX_SOBRA);
    expect(r.map((i) => [i.cor, i.total])).toEqual([["Azul", 74]]); // …e o servidor refaria a conta: sobra 2 sem confirmação
    // a mesma linha com a proporção IGUAL à da base não pergunta (o servidor a mantém como está)
    expect(sobraPendentes(arv(base), arv(base), new Set(["s1"]), LIVRE, NADA, CTX_SOBRA)).toEqual([]);
    // vaga SEM card não tem essa regra (o `_arvore` leva os tamanhos como estão)
    const semCard = slot([antiga], { id: "sv", modelo_id: null, proporcoes: semChave });
    const semCardMudou = { ...semCard, proporcoes: { ...semChave, "42|G": 0 } };
    expect(sobraPendentes(arv(semCardMudou), arv(semCard), new Set(["sv"]), LIVRE, NADA, CTX_SOBRA)).toEqual([]);
  });

  it("SobraPendenteError leva a lista", () => {
    const e = new SobraPendenteError([]);
    expect(e).toBeInstanceOf(Error);
    expect(e.lista).toEqual([]);
  });
});

describe("o payload: confirma_sobra e as marcas", () => {
  const dois = () => slot([comSobra(74), comSobra(50, { variante_tecido_id: "vt-verde", cor_id: "c-verde", label: "Verde", cor_nome: "Verde", ordem: 2 })]);

  it("payload: confirma_sobra true nas confirmadas, false nas outras do Tecido 1; forro sem a chave", () => {
    const s = dois();
    s.materiais.push(mat("forro", 1, [cor({ variante_tecido_id: "vt-forro", cor_id: "c-f", label: "Forro", grade_total: 30 })]));
    const confirmadas = new Set([chaveSobra("s1", s.materiais[0].variantes[0])]);
    const [c] = cardsParaSalvar(arv(s), new Set(["s1"]), LIVRE, false, NADA, confirmadas);
    const t1 = c.materiais.find((m) => m.tipo === "tecido")!;
    expect(t1.variantes.map((v) => [v.variante_tecido_id, v.confirma_sobra])).toEqual([["vt-azul", true], ["vt-verde", false]]);
    const forro = c.materiais.find((m) => m.tipo === "forro")!;
    expect(forro.variantes.every((v) => !("confirma_sobra" in v))).toBe(true);
    // sem o argumento (chamador antigo) = false em toda cor do Tecido 1
    const [sem] = cardsParaSalvar(arv(dois()), new Set(["s1"]), LIVRE, false, NADA);
    expect(sem.materiais[0].variantes.map((v) => v.confirma_sobra)).toEqual([false, false]);
  });

  it("a cor NÃO USADA do Tecido 1 vai com pç 0 e confirma_sobra false (nunca true)", () => {
    const s = slot([comSobra(74), cor({ variante_tecido_id: "vt-z", cor_id: "c-z", ordem: 2, grade_total: 0, grades: {} })]);
    const confirmadas = new Set([chaveSobra("s1", s.materiais[0].variantes[0]), chaveSobra("s1", s.materiais[0].variantes[1])]);
    const mats = materiaisDoSlot(s, false, confirmadas);
    expect(mats[0].variantes.map((v) => [v.grade_total, v.confirma_sobra])).toEqual([[74, true], [0, false]]);
  });

  it("o payload nunca leva as 4 marcas nem tamanhos (o banco destrincha) — as marcas do servidor ficam só na tela", () => {
    const s = slot([confirmada(74)]);
    const [c] = cardsParaSalvar(arv(s), new Set(["s1"]), LIVRE, false, NADA, NADA);
    const v = c.materiais[0].variantes[0];
    for (const k of ["sobra_confirmada_por", "sobra_confirmada_em", "grade_total_por", "grade_total_em", "grades"]) expect(k in v, k).toBe(false);
    const limpa = semMarcasDeSobra(arv(s));
    const lv = limpa.subcolecoes[0].linhas[0].slots[0].materiais[0].variantes[0];
    for (const k of ["sobra_confirmada_por", "sobra_confirmada_em", "grade_total_por", "grade_total_em"]) expect(k in lv, k).toBe(false);
    expect(lv).toMatchObject({ variante_tecido_id: "vt-azul", grade_total: 74 }); // o resto da cor segue
  });

  it("arvoreComConfirmacoes só nas vagas sem card (a vaga com card confirma pelo `_cards`)", () => {
    const comCard = slot([comSobra(74)], { id: "s-card", modelo_id: "m-card" });
    const semCard = slot([comSobra(74)], { id: "s-vaga", modelo_id: null });
    const confirmadas = new Set([chaveSobra("s-card", comCard.materiais[0].variantes[0]), chaveSobra("s-vaga", semCard.materiais[0].variantes[0])]);
    const a = arvoreComConfirmacoes(arv(comCard, semCard), confirmadas);
    const [c, v] = a.subcolecoes[0].linhas[0].slots;
    expect(c.materiais[0].variantes[0]).not.toHaveProperty("confirma_sobra");
    expect((v.materiais[0].variantes[0] as any).confirma_sobra).toBe(true);
    // não muta a entrada, e sem confirmações devolve a MESMA árvore
    expect(arv(semCard).subcolecoes[0].linhas[0].slots[0].materiais[0].variantes[0]).not.toHaveProperty("confirma_sobra");
    const a0 = arv(semCard);
    expect(arvoreComConfirmacoes(a0, NADA)).toBe(a0);
  });

  it("aplicarTotaisSobra: o total editado no diálogo passa pela MESMA conta do campo pç (74 → 72 = sem sobra; 74 → 75 = sobra 3)", () => {
    const s = slot([comSobra(74)]);
    const chave = chaveSobra("s1", s.materiais[0].variantes[0]);
    const [r72] = aplicarTotaisSobra(arv(s), { [chave]: 72 }, GRADE).subcolecoes[0].linhas[0].slots[0].materiais[0].variantes;
    expect(r72.grade_total).toBe(72);
    expect(emOrdem(r72.grades)).toEqual([8, 16, 24, 24, 0, 0]);
    expect(estadoDaCorPt(r72, CTX, GRADE).tipo).toBe("ok");
    const [r75] = aplicarTotaisSobra(arv(s), { [chave]: 75 }, GRADE).subcolecoes[0].linhas[0].slots[0].materiais[0].variantes;
    expect(estadoDaCorPt(r75, CTX, GRADE)).toEqual({ tipo: "sobra", sobra: 3 });
    const a = arv(s);
    expect(aplicarTotaisSobra(a, {}, GRADE)).toBe(a);
  });

  it("textoErroSobraNaoConfirmada: com `vaga` acha o card/vaga e a cor pela ordem; sem `vaga` só com UM card (a N-ésima cor com peças)", () => {
    const s = slot([comSobra(74), comSobra(50, { variante_tecido_id: "vt-verde", cor_id: "c-verde", label: "Verde", cor_nome: "Verde", ordem: 2 })], { id: "11111111-1111-1111-1111-111111111111", nome: "VESTIDO X" });
    const a = arv(s);
    const vaga = "sobra_nao_confirmada: vaga 11111111-1111-1111-1111-111111111111 v2 total 50 sobra 5";
    expect(textoErroSobraNaoConfirmada(vaga, [], a)).toBe(`VESTIDO X: ${textoSobraNaoConfirmada("Verde", 5)}`);
    const card = { slot_id: s.id, modelo_id: "m1", proporcoes: P1233, confirmar: false, materiais: [] } as unknown as CardSalvar;
    expect(textoErroSobraNaoConfirmada("sobra_nao_confirmada: v1 total 74 sobra 2", [card], a)).toBe(`VESTIDO X: ${textoSobraNaoConfirmada("Azul", 2)}`);
    expect(textoErroSobraNaoConfirmada("sobra_nao_confirmada: v1 total 74 sobra 2", [card, card], a)).toBeNull(); // 2 cards: não dá para saber de qual
    expect(textoErroSobraNaoConfirmada("grade_nao_fecha: v1 total 74 soma 72", [card], a)).toBeNull(); // outro erro
    expect(textoErroSobraNaoConfirmada(vaga, [], null)).toBeNull();
  });
});

describe("as marcas do servidor entram e saem da árvore", () => {
  it("o CARD manda (O4): as 4 marcas do `modelo_grades` entram na cor da vaga com card — mesmo que a cópia dela no plano esteja sem marca", () => {
    const mr: ModeloReal = {
      id: "m1", ref: "VX001", nome: "VESTIDO X", subcolecao: null, subcolecao_id: null, linha_id: null, categoria_id: null, proporcoes: P1233, tamanho_tipo: "letra",
      materiais: [{ tipo: "tecido", numero: 1, artigo_id: "art", consumo: 1, loss_percent: 0, variantes: [{ variante_tecido_id: "vt-azul", ordem: 1, multiplicador: 1, cor_nome: "Azul", label: "Azul", cor_id: "c-azul", cor_apelido_id: null }] }],
      grade: { 1: { grades: destrincharGrade(74, P1233, GRADE, "letra"), grade_total: 74, ...MARCA } },
    };
    const v = slotDeModeloReal(mr, 0).materiais[0].variantes[0];
    expect(v).toMatchObject({ grade_total: 74, ...MARCA });
    // sem marca no card = a variante nem ganha as chaves (a árvore não muda por causa disso)
    const sem = slotDeModeloReal({ ...mr, grade: { 1: { grades: destrincharGrade(72, P1233, GRADE, "letra"), grade_total: 72 } } }, 0).materiais[0].variantes[0];
    for (const k of Object.keys(MARCA)) expect(k in sem, k).toBe(false);
  });

  it("`comGradeDoPlano`: quando o card ainda não tem grade e o plano tem, a cor leva as marcas do plano junto", () => {
    const vivos: PtMaterial[] = [mat("tecido", 1, [cor()])];
    const salvos: PtMaterial[] = [mat("tecido", 1, [confirmada(74)])];
    const r = comGradeDoPlano(vivos, salvos);
    expect(r[0].variantes[0]).toMatchObject({ grade_total: 74, ...MARCA });
  });

  it("depois do Salvar: as marcas que o servidor devolveu entram na árvore local — só na cor cuja linha é igual (a que seguiu mudando perde a marca velha)", () => {
    const servidor = arv(slot([{ ...confirmada(74), grade_total_por: "u-eu" }, confirmada(80, { variante_tecido_id: "vt-verde", cor_id: "c-verde", label: "Verde", ordem: 2 })]));
    // local: o azul está como o servidor gravou (sem marca na tela); o verde continuou sendo digitado (90) e ainda carrega a marca de OUTRA pessoa
    const local = arv(slot([comSobra(74), { ...comSobra(90, { variante_tecido_id: "vt-verde", cor_id: "c-verde", label: "Verde", ordem: 2 }), ...MARCA, sobra_confirmada_por: "u-outra" }]));
    const r = comMarcasDoServidor(local, servidor).subcolecoes[0].linhas[0].slots[0].materiais[0].variantes;
    expect(r[0]).toMatchObject({ grade_total: 74, sobra_confirmada_por: "u-ana", grade_total_por: "u-eu" });
    for (const k of Object.keys(MARCA)) expect(k in r[1], `verde ${k}`).toBe(false);
    // sem árvore do servidor: devolve a MESMA
    expect(comMarcasDoServidor(local, null)).toBe(local);
  });

  it("logo depois do Salvar a cor confirmada NÃO pisca vermelha: a base ganha as marcas que o servidor devolveu (a cópia do plano espelha as do CARD, `_e1_plano_derivar`) e o estado vira 'confirmada' com quem/quando", () => {
    // antes do Salvar: a cor digitada (74, sem marca); o servidor devolve a árvore já derivada com a confirmação
    const local = slot([comSobra(74)]);
    const servidor = arv(slot([confirmada(74)]));
    const novaBase = comMarcasDoServidor(arv(local), servidor).subcolecoes[0].linhas[0].slots[0];
    const v = comMarcasDoServidor(arv(local), servidor).subcolecoes[0].linhas[0].slots[0].materiais[0].variantes[0];
    expect(estadoDaCorPt(v, CTX, GRADE, novaBase)).toEqual({ tipo: "confirmada", sobra: 2, por: "u-ana", em: "2026-12-15T15:30:00Z" });
    // sem as marcas devolvidas (a base velha) seguiria vermelha — é o que o overlay evita
    expect(estadoDaCorPt(v, CTX, GRADE, local).tipo).toBe("sobra");
  });

  it("idsDosAutoresDaSobra: os `*_por` do Tecido 1 da árvore, sem vazios (alimentam o `useNomesUsuarios` — 1 consulta só)", () => {
    const a = arv(slot([confirmada(74), cor({ variante_tecido_id: "vt-z", cor_id: "c-z", ordem: 2, grade_total_por: "u-bia" })]), slot([comSobra(10)], { id: "s2" }));
    expect(idsDosAutoresDaSobra(a).sort()).toEqual(["u-ana", "u-ana", "u-bia"]);
    expect(idsDosAutoresDaSobra(null)).toEqual([]);
  });
});

// ─────────────────────────────────────────── MaterialBlock (render) ───────────────────────────────────────────
async function montarBloco(material: PtMaterial, extra: Record<string, unknown> = {}) {
  const { MaterialBlock } = await import("@/components/plan-tecido/MaterialBlock");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(MaterialBlock, {
      material, onChange: () => {}, onRemove: () => {}, grade: { proporcoes: P1233, tamanho_tipo: "letra", tamanhos: GRADE }, ...extra,
    } as any)));
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return { container, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}
const t1 = (vs: PtVariante[]): PtMaterial => mat("tecido", 1, vs);
const nomes: Record<string, string> = { "u-ana": "Ana Paula" };
const ui = (base: PtSlot | null) => ({ baseSlot: base, nomeDe: (id: string | null | undefined) => (id ? (nomes[id] ?? null) : null), fmtData: (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` });

describe("MaterialBlock — uma mensagem por cor (§13.3)", () => {
  it("74 digitado agora: vermelho 'Sobram 2 peças pela proporção nesse total' (ícone junto do pç + texto abaixo da lista) e SEM o aviso 'os tamanhos somam'", async () => {
    const b = await montarBloco(t1([comSobra(74)]), { estadoUi: ui(null) });
    const sinal = b.container.querySelector("button[data-estado-grade='sobra']")!;
    expect(sinal).not.toBeNull();
    expect(sinal.className).toMatch(/destructive/);
    expect(sinal.getAttribute("aria-label")).toBe("Sobram 2 peças pela proporção nesse total");
    const linha = [...b.container.querySelectorAll("p[data-estado-grade='sobra']")];
    expect(linha).toHaveLength(1);
    expect(linha[0].textContent).toBe("Azul: Sobram 2 peças pela proporção nesse total");
    expect(b.container.textContent).not.toMatch(/tamanhos somam/);
    b.unmount();
  });

  it("carregada confirmada: cinza 'Confirmado por Ana Paula em 15/12/2026 · sobram 2'; sem nome conhecido cai em 'Confirmado em …'", async () => {
    const base = slot([confirmada(74)]);
    const b = await montarBloco(base.materiais[0], { estadoUi: ui(base) });
    const linha = b.container.querySelector("p[data-estado-grade='confirmada']")!;
    expect(linha.className).toMatch(/muted-foreground/);
    expect(linha.textContent).toBe("Azul: Confirmado por Ana Paula em 15/12/2026 · sobram 2");
    expect(b.container.textContent).not.toMatch(/tamanhos somam/);
    b.unmount();
    const semNome = await montarBloco(base.materiais[0], { estadoUi: { ...ui(base), nomeDe: () => null } });
    expect(semNome.container.querySelector("p[data-estado-grade='confirmada']")!.textContent).toBe("Azul: Confirmado em 15/12/2026 · sobram 2");
    semNome.unmount();
  });

  it("a mesma cor mexida (75) deixa de estar confirmada: vermelho 'Sobram 3'", async () => {
    const base = slot([confirmada(74)]);
    const mexida = comPc(base.materiais[0].variantes[0], 75, CTX, GRADE);
    const b = await montarBloco(t1([mexida]), { estadoUi: ui(base) });
    expect(b.container.querySelector("p[data-estado-grade='sobra']")!.textContent).toBe("Azul: Sobram 3 peças pela proporção nesse total");
    expect(b.container.querySelector("p[data-estado-grade='confirmada']")).toBeNull();
    b.unmount();
  });

  it("total que não se encaixa (linha repartida pelo sistema): âmbar com o nome de quem colocou o total; total = soma não acende 'tamanhos somam'", async () => {
    const antiga = cor({ grade_total: 74, grades: { "34|PPP": 8, "36|PP": 16, "38|P": 25, "40|M": 25, "42|G": 0, "44|GG": 0 }, grade_total_por: "u-ana" });
    const b = await montarBloco(t1([antiga]), { estadoUi: ui(slot([antiga])) });
    const linha = b.container.querySelector("p[data-estado-grade='nao_encaixa']")!;
    expect(linha.className).toMatch(/amber/);
    expect(linha.textContent).toBe("Azul: Ana Paula, esta cor está com total que não se encaixa na proporção, sobrando 2 peças.");
    expect(b.container.textContent).not.toMatch(/tamanhos somam/);
    b.unmount();
  });

  it("total ≠ soma que NÃO é a forma da sobra (grade à mão) segue 'não fecha': o aviso 'os tamanhos somam' de sempre e nenhuma mensagem de sobra", async () => {
    const aMao = cor({ grade_total: 74, grades: { "34|PPP": 10, "36|PP": 10, "38|P": 20, "40|M": 20, "42|G": 0, "44|GG": 0 } }); // Σ 60
    const b = await montarBloco(t1([aMao]), { estadoUi: ui(null) });
    expect(b.container.textContent).toMatch(/74 pç, mas os tamanhos somam 60/);
    expect(b.container.querySelector("[data-estado-grade]")).toBeNull();
    b.unmount();
  });

  it("o forro nunca mostra estado de sobra (só o Tecido 1 tem grade própria)", async () => {
    const forro: PtMaterial = { ...t1([comSobra(74)]), tipo: "forro" };
    const b = await montarBloco(forro, { estadoUi: ui(null) });
    expect(b.container.querySelector("[data-estado-grade]")).toBeNull();
    b.unmount();
  });
});

// ─────────────────────────────────────────── "Criar card(s)" com a pergunta da sobra (I1) ───────────────────────────────────────────
describe("conduzirCriarCards — o pedido de criação não se perde no diálogo da sobra", () => {
  /** Uma "tela" mínima que replica o que o Sheet faz: guarda o pedido ANTES do Salvar, o Salvar sem confirmação PARA no diálogo (origem "criar" se há pedido), Confirmar repete o passo, Cancelar solta o pedido. */
  function tela(opts: { editada: boolean }) {
    const t = {
      salvo: !opts.editada, // `dirty` = a vaga editada ainda não foi salva
      confirmadas: new Set<string>(),
      selecao: new Set(["v1"]),
      pedido: null as { elegiveis: string[] } | null,
      dialogo: null as { itens: ItemSobra[]; origem: "salvar" | "criar" } | null,
      salvamentos: 0,
      criados: [] as string[][],
    };
    const itensDaVaga = (): ItemSobra[] => {
      const s = slot([comSobra(74)], { id: "v1", modelo_id: null });
      return sobraPendentes(arv(s), null, new Set(["v1"]), LIVRE, t.confirmadas, CTX_SOBRA);
    };
    const garantirSalvo = async (): Promise<boolean> => {
      if (t.salvo) return true;
      const pend = itensDaVaga();
      if (pend.length > 0) { t.dialogo = { itens: pend, origem: t.pedido ? "criar" : "salvar" }; return false; }
      t.salvamentos++;
      t.salvo = true;
      return true;
    };
    const executar = async (elegiveis: string[]) => {
      t.pedido = { elegiveis };
      let r = "falhou";
      try {
        r = await conduzirCriarCards({
          garantirSalvo,
          dialogoDaSobraAberto: () => t.dialogo?.origem === "criar",
          sobrasDoCriar: () => [], // com o plano salvo e as cores confirmadas não há mais o que perguntar
          abrirDialogo: (itens) => { t.dialogo = { itens, origem: "criar" }; },
          criar: async () => { t.criados.push(elegiveis); },
        });
      } finally {
        if (r !== "aguardando_sobra") { t.pedido = null; t.selecao = new Set(); }
      }
      return r;
    };
    const confirmar = async () => {
      const origem = t.dialogo?.origem;
      for (const i of t.dialogo?.itens ?? []) t.confirmadas.add(i.chave);
      t.dialogo = null;
      return origem === "criar" && t.pedido ? executar(t.pedido.elegiveis) : "salvou";
    };
    const cancelar = () => { if (t.dialogo?.origem === "criar") t.pedido = null; t.dialogo = null; };
    return { t, executar, confirmar, cancelar };
  }

  it("Criar cards com vaga EDITADA que tem sobra → o Salvar prévio para no diálogo (origem 'criar'), a seleção fica, nada é criado ainda", async () => {
    const x = tela({ editada: true });
    expect(await x.executar(["v1"])).toBe("aguardando_sobra");
    expect(x.t.dialogo?.origem).toBe("criar");
    expect(x.t.dialogo?.itens).toHaveLength(1);
    expect(x.t.selecao.has("v1")).toBe(true);
    expect(x.t.pedido).toEqual({ elegiveis: ["v1"] });
    expect(x.t.criados).toEqual([]);
    expect(x.t.salvamentos).toBe(0);
  });

  it("…Confirmar → salva E cria os cards selecionados (antes: só salvava e o pedido sumia); o pedido e a seleção são soltos no fim", async () => {
    const x = tela({ editada: true });
    await x.executar(["v1"]);
    expect(await x.confirmar()).toBe("criou");
    expect(x.t.salvamentos).toBe(1);
    expect(x.t.criados).toEqual([["v1"]]);
    expect(x.t.pedido).toBeNull();
    expect(x.t.selecao.size).toBe(0);
    expect(x.t.dialogo).toBeNull();
  });

  it("…Cancelar → nada é salvo nem criado, o pedido é solto e a seleção MANTIDA (a pessoa pode tentar de novo)", async () => {
    const x = tela({ editada: true });
    await x.executar(["v1"]);
    x.cancelar();
    expect(x.t.dialogo).toBeNull();
    expect(x.t.pedido).toBeNull();
    expect(x.t.salvamentos).toBe(0);
    expect(x.t.criados).toEqual([]);
    expect(x.t.selecao.has("v1")).toBe(true);
    expect(await x.executar(["v1"])).toBe("aguardando_sobra"); // tentar de novo recomeça do zero (e pergunta de novo)
  });

  it("plano já salvo e sem pergunta pendente: cria direto; Salvar prévio que falha por OUTRO motivo (nenhum diálogo) = 'falhou' (a seleção é solta, como sempre)", async () => {
    const ok = tela({ editada: false });
    expect(await ok.executar(["v1"])).toBe("criou");
    expect(ok.t.criados).toEqual([["v1"]]);
    const falha = await conduzirCriarCards({
      garantirSalvo: async () => false, dialogoDaSobraAberto: () => false, sobrasDoCriar: () => [], abrirDialogo: () => {}, criar: async () => { throw new Error("não devia criar"); },
    });
    expect(falha).toBe("falhou");
  });

  it("plano salvo mas o card NOVO ainda pede confirmação (linha 'não se encaixa'): abre o diálogo como 'criar' e espera; `criar` que lança propaga o erro", async () => {
    let aberto: ItemSobra[] | null = null;
    const r = await conduzirCriarCards({
      garantirSalvo: async () => true, dialogoDaSobraAberto: () => false, sobrasDoCriar: () => [{ chave: "a|b" } as ItemSobra], abrirDialogo: (i) => { aberto = i; }, criar: async () => { throw new Error("não devia criar"); },
    });
    expect(r).toBe("aguardando_sobra");
    expect(aberto).toHaveLength(1);
    await expect(conduzirCriarCards({
      garantirSalvo: async () => true, dialogoDaSobraAberto: () => false, sobrasDoCriar: () => [], abrirDialogo: () => {}, criar: async () => { throw new Error("rpc"); },
    })).rejects.toThrow("rpc");
  });
});

describe("criarCardsSeLivre — o mesmo card não é criado 2× (fix round 2)", () => {
  /** A "tela" do fix round 2: o marcador "este Salvar é do Criar" só vale em volta do Salvar prévio; a trava é síncrona; o `criar()` pode demorar (RPC em voo). */
  function tela() {
    const t = {
      trava: { current: false },
      salvarDoCriar: false,
      pedido: null as { elegiveis: string[] } | null,
      dialogo: null as { origem: "salvar" | "criar" } | null,
      confirmadas: false,
      criados: [] as string[][],
      salvamentos: 0,
      liberarRpc: null as null | (() => void),
    };
    /** o Salvar do plano (`onError` abre o diálogo da sobra: origem "criar" SÓ se o marcador do Criar está ligado) */
    const salvar = async (): Promise<boolean> => {
      if (!t.confirmadas) { t.dialogo = { origem: t.salvarDoCriar ? "criar" : "salvar" }; return false; }
      t.salvamentos++;
      return true;
    };
    const executar = async (elegiveis: string[]) =>
      criarCardsSeLivre(t.trava, async () => {
        t.pedido = { elegiveis };
        let r = "falhou";
        try {
          r = await conduzirCriarCards({
            garantirSalvo: async () => { t.salvarDoCriar = true; try { return await salvar(); } finally { t.salvarDoCriar = false; } },
            dialogoDaSobraAberto: () => t.dialogo?.origem === "criar",
            sobrasDoCriar: () => [],
            abrirDialogo: () => { t.dialogo = { origem: "criar" }; },
            criar: () => new Promise<void>((ok) => { t.liberarRpc = () => { t.criados.push(elegiveis); ok(); }; }), // o RPC fica "em voo" até o teste liberar
          });
        } finally {
          if (r !== "aguardando_sobra") t.pedido = null;
        }
        return r;
      });
    /** `confirmarSobra`: ignora se não há diálogo (clique duplo); origem "criar" retoma o pedido, "salvar" só salva */
    const confirmar = (): Promise<unknown> => {
      const d = t.dialogo;
      if (!d) return Promise.resolve("ignorado");
      t.dialogo = null;
      t.confirmadas = true;
      return d.origem === "criar" && t.pedido ? executar(t.pedido.elegiveis) : salvar();
    };
    return { t, executar, confirmar };
  }

  it("um 2º Confirmar DURANTE uma criação em andamento termina com 1 card criado (a 2ª passada sai sem efeito)", async () => {
    const x = tela();
    x.t.confirmadas = true; // plano já salvo: a 1ª passada vai direto ao RPC e fica em voo
    const primeira = x.executar(["v1"]);
    await Promise.resolve();
    expect(x.t.trava.current).toBe(true);
    // a pessoa abre outro diálogo "criar" e confirma ANTES de o RPC voltar: simulamos a 2ª entrada do Criar
    x.t.pedido = { elegiveis: ["v1"] };
    expect(await x.executar(["v1"])).toBe("ocupado");
    x.t.liberarRpc!();
    expect(await primeira).toBe("criou");
    expect(x.t.criados).toEqual([["v1"]]); // 1 card, não 2
    expect(x.t.trava.current).toBe(false);
  });

  it("um Salvar da PESSOA durante o RPC do Criar abre o diálogo como 'salvar' (o marcador já foi solto): Confirmar só salva e NÃO cria de novo", async () => {
    const x = tela();
    x.t.confirmadas = true;
    const primeira = x.executar(["v1"]); // RPC em voo; `salvarDoCriar` já é false
    await Promise.resolve();
    expect(x.t.salvarDoCriar).toBe(false);
    x.t.salvamentos = 0; // (o Salvar prévio do Criar já aconteceu: conta só o da pessoa)
    x.t.confirmadas = false; // a pessoa editou uma vaga com sobra e clicou Salvar
    x.t.dialogo = { origem: x.t.salvarDoCriar ? "criar" : "salvar" }; // o que o `onError` faz: lê o marcador, que só vale em volta do Salvar prévio
    expect(x.t.dialogo.origem).toBe("salvar");
    await x.confirmar(); // só salva — não retoma o pedido de criação
    expect(x.t.salvamentos).toBe(1);
    x.t.liberarRpc!();
    expect(await primeira).toBe("criou");
    expect(x.t.criados).toEqual([["v1"]]); // continua 1
  });

  it("fluxo normal: Salvar prévio com sobra → diálogo 'criar' → Confirmar → salva e cria UMA vez; clique duplo em Confirmar é ignorado", async () => {
    const x = tela();
    expect(await x.executar(["v1"])).toBe("aguardando_sobra");
    expect(x.t.dialogo?.origem).toBe("criar");
    expect(x.t.trava.current).toBe(false); // parou no diálogo: a trava foi solta (Confirmar entra de novo)
    const c1 = x.confirmar();
    const c2 = x.confirmar(); // o 2º clique: diálogo já fechado
    expect(await c2).toBe("ignorado");
    await Promise.resolve();
    x.t.liberarRpc!();
    expect(await c1).toBe("criou");
    expect(x.t.criados).toEqual([["v1"]]);
    expect(x.t.salvamentos).toBe(1);
  });

  it("a trava é solta mesmo quando a passada falha (o RPC lança) — a pessoa pode tentar de novo", async () => {
    const trava = { current: false };
    await expect(criarCardsSeLivre(trava, async () => { throw new Error("rpc"); })).rejects.toThrow("rpc");
    expect(trava.current).toBe(false);
    expect(await criarCardsSeLivre(trava, async () => "ok")).toBe("ok");
  });
});

// ─────────────────────────────────────────── a fiação do Sheet (asserções de fonte, como o resto do Plan. Tecido) ───────────────────────────────────────────
describe("PlanTecidoSheet — a pergunta da sobra vem ANTES do Salvar e do Criar card, e as marcas nunca vão ao banco", () => {
  const sheet = ler("src/components/plan-tecido/PlanTecidoSheet.tsx");
  const card = ler("src/components/plan-tecido/ModelCard.tsx");
  const bloco = ler("src/components/plan-tecido/MaterialBlock.tsx");

  it("o `modelo_grades` vivo traz as 4 marcas (o CARD manda no estado da cor — O4) e entram na grade do ModeloReal", () => {
    expect(sheet).toContain("modelo_grades(variante_numero, grades, grade_total, sobra_confirmada_por, sobra_confirmada_em, grade_total_por, grade_total_em)");
    expect(ler("src/lib/plan-tecido/modelos-reais.ts")).toContain("grade_total: Number(g.grade_total) || 0, ...marcasDe(g) }"); // o mapeamento mora em `modelosReaisDe` (C-051)
  });

  it("Salvar: `sobraPendentes` ANTES do RPC → `SobraPendenteError` → diálogo (`origem: salvar`); Confirmar salva de novo; Cancelar não grava", () => {
    const i = sheet.indexOf("const sobras = sobraPendentes(marca.local, planBaseRef.current, touchedSlotIdsRef.current, motivoTravadoDe, sobraConfirmadasRef.current,");
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(sheet.indexOf('supabase.rpc("salvar_plan_tecido_cards"'));
    expect(sheet).toContain("if (sobras.length > 0) throw new SobraPendenteError(sobras);");
    // origem = "criar" SÓ quando o Salvar foi disparado pelo "Criar card(s)" — o marcador `salvarDoCriarRef` vale em volta do Salvar prévio, não durante a chamada `plan_tecido_criar_cards` (fix round 2)
    expect(sheet).toContain('if (e instanceof SobraPendenteError) { abrirSobra(e.lista, salvarDoCriarRef.current ? "criar" : "salvar"); return; }');
    expect(sheet).toContain('abrirSobra(revalidar, salvarDoCriarRef.current ? "criar" : "salvar")');
    expect(sheet).not.toContain('criarPendenteRef.current ? "criar" : "salvar"');
    expect(sheet).toContain("<ConfirmarSobraDialog itens={sobraDialogo?.itens ?? null} onConfirmar={confirmarSobra} onCancelar={cancelarSobra} pendente={salvarMut.isPending} />");
    // confirmar: os totais editados passam pela conta do pç (`aplicarTotaisSobra`), o ESPELHO síncrono é atualizado antes do `mutate` e as cores confirmadas entram DEPOIS do `patch` (que as limpa da vaga editada)
    const c = sheet.slice(sheet.indexOf("const confirmarSobra = "));
    expect(c.indexOf("patch(next)")).toBeLessThan(c.indexOf("sobraConfirmadasRef.current.add(k)"));
    expect(c.indexOf("arvoreLiveRef.current = normalizarArvoreDistribuicao(next, distOpts)")).toBeLessThan(c.indexOf("salvarMut.mutate()"));
    // a confirmação sai da vaga quando ela é editada de novo, no Salvar com sucesso e no descartar
    expect(sheet).toContain("for (const k of [...sobraConfirmadasRef.current]) if (k.startsWith(`${s.id}|`)) sobraConfirmadasRef.current.delete(k);");
    expect(conta(sheet, "sobraConfirmadasRef.current = new Set();")).toBeGreaterThanOrEqual(3);
  });

  it("payload: `confirma_sobra` por cor nos 2 caminhos e NUNCA as marcas (`semMarcasDeSobra`); a vaga com card confirma pelo `_cards`", () => {
    expect(sheet).toContain("const arvoreEnviada = arvoreComConfirmacoes(semMarcasDeSobra(arvorePayload), sobraConfirmadasRef.current);");
    expect(sheet).toContain("_colecao_id: colecaoId, _arvore: arvoreEnviada, _rev_base: revRef.current, _cards: cards,");
    expect(sheet).toContain("const cards = cardsParaSalvar(marca.local, paraCards, motivoTravadoDe, distribOn, confirmadosRef.current, sobraConfirmadasRef.current);");
  });

  it("Criar card(s): o pedido é guardado ANTES do Salvar prévio (I1); a pergunta nas vagas escolhidas vem ANTES do RPC (`modo: criar`) e Confirmar SEGUE a criação; Cancelar solta o pedido e MANTÉM a seleção", () => {
    const f = sheet.slice(sheet.indexOf("async function executarCriarCards"));
    // execução ÚNICA (fix round 2): uma 2ª entrada durante a passada sai sem efeito
    expect(f).toContain("await criarCardsSeLivre(criandoRef, () => passadaDoCriarCards(conf));");
    // o pedido fica guardado antes de qualquer Salvar e o marcador "Salvar do Criar" vale SÓ em volta do Salvar prévio
    expect(f.indexOf("criarPendenteRef.current = conf;")).toBeGreaterThan(0);
    expect(f.indexOf("criarPendenteRef.current = conf;")).toBeLessThan(f.indexOf("salvarDoCriarRef.current = true;"));
    expect(f.indexOf("salvarDoCriarRef.current = true;")).toBeLessThan(f.indexOf("try { return await ensureSaved(); } finally { salvarDoCriarRef.current = false; }"));
    expect(f.indexOf("salvarDoCriarRef.current = false;")).toBeLessThan(f.indexOf('supabase.rpc("plan_tecido_criar_cards"')); // solto ANTES da chamada do RPC
    expect(f).toContain('dialogoDaSobraAberto: () => sobraDialogoRef.current?.origem === "criar"');
    expect(f.indexOf('modo: "criar"')).toBeGreaterThan(0);
    expect(f.indexOf('modo: "criar"')).toBeLessThan(f.indexOf('supabase.rpc("plan_tecido_criar_cards"'));
    expect(f).toContain('abrirDialogo: (lista) => abrirSobra(lista, "criar")');
    expect(f).toContain("materiais: materiaisDoSlot(slot, distribOn, sobraDoCriar)");
    // a seleção só é solta quando a criação TERMINA (ou falha de vez), nunca enquanto espera a pergunta
    expect(f).toContain('if (resultado !== "aguardando_sobra") { criarPendenteRef.current = null; setSelecao(new Set()); }');
    // confirmar: salva E segue criando; cancelar: solta o pedido, seleção fica; clique duplo em Confirmar não dispara um 2º Salvar em paralelo
    const c = sheet.slice(sheet.indexOf("const confirmarSobra = "));
    expect(c).toContain("if (!sobraDialogoRef.current) return;");
    expect(c).toContain('const conf = origem === "criar" ? criarPendenteRef.current : null;');
    expect(c).toContain("if (conf) void executarCriarCards(conf);");
    const canc = c.slice(c.indexOf("const cancelarSobra"), c.indexOf("const cancelarSobra") + 420);
    expect(canc).toContain('if (sobraDialogoRef.current?.origem === "criar") criarPendenteRef.current = null;');
    expect(canc).not.toContain("setSelecao");
  });

  it("depois do Salvar: as marcas que o servidor devolveu entram na base e na tela (sem sujar) — senão a cor confirmada apareceria vermelha", () => {
    expect(sheet).toContain("if (planBaseRef.current) planBaseRef.current = comMarcasDoServidor(planBaseRef.current, res.arvore);");
    expect(sheet).toContain("setArvore((prev) => (prev ? comMarcasDoServidor(prev, res.arvore) : prev));");
  });

  it("rede de segurança: `sobra_nao_confirmada` do servidor reabre a pergunta (`revalidar`) ou mostra o texto com o nome do card/cor", () => {
    expect(sheet).toContain("if (parseSobraNaoConfirmada(String(e?.message ?? \"\"))) {");
    expect(sheet).toContain('modo: "revalidar"');
    expect(sheet).toContain("textoErroSobraNaoConfirmada(");
  });

  it("nomes e data na tela: 1 `useNomesUsuarios` sobre todos os `*_por` da árvore, a data no fuso da loja, a BASE e os nomes descem ao card e ao bloco", () => {
    expect(sheet).toContain("const nomeDeUsuario = useNomesUsuarios(useMemo(() => idsDosAutoresDaSobra(arvore), [arvore]));");
    expect(sheet).toContain("fmtDataHoraFuso(iso, fusoDaLoja).slice(0, 10)");
    expect(sheet).toContain("estadoUi={{ baseSlot: baseDoSlotMemo(slot), nomeDe: nomeDeUsuario, fmtData: fmtDataSobra }}");
    expect(card).toContain("estadoUi={estadoUi}");
    expect(bloco).toContain("estadoDaCorPt(v, gradeCtx, tamanhosGrade, estadoUi?.baseSlot)");
    // foto pela hierarquia do dono, das colunas cruas do card; vaga sem card pela referência da vaga
    expect(sheet).toContain("fotoPrincipal({ fotos_modelo: m.fotos_modelo, croqui_url: m.croqui_url, desenho_tecnico_url: m.desenho_tecnico_url, fotos_referencia: m.fotos_referencia })");
    expect(sheet).toContain("fotoPrincipal({ fotos_referencia: slot.referencia_paths })");
  });

  it("o aviso 'os tamanhos somam' (L7) continua para o forro/T2 e para o 'não fecha', mas não acende para a sobra", () => {
    expect(bloco).toContain("somaTamanhosDivergente(v)");
    expect(bloco).toContain("!explicadoPelaSobra(");
  });
});

const conta = (texto: string, trecho: string) => texto.split(trecho).length - 1;
const ler = (r: string) => readFileSync(resolve(__dirname, "../..", r), "utf8");
