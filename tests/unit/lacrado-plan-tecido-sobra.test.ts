// Lacrado × Plan. Tecido — achados M1 e M4 (diálogo da sobra) da revisão da 8A.
//  M4: o diálogo da sobra pergunta sobre o TOTAL da grade; card lacrado não muda a grade, então não entra na pergunta (nem no Salvar, nem na revalidação do banco).
//  M1: `confirmarSobra` aplica os totais do diálogo e entrega ao Salvar o espelho `arvoreLiveRef`; esse espelho tem de ser a árvore JÁ com a grade do card lacrado devolvida ao salvo (antes recebia a árvore sem a
//      devolução e o Salvar mandava totais que o banco recusaria, derrubando o plano inteiro).
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { GRADE_6 } from "../fixtures/grade-unica-casos";
import { comPc } from "@/lib/plan-tecido/grade-cor";
import { aplicarTotaisSobra, chaveSobra, sobraPendentes, type MotivoTravado } from "@/lib/plan-tecido/salvar-cards";
import { restaurarGradeLacradaNaArvore } from "@/lib/plan-tecido/grade-lacrada";
import type { PtArvore, PtMaterial, PtSlot, PtVariante } from "@/lib/plan-tecido/types";

const GRADE = GRADE_6;
const P1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const CTX = { proporcoes: P1233 as Record<string, number>, tamanho_tipo: "letra" as const };
const cor = (o: Partial<PtVariante> = {}): PtVariante => ({ variante_tecido_id: "vt-azul", cor_id: "c-azul", cor_apelido_id: null, ordem: 1, multiplicador: 1, grades: {}, grade_total: 0, label: "Azul", cor_nome: "Azul", ...o });
const mat = (variantes: PtVariante[]): PtMaterial => ({ artigo_id: "art-t1", tipo: "tecido", numero: 1, consumo: 1.4, loss_percent: 5, ordem: 0, variantes }) as PtMaterial;
const slot = (id: string, modelo: string, variantes: PtVariante[]): PtSlot => ({ id, modelo_id: modelo, nome: `VESTIDO ${id}`, ref: `R-${id}`, proporcoes: P1233, tamanho_tipo: "letra", materiais: [mat(variantes)] }) as PtSlot;
const arv = (...slots: PtSlot[]): PtArvore => ({ colecao_id: "c", subcolecoes: [{ subcolecao_id: null, ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots }] }] });
const comSobra = (total: number): PtVariante => comPc(cor(), total, CTX, GRADE); // 74 em 1-2-3-3 = sobra 2

const LIVRE = (): MotivoTravado | null => null;
const NADA = new Set<string>();
const CTX_SOBRA = { tamanhos: GRADE, fotoDe: () => null as string | null };

describe("M4 — card lacrado não entra na pergunta da sobra", () => {
  const a = arv(slot("sa", "ma", [comSobra(74)]), slot("sb", "mb", [comSobra(74)]));
  const tocados = new Set(["sa", "sb"]);

  it("sem a lista de lacrados: os dois cards perguntam (como antes)", () => {
    expect(sobraPendentes(a, null, tocados, LIVRE, NADA, CTX_SOBRA).map((i) => i.nome)).toEqual(["VESTIDO sa", "VESTIDO sb"]);
  });
  it("com o card ma lacrado: só o mb pergunta", () => {
    expect(sobraPendentes(a, null, tocados, LIVRE, NADA, { ...CTX_SOBRA, lacrados: new Set(["ma"]) }).map((i) => i.nome)).toEqual(["VESTIDO sb"]);
  });
  it("vale nos 3 modos (salvar, criar, revalidar)", () => {
    for (const modo of ["salvar", "criar", "revalidar"] as const) {
      const r = sobraPendentes(a, null, tocados, LIVRE, NADA, { ...CTX_SOBRA, modo, lacrados: new Set(["ma", "mb"]) });
      expect(r, `modo ${modo}`).toEqual([]);
    }
  });
  it("vaga SEM card nunca é lacrada (não tem modelo_id): continua perguntando", () => {
    const v = arv({ ...slot("sv", "", [comSobra(74)]), modelo_id: null } as PtSlot);
    expect(sobraPendentes(v, null, new Set(["sv"]), LIVRE, NADA, { ...CTX_SOBRA, modo: "criar", lacrados: new Set(["ma"]) })).toHaveLength(1);
  });
});

describe("M1 — o espelho do Salvar não leva o total digitado no diálogo para o card lacrado", () => {
  it("aplicar os totais e depois devolver a grade do lacrado: o card lacrado volta ao salvo; o outro fica com o total novo", () => {
    const salvo = arv(slot("sa", "ma", [comSobra(80)]), slot("sb", "mb", [comSobra(80)]));
    const totais = { [chaveSobra("sa", cor()) as string]: 74, [chaveSobra("sb", cor()) as string]: 74 };
    const aplicada = aplicarTotaisSobra(salvo, totais, GRADE);
    const lacrado = new Set(["ma"]);
    const final = restaurarGradeLacradaNaArvore(aplicada, salvo, lacrado).arvore;
    const pc = (t: PtArvore, id: string) => t.subcolecoes[0].linhas[0].slots.find((s) => s.id === id)!.materiais[0].variantes[0].grade_total;
    expect(pc(aplicada, "sa")).toBe(74); // sem a devolução o lacrado ficava com 74 no payload
    expect(pc(final, "sa")).toBe(80); // com ela volta ao salvo
    expect(pc(final, "sb")).toBe(74);
  });
});

describe("fiação do PlanTecidoSheet", () => {
  const fonte = readFileSync("src/components/plan-tecido/PlanTecidoSheet.tsx", "utf8");
  it("os 3 usos de `sobraPendentes` mandam o conjunto de lacrados no contexto", () => {
    expect(fonte.match(/sobraPendentes\(/g)?.length).toBe(3); // as 3 chamadas (salvar, revalidar, criar)
    expect(fonte.match(/lacrados: lacradoSet/g)?.length).toBe(3);
  });
  it("`confirmarSobra` devolve a grade do card lacrado ANTES do `patch` e do espelho síncrono que o Salvar lê", () => {
    const c = fonte.slice(fonte.indexOf("const confirmarSobra = "), fonte.indexOf("const cancelarSobra = "));
    const iAplica = c.indexOf("aplicarTotaisSobra(atual, r.totais, tamanhos)");
    const iLacre = c.indexOf("restaurarGradeLacradaNaArvore(");
    const iPatch = c.indexOf("patch(next)");
    const iEspelho = c.indexOf("arvoreLiveRef.current = normalizarArvoreDistribuicao(next, distOpts)");
    expect(iAplica).toBeGreaterThan(0);
    expect(iLacre).toBeGreaterThan(iAplica);
    expect(iPatch).toBeGreaterThan(iLacre);
    expect(iEspelho).toBeGreaterThan(iPatch);
  });
});
