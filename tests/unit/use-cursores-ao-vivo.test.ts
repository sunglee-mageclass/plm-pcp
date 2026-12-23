// @vitest-environment happy-dom
// Mural — Task 13: `useCursoresAoVivo` (o canal da presença por posição) com um canal Supabase FALSO (molde de `use-coedicao-ao-vivo.test.ts`), RENDER de verdade (react-dom/client + happy-dom, sem testing-library).
// O que se trava aqui: canal próprio e sem eco · nada enviado antes de `SUBSCRIBED` (o `send` antes disso cairia num POST REST) · ritmo · "saí do quadro" · aba em segundo plano · quem sai da presença perde a seta ·
// quem para some em 5 s · payload ruim é ignorado · canal remanescente é removido e o canal é fechado ao desmontar.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Falso = {
  topic: string; config: any;
  handlers: Record<string, (msg: any) => void>;
  sends: any[]; tracks: any[];
  estado: Record<string, Array<{ nome?: string }>>;
  statusCb: ((s: string) => void) | null;
  on(tipo: string, filtro: { event: string }, cb: (msg: any) => void): Falso;
  subscribe(cb: (s: string) => void): Falso;
  track(p: any): Promise<string>;
  send(m: any): Promise<string>;
  presenceState(): Record<string, Array<{ nome?: string }>>;
};
const mock = vi.hoisted(() => ({
  canais: [] as any[], criados: [] as any[], removidos: [] as any[],
  user: { id: "eu", email: "eu@x.com" } as { id: string; email: string } | null,
  nome: "Eu Mesmo",
}));
function fabricar(nome: string, config: any): Falso {
  const ch: Falso = {
    topic: `realtime:${nome}`, config, handlers: {}, sends: [], tracks: [], estado: {}, statusCb: null,
    on(tipo, filtro, cb) { ch.handlers[`${tipo}:${filtro.event}`] = cb; return ch; },
    subscribe(cb) { ch.statusCb = cb; return ch; },
    track(p) { ch.tracks.push(p); return Promise.resolve("ok"); },
    send(m) { ch.sends.push(m); return Promise.resolve("ok"); },
    presenceState() { return ch.estado; },
  };
  return ch;
}
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    getChannels: () => mock.canais,
    channel: (nome: string, config: any) => { const ch = fabricar(nome, config?.config); mock.canais.push(ch); mock.criados.push(ch); return ch; },
    removeChannel: vi.fn(async (ch: any) => { mock.canais = mock.canais.filter((c) => c !== ch); mock.removidos.push(ch); return "ok"; }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { nome: mock.nome } }) }) }) }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: mock.user }) }));

import { useCursoresAoVivo } from "@/hooks/useCursoresAoVivo";
import { CURSOR_PARADO_MS, INTERVALO_CURSOR_MS } from "@/lib/mural/cursor";
import type { Ancora } from "@/lib/mural/ancora";

const CANAL = "colab-cursor:mural:loja-1";
const pt = (dx: number, dy = dx): Ancora => ({ chave: "faixa:id:c1", dx, dy });

let api: ReturnType<typeof useCursoresAoVivo>;
const apis: Array<ReturnType<typeof useCursoresAoVivo>> = [];
function Probe({ canal }: { canal: string | null }) {
  api = useCursoresAoVivo({ canal });
  apis.push(api);
  return null;
}
const limpezas: Array<() => void> = [];
async function montar(canal: string | null = CANAL) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe, { canal }))); });
  await act(async () => { await vi.advanceTimersByTimeAsync(5); });   // o nome da pessoa (a query) resolve
  const desmontar = () => { act(() => { root.unmount(); }); container.remove(); qc.clear(); };
  limpezas.push(desmontar);
  return { desmontar };
}
const canal = (): Falso => mock.criados[mock.criados.length - 1];
const assinar = () => act(() => { canal().statusCb?.("SUBSCRIBED"); });
const avancar = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const receber = (ch: Falso, payload: unknown) => act(() => { ch.handlers["broadcast:cursor"]?.({ payload }); });
const presenca = (ch: Falso, estado: Falso["estado"]) => act(() => { ch.estado = estado; ch.handlers["presence:sync"]?.({}); });
/** Outra aba entra na presença: sem companhia nada é enviado. */
const comCompanhia = (ch: Falso, extra: Falso["estado"] = {}) => presenca(ch, { "outro::a": [{ nome: "Outro" }], ...extra });
const enviados = (ch: Falso) => ch.sends.filter((s) => s.event === "cursor").map((s) => s.payload);
function visibilidade(v: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
}

