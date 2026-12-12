// Merge colaborativo POR LINHA da equipe (Cronograma & Pilotos dinâmico, Task 6). Puro: sem React/supabase.
// A equipe é uma lista (tabela filha `modelo_colaboradores`) cujo servidor RECRIA as linhas (ids novos) a cada Salvar que a muda — por
// isso o merge por id (`mergeLinhas`) só funciona depois de alinhar os ids do `fresh` à base (`reconciliarIdsEquipe`).
import { describe, it, expect } from "vitest";
import { mergeLinhas } from "@/lib/colab/merge";
import { reconciliarIdsEquipe, type LinhaColaborador } from "@/lib/equipe/colaboradores";
import { prepararRetryP0409 } from "@/components/planejamento/planejamento-detail/save-ficha";
import {
  alinharIdsEquipe, idsEquipeAposSalvar, idsTocadosEquipe, mergeDraftComEquipe, mesclarEquipe, resolverConflitoEquipe,
  rotuloConflitoEquipe, resumoLinhaEquipe,
} from "@/lib/equipe/merge-equipe";

const L = (id: string, tipo: string, colaborador_id: string | null = null, data: string | null = null, ordem = 0): LinhaColaborador => ({
  id, tipo, colaborador_id, data, ordem,
});
/** Reordena `ordem` = índice (o servidor/editor sempre mantêm assim). */
const idx = (ls: LinhaColaborador[]) => ls.map((l, i) => ({ ...l, ordem: i }));
const ids = (ls: LinhaColaborador[]) => ls.map((l) => l.id);
/** O servidor recria TODAS as linhas: mesmo conteúdo, ids novos. */
const recriar = (ls: LinhaColaborador[], sufixo = "'") => ls.map((l) => ({ ...l, id: l.id + sufixo }));

const base = idx([L("A", "modelista", "m1"), L("B", "piloteiro", "p1", "2026-12-01"), L("C", "piloteiro", "p2", "2026-12-05")]);

