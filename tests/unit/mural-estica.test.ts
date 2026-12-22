// Mural — Task 12R: a MÁQUINA do gesto de ESTICAR o adesivo (`criarGestoEsticar`) e a conta de limites (`limitarTamanho`), partes PURAS de `src/lib/mural/estica.ts`.
// Sem DOM e sem React: o relógio é o do Vitest (`vi.useFakeTimers`) e as saídas visuais são espias. É a 3ª máquina do árbitro de ponteiros (`useVistaQuadro`), irmã de `criarGestoPeca` (`mural-arrasto.test.ts`):
// mesmo limiar do mouse, mesmo "segurar" do toque, mesmo zoom mínimo de 35%; sem sombra, sem destino, sem auto-scroll; UMA gravação ao soltar.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { LIMIAR_ARRASTO, LIMIAR_ARRASTO_TOQUE, SEGURAR_TOQUE_MS, ZOOM_MIN_ARRASTO } from "@/lib/mural/arrasto";
import { criarGestoEsticar, limitarTamanho, type AlvoDaEstica } from "@/lib/mural/estica";
import { ADESIVO_ALTURA_MAX, ADESIVO_ALTURA_MIN, ADESIVO_LARGURA_MAX, ADESIVO_LARGURA_MIN, ADESIVO_LARGURA_PADRAO } from "@/lib/mural/tipos";

const alvo = (over: Partial<AlvoDaEstica> = {}): AlvoDaEstica => ({ adesivoId: "a1", largura: 176, altura: 120, ...over });
const mouse = (x: number, y: number, id = 1) => ({ id, mouse: true, x, y });
const dedo = (x: number, y: number, id = 1) => ({ id, mouse: false, x, y });

