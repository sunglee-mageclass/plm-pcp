// @vitest-environment happy-dom
// Mural — Task 10: o PONTEIRO sobre a vaga, com o `useVistaQuadro` de verdade (molde `mural-arrasto-quadro.test.ts`: react-dom/client + happy-dom, layout falso).
// A vaga NÃO leva `data-mural-pega`, então o gesto da peça não a pega: arrastar começando sobre a vaga, sobre o "+ vaga" ou sobre o "×" MOVE o quadro, e o clique que vem ao soltar é engolido (nenhum diálogo abre
// no fim de um arrasto); o clique simples, sem andar, abre. Sem este teste, o "não leva data-mural-pega" ficaria provado só pela marca e não pelo comportamento.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao, MuralVaga } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: (_s: string, _t: string, _k: string, initial: string[]) => [["1", "0", "0"], () => {}] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false, canView: () => true, canEdit: () => true, session: null, loading: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }) }));

class IOFalso { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }

const { MuralQuadro } = await import("@/components/mural/MuralQuadro");
const { MuralTrocaContext } = await import("@/components/mural/mural-troca-contexto");
const { MuralVagasContext } = await import("@/components/mural/mural-vagas-contexto");

const COLECAO: MuralColecao = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB: MuralSubcolecao = { id: "s1", colecaoId: "c1", nome: "Fall 1", ordem: 1, semanas: ["1", "2"], datas: { "1": "2026-02-18", "2": "2026-03-04" }, dataPadrao: null };
const CARD: MuralCard = {
  id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: "a1",
  reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
  dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: {}, fotosReferencia: [], ...{},
};
const VAGA: MuralVaga = { id: "v1", colecaoId: "c1", subcolecaoId: "s1", semana: "1", grupo: "novidade", artigoId: "a1", nomeProvisorio: null, criadoPor: "u1", criadoPorNome: "Ana" };
const ENTRADA: EntradaMural = { colecoes: [COLECAO], subcolecoes: [SUB], cards: [CARD], vagas: [VAGA], artigos: { a1: "Viscose Lisa" }, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false };
const FAIXAS = organizarMural(ENTRADA);

// layout falso: tela 1000 × 600, conteúdo 3000 × 500
const lay = { tela: { w: 1000, h: 600 }, conteudo: { w: 3000, h: 500 } };
const ehAlvo = (el: Element) => el.getAttribute("data-testid") === "mural-quadro";
const ehConteudo = (el: Element) => el.getAttribute("data-testid") === "mural-conteudo";
const originais: Array<[object, string, PropertyDescriptor | undefined]> = [];
function trocar(proto: object, nome: string, get: (el: Element, orig: () => unknown) => unknown) {
  const orig = Object.getOwnPropertyDescriptor(proto, nome);
  originais.push([proto, nome, orig]);
  Object.defineProperty(proto, nome, { configurable: true, get() { return get(this as Element, () => orig?.get?.call(this)); } });
}
function instalarLayout() {
  trocar(HTMLElement.prototype, "clientWidth", (el, o) => (ehAlvo(el) ? lay.tela.w : o()));
  trocar(HTMLElement.prototype, "clientHeight", (el, o) => (ehAlvo(el) ? lay.tela.h : o()));
  trocar(HTMLElement.prototype, "offsetWidth", (el, o) => (ehConteudo(el) ? lay.conteudo.w : o()));
  trocar(HTMLElement.prototype, "offsetHeight", (el, o) => (ehConteudo(el) ? lay.conteudo.h : o()));
  originais.push([Element.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect")]);
  const origRect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (!ehAlvo(this)) return origRect.call(this);
    return { left: 0, top: 0, right: lay.tela.w, bottom: lay.tela.h, x: 0, y: 0, width: lay.tela.w, height: lay.tela.h, toJSON: () => ({}) } as DOMRect;
  };
}
function desinstalarLayout() {
  for (const [proto, nome, d] of originais.reverse()) { if (d) Object.defineProperty(proto, nome, d); else delete (proto as any)[nome]; }
  originais.length = 0;
}

let root: Root | null = null;
let container: HTMLElement | null = null;
const cliques = { abrir: vi.fn(), nova: vi.fn(), excluir: vi.fn() };
/** O que o anfitrião das vagas entrega ao quadro: `podeEditar` (a opção Vagas + a BASE) e `aviso` (a opção sem a BASE: os controles ficam à vista, desligados). */
const ctx = { podeEditar: true, aviso: null as string | null };
const pecas = { destinoValido: vi.fn(() => true), aoSoltar: vi.fn(), aoAvisar: vi.fn() };
function montar() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const troca = { pendentes: new Set<string>(), resultados: new Map<string, "aprovado" | "recusado">(), podePedir: true };
  const vagas = { podeEditar: ctx.podeEditar, podeAbrirRepeticao: ctx.podeEditar, aviso: ctx.aviso, aoNovaVaga: cliques.nova, aoAbrirVaga: cliques.abrir, aoExcluirVaga: cliques.excluir };
  const quadro = createElement(MuralQuadro as any, { estado: "pronto", faixas: FAIXAS, mostrarDatas: true, chavePref: "vista:id:c1", pecas, onAbrirPeca: () => {}, onTentarDeNovo: () => {} });
  act(() => {
    root!.render(createElement(QueryClientProvider, { client: qc }, createElement(MuralTrocaContext.Provider, { value: troca }, createElement(MuralVagasContext.Provider, { value: vagas }, quadro))));
  });
}
const conteudo = () => container!.querySelector('[data-testid="mural-conteudo"]') as HTMLElement;
const sombra = () => container!.querySelector('[data-testid="mural-sombra"]') as HTMLElement;
const abrir = () => container!.querySelector('button[data-mural-vaga-abrir="v1"]') as HTMLButtonElement;
const excluir = () => container!.querySelector('button[data-mural-vaga-excluir="v1"]') as HTMLButtonElement;
const nova = () => container!.querySelector('button[data-mural-nova-vaga^="fila:"]') as HTMLButtonElement;
function vista() {
  const r = /^translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) scale\(([\d.e-]+)\)$/.exec(conteudo().style.transform);
  if (!r) throw new Error(`transform inesperado: "${conteudo().style.transform}"`);
  return { zoom: Number(r[3]), x: Number(r[1]), y: Number(r[2]) };
}
function ponteiro(el: Element, tipo: "pointerdown" | "pointermove" | "pointerup", x: number, y: number) {
  act(() => {
    el.dispatchEvent(new PointerEvent(tipo, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: tipo === "pointerup" ? 0 : 1, isPrimary: true, clientX: x, clientY: y }));
  });
}
const clicar = (el: Element) => { act(() => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); }); };
/** Arrasta de (100,100) a (160,130) começando sobre `el` e solta; devolve a vista depois. */
function arrastarSobre(el: Element) {
  ponteiro(el, "pointerdown", 100, 100);
  ponteiro(el, "pointermove", 160, 130);
  const depois = vista();
  ponteiro(el, "pointerup", 160, 130);
  return depois;
}

