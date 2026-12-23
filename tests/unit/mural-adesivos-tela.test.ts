// @vitest-environment happy-dom
// Mural — Task 12, 12R e 12R2: os ADESIVOS no quadro, de ponta a ponta na tela (camada + ferramenta "Adesivo" + diálogo + arrasto e ESTICAR pela alça, os dois pelo `useVistaQuadro`, + RECOLHER só para quem recolheu). Desenho § 5.6.
// O `MuralQuadro` e o `MuralAdesivosHost` são desenhados de verdade (react-dom/client + happy-dom, molde de `mural-arrasto-quadro.test.ts`); só o servidor (`useMuralAcoes`) e o toast são trocados por espiões.
// O happy-dom não tem layout: a tela (1000 × 600) vem de `lay`, o canto de cada painel/faixa vem de `lay.ancoras` (por `data-mural-tipo` + `data-mural-ancora`) e o canto de cada nota de `lay.rects`.
// ⚠️ É `.test.ts` (não `.tsx`) e usa `createElement`: o `vitest.config.ts` só coleta `tests/**/*.test.ts` e o projeto NÃO tem `@testing-library`.
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import { sobrepoe } from "@/lib/mural/sem-sobrepor";
import type { EntradaMural, MuralAdesivo, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

const m = vi.hoisted(() => ({
  pref: {} as Record<string, string[]>,
  /** Tudo o que a tela mandou gravar como preferência (escopo, tela, chave e a lista nova). */
  gravacoes: [] as Array<{ scope: string; screen: string; key: string; valor: string[] }>,
  auth: { user: { id: "u1" } as { id: string } | null, isTenantAdmin: false, isSuperAdmin: false },
  salvar: vi.fn(),
  excluir: vi.fn(),
  redimensionar: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock("sonner", () => ({ toast: m.toast }));
// o diálogo do adesivo usa `useUnsavedGuard` (`useBlocker` do roteador): aqui não há roteador, e o guarda age só no fechar (modal)
vi.mock("@tanstack/react-router", async (orig) => ({ ...(await orig<typeof import("@tanstack/react-router")>()), useBlocker: () => ({ status: "idle" }) }));
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
// A preferência do Mural (escopo "mural": os adesivos recolhidos, Task 12R2) é VIVA aqui: o gravador anota o que recebeu, guarda em `m.pref` e redesenha quem a usa (como o banco faria). As outras (a vista, o filtro) seguem como antes: leem
// `m.pref` e o gravador não muda nada (só anota).
vi.mock("@/hooks/useUiPrefs", async () => {
  const { useReducer } = await import("react");
  return {
    useUserPref: (scope: string, screen: string, key: string, initial: string[]) => {
      const [, redesenhar] = useReducer((n: number) => n + 1, 0);
      return [m.pref[key] ?? initial, (valor: string[]) => {
        m.gravacoes.push({ scope, screen, key, valor: [...valor] });
        if (scope === "mural") { m.pref[key] = valor; redesenhar(); }
      }];
    },
  };
});
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ ...m.auth, canView: () => true, canEdit: () => true, session: null, loading: false }),
}));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));
// o servidor: as três gravações do adesivo (o que elas mandam e como o cache reage está em `mural-adesivos-acoes.test.ts`)
vi.mock("@/hooks/useMuralAcoes", () => ({
  useMuralAcoes: () => ({
    salvarAdesivo: { mutateAsync: m.salvar, isPending: false },
    excluirAdesivo: { mutateAsync: m.excluir, isPending: false },
    redimensionarAdesivo: { mutateAsync: m.redimensionar, isPending: false },
  }),
}));

class IOFalso {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

const { MuralQuadro } = await import("@/components/mural/MuralQuadro");
const { MuralAdesivosHost } = await import("@/components/mural/MuralAdesivosHost");
const { MuralTrocaContext } = await import("@/components/mural/mural-troca-contexto");
const { mensagemErro } = await import("@/lib/erro-mensagem");
const { ReadOnlyScope } = await import("@/components/RequirePermission");
const { AVISO_FALTA_BASE } = await import("@/lib/mural/permissoes");

// ── fixtures: uma coleção cadastrada (c1) com a subcoleção s1 (2 lançamentos, 3 peças) e uma coleção só em texto ──
const COLECAO: MuralColecao = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const COL_TEXTO: MuralColecao = { chave: "txt:Verão 26", id: null, nome: "Verão 26", tipo: null, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB: MuralSubcolecao = { id: "s1", colecaoId: "c1", nome: "Fall 1", ordem: 1, semanas: ["1", "2"], datas: { "1": "2026-02-18", "2": "2026-03-04" }, dataPadrao: null };
function card(over: Partial<MuralCard> = {}): MuralCard {
  return {
    id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: "a1",
    reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: { fotos_modelo: ["loja/lis.jpg"] }, fotosReferencia: [], ...over,
  };
}
function entrada(cards: MuralCard[], colecoes: MuralColecao[] = [COLECAO]): EntradaMural {
  return { colecoes, subcolecoes: [SUB], cards, vagas: [], artigos: { a1: "Viscose Lisa" }, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false };
}
const CARDS = [card(), card({ id: "k2", ref: "2000", semana: "2" })];
// uma 2ª coleção cadastrada (c2, subcoleção s2) logo abaixo da primeira: o adesivo só se muda DENTRO da coleção dele
const COLECAO2: MuralColecao = { chave: "id:c2", id: "c2", nome: "SPRING 28", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB2: MuralSubcolecao = { id: "s2", colecaoId: "c2", nome: "Spring 1", ordem: 1, semanas: ["1"], datas: { "1": "2026-08-10" }, dataPadrao: null };
const faixasDuas = () => organizarMural({
  ...entrada([...CARDS, card({ id: "k9", ref: "9000", colecaoChave: "id:c2", subcolecao: "Spring 1", semana: "1" })], [COLECAO, COLECAO2]),
  subcolecoes: [SUB, SUB2],
});
const faixasDe = (cards: MuralCard[] = CARDS, colecoes: MuralColecao[] = [COLECAO]) => organizarMural(entrada(cards, colecoes));
const FAIXAS = faixasDe();
const BLOCOS = FAIXAS[0].paineis[0].blocos;
const CHAVE = "vista:id:c1";

const AD1: MuralAdesivo = { id: "a1", colecaoId: "c1", subcolecaoId: "s1", x: 20, y: 30, texto: "Revisar a cartela de cores", cor: "amarelo", autorId: "u1", autorNome: "Maria Souza", rev: 1, largura: null, altura: null };
const AD2: MuralAdesivo = { id: "a2", colecaoId: "c1", subcolecaoId: null, x: 40, y: 470, texto: "Falta o croqui da calça", cor: "rosa", autorId: "u2", autorNome: "João Lima", rev: 3, largura: null, altura: null };

// ── layout falso: tela 1000 × 600, conteúdo 3000 × 500; a faixa ocupa o conteúdo todo e o painel da subcoleção está dentro dela ──
const lay = {
  tela: { w: 1000, h: 600 }, conteudo: { w: 3000, h: 500 },
  ancoras: new Map<string, { left: number; top: number; width: number; height: number }>(),
  rects: new Map<Element, { left: number; top: number; width: number; height: number }>(),
};
const ANCORA_PAINEL = "painel|sub:s1";
const ANCORA_FAIXA = "faixa|faixa:id:c1";
const ANCORA_FAIXA2 = "faixa|faixa:id:c2";
const ANCORA_PAINEL2 = "painel|sub:s2";
const ehAlvo = (el: Element) => el.getAttribute("data-testid") === "mural-quadro";
const ehConteudo = (el: Element) => el.getAttribute("data-testid") === "mural-conteudo";
const originais: Array<[object, string, PropertyDescriptor | undefined]> = [];
function trocar(proto: object, nome: string, get: (el: Element, orig: () => unknown) => unknown) {
  const orig = Object.getOwnPropertyDescriptor(proto, nome);
  originais.push([proto, nome, orig]);
  Object.defineProperty(proto, nome, { configurable: true, get() { return get(this as Element, () => orig?.get?.call(this)); } });
}
const comoRect = (r: { left: number; top: number; width: number; height: number }) =>
  ({ left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top, width: r.width, height: r.height, toJSON: () => ({}) }) as DOMRect;
function instalarLayout() {
  trocar(HTMLElement.prototype, "clientWidth", (el, o) => (ehAlvo(el) ? lay.tela.w : o()));
  trocar(HTMLElement.prototype, "clientHeight", (el, o) => (ehAlvo(el) ? lay.tela.h : o()));
  trocar(HTMLElement.prototype, "offsetWidth", (el, o) => (ehConteudo(el) ? lay.conteudo.w : o()));
  trocar(HTMLElement.prototype, "offsetHeight", (el, o) => (ehConteudo(el) ? lay.conteudo.h : o()));
  originais.push([Element.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect")]);
  const origRect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const r = lay.rects.get(this);
    if (r) return comoRect(r);
    const chave = this.getAttribute("data-mural-ancora");
    if (chave) { const a = lay.ancoras.get(`${this.getAttribute("data-mural-tipo")}|${chave}`); if (a) return comoRect(a); }
    if (!ehAlvo(this)) return origRect.call(this);
    return comoRect({ left: 0, top: 0, width: lay.tela.w, height: lay.tela.h });
  };
}
function desinstalarLayout() {
  for (const [proto, nome, d] of originais.reverse()) { if (d) Object.defineProperty(proto, nome, d); else delete (proto as any)[nome]; }
  originais.length = 0;
}

// `document.elementFromPoint` / `elementsFromPoint`: o happy-dom não faz layout; o teste diz qual elemento está "sob o ponteiro"
const sob = { el: null as Element | null, pilha: [] as Element[] };
let efp: PropertyDescriptor | undefined;
let efps: PropertyDescriptor | undefined;

// ── harness ──
let root: Root | null = null;
let container: HTMLElement | null = null;
const aberturas: string[] = [];
const pecas = { destinoValido: vi.fn<(k: string, pecaId?: string) => boolean>(), aoSoltar: vi.fn<(id: string, k: string) => void>(), aoAvisar: vi.fn<(p: string) => void>() };
const CTX_EDITOR = { pendentes: new Set<string>(), resultados: new Map<string, "aprovado" | "recusado">(), podePedir: true };
const CTX_LEITOR = { pendentes: new Set<string>(), resultados: new Map<string, "aprovado" | "recusado">(), podePedir: false };
/** `travado` = a página inteira em "somente leitura" (o `ReadOnlyScope` que `RequirePermission` põe para quem não edita a tela): todo `<button>` de um Dialog fica sob um `fieldset disabled`. */
type Opcoes = { leitor?: boolean; adesivos?: MuralAdesivo[]; faixas?: typeof FAIXAS; travado?: boolean; todas?: boolean; aviso?: string | null };
let qc: QueryClient;
function arvore(o: Opcoes): ReactElement {
  const props = { estado: "pronto", faixas: o.faixas ?? FAIXAS, mostrarDatas: true, chavePref: CHAVE, pecas: o.leitor ? undefined : pecas, onAbrirPeca: (c: MuralCard) => { aberturas.push(c.id); }, onTentarDeNovo: () => {} };
  const quadro = createElement(MuralQuadro as any, props);
  const host = createElement(MuralAdesivosHost, { adesivos: o.adesivos ?? [AD1, AD2], podeEditar: !o.leitor, aviso: o.aviso ?? null, mostraTodasAsColecoes: o.todas }, quadro);
  const tudo = createElement(QueryClientProvider, { client: qc }, createElement(MuralTrocaContext.Provider, { value: o.leitor ? CTX_LEITOR : CTX_EDITOR }, host));
  return o.travado ? createElement(ReadOnlyScope, { value: true }, tudo) : tudo;
}
function montar(o: Opcoes = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => { root!.render(arvore(o)); });
}
/** Re-desenha o mesmo quadro com outros dados (a releitura que o Realtime/invalidação traria). */
function redesenhar(o: Opcoes) { act(() => { root!.render(arvore(o)); }); }

const alvo = () => container!.querySelector('[data-testid="mural-quadro"]') as HTMLElement;
const conteudo = () => container!.querySelector('[data-testid="mural-conteudo"]') as HTMLElement;
const sombra = () => container!.querySelector('[data-testid="mural-sombra"]') as HTMLElement;
const peca = (id = "k1") => container!.querySelector(`button[data-mural-peca="${id}"]`) as HTMLButtonElement;
const nota = (id: string) => container!.querySelector(`[data-mural-adesivo="${id}"]`) as HTMLElement | null;
const posicao = (id: string) => { const w = nota(id)!.parentElement as HTMLElement; return { x: w.style.left, y: w.style.top }; };
const botao = (rotulo: string) => container!.querySelector(`[aria-label="${rotulo}"]`) as HTMLButtonElement | null;
const BOTAO_ADESIVO = "Adesivo: clique no quadro para colar";
const bloco = (i: number) => container!.querySelector(`[data-mural-bloco="${BLOCOS[i].chave}"]`) as HTMLElement;
const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]');
const confirmacao = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const botaoDe = (raiz: ParentNode, texto: string) => Array.from(raiz.querySelectorAll("button")).find((b) => b.textContent?.trim() === texto) as HTMLButtonElement | undefined;
const marcados = (atributo: string) => container!.querySelectorAll(`[${atributo}]`).length;
function vista() {
  const r = /^translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) scale\(([\d.e-]+)\)$/.exec(conteudo().style.transform);
  if (!r) throw new Error(`transform inesperado: "${conteudo().style.transform}"`);
  return { zoom: Number(r[3]), x: Number(r[1]), y: Number(r[2]) };
}
function ponteiro(el: Element, tipo: "pointerdown" | "pointermove" | "pointerup" | "pointercancel", x: number, y: number, init: Record<string, unknown> = {}) {
  act(() => {
    const buttons = tipo === "pointerup" || tipo === "pointercancel" ? 0 : 1;
    el.dispatchEvent(new PointerEvent(tipo, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons, isPrimary: true, clientX: x, clientY: y, ...init }));
  });
}
/** Um clique de verdade (`detail` 1, com o ponto): o que o mouse faz; o do teclado tem `detail` 0 e não cola. */
function clicar(el: Element, x = 0, y = 0, detail = 1) {
  const e = new MouseEvent("click", { bubbles: true, cancelable: true, detail, clientX: x, clientY: y });
  act(() => { el.dispatchEvent(e); });
  return e;
}
/** Escreve num campo controlado do React (o `value` nativo + o evento `input`). */
function digitar(campo: HTMLTextAreaElement, texto: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => { set.call(campo, texto); campo.dispatchEvent(new Event("input", { bubbles: true })); });
}
/** Espera as promessas (o `await mutateAsync` do diálogo) dentro do `act`. */
async function esperar() { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); }
/** O canto da nota na tela (a nota padrão de 176 × 104 px) para o arrasto medir de onde a pegaram. */
function cantoDaNota(id: string, left: number, top: number) { lay.rects.set(nota(id)!, { left, top, width: 176, height: 104 }); }

beforeEach(() => {
  instalarLayout();
  (globalThis as any).IntersectionObserver = IOFalso;
  efp = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
  efps = Object.getOwnPropertyDescriptor(document, "elementsFromPoint");
  Object.defineProperty(document, "elementFromPoint", { configurable: true, writable: true, value: vi.fn((): Element | null => sob.el) });
  Object.defineProperty(document, "elementsFromPoint", { configurable: true, writable: true, value: vi.fn((): Element[] => sob.pilha) });
  sob.el = null; sob.pilha = [];
  for (const k of Object.keys(m.pref)) delete m.pref[k];
  m.gravacoes.length = 0;
  m.pref[CHAVE] = ["1", "0", "0"];
  m.auth.user = { id: "u1" }; m.auth.isTenantAdmin = false; m.auth.isSuperAdmin = false;
  m.salvar.mockReset().mockResolvedValue({ id: "a1", rev: 2 });
  m.excluir.mockReset().mockResolvedValue(undefined);
  m.redimensionar.mockReset().mockResolvedValue({ id: "a1", rev: 2 });
  for (const f of Object.values(m.toast)) f.mockReset();
  aberturas.length = 0;
  lay.tela = { w: 1000, h: 600 }; lay.conteudo = { w: 3000, h: 500 }; lay.rects.clear(); lay.ancoras.clear();
  lay.ancoras.set(ANCORA_FAIXA, { left: 0, top: 0, width: 3000, height: 500 });
  lay.ancoras.set(ANCORA_PAINEL, { left: 100, top: 50, width: 1500, height: 400 });
  const validos = new Set(BLOCOS.map((b) => b.chave));
  pecas.destinoValido.mockReset().mockImplementation((k: string) => validos.has(k));
  pecas.aoSoltar.mockReset(); pecas.aoAvisar.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.innerHTML = "";
  if (efp) Object.defineProperty(document, "elementFromPoint", efp); else delete (document as any).elementFromPoint;
  if (efps) Object.defineProperty(document, "elementsFromPoint", efps); else delete (document as any).elementsFromPoint;
  desinstalarLayout();
});

