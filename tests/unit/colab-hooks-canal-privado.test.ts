// @vitest-environment happy-dom
// Deploy E (b) segurança, Tarefa 10 — `useColabRegistro` e `useColabPresencaPagina` com um cliente Supabase FALSO (molde de `use-cursores-ao-vivo.test.ts`), RENDER de verdade (react-dom/client + happy-dom).
// O que se trava: tópico `t:<loja>:<canal>` (ou `t:global:<canal>`) e canal de presença PRIVADO · sem loja resolvida nenhum canal abre · o payload da presença é `{}` (nunca nome/e-mail) ·
// o nome exibido vem de `colab_nomes` (pelo id da chave), nunca do payload; vira "Alguém" se o banco não resolve; é cortado em 80 · chave de presença fora do formato é ignorada (e nunca vai ao banco) ·
// `useColabRegistro` abre DOIS canais (dados + presença) e um erro da presença não derruba o aviso de mudança alheia · desmontar fecha só os canais do próprio hook (sem duplicar na remontagem).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Falso = {
  topic: string; config: any;
  handlers: Record<string, (msg: any) => void>;
  postgres: Array<(msg: any) => void>;
  sends: any[]; tracks: any[];
  state: string;
  estado: Record<string, Array<Record<string, unknown>>>;
  statusCb: ((s: string) => void) | null;
  on(tipo: string, filtro: { event: string }, cb: (msg: any) => void): Falso;
  subscribe(cb: (s: string) => void): Falso;
  track(p: any): Promise<string>;
  send(m: any): Promise<string>;
  presenceState(): Record<string, Array<Record<string, unknown>>>;
};
const LOJA = "8f1c5d1e-0b6e-4f0a-9c1d-2b3a4c5d6e7f";
const EU = "00000000-0000-4000-8000-0000000000aa";
const MARIA = "11111111-1111-4111-8111-111111111111";
const mock = vi.hoisted(() => ({
  canais: [] as any[], criados: [] as any[], removidos: [] as any[], chamadasNomes: [] as string[][],
  user: { id: "00000000-0000-4000-8000-0000000000aa", email: "eu@x.com" } as { id: string; email: string } | null,
  tenantId: "8f1c5d1e-0b6e-4f0a-9c1d-2b3a4c5d6e7f",
  nomes: {} as Record<string, string>,
}));
function fabricar(nome: string, config: any): Falso {
  const ch: Falso = {
    topic: `realtime:${nome}`, config, handlers: {}, postgres: [], sends: [], tracks: [], state: "closed", estado: {}, statusCb: null,
    on(tipo, filtro, cb) { if (tipo === "postgres_changes") ch.postgres.push(cb); else ch.handlers[`${tipo}:${filtro.event}`] = cb; return ch; },
    subscribe(cb) { ch.statusCb = cb; ch.state = "joining"; return ch; },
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
    rpc: vi.fn(async (fn: string, args: { _user_ids: string[] }) => {
      if (fn !== "colab_nomes") return { data: null, error: { message: "rpc inesperada" } };
      mock.chamadasNomes.push(args._user_ids);
      return { data: args._user_ids.filter((id) => id in mock.nomes).map((id) => ({ user_id: id, nome: mock.nomes[id] })), error: null };
    }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: mock.user }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => mock.tenantId }));

import { useColabRegistro } from "@/hooks/useColabRegistro";
import { useColabPresencaPagina } from "@/hooks/useColabPresencaPagina";

