// @vitest-environment happy-dom
// Mural — Task 13: `useCursoresAoVivo` (o canal da presença por posição) com um canal Supabase FALSO (molde de `use-coedicao-ao-vivo.test.ts`), RENDER de verdade (react-dom/client + happy-dom, sem testing-library).
// O que se trava aqui: canal próprio e sem eco · nada enviado antes de `SUBSCRIBED` (o `send` antes disso cairia num POST REST) · ritmo · "saí do quadro" · aba em segundo plano · quem sai da presença perde a seta ·
// quem para some em 5 s · payload ruim é ignorado · canal remanescente é removido e o canal é fechado ao desmontar.
// Correção 1 (revisão 13): posição de quem nunca aparece na presença expira e o mapa tem teto · chave fora do formato `userId::abaId` é ignorada · `pronto` cai com CLOSED/CHANNEL_ERROR/TIMED_OUT.
// Deploy E (b), Tarefa 10: o canal é PRIVADO e o tópico é `t:<loja>:<canal>` · sem loja resolvida nenhum canal abre · a presença anuncia payload `{}` (nunca nome nem e-mail) · o NOME de cada seta vem do banco
// (`useNomesColab`, aqui um falso: o que ele resolve fica em `mock.nomesDb`; o de verdade é testado em `colab-hooks-canal-privado.test.ts`), nunca do payload da presença.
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
  tenantId: "loja-1",
  /** o que o banco devolve de nome por id (`colab_nomes`): quem não está aqui é "Alguém" */
  nomesDb: {} as Record<string, string>,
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
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: mock.user }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => mock.tenantId }));
// `useNomesColab` falso: o nome vem de `mock.nomesDb` pelo id (nunca da presença); Map estável enquanto os ids e a tabela não mudam
vi.mock("@/hooks/useNomesColab", () => {
  const cache = new Map<string, Map<string, string>>();
  return {
    useNomesColab: (ids: string[]) => {
      const k = `${[...new Set(ids)].sort().join(",")}|${JSON.stringify(mock.nomesDb)}`;
      let m = cache.get(k);
      if (!m) { m = new Map([...new Set(ids)].map((id) => [id, mock.nomesDb[id] ?? "Alguém"])); cache.set(k, m); }
      return m;
    },
  };
});

import { useCursoresAoVivo } from "@/hooks/useCursoresAoVivo";
import { CURSOR_PARADO_MS, INTERVALO_CURSOR_MS, MAX_POSICOES } from "@/lib/mural/cursor";
import type { Ancora } from "@/lib/mural/ancora";

const CANAL = "colab-cursor:mural:loja-1";
const TOPICO = `t:loja-1:${CANAL}`;   // o tópico real: `t:<loja>:<canal>`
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
  await act(async () => { await vi.advanceTimersByTimeAsync(5); });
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
  mock.tenantId = "loja-1";
  mock.nomesDb = { ana: "Ana", orfa: "Órfã", a: "A", b: "B", c: "C", novo: "Novo", k0: "K0", k1: "K1", eu: "Eu", outro: "Outro" };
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

  it("abre o canal próprio e PRIVADO (`t:<loja>:<canal>`): presença por aba (`userId::abaId`), broadcast sem eco, e anuncia payload VAZIO ao assinar", async () => {
    await montar();
    expect(mock.criados).toHaveLength(1);
    const ch = canal();
    expect(ch.topic).toBe(`realtime:${TOPICO}`);
    expect(ch.config.private).toBe(true);
    expect(ch.config.broadcast).toEqual({ self: false });
    expect(ch.config.presence.key).toMatch(/^eu::.+/);
    expect(ch.tracks).toHaveLength(0);          // ainda não assinou
    assinar();
    expect(ch.tracks).toEqual([{}]);            // nem nome nem e-mail no canal
  });

  it("sem loja resolvida (tenantId vazio) nenhum canal abre; com `escopo: \"global\"` o tópico é `t:global:<canal>` e não precisa de loja", async () => {
    mock.tenantId = "";
    await montar();
    expect(mock.criados).toHaveLength(0);
    const qc = new QueryClient();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    function Global() { api = useCursoresAoVivo({ canal: "colab-cursor:x", escopo: "global" }); return null; }
    act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Global))); });
    expect(mock.criados).toHaveLength(1);
    expect(canal().topic).toBe("realtime:t:global:colab-cursor:x");
    limpezas.push(() => { act(() => { root.unmount(); }); container.remove(); qc.clear(); });
  });

  it("remove o canal remanescente do mesmo tópico antes de criar o seu", async () => {
    const velho = fabricar(TOPICO, {});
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

  it("o nome do payload da presença é IGNORADO: a seta mostra o nome do banco, ou 'Alguém' se o banco não o resolve", async () => {
    mock.nomesDb = { x: "Xavier do Banco" };
    await montar();
    assinar();
    const ch = canal();
    presenca(ch, { "x::a": [{ nome: "Diretor Falso" }], "y::a": [{ nome: "Outro Falso" }] });
    receber(ch, { key: "x::a", ancora: pt(1) });
    receber(ch, { key: "y::a", ancora: pt(2) });
    expect(api.cursores.map((c) => c.nome)).toEqual(["Xavier do Banco", "Alguém"]);
    expect(JSON.stringify(api.cursores)).not.toContain("Falso");
  });

  it("os ids que se pergunta ao banco são os das OUTRAS pessoas na presença (sem repetir; a minha aba não entra)", async () => {
    await montar();
    assinar();
    const ch = canal();
    presenca(ch, { [ch.config.presence.key]: [{}], "ana::1": [{}], "ana::2": [{}], "orfa::a": [{}] });
    expect(api.outros).toBe(3);
    receber(ch, { key: "ana::1", ancora: pt(1) });
    expect(api.cursores.map((c) => c.nome)).toEqual(["Ana"]);
  });
});