describe("Mural — adesivos: ver", () => {
  it("o adesivo aparece no canto da subcoleção (ou da faixa) + o deslocamento, com o nome de quem colou e o texto", () => {
    montar();
    expect(posicao("a1")).toEqual({ x: "120px", y: "80px" });   // painel (100, 50) + (20, 30)
    expect(posicao("a2")).toEqual({ x: "40px", y: "470px" });   // faixa (0, 0) + (40, 470): o adesivo sem subcoleção é da faixa
    expect(nota("a1")!.textContent).toContain("Maria Souza");
    expect(nota("a1")!.textContent).toContain("Revisar a cartela de cores");
    expect(nota("a2")!.textContent).toContain("João Lima");
  });

  it("o topo da nota mostra SÓ o nome de quem criou: a palavra 'Adesivo' não aparece no texto, no title nem em nenhum lugar visível (o aria-label diz 'Nota de …')", () => {
    montar();
    for (const id of ["a1", "a2"]) {
      expect(nota(id)!.textContent, id).not.toMatch(/adesivo/i);
      expect(nota(id)!.getAttribute("title"), id).not.toMatch(/adesivo/i);
    }
    expect(nota("a1")!.textContent!.startsWith("Maria Souza")).toBe(true);
    expect(nota("a1")!.getAttribute("title")).toBe("Maria Souza. Clique para editar, arraste para mudar de lugar.");
    expect(nota("a2")!.getAttribute("title")).toBe("João Lima. Clique para ler o texto inteiro.");   // quem só lê: o nome e a dica de que abre para ler
    expect(nota("a1")!.getAttribute("aria-label")).toMatch(/^Nota de Maria Souza \(amarelo\): Revisar a cartela de cores/);
    expect(nota("a2")!.getAttribute("aria-label")).toMatch(/^Nota de João Lima \(rosa\): .*\. Abrir para ler$/);
  });

  it("a camada de adesivos é irmã do conteúdo das faixas, dentro do quadro que recebe o zoom, e não pega o ponteiro (só a nota pega)", () => {
    montar();
    const camada = container!.querySelector("[data-mural-adesivos]") as HTMLElement;
    expect(conteudo().contains(camada)).toBe(true);
    expect(camada.className).toContain("pointer-events-none");
    expect(nota("a1")!.className).toContain("pointer-events-auto");
  });

  it("a nota anda com o painel: quando o painel muda de lugar, a leitura nova do quadro reposiciona o adesivo", () => {
    montar();
    expect(posicao("a1")).toEqual({ x: "120px", y: "80px" });
    lay.ancoras.set(ANCORA_PAINEL, { left: 300, top: 90, width: 1500, height: 400 });
    redesenhar({ faixas: faixasDe() });   // dados novos (outra referência): o quadro mede de novo
    expect(posicao("a1")).toEqual({ x: "320px", y: "120px" });
  });

  it("adesivo cuja coleção/subcoleção não está no quadro (filtro, subcoleção apagada) não aparece e não quebra", () => {
    montar({ adesivos: [AD1, { ...AD2, id: "a3", colecaoId: "outra" }, { ...AD1, id: "a4", subcolecaoId: "sumiu" }] });
    expect(nota("a1")).not.toBeNull();
    expect(nota("a3")).toBeNull();
    expect(nota("a4")).toBeNull();
  });

  it("leitor ve o adesivo e o nome de quem colou, sem editar nem excluir (sem marca de arrasto, sem alça, sem ferramenta); a nota abre SÓ PARA LER (I2) e arrastar sobre ela move o quadro", () => {
    montar({ leitor: true });
    expect(nota("a1")!.textContent).toContain("Maria Souza");
    expect(container!.querySelectorAll('[data-mural-pega="adesivo"]').length).toBe(0);
    expect(container!.querySelectorAll('[data-mural-pega="adesivo-alca"]').length).toBe(0);   // e nenhuma alça de tamanho
    expect(nota("a1")!.getAttribute("role")).toBe("button");   // abre para ler
    expect(nota("a1")!.getAttribute("tabindex")).toBe("0");
    expect(botao(BOTAO_ADESIVO)).toBeNull();
    clicar(nota("a1")!, 130, 90);
    expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(true);
    expect(dialogo()!.querySelector("textarea")).toBeNull();
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    expect(dialogo()).toBeNull();
    // arrastar sobre o adesivo move o quadro (o adesivo não pega) e nada é gravado
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointermove", 190, 120);
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 30 });
    ponteiro(nota("a1")!, "pointerup", 190, 120);
    expect(m.salvar).not.toHaveBeenCalled();
  });

  it("editor que nao e o autor nao ve excluir; admin ve (o não autor lê a nota sem marca de arrasto e a abre só para ler; o autor e o administrador mexem)", () => {
    montar();   // u1 = autor do a1; o a2 é do u2
    expect(nota("a1")!.getAttribute("data-mural-pega")).toBe("adesivo");
    expect(nota("a1")!.getAttribute("role")).toBe("button");
    expect(nota("a2")!.getAttribute("data-mural-pega")).toBeNull();
    expect(nota("a2")!.getAttribute("role")).toBe("button");
    clicar(nota("a2")!, 50, 480);
    expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(true);   // só leitura: nem campo, nem "Excluir adesivo"
    expect(botaoDe(dialogo()!, "Excluir adesivo")).toBeUndefined();
    act(() => { root!.unmount(); }); container!.remove();
    m.auth.isTenantAdmin = true;
    montar();
    expect(nota("a2")!.getAttribute("data-mural-pega")).toBe("adesivo");   // o administrador mexe em todos
    expect(nota("a1")!.getAttribute("data-mural-pega")).toBe("adesivo");
  });
});