describe("mesclarEquipe — por linha (mesmos ids no servidor: o no-op guard não recriou)", () => {
  it("linha que SÓ eu mexi: mantém a minha, sem conflito", () => {
    const draft = idx(base.map((l) => (l.id === "B" ? { ...l, colaborador_id: "p9" } : l)));
    const r = mesclarEquipe({ base, draft, fresh: base, touchedIds: new Set(["B"]) });
    expect(r.conflitos).toEqual([]);
    expect(r.linhas.find((l) => l.id === "B")?.colaborador_id).toBe("p9");
    expect(r.mudou).toBe(false);
  });

  it("linha que SÓ o servidor mexeu (eu não toquei): adota a do servidor", () => {
    const fresh = idx(base.map((l) => (l.id === "C" ? { ...l, data: "2026-12-20" } : l)));
    const r = mesclarEquipe({ base, draft: base, fresh, touchedIds: new Set() });
    expect(r.linhas.find((l) => l.id === "C")?.data).toBe("2026-12-20");
    expect(r.conflitos).toEqual([]);
    expect(r.atualizadas).toEqual(["C"]);
    expect(r.mudou).toBe(true);
  });

  it("os DOIS mexeram na mesma linha com valores diferentes: CONFLITO de linha, mantém a minha no rascunho", () => {
    const draft = idx(base.map((l) => (l.id === "B" ? { ...l, data: "2026-12-09" } : l)));
    const fresh = idx(base.map((l) => (l.id === "B" ? { ...l, data: "2026-12-11" } : l)));
    const r = mesclarEquipe({ base, draft, fresh, touchedIds: new Set(["B"]) });
    expect(r.conflitos).toHaveLength(1);
    expect(r.conflitos[0].path).toBe("linha:B");
    expect((r.conflitos[0].meu as LinhaColaborador).data).toBe("2026-12-09");
    expect((r.conflitos[0].dele as LinhaColaborador).data).toBe("2026-12-11");
    expect(r.linhas.find((l) => l.id === "B")?.data).toBe("2026-12-09");
    expect(r.mudou).toBe(true);
  });

  it("os dois mexeram mas chegaram ao MESMO valor: sem conflito", () => {
    const draft = idx(base.map((l) => (l.id === "B" ? { ...l, data: "2026-12-11" } : l)));
    const fresh = idx(base.map((l) => (l.id === "B" ? { ...l, data: "2026-12-11" } : l)));
    const r = mesclarEquipe({ base, draft, fresh, touchedIds: new Set(["B"]) });
    expect(r.conflitos).toEqual([]);
  });

  it("linha que EU removi e o servidor NÃO mexeu: segue removida (não ressuscita)", () => {
    const draft = idx(base.filter((l) => l.id !== "B"));
    const r = mesclarEquipe({ base, draft, fresh: base, touchedIds: new Set(["B"]) });
    expect(ids(r.linhas)).toEqual(["A", "C"]);
    expect(r.conflitos).toEqual([]);
  });

  it("linha que eu removi e o servidor MUDOU: conflito (meu = null), nem restaura nem apaga calado", () => {
    const draft = idx(base.filter((l) => l.id !== "B"));
    const fresh = idx(base.map((l) => (l.id === "B" ? { ...l, colaborador_id: "p7" } : l)));
    const r = mesclarEquipe({ base, draft, fresh, touchedIds: new Set(["B"]) });
    expect(ids(r.linhas)).toEqual(["A", "C"]); // não restaurada
    expect(r.conflitos).toHaveLength(1);
    expect(r.conflitos[0]).toMatchObject({ path: "linha:B", meu: null });
    expect((r.conflitos[0].dele as LinhaColaborador).colaborador_id).toBe("p7");
  });

  it("o servidor removeu uma linha que eu NÃO toquei: some; que eu toquei: conflito e fica a minha", () => {
    const fresh = idx(base.filter((l) => l.id !== "C"));
    const semToque = mesclarEquipe({ base, draft: base, fresh, touchedIds: new Set() });
    expect(ids(semToque.linhas)).toEqual(["A", "B"]);
    expect(semToque.conflitos).toEqual([]);
    expect(semToque.atualizadas).toEqual(["C"]);

    const draft = idx(base.map((l) => (l.id === "C" ? { ...l, data: "2026-12-30" } : l)));
    const comToque = mesclarEquipe({ base, draft, fresh, touchedIds: new Set(["C"]) });
    expect(ids(comToque.linhas)).toEqual(["A", "B", "C"]);
    expect(comToque.conflitos[0]).toMatchObject({ path: "linha:C", dele: null });
  });

  it("linha NOVA minha (id temporário) fica sem conflito; linha NOVA do servidor entra no fim", () => {
    const draft = idx([...base, L("tmp-1", "modelista", "m2")]);
    const fresh = idx([...base, L("S", "estilista", "e1")]);
    const r = mesclarEquipe({ base, draft, fresh, touchedIds: new Set(["tmp-1"]) });
    expect(r.conflitos).toEqual([]);
    expect(ids(r.linhas)).toEqual(["A", "B", "C", "tmp-1", "S"]);
    expect(r.linhas.map((l) => l.ordem)).toEqual([0, 1, 2, 3, 4]); // reindexada
  });
});