describe("useCursoresAoVivo — o mapa de posições tem expiração e teto (Correção 1, I-1)", () => {
  it("a posição de uma chave que NUNCA aparece na presença é apagada depois de 5 s (a próxima mensagem de qualquer um confere)", async () => {
    await montar();
    assinar();
    const ch = canal();
    presenca(ch, { "ana::a": [{ nome: "Ana" }] });
    receber(ch, { key: "fantasma::a", ancora: pt(1) });      // nunca vira presença: não há nome nem seta
    expect(api.cursores).toEqual([]);
    // quem observa: o `Map` da posição apaga a entrada (o resto do hook só mostra o que tem nome, então de fora nada se vê)
    const apagadas: unknown[] = [];
    const orig = Map.prototype.delete;
    const espiao = vi.spyOn(Map.prototype, "delete").mockImplementation(function (this: Map<unknown, unknown>, k: unknown) { apagadas.push(k); return orig.call(this, k); });
    try {
      avancar(CURSOR_PARADO_MS);                              // exatamente 5 s ainda não expirou
      receber(ch, { key: "ana::a", ancora: pt(2) });
      expect(apagadas).not.toContain("fantasma::a");
      apagadas.length = 0;
      avancar(1);                                              // passou de 5 s
      receber(ch, { key: "ana::a", ancora: pt(3) });
      expect(apagadas).toContain("fantasma::a");
    } finally { espiao.mockRestore(); }
    expect(api.cursores.map((c) => c.nome)).toEqual(["Ana"]);
  });

  it("acima do teto as posições MAIS VELHAS saem: 150 chaves que ninguém anunciou deixam só as MAX_POSICOES mais recentes", async () => {
    await montar();
    assinar();
    const ch = canal();
    const total = MAX_POSICOES + 50;
    const chaveDe = (i: number) => `k${i}::a`;
    for (let i = 0; i < total; i++) receber(ch, { key: chaveDe(i), ancora: pt(i) });
    expect(api.cursores).toEqual([]);                          // ninguém na presença: nenhuma seta
    const estado: Falso["estado"] = {};
    for (let i = 0; i < total; i++) estado[chaveDe(i)] = [{ nome: `P${i}` }];
    presenca(ch, estado);                                      // todos entram na presença: aparece o que a memória guardou
    expect(api.cursores).toHaveLength(MAX_POSICOES);
    expect(api.cursores[0].chave).toBe(chaveDe(50));          // as 50 mais velhas saíram
    expect(api.cursores[MAX_POSICOES - 1].chave).toBe(chaveDe(total - 1));
  });

  it("quem já tem posição guardada só atualiza (nunca ocupa uma 2ª vaga) e, com o `visto` novo, não é a próxima a sair", async () => {
    await montar();
    assinar();
    const ch = canal();
    for (let i = 0; i < MAX_POSICOES; i++) receber(ch, { key: `k${i}::a`, ancora: pt(i) });
    avancar(1);
    receber(ch, { key: "k0::a", ancora: pt(999) });           // a mais velha mexe de novo (continua na frente do mapa, mas com `visto` novo)
    receber(ch, { key: "novo::a", ancora: pt(1) });           // 1 a mais que o teto: sai a de menor `visto` agora (`k1`), não a `k0`
    const estado: Falso["estado"] = { "novo::a": [{ nome: "Novo" }], "k0::a": [{ nome: "K0" }], "k1::a": [{ nome: "K1" }] };
    presenca(ch, estado);
    expect(api.cursores.map((c) => c.chave)).toEqual(["k0::a", "novo::a"]);   // e na ordem de 1ª aparição
  });

  it("a ordem de `cursores` NÃO muda quando 2+ pessoas se mexem alternadamente (a seta desliza em vez de pular: o React não reinsere o nó)", async () => {
    await montar();
    assinar();
    const ch = canal();
    presenca(ch, { "a::a": [{ nome: "A" }], "b::a": [{ nome: "B" }], "c::a": [{ nome: "C" }] });
    const ordem = () => api.cursores.map((c) => c.chave);
    receber(ch, { key: "a::a", ancora: pt(1) });
    receber(ch, { key: "b::a", ancora: pt(2) });
    expect(ordem()).toEqual(["a::a", "b::a"]);
    const sequencia: Array<[string, number]> = [["a::a", 3], ["b::a", 4], ["a::a", 5], ["b::a", 6], ["a::a", 7]];
    for (const [key, dx] of sequencia) {
      avancar(125);
      receber(ch, { key, ancora: pt(dx) });
      expect(ordem()).toEqual(["a::a", "b::a"]);              // `a` e `b` continuam na ordem de 1ª aparição
      expect(api.cursores.find((c) => c.chave === key)?.ancora.dx).toBe(dx);   // e o que mexeu mostra a posição nova
    }
    receber(ch, { key: "c::a", ancora: pt(8) });              // quem aparece depois entra no fim
    receber(ch, { key: "a::a", ancora: pt(9) });
    expect(ordem()).toEqual(["a::a", "b::a", "c::a"]);
  });

  it("o `sync` da presença apaga a posição de quem nunca esteve na presença (percorre as posições, não os nomes)", async () => {
    await montar();
    assinar();
    const ch = canal();
    receber(ch, { key: "orfa::a", ancora: pt(1) });            // o broadcast chegou e a pessoa nunca foi anunciada
    presenca(ch, { "ana::a": [{ nome: "Ana" }] });             // um sync sem ela: a posição guardada é descartada
    presenca(ch, { "ana::a": [{ nome: "Ana" }], "orfa::a": [{ nome: "Órfã" }] });   // agora ela aparece na presença, mas ainda não mexeu
    expect(api.cursores).toEqual([]);
    receber(ch, { key: "orfa::a", ancora: pt(2) });
    expect(api.cursores.map((c) => c.nome)).toEqual(["Órfã"]);
  });
});