beforeEach(() => {
  mock.canais = []; mock.criados = []; mock.removidos = [];
  mock.user = { id: "eu", email: "eu@x.com" };
  apis.length = 0;
  vi.useFakeTimers();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});
afterEach(() => {
  for (const f of limpezas.splice(0)) { try { f(); } catch { /* já desmontado */ } }
  vi.useRealTimers();
});

describe("useCursoresAoVivo — o canal", () => {
  it("sem canal (null) ou sem usuário: nenhum canal é aberto e mover não lança", async () => {
    await montar(null);
    expect(mock.criados).toHaveLength(0);
    act(() => api.mover(pt(1)));
    act(() => api.mover(null));
    expect(api.cursores).toEqual([]);
    mock.user = null;
    await montar(CANAL);
    expect(mock.criados).toHaveLength(0);
  });

  it("abre o canal próprio: presença por aba (`userId::abaId`), broadcast sem eco, e anuncia só o nome ao assinar", async () => {
    await montar();
    expect(mock.criados).toHaveLength(1);
    const ch = canal();
    expect(ch.topic).toBe(`realtime:${CANAL}`);
    expect(ch.config.broadcast).toEqual({ self: false });
    expect(ch.config.presence.key).toMatch(/^eu::.+/);
    expect(ch.tracks).toHaveLength(0);          // ainda não assinou
    assinar();
    expect(ch.tracks).toEqual([{ nome: "Eu Mesmo" }]);   // presença carrega só o dado estável
  });

  it("remove o canal remanescente do mesmo tópico antes de criar o seu", async () => {
    const velho = fabricar(CANAL, {});
    mock.canais.push(velho);
    await montar();
    expect(mock.removidos).toContain(velho);
    expect(mock.criados).toHaveLength(1);
  });

  it("desmontar fecha o canal (isso é o `presence leave` que tira a seta dos outros) e cancela o envio pendente", async () => {
    const { desmontar } = await montar();
    assinar();
    const ch = canal();
    comCompanhia(ch);
    act(() => api.mover(pt(1)));
    act(() => api.mover(pt(2)));   // pendente
    desmontar();
    expect(mock.removidos).toContain(ch);
    avancar(5 * INTERVALO_CURSOR_MS);
    expect(enviados(ch)).toHaveLength(1);       // o pendente não saiu depois de fechar
  });
});