describe("ids TROCADOS no servidor (DELETE + reinsert do _core) — reconciliar ANTES do merge", () => {
  it("SEM reconciliar, o mergeLinhas puro enxerga 'tudo removido + tudo novo' (o problema)", () => {
    const fresh = recriar(base);
    const r = mergeLinhas({ base, draft: base, fresh, touchedIds: new Set() });
    // nada mudou de verdade, mas o merge acusa 3 linhas "novas do servidor" e descarta as 3 minhas
    expect(ids(r.linhas)).toEqual(["A'", "B'", "C'"]);
    expect(r.atualizadas).toHaveLength(3);
  });

  it("COM reconciliar, ninguém mudou nada (só os ids): zero atualizadas, zero conflitos, ids do rascunho preservados", () => {
    const fresh = recriar(base);
    expect(ids(reconciliarIdsEquipe(fresh, base))).toEqual(["A", "B", "C"]);
    const r = mesclarEquipe({ base, draft: base, fresh, touchedIds: new Set() });
    expect(r.mudou).toBe(false);
    expect(r.atualizadas).toEqual([]);
    expect(r.conflitos).toEqual([]);
    expect(ids(r.linhas)).toEqual(["A", "B", "C"]);
  });

  it("ids trocados + eu editei B e o servidor editou C: minha B fica, a C do servidor chega, sem conflito", () => {
    const draft = idx(base.map((l) => (l.id === "B" ? { ...l, colaborador_id: "p9" } : l)));
    const fresh = recriar(idx(base.map((l) => (l.id === "C" ? { ...l, data: "2026-12-20" } : l))));
    const r = mesclarEquipe({ base, draft, fresh, touchedIds: new Set(["B"]) });
    expect(r.conflitos).toEqual([]);
    expect(r.linhas.find((l) => l.id === "B")?.colaborador_id).toBe("p9");
    expect(r.linhas.find((l) => l.id === "C")?.data).toBe("2026-12-20");
    expect(ids(r.linhas)).toEqual(["A", "B", "C"]);
  });

  it("ids trocados + os dois editaram a MESMA linha: conflito (não 'sumiu + apareceu uma igual')", () => {
    const draft = idx(base.map((l) => (l.id === "B" ? { ...l, data: "2026-12-09" } : l)));
    const fresh = recriar(idx(base.map((l) => (l.id === "B" ? { ...l, data: "2026-12-11" } : l))));
    const r = mesclarEquipe({ base, draft, fresh, touchedIds: new Set(["B"]) });
    expect(r.conflitos).toHaveLength(1);
    expect(r.conflitos[0].path).toBe("linha:B");
    expect(ids(r.linhas)).toEqual(["A", "B", "C"]); // sem duplicata
    expect(r.linhas.find((l) => l.id === "B")?.data).toBe("2026-12-09");
  });

  it("ids trocados + removi B e o servidor não mexeu: segue removida", () => {
    const draft = idx(base.filter((l) => l.id !== "B"));
    const fresh = recriar(base);
    const r = mesclarEquipe({ base, draft, fresh, touchedIds: new Set(["B"]) });
    expect(ids(r.linhas)).toEqual(["A", "C"]);
    expect(r.conflitos).toEqual([]);
  });

  it("o servidor INSERE no meio (tamanho muda): casa por conteúdo — nem conflito nem duplicata; a nova entra no fim", () => {
    const fresh = recriar(idx([base[0], L("N", "estilista", "e1"), base[1], base[2]]));
    const draft = idx(base.map((l) => (l.id === "C" ? { ...l, colaborador_id: "p9" } : l)));
    const r = mesclarEquipe({ base, draft, fresh, touchedIds: new Set(["C"]) });
    expect(r.conflitos).toEqual([]);
    expect(ids(r.linhas)).toEqual(["A", "B", "C", "N'"]);
    expect(r.linhas.find((l) => l.id === "C")?.colaborador_id).toBe("p9");
  });

  it("o servidor REMOVE do meio (ids trocados) e eu editei outra: some só a removida", () => {
    const fresh = recriar(idx([base[0], base[2]]));
    const draft = idx(base.map((l) => (l.id === "C" ? { ...l, colaborador_id: "p9" } : l)));
    const r = mesclarEquipe({ base, draft, fresh, touchedIds: new Set(["C"]) });
    expect(r.conflitos).toEqual([]);
    expect(ids(r.linhas)).toEqual(["A", "C"]);
    expect(r.atualizadas).toEqual(["B"]);
  });

  it("alinharIdsEquipe: edição no lugar herda o id; tamanho diferente não chuta", () => {
    const editada = recriar(idx(base.map((l) => (l.id === "B" ? { ...l, data: "2026-12-11" } : l))));
    expect(ids(alinharIdsEquipe(editada, base))).toEqual(["A", "B", "C"]);
    const maisUma = recriar(idx([...base, L("Z", "estilista")]));
    expect(ids(alinharIdsEquipe(maisUma, base))).toEqual(["A", "B", "C", "Z'"]);
    // servidor que MANTEVE os ids: nada muda
    expect(ids(alinharIdsEquipe(base, base))).toEqual(["A", "B", "C"]);
  });
});