type Escopo = "loja" | "global" | undefined;
let reg: ReturnType<typeof useColabRegistro>;
let pag: ReturnType<typeof useColabPresencaPagina>;
const aoMudar = vi.fn();
type Props = { canal: string | null; escopo?: Escopo; campoFocado?: string | null };
function ProbeReg({ canal, escopo, campoFocado }: Props) {
  reg = useColabRegistro({ canal, tabela: "modelos", registroId: canal ? "M1" : null, onMudancaServidor: aoMudar, escopo, campoFocado });
  return null;
}
function ProbePag({ canal, escopo, campoFocado }: Props) {
  pag = useColabPresencaPagina({ canal, escopo, campoFocado });
  return null;
}
const limpezas: Array<() => void> = [];
async function montar(Probe: typeof ProbeReg | typeof ProbePag, props: Props) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe as any, props))); });
  await act(async () => { await vi.advanceTimersByTimeAsync(5); });
  const desmontar = () => { act(() => { root.unmount(); }); container.remove(); qc.clear(); };
  limpezas.push(desmontar);
  const atualizar = async (novas: Partial<Props>) => {
    act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe as any, { ...props, ...novas }))); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5); });
  };
  return { desmontar, atualizar };
}
// O canal muda de estado como o do realtime-js (o `send()` real só vai pelo websocket com o canal em `joined`; fora disso cai num POST REST por mensagem):
// SUBSCRIBED = joined; CHANNEL_ERROR/TIMED_OUT = errored; CLOSED = closed. O estado vira ANTES do aviso ao callback, como na biblioteca.
const ESTADO_DO_STATUS: Record<string, string> = { SUBSCRIBED: "joined", CHANNEL_ERROR: "errored", TIMED_OUT: "errored", CLOSED: "closed" };
const status = (ch: Falso, s: "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED") => { act(() => { ch.state = ESTADO_DO_STATUS[s]; ch.statusCb?.(s); }); };
const focos = (ch: Falso) => ch.sends.filter((m) => m.event === "campoFocado").map((m) => m.payload.campoFocado);
const visivel = () => act(() => { document.dispatchEvent(new Event("visibilitychange")); });
// Os dois canais do `useColabRegistro` se distinguem pelo TÓPICO (`t:<loja>:dados:<canal>` = dados): a presença é privada e os dados são PÚBLICOS de propósito (CANAL_DADOS_PRIVADO = false; a RLS do postgres_changes filtra por loja).
const ehDados = (c: Falso) => /^realtime:t:[^:]+:dados:/.test(c.topic);
const doPresenca = (): Falso => mock.criados.find((c: Falso) => c.config?.private === true && !ehDados(c));
const dosDados = (): Falso => mock.criados.find((c: Falso) => ehDados(c));
const sincronizar = async (ch: Falso, estado: Falso["estado"]) => {
  await act(async () => { ch.estado = estado; ch.handlers["presence:sync"]?.({}); await vi.advanceTimersByTimeAsync(50); });
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });   // a consulta dos nomes (colab_nomes) volta e a tela redesenha
};

beforeEach(() => {
  mock.canais = []; mock.criados = []; mock.removidos = []; mock.chamadasNomes = [];
  mock.user = { id: EU, email: "eu@x.com" };
  mock.tenantId = LOJA;
  mock.nomes = {};
  aoMudar.mockClear();
  vi.useFakeTimers();
});
afterEach(() => {
  for (const f of limpezas.splice(0)) { try { f(); } catch { /* já desmontado */ } }
  vi.useRealTimers();
});

