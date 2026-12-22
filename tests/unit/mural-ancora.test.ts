// Mural — Task 12: a ÂNCORA do adesivo (parte PURA; sem DOM nem React). O adesivo "gruda" no painel da subcoleção onde foi colado (posição relativa ao canto do painel) ou, fora de
// qualquer painel, na faixa da coleção (desenho § 5.6). Todas as medidas são em coordenadas do QUADRO (sem zoom). Molde: `mural-vista.test.ts`.
import { describe, it, expect } from "vitest";
import {
  ancoraParaPonto, chaveDaAncoraDoAdesivo, destinoDaAncora, lugarDoAdesivo, pontoParaAncora, telaParaQuadro, type Retangulo,
} from "@/lib/mural/ancora";
import { chavePainel } from "@/lib/mural/organizar";
import type { FaixaMural } from "@/lib/mural/tipos";

const painel = (chave: string, x: number, y: number, w = 400, h = 300): Retangulo => ({ chave, x, y, w, h });

describe("pontoParaAncora", () => {
  it("ponto dentro do painel ancora no painel com o deslocamento do canto", () => {
    expect(pontoParaAncora({ x: 150, y: 80 }, [{ chave: "sub:a", x: 100, y: 50, w: 400, h: 300 }], [])).toEqual({ chave: "sub:a", dx: 50, dy: 30 });
  });

  it("fora de painel ancora na faixa (com o deslocamento do canto da faixa); fora de tudo = null", () => {
    const paineis = [painel("sub:a", 100, 50)];
    const faixas = [painel("faixa:id:c1", 0, 0, 1000, 800)];
    expect(pontoParaAncora({ x: 700, y: 600 }, paineis, faixas)).toEqual({ chave: "faixa:id:c1", dx: 700, dy: 600 });
    expect(pontoParaAncora({ x: 1500, y: 600 }, paineis, faixas)).toBeNull();
    expect(pontoParaAncora({ x: 5, y: 5 }, [], [])).toBeNull();
  });

  it("o painel vence a faixa que o contém (a zona mais interna decide)", () => {
    const r = pontoParaAncora({ x: 120, y: 60 }, [painel("sub:a", 100, 50)], [painel("faixa:id:c1", 0, 0, 1000, 800)]);
    expect(r).toEqual({ chave: "sub:a", dx: 20, dy: 10 });
  });

  it("a borda de cima/esquerda está dentro; a de baixo/direita não (meio-aberto): dois painéis encostados nunca disputam o mesmo ponto", () => {
    const a = painel("sub:a", 0, 0, 100, 100), b = painel("sub:b", 100, 0, 100, 100);
    expect(pontoParaAncora({ x: 0, y: 0 }, [a, b], [])?.chave).toBe("sub:a");
    expect(pontoParaAncora({ x: 100, y: 50 }, [a, b], [])?.chave).toBe("sub:b");
    expect(pontoParaAncora({ x: 200, y: 50 }, [a, b], [])).toBeNull();
  });

  it("ponto com número sem sentido (NaN, infinito) não ancora em lugar nenhum", () => {
    expect(pontoParaAncora({ x: Number.NaN, y: 10 }, [painel("sub:a", 0, 0)], [painel("faixa:id:c1", 0, 0, 1000, 800)])).toBeNull();
    expect(pontoParaAncora({ x: 10, y: Number.POSITIVE_INFINITY }, [painel("sub:a", 0, 0)], [])).toBeNull();
  });
});

describe("ancoraParaPonto", () => {
  it("acompanha o painel quando ele muda de lugar", () => {
    expect(ancoraParaPonto({ chave: "sub:a", dx: 50, dy: 30 }, [{ chave: "sub:a", x: 700, y: 50, w: 400, h: 300 }])).toEqual({ x: 750, y: 80 });
  });

  it("âncora que não está na tela (painel sumiu, outra seleção de coleções) = null", () => {
    expect(ancoraParaPonto({ chave: "sub:fora", dx: 1, dy: 1 }, [painel("sub:a", 0, 0)])).toBeNull();
    expect(ancoraParaPonto({ chave: "sub:a", dx: 1, dy: 1 }, [])).toBeNull();
  });

  it("ida e volta: o ponto que virou âncora volta ao mesmo ponto (com o painel no mesmo lugar)", () => {
    const paineis = [painel("sub:a", 123.5, 47.25)];
    const p = { x: 300.5, y: 200 };
    const a = pontoParaAncora(p, paineis, [])!;
    expect(ancoraParaPonto(a, paineis)).toEqual(p);
  });
});

describe("telaParaQuadro", () => {
  it("desfaz zoom e deslocamento", () => {
    expect(telaParaQuadro({ x: 100, y: 50 }, { zoom: 2, x: -100, y: -50 })).toEqual({ x: 100, y: 50 });
  });
  it("vista neutra devolve o mesmo ponto; o quadro à direita da tela (x > 0) recua", () => {
    expect(telaParaQuadro({ x: 30, y: 40 }, { zoom: 1, x: 0, y: 0 })).toEqual({ x: 30, y: 40 });
    expect(telaParaQuadro({ x: 300, y: 200 }, { zoom: 0.5, x: 100, y: 0 })).toEqual({ x: 400, y: 400 });
  });
  it("zoom sem sentido (zero, NaN) não divide por zero: devolve o ponto da tela como está", () => {
    expect(telaParaQuadro({ x: 30, y: 40 }, { zoom: 0, x: 5, y: 5 })).toEqual({ x: 30, y: 40 });
    expect(telaParaQuadro({ x: 30, y: 40 }, { zoom: Number.NaN, x: 5, y: 5 })).toEqual({ x: 30, y: 40 });
  });
});