describe("mergeDraftComEquipe — campos do rascunho + equipe por linha, num resultado só", () => {
  type D = { nome: string; obs: string; colaboradores: LinhaColaborador[] };
  const b: D = { nome: "Vestido", obs: "", colaboradores: base };

  it("a lista `colaboradores` NÃO vira conflito/atualização de campo inteiro; os escalares seguem iguais", () => {
    const draft: D = { ...b, nome: "Vestido X", colaboradores: idx(base.map((l) => (l.id === "A" ? { ...l, colaborador_id: "m9" } : l))) };
    const fresh: D = { ...b, obs: "do outro", colaboradores: recriar(idx(base.map((l) => (l.id === "C" ? { ...l, data: "2026-12-21" } : l)))) };
    const r = mergeDraftComEquipe({ base: b, draft, fresh, touched: new Set(["nome", "colaboradores"]), touchedIdsEquipe: new Set(["A"]) });
    expect(r.conflitos).toEqual([]);
    expect(r.valor.nome).toBe("Vestido X");
    expect(r.valor.obs).toBe("do outro");
    expect(r.atualizados).toContain("obs");
    expect(r.valor.colaboradores.find((l) => l.id === "A")?.colaborador_id).toBe("m9");
    expect(r.valor.colaboradores.find((l) => l.id === "C")?.data).toBe("2026-12-21");
    expect(r.valor.colaboradores.map((l) => l.id)).toEqual(["A", "B", "C"]);
  });

  it("conflito de linha aparece junto com os de campo", () => {
    const draft: D = { ...b, nome: "Meu", colaboradores: idx(base.map((l) => (l.id === "B" ? { ...l, data: "2026-12-09" } : l))) };
    const fresh: D = { ...b, nome: "Dele", colaboradores: idx(base.map((l) => (l.id === "B" ? { ...l, data: "2026-12-11" } : l))) };
    const r = mergeDraftComEquipe({ base: b, draft, fresh, touched: new Set(["nome", "colaboradores"]), touchedIdsEquipe: new Set(["B"]) });
    expect(r.conflitos.map((c) => c.path).sort()).toEqual(["linha:B", "nome"]);
  });

  it("nada mudou no servidor além dos ids: valor.colaboradores = os meus, sem atualizados", () => {
    const draft: D = { ...b, colaboradores: idx(b.colaboradores.filter((l) => l.id !== "A")) };
    const fresh: D = { ...b, colaboradores: recriar(b.colaboradores) };
    const r = mergeDraftComEquipe({ base: b, draft, fresh, touched: new Set(["colaboradores"]), touchedIdsEquipe: new Set(["A"]) });
    expect(r.atualizados).toEqual([]);
    expect(r.conflitos).toEqual([]);
    expect(r.valor.colaboradores.map((l) => l.id)).toEqual(["B", "C"]);
  });
});

