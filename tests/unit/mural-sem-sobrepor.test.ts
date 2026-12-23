// Mural — Task 12R3: os adesivos NUNCA se sobrepõem (parte PURA de `src/lib/mural/sem-sobrepor.ts`; sem DOM nem React). Tudo em coordenadas do QUADRO (sem zoom). Molde: `mural-ancora.test.ts` e `mural-estica.test.ts`.
// A regra: 8 px de folga entre dois adesivos; mover e criar vão para o lugar livre MAIS PERTO do ponto pedido (com o corpo inteiro na faixa da mesma coleção; sem lugar = null); esticar para onde encosta no vizinho (sem encolher);
// o que nasce sem gesto (o painel que cresce) é resolvido no DESENHO: a nota mais antiga fica e a mais nova vai para o lugar livre mais perto (Task 12R3, rodada 1: tamanho padrão fixo 176 × 104, M1, M2, M4 e I1).
import { describe, it, expect } from "vitest";
import type { Retangulo } from "@/lib/mural/ancora";
import { chavePainel } from "@/lib/mural/organizar";
import {
  FOLGA_ADESIVOS, FOLGA_GRAVADA_MIN, MEDIDA_ADESIVO_NOVO, acharLugarDoAdesivo, areaDaColecao, caixasDosAdesivos, jaSobrepoe, limitarTamanhoPelosVizinhos, lugarLivreMaisPerto, maisAntigoPrimeiro, medidaDoAdesivo, posicoesDesenhadas,
  sobrepoe, type Caixa,
} from "@/lib/mural/sem-sobrepor";
import { ADESIVO_ALTURA_MIN, ADESIVO_ALTURA_PADRAO, ADESIVO_LARGURA_PADRAO, type FaixaMural, type MuralAdesivo } from "@/lib/mural/tipos";

const caixa = (x: number, y: number, w = 176, h = 96): Caixa => ({ x, y, w, h });
const T = { w: 176, h: 96 };
const AREA = caixa(0, 0, 2000, 1500);
const adesivo = (id: string, over: Partial<MuralAdesivo> = {}): MuralAdesivo => ({
  id, colecaoId: "c1", subcolecaoId: null, x: 0, y: 0, texto: "oi", cor: "amarelo", autorId: "u1", autorNome: "Ana", rev: 1, largura: null, altura: null, criadoEm: "2026-12-20T10:00:00+00:00", ...over,
});

describe("Mural — adesivos sem sobreposição: o retângulo cheio de um adesivo", () => {
  it("a folga é de 8 px", () => {
    expect(FOLGA_ADESIVOS).toBe(8);
  });

  it("o tamanho padrão é FIXO: 176 × 104 (a altura ≥ 96 e múltiplo de 8); o texto não entra na conta, nem o tamanho do texto", () => {
    expect(ADESIVO_LARGURA_PADRAO).toBe(176);
    expect(ADESIVO_ALTURA_PADRAO).toBe(104);
    expect(ADESIVO_ALTURA_PADRAO).toBeGreaterThanOrEqual(ADESIVO_ALTURA_MIN);
    expect(ADESIVO_ALTURA_PADRAO % 8).toBe(0);
    expect(medidaDoAdesivo(adesivo("a", { texto: "oi" }))).toEqual({ w: 176, h: 104 });
    expect(medidaDoAdesivo(adesivo("a", { texto: "x".repeat(500) }))).toEqual({ w: 176, h: 104 });
    expect(medidaDoAdesivo(adesivo("a", { texto: "um\ndois\n\ntrês\nquatro\ncinco" }))).toEqual({ w: 176, h: 104 });
  });

  it("com tamanho guardado vale o guardado; só uma das medidas (o servidor nunca grava assim) ou medida sem sentido valem o padrão, como a nota desenha", () => {
    expect(medidaDoAdesivo(adesivo("a", { largura: 300, altura: 200, texto: "x".repeat(500) }))).toEqual({ w: 300, h: 200 });
    expect(medidaDoAdesivo(adesivo("a", { largura: 300, altura: null }))).toEqual({ w: 176, h: 104 });
    expect(medidaDoAdesivo(adesivo("a", { largura: null, altura: 200 }))).toEqual({ w: 176, h: 104 });
    expect(medidaDoAdesivo(adesivo("a", { largura: Number.NaN, altura: 200 }))).toEqual({ w: 176, h: 104 });
  });

  it("o adesivo NOVO (sem texto ainda) ocupa o tamanho padrão: o que a nota nova desenha", () => {
    expect(MEDIDA_ADESIVO_NOVO).toEqual({ w: 176, h: 104 });
    expect(MEDIDA_ADESIVO_NOVO).toEqual(medidaDoAdesivo(adesivo("a")));
  });

  it("sobrepoe: a folga conta; encostar na folga exata (8 px) é livre", () => {
    const a = caixa(0, 0, 100, 100);
    expect(sobrepoe(a, caixa(50, 50, 100, 100))).toBe(true);
    expect(sobrepoe(a, caixa(100, 0, 100, 100))).toBe(true);     // encostados (0 px): sobrepõe, falta a folga
    expect(sobrepoe(a, caixa(107, 0, 100, 100))).toBe(true);     // 7 px: ainda pega
    expect(sobrepoe(a, caixa(108, 0, 100, 100))).toBe(false);    // 8 px exatos: livre
    expect(sobrepoe(a, caixa(0, 108, 100, 100))).toBe(false);
    expect(sobrepoe(a, caixa(-108, 0, 100, 100))).toBe(false);
    expect(sobrepoe(a, caixa(-107, 0, 100, 100))).toBe(true);
  });

  it("M1: o que já está GRAVADO é julgado com 7,5 px (a folga menos o arredondamento da gravação): 7,5 de vão é livre, 7,49 sobrepõe", () => {
    expect(FOLGA_GRAVADA_MIN).toBe(7.5);
    const a = caixa(0, 0, 100, 100);
    expect(jaSobrepoe(a, caixa(107.5, 0, 100, 100))).toBe(false);
    expect(jaSobrepoe(a, caixa(107.49, 0, 100, 100))).toBe(true);
    expect(jaSobrepoe(a, caixa(0, 107.5, 100, 100))).toBe(false);
    expect(jaSobrepoe(a, caixa(0, 107.49, 100, 100))).toBe(true);
    // a conta que ACHA lugar continua pedindo os 8 px cheios
    expect(sobrepoe(a, caixa(107.5, 0, 100, 100))).toBe(true);
  });
});