function montar() {
  const e = { aoPegar: vi.fn(), aoAndar: vi.fn(), aoSoltar: vi.fn(), aoDesistir: vi.fn(), aoLargar: vi.fn() };
  return { g: criarGestoEsticar(e), e };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("Mural — esticar o adesivo: os limites", () => {
  it("as constantes do pedido do dono: largura 128–480, altura 96–480, padrão de 176 de largura", () => {
    expect([ADESIVO_LARGURA_MIN, ADESIVO_LARGURA_MAX, ADESIVO_ALTURA_MIN, ADESIVO_ALTURA_MAX, ADESIVO_LARGURA_PADRAO]).toEqual([128, 480, 96, 480, 176]);
  });

  it("limitarTamanho arredonda para inteiro e prende nos limites; valor sem sentido vira o mínimo", () => {
    expect(limitarTamanho({ largura: 200.4, altura: 150.6 })).toEqual({ largura: 200, altura: 151 });
    expect(limitarTamanho({ largura: 127.4, altura: 95.4 })).toEqual({ largura: 128, altura: 96 });
    expect(limitarTamanho({ largura: 480.4, altura: 480.6 })).toEqual({ largura: 480, altura: 480 });
    expect(limitarTamanho({ largura: -50, altura: 9999 })).toEqual({ largura: 128, altura: 480 });
    expect(limitarTamanho({ largura: Number.NaN, altura: Number.POSITIVE_INFINITY })).toEqual({ largura: 128, altura: 96 });
    expect(limitarTamanho({ largura: 128, altura: 96 })).toEqual({ largura: 128, altura: 96 });
    expect(limitarTamanho({ largura: 480, altura: 480 })).toEqual({ largura: 480, altura: 480 });
  });
});

describe("Mural — esticar o adesivo: o gesto do MOUSE", () => {
  it("abaixo do zoom mínimo (35%) não pega: devolve false e a máquina continua em 'nada' (o arrasto move o quadro)", () => {
    const { g, e } = montar();
    expect(g.apertar(mouse(10, 10), alvo(), ZOOM_MIN_ARRASTO - 0.01)).toBe(false);
    expect(g.apertar(mouse(10, 10), alvo(), Number.NaN)).toBe(false);
    expect(g.fase()).toBe("nada");
    expect(g.apertar(mouse(10, 10), alvo(), ZOOM_MIN_ARRASTO)).toBe(true);   // exatamente 35% ainda pega
    expect(e.aoPegar).not.toHaveBeenCalled();
  });

  it("antes de andar o limiar (5 px) é clique: nada é pego, e soltar devolve false (o clique segue)", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    expect(g.fase()).toBe("espera");
    expect(g.mover(mouse(103, 102))).toBe(true);   // consumiu, mas ainda não é arrasto
    expect(e.aoPegar).not.toHaveBeenCalled();
    expect(g.soltar(mouse(103, 102))).toBe(false);
    expect(e.aoSoltar).not.toHaveBeenCalled();
    expect(e.aoLargar).not.toHaveBeenCalled();
    expect(g.fase()).toBe("nada");
  });

  it("passou do limiar: pega e mostra o tamanho (partida + quanto andeu); soltar grava UMA vez e devolve true (o clique é engolido)", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    expect(g.mover(mouse(100 + LIMIAR_ARRASTO, 100))).toBe(true);
    expect(g.fase()).toBe("esticando");
    expect(e.aoPegar).toHaveBeenCalledTimes(1);
    expect(e.aoPegar).toHaveBeenCalledWith("a1", { x: 105, y: 100 });
    expect(e.aoAndar).toHaveBeenLastCalledWith("a1", { largura: 181, altura: 120 });
    g.mover(mouse(150, 130));
    g.mover(mouse(180, 160));
    expect(e.aoAndar).toHaveBeenLastCalledWith("a1", { largura: 256, altura: 180 });
    expect(e.aoSoltar).not.toHaveBeenCalled();   // durante o gesto só o visual
    expect(g.soltar(mouse(180, 160))).toBe(true);
    expect(e.aoSoltar).toHaveBeenCalledTimes(1);
    expect(e.aoSoltar).toHaveBeenCalledWith("a1", { largura: 256, altura: 180 });
    expect(e.aoDesistir).not.toHaveBeenCalled();
    expect(e.aoLargar).toHaveBeenCalledTimes(1);
    expect(g.fase()).toBe("nada");
  });

  it("o delta é dividido pelo zoom do aperto: a 50%, 40 px na tela são 80 px no quadro; a 200%, 40 px são 20", () => {
    const meio = montar();
    meio.g.apertar(mouse(100, 100), alvo({ largura: 200, altura: 150 }), 0.5);
    meio.g.mover(mouse(140, 140));
    expect(meio.e.aoAndar).toHaveBeenLastCalledWith("a1", { largura: 280, altura: 230 });
    const dobro = montar();
    dobro.g.apertar(mouse(100, 100), alvo({ largura: 200, altura: 150 }), 2);
    dobro.g.mover(mouse(140, 140));
    expect(dobro.e.aoAndar).toHaveBeenLastCalledWith("a1", { largura: 220, altura: 170 });
  });

  it("os limites valem no cliente: largura 128–480 e altura 96–480, no gesto e na gravação", () => {
    const { g, e } = montar();
    g.apertar(mouse(500, 500), alvo({ largura: 300, altura: 300 }), 1);
    g.mover(mouse(0, 0));          // −500 nos dois
    expect(e.aoAndar).toHaveBeenLastCalledWith("a1", { largura: 128, altura: 96 });
    g.mover(mouse(2000, 2000));    // +1500
    expect(e.aoAndar).toHaveBeenLastCalledWith("a1", { largura: 480, altura: 480 });
    g.soltar(mouse(2000, 2000));
    expect(e.aoSoltar).toHaveBeenCalledWith("a1", { largura: 480, altura: 480 });
  });

  it("os eixos são independentes: puxar só para o lado muda só a largura (a altura fica a de partida, dentro do limite)", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo({ largura: 176, altura: 120 }), 1);
    g.mover(mouse(160, 100));
    g.soltar(mouse(160, 100));
    expect(e.aoSoltar).toHaveBeenCalledWith("a1", { largura: 236, altura: 120 });
  });

  it("o tamanho de partida fracionado (medida da tela) sai arredondado; uma partida abaixo do mínimo (defensivo: a nota sempre tem o tamanho padrão de 176 × 104 ou o guardado) sobe para 96", () => {
    const { g, e } = montar();
    g.apertar(mouse(0, 0), alvo({ largura: 176, altura: 61.4 }), 1);
    g.mover(mouse(10.2, 10));
    g.soltar(mouse(10.2, 10));
    expect(e.aoSoltar).toHaveBeenCalledWith("a1", { largura: 186, altura: 96 });
  });

  it("soltar no mesmo tamanho de partida NÃO grava: desiste (volta o visual) e ainda engole o clique", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    g.mover(mouse(130, 100));
    g.mover(mouse(100, 100));   // voltou ao ponto de partida
    expect(g.soltar(mouse(100, 100))).toBe(true);
    expect(e.aoSoltar).not.toHaveBeenCalled();
    expect(e.aoDesistir).toHaveBeenCalledWith("a1");
    expect(e.aoLargar).toHaveBeenCalledTimes(1);
  });

  it("com a partida ABAIXO do mínimo (defensivo, não acontece na tela): voltar ao ponto de partida não grava (os limites não 'criam' um tamanho de 96); puxar para baixo até 96 grava", () => {
    const volta = montar();
    volta.g.apertar(mouse(100, 100), alvo({ largura: 176, altura: 60 }), 1);
    volta.g.mover(mouse(140, 140));
    volta.g.mover(mouse(100, 100));
    expect(volta.g.soltar(mouse(100, 100))).toBe(true);
    expect(volta.e.aoSoltar).not.toHaveBeenCalled();
    expect(volta.e.aoDesistir).toHaveBeenCalledWith("a1");
    const desce = montar();
    desce.g.apertar(mouse(100, 100), alvo({ largura: 176, altura: 60 }), 1);
    desce.g.mover(mouse(100, 120));
    desce.g.mover(mouse(100, 136));   // +36: 60 → 96
    desce.g.soltar(mouse(100, 136));
    expect(desce.e.aoSoltar).toHaveBeenCalledWith("a1", { largura: 176, altura: 96 });
    const fracao = montar();           // andou menos de meio pixel do quadro em cada eixo: é o mesmo ponto
    fracao.g.apertar(mouse(100, 100), alvo({ largura: 176, altura: 60 }), 2);
    fracao.g.mover(mouse(110, 100));
    fracao.g.mover(mouse(100.4, 100.4));
    fracao.g.soltar(mouse(100.4, 100.4));
    expect(fracao.e.aoSoltar).not.toHaveBeenCalled();
  });

  it("cancelar (Escape, 2º dedo, perdeu o foco) larga sem gravar e desfaz o visual; depois, o soltar do ponteiro não faz nada", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    g.mover(mouse(180, 160));
    g.cancelar();
    expect(e.aoDesistir).toHaveBeenCalledWith("a1");
    expect(e.aoLargar).toHaveBeenCalledTimes(1);
    expect(e.aoSoltar).not.toHaveBeenCalled();
    expect(g.fase()).toBe("nada");
    expect(g.soltar(mouse(180, 160))).toBe(false);
    expect(g.mover(mouse(190, 170))).toBe(false);
    expect(e.aoSoltar).not.toHaveBeenCalled();
  });

  it("cancelar em 'espera' (ainda não pegou) só zera: não há visual a desfazer", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    g.cancelar();
    expect(g.fase()).toBe("nada");
    expect(e.aoDesistir).not.toHaveBeenCalled();
    expect(e.aoLargar).not.toHaveBeenCalled();
  });

  it("outro ponteiro não mexe no gesto; um novo aperto com sobra de um gesto sem 'soltar' larga o antigo sem gravar", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100, 1), alvo(), 1);
    expect(g.mover(mouse(200, 200, 2))).toBe(false);
    expect(g.soltar(mouse(200, 200, 2))).toBe(false);
    g.mover(mouse(150, 150, 1));
    expect(g.fase()).toBe("esticando");
    expect(g.apertar(mouse(300, 300, 1), alvo({ adesivoId: "a2" }), 1)).toBe(true);
    expect(e.aoDesistir).toHaveBeenCalledWith("a1");
    expect(e.aoSoltar).not.toHaveBeenCalled();
    expect(g.fase()).toBe("espera");
  });

  it("'reavaliar' (o quadro andou com o ponteiro parado) não faz nada: esticar não depende do que está sob o ponteiro", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    g.mover(mouse(150, 150));
    const antes = e.aoAndar.mock.calls.length;
    g.reavaliar();
    expect(e.aoAndar.mock.calls.length).toBe(antes);
  });
});