describe("touched por linha", () => {
  it("idsTocadosEquipe: editada, nova e removida entram; mudar só a `ordem` não", () => {
    const antes = base;
    const depois = idx([base[0], { ...base[2], data: "2026-12-06" }, L("tmp", "estilista")]);
    expect([...idsTocadosEquipe(antes, depois)].sort()).toEqual(["B", "C", "tmp"]);
    expect([...idsTocadosEquipe(antes, idx([base[0], base[1], base[2]].reverse().reverse()))]).toEqual([]);
    expect([...idsTocadosEquipe(antes, [{ ...base[0], ordem: 7 }, base[1], base[2]])]).toEqual([]);
  });

  it("idsEquipeAposSalvar: o que foi ENVIADO deixa de ser tocado; edição em voo (depois do envio) segue tocada", () => {
    const enviado = base;
    const live = idx(base.map((l) => (l.id === "B" ? { ...l, data: "2026-12-31" } : l)));
    const r = idsEquipeAposSalvar({ touchedIds: new Set(["A", "B", "Z"]), live, enviado });
    expect([...r]).toEqual(["B"]);
    // removida depois do envio (está no enviado, não no vivo): segue tocada
    const r2 = idsEquipeAposSalvar({ touchedIds: new Set(["C"]), live: idx(base.filter((l) => l.id !== "C")), enviado });
    expect([...r2]).toEqual(["C"]);
  });
});

describe("resolverConflitoEquipe — manter meu / usar o novo", () => {
  const meu = L("B", "piloteiro", "p1", "2026-12-09", 1);
  const dele = L("B", "piloteiro", "p1", "2026-12-11", 1);
  const linhas = idx([base[0], meu, base[2]]);

  it("usar o novo (os dois editaram): a linha vira a do servidor, na mesma posição", () => {
    const r = resolverConflitoEquipe({ linhas, conflito: { path: "linha:B", meu, dele }, usarNovo: true });
    expect(ids(r.linhas)).toEqual(["A", "B", "C"]);
    expect(r.linhas[1].data).toBe("2026-12-11");
    expect(r.destocar).toBe(true);
  });
  it("manter meu: nada muda no rascunho e a linha segue tocada", () => {
    const r = resolverConflitoEquipe({ linhas, conflito: { path: "linha:B", meu, dele }, usarNovo: false });
    expect(r.linhas).toEqual(linhas);
    expect(r.destocar).toBe(false);
  });
  it("usar o novo quando EU removi: a do servidor volta (no fim)", () => {
    const sem = idx([base[0], base[2]]);
    const r = resolverConflitoEquipe({ linhas: sem, conflito: { path: "linha:B", meu: null, dele }, usarNovo: true });
    expect(ids(r.linhas)).toEqual(["A", "C", "B"]);
    expect(r.linhas.map((l) => l.ordem)).toEqual([0, 1, 2]);
  });
  it("usar o novo quando o SERVIDOR removeu: a minha sai", () => {
    const r = resolverConflitoEquipe({ linhas, conflito: { path: "linha:B", meu, dele: null }, usarNovo: true });
    expect(ids(r.linhas)).toEqual(["A", "C"]);
  });
  it("manter meu quando o servidor removeu: a minha continua (o Salvar a recria)", () => {
    const r = resolverConflitoEquipe({ linhas, conflito: { path: "linha:B", meu, dele: null }, usarNovo: false });
    expect(ids(r.linhas)).toEqual(["A", "B", "C"]);
  });
});