describe("Mural — adesivos sem sobreposição: a idade (maisAntigoPrimeiro)", () => {
  const com = (id: string, criadoEm: string | null) => ({ id, criadoEm });
  it("o mais antigo vem primeiro; o empate é do texto cru (microssegundos) e depois do id; sem `criadoEm` conta como o mais antigo", () => {
    expect(maisAntigoPrimeiro(com("b", "2026-12-20T10:00:00+00:00"), com("a", "2026-12-21T10:00:00+00:00"))).toBeLessThan(0);
    expect(maisAntigoPrimeiro(com("a", "2026-12-21T10:00:00+00:00"), com("b", "2026-12-20T10:00:00+00:00"))).toBeGreaterThan(0);
    expect(maisAntigoPrimeiro(com("b", "2026-12-20T10:00:00.000100+00:00"), com("a", "2026-12-20T10:00:00.000200+00:00"))).toBeLessThan(0);   // o mesmo milissegundo
    expect(maisAntigoPrimeiro(com("a", "2026-12-20T10:00:00+00:00"), com("b", "2026-12-20T10:00:00+00:00"))).toBeLessThan(0);                 // empate: o id
    expect(maisAntigoPrimeiro(com("z", null), com("a", "2026-12-20T10:00:00+00:00"))).toBeLessThan(0);
    expect(maisAntigoPrimeiro(com("a", null), com("b", null))).toBeLessThan(0);
    expect(maisAntigoPrimeiro(com("a", "2026-12-20T10:00:00+00:00"), com("a", "2026-12-20T10:00:00+00:00"))).toBe(0);
  });
});

describe("Mural — adesivos sem sobreposição: caixasDosAdesivos (de onde vêm os vizinhos)", () => {
  const retangulos: Retangulo[] = [
    { chave: "faixa:id:c1", x: 100, y: 50, w: 1000, h: 800 },
    { chave: "sub:s1", x: 200, y: 300, w: 400, h: 300 },
  ];

  it("resolve a âncora de cada adesivo (painel da subcoleção ou faixa) para coordenadas do quadro, com o tamanho cheio", () => {
    const lista = [adesivo("a", { x: 10, y: 20, largura: 300, altura: 200 }), adesivo("b", { subcolecaoId: "s1", x: 5, y: 6 })];
    expect(caixasDosAdesivos(lista, retangulos)).toEqual([{ x: 110, y: 70, w: 300, h: 200 }, { x: 205, y: 306, w: 176, h: 104 }]);
  });

  it("com `posicoes` (onde a nota é DESENHADA) o canto vem de lá, não da âncora; a nota que não está no mapa cai na âncora", () => {
    const lista = [adesivo("a", { x: 10, y: 20 }), adesivo("b", { x: 400, y: 20 })];
    const posicoes = new Map([["a", { x: 777, y: 888 }]]);
    expect(caixasDosAdesivos(lista, retangulos, null, posicoes)).toEqual([{ x: 777, y: 888, w: 176, h: 104 }, { x: 500, y: 70, w: 176, h: 104 }]);
    expect(caixasDosAdesivos(lista, retangulos, "a", posicoes)).toEqual([{ x: 500, y: 70, w: 176, h: 104 }]);
  });

  it("o próprio adesivo não conta como vizinho (`ignorarId`)", () => {
    const lista = [adesivo("a", { x: 10, y: 20 }), adesivo("b", { x: 400, y: 20 })];
    expect(caixasDosAdesivos(lista, retangulos, "a")).toHaveLength(1);
    expect(caixasDosAdesivos(lista, retangulos, "a")[0].x).toBe(500);
  });

  it("o adesivo cuja âncora não está na tela não é desenhado e não atrapalha", () => {
    const lista = [adesivo("a", { colecaoId: "outra" }), adesivo("b", { subcolecaoId: "sumiu" })];
    expect(caixasDosAdesivos(lista, retangulos)).toEqual([]);   // a faixa da coleção "outra" e o painel `sub:sumiu` não estão medidos
  });

  it("não há o que o RECOLHIDO mude: a conta lê só o dado gravado (a vista de quem recolheu não entra), então o adesivo recolhido conta pelo tamanho CHEIO", () => {
    const grande = adesivo("a", { x: 0, y: 0, largura: 400, altura: 300 });
    expect(caixasDosAdesivos([grande], retangulos)).toEqual([{ x: 100, y: 50, w: 400, h: 300 }]);
    // um adesivo que cai dentro dos 400 × 300 do recolhido é deslocado, mesmo a etiqueta sendo bem menor
    const livre = lugarLivreMaisPerto({ x: 300, y: 150 }, T, caixasDosAdesivos([grande], retangulos), AREA);
    expect(livre).not.toBeNull();
    expect(sobrepoe({ ...livre!, ...T }, caixa(100, 50, 400, 300))).toBe(false);
  });
});