describe("useCursoresAoVivo — chave de presença e de broadcast só no formato `userId::abaId` (Correção 1, I-2)", () => {
  const RUINS = ["semdoispontos", "a::b::c", "::b", "a::", "a b::c", "<img src=x>::a", `${"x".repeat(65)}::a`, `a::${"y".repeat(65)}`, "x".repeat(5000)];

  it("broadcast com chave fora do formato é ignorado, mesmo que a chave esteja na presença", async () => {
    await montar();
    assinar();
    const ch = canal();
    const estado: Falso["estado"] = { "ana::a": [{ nome: "Ana" }] };
    for (const k of RUINS) estado[k] = [{ nome: "Intruso" }];
    presenca(ch, estado);
    for (const k of RUINS) receber(ch, { key: k, ancora: pt(1) });
    receber(ch, { key: "ana::a", ancora: pt(2) });
    expect(api.cursores.map((c) => c.chave)).toEqual(["ana::a"]);
  });

  it("a presença com chave fora do formato não vira seta, não conta como companhia e não guarda nada", async () => {
    await montar();
    assinar();
    const ch = canal();
    const estado: Falso["estado"] = {};
    for (const k of RUINS) estado[k] = [{ nome: "Intruso" }];
    presenca(ch, estado);
    expect(api.outros).toBe(0);                                 // ninguém de verdade
    act(() => api.mover(pt(1)));
    avancar(2 * INTERVALO_CURSOR_MS);
    expect(ch.sends).toHaveLength(0);                           // sem companhia nada é enviado
    presenca(ch, { ...estado, "ana::a": [{ nome: "Ana" }] });
    expect(api.outros).toBe(1);                                 // só a chave certa conta
  });

  it("chave ruim não é guardada: uma enxurrada delas não ocupa o teto nem expulsa a posição de quem é de verdade", async () => {
    await montar();
    assinar();
    const ch = canal();
    receber(ch, { key: "ana::a", ancora: pt(1) });                                      // chegou antes da presença
    for (let i = 0; i < 2 * MAX_POSICOES; i++) receber(ch, { key: `lixo-sem-aba-${i}`, ancora: pt(i) });
    presenca(ch, { "ana::a": [{ nome: "Ana" }] });
    expect(api.cursores.map((c) => c.chave)).toEqual(["ana::a"]);                      // a posição da Ana continua guardada
  });

  it("'saí do quadro' (ancora null) com chave ruim também é ignorado", async () => {
    await montar();
    assinar();
    const ch = canal();
    presenca(ch, { "ana::a": [{ nome: "Ana" }] });
    receber(ch, { key: "ana::a", ancora: pt(1) });
    receber(ch, { key: "semdoispontos", ancora: null });
    expect(api.cursores).toHaveLength(1);
  });

  it("a própria chave de presença gerada pelo hook casa com o formato (uuid::uuid)", async () => {
    await montar();
    expect(canal().config.presence.key).toMatch(/^[\w-]{1,64}::[\w-]{1,64}$/);
  });
});