describe("useColabRegistro — dois canais: dados (postgres_changes) e presença (privada)", () => {
  it("sem loja resolvida (tenantId vazio) ou sem usuário: nenhum canal abre", async () => {
    mock.tenantId = "";
    await montar(ProbeReg, { canal: "colab:modelo:M1" });
    expect(mock.criados).toHaveLength(0);
    mock.tenantId = LOJA; mock.user = null;
    await montar(ProbeReg, { canal: "colab:modelo:M1" });
    expect(mock.criados).toHaveLength(0);
  });

  it("com loja: o canal de dados e o de presença têm tópico `t:<loja>:...`, a presença privada e os dados públicos, com chave por aba e sem eco", async () => {
    await montar(ProbeReg, { canal: "colab:modelo:M1" });
    expect(mock.criados).toHaveLength(2);
    const dados = dosDados();
    const pres = doPresenca();
    expect(dados.topic).toBe(`realtime:t:${LOJA}:dados:colab:modelo:M1`);
    expect(pres.topic).toBe(`realtime:t:${LOJA}:colab:modelo:M1`);
    expect(dados.config?.presence).toBeUndefined();
    expect(dados.config.private).toBe(false);   // rodada 1 da Tarefa 11: dados públicos de propósito (RLS do postgres_changes); só a presença é privada
    expect(pres.config.private).toBe(true);
    expect(pres.config.broadcast).toEqual({ self: false });
    expect(pres.config.presence.key).toBe(reg.presenceKey);
    expect(reg.presenceKey).toMatch(new RegExp(`^${EU}::.+`));
    expect(dados.postgres).toHaveLength(1);
    expect(pres.postgres).toHaveLength(0);
  });

  it("escopo global: tópico `t:global:...` mesmo sem loja resolvida", async () => {
    mock.tenantId = "";
    await montar(ProbeReg, { canal: "admin:x", escopo: "global" });
    expect(doPresenca().topic).toBe("realtime:t:global:admin:x");
  });

  it("ao assinar, a presença anuncia payload VAZIO (nunca nome nem e-mail)", async () => {
    await montar(ProbeReg, { canal: "colab:modelo:M1" });
    const pres = doPresenca();
    expect(pres.tracks).toHaveLength(0);
    status(pres, "SUBSCRIBED");
    expect(pres.tracks).toEqual([{}]);
    expect(JSON.stringify(pres.tracks)).not.toContain("@");
  });

  it("o nome do payload é IGNORADO: aparece o nome do banco, ou 'Alguém'", async () => {
    mock.nomes = { [MARIA]: "Maria Souza" };
    await montar(ProbeReg, { canal: "colab:modelo:M1" });
    await sincronizar(doPresenca(), { [`${MARIA}::a1`]: [{ nome: "Diretor Falso" }], [`${EU}::outra`]: [{ nome: "Outro Falso" }] });
    const p = reg.presentes;
    expect(p.map((x) => x.userId).sort()).toEqual([EU, MARIA].sort());
    expect(p.find((x) => x.userId === MARIA)?.nome).toBe("Maria Souza");
    expect(p.find((x) => x.userId === EU)?.nome).toBe("Alguém");   // o banco não devolveu nome dele: nunca o do payload
    expect(JSON.stringify(p)).not.toContain("Falso");
  });

  it("nome com mais de 80 caracteres vindo do banco é cortado", async () => {
    mock.nomes = { [MARIA]: "M".repeat(300) };
    await montar(ProbeReg, { canal: "colab:modelo:M1" });
    await sincronizar(doPresenca(), { [`${MARIA}::a1`]: [{}] });
    expect(reg.presentes[0].nome).toBe("M".repeat(80));
  });

  it("chave de presença fora do formato é ignorada e nenhum id fora de uuid vai ao banco", async () => {
    mock.nomes = { [MARIA]: "Maria" };
    await montar(ProbeReg, { canal: "colab:modelo:M1" });
    await sincronizar(doPresenca(), { "sem-separador": [{}], [`${"x".repeat(80)}::a`]: [{}], "nao-uuid::a1": [{}], [`${MARIA}::a1`]: [{}] });
    // "nao-uuid::a1" tem formato de chave válido (aparece como 'Alguém'), mas o id NÃO vai ao banco
    expect(reg.presentes.map((x) => x.userId).sort()).toEqual(["nao-uuid", MARIA].sort());
    expect(reg.presentes.find((x) => x.userId === "nao-uuid")?.nome).toBe("Alguém");
    for (const ids of mock.chamadasNomes) expect(ids.every((i) => /^[0-9a-f-]{36}$/.test(i))).toBe(true);
    expect(mock.chamadasNomes.flat()).toContain(MARIA);
  });

  it("CHANNEL_ERROR na presença NÃO derruba o aviso de mudança do canal de dados", async () => {
    await montar(ProbeReg, { canal: "colab:modelo:M1" });
    const dados = dosDados();
    status(doPresenca(), "CHANNEL_ERROR");
    act(() => dados.postgres[0]({ eventType: "UPDATE" }));
    expect(aoMudar).toHaveBeenCalledTimes(1);
    expect(mock.removidos).not.toContain(dados);
    expect(mock.canais).toContain(dados);
  });

  it("desmontar fecha OS DOIS canais, e remontar não deixa canal duplicado", async () => {
    const { desmontar } = await montar(ProbeReg, { canal: "colab:modelo:M1" });
    expect(mock.canais).toHaveLength(2);
    desmontar();
    expect(mock.canais).toHaveLength(0);
    expect(mock.removidos).toHaveLength(2);
    await montar(ProbeReg, { canal: "colab:modelo:M1" });
    expect(mock.canais).toHaveLength(2);
    expect(new Set(mock.canais.map((c: Falso) => c.topic)).size).toBe(2);
  });

  it("remove o canal remanescente do MESMO tópico (o real, `t:<loja>:...`) antes de criar", async () => {
    const velho = fabricar(`t:${LOJA}:colab:modelo:M1`, {});
    mock.canais.push(velho);
    await montar(ProbeReg, { canal: "colab:modelo:M1" });
    expect(mock.removidos).toContain(velho);
  });
});