describe("Mural — adesivos sem sobreposição: lugarLivreMaisPerto", () => {
  it("sem vizinhos devolve o próprio alvo", () => {
    expect(lugarLivreMaisPerto({ x: 300, y: 200 }, T, [], AREA)).toEqual({ x: 300, y: 200 });
  });

  it("vizinho longe (folga de 8 px ou mais) não desloca nada", () => {
    expect(lugarLivreMaisPerto({ x: 300, y: 200 }, T, [caixa(300 + 176 + 8, 200)], AREA)).toEqual({ x: 300, y: 200 });
    expect(lugarLivreMaisPerto({ x: 300, y: 200 }, T, [caixa(300 + 176 + 7, 200)], AREA)).not.toEqual({ x: 300, y: 200 });
  });

  it("vizinho em cima: desloca o MÍNIMO e encosta a 8 px dele (para o lado em que a saída é mais curta)", () => {
    // o alvo cai um pouco abaixo do canto do vizinho: sair por baixo (+9+96−…) é mais perto que pelos lados
    const v = caixa(300, 200);
    expect(lugarLivreMaisPerto({ x: 300, y: 260 }, T, [v], AREA)).toEqual({ x: 300, y: 200 + 96 + 8 });
    // o alvo cai à direita do centro do vizinho: sai pela direita
    expect(lugarLivreMaisPerto({ x: 440, y: 200 }, T, [v], AREA)).toEqual({ x: 300 + 176 + 8, y: 200 });
    // à esquerda: pela esquerda
    expect(lugarLivreMaisPerto({ x: 200, y: 200 }, T, [v], AREA)).toEqual({ x: 300 - 8 - 176, y: 200 });
    // mais para cima do que para baixo: por cima
    expect(lugarLivreMaisPerto({ x: 300, y: 150 }, T, [v], AREA)).toEqual({ x: 300, y: 200 - 8 - 96 });
  });

  it("o lugar achado nunca sobrepõe ninguém e é o MAIS PERTO: o 1º 'anel' com vaga não é necessariamente o melhor (o canto do anel está mais longe que o meio do seguinte)", () => {
    // dois vizinhos formam um corredor: o ponto mais perto fica depois do canto de um deles
    const outros = [caixa(300, 200), caixa(300, 304, 176, 96)];
    const r = lugarLivreMaisPerto({ x: 330, y: 250 }, T, outros, AREA)!;
    expect(outros.some((o) => sobrepoe({ ...r, ...T }, o))).toBe(false);
    // nenhum ponto livre (varredura de 1 em 1 px) é mais perto que o achado
    const d = (p: { x: number; y: number }) => Math.hypot(p.x - 330, p.y - 250);
    let melhor = Infinity;
    for (let x = 0; x <= 1000; x++) for (let y = 0; y <= 600; y++) if (!outros.some((o) => sobrepoe({ x, y, ...T }, o))) melhor = Math.min(melhor, d({ x, y }));
    expect(d(r)).toBeLessThanOrEqual(melhor + 1e-9);
  });

  it("o pedido livre fica onde está (só o canto preso dentro da faixa, como sempre); o lugar ACHADO leva o corpo INTEIRO para dentro dela (M4)", () => {
    const limites = caixa(100, 100, 400, 300);   // x de 100 a 500, y de 100 a 400
    expect(lugarLivreMaisPerto({ x: 50, y: 50 }, T, [], limites)).toEqual({ x: 100, y: 100 });
    expect(lugarLivreMaisPerto({ x: 900, y: 900 }, T, [], limites)).toEqual({ x: 499, y: 399 });
    // o canto livre na borda direita passa da faixa: sem vizinho, vale o pedido (a pessoa pôs ali)
    expect(lugarLivreMaisPerto({ x: 450, y: 150 }, T, [], limites)).toEqual({ x: 450, y: 150 });
    // …mas se precisa PROCURAR, o corpo todo cabe: x ≤ 500 − 176 = 324 e y ≤ 400 − 96 = 304
    const r = lugarLivreMaisPerto({ x: 450, y: 150 }, T, [caixa(450, 150)], limites)!;
    expect(r).not.toBeNull();
    expect(r.x).toBeGreaterThanOrEqual(100); expect(r.y).toBeGreaterThanOrEqual(100);
    expect(r.x + T.w).toBeLessThanOrEqual(500); expect(r.y + T.h).toBeLessThanOrEqual(400);
    expect(sobrepoe({ ...r, ...T }, caixa(450, 150))).toBe(false);
  });

  it("M4: a nota deslocada na borda direita NÃO nasce pendurada na faixa vizinha: o lugar achado encosta na borda de dentro (x = 500 − 176) e não passa dela", () => {
    const limites = caixa(100, 100, 400, 300);
    // o vizinho ocupa a coluna do meio; o lugar livre mais perto do pedido (440, 200) pelo canto seria à direita dele (x = 308 + 8 = 316 … ou além), que deixaria o corpo passar de x = 500
    const outros = [caixa(250, 100, 100, 300)];   // x de 250 a 350, a faixa toda na altura
    const r = lugarLivreMaisPerto({ x: 300, y: 200 }, T, outros, limites);
    // à direita do vizinho só sobram 500 − 358 = 142 px (< 176): não cabe; à esquerda: 250 − 8 − 100 = 142 (< 176) também não: não há lugar
    expect(r).toBeNull();
    // se o vizinho encolhe, passa a caber à direita, com o corpo dentro
    const r2 = lugarLivreMaisPerto({ x: 260, y: 200 }, T, [caixa(250, 100, 40, 300)], limites)!;
    expect(r2).toEqual({ x: 250 + 40 + 8, y: 200 });
    expect(r2.x + T.w).toBeLessThanOrEqual(500);
  });

  it("M4: a faixa MENOR que a nota em algum eixo não comporta o adesivo inteiro: sobre outro adesivo = null (a tela avisa); livre, vale o pedido", () => {
    const estreita = caixa(100, 100, 150, 600);   // 150 de largura < 176
    expect(lugarLivreMaisPerto({ x: 120, y: 200 }, T, [caixa(120, 200)], estreita)).toBeNull();
    expect(lugarLivreMaisPerto({ x: 120, y: 200 }, T, [], estreita)).toEqual({ x: 120, y: 200 });
    const baixa = caixa(100, 100, 600, 80);       // 80 de altura < 96
    expect(lugarLivreMaisPerto({ x: 120, y: 120 }, T, [caixa(120, 120)], baixa)).toBeNull();
  });

  it("sem espaço livre na área = null", () => {
    const limites = caixa(0, 0, 100, 100);
    // um vizinho gigante cobre a área toda (com a folga)
    expect(lugarLivreMaisPerto({ x: 10, y: 10 }, T, [caixa(-200, -200, 600, 600)], limites)).toBeNull();
    expect(lugarLivreMaisPerto({ x: 10, y: 10 }, T, [], { x: 0, y: 0, w: 0, h: 50 })).toBeNull();
    expect(lugarLivreMaisPerto({ x: Number.NaN, y: 10 }, T, [], limites)).toBeNull();
  });

  it("a ordem dos vizinhos não muda a resposta (empate: o de cima, depois o da esquerda)", () => {
    const outros = [caixa(300, 200), caixa(500, 200), caixa(300, 400), caixa(500, 400)];
    const a = lugarLivreMaisPerto({ x: 400, y: 300 }, T, outros, AREA);
    const b = lugarLivreMaisPerto({ x: 400, y: 300 }, T, [...outros].reverse(), AREA);
    expect(a).toEqual(b);
  });

  it("propriedade: em 150 quadros sorteados, o resultado é livre, tem o corpo DENTRO dos limites e é tão perto quanto o melhor ponto inteiro da varredura de 1 em 1 px sobre o MESMO domínio (null só quando a varredura não acha nada)", () => {
    let s = 12345;
    const rnd = (n: number) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % n; };
    const limites = caixa(0, 0, 420, 300);
    for (let i = 0; i < 150; i++) {
      const n = 1 + rnd(6);
      const outros: Caixa[] = Array.from({ length: n }, () => caixa(rnd(500) - 40, rnd(360) - 40, 128 + rnd(120), 96 + rnd(100)));
      const tam = { w: 128 + rnd(100), h: 96 + rnd(60) };
      const alvo = { x: rnd(420), y: rnd(300) };
      const r = lugarLivreMaisPerto(alvo, tam, outros, limites);
      // o pedido (canto preso na faixa) livre vale como está
      if (!outros.some((o) => sobrepoe({ ...alvo, ...tam }, o))) { expect(r).toEqual(alvo); continue; }
      // senão: só os cantos com o corpo inteiro na faixa (x de 0 a 420 − w, y de 0 a 300 − h)
      let melhor = Infinity;
      for (let x = 0; x <= limites.w - tam.w; x++) for (let y = 0; y <= limites.h - tam.h; y++) {
        if (outros.some((o) => sobrepoe({ x, y, ...tam }, o))) continue;
        melhor = Math.min(melhor, Math.hypot(x - alvo.x, y - alvo.y));
      }
      if (r === null) { expect(melhor).toBe(Infinity); continue; }
      expect(outros.some((o) => sobrepoe({ ...r, ...tam }, o))).toBe(false);
      expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + tam.w).toBeLessThanOrEqual(limites.w);
      expect(r.y).toBeGreaterThanOrEqual(0); expect(r.y + tam.h).toBeLessThanOrEqual(limites.h);
      expect(Math.hypot(r.x - alvo.x, r.y - alvo.y)).toBeLessThanOrEqual(melhor + 1e-9);
    }
  });
});

