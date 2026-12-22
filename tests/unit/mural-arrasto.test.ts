// Mural — Task 15B: a MÁQUINA do gesto de arrastar a peça (`criarGestoPeca`) e o passo do auto-scroll (`passoAutoScroll`), partes PURAS de `src/lib/mural/arrasto.ts`.
// Sem DOM e sem React: o relógio é o do Vitest (`vi.useFakeTimers`), o bloco sob o ponteiro é uma variável e as saídas visuais são espias.
// Plano D29–D32; brief `task-15B-brief.md`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  LIMIAR_ARRASTO, LIMIAR_ARRASTO_TOQUE, MARGEM_AUTO, QUADRO_MS, SEGURAR_TOQUE_MS, TETO_QUADRO_MS, VEL_AUTO, ZOOM_MIN_ARRASTO, criarGestoPeca, passoAutoScroll,
  type AlvoDoGesto, type Ponto,
} from "@/lib/mural/arrasto";
import { ZOOM_MIN_FOTOS } from "@/lib/mural/vista";

const alvo = (over: Partial<AlvoDoGesto> = {}): AlvoDoGesto => ({ pecaId: "p1", pega: "livre", blocoChave: "A", ...over });
const mouse = (x: number, y: number, id = 1) => ({ id, mouse: true, x, y });
const dedo = (x: number, y: number, id = 1) => ({ id, mouse: false, x, y });