describe("useColabPresencaPagina — um canal de presença privado", () => {
  it("sem loja resolvida nenhum canal abre; com loja, o tópico é `t:<loja>:<canal>` e a presença é privada", async () => {
    mock.tenantId = "";
    await montar(ProbePag, { canal: "colab-canvas:cad-lojas:x" });
    expect(mock.criados).toHaveLength(0);
    mock.tenantId = LOJA;
    await montar(ProbePag, { canal: "colab-canvas:cad-lojas:x" });
    expect(mock.criados).toHaveLength(1);
    const ch = mock.criados[0] as Falso;
    expect(ch.topic).toBe(`realtime:t:${LOJA}:colab-canvas:cad-lojas:x`);
    expect(ch.config.private).toBe(true);
    expect(ch.config.broadcast).toEqual({ self: false });
  });

  it("escopo global: `t:global:<canal>` sem precisar de loja", async () => {
    mock.tenantId = "";
    await montar(ProbePag, { canal: "colab-canvas:admin-identidade", escopo: "global" });
    expect((mock.criados[0] as Falso).topic).toBe("realtime:t:global:colab-canvas:admin-identidade");
  });

  it("anuncia payload vazio; o nome do payload é ignorado; o do banco é cortado em 80", async () => {
    mock.nomes = { [MARIA]: "N".repeat(200) };
    await montar(ProbePag, { canal: "colab-canvas:cad-lojas:x" });
    const ch = mock.criados[0] as Falso;
    status(ch, "SUBSCRIBED");
    expect(ch.tracks).toEqual([{}]);
    await sincronizar(ch, { [`${MARIA}::a1`]: [{ nome: "Diretor Falso" }] });
    expect(pag.presentes).toHaveLength(1);
    expect(pag.presentes[0].nome).toBe("N".repeat(80));
    expect(JSON.stringify(pag.presentes)).not.toContain("Falso");
  });

  it("chave fora do formato é ignorada; o foco chega por broadcast só de chave válida", async () => {
    mock.nomes = { [MARIA]: "Maria" };
    await montar(ProbePag, { canal: "colab-canvas:cad-lojas:x" });
    const ch = mock.criados[0] as Falso;
    await sincronizar(ch, { "lixo": [{}], [`${MARIA}::a1`]: [{}] });
    act(() => ch.handlers["broadcast:campoFocado"]({ payload: { key: `${MARIA}::a1`, campoFocado: "card-preco:1" } }));
    act(() => ch.handlers["broadcast:campoFocado"]({ payload: { key: "lixo", campoFocado: "x" } }));
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(pag.presentes).toEqual([{ userId: MARIA, nome: "Maria", campoFocado: "card-preco:1" }]);
  });

  it("desmontar fecha o canal", async () => {
    const { desmontar } = await montar(ProbePag, { canal: "colab-canvas:cad-lojas:x" });
    desmontar();
    expect(mock.canais).toHaveLength(0);
    expect(mock.removidos).toHaveLength(1);
  });
});