describe("Mural — esticar o adesivo: o gesto do TOQUE (segurar e puxar)", () => {
  it("segurar parado 300 ms pega; depois o dedo estica e soltar grava uma vez", () => {
    const { g, e } = montar();
    g.apertar(dedo(100, 100), alvo(), 1);
    expect(g.fase()).toBe("espera");
    vi.advanceTimersByTime(SEGURAR_TOQUE_MS - 1);
    expect(e.aoPegar).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(g.fase()).toBe("esticando");
    expect(e.aoPegar).toHaveBeenCalledWith("a1", { x: 100, y: 100 });
    g.mover(dedo(160, 140));
    expect(e.aoAndar).toHaveBeenLastCalledWith("a1", { largura: 236, altura: 160 });
    expect(g.soltar(dedo(160, 140))).toBe(true);
    expect(e.aoSoltar).toHaveBeenCalledTimes(1);
    expect(e.aoSoltar).toHaveBeenCalledWith("a1", { largura: 236, altura: 160 });
  });

  it("o dedo que anda o limiar do toque (10 px) antes de segurar desiste do gesto (`mover` devolve false: o quadro arrasta) e nada é pego depois", () => {
    const { g, e } = montar();
    g.apertar(dedo(100, 100), alvo(), 1);
    expect(g.mover(dedo(100 + LIMIAR_ARRASTO_TOQUE - 1, 100))).toBe(true);   // tremida: ainda espera
    expect(g.mover(dedo(100 + LIMIAR_ARRASTO_TOQUE, 100))).toBe(false);      // andou: é o quadro
    expect(g.fase()).toBe("nada");
    vi.advanceTimersByTime(SEGURAR_TOQUE_MS * 2);
    expect(e.aoPegar).not.toHaveBeenCalled();
    expect(g.soltar(dedo(120, 100))).toBe(false);
  });

  it("levantar o dedo antes dos 300 ms é um toque simples (false) e cancela o relógio", () => {
    const { g, e } = montar();
    g.apertar(dedo(100, 100), alvo(), 1);
    vi.advanceTimersByTime(100);
    expect(g.soltar(dedo(100, 100))).toBe(false);
    vi.advanceTimersByTime(SEGURAR_TOQUE_MS * 2);
    expect(e.aoPegar).not.toHaveBeenCalled();
  });

  it("cancelar antes dos 300 ms cancela o relógio (o 2º dedo da pinça não deixa o adesivo esticar depois)", () => {
    const { g, e } = montar();
    g.apertar(dedo(100, 100), alvo(), 1);
    g.cancelar();
    vi.advanceTimersByTime(SEGURAR_TOQUE_MS * 2);
    expect(e.aoPegar).not.toHaveBeenCalled();
    expect(g.fase()).toBe("nada");
  });
});