/** Monta uma máquina com espias; `sob` é o bloco "sob o ponteiro" (o teste troca à vontade) e `validos` os destinos que o quadro aceita. */
function montar(inicial: { sob?: string | null; validos?: string[] } = {}) {
  const estado = { sob: inicial.sob ?? null as string | null, validos: new Set(inicial.validos ?? ["A", "B", "C"]) };
  const e = {
    aoPegar: vi.fn(), aoAndar: vi.fn(), aoLargar: vi.fn(), aoSoltar: vi.fn(), aoAvisar: vi.fn(),
    blocoSob: vi.fn(() => estado.sob), destinoValido: vi.fn((k: string) => estado.validos.has(k)),
  };
  const g = criarGestoPeca(e);
  return { g, e, estado };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("Mural — arrasto da peça: constantes e auto-scroll", () => {
  it("as constantes do brief (e o piso de zoom é o das fotos)", () => {
    expect([SEGURAR_TOQUE_MS, MARGEM_AUTO, VEL_AUTO, LIMIAR_ARRASTO, LIMIAR_ARRASTO_TOQUE]).toEqual([300, 56, 16, 5, 10]);
    expect(ZOOM_MIN_ARRASTO).toBe(ZOOM_MIN_FOTOS);
    expect(ZOOM_MIN_ARRASTO).toBe(0.35);
  });

  it("o auto-scroll é por TEMPO: 16 px a cada 16,7 ms na borda (≈ 0,96 px/ms), e um quadro conta no máximo 50 ms", () => {
    expect([QUADRO_MS, TETO_QUADRO_MS]).toEqual([16.7, 50]);
    expect(VEL_AUTO / QUADRO_MS).toBeCloseTo(0.958, 3);
  });

  it("passoAutoScroll (sem tempo = um quadro de 60 Hz)", () => {
    const tela = { w: 1000, h: 600 };
    expect(passoAutoScroll({ x: 500, y: 300 }, tela)).toEqual({ x: 0, y: 0 });
    expect(passoAutoScroll({ x: 0, y: 300 }, tela)).toEqual({ x: 16, y: 0 });
    expect(passoAutoScroll({ x: 1000, y: 300 }, tela)).toEqual({ x: -16, y: 0 });
    expect(passoAutoScroll({ x: 28, y: 600 }, tela)).toEqual({ x: 8, y: -16 });
  });

  it("passoAutoScroll: 0 a 56 px da borda, linear (sem arredondar), sem -0; fora da janela vale o máximo; tela ou ponto sem sentido não anda", () => {
    const tela = { w: 1000, h: 600 };
    expect(passoAutoScroll({ x: 56, y: 56 }, tela)).toEqual({ x: 0, y: 0 });          // exatamente na margem: ainda parado
    expect(passoAutoScroll({ x: 57, y: 543 }, tela)).toEqual({ x: 0, y: 0 });
    expect(Object.is(passoAutoScroll({ x: 944, y: 300 }, tela).x, 0)).toBe(true);     // nunca -0
    expect(passoAutoScroll({ x: 55, y: 300 }, tela).x).toBeCloseTo(16 / 56, 10);      // 1/56 da margem: 0,29 px (não é arredondado: arredondar por quadro faria a distância depender da taxa de quadros)
    expect(passoAutoScroll({ x: 42, y: 300 }, tela).x).toBe(4);                       // 14/56 · 16
    expect(passoAutoScroll({ x: 972, y: 300 }, tela).x).toBe(-8);                     // 28 da borda direita
    expect(passoAutoScroll({ x: -300, y: 300 }, tela).x).toBe(16);                    // ponteiro fora da janela (capturado): máximo
    expect(passoAutoScroll({ x: 5000, y: -40 }, tela)).toEqual({ x: -16, y: 16 });
    expect(passoAutoScroll({ x: Number.NaN, y: 300 }, tela)).toEqual({ x: 0, y: 0 });
    expect(passoAutoScroll({ x: 0, y: 0 }, { w: 0, h: 0 })).toEqual({ x: 0, y: 0 });  // janela sem medida (happy-dom): nunca anda sozinho
  });

  it("passoAutoScroll por tempo: proporcional ao tempo do quadro; 0, negativo ou NaN não anda; um quadro atrasado conta no máximo 50 ms", () => {
    const tela = { w: 1000, h: 600 };
    const naBorda = { x: 0, y: 300 };
    expect(passoAutoScroll(naBorda, tela, QUADRO_MS).x).toBe(16);                     // 60 Hz: o passo de sempre
    expect(passoAutoScroll(naBorda, tela, QUADRO_MS / 2).x).toBeCloseTo(8, 10);       // 120 Hz: metade por quadro
    expect(passoAutoScroll(naBorda, tela, 2 * QUADRO_MS).x).toBeCloseTo(32, 10);      // um quadro perdido: o dobro
    expect(passoAutoScroll({ x: 1000, y: 300 }, tela, QUADRO_MS / 2).x).toBeCloseTo(-8, 10);
    expect(passoAutoScroll({ x: 28, y: 600 }, tela, QUADRO_MS / 2)).toEqual({ x: 4, y: -8 }); // meia margem, meio quadro: 16 · 0,5 · 0,5
    for (const dt of [0, -5, Number.NaN, Number.NEGATIVE_INFINITY]) {
      expect(passoAutoScroll(naBorda, tela, dt)).toEqual({ x: 0, y: 0 });
      expect(Object.is(passoAutoScroll({ x: 1000, y: 600 }, tela, dt).x, 0)).toBe(true); // nem -0
    }
    const teto = passoAutoScroll(naBorda, tela, TETO_QUADRO_MS).x;
    expect(teto).toBeCloseTo((VEL_AUTO * TETO_QUADRO_MS) / QUADRO_MS, 10);            // ≈ 47,9 px
    expect(passoAutoScroll(naBorda, tela, TETO_QUADRO_MS + 1).x).toBe(teto);
    expect(passoAutoScroll(naBorda, tela, 5000).x).toBe(teto);                        // aba parada: sem salto
    expect(passoAutoScroll(naBorda, tela, Number.POSITIVE_INFINITY).x).toBe(0);       // sem sentido (não é finito)
  });

  /** Simula o laço do hook com um relógio falso: um quadro a cada `1000 / hz` ms durante `ms`; devolve a distância somada num ponto fixo. */
  function percorrer(hz: number, ms: number, p: Ponto, tela = { w: 1000, h: 600 }): Ponto {
    const passo = 1000 / hz;
    const total = { x: 0, y: 0 };
    let anterior = 0;
    for (let i = 1; i <= Math.round((ms * hz) / 1000); i++) {
      const agora = i * passo;
      const d = passoAutoScroll(p, tela, agora - anterior);
      total.x += d.x; total.y += d.y;
      anterior = agora;
    }
    return total;
  }

  it("60 Hz, 90 Hz, 120 Hz e 144 Hz percorrem a MESMA distância no mesmo tempo (na borda e no meio da margem)", () => {
    const naBorda = { x: 0, y: 600 };       // x: 16 px/16,7 ms para a direita · y: 16 px/16,7 ms para cima
    const meioDaMargem = { x: 28, y: 300 }; // metade da velocidade
    for (const hz of [60, 90, 120, 144]) {
      const a = percorrer(hz, 1000, naBorda);
      expect(a.x).toBeCloseTo((VEL_AUTO / QUADRO_MS) * 1000, 6);                      // ≈ 958 px em 1 s
      expect(a.y).toBeCloseTo(-(VEL_AUTO / QUADRO_MS) * 1000, 6);
      expect(percorrer(hz, 1000, meioDaMargem).x).toBeCloseTo((VEL_AUTO / QUADRO_MS) * 500, 6);
    }
    // e no limite da margem (pouco antes de parar) também: sem arredondar por quadro nenhuma taxa "perde" os passos pequenos
    for (const hz of [60, 120]) expect(percorrer(hz, 1000, { x: 54, y: 300 }).x).toBeCloseTo(((VEL_AUTO / QUADRO_MS) * 1000 * 2) / 56, 6);
  });

  it("um quadro muito atrasado (aba parada) não dá salto: anda no máximo o equivalente a 50 ms", () => {
    const tela = { w: 1000, h: 600 };
    const d = passoAutoScroll({ x: 0, y: 300 }, tela, 3000);
    expect(d.x).toBeLessThanOrEqual((VEL_AUTO * TETO_QUADRO_MS) / QUADRO_MS + 1e-9);
    expect(d.x).toBeLessThan(percorrer(60, 1000, { x: 0, y: 300 }).x / 10);
  });
});

describe("Mural — arrasto da peça: mouse", () => {
  it("3 px ainda é espera; 8 px pega a peça; soltar sobre outro bloco válido pede a troca", () => {
    const { g, e, estado } = montar();
    expect(g.apertar(mouse(100, 100), alvo(), 1)).toBe(true);
    expect(g.fase()).toBe("espera");
    expect(g.mover({ id: 1, x: 103, y: 100 })).toBe(true);
    expect(g.fase()).toBe("espera");
    expect(e.aoPegar).not.toHaveBeenCalled();

    estado.sob = "A"; // ainda no bloco de origem
    expect(g.mover({ id: 1, x: 108, y: 100 })).toBe(true);
    expect(g.fase()).toBe("arrastando");
    expect(e.aoPegar).toHaveBeenCalledTimes(1);
    expect(e.aoPegar).toHaveBeenCalledWith("p1", { x: 108, y: 100 });
    expect(e.aoAndar).toHaveBeenLastCalledWith({ x: 108, y: 100 }, null); // o bloco de origem não é destino

    estado.sob = "B";
    expect(g.mover({ id: 1, x: 300, y: 100 })).toBe(true);
    expect(e.aoAndar).toHaveBeenLastCalledWith({ x: 300, y: 100 }, "B");
    expect(e.aoPegar).toHaveBeenCalledTimes(1);

    expect(g.soltar({ id: 1, x: 300, y: 100 })).toBe(true);
    expect(e.aoSoltar).toHaveBeenCalledTimes(1);
    expect(e.aoSoltar).toHaveBeenCalledWith("p1", "B");
    expect(e.aoLargar).toHaveBeenCalledTimes(1);
    expect(g.fase()).toBe("nada");
  });

  it("o limiar é de 5 px (hipotenusa): 4 px é espera, 5 px pega", () => {
    const a = montar();
    a.g.apertar(mouse(0, 0), alvo(), 1);
    a.g.mover({ id: 1, x: 3, y: 3 }); // 4,24
    expect(a.g.fase()).toBe("espera");
    a.g.mover({ id: 1, x: 5, y: 0 });
    expect(a.g.fase()).toBe("arrastando");
  });

  it("soltar no mesmo bloco, em área vazia (null) ou em bloco inválido: nada é pedido, mas o clique é engolido", () => {
    for (const sob of ["A", null, "X"]) { // "A" = origem; null = fundo/fora; "X" = bloco que o quadro não aceita
      const { g, e, estado } = montar({ validos: ["A", "B"] });
      g.apertar(mouse(100, 100), alvo(), 1);
      estado.sob = sob;
      g.mover({ id: 1, x: 200, y: 100 });
      expect(g.soltar({ id: 1, x: 200, y: 100 }), `sob=${String(sob)}`).toBe(true);
      expect(e.aoSoltar, `sob=${String(sob)}`).not.toHaveBeenCalled();
      expect(e.aoAndar).toHaveBeenLastCalledWith({ x: 200, y: 100 }, null);
      expect(e.aoLargar).toHaveBeenCalledTimes(1);
      expect(g.fase()).toBe("nada");
    }
  });

  it("o destino de soltar é o do ponto em que soltou (não o do último movimento)", () => {
    const { g, e, estado } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    estado.sob = "B";
    g.mover({ id: 1, x: 200, y: 100 });
    estado.sob = "C";
    g.soltar({ id: 1, x: 260, y: 100 });
    expect(e.aoSoltar).toHaveBeenCalledWith("p1", "C");
  });

  it("apertar e soltar sem andar é um clique: soltar devolve false e nada é chamado", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    g.mover({ id: 1, x: 102, y: 101 });
    expect(g.soltar({ id: 1, x: 102, y: 101 })).toBe(false);
    expect(g.fase()).toBe("nada");
    for (const f of [e.aoPegar, e.aoAndar, e.aoLargar, e.aoSoltar, e.aoAvisar]) expect(f).not.toHaveBeenCalled();
  });

  it("peça lançada ou com pedido pendente: aoAvisar 1 vez, aoPegar nunca, mover devolve true (o quadro não anda) e soltar devolve true", () => {
    for (const pega of ["lancada", "pendente"] as const) {
      const { g, e, estado } = montar();
      g.apertar(mouse(100, 100), alvo({ pega }), 1);
      estado.sob = "B";
      expect(g.mover({ id: 1, x: 110, y: 100 }), pega).toBe(true);
      expect(g.fase(), pega).toBe("barrado");
      expect(g.mover({ id: 1, x: 200, y: 100 }), pega).toBe(true);
      expect(g.mover({ id: 1, x: 300, y: 100 }), pega).toBe(true);
      expect(e.aoAvisar, pega).toHaveBeenCalledTimes(1);
      expect(e.aoAvisar).toHaveBeenCalledWith(pega);
      expect(e.aoPegar, pega).not.toHaveBeenCalled();
      expect(e.aoAndar, pega).not.toHaveBeenCalled();
      expect(g.soltar({ id: 1, x: 300, y: 100 }), pega).toBe(true);
      expect(e.aoSoltar, pega).not.toHaveBeenCalled();
      expect(g.fase(), pega).toBe("nada");
    }
  });

  it("peça barrada, mas só tremida (menos de 5 px): é clique, sem aviso", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo({ pega: "lancada" }), 1);
    g.mover({ id: 1, x: 102, y: 100 });
    expect(g.soltar({ id: 1, x: 102, y: 100 })).toBe(false);
    expect(e.aoAvisar).not.toHaveBeenCalled();
  });

  it("zoom 0,3: apertar devolve false (abaixo de ZOOM_MIN_ARRASTO); 0,35 pode; zoom sem sentido (NaN) não pega", () => {
    const { g, e } = montar();
    expect(g.apertar(mouse(100, 100), alvo(), 0.3)).toBe(false);
    expect(g.fase()).toBe("nada");
    expect(g.mover({ id: 1, x: 200, y: 100 })).toBe(false);
    expect(g.apertar(mouse(100, 100), alvo(), Number.NaN)).toBe(false);
    expect(g.apertar(mouse(100, 100), alvo(), 0.35)).toBe(true);
    expect(g.fase()).toBe("espera");
    expect(e.aoPegar).not.toHaveBeenCalled();
  });

  it("outro ponteiro (o 2º dedo, a pinça) não mexe no gesto", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100, 1), alvo(), 1);
    expect(g.mover({ id: 2, x: 400, y: 400 })).toBe(false);
    expect(g.soltar({ id: 2, x: 400, y: 400 })).toBe(false);
    expect(g.fase()).toBe("espera");
    expect(e.aoPegar).not.toHaveBeenCalled();
  });

  it("sem apertar antes: mover e soltar devolvem false", () => {
    const { g } = montar();
    expect(g.mover({ id: 1, x: 10, y: 10 })).toBe(false);
    expect(g.soltar({ id: 1, x: 10, y: 10 })).toBe(false);
    expect(g.fase()).toBe("nada");
  });

  it("apertar de novo com um gesto velho vivo (o soltar se perdeu): larga o velho sem pedir nada e começa o novo", () => {
    const { g, e, estado } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    estado.sob = "B";
    g.mover({ id: 1, x: 200, y: 100 });
    expect(g.fase()).toBe("arrastando");
    g.apertar(mouse(50, 50), alvo({ pecaId: "p2" }), 1);
    expect(e.aoLargar).toHaveBeenCalledTimes(1);
    expect(e.aoSoltar).not.toHaveBeenCalled();
    expect(g.fase()).toBe("espera");
  });
});

