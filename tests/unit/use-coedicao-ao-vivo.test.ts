// @vitest-environment happy-dom
// useCoedicaoAoVivo (co-edicao ao vivo, Onda 3, Task 3): NAO abre canal - usa o que o useColabRegistro ja abriu (topico real `t:<loja>:<chave>`, Deploy E (b) Tarefa 10).
// RENDER de verdade (react-dom/client + happy-dom, padrao do projeto - sem testing-library), supabase.getChannels() mockado com um canal falso.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// Canal Supabase falso: captura os handlers de "broadcast" por evento e registra os sends.
const mock = vi.hoisted(() => ({ canais: [] as any[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { getChannels: () => mock.canais },
}));
// a loja ativa: o topico do canal e `t:<loja>:<chave>` (montado por `@/lib/realtime/topico`); muda por teste
const loja = vi.hoisted(() => ({ id: "loja-1" }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => loja.id }));

import { useCoedicaoAoVivo } from "@/hooks/useCoedicaoAoVivo";
import { EXPIRACAO_LOCK_MS } from "@/lib/colab/coedicao";

const sends: any[] = [];
let handlers: Record<string, (msg: any) => void> = {};
// `state` como o do realtime-js: so em `joined` o `send()` vai pelo websocket (fora disso cai num POST REST por mensagem); `leaving` = ja chamaram `removeChannel` (o `leave()` troca o estado na hora).
const fakeChannel = {
  topic: "realtime:t:loja-1:colab:modelo:M1",
  state: "joined",
  on(_type: string, filter: { event: string }, cb: (msg: any) => void) { handlers[filter.event] = cb; return this; },
  send(msg: any) { sends.push(msg); return Promise.resolve("ok"); },
};

type Api = ReturnType<typeof useCoedicaoAoVivo>;
let api: Api;
function Probe({ chave, meuKey }: { chave: string | null; meuKey: string }) {
  api = useCoedicaoAoVivo({ chave, meuKey });
  return null;
}
const limpezas: (() => void)[] = [];
function montar(chave: string | null = "colab:modelo:M1", meuKey = "a::1") {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => { root.render(createElement(Probe, { chave, meuKey })); });
  limpezas.push(() => { act(() => { root.unmount(); }); container.remove(); });
  // re-renderiza o MESMO hook montado (troca de chave / a loja que resolve depois)
  return { atualizar: (nova: { chave?: string | null; meuKey?: string }) => { act(() => { root.render(createElement(Probe, { chave: nova.chave === undefined ? chave : nova.chave, meuKey: nova.meuKey ?? meuKey })); }); } };
}
// Canal extra (outro registro): envios proprios e estado proprio.
function canalExtra(topico: string, state = "joined") {
  const c = { topic: `realtime:${topico}`, state, enviados: [] as any[], on(_t: string, _f: unknown, _cb: unknown) { return this; }, send(msg: any) { c.enviados.push(msg); return Promise.resolve("ok"); } };
  return c;
}
function receber(event: string, payload: any) {
  act(() => { handlers[event]?.({ payload }); });
}
const receberVelho = (h: (msg: any) => void, payload: any) => { act(() => { h({ payload }); }); };
const avancar = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => { sends.length = 0; handlers = {}; fakeChannel.state = "joined"; mock.canais = [fakeChannel]; loja.id = "loja-1"; vi.useFakeTimers(); });
afterEach(() => {
  for (const f of limpezas.splice(0)) { try { f(); } catch { /* ja desmontado */ } }
  vi.useRealTimers();
});

