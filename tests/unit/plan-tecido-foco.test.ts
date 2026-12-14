// Lupa do Plan. Tecido (T10) — parte PURA do foco: a chave do alvo, os itens da lupa, quais filtros de exibição esconderiam o card
// e o texto do toast. A lupa LOCALIZA e DESTACA (não filtra a tela): só solta o filtro que de fato esconde o card.
import { describe, it, expect } from "vitest";
import type { PtArvore, PtSlot, PtSub } from "@/lib/plan-tecido/types";
import {
  chaveFocoSlot, itensLupaDaArvore, filtrosQueEscondem, textoFiltrosSoltos, subIndexDoSlot, faixasOutras,
} from "@/lib/plan-tecido/foco";

const slot = (o: Partial<PtSlot>): PtSlot => ({ modelo_id: null, materiais: [], ...o }) as PtSlot;
const sub = (id: string | null, ...slots: PtSlot[]): PtSub => ({ subcolecao_id: id, ordem: 0, linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots }] });
const arv = (...subs: PtSub[]): PtArvore => ({ colecao_id: "c1", subcolecoes: subs });
const nomeSub = (s: PtSub) => (s.subcolecao_id === "s1" ? "Verão A" : s.subcolecao_id === "s2" ? "Verão B" : null);

describe("chaveFocoSlot", () => {
  it("card = o modelo_id (é o mesmo valor do deep-link ?focoModelo=)", () => {
    expect(chaveFocoSlot(slot({ modelo_id: "m1", id: "sl1" }))).toBe("m1");
  });
  it("vaga sem card = 'vaga:' + id do slot", () => {
    expect(chaveFocoSlot(slot({ id: "sl9", nome: "Vestido" }))).toBe("vaga:sl9");
  });
  it("vaga sem card e sem id (ainda não salva) não tem chave", () => {
    expect(chaveFocoSlot(slot({ nome: "Vestido" }))).toBeNull();
  });
  it("card sem id de slot usa o modelo_id mesmo assim", () => {
    expect(chaveFocoSlot(slot({ modelo_id: "m2" }))).toBe("m2");
  });
});

describe("itensLupaDaArvore", () => {
  const arvore = arv(
    sub("s1",
      slot({ id: "a", modelo_id: "m1", nome: "Vestido Midi", ref: "VM0001" }),
      slot({ id: "b", modelo_id: "m2", nome: "Blusa Crepe", ref: "BL0002" }),
      slot({ id: "c", nome: "Saia Plissada" }),                       // vaga sem card, com nome
      slot({ nome: "Vaga ainda não salva" }),                          // sem id e sem card → fora
      slot({ id: "d" }),                                                // vaga vazia pura (sem nome) → o Modo Plano nem a mostra → fora
    ),
    sub("s2", slot({ id: "e", modelo_id: "m3", nome: "Calça", ref: null })),
  );
  const itens = itensLupaDaArvore(arvore, new Set(["m2"]), nomeSub);

  it("lista cards e vagas COM nome, na ordem da árvore; slot sem id e sem card fica fora", () => {
    expect(itens.map((i) => i.chave)).toEqual(["m1", "m2", "vaga:c", "m3"]);
    expect(itens.map((i) => i.id)).toEqual(["m1", "m2", "vaga:c", "m3"]); // id = chave (único na lupa)
  });
  it("cada item sabe em qual sub (índice na árvore) está e leva o nome dela", () => {
    expect(itens.map((i) => i.subIndex)).toEqual([0, 0, 0, 1]);
    expect(itens.map((i) => i.sub)).toEqual(["Verão A", "Verão A", "Verão A", "Verão B"]);
  });
  it("card leva nome e REF do slot; reprovado vem do conjunto de modelos reprovados", () => {
    expect(itens[0]).toMatchObject({ nome: "Vestido Midi", ref: "VM0001", reprovado: false });
    expect(itens[1]).toMatchObject({ nome: "Blusa Crepe", ref: "BL0002", reprovado: true });
    expect(itens[3]).toMatchObject({ nome: "Calça", ref: null });
  });
  it("vaga sem card: vaga=true, ref=null e o nome do slot (casa só pelo nome)", () => {
    expect(itens[2]).toMatchObject({ vaga: true, ref: null, nome: "Saia Plissada" });
    expect(itens[0].vaga).toBeFalsy();
  });
  it("vaga marcada Reprovado à mão (status da vaga) também aparece com o selo", () => {
    const [v] = itensLupaDaArvore(arv(sub("s1", slot({ id: "x", nome: "Vestido", status: "reprovado" }))), new Set(), nomeSub);
    expect(v).toMatchObject({ vaga: true, reprovado: true });
  });
  it("árvore sem nada devolve lista vazia", () => {
    expect(itensLupaDaArvore(arv(), new Set(), nomeSub)).toEqual([]);
  });
  it("sub sem nome conhecido fica com sub=null", () => {
    const [i] = itensLupaDaArvore(arv(sub("zzz", slot({ id: "a", modelo_id: "m1", nome: "X" }))), new Set(), nomeSub);
    expect(i.sub).toBeNull();
  });
});