describe("Mural — arrasto da peça: toque", () => {
  it("andou 12 px antes dos 300 ms: cede (mover devolve false, fase nada) e nunca pega", () => {
    const { g, e } = montar();
    expect(g.apertar(dedo(100, 100), alvo(), 1)).toBe(true);
    vi.advanceTimersByTime(150);
    expect(g.mover({ id: 1, x: 112, y: 100 })).toBe(false);
    expect(g.fase()).toBe("nada");
    vi.advanceTimersByTime(1000);
    expect(e.aoPegar).not.toHaveBeenCalled();
    expect(e.aoAvisar).not.toHaveBeenCalled();
    expect(g.mover({ id: 1, x: 130, y: 100 })).toBe(false); // daqui em diante é do quadro
  });

  it("tremida de até 9 px não cede (o dedo treme): a peça continua na espera", () => {
    const { g } = montar();
    g.apertar(dedo(100, 100), alvo(), 1);
    expect(g.mover({ id: 1, x: 108, y: 100 })).toBe(true);
    expect(g.fase()).toBe("espera");
  });

  it("300 ms parado pega a peça; soltar sem destino não pede e engole o clique", () => {
    const { g, e } = montar();
    g.apertar(dedo(100, 100), alvo(), 1);
    vi.advanceTimersByTime(299);
    expect(g.fase()).toBe("espera");
    vi.advanceTimersByTime(1);
    expect(g.fase()).toBe("arrastando");
    expect(e.aoPegar).toHaveBeenCalledTimes(1);
    expect(e.aoPegar).toHaveBeenCalledWith("p1", { x: 100, y: 100 });
    expect(g.soltar({ id: 1, x: 100, y: 100 })).toBe(true);
    expect(e.aoSoltar).not.toHaveBeenCalled();
    expect(e.aoLargar).toHaveBeenCalledTimes(1);
  });

  it("segurou e depois andou: a sombra segue e soltar sobre o outro bloco pede a troca", () => {
    const { g, e, estado } = montar();
    g.apertar(dedo(100, 100), alvo(), 1);
    vi.advanceTimersByTime(300);
    estado.sob = "B";
    expect(g.mover({ id: 1, x: 100, y: 400 })).toBe(true);
    expect(e.aoAndar).toHaveBeenLastCalledWith({ x: 100, y: 400 }, "B");
    expect(g.soltar({ id: 1, x: 100, y: 400 })).toBe(true);
    expect(e.aoSoltar).toHaveBeenCalledWith("p1", "B");
  });

  it("a posição de pegar é a de onde o dedo está aos 300 ms (tremeu um pouco, mas não cedeu)", () => {
    const { g, e } = montar();
    g.apertar(dedo(100, 100), alvo(), 1);
    g.mover({ id: 1, x: 104, y: 103 });
    vi.advanceTimersByTime(300);
    expect(e.aoPegar).toHaveBeenCalledWith("p1", { x: 104, y: 103 });
  });

  it("peça lançada: 300 ms parado dá o aviso (1 vez), não pega, e o quadro não anda depois", () => {
    const { g, e } = montar();
    g.apertar(dedo(100, 100), alvo({ pega: "lancada" }), 1);
    vi.advanceTimersByTime(300);
    expect(g.fase()).toBe("barrado");
    expect(e.aoAvisar).toHaveBeenCalledTimes(1);
    expect(e.aoAvisar).toHaveBeenCalledWith("lancada");
    expect(g.mover({ id: 1, x: 300, y: 100 })).toBe(true);
    expect(e.aoAvisar).toHaveBeenCalledTimes(1);
    expect(e.aoPegar).not.toHaveBeenCalled();
    expect(g.soltar({ id: 1, x: 300, y: 100 })).toBe(true);
  });

  it("toque simples (soltou antes dos 300 ms): é clique e o timer não dispara depois", () => {
    const { g, e } = montar();
    g.apertar(dedo(100, 100), alvo(), 1);
    vi.advanceTimersByTime(100);
    expect(g.soltar({ id: 1, x: 100, y: 100 })).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(e.aoPegar).not.toHaveBeenCalled();
    expect(g.fase()).toBe("nada");
  });

  it("agendar injetado: a máquina usa o relógio que recebe (e cancela o que agendou)", () => {
    const cancelar = vi.fn();
    const agendar = vi.fn(() => cancelar);
    const e = { aoPegar: vi.fn(), aoAndar: vi.fn(), aoLargar: vi.fn(), aoSoltar: vi.fn(), aoAvisar: vi.fn(), blocoSob: () => null, destinoValido: () => true };
    const g = criarGestoPeca({ ...e, agendar });
    g.apertar(dedo(10, 10), alvo(), 1);
    expect(agendar).toHaveBeenCalledWith(expect.any(Function), 300);
    g.soltar({ id: 1, x: 10, y: 10 });
    expect(cancelar).toHaveBeenCalledTimes(1);
  });
});