// ── as faixas e painéis do quadro de mentira: a coleção c1 tem a faixa e o painel da subcoleção s1; a coleção c2 tem só a faixa; a "txt" é só texto (sem id) ──
const faixaDe = (chave: string, colecaoId: string | null, paineis: FaixaMural["paineis"] = []): FaixaMural => ({ chave, colecaoId, nome: chave, paineis });
const painelDe = (subcolecaoId: string): FaixaMural["paineis"][number] => ({ chave: chavePainel("id:c1", subcolecaoId), subcolecaoId, nome: "Fall 1", tipo: "cadastrada", mes: null, blocos: [] });
const FAIXAS: FaixaMural[] = [faixaDe("id:c1", "c1", [painelDe("s1")]), faixaDe("id:c2", "c2"), faixaDe("txt:Solta", null)];
const MEDIDAS = {
  paineis: [{ chave: chavePainel("id:c1", "s1"), x: 100, y: 400, w: 400, h: 300 }] as Retangulo[],
  faixas: [
    { chave: chavePainel("id:c1", null), x: 0, y: 0, w: 1000, h: 800 },
    { chave: chavePainel("id:c2", null), x: 1032, y: 0, w: 600, h: 800 },
    { chave: chavePainel("txt:Solta", null), x: 1664, y: 0, w: 600, h: 800 },
  ] as Retangulo[],
};