describe("useCursoresAoVivo — enviar", () => {
  it("nada é enviado antes de SUBSCRIBED (o send de um canal que não entrou cairia num POST REST)", async () => {
    await montar();
    const ch = canal();
    comCompanhia(ch);                       // há companhia, mas o canal ainda não entrou
    act(() => api.mover(pt(1)));
    avancar(2 * INTERVALO_CURSOR_MS);
    expect(ch.sends).toHaveLength(0);
    assinar();
    avancar(INTERVALO_CURSOR_MS + 1);
    act(() => api.mover(pt(2)));
    expect(enviados(ch)).toEqual([{ key: ch.config.presence.key, ancora: pt(2) }]);
  });

  it("o 1º ponto vai na hora e o ritmo é no máximo 8 por segundo, com o último ponto sempre chegando", async () => {
    await montar();
    assinar();
    const ch = canal();
    comCompanhia(ch);
    for (let i = 0; i < 100; i++) { act(() => api.mover(pt(i))); avancar(10); }
    avancar(INTERVALO_CURSOR_MS);
    const env = enviados(ch);
    expect(env.length).toBeGreaterThanOrEqual(8);
    expect(env.length).toBeLessThanOrEqual(9);
    expect(env[0].ancora).toEqual(pt(0));
    expect(env[env.length - 1].ancora).toEqual(pt(99));
  });

  it("mover(null) cancela o pendente e avisa na hora (uma vez); o pendente nunca sai depois do 'saí'", async () => {
    await montar();
    assinar();
    const ch = canal();
    comCompanhia(ch);
    act(() => api.mover(pt(1)));
    act(() => api.mover(pt(2)));            // pendente
    act(() => api.mover(null));
    expect(enviados(ch).map((p) => p.ancora)).toEqual([pt(1), null]);
    act(() => api.mover(null));             // o ponteiro continua fora: não repete o aviso
    act(() => api.mover(null));
    avancar(5 * INTERVALO_CURSOR_MS);
    expect(enviados(ch).map((p) => p.ancora)).toEqual([pt(1), null]);
    // voltou ao quadro: volta a enviar
    act(() => api.mover(pt(3)));
    expect(enviados(ch).map((p) => p.ancora)).toEqual([pt(1), null, pt(3)]);
  });

  it("sozinho na presença nada é enviado; quando outra aba entra o envio começa, e quando ela sai para de novo", async () => {
    await montar();
    assinar();
    const ch = canal();
    presenca(ch, { [ch.config.presence.key]: [{ nome: "Eu Mesmo" }] });   // só eu (a minha própria aba não conta como companhia)
    expect(api.outros).toBe(0);
    act(() => api.mover(pt(1)));
    avancar(2 * INTERVALO_CURSOR_MS);
    act(() => api.mover(pt(2)));
    expect(ch.sends).toHaveLength(0);
    comCompanhia(ch);
    expect(api.outros).toBe(1);
    avancar(INTERVALO_CURSOR_MS + 1);
    act(() => api.mover(pt(3)));
    expect(enviados(ch).map((p) => p.ancora)).toEqual([pt(3)]);
    presenca(ch, { [ch.config.presence.key]: [{ nome: "Eu Mesmo" }] });   // a outra aba saiu
    expect(api.outros).toBe(0);
    avancar(INTERVALO_CURSOR_MS + 1);
    act(() => api.mover(pt(4)));
    avancar(2 * INTERVALO_CURSOR_MS);
    expect(enviados(ch)).toHaveLength(1);
  });

  it("`outros` conta as OUTRAS abas (2 abas da mesma pessoa contam 2) e volta a 0 ao desmontar", async () => {
    const { desmontar } = await montar();
    assinar();
    const ch = canal();
    expect(api.outros).toBe(0);
    presenca(ch, { [ch.config.presence.key]: [{ nome: "Eu" }], "ana::1": [{ nome: "Ana" }], "ana::2": [{ nome: "Ana" }], "eu::outra-aba": [{ nome: "Eu" }] });
    expect(api.outros).toBe(3);
    desmontar();
  });

  it("mover(null) sem nunca ter mexido não envia nada", async () => {
    await montar();
    assinar();
    comCompanhia(canal());
    act(() => api.mover(null));
    expect(enviados(canal())).toHaveLength(0);
  });

  it("aba em segundo plano não envia; ao ficar oculta cancela o pendente e avisa que saiu", async () => {
    await montar();
    assinar();
    const ch = canal();
    comCompanhia(ch);
    act(() => api.mover(pt(1)));
    act(() => api.mover(pt(2)));            // pendente
    visibilidade("hidden");
    expect(enviados(ch).map((p) => p.ancora)).toEqual([pt(1), null]);
    act(() => api.mover(pt(3)));            // oculta: ignorado
    avancar(5 * INTERVALO_CURSOR_MS);
    expect(enviados(ch)).toHaveLength(2);
    visibilidade("visible");
    act(() => api.mover(pt(4)));
    expect(enviados(ch).map((p) => p.ancora)).toEqual([pt(1), null, pt(4)]);
  });

  it("`mover` tem identidade estável (vai direto num ouvinte de pointermove)", async () => {
    await montar();
    assinar();
    comCompanhia(canal());
    act(() => api.mover(pt(1)));
    avancar(INTERVALO_CURSOR_MS + 1);
    expect(new Set(apis.map((a) => a.mover)).size).toBe(1);
  });
});