describe("filtrosQueEscondem", () => {
  const base = { filtroStatus: "sem_reprovado" as const, filtroLinhas: new Set<string | null>(), catFilters: new Set<string | null>(), reprovado: false };

  it("nada escondendo → []", () => {
    expect(filtrosQueEscondem(slot({ modelo_id: "m1" }), base)).toEqual([]);
  });
  it("card reprovado com o filtro 'sem_reprovado' → ['status']", () => {
    expect(filtrosQueEscondem(slot({ modelo_id: "m1" }), { ...base, reprovado: true })).toEqual(["status"]);
  });
  it("card reprovado com o filtro 'todos' → [] (já aparece)", () => {
    expect(filtrosQueEscondem(slot({ modelo_id: "m1" }), { ...base, filtroStatus: "todos", reprovado: true })).toEqual([]);
  });
  it("vaga marcada Reprovado com 'sem_reprovado' → ['status']", () => {
    expect(filtrosQueEscondem(slot({ id: "v", status: "reprovado" }), base)).toEqual(["status"]);
  });
  it("linha fora do conjunto marcado → ['linha']; linha dentro → []", () => {
    expect(filtrosQueEscondem(slot({ modelo_id: "m1", linha_id: "L1" }), { ...base, filtroLinhas: new Set<string | null>(["L2"]) })).toEqual(["linha"]);
    expect(filtrosQueEscondem(slot({ modelo_id: "m1", linha_id: "L1" }), { ...base, filtroLinhas: new Set<string | null>(["L1"]) })).toEqual([]);
  });
  it("card sem linha com 'Sem linha' (null) marcada → []; sem linha e outra marcada → ['linha']", () => {
    expect(filtrosQueEscondem(slot({ modelo_id: "m1" }), { ...base, filtroLinhas: new Set<string | null>([null]) })).toEqual([]);
    expect(filtrosQueEscondem(slot({ modelo_id: "m1" }), { ...base, filtroLinhas: new Set<string | null>(["L1"]) })).toEqual(["linha"]);
  });
  it("categoria de tecido fora do conjunto → ['categoria']; sem categoria vale como null", () => {
    expect(filtrosQueEscondem(slot({ modelo_id: "m1", categoria_tecido_id: "C1" }), { ...base, catFilters: new Set<string | null>(["C2"]) })).toEqual(["categoria"]);
    expect(filtrosQueEscondem(slot({ modelo_id: "m1", categoria_tecido_id: "C1" }), { ...base, catFilters: new Set<string | null>(["C1"]) })).toEqual([]);
    expect(filtrosQueEscondem(slot({ modelo_id: "m1" }), { ...base, catFilters: new Set<string | null>(["C1"]) })).toEqual(["categoria"]);
    expect(filtrosQueEscondem(slot({ modelo_id: "m1" }), { ...base, catFilters: new Set<string | null>([null]) })).toEqual([]);
  });
  it("vários escondendo ao mesmo tempo → todos, em ordem fixa (status, linha, categoria)", () => {
    expect(filtrosQueEscondem(slot({ modelo_id: "m1", linha_id: "L1", categoria_tecido_id: "C1" }), {
      filtroStatus: "sem_reprovado", filtroLinhas: new Set<string | null>(["L2"]), catFilters: new Set<string | null>(["C2"]), reprovado: true,
    })).toEqual(["status", "linha", "categoria"]);
  });
});