describe("Mural — arrasto da peça: cancelar e reavaliar", () => {
  it("cancelar no meio do arrasto: aoLargar 1x, aoSoltar nunca; e depois soltar não pede nada", () => {
    const { g, e, estado } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    estado.sob = "B";
    g.mover({ id: 1, x: 200, y: 100 });
    g.cancelar();
    expect(e.aoLargar).toHaveBeenCalledTimes(1);
    expect(e.aoSoltar).not.toHaveBeenCalled();
    expect(g.fase()).toBe("nada");
    expect(g.soltar({ id: 1, x: 200, y: 100 })).toBe(false);
    expect(e.aoSoltar).not.toHaveBeenCalled();
    g.cancelar(); // de novo: nada a largar
    expect(e.aoLargar).toHaveBeenCalledTimes(1);
  });

  it("cancelar na espera do toque limpa o timer (a peça não é pega depois)", () => {
    const { g, e } = montar();
    g.apertar(dedo(100, 100), alvo(), 1);
    g.cancelar();
    expect(g.fase()).toBe("nada");
    vi.advanceTimersByTime(1000);
    expect(e.aoPegar).not.toHaveBeenCalled();
    expect(e.aoLargar).not.toHaveBeenCalled(); // não estava arrastando: não há sombra para largar
  });

  it("cancelar com a peça barrada só zera (sem aoLargar)", () => {
    const { g, e } = montar();
    g.apertar(mouse(100, 100), alvo({ pega: "lancada" }), 1);
    g.mover({ id: 1, x: 200, y: 100 });
    g.cancelar();
    expect(g.fase()).toBe("nada");
    expect(e.aoLargar).not.toHaveBeenCalled();
  });

  it("reavaliar com o ponteiro parado chama aoAndar com o bloco novo (o quadro andou por baixo)", () => {
    const { g, e, estado } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    estado.sob = "A";
    g.mover({ id: 1, x: 150, y: 100 });
    expect(e.aoAndar).toHaveBeenLastCalledWith({ x: 150, y: 100 }, null);
    estado.sob = "C";
    g.reavaliar();
    expect(e.aoAndar).toHaveBeenLastCalledWith({ x: 150, y: 100 }, "C");
    estado.sob = null;
    g.reavaliar();
    expect(e.aoAndar).toHaveBeenLastCalledWith({ x: 150, y: 100 }, null);
  });

  it("reavaliar fora do arrasto não faz nada", () => {
    const { g, e } = montar();
    g.reavaliar();
    g.apertar(mouse(100, 100), alvo(), 1);
    g.reavaliar();
    expect(e.aoAndar).not.toHaveBeenCalled();
  });

  it("a máquina pergunta o destino à `destinoValido` só para blocos que não são o de origem", () => {
    const { g, e, estado } = montar();
    g.apertar(mouse(100, 100), alvo(), 1);
    estado.sob = "A";
    g.mover({ id: 1, x: 150, y: 100 });
    expect(e.destinoValido).not.toHaveBeenCalled();
    estado.sob = "B";
    g.mover({ id: 1, x: 250, y: 100 });
    expect(e.destinoValido).toHaveBeenCalledWith("B", "p1");   // Task 16E: com o id da peça (o lugar de hoje dela nunca é destino)
  });

  it("peça sem bloco de origem (blocoChave null): qualquer bloco válido serve de destino", () => {
    const { g, e, estado } = montar();
    g.apertar(mouse(100, 100), alvo({ blocoChave: null }), 1);
    estado.sob = "A";
    g.mover({ id: 1, x: 150, y: 100 });
    g.soltar({ id: 1, x: 150, y: 100 });
    expect(e.aoSoltar).toHaveBeenCalledWith("p1", "A");
  });
});