describe("rótulos do banner", () => {
  const lista = idx([L("A", "modelista", "m1"), L("B", "piloteiro", "p1"), L("C", "piloteiro", "p2")]);
  const nomes = (id: string | null) => ({ m1: "Marta", p1: "Paula", p2: "Pedro" } as Record<string, string>)[id ?? ""] ?? "—";
  it("usa a numeração densa da lista do rascunho", () => {
    expect(rotuloConflitoEquipe({ path: "linha:C", meu: lista[2], dele: lista[2] }, lista)).toBe("Equipe · Piloteiro 2");
  });
  it("linha que não está mais no rascunho (removi): usa o tipo da linha do servidor", () => {
    expect(rotuloConflitoEquipe({ path: "linha:Z", meu: null, dele: L("Z", "estilista") }, lista)).toBe("Equipe · Estilista");
  });
  // Seção Modelista (dez/2026): a linha de modelista mora na seção "Modelista", não na "Equipe" — o banner tem de apontar para onde ela está.
  // A numeração é a densa por tipo (a mesma que a seção mostra) e o nome do tipo segue o rótulo da loja.
  it("conflito numa linha de MODELISTA: o banner aponta a seção Modelista (não a Equipe), com a numeração densa e o rótulo da loja", () => {
    const duas = idx([L("A", "modelista", "m1"), L("B", "piloteiro", "p1"), L("C", "modelista", "m2")]);
    expect(rotuloConflitoEquipe({ path: "linha:C", meu: duas[2], dele: duas[2] }, duas)).toBe("Modelista · Modelista 2");
    const daLoja = (t: string) => (t === "modelista" ? "Modelagista" : t);
    expect(rotuloConflitoEquipe({ path: "linha:A", meu: duas[0], dele: duas[0] }, duas, daLoja)).toBe("Modelista · Modelagista 1");
    // o piloteiro do meio segue na Equipe, com a numeração do SEU tipo
    expect(rotuloConflitoEquipe({ path: "linha:B", meu: duas[1], dele: duas[1] }, duas, daLoja)).toBe("Equipe · piloteiro 1");
  });
  it("modelista que EU removi (fora do rascunho): ainda é da seção Modelista, só com o tipo", () => {
    expect(rotuloConflitoEquipe({ path: "linha:Z", meu: null, dele: L("Z", "modelista") }, lista)).toBe("Modelista · Modelista");
    expect(rotuloConflitoEquipe({ path: "linha:Z", meu: L("Z", " modelista "), dele: null }, lista)).toBe("Modelista · Modelista");
  });
  it("resumo legível da linha (e do 'removida')", () => {
    expect(resumoLinhaEquipe(L("B", "piloteiro", "p1", "2026-12-09"), nomes)).toBe("Piloteiro · Paula · 09/12/2026");
    expect(resumoLinhaEquipe(L("A", "modelista", "m1"), nomes)).toBe("Modelista · Marta");
    expect(resumoLinhaEquipe(null, nomes)).toBe("removida");
  });
});

describe("retry do P0409 (prepararRetryP0409) com a equipe por linha", () => {
  type D = { nome: string; colaboradores: LinhaColaborador[] };
  const b: D = { nome: "V", colaboradores: base };

  it("outra pessoa mexeu em OUTRA linha (ids trocados): mescla e RETENTA com o rascunho mesclado", () => {
    const live: D = { ...b, colaboradores: idx(base.map((l) => (l.id === "A" ? { ...l, colaborador_id: "m9" } : l))) };
    const fresh: D = { ...b, colaboradores: recriar(idx(base.map((l) => (l.id === "C" ? { ...l, data: "2026-12-20" } : l)))) };
    const r = prepararRetryP0409({ base: b, live, fresh, touched: new Set(["colaboradores"]), touchedIdsEquipe: new Set(["A"]), bomConflito: false });
    expect(r.podeRetentar).toBe(true);
    expect(r.conflitos).toEqual([]);
    expect(r.proximoDraft.colaboradores.find((l) => l.id === "A")?.colaborador_id).toBe("m9");
    expect(r.proximoDraft.colaboradores.find((l) => l.id === "C")?.data).toBe("2026-12-20");
  });

  it("os dois mexeram na MESMA linha: conflito de linha, NÃO retenta", () => {
    const live: D = { ...b, colaboradores: idx(base.map((l) => (l.id === "B" ? { ...l, data: "2026-12-09" } : l))) };
    const fresh: D = { ...b, colaboradores: recriar(idx(base.map((l) => (l.id === "B" ? { ...l, data: "2026-12-11" } : l)))) };
    const r = prepararRetryP0409({ base: b, live, fresh, touched: new Set(["colaboradores"]), touchedIdsEquipe: new Set(["B"]), bomConflito: false });
    expect(r.podeRetentar).toBe(false);
    expect(r.conflitos.map((c) => c.path)).toEqual(["linha:B"]);
  });

  it("sem `touchedIdsEquipe` (chamada antiga) segue o merge por campo de antes", () => {
    const live: D = { ...b, nome: "Meu" };
    const fresh: D = { ...b, nome: "Dele" };
    const r = prepararRetryP0409({ base: b, live, fresh, touched: new Set(["nome"]), bomConflito: false });
    expect(r.conflitos.map((c) => c.path)).toEqual(["nome"]);
  });
});