// Deploy F, Tarefa 15 (rodada 1): o `campoFocado` de OUTRA pessoa vem da rede e vai parar no seletor/anel de `ColabPresenceOverlay` — o recebimento só guarda texto de até 200 caracteres e sem controle (`campoFocadoRecebido`);
// qualquer outra coisa vira `null` (a pessoa some do anel, nada lança). O que a aba ENVIA não muda.
describe.each([
  ["useColabRegistro", ProbeReg, () => reg.presentes, () => doPresenca()],
  ["useColabPresencaPagina", ProbePag, () => pag.presentes, () => mock.criados[0] as Falso],
] as const)("%s — o foco que chega pela rede é saneado", (_nome, Probe, presentes, canalDe) => {
  const foco = async (ch: Falso, valor: unknown) => {
    act(() => ch.handlers["broadcast:campoFocado"]({ payload: { key: `${MARIA}::a1`, campoFocado: valor } }));
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    return presentes()[0]?.campoFocado;
  };
  const abrir = async () => {
    mock.nomes = { [MARIA]: "Maria" };
    await montar(Probe as typeof ProbeReg, { canal: "colab:cq-pcp:M1" });
    const ch = canalDe();
    await sincronizar(ch, { [`${MARIA}::a1`]: [{}] });
    return ch;
  };

  it("texto comum chega; com mais de 200 caracteres, quebra de linha, controle ou sem ser texto, o foco vira null (e o foco anterior não fica)", async () => {
    const ch = await abrir();
    expect(await foco(ch, "cq:busto:38|P")).toBe("cq:busto:38|P");
    for (const ruim of ["a".repeat(201), "x\ny", "name:a\u0000b", "\u007f", 7, { a: 1 }, ["x"]]) {
      expect(await foco(ch, "cq:busto:38|P")).toBe("cq:busto:38|P");   // volta a um foco bom
      expect(await foco(ch, ruim), JSON.stringify(ruim)).toBeNull();
    }
    expect(await foco(ch, "a".repeat(200))).toBe("a".repeat(200));   // o teto é 200, inclusive
  });

  it("o `pedirEco` de quem não tem foco continua sem mexer no mapa", async () => {
    const ch = await abrir();
    expect(await foco(ch, "lbl:nome")).toBe("lbl:nome");
    act(() => ch.handlers["broadcast:campoFocado"]({ payload: { key: `${MARIA}::a1`, campoFocado: null, pedirEco: true } }));
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(presentes()[0].campoFocado).toBe("lbl:nome");
  });
});