describe("Mural — adesivos: a ferramenta, o diálogo e colar", () => {
  it("editor: o botão Adesivo fica na barra (desligado); clicar liga (aria-pressed, cursor de mira, aviso) e o Mover desliga", () => {
    montar();
    const b = botao(BOTAO_ADESIVO)!;
    expect(b.getAttribute("aria-pressed")).toBe("false");
    expect(botao("Mover o quadro")!.getAttribute("aria-pressed")).toBe("true");
    act(() => { b.click(); });
    expect(botao(BOTAO_ADESIVO)!.getAttribute("aria-pressed")).toBe("true");
    expect(botao("Mover o quadro")!.getAttribute("aria-pressed")).toBe("false");
    expect(alvo().className).toContain("cursor-crosshair");
    expect(container!.querySelector('[role="status"]')?.textContent).toContain("Clique no quadro para colar o adesivo");
    act(() => { botao("Mover o quadro")!.click(); });
    expect(botao(BOTAO_ADESIVO)!.getAttribute("aria-pressed")).toBe("false");
    expect(alvo().className).not.toContain("cursor-crosshair");
  });

  it("com a ferramenta ligada, os botões da barra seguem funcionando com o clique do MOUSE (detail 1): a barra fica fora da janela que engole o clique de 'colar'", () => {
    montar({ adesivos: [] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    expect(botao(BOTAO_ADESIVO)!.getAttribute("aria-pressed")).toBe("true");
    expect(alvo().contains(botao("Mover o quadro"))).toBe(false);
    expect(alvo().contains(botao("Aproximar"))).toBe(false);
    const aproximar = clicar(botao("Aproximar")!, 20, 60);
    expect(aproximar.defaultPrevented).toBe(false);
    expect(vista().zoom).toBeGreaterThan(1);                                  // o zoom andou
    expect(dialogo()).toBeNull();                                             // e o clique não colou nada
    clicar(botao("Mover o quadro")!, 20, 30);
    expect(botao(BOTAO_ADESIVO)!.getAttribute("aria-pressed")).toBe("false");   // a ferramenta desliga com o mouse
    expect(dialogo()).toBeNull();
    clicar(botao(BOTAO_ADESIVO)!, 20, 90);                                    // e liga de novo
    expect(botao(BOTAO_ADESIVO)!.getAttribute("aria-pressed")).toBe("true");
  });

  it("com a ferramenta ligada, clicar sobre a subcoleção abre 'Novo adesivo'; 'Colar adesivo' grava ancorado nela (canto = clique − canto do painel) e a ferramenta volta ao Mover", async () => {
    montar({ adesivos: [] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    const e = clicar(alvo(), 400, 200);
    expect(e.defaultPrevented).toBe(true);
    expect(dialogo()!.textContent).toContain("Novo adesivo");
    expect(botaoDe(dialogo()!, "Colar adesivo")!.disabled).toBe(true);   // sem texto não cola
    digitar(dialogo()!.querySelector("textarea")!, "  Conferir o tecido do forro  ");
    act(() => { botaoDe(dialogo()!, "Rosa")!.click(); });
    expect(botaoDe(dialogo()!, "Rosa")!.getAttribute("aria-checked")).toBe("true");
    act(() => { botaoDe(dialogo()!, "Colar adesivo")!.click(); });
    await esperar();
    expect(m.salvar).toHaveBeenCalledTimes(1);
    expect(m.salvar).toHaveBeenCalledWith({ id: null, colecaoId: "c1", subcolecaoId: "s1", x: 300, y: 150, texto: "Conferir o tecido do forro", cor: "rosa", revBase: null });
    expect(m.toast.success).toHaveBeenCalledWith("Adesivo colado.");
    expect(dialogo()).toBeNull();
    expect(botao(BOTAO_ADESIVO)!.getAttribute("aria-pressed")).toBe("false");
  });

  it("Task 12B: com a ferramenta ligada, clicar sobre a ÁREA DAS FOTOS de referência cola o adesivo (abre 'Novo adesivo') e NÃO abre a janela das fotos", () => {
    montar({ adesivos: [] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    const area = container!.querySelector<HTMLElement>("[data-mural-referencias]")!;
    expect(area).not.toBeNull();
    const e = clicar(area, 400, 200);   // o `useMuralAcoes` deste arquivo não tem `salvarReferencias`: se a janela das fotos abrisse, a tela quebraria aqui
    expect(e.defaultPrevented).toBe(true);
    expect(dialogo()!.textContent).toContain("Novo adesivo");
    expect(document.querySelector("[data-mural-referencias-dialog]")).toBeNull();
  });

  it("clicar na faixa FORA de qualquer painel cola na coleção (sem subcoleção); com o zoom, o ponto vale no quadro (sem zoom)", async () => {
    m.pref[CHAVE] = ["0.5", "0", "0"];
    montar({ adesivos: [] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 25, 200);   // na tela, a 50%: (50, 400) no quadro: dentro da faixa e à esquerda do painel (que começa em x = 100)
    digitar(dialogo()!.querySelector("textarea")!, "Faixa");
    act(() => { botaoDe(dialogo()!, "Colar adesivo")!.click(); });
    await esperar();
    expect(m.salvar).toHaveBeenCalledWith(expect.objectContaining({ colecaoId: "c1", subcolecaoId: null, x: 50, y: 400 }));
  });

  it("com duas coleções cadastradas, colar sobre a segunda grava nela (coleção e subcoleção dela, canto relativo ao painel dela)", async () => {
    lay.ancoras.set(ANCORA_FAIXA2, { left: 0, top: 500, width: 3000, height: 400 });
    lay.ancoras.set(ANCORA_PAINEL2, { left: 100, top: 530, width: 1500, height: 300 });
    montar({ adesivos: [], faixas: faixasDuas() });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 400, 560);
    digitar(dialogo()!.querySelector("textarea")!, "Na segunda coleção");
    act(() => { botaoDe(dialogo()!, "Colar adesivo")!.click(); });
    await esperar();
    expect(m.salvar).toHaveBeenCalledWith(expect.objectContaining({ id: null, colecaoId: "c2", subcolecaoId: "s2", x: 300, y: 30 }));
  });

  it("o clique que cola NÃO chega à peça de baixo (a peça não abre) e o clique do teclado (detail 0) não cola", () => {
    montar({ adesivos: [] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(peca("k1"), 400, 200);
    expect(aberturas).toEqual([]);
    expect(dialogo()!.textContent).toContain("Novo adesivo");
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    expect(dialogo()).toBeNull();
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(peca("k1"), 0, 0, 0);   // Enter/Espaço numa peça: não tem ponto
    expect(dialogo()).toBeNull();
  });

  it("clicar fora de qualquer faixa avisa e mantém a ferramenta; coleção só em texto avisa que não está cadastrada", () => {
    montar({ adesivos: [] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 400, 560);   // abaixo da faixa (que acaba em y = 500)
    expect(dialogo()).toBeNull();
    expect(m.toast.info).toHaveBeenCalledWith("Cole o adesivo sobre uma coleção do quadro.", { id: "mural-adesivo-aviso" });
    expect(botao(BOTAO_ADESIVO)!.getAttribute("aria-pressed")).toBe("true");
    act(() => { root!.unmount(); }); container!.remove();
    lay.ancoras.set("faixa|faixa:txt:Verão 26", { left: 0, top: 0, width: 3000, height: 500 });
    montar({ adesivos: [], faixas: faixasDe([card({ colecaoChave: "txt:Verão 26", subcolecao: null })], [COL_TEXTO]) });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 400, 200);
    expect(dialogo()).toBeNull();
    expect(m.toast.info).toHaveBeenLastCalledWith("Esta coleção não está cadastrada: não dá para colar adesivo nela.", { id: "mural-adesivo-aviso" });
  });

  it("LEITOR não tem a ferramenta; o quadro que não recebe adesivos nenhum funciona igual (sem camada)", () => {
    montar({ leitor: true, adesivos: [] });
    expect(botao(BOTAO_ADESIVO)).toBeNull();
    expect(container!.querySelector("[data-mural-adesivos]")).toBeNull();
    clicar(alvo(), 400, 200);
    expect(dialogo()).toBeNull();
  });

  it("texto acima de 500 não cola (o botão trava e o contador avisa)", () => {
    montar({ adesivos: [] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 400, 200);
    const campo = dialogo()!.querySelector("textarea")!;
    expect(campo.getAttribute("maxlength")).toBe("500");
    digitar(campo, "a".repeat(500));
    expect(botaoDe(dialogo()!, "Colar adesivo")!.disabled).toBe(false);
    expect(dialogo()!.textContent).toContain("500/500");
  });

  it("revisão final: ao chegar em 500 o campo avisa (não corta calado); abaixo de 500 não há aviso nenhum", () => {
    montar({ adesivos: [] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 400, 200);
    const campo = dialogo()!.querySelector("textarea")!;
    const aviso = () => dialogo()!.querySelector<HTMLElement>('p[role="status"]')!.textContent;
    digitar(campo, "a".repeat(499));
    expect(aviso()).toBe("");
    expect(dialogo()!.textContent).toContain("499/500");
    digitar(campo, "a".repeat(500));
    expect(aviso()).toBe("Chegou ao limite de 500 letras.");
    expect(dialogo()!.textContent).toContain("500/500");
    digitar(campo, "a".repeat(120));
    expect(aviso()).toBe("");
  });

  it("revisão final: COLAR um texto maior que o que cabe diz que foi cortado no limite; colar o que cabe não diz nada", () => {
    montar({ adesivos: [] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 400, 200);
    const campo = dialogo()!.querySelector("textarea")!;
    const aviso = () => dialogo()!.querySelector<HTMLElement>('p[role="status"]')!.textContent;
    const colar = (texto: string) => {
      const e = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(e, "clipboardData", { value: { getData: () => texto } });
      act(() => { campo.dispatchEvent(e); });
    };
    digitar(campo, "a".repeat(100));
    campo.setSelectionRange(100, 100);
    colar("b".repeat(50));
    expect(aviso()).toBe("");
    colar("b".repeat(450));
    expect(aviso()).toBe("O texto colado passava de 500 letras e foi cortado no limite.");
    // o navegador corta no limite: o campo fica em 500 e o aviso do corte continua até a pessoa apagar algo
    digitar(campo, "a".repeat(500));
    expect(aviso()).toContain("cortado no limite");
    digitar(campo, "a".repeat(300));
    expect(aviso()).toBe("");
  });

  it("revisão final: o texto da janela não diz 'Todos veem' (novo e editar): fala de toda a equipe", () => {
    montar();
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 400, 200);
    expect(dialogo()!.textContent).toContain("Toda a equipe vê; só quem colou (ou quem administra a loja) edita e exclui.");
    expect(dialogo()!.textContent).not.toMatch(/todos veem/i);
  });
});

describe("Mural — adesivos: editar, excluir e o conflito", () => {
  it("o autor abre o adesivo (clique), vê o texto e a cor atuais e 'Excluir adesivo'; o administrador também", () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    expect(dialogo()!.textContent).toContain("Editar adesivo");
    expect(dialogo()!.querySelector("textarea")!.value).toBe("Revisar a cartela de cores");
    expect(dialogo()!.textContent).toContain("Toda a equipe vê; só quem colou (ou quem administra a loja) edita e exclui.");   // revisão final: texto neutro também ao editar
    expect(dialogo()!.textContent).not.toMatch(/todos veem/i);
    expect(botaoDe(dialogo()!, "Amarelo")!.getAttribute("aria-checked")).toBe("true");
    expect(botaoDe(dialogo()!, "Excluir adesivo")).toBeDefined();
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    act(() => { root!.unmount(); }); container!.remove();
    m.auth.user = { id: "u9" }; m.auth.isTenantAdmin = true;
    montar();
    clicar(nota("a2")!, 50, 480);
    expect(botaoDe(dialogo()!, "Excluir adesivo")).toBeDefined();
  });

  it("o teclado abre o adesivo (Enter) de quem pode mexer", () => {
    montar();
    act(() => { nota("a1")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
    expect(dialogo()!.textContent).toContain("Editar adesivo");
  });

  it("Salvar manda a versão que a pessoa VIU (revBase), o texto aparado e a cor; fecha e avisa", async () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    digitar(dialogo()!.querySelector("textarea")!, " Cartela revisada ");
    act(() => { botaoDe(dialogo()!, "Verde")!.click(); });
    act(() => { botaoDe(dialogo()!, "Salvar")!.click(); });
    await esperar();
    expect(m.salvar).toHaveBeenCalledWith({ id: "a1", colecaoId: "c1", subcolecaoId: "s1", x: 20, y: 30, texto: "Cartela revisada", cor: "verde", revBase: 1 });
    expect(m.toast.success).toHaveBeenCalledWith("Adesivo salvo.");
    expect(dialogo()).toBeNull();
  });

  it("a releitura com o diálogo ABERTO (outra pessoa salvou) não troca a versão que a pessoa viu: o Salvar manda revBase 1 com o texto dela, e o servidor decide (P0409), nunca sobrescreve calado", async () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    digitar(dialogo()!.querySelector("textarea")!, "Meu texto");
    redesenhar({ adesivos: [{ ...AD1, texto: "Texto da outra pessoa", cor: "azul", x: 90, rev: 2 }, AD2] });
    expect(nota("a1")!.textContent).toContain("Texto da outra pessoa");   // a nota já mostra a versão nova…
    expect(dialogo()!.querySelector("textarea")!.value).toBe("Meu texto");   // …mas o que a pessoa escreveu fica
    act(() => { botaoDe(dialogo()!, "Salvar")!.click(); });
    await esperar();
    expect(m.salvar).toHaveBeenCalledTimes(1);
    expect(m.salvar).toHaveBeenCalledWith({ id: "a1", colecaoId: "c1", subcolecaoId: "s1", x: 20, y: 30, texto: "Meu texto", cor: "amarelo", revBase: 1 });
  });

  it("clique duplo em Salvar grava UMA vez só", async () => {
    let solta!: (v: unknown) => void;
    m.salvar.mockReturnValue(new Promise((r) => { solta = r; }));
    montar();
    clicar(nota("a1")!, 130, 90);
    digitar(dialogo()!.querySelector("textarea")!, "Outro texto");
    const salvar = botaoDe(dialogo()!, "Salvar")!;
    act(() => { salvar.click(); salvar.click(); });
    expect(m.salvar).toHaveBeenCalledTimes(1);
    await act(async () => { solta({ id: "a1", rev: 2 }); await Promise.resolve(); });
  });

  it("conflito de versao (P0409) recarrega o adesivo e mostra o aviso (aviso em PT, diálogo fecha, a leitura nova vale e o próximo Salvar manda a versão nova)", async () => {
    const erro = Object.assign(new Error("conflito_versao: mural_adesivo"), { code: "P0409" });
    m.salvar.mockRejectedValueOnce(erro);
    montar();
    clicar(nota("a1")!, 130, 90);
    digitar(dialogo()!.querySelector("textarea")!, "Minha versão");
    act(() => { botaoDe(dialogo()!, "Salvar")!.click(); });
    await esperar();
    expect(m.toast.error).toHaveBeenCalledWith(mensagemErro(erro, "x"), { id: "mural-adesivo-erro" });
    expect(String(m.toast.error.mock.calls[0][0])).toMatch(/Outra pessoa salvou/);
    expect(dialogo()).toBeNull();
    // a releitura traz o adesivo como a outra pessoa o deixou (rev 2): a nota mostra o texto novo e o diálogo reabre com ele
    redesenhar({ adesivos: [{ ...AD1, texto: "Texto da outra pessoa", rev: 2 }, AD2] });
    expect(nota("a1")!.textContent).toContain("Texto da outra pessoa");
    clicar(nota("a1")!, 130, 90);
    expect(dialogo()!.querySelector("textarea")!.value).toBe("Texto da outra pessoa");
    act(() => { botaoDe(dialogo()!, "Salvar")!.click(); });
    await esperar();
    expect(m.salvar).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a1", revBase: 2 }));
  });

  it("outro erro (sem permissão, texto): o aviso aparece e o diálogo CONTINUA aberto com o que a pessoa escreveu", async () => {
    const erro = Object.assign(new Error("mural_sem_permissao_autor"), { code: "42501" });
    m.salvar.mockRejectedValueOnce(erro);
    montar();
    clicar(nota("a1")!, 130, 90);
    digitar(dialogo()!.querySelector("textarea")!, "Texto que fica");
    act(() => { botaoDe(dialogo()!, "Salvar")!.click(); });
    await esperar();
    expect(m.toast.error).toHaveBeenCalledWith("Só quem criou (ou quem administra a loja) pode fazer isso.", { id: "mural-adesivo-erro" });
    expect(dialogo()!.querySelector("textarea")!.value).toBe("Texto que fica");
  });

  it("Excluir adesivo pergunta antes e só depois exclui (pelo id), com aviso", async () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    act(() => { botaoDe(dialogo()!, "Excluir adesivo")!.click(); });
    expect(confirmacao()!.textContent).toContain("Excluir este adesivo?");
    // revisão final: o texto da pergunta fala de toda a equipe, nunca de "todos"
    expect(confirmacao()!.textContent).toContain("O adesivo sai do Mural para toda a equipe. Nenhum card é apagado.");
    expect(confirmacao()!.textContent).not.toMatch(/todos/i);
    expect(m.excluir).not.toHaveBeenCalled();
    act(() => { botaoDe(confirmacao()!, "Excluir adesivo")!.click(); });
    await esperar();
    expect(m.excluir).toHaveBeenCalledWith({ adesivoId: "a1" });
    expect(m.toast.success).toHaveBeenCalledWith("Adesivo excluído.");
    expect(dialogo()).toBeNull();
  });

  it("se outra pessoa exclui o adesivo com o diálogo aberto, o diálogo fecha (o adesivo vem sempre da leitura de agora)", () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    expect(dialogo()).not.toBeNull();
    redesenhar({ adesivos: [AD2] });
    expect(dialogo()).toBeNull();
    expect(nota("a1")).toBeNull();
  });
});

describe("Mural — adesivos: arrastar (pelo MESMO árbitro de ponteiros do quadro)", () => {
  it("arrastar o adesivo NÃO move o quadro: nasce a sombra (sem as marcas do adesivo), a nota fica apagada e soltar grava o canto novo ancorado onde caiu", () => {
    montar();
    cantoDaNota("a1", 120, 80);
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointermove", 135, 95);   // passou do limiar: pega a nota com o ponteiro a (15, 15) px do canto dela
    ponteiro(nota("a1")!, "pointermove", 230, 190);
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(sombra().children.length).toBe(1);
    const clone = sombra().firstElementChild as HTMLElement;
    expect(clone.getAttribute("data-mural-adesivo")).toBeNull();   // o clone nunca vira "o adesivo"
    expect(clone.getAttribute("data-mural-pega")).toBeNull();
    expect(clone.getAttribute("role")).toBeNull();
    expect(clone.querySelector("[data-mural-pega]")).toBeNull();   // a alça de tamanho também não vai na sombra
    expect(clone.textContent).toContain("Revisar a cartela de cores");
    expect(nota("a1")!.getAttribute("data-mural-arrastando")).toBe("true");
    ponteiro(nota("a1")!, "pointerup", 230, 190);
    // canto da nota = ponteiro − pega = (215, 175) na tela = (215, 175) no quadro; o painel começa em (100, 50)
    expect(m.salvar).toHaveBeenCalledTimes(1);
    expect(m.salvar).toHaveBeenCalledWith({ id: "a1", colecaoId: "c1", subcolecaoId: "s1", x: 115, y: 125, texto: "Revisar a cartela de cores", cor: "amarelo", revBase: 1 });
    expect(sombra().children.length).toBe(0);
    expect(marcados("data-mural-arrastando")).toBe(0);
  });

  it("soltar na parte da faixa fora do painel muda a âncora para a coleção (sem subcoleção)", () => {
    montar();
    cantoDaNota("a1", 120, 80);
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointermove", 135, 95);   // pega a (15, 15) px do canto
    ponteiro(nota("a1")!, "pointermove", 100, 300);
    ponteiro(nota("a1")!, "pointerup", 65, 305);   // canto (50, 290): à esquerda do painel
    expect(m.salvar).toHaveBeenCalledWith(expect.objectContaining({ id: "a1", colecaoId: "c1", subcolecaoId: null, x: 50, y: 290 }));
  });

  it("arrastar o adesivo para OUTRA coleção não grava (o servidor só o muda dentro da coleção dele): avisa e a nota fica", () => {
    lay.ancoras.set(ANCORA_FAIXA2, { left: 0, top: 500, width: 3000, height: 400 });
    lay.ancoras.set(ANCORA_PAINEL2, { left: 100, top: 530, width: 1500, height: 300 });
    montar({ faixas: faixasDuas() });
    cantoDaNota("a1", 120, 80);
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointermove", 135, 95);   // pega a (15, 15) px do canto
    ponteiro(nota("a1")!, "pointermove", 300, 560);
    ponteiro(nota("a1")!, "pointerup", 315, 560);    // o canto cai em (300, 545): dentro do painel da 2ª coleção
    expect(m.salvar).not.toHaveBeenCalled();
    expect(m.toast.info).toHaveBeenCalledWith("O adesivo fica na coleção em que foi colado: arraste-o só dentro dela.", { id: "mural-adesivo-aviso" });
    expect(posicao("a1")).toEqual({ x: "120px", y: "80px" });
  });

  it("o clique que termina o arrasto é engolido (não abre o diálogo); o clique sem arrasto abre", () => {
    montar();
    cantoDaNota("a1", 120, 80);
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointermove", 230, 190);
    ponteiro(nota("a1")!, "pointerup", 230, 190);
    clicar(nota("a1")!, 230, 190);
    expect(dialogo()).toBeNull();
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointerup", 130, 90);
    expect(m.salvar).toHaveBeenCalledTimes(1);   // só o arrasto de antes
    clicar(nota("a1")!, 130, 90);
    expect(dialogo()!.textContent).toContain("Editar adesivo");
  });

  it("mexer menos que o limiar do mouse (5 px) é clique, não arrasto", () => {
    montar();
    cantoDaNota("a1", 120, 80);
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointermove", 132, 92);
    expect(sombra().children.length).toBe(0);
    ponteiro(nota("a1")!, "pointerup", 132, 92);
    expect(m.salvar).not.toHaveBeenCalled();
  });

  it("Escape durante o arrasto cancela: nada é gravado e a sombra some", () => {
    montar();
    cantoDaNota("a1", 120, 80);
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointermove", 230, 190);
    expect(sombra().children.length).toBe(1);
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(sombra().children.length).toBe(0);
    ponteiro(nota("a1")!, "pointerup", 230, 190);
    expect(m.salvar).not.toHaveBeenCalled();
  });

  it("soltar fora de qualquer faixa (abaixo dela) não grava: o adesivo volta ao lugar", () => {
    montar();
    cantoDaNota("a1", 120, 80);
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointermove", 135, 95);   // pega a (15, 15) px do canto
    ponteiro(nota("a1")!, "pointermove", 200, 580);
    ponteiro(nota("a1")!, "pointerup", 215, 595);   // o canto cai em y = 580, abaixo do fim da faixa (500)
    expect(m.salvar).not.toHaveBeenCalled();
  });

  it("com o zoom abaixo de 35% o adesivo não é pego: arrastar sobre ele move o quadro", () => {
    m.pref[CHAVE] = ["0.3", "0", "0"];
    montar();
    cantoDaNota("a1", 36, 24);
    ponteiro(nota("a1")!, "pointerdown", 40, 30);
    ponteiro(nota("a1")!, "pointermove", 100, 60);
    expect(vista()).toEqual({ zoom: 0.3, x: 60, y: 30 });
    expect(sombra().children.length).toBe(0);
    ponteiro(nota("a1")!, "pointerup", 100, 60);
    expect(m.salvar).not.toHaveBeenCalled();
  });

  it("o adesivo arrastado com o zoom de 50%: o canto sai em coordenadas do quadro (sem zoom)", () => {
    m.pref[CHAVE] = ["0.5", "0", "0"];
    montar();
    // na tela a 50%, as âncoras medem a metade (o painel em (50, 25)); a nota de AD1 está em (60, 40) com o canto pego a (4, 4) px
    lay.ancoras.set(ANCORA_FAIXA, { left: 0, top: 0, width: 1500, height: 250 });
    lay.ancoras.set(ANCORA_PAINEL, { left: 50, top: 25, width: 750, height: 200 });
    act(() => { root!.render(arvore({ faixas: faixasDe() })); });
    cantoDaNota("a1", 60, 40);
    ponteiro(nota("a1")!, "pointerdown", 64, 44);
    ponteiro(nota("a1")!, "pointermove", 69, 49);   // pega a (9, 9) px da nota na tela = (18, 18) px do quadro
    ponteiro(nota("a1")!, "pointermove", 120, 100);
    ponteiro(nota("a1")!, "pointerup", 164, 144);   // canto na tela (155, 135) → quadro (310, 270); painel em (100, 50) no quadro
    expect(m.salvar).toHaveBeenCalledWith(expect.objectContaining({ id: "a1", subcolecaoId: "s1", x: 210, y: 220 }));
  });

  it("a recusa do servidor ao mover vira aviso em PT (e nada fica pendurado)", async () => {
    m.salvar.mockRejectedValueOnce(Object.assign(new Error("mural_sem_permissao_autor"), { code: "42501" }));
    montar();
    cantoDaNota("a1", 120, 80);
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointermove", 230, 190);
    ponteiro(nota("a1")!, "pointerup", 230, 190);
    await esperar();
    expect(m.toast.error).toHaveBeenCalledWith("Só quem criou (ou quem administra a loja) pode fazer isso.", { id: "mural-adesivo-erro" });
  });
});

describe("Mural — adesivos: o diálogo segue a regra do projeto (M8: Voltar · Excluir · Salvar e aviso de alterações não salvas)", () => {
  const alerta = () => document.querySelector<HTMLElement>('[role="alertdialog"]');

  it("Editar adesivo: o rodapé é Voltar · Excluir adesivo · Salvar, nesta ordem (e não há 'Cancelar')", () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    const botoes = Array.from(dialogo()!.querySelectorAll("button")).map((b) => b.textContent?.trim());
    expect(botoes).not.toContain("Cancelar");
    const rodape = botoes.filter((t) => t === "Voltar" || t === "Excluir adesivo" || t === "Salvar");
    expect(rodape).toEqual(["Voltar", "Excluir adesivo", "Salvar"]);
    const ordem = Array.from(dialogo()!.querySelectorAll("button"));
    expect(ordem.indexOf(botaoDe(dialogo()!, "Voltar")!)).toBeLessThan(ordem.indexOf(botaoDe(dialogo()!, "Excluir adesivo")!));
    expect(ordem.indexOf(botaoDe(dialogo()!, "Excluir adesivo")!)).toBeLessThan(ordem.indexOf(botaoDe(dialogo()!, "Salvar")!));
  });

  it("sem alteração, Voltar fecha direto (sem pergunta)", () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    expect(dialogo()).toBeNull();
    expect(alerta()).toBeNull();
  });

  it("com texto alterado, Voltar pergunta 'Descartar alterações?': 'Continuar editando' mantém o que foi escrito; 'Descartar' fecha sem gravar", async () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    digitar(dialogo()!.querySelector("textarea")!, "Texto que ainda não foi salvo");
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    expect(alerta()!.textContent).toContain("Descartar alterações?");
    expect(dialogo()).not.toBeNull();
    act(() => { botaoDe(alerta()!, "Continuar editando")!.click(); });
    await esperar();
    expect(alerta()).toBeNull();
    expect(dialogo()!.querySelector("textarea")!.value).toBe("Texto que ainda não foi salvo");
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    act(() => { botaoDe(alerta()!, "Descartar")!.click(); });
    await esperar();
    expect(dialogo()).toBeNull();
    expect(m.salvar).not.toHaveBeenCalled();
  });

  it("trocar só a cor também conta como alteração; voltar ao que estava limpa o aviso", () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    act(() => { botaoDe(dialogo()!, "Verde")!.click(); });
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    expect(alerta()).not.toBeNull();
    act(() => { botaoDe(alerta()!, "Continuar editando")!.click(); });
    act(() => { botaoDe(dialogo()!, "Amarelo")!.click(); });   // a cor de antes
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    expect(alerta()).toBeNull();
    expect(dialogo()).toBeNull();
  });

  it("Esc com alterações também pergunta (não descarta calado); Esc sem alteração fecha", async () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    digitar(dialogo()!.querySelector("textarea")!, "Mudei");
    act(() => { dialogo()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(alerta()).not.toBeNull();
    expect(dialogo()).not.toBeNull();
    act(() => { botaoDe(alerta()!, "Descartar")!.click(); });
    await esperar();
    expect(dialogo()).toBeNull();
    clicar(nota("a1")!, 130, 90);
    act(() => { dialogo()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(dialogo()).toBeNull();
  });

  it("Novo adesivo continua um Dialog (centralizado) com Voltar · Colar adesivo, e também pergunta antes de descartar o que foi escrito", async () => {
    montar({ adesivos: [] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 400, 200);
    const botoes = Array.from(dialogo()!.querySelectorAll("button")).map((b) => b.textContent?.trim());
    expect(botoes).toContain("Voltar");
    expect(botoes).toContain("Colar adesivo");
    expect(botoes).not.toContain("Excluir adesivo");
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    expect(dialogo()).toBeNull();   // nada escrito: fecha direto
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 400, 200);
    digitar(dialogo()!.querySelector("textarea")!, "Rascunho");
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    expect(alerta()!.textContent).toContain("Descartar alterações?");
    act(() => { botaoDe(alerta()!, "Descartar")!.click(); });
    await esperar();
    expect(dialogo()).toBeNull();
    expect(m.salvar).not.toHaveBeenCalled();
  });

  it("Salvar com sucesso fecha sem perguntar nada (as alterações foram gravadas)", async () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    digitar(dialogo()!.querySelector("textarea")!, "Gravado");
    act(() => { botaoDe(dialogo()!, "Salvar")!.click(); });
    await esperar();
    expect(m.salvar).toHaveBeenCalledTimes(1);
    expect(dialogo()).toBeNull();
    expect(alerta()).toBeNull();
  });
});

describe("Mural — adesivos: o tamanho e a alça de esticar (Task 12R)", () => {
  // o adesivo COM tamanho guardado: 200 × 150 (a nota na tela, a 100%, mede o mesmo)
  const AD_GRANDE: MuralAdesivo = { ...AD1, largura: 200, altura: 150 };
  const alca = (id = "a1") => container!.querySelector(`[data-mural-adesivo="${id}"] [data-mural-pega="adesivo-alca"]`) as HTMLElement | null;
  const medida = (id: string, w: number, h: number) => lay.rects.set(nota(id)!, { left: 120, top: 80, width: w, height: h });
  const px = (id = "a1") => ({ largura: nota(id)!.style.width, altura: nota(id)!.style.height });
  const AD_GRANDE_OUTRO: MuralAdesivo = { ...AD2, id: "a9", x: 900, y: 300, largura: 300, altura: 200 };

  it("a nota sem tamanho guardado tem o tamanho padrão FIXO (176 × 104 px, a mesma medida que a conta de sobreposição usa); o texto, qualquer que seja, não muda o retângulo e rola por dentro (overflow-y-auto)", () => {
    montar({ adesivos: [AD1, { ...AD2, texto: "um\ndois\ntrês\nquatro\ncinco\nseis\nsete" }] });
    expect(px("a1")).toEqual({ largura: "176px", altura: "104px" });
    expect(px("a2")).toEqual({ largura: "176px", altura: "104px" });   // o texto longo não cresce a nota
    expect(nota("a1")!.className).not.toContain("w-44");
    const texto = nota("a1")!.querySelector("[data-mural-rolavel]") as HTMLElement;
    expect(texto.textContent).toBe("Revisar a cartela de cores");
    expect(texto.className).toContain("overflow-y-auto");
    expect(texto.className).toContain("min-h-0");
  });

  it("editar o TEXTO nunca muda o retângulo: a leitura nova com o texto mais longo mantém 176 × 104 (e o tamanho guardado, quando há, também)", () => {
    montar({ adesivos: [AD1, AD_GRANDE_OUTRO] });
    redesenhar({ adesivos: [{ ...AD1, texto: "x".repeat(400), rev: 2 }, { ...AD_GRANDE_OUTRO, texto: "y".repeat(400), rev: 2 }] });
    expect(px("a1")).toEqual({ largura: "176px", altura: "104px" });
    expect(px("a9")).toEqual({ largura: "300px", altura: "200px" });
  });

  it("a nota COM tamanho guardado usa a largura e a altura dele (em px do quadro, sem w-44) e o texto que não cabe rola dentro", () => {
    montar({ adesivos: [AD_GRANDE] });
    expect(px()).toEqual({ largura: "200px", altura: "150px" });
    expect(nota("a1")!.className).not.toContain("w-44");
    const texto = nota("a1")!.querySelector("[data-mural-rolavel]") as HTMLElement;
    expect(texto.className).toContain("overflow-y-auto");
    expect(texto.className).toContain("min-h-0");   // o texto encolhe com o papel: quem rola é ele, o papel não cresce
  });

  it("a alça fica DENTRO do elemento que não gira (data-mural-adesivo), no canto de baixo à direita, só para quem pode mexer: o autor e o administrador", () => {
    montar();   // u1 = autor do a1; o a2 é do u2
    expect(alca("a1")).not.toBeNull();
    expect(nota("a1")!.contains(alca("a1"))).toBe(true);
    expect(alca("a1")!.style.bottom).not.toBe("");   // ancorada pelo canto de baixo e da direita (a posição é do estilo: sai um pouco da borda)
    expect(alca("a1")!.style.right).not.toBe("");
    expect(alca("a2")).toBeNull();                 // o editor que não é o autor não vê a alça
    act(() => { root!.unmount(); }); container!.remove();
    m.auth.isTenantAdmin = true;
    montar();
    expect(alca("a1")).not.toBeNull();
    expect(alca("a2")).not.toBeNull();             // o administrador estica todos
  });

  it("I1 (revisão): a alça NÃO leva classe z-* (a de uma nota antiga não pode pintar acima das notas mais novas) e cada nota é um contexto de empilhamento próprio (isolate): a alça só fica acima do conteúdo da PRÓPRIA nota", () => {
    m.auth.isTenantAdmin = true;   // o administrador tem a alça em todas as notas
    montar();
    for (const id of ["a1", "a2"]) {
      expect(alca(id), id).not.toBeNull();
      expect(alca(id)!.className, id).not.toMatch(/(^|\s)(\S+:)*-?z-/);                          // nem `z-10`, nem `md:z-10`
      expect(nota(id)!.className.split(/\s+/), id).toContain("isolate");                        // a pilha da alça fica presa dentro da nota
      for (const filho of Array.from(nota(id)!.querySelectorAll("*"))) {
        expect(String(filho.getAttribute("class") ?? ""), id).not.toMatch(/(^|\s)(\S+:)*-?z-/);   // nada dentro da nota cria pilha por z-index
      }
    }
    act(() => { root!.unmount(); }); container!.remove();
    m.auth.isTenantAdmin = false;
    montar();   // o isolate vale também para a nota de quem só lê (a1 é do autor; a2 é só leitura)
    expect(nota("a2")!.className.split(/\s+/)).toContain("isolate");
  });

  it("o alvo da alça é ≥ 44 px NA TELA no toque (20 px com o mouse) em qualquer zoom: a área é 44 px dividido pelo zoom (--mural-zoom), SEM teto pelo tamanho da nota e sai para FORA do canto; o hook mantém a variável em dia", () => {
    m.pref[CHAVE] = ["0.5", "0", "0"];
    montar();
    expect(conteudo().style.getPropertyValue("--mural-zoom")).toBe("0.5");
    const a = alca("a1")!;
    // 44 px de toque e 20 px de mouse (variáveis CSS na classe); o lado, a saída pela borda e nenhum teto (`min(`) no estilo
    expect(a.className).toMatch(/any-pointer-coarse:\[--alca:44px\]/);
    expect(a.className).toMatch(/\[--alca:20px\]/);
    expect(a.style.width).toBe("calc(var(--alca) / var(--mural-zoom, 1))");
    expect(a.style.height).toBe("calc(var(--alca) / var(--mural-zoom, 1))");
    expect(a.style.right).toBe("calc(var(--alca-fora) / var(--mural-zoom, 1) * -1)");
    expect(a.style.bottom).toBe("calc(var(--alca-fora) / var(--mural-zoom, 1) * -1)");
    expect(`${a.className} ${a.getAttribute("style")}`).not.toMatch(/min\(/);
    expect(a.className).toMatch(/\[--alca-fora:29px\]/);   // 44 − 29 = 15 px da área cobrem a nota; o resto passa da borda (com o mouse: 20 − 6 = 14)
    act(() => { botao("Aproximar")!.click(); });
    expect(conteudo().style.getPropertyValue("--mural-zoom")).toBe(String(vista().zoom));
  });

  it("puxar a alça muda largura E altura juntas, com o quadro PARADO: o tamanho aparece na hora na nota; nada é gravado até soltar; sem sombra", () => {
    montar({ adesivos: [AD_GRANDE] });
    medida("a1", 200, 150);
    ponteiro(alca()!, "pointerdown", 320, 230);
    ponteiro(alca()!, "pointermove", 322, 232);   // abaixo do limiar: ainda é clique
    expect(px()).toEqual({ largura: "200px", altura: "150px" });
    ponteiro(alca()!, "pointermove", 340, 250);
    ponteiro(alca()!, "pointermove", 360, 270);
    expect(px()).toEqual({ largura: "240px", altura: "190px" });
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(sombra().children.length).toBe(0);
    expect(m.redimensionar).not.toHaveBeenCalled();
    ponteiro(alca()!, "pointerup", 360, 270);
    expect(m.redimensionar).toHaveBeenCalledTimes(1);   // UMA gravação, ao soltar
    expect(m.redimensionar).toHaveBeenCalledWith({ adesivo: AD_GRANDE, largura: 240, altura: 190 });
    expect(m.salvar).not.toHaveBeenCalled();             // não é mover
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
  });

  it("o adesivo sem tamanho guardado parte do tamanho que se VÊ (o padrão: 176 × 104, medido na tela) e passa a ter tamanho", () => {
    montar();
    medida("a1", 176, 104);
    ponteiro(alca()!, "pointerdown", 296, 184);
    ponteiro(alca()!, "pointermove", 316, 204);
    ponteiro(alca()!, "pointerup", 316, 204);
    expect(m.redimensionar).toHaveBeenCalledWith({ adesivo: AD1, largura: 196, altura: 124 });
  });

  it("com o zoom de 50% o delta é dividido pelo zoom: 20 px na tela são 40 px do quadro (e a partida é a medida da tela dividida pelo zoom)", () => {
    m.pref[CHAVE] = ["0.5", "0", "0"];
    montar({ adesivos: [AD_GRANDE] });
    medida("a1", 100, 75);   // 200 × 150 do quadro, a 50%
    ponteiro(alca()!, "pointerdown", 160, 120);
    ponteiro(alca()!, "pointermove", 166, 126);
    ponteiro(alca()!, "pointermove", 180, 140);
    expect(px()).toEqual({ largura: "240px", altura: "190px" });
    ponteiro(alca()!, "pointerup", 180, 140);
    expect(m.redimensionar).toHaveBeenCalledWith({ adesivo: AD_GRANDE, largura: 240, altura: 190 });
  });

  it("os limites valem no cliente: largura de 128 a 480 e altura de 96 a 480", () => {
    montar({ adesivos: [AD_GRANDE] });
    medida("a1", 200, 150);
    ponteiro(alca()!, "pointerdown", 320, 230);
    ponteiro(alca()!, "pointermove", 100, 100);
    expect(px()).toEqual({ largura: "128px", altura: "96px" });
    ponteiro(alca()!, "pointermove", 990, 590);
    expect(px()).toEqual({ largura: "480px", altura: "480px" });
    ponteiro(alca()!, "pointerup", 990, 590);
    expect(m.redimensionar).toHaveBeenCalledWith({ adesivo: AD_GRANDE, largura: 480, altura: 480 });
  });

  it("o clique que termina o esticar é engolido (não abre o diálogo); clicar na alça sem puxar também não abre nem grava", () => {
    montar({ adesivos: [AD_GRANDE] });
    medida("a1", 200, 150);
    ponteiro(alca()!, "pointerdown", 320, 230);
    ponteiro(alca()!, "pointermove", 360, 270);
    ponteiro(alca()!, "pointerup", 360, 270);
    clicar(alca()!, 360, 270);
    expect(dialogo()).toBeNull();
    ponteiro(alca()!, "pointerdown", 320, 230);
    ponteiro(alca()!, "pointerup", 320, 230);
    clicar(alca()!, 320, 230);
    expect(dialogo()).toBeNull();
    expect(m.redimensionar).toHaveBeenCalledTimes(1);   // só a esticada de antes
    clicar(nota("a1")!, 150, 100);                       // o clique na nota (fora da alça) continua abrindo o diálogo
    expect(dialogo()!.textContent).toContain("Editar adesivo");
  });

  it("soltar no mesmo tamanho não grava e devolve a nota ao que estava (o padrão 176 × 104 que o React escreveu: nada do gesto sobra no elemento)", () => {
    montar();
    medida("a1", 176, 104);
    ponteiro(alca()!, "pointerdown", 296, 184);
    ponteiro(alca()!, "pointermove", 336, 224);
    expect(px().largura).toBe("216px");
    ponteiro(alca()!, "pointermove", 296, 184);
    ponteiro(alca()!, "pointerup", 296, 184);
    expect(m.redimensionar).not.toHaveBeenCalled();
    expect(px()).toEqual({ largura: "176px", altura: "104px" });
  });

  it("Escape durante o esticar cancela: nada é gravado e a nota volta ao tamanho de antes", () => {
    montar({ adesivos: [AD_GRANDE] });
    medida("a1", 200, 150);
    ponteiro(alca()!, "pointerdown", 320, 230);
    ponteiro(alca()!, "pointermove", 380, 290);
    expect(px().largura).toBe("260px");
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(px()).toEqual({ largura: "200px", altura: "150px" });
    ponteiro(alca()!, "pointerup", 380, 290);
    expect(m.redimensionar).not.toHaveBeenCalled();
  });

  it("abaixo de 35% de zoom a alça não pega: puxar move o quadro", () => {
    m.pref[CHAVE] = ["0.3", "0", "0"];
    montar({ adesivos: [AD_GRANDE] });
    medida("a1", 60, 45);
    ponteiro(alca()!, "pointerdown", 100, 80);
    ponteiro(alca()!, "pointermove", 160, 110);
    expect(vista()).toEqual({ zoom: 0.3, x: 60, y: 30 });
    ponteiro(alca()!, "pointerup", 160, 110);
    expect(m.redimensionar).not.toHaveBeenCalled();
    expect(px()).toEqual({ largura: "200px", altura: "150px" });
  });

  it("no TOQUE é segurar e puxar: o dedo que anda antes de 300 ms arrasta o quadro; o que segura parado estica", () => {
    vi.useFakeTimers();
    montar({ adesivos: [AD_GRANDE] });
    medida("a1", 200, 150);
    const toque = { pointerType: "touch" };
    ponteiro(alca()!, "pointerdown", 320, 230, toque);
    ponteiro(alca()!, "pointermove", 340, 250, toque);   // andou 28 px antes de segurar: é o quadro
    expect(vista()).toEqual({ zoom: 1, x: 20, y: 20 });
    expect(px()).toEqual({ largura: "200px", altura: "150px" });
    ponteiro(alca()!, "pointerup", 340, 250, toque);
    ponteiro(alca()!, "pointerdown", 320, 230, toque);
    act(() => { vi.advanceTimersByTime(300); });
    ponteiro(alca()!, "pointermove", 350, 260, toque);
    expect(px()).toEqual({ largura: "230px", altura: "180px" });
    ponteiro(alca()!, "pointerup", 350, 260, toque);
    expect(m.redimensionar).toHaveBeenCalledTimes(1);
    expect(m.redimensionar).toHaveBeenCalledWith({ adesivo: AD_GRANDE, largura: 230, altura: 180 });
  });

  it("depois de gravar, a nota guarda o tamanho novo na tela (o servidor já respondeu): nada pisca de volta ao tamanho de antes", async () => {
    montar({ adesivos: [AD_GRANDE] });
    medida("a1", 200, 150);
    ponteiro(alca()!, "pointerdown", 320, 230);
    ponteiro(alca()!, "pointermove", 360, 270);
    ponteiro(alca()!, "pointerup", 360, 270);
    await esperar();
    expect(px()).toEqual({ largura: "240px", altura: "190px" });
    expect(m.toast.error).not.toHaveBeenCalled();
    // a releitura traz o adesivo com o tamanho novo e a versão nova: continua igual
    redesenhar({ adesivos: [{ ...AD_GRANDE, largura: 240, altura: 190, rev: 2 }, AD2] });
    expect(px()).toEqual({ largura: "240px", altura: "190px" });
  });

  it("conflito de versão (P0409): avisa em PT e a nota volta ao tamanho que o servidor tem (a releitura é da gravação); a próxima esticada manda a versão nova", async () => {
    const erro = Object.assign(new Error("conflito_versao: mural_adesivo"), { code: "P0409" });
    m.redimensionar.mockRejectedValueOnce(erro);
    montar({ adesivos: [AD_GRANDE] });
    medida("a1", 200, 150);
    ponteiro(alca()!, "pointerdown", 320, 230);
    ponteiro(alca()!, "pointermove", 360, 270);
    ponteiro(alca()!, "pointerup", 360, 270);
    await esperar();
    expect(m.toast.error).toHaveBeenCalledWith(mensagemErro(erro, "x"), { id: "mural-adesivo-erro" });
    expect(String(m.toast.error.mock.calls[0][0])).toMatch(/Outra pessoa salvou/);
    expect(px()).toEqual({ largura: "200px", altura: "150px" });
    redesenhar({ adesivos: [{ ...AD_GRANDE, largura: 300, altura: 220, rev: 2 }, AD2] });   // o que a outra pessoa deixou
    expect(px()).toEqual({ largura: "300px", altura: "220px" });
    medida("a1", 300, 220);
    ponteiro(alca()!, "pointerdown", 420, 300);
    ponteiro(alca()!, "pointermove", 440, 320);
    ponteiro(alca()!, "pointerup", 440, 320);
    expect(m.redimensionar).toHaveBeenLastCalledWith({ adesivo: expect.objectContaining({ id: "a1", rev: 2 }), largura: 320, altura: 240 });
  });

  it("outra recusa (tamanho fora do limite, sem permissão) também vira aviso em PT e devolve a nota", async () => {
    m.redimensionar.mockRejectedValueOnce(Object.assign(new Error("mural_sem_permissao_autor"), { code: "42501" }));
    montar({ adesivos: [AD_GRANDE] });
    medida("a1", 200, 150);
    ponteiro(alca()!, "pointerdown", 320, 230);
    ponteiro(alca()!, "pointermove", 360, 270);
    ponteiro(alca()!, "pointerup", 360, 270);
    await esperar();
    expect(m.toast.error).toHaveBeenCalledWith("Só quem criou (ou quem administra a loja) pode fazer isso.", { id: "mural-adesivo-erro" });
    expect(px()).toEqual({ largura: "200px", altura: "150px" });
  });

  it("mover o adesivo (pela nota) continua funcionando e NÃO mexe no tamanho", () => {
    montar({ adesivos: [AD_GRANDE] });
    cantoDaNota("a1", 120, 80);
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointermove", 135, 95);
    ponteiro(nota("a1")!, "pointermove", 230, 190);
    ponteiro(nota("a1")!, "pointerup", 230, 190);
    expect(m.salvar).toHaveBeenCalledTimes(1);
    expect(m.redimensionar).not.toHaveBeenCalled();
    expect(px()).toEqual({ largura: "200px", altura: "150px" });
  });

  it("a roda do mouse sobre um texto que ROLA rola o texto (não anda o quadro); sem o que rolar naquele sentido, a roda anda o quadro; Ctrl + roda segue sendo zoom", () => {
    montar({ adesivos: [AD_GRANDE] });
    const texto = nota("a1")!.querySelector("[data-mural-rolavel]") as HTMLElement;
    Object.defineProperty(texto, "scrollHeight", { configurable: true, value: 400 });
    Object.defineProperty(texto, "clientHeight", { configurable: true, value: 100 });
    texto.scrollTop = 0;
    // o WheelEvent do happy-dom não tem clientX/clientY nem ctrlKey: põe na instância (como `mural-vista.test.ts`)
    const roda = (init: { deltaY: number; ctrlKey?: boolean }) => {
      const e = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: init.deltaY });
      Object.defineProperties(e, { clientX: { value: 400 }, clientY: { value: 200 }, ctrlKey: { value: !!init.ctrlKey }, metaKey: { value: false }, shiftKey: { value: false } });
      act(() => { texto.dispatchEvent(e); });
      return e;
    };
    const descendo = roda({ deltaY: 60 });
    expect(descendo.defaultPrevented).toBe(false);          // o navegador rola o texto
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });       // e o quadro fica
    const subindo = roda({ deltaY: -60 });                   // já no topo: não há para onde rolar para cima
    expect(subindo.defaultPrevented).toBe(true);
    expect(vista().y).toBe(60);                              // o quadro anda
    texto.scrollTop = 300;                                   // no fim do texto: descer não rola mais
    const fim = roda({ deltaY: 60 });
    expect(fim.defaultPrevented).toBe(true);
    const zoom = roda({ deltaY: -100, ctrlKey: true });
    expect(zoom.defaultPrevented).toBe(true);
    expect(vista().zoom).toBeGreaterThan(1);
  });
});

describe("Mural — adesivos: quem não pode editar a nota a abre SÓ PARA LER (revisão da Task 12R, I2)", () => {
  const botoesDoRodape = () => Array.from(dialogo()!.querySelectorAll("button")).map((b) => b.textContent?.trim()).filter((t) => t !== "Close");
  const papel = () => dialogo()!.querySelector("[data-mural-adesivo-papel]") as HTMLElement;
  const esc = () => act(() => { dialogo()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
  const TEXTO_LONGO = Array.from({ length: 60 }, (_, i) => `Linha ${i + 1} da anotação`).join("\n");

  it("o editor que NÃO é o autor clica na nota de outra pessoa: abre só leitura — título = o nome de quem criou, o texto inteiro e a cor; nenhum campo; rodapé só com Voltar (sem Excluir nem Salvar)", () => {
    montar();   // u1 edita o Planejamento e é autor do a1; o a2 é do u2
    clicar(nota("a2")!, 50, 480);
    const d = dialogo()!;
    expect(d.querySelector("h2")!.textContent).toBe("João Lima");
    expect(d.hasAttribute("data-mural-adesivo-leitura")).toBe(true);
    expect(papel().textContent).toBe("Falta o croqui da calça");
    expect(papel().getAttribute("data-cor")).toBe("rosa");
    expect(d.textContent).toContain("Rosa");
    expect(d.textContent).not.toContain("Editar adesivo");
    // nada editável: nem campo de texto, nem as cores como botões de escolha
    expect(d.querySelectorAll("textarea, input, select, [contenteditable], [role=radio], [role=radiogroup]").length).toBe(0);
    expect(botoesDoRodape()).toEqual(["Voltar"]);
    expect(botaoDe(d, "Excluir adesivo")).toBeUndefined();
    expect(botaoDe(d, "Salvar")).toBeUndefined();
    expect(m.salvar).not.toHaveBeenCalled();
    expect(m.excluir).not.toHaveBeenCalled();
  });

  it("quem só lê (a página sem permissão de editar) abre a nota do mesmo jeito, com o nome de quem criou; o texto longo aparece INTEIRO e rola dentro da janela", () => {
    montar({ leitor: true, adesivos: [{ ...AD1, texto: TEXTO_LONGO }] });
    clicar(nota("a1")!, 130, 90);
    expect(dialogo()!.querySelector("h2")!.textContent).toBe("Maria Souza");
    expect(papel().textContent).toBe(TEXTO_LONGO);   // sem corte: as 60 linhas
    expect(papel().className).toContain("overflow-y-auto");
    expect(papel().className).toMatch(/\bmax-h-/);   // a altura é limitada e o resto rola
    expect(papel().className).not.toMatch(/line-clamp|truncate/);
    expect(papel().getAttribute("tabindex")).toBe("0");   // rola também pelo teclado
    expect(botoesDoRodape()).toEqual(["Voltar"]);
  });

  it("com a página inteira travada em 'somente leitura' (ReadOnlyScope) o Voltar continua vivo: a janela só lê, então não herda a trava dos botões", () => {
    montar({ leitor: true, travado: true });
    clicar(nota("a1")!, 130, 90);
    const voltar = botaoDe(dialogo()!, "Voltar")!;
    expect(voltar.closest("fieldset[disabled]")).toBeNull();
    act(() => { voltar.click(); });
    expect(dialogo()).toBeNull();
  });

  it("fechar não pergunta nada: Voltar, Esc e o × fecham direto (não há 'Descartar alterações?')", () => {
    montar({ leitor: true });
    const alerta = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
    clicar(nota("a1")!, 130, 90);
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    expect(dialogo()).toBeNull();
    expect(alerta()).toBeNull();
    clicar(nota("a1")!, 130, 90);
    esc();
    expect(dialogo()).toBeNull();
    expect(alerta()).toBeNull();
    clicar(nota("a1")!, 130, 90);
    act(() => { (Array.from(dialogo()!.querySelectorAll("button")).find((b) => b.textContent === "Close") as HTMLButtonElement).click(); });
    expect(dialogo()).toBeNull();
    expect(alerta()).toBeNull();
  });

  it("quem PODE editar (o autor, e o administrador em qualquer nota) continua abrindo a janela de EDITAR, com campo, cores, Excluir e Salvar", () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(false);
    expect(dialogo()!.textContent).toContain("Editar adesivo");
    expect(dialogo()!.querySelector("textarea")).not.toBeNull();
    expect(botoesDoRodape()).toEqual(expect.arrayContaining(["Voltar", "Excluir adesivo", "Salvar"]));
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    act(() => { root!.unmount(); }); container!.remove();
    m.auth.isTenantAdmin = true;
    montar();
    clicar(nota("a2")!, 50, 480);
    expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(false);
    expect(dialogo()!.querySelector("textarea")!.value).toBe("Falta o croqui da calça");
  });

  it("o teclado abre a nota só para ler (Enter e Espaço) e a nota é um botão que entra na ordem do Tab", () => {
    montar();
    const n = nota("a2")!;
    expect(n.getAttribute("role")).toBe("button");
    expect(n.getAttribute("tabindex")).toBe("0");
    act(() => { n.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
    expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(true);
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    act(() => { n.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true })); });
    expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(true);
  });

  it("o clique que TERMINA um arrasto da vista sobre a nota não abre nada (mesma regra do fim de arrasto); o toque sem arrasto abre", () => {
    montar({ leitor: true });
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointermove", 190, 120);   // arrastou a VISTA (a nota não pega)
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 30 });
    ponteiro(nota("a1")!, "pointerup", 190, 120);
    clicar(nota("a1")!, 190, 120);                    // o clique que o navegador manda ao soltar
    expect(dialogo()).toBeNull();
    ponteiro(nota("a1")!, "pointerdown", 190, 120);
    ponteiro(nota("a1")!, "pointerup", 190, 120);
    clicar(nota("a1")!, 190, 120);
    expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(true);
  });

  it("o mesmo vale para o editor sobre a nota de outra pessoa: arrastar a vista por cima dela não abre a leitura", () => {
    montar();   // o a2 é do u2
    ponteiro(nota("a2")!, "pointerdown", 50, 480);
    ponteiro(nota("a2")!, "pointermove", 110, 500);
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 20 });
    ponteiro(nota("a2")!, "pointerup", 110, 500);
    clicar(nota("a2")!, 110, 500);
    expect(dialogo()).toBeNull();
    expect(m.salvar).not.toHaveBeenCalled();
  });

  it("a leitura mostra o adesivo de AGORA (outra pessoa mudou o texto: aparece) e fecha se ele for excluído", () => {
    montar();
    clicar(nota("a2")!, 50, 480);
    expect(papel().textContent).toBe("Falta o croqui da calça");
    redesenhar({ adesivos: [AD1, { ...AD2, texto: "Croqui da calça entregue", rev: 4 }] });
    expect(papel().textContent).toBe("Croqui da calça entregue");
    redesenhar({ adesivos: [AD1] });
    expect(dialogo()).toBeNull();
  });

  it("com a ferramenta Adesivo ligada, clicar numa nota que a pessoa não edita continua colando (a leitura não rouba o clique da ferramenta)", () => {
    montar();
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(nota("a2")!, 50, 480);
    expect(dialogo()!.textContent).toContain("Novo adesivo");
    expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(false);
  });
});

