// Mural — Task 13: a PRESENÇA AO VIVO, a parte pura (`@/lib/mural/cursor`): o emissor com limite de envios, a limpeza de quem parou, a leitura do que chega pela rede e a cor de cada pessoa.
// Relógio falso do Vitest (o emissor lê `Date.now()` e usa `setTimeout`): nada espera de verdade.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Ancora } from "@/lib/mural/ancora";
import { CHART_CATEGORICAL } from "@/lib/chart-colors";
import {
  CURSOR_PARADO_MS, INTERVALO_CURSOR_MS, MAX_POSICOES, chavePresencaValida, corDoCursor, criarEmissorCursor, guardarPosicao, lerAncora, limparCursoresParados, nomeParaPublicar, podarPosicoes, userIdDaChave,
  type CursorRemoto,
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

describe("chavePresencaValida (a chave que chega pela rede tem o formato `userId::abaId` que o hook gera)", () => {
  it("aceita o que o próprio hook gera: uuid::uuid e a reserva `epoch-número`", () => {
    expect(chavePresencaValida("11111111-2222-3333-4444-555555555555::aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")).toBe(true);
    expect(chavePresencaValida("11111111-2222-3333-4444-555555555555::1735000000000-123456789")).toBe(true);
    expect(chavePresencaValida("ana::aba1")).toBe(true);
    expect(chavePresencaValida("a::b")).toBe(true);
    expect(chavePresencaValida(`${"x".repeat(64)}::${"y".repeat(64)}`)).toBe(true);   // o limite: 64 de cada lado
  });
  it("recusa o que não é texto, não tem `::` exato, é gigante ou tem símbolo", () => {
    const ruins: unknown[] = [
      undefined, null, 7, {}, [], true,
      "", "::", "a::", "::b", "semdoispontos", "a:b", "a::b::c", "a:::b",
      `${"x".repeat(65)}::a`, `a::${"y".repeat(65)}`, "x".repeat(5000),
      "a b::c", "a::b c", "a/b::c", "<img src=x>::a", "a::b\n", "\na::b", "a\u0000::b", "ação::b", "a::b;c",
    ];
    for (const r of ruins) expect(chavePresencaValida(r), JSON.stringify(r)).toBe(false);
  });
});

describe("podarPosicoes (toda posição guardada expira, com ou sem nome na presença)", () => {
  it("tira a que passou de 5 s e devolve quantas saíram; exatamente 5 s ainda fica", () => {
    const m = new Map([["velha::a", { visto: 0 }], ["no-limite::a", { visto: 1000 }], ["nova::a", { visto: 5900 }]]);
    expect(podarPosicoes(m, 1000 + CURSOR_PARADO_MS)).toBe(1);
    expect([...m.keys()]).toEqual(["no-limite::a", "nova::a"]);
    expect(podarPosicoes(m, 1000 + CURSOR_PARADO_MS + 1)).toBe(1);
    expect([...m.keys()]).toEqual(["nova::a"]);
  });
  it("não tira ninguém quando todos estão em dia, e mapa vazio fica vazio", () => {
    const m = new Map([["a::a", { visto: 100 }]]);
    expect(podarPosicoes(m, 200)).toBe(0);
    expect(m.size).toBe(1);
    expect(podarPosicoes(new Map(), 999999)).toBe(0);
  });
});

describe("guardarPosicao (teto duro: acima do teto sai a de MENOR `visto`; chave conhecida atualiza NO LUGAR)", () => {
  const v = (visto: number) => ({ visto });
  it("o teto é 100 por padrão", () => { expect(MAX_POSICOES).toBe(100); });
  it("mil chaves distintas deixam só as MAX_POSICOES mais recentes, e as mais velhas são as que saem", () => {
    const m = new Map<string, { visto: number }>();
    for (let i = 0; i < 1000; i++) guardarPosicao(m, `k${i}::a`, v(i));
    expect(m.size).toBe(MAX_POSICOES);
    const chaves = [...m.keys()];
    expect(chaves[0]).toBe(`k${1000 - MAX_POSICOES}::a`);
    expect(chaves[chaves.length - 1]).toBe("k999::a");
  });
  it("chave nova entra no FIM do mapa", () => {
    const m = new Map<string, { visto: number }>();
    guardarPosicao(m, "a::a", v(1), 5);
    guardarPosicao(m, "b::a", v(2), 5);
    guardarPosicao(m, "c::a", v(3), 5);
    expect([...m.keys()]).toEqual(["a::a", "b::a", "c::a"]);
  });
  it("atualizar uma chave já conhecida a atualiza NO LUGAR: nunca cresce o mapa, NÃO muda a ordem e rejuvenesce o `visto` (não é a próxima a sair)", () => {
    const m = new Map<string, { visto: number }>();
    guardarPosicao(m, "a::a", v(1), 3);
    guardarPosicao(m, "b::a", v(2), 3);
    guardarPosicao(m, "c::a", v(3), 3);
    guardarPosicao(m, "a::a", v(10), 3);                  // `a` mexeu de novo
    expect(m.size).toBe(3);
    expect([...m.keys()]).toEqual(["a::a", "b::a", "c::a"]);   // a ordem é a de 1ª aparição: `a` continua na frente
    expect(m.get("a::a")).toEqual(v(10));
    guardarPosicao(m, "d::a", v(4), 3);                   // acima do teto: sai a de menor `visto` (`b`), não a `a` que está na frente mas acabou de mexer
    expect([...m.entries()]).toEqual([["a::a", v(10)], ["c::a", v(3)], ["d::a", v(4)]]);
  });
  it("acima do teto sai a de MENOR `visto`, não a primeira do mapa", () => {
    const m = new Map<string, { visto: number }>();
    guardarPosicao(m, "a::a", v(5), 3);                   // a 1ª do mapa, mas não a mais velha
    guardarPosicao(m, "b::a", v(1), 3);                   // a mais velha
    guardarPosicao(m, "c::a", v(3), 3);
    guardarPosicao(m, "d::a", v(6), 3);
    expect([...m.keys()]).toEqual(["a::a", "c::a", "d::a"]);
  });
  it("empate de `visto`: sai a que entrou primeiro no mapa; a recém-chegada nunca é a que sai", () => {
    const m = new Map<string, { visto: number }>();
    guardarPosicao(m, "a::a", v(7), 2);
    guardarPosicao(m, "b::a", v(7), 2);
    guardarPosicao(m, "c::a", v(7), 2);
    expect([...m.keys()]).toEqual(["b::a", "c::a"]);
    guardarPosicao(m, "d::a", v(1), 2);                   // relógio andou para trás: ainda assim a que acabou de chegar fica
    expect([...m.keys()]).toEqual(["c::a", "d::a"]);
  });
  it("abaixo do teto nada sai", () => {
    const m = new Map<string, { visto: number }>();
    for (let i = 0; i < 5; i++) guardarPosicao(m, `k${i}::a`, v(i), 5);
    expect(m.size).toBe(5);
  });
});

describe("nomeParaPublicar (nunca o e-mail da pessoa nem texto com '@' como nome)", () => {
  it("nome normal passa como está", () => {
    expect(nomeParaPublicar("Maria Souza", "maria@x.com")).toBe("Maria Souza");
    expect(nomeParaPublicar("Maria Souza", undefined)).toBe("Maria Souza");
    expect(nomeParaPublicar("Maria Souza", null)).toBe("Maria Souza");
  });
  it("igual ao e-mail (sem diferenciar maiúscula/espaço) ou com '@' em qualquer parte vira 'Alguém'", () => {
    expect(nomeParaPublicar("maria@x.com", "maria@x.com")).toBe("Alguém");
    expect(nomeParaPublicar("  Maria@X.com ", "maria@x.com")).toBe("Alguém");
    expect(nomeParaPublicar("outra@pessoa.com", "maria@x.com")).toBe("Alguém");
    expect(nomeParaPublicar("Maria (maria@x.com)", "maria@x.com")).toBe("Alguém");
    expect(nomeParaPublicar("@maria", undefined)).toBe("Alguém");
  });
  it("nome vazio ou só espaço vira 'Alguém'", () => {
    expect(nomeParaPublicar("", "maria@x.com")).toBe("Alguém");
    expect(nomeParaPublicar("   ", "maria@x.com")).toBe("Alguém");
  });
});
