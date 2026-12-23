// Mural — Task 13: a PRESENÇA AO VIVO, a parte pura (`@/lib/mural/cursor`): o emissor com limite de envios, a limpeza de quem parou, a leitura do que chega pela rede e a cor de cada pessoa.
// Relógio falso do Vitest (o emissor lê `Date.now()` e usa `setTimeout`): nada espera de verdade.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Ancora } from "@/lib/mural/ancora";
import { CHART_CATEGORICAL } from "@/lib/chart-colors";
import {
  CURSOR_PARADO_MS, INTERVALO_CURSOR_MS, corDoCursor, criarEmissorCursor, lerAncora, limparCursoresParados, userIdDaChave, type CursorRemoto,
} from "@/lib/mural/cursor";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const pt = (dx: number, dy = dx): Ancora => ({ chave: "faixa:id:c1", dx, dy });

describe("constantes", () => {
  it("8 envios por segundo e some depois de 5 s parado", () => {
    expect(INTERVALO_CURSOR_MS).toBe(125);
    expect(1000 / INTERVALO_CURSOR_MS).toBe(8);
    expect(CURSOR_PARADO_MS).toBe(5000);
  });
});

describe("criarEmissorCursor", () => {
  it("o 1º ponto vai na hora", () => {
    const enviar = vi.fn();
    criarEmissorCursor(enviar).mover(pt(1));
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar).toHaveBeenLastCalledWith(pt(1));
  });

  it("no maximo 8 envios por segundo, e o ultimo ponto sempre chega", () => {
    const envios: Array<{ a: Ancora; t: number }> = [];
    const t0 = Date.now();
    const e = criarEmissorCursor((a) => envios.push({ a, t: Date.now() - t0 }));
    // 100 chamadas, uma a cada 10 ms = 1000 ms
    for (let i = 0; i < 100; i++) { e.mover(pt(i)); vi.advanceTimersByTime(10); }
    vi.advanceTimersByTime(INTERVALO_CURSOR_MS); // deixa o envio atrasado do último ponto sair
    expect(envios.length).toBeGreaterThanOrEqual(8);
    expect(envios.length).toBeLessThanOrEqual(9);
    expect(envios[envios.length - 1].a).toEqual(pt(99));
    // nunca dois envios a menos de 125 ms um do outro
    for (let i = 1; i < envios.length; i++) expect(envios[i].t - envios[i - 1].t).toBeGreaterThanOrEqual(INTERVALO_CURSOR_MS);
  });

  it("várias chamadas no mesmo instante: o 1º vai na hora e as outras viram UM envio, com a última posição", () => {
    const enviar = vi.fn();
    const e = criarEmissorCursor(enviar);
    for (let i = 0; i < 10; i++) e.mover(pt(i));
    expect(enviar).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(INTERVALO_CURSOR_MS);
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(enviar).toHaveBeenLastCalledWith(pt(9));
    vi.advanceTimersByTime(10 * INTERVALO_CURSOR_MS);
    expect(enviar).toHaveBeenCalledTimes(2); // nada sobrou
  });

  it("o envio atrasado não é reiniciado a cada chamada (limite, não espera): o ponto sai no fim do intervalo mesmo com o mouse sempre mexendo", () => {
    const enviar = vi.fn();
    const e = criarEmissorCursor(enviar);
    e.mover(pt(0));
    for (let i = 1; i <= 11; i++) { vi.advanceTimersByTime(10); e.mover(pt(i)); }   // 110 ms de movimento contínuo
    expect(enviar).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(15);                                                      // 125 ms desde o 1º
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(enviar).toHaveBeenLastCalledWith(pt(11));
  });

  it("quem parou e volta depois do intervalo é enviado na hora", () => {
    const enviar = vi.fn();
    const e = criarEmissorCursor(enviar);
    e.mover(pt(1));
    vi.advanceTimersByTime(INTERVALO_CURSOR_MS + 1);
    e.mover(pt(2));
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(enviar).toHaveBeenLastCalledWith(pt(2));
  });

  it("cancelar nao envia o pendente", () => {
    const enviar = vi.fn();
    const e = criarEmissorCursor(enviar);
    e.mover(pt(1));
    e.mover(pt(2)); // pendente
    e.cancelar();
    vi.advanceTimersByTime(10 * INTERVALO_CURSOR_MS);
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("depois de cancelar o emissor volta a funcionar", () => {
    const enviar = vi.fn();
    const e = criarEmissorCursor(enviar);
    e.mover(pt(1));
    e.mover(pt(2));
    e.cancelar();
    vi.advanceTimersByTime(INTERVALO_CURSOR_MS);
    e.mover(pt(3));
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(enviar).toHaveBeenLastCalledWith(pt(3));
  });

  it("aceita um relógio de fora (o 2º parâmetro)", () => {
    const enviar = vi.fn();
    let agora = 1000;
    const e = criarEmissorCursor(enviar, () => agora);
    e.mover(pt(1));
    agora += 50;
    e.mover(pt(2));
    expect(enviar).toHaveBeenCalledTimes(1);   // 50 ms < 125 ms: espera
    agora += 100;
    e.mover(pt(3));                            // 150 ms desde o envio, mas o timer ainda não correu: o ponto fica pendente...
    vi.advanceTimersByTime(INTERVALO_CURSOR_MS);
    expect(enviar).toHaveBeenLastCalledWith(pt(3));   // ...e sai com a última posição
  });
});

describe("limparCursoresParados", () => {
  const c = (chave: string, visto: number): CursorRemoto => ({ chave, userId: chave.split("::")[0], nome: chave, ancora: pt(1), visto });

  it("limparCursoresParados tira quem passou de 5 s", () => {
    const lista = [c("a::1", 0), c("b::1", 3000), c("c::1", 5000), c("d::1", 9000)];
    expect(limparCursoresParados(lista, 10000).map((x) => x.chave)).toEqual(["c::1", "d::1"]);   // a (10 s) e b (7 s) passaram; c está em exatamente 5 s
    expect(limparCursoresParados(lista, 8000).map((x) => x.chave)).toEqual(["b::1", "c::1", "d::1"]);
  });

  it("exatamente 5 s ainda aparece; 1 ms a mais some", () => {
    const lista = [c("a::1", 1000)];
    expect(limparCursoresParados(lista, 1000 + CURSOR_PARADO_MS)).toHaveLength(1);
    expect(limparCursoresParados(lista, 1000 + CURSOR_PARADO_MS + 1)).toHaveLength(0);
  });

  it("não tira ninguém = devolve a MESMA lista (não redesenha à toa) e não altera a de entrada", () => {
    const lista = [c("a::1", 9000), c("b::1", 9500)];
    expect(limparCursoresParados(lista, 10000)).toBe(lista);
    const velha = [c("a::1", 0)];
    limparCursoresParados(velha, 10000);
    expect(velha).toHaveLength(1);
  });

  it("lista vazia continua vazia", () => {
    expect(limparCursoresParados([], 123)).toEqual([]);
  });
});

describe("lerAncora (o que chega pela rede nunca é confiável)", () => {
  it("aceita uma âncora completa", () => {
    expect(lerAncora({ chave: "sub:abc", dx: 10.5, dy: -3 })).toEqual({ chave: "sub:abc", dx: 10.5, dy: -3 });
  });
  it("recusa o que não é âncora", () => {
    for (const ruim of [null, undefined, 1, "x", [], {}, { chave: "a" }, { chave: "", dx: 1, dy: 1 }, { chave: 3, dx: 1, dy: 1 },
      { chave: "a", dx: "1", dy: 1 }, { chave: "a", dx: NaN, dy: 1 }, { chave: "a", dx: 1, dy: Infinity }, { chave: "x".repeat(300), dx: 1, dy: 1 }]) {
      expect(lerAncora(ruim)).toBeNull();
    }
  });
  it("devolve só os 3 campos (descarta o que vier a mais)", () => {
    expect(lerAncora({ chave: "a", dx: 1, dy: 2, extra: "lixo" })).toEqual({ chave: "a", dx: 1, dy: 2 });
  });
});

describe("corDoCursor / userIdDaChave", () => {
  it("a cor é uma das 8 categóricas, a MESMA para a mesma pessoa e vem do userId", () => {
    const u = "11111111-2222-3333-4444-555555555555";
    expect(CHART_CATEGORICAL).toContain(corDoCursor(u));
    expect(corDoCursor(u)).toBe(corDoCursor(u));
  });
  it("pessoas diferentes se espalham pela paleta", () => {
    const usadas = new Set<string>();
    for (let i = 0; i < 64; i++) usadas.add(corDoCursor(`usuario-${i}`));
    expect(usadas.size).toBeGreaterThanOrEqual(6);
    for (const cor of usadas) expect(CHART_CATEGORICAL).toContain(cor);
  });
  it("userIdDaChave tira a aba (`userId::abaId`)", () => {
    expect(userIdDaChave("u-1::aba-9")).toBe("u-1");
    expect(userIdDaChave("sem-aba")).toBe("sem-aba");
  });
});