describe("Mural — adesivos e peças convivem", () => {
  it("soltar uma PEÇA sobre um adesivo acha o lançamento que está por baixo dele (o adesivo não é destino nem esconde o destino)", () => {
    montar();
    const cabecalho = bloco(1).querySelector("header") as HTMLElement;
    sob.el = nota("a1");               // o ponteiro está sobre o adesivo…
    sob.pilha = [nota("a1")!, cabecalho];   // …e por baixo dele está o cabeçalho do lançamento 2
    ponteiro(peca("k1"), "pointerdown", 100, 100);
    ponteiro(peca("k1"), "pointermove", 160, 130);
    ponteiro(peca("k1"), "pointermove", 600, 130);
    expect(bloco(1).getAttribute("data-mural-destino")).toBe("true");
    ponteiro(peca("k1"), "pointerup", 600, 130);
    expect(pecas.aoSoltar).toHaveBeenCalledWith("k1", BLOCOS[1].chave);
  });

  it("com a ferramenta desligada, clicar numa peça abre a peça (o adesivo não rouba o clique)", () => {
    montar();
    clicar(peca("k1"), 100, 100);
    expect(aberturas).toEqual(["k1"]);
    expect(dialogo()).toBeNull();
  });

  it("arrastar a peça continua não mexendo nos adesivos (nenhuma nota é redesenhada nem apagada)", () => {
    montar();
    sob.el = bloco(1).querySelector("header");
    ponteiro(peca("k1"), "pointerdown", 100, 100);
    ponteiro(peca("k1"), "pointermove", 160, 130);
    expect(nota("a1")!.getAttribute("data-mural-arrastando")).toBeNull();
    ponteiro(peca("k1"), "pointerup", 160, 130);
    expect(m.salvar).not.toHaveBeenCalled();
  });
});