// Seção Modelista (dez/2026): a lista da seção Modelista e a da Equipe são a MESMA `draft.colaboradores` (só outra visão por tipo) — o merge
// por linha não sabe de seção. Quem mexe na modelista numa aba e quem mexe no piloteiro noutra NÃO se atropelam.
describe("seção Modelista × Equipe — mesma lista, merge por linha sem conflito", () => {
  const b2 = idx([L("A", "modelista", "m1"), L("B", "piloteiro", "p1", "2026-12-01")]);

  it("EU troco a pessoa da modelista A e o SERVIDOR troca a data do piloteiro B: o merge adota as duas mudanças, sem conflito", () => {
    const draft = idx(b2.map((l) => (l.id === "A" ? { ...l, colaborador_id: "m9" } : l)));
    const fresh = idx(b2.map((l) => (l.id === "B" ? { ...l, data: "2026-12-20" } : l)));
    const r = mesclarEquipe({ base: b2, draft, fresh, touchedIds: new Set(["A"]) });
    expect(r.conflitos).toEqual([]);
    expect(r.linhas.find((l) => l.id === "A")?.colaborador_id).toBe("m9"); // a minha (seção Modelista)
    expect(r.linhas.find((l) => l.id === "B")?.data).toBe("2026-12-20"); // a do servidor (Equipe)
    expect(ids(r.linhas)).toEqual(["A", "B"]);
  });

  it("o mesmo, com o servidor RECRIANDO as linhas (ids trocados) e passando pelo mergeDraftComEquipe (o que o Sheet usa)", () => {
    type D = { nome: string; colaboradores: LinhaColaborador[] };
    const bd: D = { nome: "V", colaboradores: b2 };
    const draft: D = { ...bd, colaboradores: idx(b2.map((l) => (l.id === "A" ? { ...l, colaborador_id: "m9" } : l))) };
    const fresh: D = { ...bd, colaboradores: recriar(idx(b2.map((l) => (l.id === "B" ? { ...l, data: "2026-12-20" } : l)))) };
    const r = mergeDraftComEquipe({ base: bd, draft, fresh, touched: new Set(["colaboradores"]), touchedIdsEquipe: new Set(["A"]) });
    expect(r.conflitos).toEqual([]);
    expect(r.valor.colaboradores.find((l) => l.id === "A")?.colaborador_id).toBe("m9");
    expect(r.valor.colaboradores.find((l) => l.id === "B")?.data).toBe("2026-12-20");
    expect(ids(r.valor.colaboradores)).toEqual(["A", "B"]);
  });

  it("os DOIS mexem na MESMA modelista: conflito de linha (o banner do topo cobre as 2 seções)", () => {
    const draft = idx(b2.map((l) => (l.id === "A" ? { ...l, colaborador_id: "m9" } : l)));
    const fresh = idx(b2.map((l) => (l.id === "A" ? { ...l, colaborador_id: "m8" } : l)));
    const r = mesclarEquipe({ base: b2, draft, fresh, touchedIds: new Set(["A"]) });
    expect(r.conflitos.map((c) => c.path)).toEqual(["linha:A"]);
  });
});