// ── Task 12R3: os adesivos não se sobrepõem. O quadro entrega `alvo.limitar` (o corte nos vizinhos); a máquina o aplica ao tamanho pedido e é o MESMO valor no gesto e ao soltar ──
describe("Mural — esticar o adesivo: parar onde encosta no vizinho (`alvo.limitar`)", () => {
  /** Um vizinho à direita: a largura não passa de 200. */
  const ate200 = (t: { largura: number; altura: number }) => ({ largura: Math.min(t.largura, 200), altura: t.altura });

  it("durante o gesto e ao soltar vale o tamanho já cortado: a largura para no vizinho e a altura segue", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo({ limitar: ate200 }), 1);
    g.mover(mouse(300, 130));      // pediu largura 376 e altura 150
    expect(e.aoAndar).toHaveBeenLastCalledWith("a1", { largura: 200, altura: 150 });
    g.mover(mouse(500, 190));      // continua puxando para a direita: a largura não passa de 200, a altura sim
    expect(e.aoAndar).toHaveBeenLastCalledWith("a1", { largura: 200, altura: 210 });
    expect(g.soltar(mouse(500, 190))).toBe(true);
    expect(e.aoSoltar).toHaveBeenCalledTimes(1);
    expect(e.aoSoltar).toHaveBeenCalledWith("a1", { largura: 200, altura: 210 });
  });

  it("o corte recebe o tamanho JÁ preso nos limites e o que ele devolve também é preso (nunca abaixo de 128 × 96, nem acima de 480)", () => {
    const visto: { largura: number; altura: number }[] = [];
    const { g, e } = montar();
    g.apertar(mouse(500, 500), alvo({ largura: 300, altura: 300, limitar: (t) => { visto.push(t); return { largura: 10, altura: 5000 }; } }), 1);
    g.mover(mouse(0, 0));
    expect(visto[visto.length - 1]).toEqual({ largura: 128, altura: 96 });   // chegou preso nos limites (−500 dos dois lados)
    expect(e.aoAndar).toHaveBeenLastCalledWith("a1", { largura: 128, altura: 480 });   // e o que ele devolveu foi preso de novo
  });

  it("esticar até o limite que é o tamanho de partida não grava: desiste (o quadro volta o visual) e engole o clique", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo({ largura: 176, altura: 120, limitar: (t) => ({ largura: Math.min(t.largura, 176), altura: t.altura }) }), 1);
    g.mover(mouse(180, 100));      // pediu 256 de largura: o vizinho já está encostado
    expect(e.aoAndar).toHaveBeenLastCalledWith("a1", { largura: 176, altura: 120 });
    expect(g.soltar(mouse(180, 100))).toBe(true);
    expect(e.aoSoltar).not.toHaveBeenCalled();
    expect(e.aoDesistir).toHaveBeenCalledWith("a1");
  });

  it("sem `limitar` só valem os limites (o mesmo de antes)", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    g.mover(mouse(300, 100));
    expect(e.aoAndar).toHaveBeenLastCalledWith("a1", { largura: 376, altura: 120 });
  });

  it("o corte vale para o toque também (segurar e puxar)", () => {
    const { g, e } = montar();
    g.apertar(dedo(100, 100), alvo({ limitar: ate200 }), 1);
    vi.advanceTimersByTime(SEGURAR_TOQUE_MS);
    g.mover(dedo(300, 100));
    g.soltar(dedo(300, 100));
    expect(e.aoSoltar).toHaveBeenCalledWith("a1", { largura: 200, altura: 120 });
  });
});
