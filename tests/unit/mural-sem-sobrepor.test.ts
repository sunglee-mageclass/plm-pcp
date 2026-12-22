// Mural — Task 12R3: os adesivos NUNCA se sobrepõem (parte PURA de `src/lib/mural/sem-sobrepor.ts`; sem DOM nem React). Tudo em coordenadas do QUADRO (sem zoom). Molde: `mural-ancora.test.ts` e `mural-estica.test.ts`.
// A regra: 8 px de folga entre dois adesivos; mover e criar vão para o lugar livre MAIS PERTO do ponto pedido (na faixa da mesma coleção; sem lugar = null); esticar para onde encosta no vizinho.
import { describe, it, expect } from "vitest";
import type { Retangulo } from "@/lib/mural/ancora";
import { chavePainel } from "@/lib/mural/organizar";
import {
  FOLGA_ADESIVOS, MEDIDA_ADESIVO_NOVO, acharLugarDoAdesivo, alturaDoAdesivo, areaDaColecao, caixasDosAdesivos, larguraDoAdesivo, limitarTamanhoPelosVizinhos, lugarLivreMaisPerto, medidaDoAdesivo, sobrepoe, type Caixa,
} from "@/lib/mural/sem-sobrepor";
import type { FaixaMural, MuralAdesivo } from "@/lib/mural/tipos";

const caixa = (x: number, y: number, w = 176, h = 96): Caixa => ({ x, y, w, h });
const T = { w: 176, h: 96 };
const AREA = caixa(0, 0, 2000, 1500);
const adesivo = (id: string, over: Partial<MuralAdesivo> = {}): MuralAdesivo => ({
  id, colecaoId: "c1", subcolecaoId: null, x: 0, y: 0, texto: "oi", cor: "amarelo", autorId: "u1", autorNome: "Ana", rev: 1, largura: null, altura: null, ...over,
});

describe("Mural — adesivos sem sobreposição: o retângulo cheio de um adesivo", () => {
  it("a folga é de 8 px", () => {
    expect(FOLGA_ADESIVOS).toBe(8);
  });

  it("sem tamanho guardado: largura padrão (176) e altura estimada pelo TEXTO (cabeçalho de 40 + 20 por linha de ~20 letras); com tamanho guardado vale o guardado", () => {
    expect(medidaDoAdesivo(adesivo("a", { texto: "oi" }))).toEqual({ w: 176, h: 60 });
    expect(alturaDoAdesivo(adesivo("a", { texto: "x".repeat(20) }))).toBe(60);
    expect(alturaDoAdesivo(adesivo("a", { texto: "x".repeat(21) }))).toBe(80);
    expect(alturaDoAdesivo(adesivo("a", { texto: "um\ndois\n\ntrês" }))).toBe(40 + 4 * 20);   // linha em branco também ocupa uma linha
    expect(alturaDoAdesivo(adesivo("a", { texto: "x".repeat(500) }))).toBe(40 + 25 * 20);
    expect(medidaDoAdesivo(adesivo("a", { largura: 300, altura: 200, texto: "x".repeat(500) }))).toEqual({ w: 300, h: 200 });
    expect(larguraDoAdesivo(adesivo("a", { largura: null }))).toBe(176);
  });

  it("o adesivo NOVO (sem texto ainda) ocupa a largura padrão e a altura mínima", () => {
    expect(MEDIDA_ADESIVO_NOVO).toEqual({ w: 176, h: 96 });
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
});

describe("Mural — adesivos sem sobreposição: caixasDosAdesivos (de onde vêm os vizinhos)", () => {
  const retangulos: Retangulo[] = [
    { chave: "faixa:id:c1", x: 100, y: 50, w: 1000, h: 800 },
    { chave: "sub:s1", x: 200, y: 300, w: 400, h: 300 },
  ];

  it("resolve a âncora de cada adesivo (painel da subcoleção ou faixa) para coordenadas do quadro, com o tamanho cheio", () => {
    const lista = [adesivo("a", { x: 10, y: 20, largura: 300, altura: 200 }), adesivo("b", { subcolecaoId: "s1", x: 5, y: 6 })];
    expect(caixasDosAdesivos(lista, retangulos)).toEqual([{ x: 110, y: 70, w: 300, h: 200 }, { x: 205, y: 306, w: 176, h: 60 }]);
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

  it("o canto fica DENTRO dos limites (a faixa da coleção): o alvo é preso nela e o lugar achado nunca sai dela", () => {
    const limites = caixa(100, 100, 400, 300);
    expect(lugarLivreMaisPerto({ x: 50, y: 50 }, T, [], limites)).toEqual({ x: 100, y: 100 });
    expect(lugarLivreMaisPerto({ x: 900, y: 900 }, T, [], limites)).toEqual({ x: 499, y: 399 });
    const r = lugarLivreMaisPerto({ x: 100, y: 100 }, T, [caixa(100, 100)], limites)!;
    expect(r.x).toBeGreaterThanOrEqual(100); expect(r.y).toBeGreaterThanOrEqual(100);
    expect(r.x).toBeLessThanOrEqual(499); expect(r.y).toBeLessThanOrEqual(399);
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

  it("propriedade: em 150 quadros sorteados, o resultado é livre, está nos limites e é tão perto quanto o melhor ponto inteiro da varredura de 1 em 1 px (null só quando a varredura não acha nada)", () => {
    let s = 12345;
    const rnd = (n: number) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % n; };
    const limites = caixa(0, 0, 420, 300);
    for (let i = 0; i < 150; i++) {
      const n = 1 + rnd(6);
      const outros: Caixa[] = Array.from({ length: n }, () => caixa(rnd(500) - 40, rnd(360) - 40, 128 + rnd(120), 96 + rnd(100)));
      const tam = { w: 128 + rnd(100), h: 96 + rnd(60) };
      const alvo = { x: rnd(420), y: rnd(300) };
      const r = lugarLivreMaisPerto(alvo, tam, outros, limites);
      let melhor = Infinity;
      for (let x = 0; x <= 419; x++) for (let y = 0; y <= 299; y++) {
        if (outros.some((o) => sobrepoe({ x, y, ...tam }, o))) continue;
        melhor = Math.min(melhor, Math.hypot(x - alvo.x, y - alvo.y));
      }
      if (r === null) { expect(melhor).toBe(Infinity); continue; }
      expect(outros.some((o) => sobrepoe({ ...r, ...tam }, o))).toBe(false);
      expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x).toBeLessThanOrEqual(419);
      expect(r.y).toBeGreaterThanOrEqual(0); expect(r.y).toBeLessThanOrEqual(299);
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

  it("os adesivos de OUTRA coleção também são vizinhos (o corpo do adesivo pode passar da borda da faixa)", () => {
    // faixa da c1 vai até x=1000 e a da c2 começa em 1032; o canto em x=990 com 176 de largura entra na c2, onde há um adesivo
    const naC2 = adesivo("o", { colecaoId: "c2", x: 20, y: 20, largura: 200, altura: 100 });   // (1052,20)–(1252,120)
    const r = acharLugarDoAdesivo({ x: 990, y: 30 }, T, [naC2], MEDIDAS, FAIXAS);
    expect("lugar" in r).toBe(true);
    if (!("lugar" in r)) return;
    expect(r.lugar.colecaoId).toBe("c1");
    expect(sobrepoe({ x: r.lugar.x, y: r.lugar.y, ...T }, caixa(1052, 20, 200, 100))).toBe(false);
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
