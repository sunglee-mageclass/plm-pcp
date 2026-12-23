// @vitest-environment happy-dom
// Mural — correção 7d, item 2: fotos SÓ quando servem e no máximo 12 assinaturas de cada vez (molde: `mural-vista.test.ts`, que monta o `MuralQuadro` com zoom).
//  · abaixo de 35% de zoom a peça NÃO pede foto: mostra um bloco com a REF (ou o nome curto, sem REF); a partir de 35% a foto volta. Vale também para as fotos de referência;
//  · o limiar só muda ao CRUZAR 35%: vários passos de zoom (e arrastos) do mesmo lado não redesenham nem as peças nem as fotos; cruzar redesenha só as fotos, uma vez;
//  · fila: 30 fotos perto da janela = no máximo 12 pedidos de URL assinada andando; a 13ª começa quando uma termina; peça que desmonta na fila sai dela;
//    pedido que nunca devolve URL perde a vaga no prazo. `useSignedUrl` é mockado com um falso que SÓ responde quando o teste manda (o do `mural-vista` responde na hora e
//    não mostra concorrência).
// ⚠️ É `.test.ts` (não `.tsx`) e usa `createElement`: o `vitest.config.ts` só coleta `tests/**/*.test.ts` e o projeto NÃO tem `@testing-library`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { StrictMode, act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { LIMITE_ASSINATURAS, TEMPO_MAXIMO_DA_VEZ_MS, filaDeFotos } from "@/lib/mural/fila-fotos";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

// ───────────────────────── mocks ─────────────────────────
const m = vi.hoisted(() => ({
  pref: {} as Record<string, string[]>,
  /** caminhos com assinatura EM ANDAMENTO agora (pediu e o teste ainda não respondeu) */
  andando: new Set<string>(),
  /** todo pedido de assinatura, na ordem em que começou (cada caminho com `path` não nulo) */
  pedidos: [] as string[],
  /** o maior número de assinaturas andando ao mesmo tempo desde o início do teste */
  pico: 0,
  responder: new Map<string, () => void>(),
  rendersPeca: [] as string[],
  rendersFoto: [] as string[],
}));

// A assinatura só termina quando o teste manda (`responder`): é isto que deixa ver quantas andam ao mesmo tempo.
vi.mock("@/hooks/useSignedUrl", async () => {
  const { useEffect, useState } = await import("react");
  return {
    useSignedUrl: (path: string | null | undefined, bucket?: string) => {
      const [url, setUrl] = useState<string | null>(null);
      useEffect(() => {
        if (!path) { setUrl(null); return; }
        m.andando.add(path);
        m.pedidos.push(path);
        m.pico = Math.max(m.pico, m.andando.size);
        m.responder.set(path, () => { m.andando.delete(path); setUrl(`https://assinada/${bucket}/${path}`); });
        return () => { m.andando.delete(path); m.responder.delete(path); };
      }, [path, bucket]);
      return url;
    },
  };
});
vi.mock("@/hooks/useUiPrefs", () => ({
  useUserPref: (_scope: string, _screen: string, key: string, initial: string[]) => [m.pref[key] ?? initial, () => {}],
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, canView: () => true, canEdit: () => true, session: null, loading: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));
// Conta quantas vezes cada peça e cada foto são desenhadas (os componentes reais continuam desenhando).
vi.mock("@/components/mural/MuralPeca", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/mural/MuralPeca")>();
  return { ...real, MuralPeca: (p: Parameters<typeof real.MuralPeca>[0]) => { m.rendersPeca.push(p.card.id); return real.MuralPeca(p); } };
});
vi.mock("@/components/mural/MuralFoto", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/mural/MuralFoto")>();
  return { ...real, MuralFoto: (p: Parameters<typeof real.MuralFoto>[0]) => { m.rendersFoto.push(p.alt); return real.MuralFoto(p); } };
});