describe("Mural — adesivos: RECOLHER, só para quem recolheu (Task 12R2)", () => {
  /** O botão "Recolher" da nota (irmão dela, no mesmo invólucro). */
  const recolher = (id: string) => nota(id)!.parentElement!.querySelector('[aria-label="Recolher"]') as HTMLButtonElement | null;
  const recolhido = (id: string) => nota(id)?.getAttribute("data-mural-recolhido") === "true";
  /** O que a tela mandou gravar na preferência dos recolhidos (a última lista) e quantas vezes. */
  const gravadosDoMural = () => m.gravacoes.filter((g) => g.scope === "mural");
  const ultimaLista = () => gravadosDoMural().at(-1)?.valor;
  const tecla = (el: Element, key: string) => act(() => { el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
  const nadaDoServidor = () => { expect(m.salvar).not.toHaveBeenCalled(); expect(m.excluir).not.toHaveBeenCalled(); expect(m.redimensionar).not.toHaveBeenCalled(); };
  const AD_GRANDE: MuralAdesivo = { ...AD1, largura: 220, altura: 130 };
  const NOME_LONGO = "Maria Aparecida de Souza Albuquerque Montenegro";
  const px = (id = "a1") => ({ largura: nota(id)!.style.width, altura: nota(id)!.style.height });

  it("todo adesivo aberto tem o botão Recolher (ícone, aria-label e title), irmão da nota e não dentro dela; para o editor, o leitor e a página travada", () => {
    for (const o of [{}, { leitor: true }, { leitor: true, travado: true }] as Opcoes[]) {
      montar(o);
      for (const id of ["a1", "a2"]) {
        const b = recolher(id)!;
        expect(b, `${id} ${JSON.stringify(o)}`).not.toBeNull();
        expect(b.tagName).toBe("BUTTON");
        expect(b.getAttribute("type")).toBe("button");
        expect(b.getAttribute("title")).toBe("Recolher (só para você)");
        expect(b.textContent).toBe("");                         // só ícone
        expect(b.querySelector("svg")).not.toBeNull();
        expect(b.disabled).toBe(false);
        expect(b.closest("[data-mural-adesivo]")).toBeNull();   // não é um botão dentro do botão da nota
        expect(b.hasAttribute("data-mural-pega")).toBe(false);  // apertá-lo nunca é pegar o adesivo
        expect(nota(id)!.querySelector("button")).toBeNull();
        expect(nota(id)!.nextElementSibling).toBe(b);
        expect(b.className).not.toMatch(/(^|\s)z-/);            // sem z-*: o botão de uma nota antiga fica abaixo das mais novas (I1)
      }
      act(() => { root!.unmount(); }); container!.remove(); document.body.innerHTML = "";
    }
  });

  it("o nome continua sendo a 1ª coisa do texto da nota, sem a palavra 'Adesivo' em lugar nenhum (o botão é só ícone)", () => {
    montar();
    expect(nota("a1")!.textContent!.startsWith("Maria Souza")).toBe(true);
    expect(nota("a1")!.parentElement!.textContent).not.toMatch(/adesivo/i);
    expect(nota("a1")!.parentElement!.innerHTML).not.toMatch(/title="[^"]*adesivo/i);
  });

  it("quem SÓ LÊ (página travada) clica em Recolher: a nota vira etiqueta, a preferência dela é gravada (mural › adesivos › recolhidos), nenhuma janela abre e nada vai ao servidor", () => {
    montar({ leitor: true, travado: true });
    const outra = nota("a2");
    clicar(recolher("a1")!, 130, 90);
    expect(recolhido("a1")).toBe(true);
    expect(recolhido("a2")).toBe(false);
    expect(gravadosDoMural()).toEqual([{ scope: "mural", screen: "adesivos", key: "recolhidos", valor: ["a1"] }]);
    expect(dialogo()).toBeNull();
    nadaDoServidor();
    expect(nota("a2")).toBe(outra);   // a outra nota nem foi refeita
  });

  it("o editor recolhe o PRÓPRIO adesivo e o de outra pessoa: o clique no botão nunca abre a janela de editar nem a de ler", () => {
    montar();
    clicar(recolher("a1")!);
    clicar(recolher("a2")!);
    expect(dialogo()).toBeNull();
    expect(ultimaLista()).toEqual(["a1", "a2"]);
    expect(recolhido("a1") && recolhido("a2")).toBe(true);
    nadaDoServidor();
  });

  it("o Enter e o Espaço no botão recolhem (e NÃO abrem a janela); o botão é focável e entra no Tab logo depois da nota", () => {
    montar();
    const b = recolher("a1")!;
    expect(b.tabIndex).toBe(0);
    tecla(b, "Enter");
    expect(dialogo()).toBeNull();
    act(() => { b.click(); });   // o Enter/Espaço de um <button> vira clique no navegador
    expect(ultimaLista()).toEqual(["a1"]);
  });

  it("a etiqueta recolhida: só o nome de quem criou (sem texto, sem alça, sem botão Recolher), na MESMA posição, com a cor do adesivo e title 'nome — clique para abrir'", () => {
    m.pref.recolhidos = ["a1", "a2"];
    montar({ adesivos: [AD_GRANDE, AD2] });
    const e = nota("a1")!;
    expect(e.getAttribute("data-mural-recolhido")).toBe("true");
    expect(e.textContent).toBe("Maria Souza");
    expect(e.getAttribute("title")).toBe("Maria Souza — clique para abrir");
    expect(e.getAttribute("role")).toBe("button");
    expect(e.getAttribute("tabindex")).toBe("0");
    expect(e.getAttribute("aria-expanded")).toBe("false");
    expect(e.querySelector("[data-mural-rolavel]")).toBeNull();
    expect(container!.querySelectorAll('[data-mural-pega="adesivo-alca"]').length).toBe(0);
    expect(container!.querySelectorAll('[aria-label="Recolher"]').length).toBe(0);
    expect(e.getAttribute("style") ?? "").toBe("");                       // nada do tamanho gravado (220 × 130) sobra na etiqueta
    expect((e.firstElementChild as HTMLElement).getAttribute("style")).toContain("--mural-adesivo-amarelo");
    expect(nota("a2")!.firstElementChild!.getAttribute("style")).toContain("--mural-adesivo-rosa");
    expect(posicao("a1")).toEqual({ x: "120px", y: "80px" });             // o mesmo canto do adesivo aberto
    expect(posicao("a2")).toEqual({ x: "40px", y: "470px" });
    expect(e.textContent).not.toMatch(/adesivo/i);
    expect(e.getAttribute("title")).not.toMatch(/adesivo/i);
  });

  it("o nome comprido é truncado com reticências (a etiqueta nunca passa da largura padrão da nota)", () => {
    m.pref.recolhidos = ["a1"];
    montar({ adesivos: [{ ...AD1, autorNome: NOME_LONGO }, AD2] });
    const e = nota("a1")!;
    expect(e.textContent).toBe(NOME_LONGO);                                // o texto inteiro fica no DOM; quem corta é o CSS
    expect(e.className).toContain("max-w-44");
    expect((e.firstElementChild as HTMLElement).className).toContain("truncate");
    expect(e.getAttribute("title")).toBe(`${NOME_LONGO} — clique para abrir`);
  });

  it("adesivo sem autor: a etiqueta diz 'Sem nome'", () => {
    m.pref.recolhidos = ["a1"];
    montar({ adesivos: [{ ...AD1, autorNome: null }, AD2] });
    expect(nota("a1")!.textContent).toBe("Sem nome");
  });

  it("o adesivo que a pessoa NÃO recolheu segue aberto (com texto, alça e botão), e o que outra pessoa recolheu não muda a vista desta", () => {
    m.pref.recolhidos = ["a1"];
    montar();
    expect(recolhido("a1")).toBe(true);
    expect(recolhido("a2")).toBe(false);
    expect(nota("a2")!.textContent).toContain("Falta o croqui da calça");
    expect(recolher("a2")).not.toBeNull();
    act(() => { root!.unmount(); }); container!.remove(); document.body.innerHTML = "";
    delete m.pref.recolhidos;   // outra pessoa: a lista dela é vazia
    montar();
    expect(recolhido("a1")).toBe(false);
    expect(nota("a1")!.textContent).toContain("Revisar a cartela de cores");
  });

  it("um clique na etiqueta ABRE de novo (volta ao tamanho gravado, com texto, alça e botão); grava a lista sem o id; não abre janela nem grava o adesivo", () => {
    m.pref.recolhidos = ["a1", "a2"];
    montar({ adesivos: [AD_GRANDE, AD2] });
    clicar(nota("a1")!, 130, 90);
    expect(dialogo()).toBeNull();
    expect(ultimaLista()).toEqual(["a2"]);
    expect(recolhido("a1")).toBe(false);
    expect(nota("a1")!.textContent).toContain("Revisar a cartela de cores");
    expect(px("a1")).toEqual({ largura: "220px", altura: "130px" });      // o tamanho gravado voltou, sem ninguém mexer nele
    expect(container!.querySelector('[data-mural-adesivo="a1"] [data-mural-pega="adesivo-alca"]')).not.toBeNull();
    expect(recolher("a1")).not.toBeNull();
    expect(recolhido("a2")).toBe(true);
    nadaDoServidor();
  });

  it("o teclado abre a etiqueta (Enter e Espaço) e o foco vai para a nota nova; recolher pelo botão leva o foco para a etiqueta (o botão sai da tela)", () => {
    montar();
    act(() => { recolher("a1")!.focus(); });
    act(() => { recolher("a1")!.click(); });
    expect(recolhido("a1")).toBe(true);
    expect(document.activeElement).toBe(nota("a1"));
    tecla(nota("a1")!, "Enter");
    expect(recolhido("a1")).toBe(false);
    expect(document.activeElement).toBe(nota("a1"));
    expect(dialogo()).toBeNull();
    act(() => { recolher("a1")!.click(); });
    tecla(nota("a1")!, " ");
    expect(recolhido("a1")).toBe(false);
    expect(ultimaLista()).toEqual([]);
    expect(dialogo()).toBeNull();
  });

  it("depois de abrir de novo, o clique na nota ABERTA segue a regra de sempre: o autor abre 'Editar adesivo' e quem não pode mexer abre só para ler", () => {
    m.pref.recolhidos = ["a1", "a2"];
    montar();
    clicar(nota("a1")!); clicar(nota("a2")!);
    expect(dialogo()).toBeNull();
    clicar(nota("a1")!, 130, 90);
    expect(dialogo()!.textContent).toContain("Editar adesivo");
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    clicar(nota("a2")!, 50, 480);
    expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(true);
  });

  it("quem pode mexer ARRASTA a etiqueta (o mesmo gesto da nota): sombra, grava o canto novo; o clique que termina o arrasto NÃO abre a etiqueta", () => {
    m.pref.recolhidos = ["a1"];
    montar();
    expect(nota("a1")!.getAttribute("data-mural-pega")).toBe("adesivo");
    cantoDaNota("a1", 120, 80);
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointermove", 135, 95);
    ponteiro(nota("a1")!, "pointermove", 230, 190);
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });                      // a etiqueta foi pega: o quadro não anda
    expect(sombra().children.length).toBe(1);
    expect((sombra().firstElementChild as HTMLElement).textContent).toBe("Maria Souza");
    expect(nota("a1")!.getAttribute("data-mural-arrastando")).toBe("true");
    ponteiro(nota("a1")!, "pointerup", 230, 190);
    expect(m.salvar).toHaveBeenCalledTimes(1);
    expect(m.salvar).toHaveBeenCalledWith({ id: "a1", colecaoId: "c1", subcolecaoId: "s1", x: 115, y: 125, texto: "Revisar a cartela de cores", cor: "amarelo", revBase: 1 });
    clicar(nota("a1")!, 230, 190);                                         // o clique que o navegador manda ao soltar
    expect(recolhido("a1")).toBe(true);
    expect(gravadosDoMural()).toEqual([]);                                 // não abriu: nada foi gravado na preferência
    // e o clique sem arrasto abre
    ponteiro(nota("a1")!, "pointerdown", 130, 90);
    ponteiro(nota("a1")!, "pointerup", 130, 90);
    clicar(nota("a1")!, 130, 90);
    expect(recolhido("a1")).toBe(false);
    expect(ultimaLista()).toEqual([]);
    expect(m.salvar).toHaveBeenCalledTimes(1);
  });

  it("quem NÃO pode mexer (o leitor; o editor sobre o adesivo de outra pessoa): a etiqueta não leva a marca de arrasto, arrastar sobre ela move o quadro, e o clique do fim do arrasto não abre", () => {
    m.pref.recolhidos = ["a2"];
    montar();   // o a2 é do u2
    expect(nota("a2")!.hasAttribute("data-mural-pega")).toBe(false);
    ponteiro(nota("a2")!, "pointerdown", 50, 480);
    ponteiro(nota("a2")!, "pointermove", 110, 500);
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 20 });
    ponteiro(nota("a2")!, "pointerup", 110, 500);
    clicar(nota("a2")!, 110, 500);
    expect(recolhido("a2")).toBe(true);
    expect(gravadosDoMural()).toEqual([]);
    expect(m.salvar).not.toHaveBeenCalled();
    ponteiro(nota("a2")!, "pointerdown", 110, 500);
    ponteiro(nota("a2")!, "pointerup", 110, 500);
    clicar(nota("a2")!, 110, 500);
    expect(recolhido("a2")).toBe(false);
    expect(dialogo()).toBeNull();   // só abre a nota: a janela é do próximo clique, na nota aberta
  });

  it("apertar e arrastar a partir do botão Recolher NÃO pega o adesivo (move o quadro) e o clique que termina esse arrasto não recolhe", () => {
    montar();
    const b = recolher("a1")!;
    ponteiro(b, "pointerdown", 130, 90);
    ponteiro(b, "pointermove", 190, 120);
    expect(vista()).toEqual({ zoom: 1, x: 60, y: 30 });
    expect(sombra().children.length).toBe(0);
    expect(marcados("data-mural-arrastando")).toBe(0);
    ponteiro(b, "pointerup", 190, 120);
    clicar(b, 190, 120);
    expect(recolhido("a1")).toBe(false);
    expect(gravadosDoMural()).toEqual([]);
    nadaDoServidor();
    clicar(b, 190, 120);   // um clique de verdade
    expect(recolhido("a1")).toBe(true);
  });

  it("com a ferramenta Adesivo ligada, o clique no botão Recolher continua sendo o da ferramenta (cola), como em qualquer ponto do quadro", () => {
    montar();
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(recolher("a1")!, 130, 90);
    expect(dialogo()!.textContent).toContain("Novo adesivo");
    expect(gravadosDoMural()).toEqual([]);
  });

  it("soltar uma PEÇA sobre o botão Recolher (ou sobre a etiqueta) acha o lançamento que está por baixo: nenhum dos dois é destino nem esconde o destino", () => {
    m.pref.recolhidos = ["a2"];
    montar();
    const cabecalho = bloco(1).querySelector("header") as HTMLElement;
    for (const sobre of [recolher("a1")!, nota("a2")!]) {
      sob.el = sobre;
      sob.pilha = [sobre, cabecalho];
      ponteiro(peca("k1"), "pointerdown", 100, 100);
      ponteiro(peca("k1"), "pointermove", 160, 130);
      ponteiro(peca("k1"), "pointermove", 600, 130);
      expect(bloco(1).getAttribute("data-mural-destino")).toBe("true");
      ponteiro(peca("k1"), "pointerup", 600, 130);
      expect(pecas.aoSoltar).toHaveBeenLastCalledWith("k1", BLOCOS[1].chave);
    }
  });

  it("o botão de uma nota some enquanto a nota está na mão (arrasto) e volta ao soltar", () => {
    montar();
    expect(nota("a1")!.className).toContain("peer");
    expect(recolher("a1")!.className).toContain("peer-data-[mural-arrastando=true]:opacity-0");
  });

  it("ao gravar, o id de adesivo EXCLUÍDO sai da lista (quadro com todas as coleções); os que existem ficam, na ordem", () => {
    m.pref.recolhidos = ["a1", "excluido-1", "excluido-2"];
    montar({ todas: true });
    clicar(recolher("a2")!);
    expect(ultimaLista()).toEqual(["a1", "a2"]);
    clicar(nota("a1")!);   // abrir de novo também limpa
    expect(ultimaLista()).toEqual(["a2"]);
  });

  it("com o filtro em ALGUMAS coleções a lista do quadro não é a de todos: o id que não está nela (pode ser de outra coleção) é GUARDADO", () => {
    m.pref.recolhidos = ["a1", "de-outra-colecao"];
    montar();   // sem `todas`: o que o quadro tem é só o que o filtro mostra
    clicar(recolher("a2")!);
    expect(ultimaLista()).toEqual(["a1", "de-outra-colecao", "a2"]);
    clicar(nota("a1")!);
    expect(ultimaLista()).toEqual(["de-outra-colecao", "a2"]);
  });

  it("o adesivo NOVO (recém-criado, outro id) nasce aberto, e o que já estava recolhido segue recolhido", () => {
    m.pref.recolhidos = ["a1"];
    montar();
    redesenhar({ adesivos: [AD1, AD2, { ...AD2, id: "a9", autorId: "u1", autorNome: "Maria Souza", texto: "Conferir o forro" }] });
    expect(recolhido("a9")).toBe(false);
    expect(nota("a9")!.textContent).toContain("Conferir o forro");
    expect(recolhido("a1")).toBe(true);
  });

  it("recolher e abrir não gravam NADA do adesivo (posição, tamanho, texto, versão): só a preferência da pessoa", () => {
    montar({ adesivos: [AD_GRANDE, AD2] });
    clicar(recolher("a1")!);
    clicar(nota("a1")!);
    expect(gravadosDoMural().length).toBe(2);
    nadaDoServidor();
    expect(px("a1")).toEqual({ largura: "220px", altura: "130px" });
  });

  it("o adesivo recolhido que outra pessoa EXCLUI some do quadro sem erro (e a janela dele, se estava aberta, fecha)", () => {
    m.pref.recolhidos = ["a1"];
    montar();
    redesenhar({ adesivos: [AD2] });
    expect(nota("a1")).toBeNull();
    expect(nota("a2")).not.toBeNull();
  });

  it("os diálogos do adesivo (novo, editar e ler) não dizem 'administrador': dizem 'quem administra a loja'", () => {
    montar();
    clicar(nota("a1")!, 130, 90);
    expect(dialogo()!.textContent).toContain("só quem colou (ou quem administra a loja) edita e exclui.");
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    clicar(nota("a2")!, 50, 480);
    expect(dialogo()!.textContent).toContain("Só quem colou (com a opção “Adesivos”) ou quem administra a loja edita e exclui.");   // leitura: verdadeiro também para o autor SEM a opção
    act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 400, 200);
    expect(dialogo()!.textContent).toContain("Novo adesivo");
    expect(dialogo()!.textContent).toContain("só quem colou (ou quem administra a loja) edita e exclui.");
    expect(dialogo()!.textContent).not.toMatch(/administrador/i);
  });

  it("a MuralPage só deixa o Host limpar os ids excluídos quando o quadro mostra TODAS as coleções (o filtro em algumas guarda os ids das outras)", () => {
    const pagina = fs.readFileSync(path.resolve(__dirname, "../../src/components/mural/MuralPage.tsx"), "utf8");
    expect(pagina).toMatch(/const \{ chaves, filtro, todas \} = useMemo\(\(\) => filtroComTodas\(/);
    expect(pagina).toMatch(/<MuralAdesivosHost [^>]*mostraTodasAsColecoes=\{todas\}/);
  });
});