describe("textoFiltrosSoltos", () => {
  it("um filtro", () => {
    expect(textoFiltrosSoltos(["status"])).toBe("Filtro de Status solto para mostrar o card");
    expect(textoFiltrosSoltos(["linha"])).toBe("Filtro de Linha solto para mostrar o card");
  });
  it("dois filtros", () => {
    expect(textoFiltrosSoltos(["status", "linha"])).toBe("Filtros de Status e Linha soltos para mostrar o card");
  });
  it("três filtros usam o nome que a pessoa vê no painel (Categoria de tecido)", () => {
    expect(textoFiltrosSoltos(["status", "linha", "categoria"])).toBe("Filtros de Status, Linha e Categoria de tecido soltos para mostrar o card");
  });
  it("a ordem de entrada não muda o texto", () => {
    expect(textoFiltrosSoltos(["linha", "status"])).toBe("Filtros de Status e Linha soltos para mostrar o card");
  });
  it("lista vazia → texto vazio (nada a avisar)", () => {
    expect(textoFiltrosSoltos([])).toBe("");
  });
});

describe("subIndexDoSlot", () => {
  const arvore = arv(sub("s1", slot({ id: "a", modelo_id: "m1" })), sub("s2", slot({ id: "b", modelo_id: "m2" }), slot({ id: "c", nome: "Vaga" })));
  it("acha o índice da sub que tem o card ou a vaga", () => {
    expect(subIndexDoSlot(arvore, "m1")).toBe(0);
    expect(subIndexDoSlot(arvore, "m2")).toBe(1);
    expect(subIndexDoSlot(arvore, "vaga:c")).toBe(1);
  });
  it("chave que não está na árvore → -1", () => {
    expect(subIndexDoSlot(arvore, "nao-existe")).toBe(-1);
  });
});

describe("faixasOutras (faixas a recolher quando se foca um card)", () => {
  const faixa = (s: PtSlot) => (s.materiais[0] as any)?.artigo_nome ?? "Sem tecido";
  const m = (nome: string) => [{ tipo: "tecido", numero: 1, artigo_nome: nome, artigo_id: "x", variantes: [] }] as any;
  const s = sub("s1",
    slot({ id: "a", modelo_id: "m1", materiais: m("Malha") }),
    slot({ id: "b", modelo_id: "m2", materiais: m("Crepe") }),
    slot({ id: "c", modelo_id: "m3", materiais: m("Malha") }),
    slot({ id: "d", modelo_id: "m4" }),
  );
  it("todas as faixas MENOS a do card focado", () => {
    expect([...faixasOutras(s, "m1", faixa)!.outras].sort()).toEqual(["Crepe", "Sem tecido"]);
    expect(faixasOutras(s, "m1", faixa)!.nomeFoco).toBe("Malha");
  });
  it("a faixa do foco NUNCA recolhe, mesmo se outro card divide o nome", () => {
    expect(faixasOutras(s, "m3", faixa)!.outras.has("Malha")).toBe(false);
  });
  it("chave fora da sub → null", () => {
    expect(faixasOutras(s, "zzz", faixa)).toBeNull();
  });
});