// `IntersectionObserver` falso (o do happy-dom nunca dispara): `imediato` marca tudo como perto na hora.
class IOFalso {
  cb: (e: unknown[]) => void;
  constructor(cb: (e: unknown[]) => void) { this.cb = cb; }
  observe(el: Element) { this.cb([{ target: el, isIntersecting: true }]); }
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

const { MuralQuadro } = await import("@/components/mural/MuralQuadro");

// ───────────────────────── fixtures ─────────────────────────
const COLECAO: MuralColecao = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB: MuralSubcolecao = { id: "s1", colecaoId: "c1", nome: "Fall 1", ordem: 1, semanas: ["1", "2"], datas: { "1": "2026-02-18", "2": "2026-03-04" }, dataPadrao: null };
function card(over: Partial<MuralCard> = {}): MuralCard {
  return {
    id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: "a1",
    reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: { fotos_modelo: ["loja/lis.jpg"] }, fotosReferencia: [], ...over,
  };
}
const faixasDe = (cards: MuralCard[]) => {
  const e: EntradaMural = {
    colecoes: [COLECAO], subcolecoes: [SUB], cards, vagas: [], artigos: { a1: "Viscose Lisa" }, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false,
  };
  return organizarMural(e);
};
/** `n` peças, cada uma com a SUA foto (`loja/f<i>.jpg`) e a sua REF (`R<i>`). */
const muitas = (n: number) => Array.from({ length: n }, (_, i) => card({ id: `k${i + 1}`, ref: `R${i + 1}`, fontesFoto: { fotos_modelo: [`loja/f${i + 1}.jpg`] } }));
const CHAVE = "vista:id:c1";

// ───────────────────────── harness ─────────────────────────
let root: Root | null = null;
let container: HTMLElement | null = null;
function props(faixas: ReturnType<typeof faixasDe>) {
  return { estado: "pronto", faixas, mostrarDatas: true, chavePref: CHAVE, onAbrirPeca: () => {}, onTentarDeNovo: () => {} };
}
function montar(cards: MuralCard[], { zoom = 1, estrito = false }: { zoom?: number; estrito?: boolean } = {}) {
  m.pref[CHAVE] = [String(zoom), "0", "0"];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const arvore = createElement(QueryClientProvider, { client: qc }, createElement(MuralQuadro as any, props(faixasDe(cards))) as ReactElement);
  act(() => { root!.render(estrito ? createElement(StrictMode, null, arvore) : arvore); });
  return { qc, estrito };
}
/** Refaz o quadro com outras peças (as que não estão mais somem do DOM). */
function trocarPecas(cards: MuralCard[], qc: QueryClient, estrito = false) {
  const arvore = createElement(QueryClientProvider, { client: qc }, createElement(MuralQuadro as any, props(faixasDe(cards))) as ReactElement);
  act(() => { root!.render(estrito ? createElement(StrictMode, null, arvore) : arvore); });
}
const imgs = () => Array.from(container!.querySelectorAll("img")) as HTMLImageElement[];
const blocos = () => Array.from(container!.querySelectorAll<HTMLElement>("[data-mural-foto='desligada']"));
const botao = (rotulo: string) => container!.querySelector(`[aria-label="${rotulo}"]`) as HTMLButtonElement;
const clicar = (rotulo: string) => act(() => { botao(rotulo).click(); });
const zoomPct = () => container!.querySelector('[data-testid="mural-zoom-pct"]')!.textContent;
/** Responde a assinatura mais antiga que ainda anda. Devolve o caminho (ou null se nada anda). */
function responderUma(): string | null {
  const [path] = Array.from(m.andando);
  if (!path) return null;
  act(() => { m.responder.get(path)!(); });
  return path;
}
function responderTudo() {
  let n = 0;
  for (let i = 0; i < 1000 && m.andando.size > 0; i++) { responderUma(); n++; }
  return n;
}
function roda(deltaY: number, { ctrl = false }: { ctrl?: boolean } = {}) {
  const alvo = container!.querySelector('[data-testid="mural-quadro"]')!;
  const e = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY });
  Object.defineProperties(e, { clientX: { value: 300 }, clientY: { value: 200 }, ctrlKey: { value: ctrl }, metaKey: { value: false }, shiftKey: { value: false } });
  act(() => { alvo.dispatchEvent(e); });
}

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  for (const k of Object.keys(m.pref)) delete m.pref[k];
  m.andando.clear(); m.pedidos.length = 0; m.pico = 0; m.responder.clear(); m.rendersPeca.length = 0; m.rendersFoto.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
});