// M-1 (revisão da Tarefa 10): nenhum envio (foco / "acordei") antes de o canal privado estar `SUBSCRIBED`, e nenhum depois de uma queda.
// Fora de `joined` o `send()` do realtime-js cai num POST REST por mensagem (recusado em silêncio se o canal nunca entrou): o hook guarda o estado como o `useCursoresAoVivo`.
// O foco mais novo não se perde: `meuFocoRef` guarda o último e o aviso de SUBSCRIBED (a cada entrada, também depois de uma queda) o anuncia.
describe.each([
  ["useColabRegistro", ProbeReg, () => doPresenca(), "colab:modelo:M1"],
  ["useColabPresencaPagina", ProbePag, () => mock.criados[0] as Falso, "colab-canvas:cad-lojas:x"],
] as const)("%s — só envia com o canal entrado (M-1)", (_nome, Probe, canalDePresenca, canal) => {
  it("antes de SUBSCRIBED: abrir a tela e mudar o campo focado NÃO enviam nada; ao entrar anuncia só o foco MAIS NOVO", async () => {
    const { atualizar } = await montar(Probe, { canal, campoFocado: null });
    const ch = canalDePresenca();
    expect(ch.sends).toHaveLength(0);          // hoje: 1 envio logo após montar (o efeito de foco roda no mesmo commit que cria o canal)
    await atualizar({ campoFocado: "preco:1" });
    await atualizar({ campoFocado: "preco:2" });
    expect(ch.sends).toHaveLength(0);
    status(ch, "SUBSCRIBED");
    expect(focos(ch)).toEqual(["preco:2"]);    // o último, uma vez (o aviso de SUBSCRIBED)
    expect(ch.tracks).toEqual([{}]);
  });

  it("depois de SUBSCRIBED, mudar o foco volta a enviar", async () => {
    const { atualizar } = await montar(Probe, { canal, campoFocado: null });
    const ch = canalDePresenca();
    status(ch, "SUBSCRIBED");
    ch.sends.length = 0;
    await atualizar({ campoFocado: "preco:3" });
    expect(focos(ch)).toEqual(["preco:3"]);
  });

  it("canal em CHANNEL_ERROR (nunca entrou): digitar/focar não gera nenhum envio", async () => {
    const { atualizar } = await montar(Probe, { canal, campoFocado: null });
    const ch = canalDePresenca();
    status(ch, "CHANNEL_ERROR");
    for (let i = 0; i < 10; i++) await atualizar({ campoFocado: `preco:${i}` });
    expect(ch.sends).toHaveLength(0);
  });

  it("queda depois de entrar (CHANNEL_ERROR/TIMED_OUT/CLOSED): para de enviar; ao entrar de novo anuncia o foco que ficou", async () => {
    const { atualizar } = await montar(Probe, { canal, campoFocado: "preco:1" });
    const ch = canalDePresenca();
    status(ch, "SUBSCRIBED");
    expect(focos(ch)).toEqual(["preco:1"]);
    for (const queda of ["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"] as const) {
      ch.sends.length = 0;
      status(ch, queda);
      await atualizar({ campoFocado: `durante-${queda}` });
      expect(ch.sends).toHaveLength(0);
      status(ch, "SUBSCRIBED");               // o realtime-js volta a chamar com SUBSCRIBED ao reentrar
      expect(focos(ch)).toEqual([`durante-${queda}`]);
    }
  });

  it("aba que volta a ficar visível: nada enviado antes de entrar; depois de entrar, anuncia o foco e pede o eco", async () => {
    await montar(Probe, { canal, campoFocado: "preco:9" });
    const ch = canalDePresenca();
    visivel();
    expect(ch.sends).toHaveLength(0);
    status(ch, "SUBSCRIBED");
    ch.sends.length = 0;
    visivel();
    expect(ch.sends.map((m) => [m.payload.campoFocado, m.payload.pedirEco ?? false])).toEqual([["preco:9", false], [null, true]]);
    status(ch, "CHANNEL_ERROR");
    ch.sends.length = 0;
    visivel();
    expect(ch.sends).toHaveLength(0);
  });

  it("par que pede eco / par novo na presença: a resposta só sai com o canal entrado", async () => {
    await montar(Probe, { canal, campoFocado: "preco:5" });
    const ch = canalDePresenca();
    const pedir = () => act(() => ch.handlers["broadcast:campoFocado"]({ payload: { key: `${MARIA}::a1`, campoFocado: null, pedirEco: true } }));
    pedir();
    await sincronizar(ch, { [`${MARIA}::a1`]: [{}] });
    expect(ch.sends).toHaveLength(0);
    status(ch, "SUBSCRIBED");
    ch.sends.length = 0;
    pedir();
    await sincronizar(ch, { [`${MARIA}::a1`]: [{}] });
    expect(focos(ch)).toEqual(["preco:5", "preco:5"]);   // 1 por pedido de eco, 1 pelo par novo no sync
  });
});