beforeEach(() => {
  instalarLayout();
  (globalThis as any).IntersectionObserver = IOFalso;
  Object.values(cliques).forEach((f) => f.mockReset());
  Object.values(pecas).forEach((f) => f.mockClear());
  Object.assign(ctx, { podeEditar: true, aviso: null });
});
afterEach(() => {
  vi.useRealTimers();
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  desinstalarLayout();
});

describe("Mural — o ponteiro sobre a vaga (useVistaQuadro de verdade)", () => {
  it("o fixture tem a vaga, o '×' e o '+ vaga' da fila", () => {
    montar();
    expect(abrir()).not.toBeNull();
    expect(excluir()).not.toBeNull();
    expect(nova()).not.toBeNull();
  });

  it("arrastar começando sobre a VAGA move o quadro (sem sombra de peça, sem soltar peça em lugar nenhum) e o clique do fim do arrasto NÃO abre a vaga", () => {
    montar();
    const depois = arrastarSobre(abrir());
    expect(depois).toEqual({ zoom: 1, x: 60, y: 30 });
    expect(sombra().children.length).toBe(0);
    expect(pecas.aoSoltar).not.toHaveBeenCalled();
    clicar(abrir());   // o clique que o navegador manda ao soltar
    expect(cliques.abrir).not.toHaveBeenCalled();
  });

  it("o clique simples (sem andar) na vaga abre", () => {
    montar();
    ponteiro(abrir(), "pointerdown", 100, 100);
    ponteiro(abrir(), "pointerup", 100, 100);
    clicar(abrir());
    expect(cliques.abrir).toHaveBeenCalledTimes(1);
    expect(vista()).toEqual({ zoom: 1, x: 0, y: 0 });
  });

  it("arrastar sobre o '+ vaga' move o quadro e não abre o diálogo; arrastar sobre o '×' idem (não pergunta se exclui)", () => {
    montar();
    expect(arrastarSobre(nova())).toEqual({ zoom: 1, x: 60, y: 30 });
    clicar(nova());
    expect(cliques.nova).not.toHaveBeenCalled();
    act(() => { root!.unmount(); }); container!.remove();
    montar();
    expect(arrastarSobre(excluir())).toEqual({ zoom: 1, x: 60, y: 30 });
    clicar(excluir());
    expect(cliques.excluir).not.toHaveBeenCalled();
  });

  it("e o clique simples no '+ vaga' e no '×' chega aos dois", () => {
    montar();
    clicar(nova());
    clicar(excluir());
    expect(cliques.nova).toHaveBeenCalledWith({ colecaoId: "c1", subcolecaoId: "s1", semana: "1", grupo: "novidade", artigoId: "a1" });
    expect(cliques.excluir).toHaveBeenCalledWith(expect.objectContaining({ id: "v1" }));
  });

  it("com a opção Vagas e SEM a BASE os 3 controles ficam à vista, desligados (aria-disabled): arrastar sobre eles continua movendo o quadro, e o clique simples chega ao anfitrião (que só avisa)", () => {
    Object.assign(ctx, { podeEditar: false, aviso: "Falta a BASE." });
    montar();
    for (const el of [abrir(), excluir(), nova()]) expect(el.getAttribute("aria-disabled")).toBe("true");
    expect(arrastarSobre(nova())).toEqual({ zoom: 1, x: 60, y: 30 });
    clicar(nova());   // o clique do fim do arrasto
    expect(cliques.nova).not.toHaveBeenCalled();
    clicar(nova());
    clicar(excluir());
    clicar(abrir());
    expect(cliques.nova).toHaveBeenCalledTimes(1);
    expect(cliques.excluir).toHaveBeenCalledTimes(1);
    expect(cliques.abrir).toHaveBeenCalledTimes(1);
  });

  it("sem a opção Vagas e sem aviso (o leitor) a vaga é só para olhar: nem '+ vaga', nem '×', nem botão na vaga", () => {
    Object.assign(ctx, { podeEditar: false, aviso: null });
    montar();
    expect(container!.querySelector('[data-mural-vaga="v1"]')).not.toBeNull();
    expect(abrir()).toBeNull();
    expect(excluir()).toBeNull();
    expect(nova()).toBeNull();
  });
});