// ═════════════════════════════ fotos ligadas pelo zoom ═════════════════════════════
describe("Mural — fotos só a partir de 35% de zoom (7d, item 2)", () => {
  it("com zoom 0,2 NENHUMA peça monta a foto nem pede assinatura: cada uma mostra um bloco com a REF, no lugar da foto", () => {
    montar(muitas(3), { zoom: 0.2 });
    expect(zoomPct()).toBe("20%");
    expect(imgs().length).toBe(0);
    expect(m.pedidos).toEqual([]); // nada foi assinado
    expect(blocos().map((b) => b.textContent)).toEqual(["R1", "R2", "R3"]);
    expect(container!.querySelectorAll("[data-mural-foto='carregada'], [data-mural-foto='aguardando']").length).toBe(0);
  });

  it("sem REF, o bloco mostra o nome curto da peça", () => {
    montar([card({ ref: null, nome: "Blusa Lis" })], { zoom: 0.2 });
    expect(blocos().map((b) => b.textContent)).toEqual(["Blusa Lis"]);
  });

  it("o bloco ocupa o lugar da foto (mesma caixa que a foto preenche) e não é botão nem link", () => {
    montar(muitas(1), { zoom: 0.2 });
    const bloco = blocos()[0];
    expect(bloco.className).toContain("absolute");
    expect(bloco.className).toContain("inset-0");
    expect(bloco.closest("button[data-mural-peca]")).not.toBeNull(); // continua dentro da peça (que é quem abre o painel)
    expect(bloco.querySelector("button, a")).toBeNull();
  });

  it("com zoom 0,5 a foto volta: assina, mostra a imagem e não há bloco", () => {
    montar(muitas(3), { zoom: 0.5 });
    expect(blocos().length).toBe(0);
    expect(m.pedidos.sort()).toEqual(["loja/f1.jpg", "loja/f2.jpg", "loja/f3.jpg"]);
    responderTudo();
    expect(imgs().map((i) => i.getAttribute("src")).sort()).toEqual([
      "https://assinada/modelos/loja/f1.jpg", "https://assinada/modelos/loja/f2.jpg", "https://assinada/modelos/loja/f3.jpg",
    ]);
  });

  it("o limiar é 35%: 0,35 já tem foto; 0,349 ainda não", () => {
    montar(muitas(1), { zoom: 0.35 });
    expect(blocos().length).toBe(0);
    expect(m.pedidos.length).toBe(1);
    act(() => { root?.unmount(); });
    container!.remove();
    m.andando.clear(); m.pedidos.length = 0;
    montar(muitas(1), { zoom: 0.349 });
    expect(blocos().length).toBe(1);
    expect(m.pedidos.length).toBe(0);
  });

  it("as fotos de REFERÊNCIA dos painéis também esperam o zoom: abaixo de 35% é bloco com a REF do card (ou vazio), sem assinar", () => {
    montar([card({ fotosReferencia: ["loja/ref-1.jpg", "loja/ref-2.jpg"], fontesFoto: {} }), card({ id: "k2", ref: null, fotosReferencia: ["loja/ref-3.jpg"], fontesFoto: {} })], { zoom: 0.2 });
    const refs = Array.from(container!.querySelectorAll("[data-mural-referencia]"));
    expect(refs.length).toBe(3);
    expect(refs.map((f) => f.querySelector("[data-mural-foto='desligada']")?.textContent)).toEqual(["1234", "1234", ""]);
    expect(m.pedidos).toEqual([]);
    expect(imgs().length).toBe(0);
  });

  it("peça SEM foto continua com o ícone de 'sem foto' em qualquer zoom (não pede nada, e a REF já aparece na peça)", () => {
    montar([card({ fontesFoto: {} })], { zoom: 0.2 });
    expect(container!.querySelector("[data-mural-foto='sem-foto']")).not.toBeNull();
    expect(blocos().length).toBe(0);
  });

  it("sem provedor (peça solta, fora do quadro) as fotos ficam LIGADAS", async () => {
    const { MuralPeca } = await import("@/components/mural/MuralPeca");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => { root!.render(createElement(MuralPeca, { card: card(), mostrarDatas: true })); });
    expect(blocos().length).toBe(0);
    expect(m.pedidos).toEqual(["loja/lis.jpg"]);
  });
});