describe("useCoedicaoAoVivo", () => {
  it("sem chave -> mapas vazios e no-op (degradacao graciosa)", () => {
    montar(null);
    expect(api.locks).toEqual([]);
    expect(api.valorAoVivoPorPath).toEqual({});
    act(() => api.anunciarLock("lbl:nome")); // nao lanca
    act(() => api.emitirValor("lbl:nome", "x"));
    expect(sends.length).toBe(0);
  });

  it("sem loja resolvida nao acha canal nenhum (nem o de outra loja): no-op, sem lancar", () => {
    loja.id = "";
    montar();
    act(() => api.anunciarLock("lbl:nome"));
    act(() => api.emitirValor("lbl:nome", "x"));
    expect(sends.length).toBe(0);
    expect(handlers.campoLock).toBeUndefined();
  });

  it("canal de OUTRA loja com o mesmo nome logico nao e usado", () => {
    loja.id = "loja-2";
    montar();
    act(() => api.anunciarLock("lbl:nome"));
    expect(sends.length).toBe(0);
    expect(handlers.campoLock).toBeUndefined();
  });

  it("chave sem canal aberto -> vazio e no-op, sem lancar", () => {
    mock.canais = [];
    montar();
    expect(api.locks).toEqual([]);
    act(() => api.anunciarLock("lbl:nome"));
    act(() => api.emitirValor("lbl:nome", "x"));
    avancar(5_000);
    expect(sends.length).toBe(0);
  });

  it("anunciarLock envia broadcast campoLock com minha key/path/ts", () => {
    montar();
    act(() => api.anunciarLock("lbl:nome"));
    const msg = sends.find((s) => s.event === "campoLock");
    expect(msg.type).toBe("broadcast");
    expect(msg.payload).toMatchObject({ key: "a::1", path: "lbl:nome" });
    expect(typeof msg.payload.ts).toBe("number");
  });

  it("transporta o path como veio (id:/name:/lbl:) sem assumir prefixo", () => {
    montar();
    act(() => api.anunciarLock("id:campo-x"));
    expect(sends.find((s) => s.event === "campoLock").payload.path).toBe("id:campo-x");
  });

  it("anunciarLock(null) solta o lock e para o heartbeat", () => {
    montar();
    act(() => api.anunciarLock("lbl:nome"));
    act(() => api.anunciarLock(null));
    expect(sends.at(-1).payload).toMatchObject({ key: "a::1", path: null });
    sends.length = 0;
    avancar(9_000);
    expect(sends.length).toBe(0);
  });

  it("recebe campoLock de um par -> entra em locks", () => {
    montar();
    receber("campoLock", { key: "z::9", path: "lbl:nome", ts: Date.now() });
    expect(api.locks.some((l) => l.key === "z::9" && l.path === "lbl:nome")).toBe(true);
  });

  it("ignora meus proprios eventos (key == meuKey)", () => {
    montar();
    receber("campoLock", { key: "a::1", path: "lbl:nome", ts: Date.now() });
    receber("valorAoVivo", { key: "a::1", path: "lbl:nome", valor: "eco" });
    expect(api.locks).toEqual([]);
    expect(api.valorAoVivoPorPath).toEqual({});
  });

  it("novo campoLock do mesmo par substitui o anterior", () => {
    montar();
    receber("campoLock", { key: "z::9", path: "lbl:nome", ts: Date.now() });
    receber("campoLock", { key: "z::9", path: "lbl:ref", ts: Date.now() });
    expect(api.locks.map((l) => l.path)).toEqual(["lbl:ref"]);
  });

  it("campoLock com path:null remove o lock daquele par", () => {
    montar();
    receber("campoLock", { key: "z::9", path: "lbl:nome", ts: Date.now() });
    receber("campoLock", { key: "z::9", path: null, ts: Date.now() });
    expect(api.locks.some((l) => l.key === "z::9")).toBe(false);
  });

  it("valorAoVivo de um par entra em valorAoVivoPorPath", () => {
    montar();
    receber("valorAoVivo", { key: "z::9", path: "lbl:nome", valor: "Vestido" });
    expect(api.valorAoVivoPorPath["lbl:nome"]).toBe("Vestido");
  });

  it("emitirValor envia valorAoVivo com throttle por path (1o ja, rajada agrupada, ultimo valor entregue)", () => {
    montar();
    act(() => api.emitirValor("lbl:nome", "a"));
    act(() => api.emitirValor("lbl:nome", "ab"));
    act(() => api.emitirValor("lbl:nome", "abc"));
    const envios = () => sends.filter((s) => s.event === "valorAoVivo").map((s) => s.payload);
    expect(envios()).toEqual([{ key: "a::1", path: "lbl:nome", valor: "a" }]);
    avancar(150);
    expect(envios().at(-1)).toEqual({ key: "a::1", path: "lbl:nome", valor: "abc" });
    // outro path tem throttle proprio: sai na hora
    act(() => api.emitirValor("lbl:ref", "x"));
    expect(envios().at(-1)).toEqual({ key: "a::1", path: "lbl:ref", valor: "x" });
  });

  it("heartbeat re-anuncia meu lock enquanto houver path ativo", () => {
    montar();
    act(() => api.anunciarLock("lbl:nome"));
    sends.length = 0;
    avancar(4_100);
    expect(sends.some((s) => s.event === "campoLock" && s.payload.path === "lbl:nome")).toBe(true);
  });

  it("lock de outro expira sozinho apos ~10s mesmo sem novo evento", () => {
    montar();
    receber("campoLock", { key: "z::9", path: "lbl:nome", ts: Date.now() });
    expect(api.locks.length).toBe(1);
    avancar(EXPIRACAO_LOCK_MS - 500);
    expect(api.locks.length).toBe(1); // ainda vivo antes do limite
    avancar(500 + 2_000 + 500); // limite + latencia do varredor (2 s) + folga
    expect(api.locks.some((l) => l.key === "z::9")).toBe(false);
  });

  it("clock skew: o ts do remetente e ignorado, vale o relogio local do receptor", () => {
    montar();
    receber("campoLock", { key: "z::9", path: "lbl:nome", ts: Date.now() - 60_000 }); // remetente 60 s atrasado
    expect(api.locks[0].ts).toBe(Date.now());
    avancar(2_500);
    expect(api.locks.length).toBe(1); // nao nasce expirado
    receber("campoLock", { key: "y::8", path: "lbl:ref", ts: Date.now() + 60_000 }); // remetente 60 s adiantado
    avancar(EXPIRACAO_LOCK_MS + 2_500);
    expect(api.locks.length).toBe(0); // e expira (nao fica eterno)
  });

  it("handlers de uma execucao ANTERIOR do efeito viram no-op (troca de meuKey/chave): nao mexem no estado exposto", () => {
    // O fake de canal guarda so o ultimo handler por evento; capturo os da 1a execucao ANTES de re-renderizar.
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    limpezas.push(() => { act(() => { root.unmount(); }); container.remove(); });
    act(() => { root.render(createElement(Probe, { chave: "colab:modelo:M1", meuKey: "a::1" })); });
    const lockVelho = handlers["campoLock"];
    const valorVelho = handlers["valorAoVivo"];
    // troca de meuKey: o cleanup da 1a execucao liga ativo=false; a 2a anexa handlers novos no MESMO canal.
    act(() => { root.render(createElement(Probe, { chave: "colab:modelo:M1", meuKey: "b::2" })); });
    expect(handlers["campoLock"]).not.toBe(lockVelho); // sanity: de fato ha handlers novos
    // handler VELHO recebe evento de um par: com o guard e no-op (sem ele chamaria setLocks/setValor e o estado mudaria)
    receberVelho(lockVelho, { key: "z::9", path: "lbl:nome", ts: Date.now() });
    receberVelho(valorVelho, { key: "z::9", path: "lbl:nome", valor: "zumbi" });
    expect(api.locks).toEqual([]);
    expect(api.valorAoVivoPorPath).toEqual({});
    // controle: o handler NOVO (execucao corrente) continua funcionando
    receber("campoLock", { key: "z::9", path: "lbl:nome", ts: Date.now() });
    expect(api.locks.map((l) => l.key)).toEqual(["z::9"]);
  });

  it("desmontar com path ativo avisa os pares (campoLock path:null)", () => {
    montar();
    act(() => api.anunciarLock("lbl:nome"));
    sends.length = 0;
    limpezas.splice(0).forEach((f) => f());
    expect(sends).toHaveLength(1);
    expect(sends[0]).toMatchObject({ event: "campoLock", payload: { key: "a::1", path: null } });
  });

  it("desmontar SEM path ativo nao envia nada", () => {
    montar();
    sends.length = 0;
    limpezas.splice(0).forEach((f) => f());
    expect(sends).toHaveLength(0);
  });

  it("canal que sobe DEPOIS do 1o render (corrida com o useColabRegistro) passa a funcionar", () => {
    mock.canais = [];
    montar();
    act(() => api.anunciarLock("lbl:nome"));
    expect(sends.length).toBe(0); // no-op sem canal
    mock.canais = [fakeChannel];
    avancar(4_100); // o heartbeat re-tenta getChannels() e o efeito anexa os handlers
    expect(sends.some((s) => s.event === "campoLock" && s.payload.path === "lbl:nome")).toBe(true);
    receber("campoLock", { key: "z::9", path: "lbl:ref", ts: Date.now() });
    expect(api.locks.some((l) => l.key === "z::9")).toBe(true);
  });

  // M-1 (revisao da Tarefa 10): sem o canal ENTRADO (`joined`) nada e enviado — fora disso o `send()` do realtime-js cai num POST REST por mensagem
  // (ate 10/s enquanto a pessoa digita, mais o heartbeat de 4 s, se o canal privado nunca entrar). O heartbeat re-anuncia o lock quando o canal entra; o valor ao vivo e efemero.
  it.each(["joining", "errored", "closed"])("canal em '%s' (nao entrou): anunciar lock, digitar e heartbeat NAO enviam nada", (estado) => {
    fakeChannel.state = estado;
    montar();
    act(() => api.anunciarLock("lbl:nome"));
    for (let i = 0; i < 20; i++) { act(() => api.emitirValor("lbl:nome", `v${i}`)); avancar(100); }
    avancar(9_000);   // varios heartbeats
    expect(sends).toHaveLength(0);
  });

  it("o canal que ENTRA depois: o heartbeat re-anuncia o lock que ficou e o valor volta a sair", () => {
    fakeChannel.state = "joining";
    montar();
    act(() => api.anunciarLock("lbl:nome"));
    expect(sends).toHaveLength(0);
    fakeChannel.state = "joined";
    avancar(4_100);
    expect(sends.filter((s) => s.event === "campoLock").map((s) => s.payload.path)).toEqual(["lbl:nome"]);
    act(() => api.emitirValor("lbl:nome", "x"));
    expect(sends.filter((s) => s.event === "valorAoVivo").map((s) => s.payload.valor)).toEqual(["x"]);
  });

  it("canal que cai (errored) no meio da digitacao: para de enviar; ao reentrar volta", () => {
    montar();
    act(() => api.emitirValor("lbl:nome", "a"));
    expect(sends.filter((s) => s.event === "valorAoVivo")).toHaveLength(1);
    fakeChannel.state = "errored";
    sends.length = 0;
    avancar(150);
    act(() => api.emitirValor("lbl:nome", "ab"));
    avancar(150);
    expect(sends).toHaveLength(0);
    fakeChannel.state = "joined";
    avancar(150);
    act(() => api.emitirValor("lbl:nome", "abc"));
    expect(sends.filter((s) => s.event === "valorAoVivo").map((s) => s.payload.valor)).toContain("abc");
  });

  it("desmontar com o canal JA saindo ('leaving', o useColabRegistro limpa primeiro): o aviso 'soltei o campo' AINDA vai (REST, uma unica mensagem)", () => {
    montar();
    act(() => api.anunciarLock("lbl:nome"));
    sends.length = 0;
    fakeChannel.state = "leaving";
    limpezas.splice(0).forEach((f) => f());
    expect(sends).toHaveLength(1);
    expect(sends[0]).toMatchObject({ event: "campoLock", payload: { key: "a::1", path: null } });
  });

  // M-2: o aviso "soltei o campo" vai ao canal ANTIGO (o do tópico em que eu estava), nunca ao novo.
  it("troca de chave com o hook montado: o aviso 'soltei o campo' vai ao canal da chave ANTIGA, e o lock é zerado", () => {
    const m1 = canalExtra("t:loja-1:colab:modelo:M1");
    const m2 = canalExtra("t:loja-1:colab:modelo:M2");
    mock.canais = [m1, m2];
    const { atualizar } = montar("colab:modelo:M1", "a::1");
    act(() => api.anunciarLock("lbl:nome"));
    expect(m1.enviados.map((s) => s.payload.path)).toEqual(["lbl:nome"]);
    atualizar({ chave: "colab:modelo:M2" });
    expect(m1.enviados.at(-1)).toMatchObject({ event: "campoLock", payload: { key: "a::1", path: null } });
    expect(m2.enviados).toHaveLength(0);                 // o canal novo NAO recebe o "soltei" do registro antigo
    avancar(9_000);                                      // lock zerado: o heartbeat nao re-anuncia nada no canal novo
    expect(m2.enviados).toHaveLength(0);
  });

  it("troca de chave quando o canal NOVO ainda nao existe: o aviso ao antigo sai do mesmo jeito", () => {
    const m1 = canalExtra("t:loja-1:colab:modelo:M1");
    mock.canais = [m1];
    const { atualizar } = montar("colab:modelo:M1", "a::1");
    act(() => api.anunciarLock("lbl:nome"));
    atualizar({ chave: "colab:modelo:M2" });
    expect(m1.enviados.at(-1)).toMatchObject({ event: "campoLock", payload: { path: null } });
  });

  it("a loja que resolve DEPOIS do 1o render: o aviso de desmontar vai ao canal da loja resolvida (nao se perde)", () => {
    loja.id = "";
    const { atualizar } = montar();
    act(() => api.anunciarLock("lbl:nome"));
    expect(sends).toHaveLength(0);                       // sem loja nao ha canal
    loja.id = "loja-1";
    atualizar({});                                       // o re-render resolve a loja; a chave nao mudou
    act(() => api.anunciarLock("lbl:ref"));
    expect(sends.map((s) => s.payload.path)).toEqual(["lbl:ref"]);
    sends.length = 0;
    limpezas.splice(0).forEach((f) => f());
    expect(sends).toHaveLength(1);
    expect(sends[0]).toMatchObject({ event: "campoLock", payload: { key: "a::1", path: null } });
  });

  it("a loja que resolve depois NAO zera o lock em andamento (so a troca de chave/meuKey zera)", () => {
    const m1 = canalExtra("t:loja-1:colab:modelo:M1");
    mock.canais = [m1];
    loja.id = "";
    const { atualizar } = montar();
    act(() => api.anunciarLock("lbl:nome"));             // path ativo, mas sem loja nada saiu
    loja.id = "loja-1";
    atualizar({});
    avancar(4_100);                                      // o heartbeat segue anunciando o lock que ficou
    expect(m1.enviados.map((s) => [s.event, s.payload.path])).toContainEqual(["campoLock", "lbl:nome"]);
  });
});