describe("Mural — adesivos sem sobreposição: acharLugarDoAdesivo (mover e criar)", () => {
  it("sem vizinhos: o lugar pedido, como `lugarDoAdesivo` o grava (âncora + deslocamento)", () => {
    const r = acharLugarDoAdesivo({ x: 150, y: 450 }, T, [], MEDIDAS, FAIXAS);
    expect(r).toEqual({ lugar: { colecaoId: "c1", subcolecaoId: "s1", x: 50, y: 50 } });
  });

  it("o ponto cai sobre outro adesivo: vai para o lugar livre mais perto, encostando a 8 px dele", () => {
    const vizinho = adesivo("v", { x: 150, y: 50, largura: 200, altura: 100 });   // faixa da c1: canto em (150, 50), vai até (350, 150)
    const r = acharLugarDoAdesivo({ x: 160, y: 60 }, T, [vizinho], MEDIDAS, FAIXAS);
    expect("lugar" in r).toBe(true);
    if (!("lugar" in r)) return;
    // o mais perto é pela esquerda (160−150 = 10 px do canto: sair para a esquerda anda 10 + 176 + 8… ou por cima/baixo; confere por propriedade)
    expect(r.lugar.colecaoId).toBe("c1");
    const novo = { x: r.lugar.subcolecaoId ? 100 + r.lugar.x : r.lugar.x, y: r.lugar.subcolecaoId ? 400 + r.lugar.y : r.lugar.y };
    expect(sobrepoe({ ...novo, ...T }, caixa(150, 50, 200, 100))).toBe(false);
  });

  it("o adesivo movido não é vizinho de si mesmo: soltar sobre o PRÓPRIO lugar antigo vale", () => {
    const a = adesivo("a", { x: 150, y: 50, largura: 200, altura: 100 });
    expect(acharLugarDoAdesivo({ x: 160, y: 60 }, { w: 200, h: 100 }, [a], MEDIDAS, FAIXAS, "a")).toEqual({ lugar: { colecaoId: "c1", subcolecaoId: null, x: 160, y: 60 } });
    // sem o `ignorarId` ele se desloca (é o caso de um adesivo NOVO colado em cima de um existente)
    const sem = acharLugarDoAdesivo({ x: 160, y: 60 }, { w: 200, h: 100 }, [a], MEDIDAS, FAIXAS);
    expect(sem).not.toEqual({ lugar: { colecaoId: "c1", subcolecaoId: null, x: 160, y: 60 } });
  });

  it("o lugar livre pode estar em outro painel da MESMA coleção: a âncora gravada é a do lugar novo", () => {
    // o vizinho ocupa a borda de cima do painel s1; o ponto livre mais perto fica acima dela, na faixa (sem subcoleção)
    const vizinho = adesivo("v", { subcolecaoId: "s1", x: 0, y: 0, largura: 400, altura: 100 });   // (100,400)–(500,500)
    const r = acharLugarDoAdesivo({ x: 150, y: 410 }, T, [vizinho], MEDIDAS, FAIXAS);
    expect("lugar" in r).toBe(true);
    if (!("lugar" in r)) return;
    expect(r.lugar.colecaoId).toBe("c1");
    // por cima: y = 400 − 8 − 96 = 296 (faixa da c1, canto em 0,0) ou por baixo: y = 508 (painel s1, dy = 108): vence o mais perto (por cima: 114 px; por baixo: 98 px)
    expect(r.lugar).toEqual({ colecaoId: "c1", subcolecaoId: "s1", x: 50, y: 108 });
  });

  it("os adesivos de OUTRA coleção também são vizinhos (o corpo do adesivo pode passar da borda da faixa), mas a nota deslocada fica com o corpo todo na faixa da PRÓPRIA coleção (M4)", () => {
    // faixa da c1 vai até x=1000 e a da c2 começa em 1032; o canto em x=990 com 176 de largura entra na c2, onde há um adesivo
    const naC2 = adesivo("o", { colecaoId: "c2", x: 20, y: 20, largura: 200, altura: 100 });   // (1052,20)–(1252,120)
    const r = acharLugarDoAdesivo({ x: 990, y: 30 }, T, [naC2], MEDIDAS, FAIXAS);
    expect("lugar" in r).toBe(true);
    if (!("lugar" in r)) return;
    expect(r.lugar.colecaoId).toBe("c1");
    expect(sobrepoe({ x: r.lugar.x, y: r.lugar.y, ...T }, caixa(1052, 20, 200, 100))).toBe(false);
    expect(r.lugar.x + T.w).toBeLessThanOrEqual(1000);   // a faixa da c1 acaba em 1000: o corpo todo dentro
    // sem o vizinho da c2 o pedido (canto em 990) está livre e vale como está: só o canto precisa estar na faixa
    expect(acharLugarDoAdesivo({ x: 990, y: 30 }, T, [], MEDIDAS, FAIXAS)).toEqual({ lugar: { colecaoId: "c1", subcolecaoId: null, x: 990, y: 30 } });
  });

  it("sem lugar livre na faixa da coleção: motivo 'sem_espaco' (a tela avisa e não grava)", () => {
    const muitos = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => adesivo(`m${i}${j}`, { x: i * 340, y: j * 280, largura: 340, altura: 280 })));   // cobre a faixa 1000 × 800 inteira
    expect(acharLugarDoAdesivo({ x: 500, y: 400 }, T, muitos, MEDIDAS, FAIXAS)).toEqual({ motivo: "sem_espaco" });
  });

  it("fora de qualquer faixa = 'fora'; coleção só em texto = 'sem_cadastro' (o mesmo de `lugarDoAdesivo`)", () => {
    expect(acharLugarDoAdesivo({ x: 5000, y: 5000 }, T, [], MEDIDAS, FAIXAS)).toEqual({ motivo: "fora" });
    expect(acharLugarDoAdesivo({ x: 1700, y: 100 }, T, [], MEDIDAS, FAIXAS)).toEqual({ motivo: "sem_cadastro" });
  });

  it("areaDaColecao: o retângulo da faixa da coleção; coleção que não está na tela = null", () => {
    expect(areaDaColecao("c2", FAIXAS, [...MEDIDAS.paineis, ...MEDIDAS.faixas])).toEqual({ x: 1032, y: 0, w: 600, h: 800 });
    expect(areaDaColecao("nada", FAIXAS, [...MEDIDAS.paineis, ...MEDIDAS.faixas])).toBeNull();
  });

  it("M1: o lugar já vem em INTEIROS (o que se confere é o que o banco guarda) e, com a âncora FRACIONÁRIA, o que sai depois de arredondar não sobrepõe nem é cortado ao esticar (folga ≥ 7,5)", () => {
    // a faixa da c1 começa em (0,4 ; 0,3): as coordenadas medidas na tela são fracionárias
    const medidas = { paineis: [] as Retangulo[], faixas: [{ chave: chavePainel("id:c1", null), x: 0.4, y: 0.3, w: 1000, h: 800 }] as Retangulo[] };
    const vizinho = adesivo("v", { x: 300, y: 200, largura: 200, altura: 120 });
    const caixaVizinho = caixa(300.4, 200.3, 200, 120);
    const pontos = [{ x: 310.3, y: 205.7 }, { x: 399.9, y: 250.1 }, { x: 495.6, y: 311.4 }, { x: 301.5, y: 190.2 }, { x: 250.2, y: 260.8 }, { x: 420.7, y: 100.5 }];
    for (const ponto of pontos) {
      const r = acharLugarDoAdesivo(ponto, T, [vizinho], medidas, FAIXAS, null);
      expect("lugar" in r).toBe(true);
      if (!("lugar" in r)) continue;
      expect(Number.isInteger(r.lugar.x) && Number.isInteger(r.lugar.y)).toBe(true);
      // volta: a caixa que a tela desenha = canto da faixa (fracionário) + o lugar gravado (inteiro)
      const nova: Caixa = { x: 0.4 + r.lugar.x, y: 0.3 + r.lugar.y, ...T };
      expect(jaSobrepoe(nova, caixaVizinho), JSON.stringify(ponto)).toBe(false);
      expect(sobrepoe(nova, caixaVizinho, FOLGA_GRAVADA_MIN)).toBe(false);
      // …e esticar a nova só em altura NÃO corta a largura do pedido por causa do vizinho que ela já tinha ao lado
      const esticada = limitarTamanhoPelosVizinhos({ x: nova.x, y: nova.y }, { largura: T.w, altura: T.h + 60 }, [caixaVizinho], FOLGA_ADESIVOS, { largura: T.w, altura: T.h });
      expect(esticada.largura).toBeGreaterThanOrEqual(T.w);
    }
  });
});