describe("useCursoresAoVivo — receber", () => {
  const ANA = "ana::aba1";
  async function comAna() {
    await montar();
    assinar();
    const ch = canal();
    presenca(ch, { [ANA]: [{ nome: "Ana" }], [ch.config.presence.key]: [{ nome: "Eu Mesmo" }] });
    return ch;
  }

  it("a posição de quem está na presença vira cursor (nome da presença, userId sem a aba, `visto` pelo relógio de quem recebe)", async () => {
    const ch = await comAna();
    const antes = Date.now();
    receber(ch, { key: ANA, ancora: pt(10, 20) });
    expect(api.cursores).toEqual([{ chave: ANA, userId: "ana", nome: "Ana", ancora: pt(10, 20), visto: antes }]);
    avancar(300);
    receber(ch, { key: ANA, ancora: pt(11, 21), visto: 1 });   // um `visto` mandado pelo remetente é ignorado
    expect(api.cursores).toHaveLength(1);
    expect(api.cursores[0].ancora).toEqual(pt(11, 21));
    expect(api.cursores[0].visto).toBe(antes + 300);
  });

  it("nunca mostra a própria seta, nem payload mal formado", async () => {
    const ch = await comAna();
    receber(ch, { key: ch.config.presence.key, ancora: pt(1) });                // eco de mim mesmo
    receber(ch, undefined);
    receber(ch, { ancora: pt(1) });                                              // sem chave
    receber(ch, { key: 7, ancora: pt(1) });
    receber(ch, { key: ANA, ancora: { chave: "faixa:a", dx: "x", dy: 1 } });     // âncora ruim
    receber(ch, { key: ANA });                                                   // sem âncora
    receber(ch, { key: ANA, ancora: { chave: "faixa:a", dx: NaN, dy: 1 } });
    expect(api.cursores).toEqual([]);
  });

  it("o broadcast que chega ANTES da presença espera: a seta aparece quando a pessoa entra na presença", async () => {
    await montar();
    assinar();
    const ch = canal();
    receber(ch, { key: ANA, ancora: pt(5) });
    expect(api.cursores).toEqual([]);
    presenca(ch, { [ANA]: [{ nome: "Ana" }] });
    expect(api.cursores.map((c) => c.nome)).toEqual(["Ana"]);
  });

  it("'saí do quadro' (ancora null) tira a seta na hora", async () => {
    const ch = await comAna();
    receber(ch, { key: ANA, ancora: pt(1) });
    expect(api.cursores).toHaveLength(1);
    receber(ch, { key: ANA, ancora: null });
    expect(api.cursores).toEqual([]);
  });

  it("quem sai da presença (leave) perde a seta, e se voltar não reaparece com a posição velha", async () => {
    const ch = await comAna();
    receber(ch, { key: ANA, ancora: pt(1) });
    expect(api.cursores).toHaveLength(1);
    presenca(ch, { [ch.config.presence.key]: [{ nome: "Eu Mesmo" }] });   // a Ana saiu
    expect(api.cursores).toEqual([]);
    presenca(ch, { [ANA]: [{ nome: "Ana" }] });                           // voltou, mas ainda não mexeu
    expect(api.cursores).toEqual([]);
  });

  it("duas abas da mesma pessoa = duas setas, cada uma no seu lugar", async () => {
    const ch = await comAna();
    presenca(ch, { "ana::aba1": [{ nome: "Ana" }], "ana::aba2": [{ nome: "Ana" }] });
    receber(ch, { key: "ana::aba1", ancora: pt(1) });
    receber(ch, { key: "ana::aba2", ancora: pt(2) });
    expect(api.cursores.map((c) => [c.chave, c.userId])).toEqual([["ana::aba1", "ana"], ["ana::aba2", "ana"]]);
  });

  it("a seta de quem parou some depois de 5 s (e volta se a pessoa mexer de novo)", async () => {
    const ch = await comAna();
    receber(ch, { key: ANA, ancora: pt(1) });
    avancar(CURSOR_PARADO_MS - 1000);
    expect(api.cursores).toHaveLength(1);
    avancar(2000);                                  // passou de 5 s: a varredura de 1 s tira
    expect(api.cursores).toEqual([]);
    receber(ch, { key: ANA, ancora: pt(2) });
    expect(api.cursores).toHaveLength(1);
  });

  it("nome gigante vindo da rede é cortado e nome ausente vira 'Alguém'", async () => {
    await montar();
    assinar();
    const ch = canal();
    presenca(ch, { "x::a": [{ nome: "N".repeat(500) }], "y::a": [{}] });
    receber(ch, { key: "x::a", ancora: pt(1) });
    receber(ch, { key: "y::a", ancora: pt(2) });
    expect(api.cursores[0].nome.length).toBeLessThanOrEqual(80);
    expect(api.cursores[1].nome).toBe("Alguém");
  });
});