// ═════════════════════════════ o que re-renderiza ═════════════════════════════
describe("Mural — o limiar só redesenha ao CRUZAR 35% (7d, item 2)", () => {
  it("vários passos de zoom (botões, roda) e arrastos do MESMO lado do limiar: 0 renders de peça e 0 de foto", () => {
    montar(muitas(6), { zoom: 1 });
    responderTudo();
    const pecas = m.rendersPeca.length, fotos = m.rendersFoto.length;
    expect(pecas).toBeGreaterThan(0);
    clicar("Afastar"); // 0,8
    clicar("Afastar"); // 0,64
    clicar("Afastar"); // 0,512
    clicar("Afastar"); // 0,41
    expect(zoomPct()).toBe("41%");
    clicar("Aproximar");
    clicar("Aproximar");
    clicar("Aproximar");
    roda(-100, { ctrl: true }); // zoom com a roda
    roda(100, { ctrl: true });
    roda(80); // arrasto (dois dedos)
    roda(-40);
    expect(m.rendersPeca.length).toBe(pecas);
    expect(m.rendersFoto.length).toBe(fotos);
    expect(blocos().length).toBe(0);
  });

  it("vários passos do outro lado (abaixo de 35%) também: 0 renders", () => {
    montar(muitas(6), { zoom: 0.3 });
    const pecas = m.rendersPeca.length, fotos = m.rendersFoto.length;
    clicar("Afastar");
    clicar("Afastar");
    clicar("Aproximar");
    roda(100, { ctrl: true });
    roda(60);
    expect(Number(zoomPct()!.replace("%", ""))).toBeLessThan(35);
    expect(m.rendersPeca.length).toBe(pecas);
    expect(m.rendersFoto.length).toBe(fotos);
  });

  it("cruzar 35% para baixo redesenha SÓ as fotos (uma vez cada), nunca as peças: as fotos viram bloco e as assinaturas e a fila são devolvidas", () => {
    montar(muitas(6), { zoom: 0.5 });
    responderTudo();
    expect(imgs().length).toBe(6);
    const pecas = m.rendersPeca.length;
    m.rendersFoto.length = 0;
    clicar("Afastar"); // 0,4: mesmo lado
    expect(m.rendersFoto.length).toBe(0);
    clicar("Afastar"); // 0,32: cruzou
    expect(zoomPct()).toBe("32%");
    expect(m.rendersPeca.length).toBe(pecas);
    expect(m.rendersFoto.length).toBe(6); // uma por foto, só no cruzamento
    expect(imgs().length).toBe(0);
    expect(blocos().map((b) => b.textContent)).toEqual(["R1", "R2", "R3", "R4", "R5", "R6"]);
    const fotosDepois = m.rendersFoto.length;
    clicar("Afastar");
    clicar("Afastar");
    roda(50);
    expect(m.rendersFoto.length).toBe(fotosDepois); // abaixo do limiar, nada mais redesenha
    expect(m.rendersPeca.length).toBe(pecas);
  });

  it("cruzar 35% para cima traz as fotos de volta sem redesenhar as peças; passado o cruzamento, nenhum passo a mais redesenha nada", () => {
    montar(muitas(6), { zoom: 0.3 });
    const pecas = m.rendersPeca.length;
    m.rendersFoto.length = 0;
    clicar("Aproximar"); // 0,375: cruzou
    expect(zoomPct()).toBe("38%");
    // cada foto redesenha ao cruzar (o contexto) e mais uma vez se só agora ficou "perto" (estas nasceram desligadas e nunca tinham sido observadas): no máximo 2, e só aqui
    expect(m.rendersFoto.length).toBeGreaterThanOrEqual(6);
    expect(m.rendersFoto.length).toBeLessThanOrEqual(12);
    expect(m.rendersPeca.length).toBe(pecas);
    expect(blocos().length).toBe(0);
    expect(m.pedidos.length).toBe(6); // voltaram a assinar
    const fotos = m.rendersFoto.length;
    clicar("Aproximar");
    clicar("Aproximar");
    roda(40);
    expect(m.rendersFoto.length).toBe(fotos);
    expect(m.rendersPeca.length).toBe(pecas);
  });

  it("cruzar para baixo com assinaturas andando e na fila: todas saem (a fila fica vazia, nenhuma vaga presa)", () => {
    montar(muitas(30), { zoom: 0.4 });
    expect(filaDeFotos.emAndamento()).toBe(12);
    expect(filaDeFotos.naFila()).toBe(18);
    clicar("Afastar"); // 0,32
    expect(blocos().length).toBe(30);
    expect(filaDeFotos.emAndamento()).toBe(0);
    expect(filaDeFotos.naFila()).toBe(0);
    expect(m.andando.size).toBe(0);
  });
});