describe("Mural — adesivos sem sobreposição: posicoesDesenhadas (o que nasce sem gesto, resolvido no desenho; I1)", () => {
  const retangulos: Retangulo[] = [...MEDIDAS.paineis, ...MEDIDAS.faixas];
  const ANTIGO = "2026-12-01T10:00:00+00:00", NOVO = "2026-12-05T10:00:00+00:00", NOVISSIMO = "2026-12-09T10:00:00+00:00";
  const nota = (id: string, x: number, y: number, criadoEm: string | null, over: Partial<MuralAdesivo> = {}) => adesivo(id, { x, y, criadoEm, ...over });

  it("sem sobreposição pelo dado: todas as notas ficam no canto da âncora (nada muda)", () => {
    const lista = [nota("a", 300, 300, ANTIGO), nota("b", 600, 300, NOVO), nota("c", 300, 600, NOVISSIMO, { subcolecaoId: "s1", x: 20, y: 20 })];
    const p = posicoesDesenhadas(lista, retangulos, FAIXAS);
    expect(p.get("a")).toEqual({ x: 300, y: 300 });
    expect(p.get("b")).toEqual({ x: 600, y: 300 });
    expect(p.get("c")).toEqual({ x: 120, y: 420 });   // painel s1 em (100,400)
  });

  it("duas notas que se sobrepõem pelo dado: a mais ANTIGA fica onde está e a mais NOVA vai para o lugar livre mais perto (encostada a 8 px), dentro da faixa", () => {
    const lista = [nota("antiga", 300, 300, ANTIGO), nota("nova", 350, 320, NOVO)];
    const p = posicoesDesenhadas(lista, retangulos, FAIXAS);
    expect(p.get("antiga")).toEqual({ x: 300, y: 300 });
    // o mais perto de (350, 320): por baixo da antiga (300 + 104 + 8 = 412), no mesmo x
    expect(p.get("nova")).toEqual({ x: 350, y: 412 });
    expect(sobrepoe({ ...p.get("nova")!, w: 176, h: 104 }, caixa(300, 300, 176, 104))).toBe(false);
  });

  it("o resultado é igual em QUALQUER ordem de entrada (a idade decide, nunca a posição na lista)", () => {
    const base = [nota("a", 300, 300, ANTIGO), nota("b", 350, 320, NOVO), nota("c", 330, 340, NOVISSIMO), nota("d", 600, 300, NOVO, { id: "d" })];
    const esperado = posicoesDesenhadas(base, retangulos, FAIXAS);
    for (const ordem of [[...base].reverse(), [base[2], base[0], base[3], base[1]], [base[1], base[3], base[2], base[0]]]) {
      expect([...posicoesDesenhadas(ordem, retangulos, FAIXAS)].sort()).toEqual([...esperado].sort());
    }
    // nenhuma das 4 sobrepõe outra no desenho
    const caixas = base.map((n) => ({ ...esperado.get(n.id)!, w: 176, h: 104 }));
    for (let i = 0; i < caixas.length; i++) for (let j = i + 1; j < caixas.length; j++) expect(jaSobrepoe(caixas[i], caixas[j]), `${i}×${j}`).toBe(false);
  });

  it("empate de idade: o `id` decide quem fica; a mesma conta em qualquer ordem", () => {
    const lista = [nota("b", 300, 300, ANTIGO), nota("a", 310, 310, ANTIGO)];
    const p = posicoesDesenhadas(lista, retangulos, FAIXAS);
    expect(p.get("a")).toEqual({ x: 310, y: 310 });          // "a" < "b": é a mais antiga, fica
    expect(p.get("b")).not.toEqual({ x: 300, y: 300 });      // "b" sai do lugar
    expect(posicoesDesenhadas([...lista].reverse(), retangulos, FAIXAS)).toEqual(p);
  });

  it("sem `criadoEm` (cache antigo) a nota conta como a mais antiga; com `criadoEm`, a datada é a mais nova", () => {
    const p = posicoesDesenhadas([nota("a", 300, 300, ANTIGO), nota("z", 310, 310, null)], retangulos, FAIXAS);
    expect(p.get("z")).toEqual({ x: 310, y: 310 });
    expect(p.get("a")).not.toEqual({ x: 300, y: 300 });
  });

  it("a nota presa ao PAINEL e a presa à FAIXA que passam a se sobrepor quando o painel anda: a mais nova se afasta, sem mexer no dado", () => {
    const antes: Retangulo[] = [{ chave: chavePainel("id:c1", "s1"), x: 100, y: 400, w: 400, h: 300 }, ...MEDIDAS.faixas];
    const noPainel = nota("p", 20, 20, NOVO, { subcolecaoId: "s1" });      // (120,420) com o painel em (100,400)
    const naFaixa = nota("f", 250, 560, ANTIGO);                              // (250,560)–(426,664): 36 px abaixo da nota do painel (420–524), sem se tocarem
    expect(posicoesDesenhadas([noPainel, naFaixa], antes, FAIXAS).get("p")).toEqual({ x: 120, y: 420 });
    // o painel de cima cresceu e desceu 60 px: a nota do painel agora cai em (120, 480)–(296, 584) e bate na da faixa
    const depois: Retangulo[] = [{ chave: chavePainel("id:c1", "s1"), x: 100, y: 460, w: 400, h: 300 }, ...MEDIDAS.faixas];
    const p = posicoesDesenhadas([noPainel, naFaixa], depois, FAIXAS);
    expect(p.get("f")).toEqual({ x: 250, y: 560 });                           // a antiga fica
    const nova = p.get("p")!;
    expect(nova).not.toEqual({ x: 120, y: 480 });                              // a nova sai
    expect(sobrepoe({ ...nova, w: 176, h: 104 }, caixa(250, 560, 176, 104))).toBe(false);
    // o dado do adesivo não mudou
    expect([noPainel.x, noPainel.y, noPainel.subcolecaoId]).toEqual([20, 20, "s1"]);
  });

  it("sem lugar livre na faixa: a nota nova FICA onde está (e vira obstáculo para as seguintes)", () => {
    const pequena: Retangulo[] = [{ chave: chavePainel("id:c1", null), x: 0, y: 0, w: 200, h: 120 }];   // só cabe UMA nota de 176 × 104
    const p = posicoesDesenhadas([nota("a", 10, 5, ANTIGO), nota("b", 20, 10, NOVO)], pequena, FAIXAS);
    expect(p.get("a")).toEqual({ x: 10, y: 5 });
    expect(p.get("b")).toEqual({ x: 20, y: 10 });
  });

  it("nota cuja âncora não está na tela não entra; coleção sem faixa medida não desloca ninguém", () => {
    const p = posicoesDesenhadas([nota("a", 300, 300, ANTIGO), nota("fora", 0, 0, ANTIGO, { colecaoId: "outra" }), nota("b", 310, 310, NOVO, { colecaoId: "c2" })], retangulos, FAIXAS);
    expect([...p.keys()].sort()).toEqual(["a", "b"]);
    expect(p.get("a")).toEqual({ x: 300, y: 300 });
  });

  it("uma nota de OUTRA coleção também é obstáculo (o corpo passa da borda da faixa): a nova de uma coleção vai para o lugar livre dentro da faixa dela", () => {
    // faixa c1 até x = 1000; a nota ANTIGA da c2 em (1040, 50); a NOVA da c1 em (900, 50) tem o corpo até 1076 e bate na da c2 (1040 − 8 < 1076)
    const p = posicoesDesenhadas([nota("c2antiga", 8, 50, ANTIGO, { colecaoId: "c2" }), nota("c1nova", 900, 50, NOVO)], retangulos, FAIXAS);
    expect(p.get("c2antiga")).toEqual({ x: 1040, y: 50 });
    const nova = p.get("c1nova")!;
    expect(nova.x + 176).toBeLessThanOrEqual(1000);
    expect(sobrepoe({ ...nova, w: 176, h: 104 }, caixa(1040, 50, 176, 104))).toBe(false);
  });
});