// ── Task 12R3: os adesivos NUNCA se sobrepõem (a conta pura está em `mural-sem-sobrepor.test.ts`; aqui, a ligação no quadro: mover, criar, esticar). ──
// Layout: a faixa vai de (0,0) a (3000,500) e o painel da subcoleção começa em (100,50). O AD1 (painel, 20/30) fica em (120,80) e o AD2 (faixa, 40/470) em (40,470); como não têm tamanho guardado, o retângulo de cada um é
// 176 × a altura estimada pelo texto (AD1: 80, AD2: 80). Folga de 8 px.
describe("Mural — adesivos: não se sobrepõem (Task 12R3)", () => {
  const AVISO_SEM_ESPACO = "Não há espaço livre para o adesivo aqui.";
  /** Uma faixa pequena (400 × 300) com o painel dentro dela: com um adesivo grande lá, não sobra lugar para o corpo de outro. */
  const faixaPequena = () => {
    lay.ancoras.set(ANCORA_FAIXA, { left: 0, top: 0, width: 400, height: 300 });
    lay.ancoras.set(ANCORA_PAINEL, { left: 100, top: 50, width: 300, height: 200 });
  };
  const ENORME: MuralAdesivo = { id: "a3", colecaoId: "c1", subcolecaoId: null, x: 0, y: 0, texto: "Aviso grande", cor: "azul", autorId: "u2", autorNome: "João Lima", rev: 1, largura: 480, altura: 480 };
  /** Pega o adesivo pelo canto de cima e à esquerda (a 15 px do ponteiro) e solta com o canto em (cx, cy). */
  function arrastarAte(id: string, canto: { left: number; top: number }, cx: number, cy: number) {
    cantoDaNota(id, canto.left, canto.top);
    ponteiro(nota(id)!, "pointerdown", canto.left + 10, canto.top + 10);
    ponteiro(nota(id)!, "pointermove", canto.left + 15, canto.top + 15);   // passou do limiar: pega o adesivo a (15, 15) px do canto
    ponteiro(nota(id)!, "pointermove", cx + 15, cy + 15);
    ponteiro(nota(id)!, "pointerup", cx + 15, cy + 15);
  }

  it("MOVER: soltar sobre outro adesivo grava o lugar livre MAIS PERTO (encostado a 8 px dele), na mesma coleção", () => {
    montar();
    arrastarAte("a1", { left: 120, top: 80 }, 60, 460);   // o canto cai em (60, 460): em cima do AD2 (40,470)–(216,550)
    // o lugar livre mais perto: acima do AD2 (470 − 8 − 104 = 358, a nota padrão mede 176 × 104), na faixa, no mesmo x
    expect(m.salvar).toHaveBeenCalledTimes(1);
    expect(m.salvar).toHaveBeenCalledWith({ id: "a1", colecaoId: "c1", subcolecaoId: null, x: 60, y: 358, texto: "Revisar a cartela de cores", cor: "amarelo", revBase: 1 });
    expect(m.toast.info).not.toHaveBeenCalled();
  });

  it("MOVER: soltar em lugar livre grava exatamente onde caiu, mesmo sobre o PRÓPRIO lugar antigo (o adesivo movido não é vizinho de si mesmo)", () => {
    montar();
    arrastarAte("a1", { left: 120, top: 80 }, 130, 90);   // 10 px para o lado: o novo retângulo ainda cobre quase todo o antigo
    expect(m.salvar).toHaveBeenCalledWith(expect.objectContaining({ id: "a1", subcolecaoId: "s1", x: 30, y: 40 }));
  });

  it("MOVER: sem lugar livre na faixa da coleção o adesivo fica onde estava, nada é gravado e o aviso diz 'Não há espaço livre para o adesivo aqui.'", () => {
    faixaPequena();
    montar({ adesivos: [AD1, ENORME] });
    arrastarAte("a1", { left: 120, top: 80 }, 60, 260);
    expect(m.salvar).not.toHaveBeenCalled();
    expect(m.toast.info).toHaveBeenCalledWith(AVISO_SEM_ESPACO, { id: "mural-adesivo-aviso" });
    expect(posicao("a1")).toEqual({ x: "120px", y: "80px" });
  });

  it("MOVER: o adesivo que JÁ estava sobreposto (criado antes da regra) fica como está: soltar no mesmo lugar não grava nem desloca", () => {
    const sobre: MuralAdesivo = { ...AD2, x: 60, y: 30 };   // na faixa, em (60,30): por cima do AD1 (120,80)
    montar({ adesivos: [AD1, sobre] });
    arrastarAte("a1", { left: 120, top: 80 }, 120, 80);
    expect(m.salvar).not.toHaveBeenCalled();
    expect(m.toast.info).not.toHaveBeenCalled();
  });

  it("MOVER: o adesivo RECOLHIDO por esta pessoa conta pelo tamanho CHEIO (400 × 300), não pela etiqueta: soltar dentro dele desloca", () => {
    const grande: MuralAdesivo = { ...ENORME, x: 400, y: 100, largura: 400, altura: 300 };   // (400,100)–(800,400)
    m.pref.recolhidos = ["a3"];
    montar({ adesivos: [AD1, grande] });
    expect(nota("a3")!.getAttribute("data-mural-recolhido")).toBe("true");
    arrastarAte("a1", { left: 120, top: 80 }, 500, 300);   // dentro dos 400 × 300 cheios, longe da etiqueta pequena
    // o lugar livre mais perto: embaixo do adesivo seria y = 408, mas a nota (104) passaria do fim da faixa (500): o corpo todo fica DENTRO dela (M4). Sobra a esquerda do adesivo grande (400 − 8 − 176 = 216), no mesmo y (300);
    // dentro do painel da subcoleção (100,50): x = 116, y = 250
    expect(m.salvar).toHaveBeenCalledWith(expect.objectContaining({ id: "a1", subcolecaoId: "s1", x: 116, y: 250 }));
  });

  it("CRIAR: colar sobre um adesivo existente abre 'Novo adesivo' já no lugar livre mais perto do clique, e é esse o lugar que se grava", async () => {
    montar({ adesivos: [AD1] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 130, 100);   // em cima do AD1 (120,80)–(296,184), mais perto da borda de baixo do que da direita
    expect(dialogo()!.textContent).toContain("Novo adesivo");
    digitar(dialogo()!.querySelector("textarea")!, "Conferir o forro");
    act(() => { botaoDe(dialogo()!, "Colar adesivo")!.click(); });
    await esperar();
    // o mais perto: embaixo do AD1 (80 + 104 + 8 = 192), no mesmo x; relativo ao painel da subcoleção (100, 50)
    expect(m.salvar).toHaveBeenCalledWith({ id: null, colecaoId: "c1", subcolecaoId: "s1", x: 30, y: 142, texto: "Conferir o forro", cor: "amarelo", revBase: null });
  });

  it("CRIAR: sem lugar livre na faixa avisa, não abre o diálogo e a ferramenta continua ligada", () => {
    faixaPequena();
    montar({ adesivos: [ENORME] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 200, 150);
    expect(dialogo()).toBeNull();
    expect(m.toast.info).toHaveBeenCalledWith(AVISO_SEM_ESPACO, { id: "mural-adesivo-aviso" });
    expect(botao(BOTAO_ADESIVO)!.getAttribute("aria-pressed")).toBe("true");
  });

  it("CRIAR: o texto NÃO muda o lugar nem o retângulo: o mesmo clique grava no mesmo lugar com 1 e com 5 linhas (a nota nova mede 176 × 104 e o texto rola)", async () => {
    const abaixo: MuralAdesivo = { ...AD2, x: 130, y: 320 };   // na faixa: (130,320)–(306,424), a 24 px de onde a nota nova cai
    const gravar = async (texto: string) => {
      montar({ adesivos: [AD1, abaixo] });
      act(() => { botao(BOTAO_ADESIVO)!.click(); });
      clicar(alvo(), 130, 100);
      digitar(dialogo()!.querySelector("textarea")!, texto);
      act(() => { botaoDe(dialogo()!, "Colar adesivo")!.click(); });
      await esperar();
      const chamada = m.salvar.mock.calls.at(-1)![0];
      act(() => { root!.unmount(); }); container!.remove(); document.body.innerHTML = "";
      return chamada;
    };
    const uma = await gravar("Uma linha");
    const cinco = await gravar("um\ndois\ntrês\nquatro\ncinco");
    // o lugar livre mais perto do clique (130, 100): embaixo do AD1 (80 + 104 + 8 = 192), dentro do painel (100,50): x = 30, y = 142
    expect(uma).toEqual(expect.objectContaining({ id: null, subcolecaoId: "s1", x: 30, y: 142, texto: "Uma linha" }));
    expect(cinco).toEqual(expect.objectContaining({ id: null, subcolecaoId: "s1", x: 30, y: 142 }));
    expect(m.salvar).toHaveBeenCalledTimes(2);
  });

  it("CRIAR (M5): o lugar que se grava é o conferido no clique, com o tamanho padrão (sem uma 2ª conta ao Salvar): um vão de 104 px entre dois adesivos (a altura da nota nova) basta; com 1 px a menos avisa e nem abre o diálogo", async () => {
    faixaPequena();
    // dois adesivos largos deixam um corredor de 104 px (de y = 108 a 212): a nota nova (176 × 104) cabe exatamente
    const de = (id: string, y: number, altura: number): MuralAdesivo => ({ ...ENORME, id, y, altura });
    montar({ adesivos: [de("o1", 0, 100), de("o2", 220, 260)] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 200, 150);
    expect(dialogo()!.textContent).toContain("Novo adesivo");
    digitar(dialogo()!.querySelector("textarea")!, "um\ndois\ntrês\nquatro\ncinco");   // texto longo: não pede lugar nenhum de novo
    act(() => { botaoDe(dialogo()!, "Colar adesivo")!.click(); });
    await esperar();
    expect(m.toast.info).not.toHaveBeenCalled();
    // o corredor começa em y = 108 (100 + 8): dentro do painel da subcoleção (100,50), y = 58; o canto de x ficou onde o clique pediu (200 − 100 = 100)
    expect(m.salvar).toHaveBeenCalledTimes(1);
    expect(m.salvar).toHaveBeenCalledWith(expect.objectContaining({ id: null, subcolecaoId: "s1", x: 100, y: 58 }));
    // 1 px a menos no corredor: não cabe nem o adesivo vazio
    act(() => { root!.unmount(); }); container!.remove(); document.body.innerHTML = "";
    m.salvar.mockClear(); m.toast.info.mockClear();
    montar({ adesivos: [de("o1", 0, 100), de("o2", 219, 261)] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    clicar(alvo(), 200, 150);
    expect(dialogo()).toBeNull();
    expect(m.toast.info).toHaveBeenCalledWith(AVISO_SEM_ESPACO, { id: "mural-adesivo-aviso" });
    expect(m.salvar).not.toHaveBeenCalled();
  });

  describe("I1: a nota que nasce sobreposta (sem gesto) é resolvida no DESENHO, sem gravar", () => {
    const ANTIGA: MuralAdesivo = { ...AD1, id: "antiga", criadoEm: "2026-12-01T10:00:00+00:00" };                                  // painel s1: (120,80)–(296,184)
    const NOVA: MuralAdesivo = { ...AD2, id: "nova", autorId: "u1", autorNome: "Maria Souza", subcolecaoId: null, x: 150, y: 80, criadoEm: "2026-12-05T10:00:00+00:00" };   // faixa: (150,80): bate na antiga; é da pessoa que edita (mexe e estica)
    const dobradas = [ANTIGA, NOVA];
    const alca = (id: string) => container!.querySelector(`[data-mural-adesivo="${id}"] [data-mural-pega="adesivo-alca"]`) as HTMLElement | null;

    it("a mais ANTIGA fica onde está e a mais NOVA é desenhada no lugar livre mais perto (encostada a 8 px); nada é gravado", () => {
      montar({ adesivos: dobradas });
      expect(posicao("antiga")).toEqual({ x: "120px", y: "80px" });
      expect(posicao("nova")).toEqual({ x: "150px", y: "192px" });   // embaixo da antiga: 80 + 104 + 8
      expect(m.salvar).not.toHaveBeenCalled();
      expect(m.redimensionar).not.toHaveBeenCalled();
    });

    it("a ordem da lista não decide quem fica: a idade (criado_em) decide, igual para todas as pessoas", () => {
      montar({ adesivos: [NOVA, ANTIGA] });
      expect(posicao("antiga")).toEqual({ x: "120px", y: "80px" });
      expect(posicao("nova")).toEqual({ x: "150px", y: "192px" });
    });

    it("sem sobreposição pelo dado nada muda de lugar; e ao sumir a sobreposição (a antiga é excluída) a nova volta ao canto da âncora", () => {
      montar({ adesivos: [AD1, AD2] });
      expect(posicao("a1")).toEqual({ x: "120px", y: "80px" });
      expect(posicao("a2")).toEqual({ x: "40px", y: "470px" });
      act(() => { root!.unmount(); }); container!.remove(); document.body.innerHTML = "";
      montar({ adesivos: dobradas });
      redesenhar({ adesivos: [NOVA] });
      expect(posicao("nova")).toEqual({ x: "150px", y: "80px" });
    });

    it("MOVER parte da posição DESENHADA: soltar a nota deslocada onde ela é desenhada não grava; soltar outra nota sobre esse lugar a desloca (a vizinha é a desenhada, não a do dado)", () => {
      const tercera: MuralAdesivo = { ...AD1, id: "terceira", subcolecaoId: null, x: 900, y: 300, criadoEm: "2026-12-10T10:00:00+00:00" };
      montar({ adesivos: [ANTIGA, NOVA, tercera] });
      // a nova mexe 3 px (a menos que o limiar do arrasto, mas passa dele no gesto) e volta ao lugar onde é desenhada (150, 192): não há o que gravar
      arrastarAte("nova", { left: 150, top: 192 }, 150, 192);
      expect(m.salvar).not.toHaveBeenCalled();
      // (prova de que a nota se mexe: soltada num lugar livre de verdade, ela grava)
      arrastarAte("nova", { left: 150, top: 192 }, 700, 150);
      expect(m.salvar).toHaveBeenCalledTimes(1);
      expect(m.salvar).toHaveBeenCalledWith(expect.objectContaining({ id: "nova", subcolecaoId: "s1", x: 600, y: 100 }));
      m.salvar.mockClear();
      // a terceira é solta em (160, 200): o dado da nova (150, 80) não bate nela, mas o DESENHO da nova (150, 192)–(326, 296) sim
      arrastarAte("terceira", { left: 900, top: 300 }, 160, 200);
      expect(m.salvar).toHaveBeenCalledTimes(1);
      const g = m.salvar.mock.calls[0][0];
      expect(g.id).toBe("terceira");
      const abs = { x: g.x + (g.subcolecaoId ? 100 : 0), y: g.y + (g.subcolecaoId ? 50 : 0), w: 176, h: 104 };
      expect(sobrepoe(abs, { x: 150, y: 192, w: 176, h: 104 })).toBe(false);   // fora da nova DESENHADA
      expect(sobrepoe(abs, { x: 120, y: 80, w: 176, h: 104 })).toBe(false);    // e da antiga
      expect([abs.x, abs.y]).not.toEqual([160, 200]);                           // não ficou onde caiu: foi deslocada
    });

    it("ESTICAR parte da posição DESENHADA: o limite vem do canto desenhado (150, 192), não do canto do dado (150, 80)", () => {
      // um vizinho a (400, 220): a nota desenhada em y = 192 (192–296) o encontra ao esticar a largura; a do dado (80–184) não o encontraria
      const vizinho: MuralAdesivo = { ...AD2, id: "vizinho", x: 400, y: 220, criadoEm: "2026-12-03T10:00:00+00:00" };
      montar({ adesivos: [ANTIGA, NOVA, vizinho] });
      lay.rects.set(nota("nova")!, { left: 150, top: 192, width: 176, height: 104 });
      ponteiro(alca("nova")!, "pointerdown", 326, 296);
      ponteiro(alca("nova")!, "pointermove", 332, 296);   // passa do limiar
      ponteiro(alca("nova")!, "pointermove", 526, 296);   // pede 176 + 200 = 376 de largura
      expect({ l: nota("nova")!.style.width, a: nota("nova")!.style.height }).toEqual({ l: "242px", a: "104px" });   // 400 − 8 − 150 = 242
      ponteiro(alca("nova")!, "pointerup", 526, 296);
      expect(m.redimensionar).toHaveBeenCalledWith({ adesivo: NOVA, largura: 242, altura: 104 });
    });
  });

  describe("M1/M2: a folga gravada e a nota que já estava encostada", () => {
    const alca = (id: string) => container!.querySelector(`[data-mural-adesivo="${id}"] [data-mural-pega="adesivo-alca"]`) as HTMLElement | null;
    const px = (id: string) => ({ l: nota(id)!.style.width, a: nota(id)!.style.height });

    it("M1: um vizinho a 7,5 px (a folga que o arredondamento da gravação pode deixar) NÃO é sobreposição: nada é deslocado no desenho e esticar a largura não encolhe a nota (nem 1 px)", () => {
      lay.ancoras.set(ANCORA_PAINEL, { left: 100.5, top: 50, width: 1500, height: 400 });   // a âncora é fracionária: o adesivo do painel fica em x = 120,5 (até 296,5)
      const vizinho: MuralAdesivo = { ...AD2, id: "viz", subcolecaoId: null, x: 304, y: 80, criadoEm: "2026-12-05T10:00:00+00:00" };   // faixa: começa em 304 = 296,5 + 7,5
      montar({ adesivos: [AD1, vizinho] });
      expect(posicao("viz")).toEqual({ x: "304px", y: "80px" });   // o vão de 7,5 px não desloca ninguém no desenho
      lay.rects.set(nota("a1")!, { left: 120.5, top: 80, width: 176, height: 104 });
      ponteiro(alca("a1")!, "pointerdown", 296, 184);
      ponteiro(alca("a1")!, "pointermove", 302, 184);
      ponteiro(alca("a1")!, "pointermove", 396, 184);   // pede 176 + 94 de largura: o vizinho está a 7,5 px
      expect(px("a1")).toEqual({ l: "176px", a: "104px" });            // para na partida: não corta para 175
      ponteiro(alca("a1")!, "pointerup", 396, 184);
      expect(m.redimensionar).not.toHaveBeenCalled();                 // nada mudou, nada grava
    });

    it("M2: esticar uma nota que JÁ estava sobreposta (sem lugar livre, dado antigo) NÃO a encolhe: o vizinho que já a encostava não limita e o tamanho pedido vale", () => {
      lay.ancoras.set(ANCORA_FAIXA, { left: 0, top: 0, width: 400, height: 300 });
      lay.ancoras.set(ANCORA_PAINEL, { left: 100, top: 50, width: 300, height: 200 });
      // o vizinho antigo ocupa de x = 147 até o fim da faixa, em toda a altura: a nota nova (200 × 100, de 5 a 205) bate nele e não tem para onde ir
      const bloco: MuralAdesivo = { ...AD2, id: "bloco", subcolecaoId: null, x: 147, y: 0, largura: 203, altura: 300, criadoEm: "2026-12-01T10:00:00+00:00" };
      const presa: MuralAdesivo = { ...AD1, id: "presa", subcolecaoId: null, x: 5, y: 20, largura: 200, altura: 100, criadoEm: "2026-12-05T10:00:00+00:00" };
      montar({ adesivos: [bloco, presa] });
      expect(posicao("presa")).toEqual({ x: "5px", y: "20px" });      // sem lugar: fica onde está
      lay.rects.set(nota("presa")!, { left: 5, top: 20, width: 200, height: 100 });
      ponteiro(alca("presa")!, "pointerdown", 205, 120);
      ponteiro(alca("presa")!, "pointermove", 211, 120);
      ponteiro(alca("presa")!, "pointermove", 305, 120);   // pede +100 de largura
      expect(px("presa")).toEqual({ l: "300px", a: "100px" });         // sem o filtro da partida o corte levaria a largura a 134 (147 − 8 − 5)
      ponteiro(alca("presa")!, "pointerup", 305, 120);
      expect(m.redimensionar).toHaveBeenCalledWith({ adesivo: presa, largura: 300, altura: 100 });
    });
  });

  describe("ESTICAR", () => {
    const AD_GRANDE: MuralAdesivo = { ...AD1, largura: 200, altura: 150 };   // (120,80)–(320,230)
    const VIZINHO: MuralAdesivo = { ...AD2, x: 450, y: 60 };                  // na faixa: (450,60)–(626,140)
    const alca = (id = "a1") => container!.querySelector(`[data-mural-adesivo="${id}"] [data-mural-pega="adesivo-alca"]`) as HTMLElement | null;
    const px = (id = "a1") => ({ largura: nota(id)!.style.width, altura: nota(id)!.style.height });
    const medida = (id: string, w: number, h: number) => lay.rects.set(nota(id)!, { left: 120, top: 80, width: w, height: h });

    it("a largura PARA a 8 px do vizinho (450 − 8 − 120 = 322), durante o gesto e na gravação; a altura segue livre", () => {
      montar({ adesivos: [AD_GRANDE, VIZINHO] });
      medida("a1", 200, 150);
      ponteiro(alca()!, "pointerdown", 320, 230);
      ponteiro(alca()!, "pointermove", 326, 236);   // passa do limiar
      ponteiro(alca()!, "pointermove", 420, 250);   // pede 300 × 170
      expect(px()).toEqual({ largura: "300px", altura: "170px" });
      ponteiro(alca()!, "pointermove", 520, 250);   // pede 400 × 170: a largura para no vizinho
      expect(px()).toEqual({ largura: "322px", altura: "170px" });
      ponteiro(alca()!, "pointerup", 520, 250);
      expect(m.redimensionar).toHaveBeenCalledTimes(1);
      expect(m.redimensionar).toHaveBeenCalledWith({ adesivo: AD_GRANDE, largura: 322, altura: 170 });
    });

    it("sem vizinho no caminho o tamanho é o pedido (a regra só corta onde encosta)", () => {
      montar({ adesivos: [AD_GRANDE, { ...VIZINHO, y: 400 }] });
      medida("a1", 200, 150);
      ponteiro(alca()!, "pointerdown", 320, 230);
      ponteiro(alca()!, "pointermove", 326, 236);
      ponteiro(alca()!, "pointermove", 520, 250);   // 400 de largura, 170 de altura: o vizinho está mais abaixo (y = 400): a altura 170 chega a 250, antes dele
      expect(px()).toEqual({ largura: "400px", altura: "170px" });
      ponteiro(alca()!, "pointerup", 520, 250);
      expect(m.redimensionar).toHaveBeenCalledWith({ adesivo: AD_GRANDE, largura: 400, altura: 170 });
    });

    it("o adesivo RECOLHIDO de outra pessoa conta pelo tamanho cheio também ao esticar", () => {
      const recolhido: MuralAdesivo = { ...VIZINHO, id: "a2", largura: 300, altura: 200 };
      m.pref.recolhidos = ["a2"];
      montar({ adesivos: [AD_GRANDE, recolhido] });
      medida("a1", 200, 150);
      ponteiro(alca()!, "pointerdown", 320, 230);
      ponteiro(alca()!, "pointermove", 326, 236);
      ponteiro(alca()!, "pointermove", 520, 250);
      expect(px()).toEqual({ largura: "322px", altura: "170px" });
      ponteiro(alca()!, "pointerup", 520, 250);
      expect(m.redimensionar).toHaveBeenCalledWith({ adesivo: AD_GRANDE, largura: 322, altura: 170 });
    });
  });
});

// ── 23/dez: a opção Adesivos (+ a BASE: editar o Planejamento ou o Desenvolvimento). O `MuralPage` decide `podeEditar` (opção + BASE) e `aviso` (a opção sem a BASE); a ligação da página está em `mural-permissoes-areas.test.ts`. ──
describe("Mural — adesivos: a opção Adesivos e a BASE (23/dez)", () => {
  it("SEM a opção (podeEditar falso, sem aviso): a ferramenta some; todos VEEM os adesivos e abrem a nota só para ler, sem aviso", () => {
    montar({ leitor: true });
    expect(botao(BOTAO_ADESIVO)).toBeNull();
    expect(nota("a1")).not.toBeNull();
    clicar(nota("a1")!, 130, 90);   // até o autor, sem a opção, só lê
    expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(true);
    expect(dialogo()!.querySelector("[data-mural-adesivo-aviso]")).toBeNull();
  });

  describe("COM a opção e SEM a BASE (podeEditar falso + aviso)", () => {
    it("a ferramenta fica à vista e DESLIGADA (aria-disabled, não disabled): o clique mostra o aviso, não liga a colagem e clicar no quadro não abre nada", () => {
      montar({ leitor: true, aviso: AVISO_FALTA_BASE });
      const b = botao(BOTAO_ADESIVO)!;
      expect(b).not.toBeNull();
      expect(b.getAttribute("aria-disabled")).toBe("true");
      expect(b.disabled).toBe(false);
      expect(b.getAttribute("title")).toBe(`Adesivo — ${AVISO_FALTA_BASE}`);
      expect(b.className).toContain("aria-disabled:cursor-not-allowed");
      expect(b.className).toContain("aria-disabled:bg-muted");   // o desligado é SÓLIDO de token, nunca `opacity` (ui-padroes Q10)
      expect(b.className).toContain("aria-disabled:text-muted-foreground");
      expect(b.className).not.toMatch(/aria-disabled:opacity/);
      act(() => { b.click(); });
      expect(m.toast.info).toHaveBeenCalledWith(AVISO_FALTA_BASE, { id: "mural-perm" });
      expect(b.getAttribute("aria-pressed")).toBe("false");
      expect(botao("Mover o quadro")!.getAttribute("aria-pressed")).toBe("true");
      expect(container!.querySelector('[role="status"]')).toBeNull();
      clicar(alvo(), 400, 200);
      expect(dialogo()).toBeNull();
      expect(m.salvar).not.toHaveBeenCalled();
    });

    it("o autor não arrasta nem estica a própria nota (sem marca de arrasto, sem alça) e a abre só para ler, com o AVISO na janela; a nota de OUTRA pessoa abre sem aviso", () => {
      montar({ leitor: true, aviso: AVISO_FALTA_BASE });   // u1 é o autor do a1
      expect(nota("a1")!.getAttribute("data-mural-pega")).toBeNull();
      expect(container!.querySelectorAll('[data-mural-pega="adesivo-alca"]')).toHaveLength(0);
      clicar(nota("a1")!, 130, 90);
      expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(true);
      expect(dialogo()!.querySelector("[data-mural-adesivo-aviso]")!.textContent).toBe(AVISO_FALTA_BASE);
      expect(botaoDe(dialogo()!, "Excluir adesivo")).toBeUndefined();
      act(() => { botaoDe(dialogo()!, "Voltar")!.click(); });
      clicar(nota("a2")!, 50, 480);
      expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(true);
      expect(dialogo()!.querySelector("[data-mural-adesivo-aviso]")).toBeNull();   // o aviso não é sobre a nota dos outros
    });

    it("o administrador da loja sem a BASE lê QUALQUER nota com o aviso (ele a editaria)", () => {
      m.auth.user = { id: "u9" }; m.auth.isTenantAdmin = true;
      montar({ leitor: true, aviso: AVISO_FALTA_BASE });
      clicar(nota("a2")!, 50, 480);
      expect(dialogo()!.querySelector("[data-mural-adesivo-aviso]")!.textContent).toBe(AVISO_FALTA_BASE);
    });
  });

  describe("COM a opção e a BASE (podeEditar verdadeiro), MESMO sem Editar da página (a página inteira travada em 'somente leitura')", () => {
    it("a ferramenta cola: o 'Novo adesivo' abre FORA do fieldset desligado e o 'Colar adesivo' grava", async () => {
      montar({ adesivos: [], travado: true });
      act(() => { botao(BOTAO_ADESIVO)!.click(); });
      clicar(alvo(), 400, 200);
      expect(dialogo()!.textContent).toContain("Novo adesivo");
      expect(dialogo()!.querySelector("fieldset[disabled]")).toBeNull();
      expect(dialogo()!.closest("fieldset[disabled]")).toBeNull();
      digitar(dialogo()!.querySelector("textarea")!, "Com a página travada");
      act(() => { botaoDe(dialogo()!, "Colar adesivo")!.click(); });
      await esperar();
      expect(m.salvar).toHaveBeenCalledTimes(1);
    });

    it("o autor edita (o 'Editar adesivo' fora do fieldset desligado) e o 'Tem certeza?' do Excluir também (AlertDialog fora da trava)", async () => {
      montar({ travado: true });
      clicar(nota("a1")!, 130, 90);
      expect(dialogo()!.textContent).toContain("Editar adesivo");
      expect(dialogo()!.querySelector("fieldset[disabled]")).toBeNull();
      act(() => { botaoDe(dialogo()!, "Excluir adesivo")!.click(); });
      expect(confirmacao()).not.toBeNull();
      expect(confirmacao()!.closest("fieldset[disabled]")).toBeNull();
      expect(confirmacao()!.querySelector("fieldset[disabled]")).toBeNull();
      act(() => { botaoDe(confirmacao()!, "Excluir adesivo")!.click(); });
      await esperar();
      expect(m.excluir).toHaveBeenCalledWith({ adesivoId: "a1" });
    });

    it("a regra de sempre continua: nota de OUTRA pessoa fica só para ler para quem não é administrador", () => {
      montar({ travado: true });   // u1 não é o autor do a2
      expect(nota("a2")!.getAttribute("data-mural-pega")).toBeNull();
      clicar(nota("a2")!, 50, 480);
      expect(dialogo()!.hasAttribute("data-mural-adesivo-leitura")).toBe(true);
      expect(dialogo()!.querySelector("[data-mural-adesivo-aviso]")).toBeNull();
    });
  });

  it("a pessoa que PERDE a permissão com a ferramenta ligada deixa de colar na hora (a mira some e o clique no quadro não abre nada)", () => {
    montar({ adesivos: [] });
    act(() => { botao(BOTAO_ADESIVO)!.click(); });
    expect(container!.querySelector('[role="status"]')).not.toBeNull();
    redesenhar({ adesivos: [], leitor: true, aviso: AVISO_FALTA_BASE });
    expect(container!.querySelector('[role="status"]')).toBeNull();
    expect(alvo().className).not.toContain("cursor-crosshair");
    expect(botao(BOTAO_ADESIVO)!.getAttribute("aria-pressed")).toBe("false");
    clicar(alvo(), 400, 200);
    expect(dialogo()).toBeNull();
  });
});