// ═════════════════════════════ a fila de 12 ═════════════════════════════
describe("Mural — no máximo 12 assinaturas ao mesmo tempo (7d, item 2)", () => {
  it("30 fotos perto da janela: só 12 pedidos andam; a 13ª começa quando uma termina (e nunca passa de 12)", () => {
    montar(muitas(30), { zoom: 1 });
    expect(LIMITE_ASSINATURAS).toBe(12);
    expect(m.andando.size).toBe(12);
    expect(m.pedidos).toEqual(Array.from({ length: 12 }, (_, i) => `loja/f${i + 1}.jpg`)); // FIFO: as 12 primeiras
    expect(imgs().length).toBe(0);

    const primeira = responderUma();
    expect(primeira).toBe("loja/f1.jpg");
    expect(m.pedidos.length).toBe(13);
    expect(m.pedidos[12]).toBe("loja/f13.jpg"); // a 13ª entrou no lugar da que terminou
    expect(m.andando.size).toBe(12);

    responderUma();
    responderUma();
    expect(m.pedidos.slice(13, 15)).toEqual(["loja/f14.jpg", "loja/f15.jpg"]);
    expect(m.andando.size).toBe(12);

    responderTudo();
    expect(m.pedidos.length).toBe(30);
    expect(new Set(m.pedidos).size).toBe(30);
    expect(m.pico).toBe(12); // o teto de verdade, do começo ao fim
    expect(imgs().length).toBe(30);
    expect(filaDeFotos.emAndamento()).toBe(0);
    expect(filaDeFotos.naFila()).toBe(0);
  });

  it("peça que desmonta ESPERANDO na fila sai dela: a vaga seguinte vai para a próxima, e a que saiu nunca assina", () => {
    const todas = muitas(14);
    const { qc } = montar(todas, { zoom: 1 });
    expect(m.andando.size).toBe(12);
    expect(filaDeFotos.naFila()).toBe(2); // f13 e f14 esperam
    trocarPecas(todas.filter((c) => c.id !== "k13"), qc); // a 13ª desmonta
    expect(filaDeFotos.naFila()).toBe(1);
    responderUma();
    expect(m.pedidos).toContain("loja/f14.jpg");
    expect(m.pedidos).not.toContain("loja/f13.jpg");
    expect(m.andando.size).toBe(12);
    responderTudo();
    expect(m.pedidos).not.toContain("loja/f13.jpg");
    expect(imgs().length).toBe(13);
  });

  it("peça que desmonta COM a vaga (assinando) devolve a vaga na hora: a primeira da fila começa", () => {
    const todas = muitas(14);
    const { qc } = montar(todas, { zoom: 1 });
    trocarPecas(todas.filter((c) => c.id !== "k1"), qc); // a f1 estava assinando
    expect(m.pedidos).toContain("loja/f13.jpg");
    expect(m.pedidos).not.toContain("loja/f14.jpg"); // só UMA vaga voltou
    expect(m.andando.size).toBe(12);
    expect(m.pico).toBeLessThanOrEqual(12);
  });

  it("assinatura que NUNCA devolve URL perde a vaga no prazo (5 s) e a fila anda", () => {
    vi.useFakeTimers();
    montar(muitas(14), { zoom: 1 });
    expect(m.andando.size).toBe(12);
    act(() => { vi.advanceTimersByTime(TEMPO_MAXIMO_DA_VEZ_MS - 1); });
    expect(m.pedidos.length).toBe(12);
    act(() => { vi.advanceTimersByTime(2); });
    expect(m.pedidos).toContain("loja/f13.jpg");
    expect(m.pedidos).toContain("loja/f14.jpg");
  });

  it("em StrictMode (monta, limpa, monta) nenhuma vaga se perde nem se duplica: 12 andam, e todas as 14 acabam carregando", () => {
    montar(muitas(14), { zoom: 1, estrito: true });
    expect(filaDeFotos.emAndamento()).toBe(12);
    expect(filaDeFotos.naFila()).toBe(2);
    expect(m.andando.size).toBe(12);
    expect(m.pico).toBeLessThanOrEqual(12);
    responderTudo();
    expect(imgs().length).toBe(14);
    expect(filaDeFotos.emAndamento()).toBe(0);
    expect(filaDeFotos.naFila()).toBe(0);
  });

  it("fechar o quadro devolve tudo: nenhuma vaga fica presa para o próximo", () => {
    montar(muitas(30), { zoom: 1 });
    expect(filaDeFotos.emAndamento()).toBe(12);
    act(() => { root?.unmount(); });
    root = null;
    expect(filaDeFotos.emAndamento()).toBe(0);
    expect(filaDeFotos.naFila()).toBe(0);
  });
});