describe("Mural — adesivos sem sobreposição: esticar para onde encosta no vizinho (limitarTamanhoPelosVizinhos)", () => {
  const canto = { x: 0, y: 0 };

  it("sem vizinhos: o tamanho pedido", () => {
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 200 }, [])).toEqual({ largura: 300, altura: 200 });
  });

  it("vizinho à direita: a largura PARA a 8 px dele; a altura segue livre", () => {
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 200 }, [caixa(200, 0, 100, 100)])).toEqual({ largura: 192, altura: 200 });
  });

  it("vizinho embaixo: a altura PARA a 8 px dele; a largura segue livre", () => {
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 200 }, [caixa(0, 150, 100, 100)])).toEqual({ largura: 300, altura: 142 });
  });

  it("vizinho na DIAGONAL: corta o eixo em que se tira menos do que se pediu", () => {
    // o vizinho começa em (200, 150): parar a largura em 192 tira 108; parar a altura em 142 tira 58 → a altura
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 200 }, [caixa(200, 150, 100, 100)])).toEqual({ largura: 300, altura: 142 });
    // pedindo bem mais de largura que de altura, o corte é na largura
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 200, altura: 380 }, [caixa(190, 100, 100, 100)])).toEqual({ largura: 182, altura: 380 });
  });

  it("o tamanho pedido que ainda não encosta fica como está; vizinho acima ou à esquerda nunca atrapalha", () => {
    expect(limitarTamanhoPelosVizinhos({ x: 300, y: 300 }, { largura: 200, altura: 150 }, [caixa(0, 0, 100, 100), caixa(200, 0, 300, 100)])).toEqual({ largura: 200, altura: 150 });
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 184, altura: 100 }, [caixa(192, 0, 100, 100)])).toEqual({ largura: 184, altura: 100 });   // sobra exatamente a folga de 8
  });

  it("nunca abaixo dos mínimos 128 × 96: o vizinho perto demais para caber o mínimo não limita (nem o já sobreposto)", () => {
    // o vizinho está a 100 px: pararia a largura em 92 (< 128) e a altura em −8: não dá para evitar, então não limita
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 200 }, [caixa(100, 0, 100, 100)])).toEqual({ largura: 300, altura: 200 });
    // o canto do adesivo já está DENTRO do vizinho (sobreposição antiga): não limita
    expect(limitarTamanhoPelosVizinhos({ x: 50, y: 50 }, { largura: 300, altura: 200 }, [caixa(0, 0, 200, 200)])).toEqual({ largura: 300, altura: 200 });
    // quase: a largura parar daria 122 (< 128), mas a altura pode parar em 112 (≥ 96): corta a altura
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 200 }, [caixa(130, 120, 100, 100)])).toEqual({ largura: 300, altura: 112 });
    // e o resultado respeita os mínimos
    const r = limitarTamanhoPelosVizinhos(canto, { largura: 128, altura: 96 }, [caixa(135, 0, 50, 50)]);
    expect(r.largura).toBeGreaterThanOrEqual(128); expect(r.altura).toBeGreaterThanOrEqual(96);
  });

  it("M2: esticar uma nota que JÁ estava sobreposta (dado antigo) NÃO a encolhe: o vizinho que já encostava na partida não limita", () => {
    // a nota mede 210 × 100 e o vizinho começa em x = 150, dentro dela; sem `inicial` o corte levaria a largura a 142
    const vizinho = caixa(150, 0, 100, 100);
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 200 }, [vizinho], FOLGA_ADESIVOS).largura).toBe(142);
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 200 }, [vizinho], FOLGA_ADESIVOS, { largura: 210, altura: 100 })).toEqual({ largura: 300, altura: 200 });
    // outro vizinho que ela NÃO toca na partida continua limitando
    const longe = caixa(0, 160, 100, 100);   // começa em y = 160: a altura para em 152
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 200 }, [vizinho, longe], FOLGA_ADESIVOS, { largura: 210, altura: 100 })).toEqual({ largura: 300, altura: 152 });
  });

  it("M2: um vizinho a 7,5 px (a folga gravada, arredondada) CONTINUA limitando e a nota não encolhe: a largura fica na partida; a 7,49 px ele já encostava na partida e não limita", () => {
    const partida = { largura: 176, altura: 104 };
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 104 }, [caixa(183.5, 0, 100, 104)], FOLGA_ADESIVOS, partida)).toEqual({ largura: 176, altura: 104 });
    // puxar só a altura também não corta a largura
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 176, altura: 200 }, [caixa(183.5, 0, 100, 104)], FOLGA_ADESIVOS, partida)).toEqual({ largura: 176, altura: 200 });
    // um vizinho a 20 px de folga limita normalmente (192 − 8 = 184 de largura máxima)
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 104 }, [caixa(196, 0, 100, 104)], FOLGA_ADESIVOS, partida)).toEqual({ largura: 188, altura: 104 });
    // a 7,49 px já "encostava" na partida (sobrepõe pelo critério gravado): não limita
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 104 }, [caixa(183.49, 0, 100, 104)], FOLGA_ADESIVOS, partida)).toEqual({ largura: 300, altura: 104 });
  });

  it("esticar nunca devolve menos que a partida (com `inicial`), e encolher o pedido continua valendo", () => {
    const partida = { largura: 200, altura: 150 };
    for (const pedido of [{ largura: 128, altura: 96 }, { largura: 150, altura: 300 }, { largura: 480, altura: 100 }]) {
      const r = limitarTamanhoPelosVizinhos(canto, pedido, [caixa(210, 0, 100, 400), caixa(0, 160, 400, 100)], FOLGA_ADESIVOS, partida);
      expect(r.largura).toBeGreaterThanOrEqual(Math.min(pedido.largura, partida.largura));
      expect(r.altura).toBeGreaterThanOrEqual(Math.min(pedido.altura, partida.altura));
      expect(r.largura).toBeLessThanOrEqual(pedido.largura); expect(r.altura).toBeLessThanOrEqual(pedido.altura);
    }
  });

  it("Correção 3: vizinho que a nota NÃO tocava na partida (abaixo e deslocado para a direita) nunca é atravessado ao esticar, mesmo com `inicial`", () => {
    // nota 176 × 104 em (0, 0); o vizinho começa em (140, 150): 46 px abaixo da partida, então não a toca. Parar a largura (132) seria ficar ABAIXO da partida (176): só a altura pode parar (142).
    const partida = { largura: 176, altura: 104 };
    const vizinho = caixa(140, 150, 176, 104);
    const esperado = [
      { pedido: { largura: 176, altura: 200 }, saida: { largura: 176, altura: 142 } },
      { pedido: { largura: 190, altura: 200 }, saida: { largura: 190, altura: 142 } },
      { pedido: { largura: 176, altura: 300 }, saida: { largura: 176, altura: 142 } },
      { pedido: { largura: 200, altura: 300 }, saida: { largura: 200, altura: 142 } },
    ];
    for (const { pedido, saida } of esperado) {
      const r = limitarTamanhoPelosVizinhos(canto, pedido, [vizinho], FOLGA_ADESIVOS, partida);
      expect(r).toEqual(saida);
      expect(sobrepoe({ x: 0, y: 0, w: r.largura, h: r.altura }, vizinho)).toBe(false);
    }
  });

  it("Correção 3: o mesmo vizinho com partidas mais estreitas: a largura só é saída quando o corte (132) não fica abaixo da partida", () => {
    const viz = caixa(140, 150, 176, 104);
    // partida de 150 de largura: parar a largura em 132 ficaria abaixo dela: só a altura
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 300 }, [viz], FOLGA_ADESIVOS, { largura: 150, altura: 104 })).toEqual({ largura: 300, altura: 142 });
    // partida de 130: a largura PODE parar em 132 (≥ 130), mas tira 168 contra 158 da altura: continua a altura
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 300 }, [viz], FOLGA_ADESIVOS, { largura: 130, altura: 104 })).toEqual({ largura: 300, altura: 142 });
    // pedindo pouca largura e muita altura, a largura é a que tira menos (150 − 132 = 18 contra 300 − 142 = 158): para em 132
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 150, altura: 300 }, [viz], FOLGA_ADESIVOS, { largura: 130, altura: 104 })).toEqual({ largura: 132, altura: 300 });
  });

  it("Correção 3: com vão gravado de 7,5 a 8 px num eixo, esse eixo para na partida (não encolhe) e o outro eixo pode ser a saída", () => {
    const partida = { largura: 176, altura: 104 };
    // vizinho a 7,5 px à direita da partida e 16 px abaixo dela: a largura só pode parar na partida (176: o vão gravado 7,5 conta como livre), a altura para em 112 (≥ 104)
    const viz = caixa(183.5, 120, 100, 104);
    expect(limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 200 }, [viz], FOLGA_ADESIVOS, partida)).toEqual({ largura: 300, altura: 112 });
    // sem saída pela altura (vizinho encostado embaixo): a largura para NA partida, e o resultado não se sobrepõe pelo critério gravado
    const colado = caixa(183.5, 104.5, 100, 104);
    const r = limitarTamanhoPelosVizinhos(canto, { largura: 300, altura: 200 }, [colado], FOLGA_ADESIVOS, partida);
    expect(r.largura).toBeGreaterThanOrEqual(176);
    expect(jaSobrepoe({ x: 0, y: 0, w: r.largura, h: r.altura }, colado)).toBe(false);
  });

  it("Correção 3 (propriedade, 300 sorteios, COM `inicial`): não se sobrepõe a vizinho que a nota não tocava na partida; nunca fica abaixo da partida (nem do pedido); sempre inteiro e dentro de 128–480 × 96–480", () => {
    let s = 4321;
    const rnd = (n: number) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % n; };
    let cortou = 0, atravessavaAntes = 0;
    for (let i = 0; i < 300; i++) {
      const fracionario = i % 2 === 1;   // metade dos sorteios com vizinhos em décimos de px, para cair nos vãos de 7,5 a 8 px
      const coord = (min: number, n: number) => (fracionario ? (rnd(n * 10) / 10) : rnd(n)) + min;
      const outros: Caixa[] = Array.from({ length: 1 + rnd(5) }, () => caixa(coord(-100, 700), coord(-100, 700), 100 + rnd(150), 80 + rnd(120)));
      const partida = { largura: 128 + rnd(250), altura: 96 + rnd(250) };
      const pedido = { largura: 128 + rnd(353), altura: 96 + rnd(385) };
      const r = limitarTamanhoPelosVizinhos(canto, pedido, outros, FOLGA_ADESIVOS, partida);
      const caixaR: Caixa = { x: 0, y: 0, w: r.largura, h: r.altura };
      expect(Number.isInteger(r.largura) && Number.isInteger(r.altura)).toBe(true);
      expect(r.largura).toBeGreaterThanOrEqual(128); expect(r.largura).toBeLessThanOrEqual(480);
      expect(r.altura).toBeGreaterThanOrEqual(96); expect(r.altura).toBeLessThanOrEqual(480);
      // (b) esticar não encolhe por causa de vizinho: nunca abaixo do menor entre o pedido e a partida; e nunca acima do pedido
      expect(r.largura).toBeGreaterThanOrEqual(Math.min(pedido.largura, partida.largura)); expect(r.altura).toBeGreaterThanOrEqual(Math.min(pedido.altura, partida.altura));
      expect(r.largura).toBeLessThanOrEqual(pedido.largura); expect(r.altura).toBeLessThanOrEqual(pedido.altura);
      for (const o of outros) {
        const tocavaNaPartida = jaSobrepoe({ x: 0, y: 0, w: partida.largura, h: partida.altura }, o);
        // (a) quem a nota NÃO tocava no início do gesto nunca é atravessado
        if (!tocavaNaPartida) {
          expect(jaSobrepoe(caixaR, o)).toBe(false);
          if (jaSobrepoe({ x: 0, y: 0, w: pedido.largura, h: pedido.altura }, o)) atravessavaAntes++;
        }
      }
      if (r.largura !== pedido.largura || r.altura !== pedido.altura) cortou++;
    }
    // os sorteios exercitam de verdade o corte (não é uma propriedade vazia)
    expect(atravessavaAntes).toBeGreaterThan(50);
    expect(cortou).toBeGreaterThan(50);
  });

  it("vários vizinhos: o resultado não encosta em nenhum (propriedade em 150 sorteios) e é sempre inteiro e dentro de 128–480 × 96–480", () => {
    let s = 987;
    const rnd = (n: number) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % n; };
    for (let i = 0; i < 150; i++) {
      const outros: Caixa[] = Array.from({ length: 1 + rnd(5) }, () => caixa(rnd(700) - 100, rnd(700) - 100, 100 + rnd(150), 80 + rnd(120)));
      const pedido = { largura: 128 + rnd(353), altura: 96 + rnd(385) };
      const r = limitarTamanhoPelosVizinhos(canto, pedido, outros);
      expect(Number.isInteger(r.largura) && Number.isInteger(r.altura)).toBe(true);
      expect(r.largura).toBeGreaterThanOrEqual(128); expect(r.largura).toBeLessThanOrEqual(480);
      expect(r.altura).toBeGreaterThanOrEqual(96); expect(r.altura).toBeLessThanOrEqual(480);
      expect(r.largura).toBeLessThanOrEqual(pedido.largura); expect(r.altura).toBeLessThanOrEqual(pedido.altura);
      // quem NÃO é inevitável (não sobrepõe nem no mínimo) é evitado
      for (const o of outros) {
        const evitavel = !sobrepoe({ x: 0, y: 0, w: 128, h: 96 }, o) && o.x + o.w + 8 > 0 && o.y + o.h + 8 > 0;
        if (evitavel) expect(sobrepoe({ x: 0, y: 0, w: r.largura, h: r.altura }, o)).toBe(false);
      }
    }
  });
});