describe("useCursoresAoVivo — `pronto` acompanha o canal (Correção 1, I-3)", () => {
  it.each(["CLOSED", "CHANNEL_ERROR", "TIMED_OUT"])("depois de %s nada é enviado, e ao voltar a SUBSCRIBED volta a enviar e refaz a presença", async (queda) => {
    await montar();
    assinar();
    const ch = canal();
    comCompanhia(ch);
    act(() => api.mover(pt(1)));
    expect(enviados(ch).map((p) => p.ancora)).toEqual([pt(1)]);
    expect(ch.tracks).toHaveLength(1);

    act(() => ch.statusCb?.(queda));
    avancar(INTERVALO_CURSOR_MS + 1);
    act(() => api.mover(pt(2)));                                // envio imediato (janela livre) com o canal fora: nada sai
    act(() => api.mover(pt(3)));                                // e o atrasado também não
    avancar(3 * INTERVALO_CURSOR_MS);
    act(() => api.mover(null));                                 // nem o "saí do quadro"
    expect(ch.sends).toHaveLength(1);
    expect(ch.tracks).toHaveLength(1);                          // e a presença não é refeita fora do SUBSCRIBED

    assinar();                                                  // o realtime-js chama de novo com SUBSCRIBED ao reentrar
    expect(ch.tracks).toEqual([{}, {}]);
    avancar(INTERVALO_CURSOR_MS + 1);
    act(() => api.mover(pt(4)));
    expect(enviados(ch).map((p) => p.ancora)).toEqual([pt(1), pt(4)]);
  });

  it("um status que não é SUBSCRIBED antes da 1ª vez também não libera o envio", async () => {
    await montar();
    const ch = canal();
    comCompanhia(ch);
    act(() => ch.statusCb?.("CHANNEL_ERROR"));
    act(() => api.mover(pt(1)));
    avancar(2 * INTERVALO_CURSOR_MS);
    expect(ch.sends).toHaveLength(0);
    expect(ch.tracks).toHaveLength(0);
  });
});

describe("useCursoresAoVivo — a presença nunca anuncia nome nem e-mail (Deploy E (b), Tarefa 10)", () => {
  it("o payload da presença é sempre `{}`, qualquer que seja o nome da pessoa na tabela de usuários", async () => {
    for (const nome of ["Maria Souza", "eu@x.com", "Maria (maria@empresa.com)"]) {
      mock.nomesDb = { eu: nome };
      await montar();
      assinar();
      expect(canal().tracks, nome).toEqual([{}]);
      expect(JSON.stringify(canal().tracks)).not.toContain("@");
    }
  });

  it("não há consulta do próprio nome nem uso do e-mail para abrir o canal: o canal abre mesmo sem nenhum nome no banco", async () => {
    mock.nomesDb = {};
    await montar();
    expect(mock.criados).toHaveLength(1);
    assinar();
    expect(canal().tracks).toEqual([{}]);
  });
});