describe("chaveDaAncoraDoAdesivo e destinoDaAncora (a ponte entre o adesivo gravado e o quadro)", () => {
  const faixa = (colecaoId: string | null, paineis: Array<{ sub: string | null; tipo?: "cadastrada" | "nao_cadastrada" | "sem_subcolecao"; nome?: string }>): FaixaMural => {
    const chave = colecaoId ? `id:${colecaoId}` : "txt:Verão 26";
    return {
      chave, colecaoId, nome: "FALL 27",
      paineis: paineis.map((p) => ({
        chave: chavePainel(chave, p.sub, p.nome ?? null), subcolecaoId: p.sub, nome: p.nome ?? "Painel", tipo: p.tipo ?? (p.sub ? "cadastrada" : "sem_subcolecao"), mes: null, blocos: [],
      })),
    };
  };

  it("adesivo com subcoleção ancora no painel `sub:<id>`; sem subcoleção (ou com a subcoleção apagada, SET NULL) ancora na faixa da coleção", () => {
    expect(chaveDaAncoraDoAdesivo({ colecaoId: "c1", subcolecaoId: "s1" })).toBe("sub:s1");
    expect(chaveDaAncoraDoAdesivo({ colecaoId: "c1", subcolecaoId: null })).toBe("faixa:id:c1");
  });

  it("o destino de uma âncora: painel de subcoleção cadastrada → (coleção, subcoleção); faixa → (coleção, null)", () => {
    const faixas = [faixa("c1", [{ sub: "s1" }, { sub: null }]), faixa("c2", [{ sub: "s9" }])];
    expect(destinoDaAncora(faixas, "sub:s1")).toEqual({ colecaoId: "c1", subcolecaoId: "s1" });
    expect(destinoDaAncora(faixas, "sub:s9")).toEqual({ colecaoId: "c2", subcolecaoId: "s9" });
    expect(destinoDaAncora(faixas, "faixa:id:c2")).toEqual({ colecaoId: "c2", subcolecaoId: null });
  });

  it("âncora que não existe, painel de subcoleção só em texto e coleção só em texto (sem id para a FK) não têm destino", () => {
    const faixas = [faixa("c1", [{ sub: null, tipo: "nao_cadastrada", nome: "Cápsula" }]), faixa(null, [])];
    expect(destinoDaAncora(faixas, "sub:nao-existe")).toBeNull();
    expect(destinoDaAncora(faixas, "solta:id:c1:Cápsula")).toBeNull();
    expect(destinoDaAncora(faixas, "faixa:txt:Verão 26")).toBeNull();
  });
});

describe("lugarDoAdesivo (o que colar/soltar grava: coleção, subcoleção e o deslocamento do canto)", () => {
  const faixa = (colecaoId: string | null, subs: string[]): FaixaMural => {
    const chave = colecaoId ? `id:${colecaoId}` : "txt:Verão 26";
    return {
      chave, colecaoId, nome: "FALL 27",
      paineis: subs.map((s) => ({ chave: chavePainel(chave, s), subcolecaoId: s, nome: s, tipo: "cadastrada" as const, mes: null, blocos: [] })),
    };
  };
  const faixasRet = [painel("faixa:id:c1", 0, 0, 1000, 800), painel("faixa:txt:Verão 26", 1100, 0, 500, 800)];
  const paineisRet = [painel("sub:s1", 100, 50)];

  it("dentro do painel de subcoleção: (coleção, subcoleção) e o deslocamento do canto do painel", () => {
    expect(lugarDoAdesivo({ x: 150, y: 80 }, paineisRet, faixasRet, [faixa("c1", ["s1"])])).toEqual({ lugar: { colecaoId: "c1", subcolecaoId: "s1", x: 50, y: 30 } });
  });
  it("na faixa, fora dos painéis: subcoleção nula e o deslocamento do canto da faixa", () => {
    expect(lugarDoAdesivo({ x: 700, y: 600 }, paineisRet, faixasRet, [faixa("c1", ["s1"])])).toEqual({ lugar: { colecaoId: "c1", subcolecaoId: null, x: 700, y: 600 } });
  });
  it("fora de tudo = `fora`; coleção só em texto (sem id) = `sem_cadastro`", () => {
    expect(lugarDoAdesivo({ x: 1050, y: 10 }, paineisRet, faixasRet, [faixa("c1", ["s1"])])).toEqual({ motivo: "fora" });
    expect(lugarDoAdesivo({ x: 1200, y: 100 }, paineisRet, faixasRet, [faixa("c1", ["s1"]), faixa(null, [])])).toEqual({ motivo: "sem_cadastro" });
  });
});
