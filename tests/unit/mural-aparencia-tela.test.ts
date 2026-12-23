// @vitest-environment happy-dom
// Mural — Task 12C: a APARÊNCIA (cores e letra do título) da faixa e dos painéis, de ponta a ponta na tela: o pincel, a janela (sem película: o quadro segue à mão), a prévia pelo `<style>`, o contraste, o Salvar que espera a releitura, o "Voltar ao padrão",
// o conflito de versão e o alvo que sai do quadro. O `MuralQuadro` e o `useMuralAcoes` são os de verdade (react-dom/client + happy-dom, molde de `mural-referencias-dialog.test.ts`); só o servidor é trocado: `supabase.rpc` (as 2 RPCs) e a releitura do quadro, que aqui é uma
// consulta `["mural-dados", …]` de verdade (a invalidação do Salvar a refaz e a janela só fecha depois dela).
// ⚠️ É `.test.ts` (não `.tsx`) e usa `createElement`: o `vitest.config.ts` só coleta `tests/**/*.test.ts` e o projeto NÃO tem `@testing-library`.
// Os ids têm FORMATO de uuid: `cssDaAparencia` descarta o alvo cujo id não é uuid.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, FaixaMural, MuralAparencia, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  /** Quem olha (Task 11): `null` = edita tudo; um conjunto = as ÚNICAS chaves que edita (a opção Aparência do Mural + a BASE: editar o Planejamento ou o Desenvolvimento). */
  perm: { concede: null as Set<string> | null },
}));

vi.mock("sonner", () => ({ toast: m.toast }));
// o guarda de "alterações não salvas" usa `useBlocker` (roteador): aqui não há roteador, e em janela o guarda age só no fechar
vi.mock("@tanstack/react-router", async (orig) => ({ ...(await orig<typeof import("@tanstack/react-router")>()), useBlocker: () => ({ status: "idle" }) }));
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: (_s: string, _t: string, _k: string, initial: string[]) => [initial, () => {}] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false, canView: () => true, canEdit: (chave: string) => m.perm.concede === null || m.perm.concede.has(chave), session: null, loading: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc, from: vi.fn(), storage: { from: () => ({ remove: vi.fn() }) } } }));

class IOFalso {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

const { MuralQuadro } = await import("@/components/mural/MuralQuadro");
const { ReadOnlyScope } = await import("@/components/RequirePermission");
const { AVISO_FALTA_BASE, CHAVE_APARENCIA, CHAVE_MURAL } = await import("@/lib/mural/permissoes");

// ───────────────────────── fixtures ─────────────────────────
const U_COL = "c0a00001-0000-4000-8000-000000000001";
const U_SUB = "50b00001-0000-4000-8000-000000000001";
const U_SUB2 = "50b00002-0000-4000-8000-000000000002";
const COL: MuralColecao = { chave: `id:${U_COL}`, id: U_COL, nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const COL_TXT: MuralColecao = { chave: "txt:Verão antigo", id: null, nome: "Verão antigo", tipo: null, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB: MuralSubcolecao = { id: U_SUB, colecaoId: U_COL, nome: "Fall 1", ordem: 1, semanas: ["1"], datas: { "1": "2026-02-18" }, dataPadrao: null };
const SUB2: MuralSubcolecao = { id: U_SUB2, colecaoId: U_COL, nome: "Fall 2", ordem: 2, semanas: ["1"], datas: { "1": "2026-03-18" }, dataPadrao: null };
function card(over: Partial<MuralCard> = {}): MuralCard {
  return {
    id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: `id:${U_COL}`, subcolecao: "Fall 1", semana: "1", artigoTecido1: "a1",
    reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: {}, fotosReferencia: [], ...over,
  };
}
/** Coleção cadastrada (2 subcoleções, 1 peça sem subcoleção, 1 de subcoleção que não existe) e uma coleção só em texto. */
const CARDS = [
  card({ id: "k1", subcolecao: "Fall 1" }), card({ id: "k2", ref: "2000", subcolecao: "Fall 2" }), card({ id: "k3", ref: "3000", subcolecao: null }),
  card({ id: "k4", ref: "4000", subcolecao: "Fantasma" }), card({ id: "k5", ref: "5000", colecaoChave: "txt:Verão antigo", subcolecao: null }),
];
const entrada = (cards: MuralCard[], subcolecoes: MuralSubcolecao[]): EntradaMural => ({
  colecoes: [COL, COL_TXT], subcolecoes, cards, vagas: [], artigos: { a1: "Viscose Lisa" }, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false,
});
const FAIXAS: FaixaMural[] = organizarMural(entrada(CARDS, [SUB, SUB2]));
/** O mesmo quadro sem o painel "Fall 1" (a subcoleção foi apagada ou o filtro mudou). */
const FAIXAS_SEM_FALL1: FaixaMural[] = organizarMural(entrada(CARDS.filter((c) => c.subcolecao !== "Fall 1"), [SUB2]));

const ap = (alvo: "faixa" | "painel", subcolecaoId: string | null, over: Partial<MuralAparencia> = {}): MuralAparencia => ({
  id: `ap-${alvo}-${subcolecaoId ?? "x"}`, colecaoId: U_COL, subcolecaoId, alvo, corFundo: null, corTitulo: null, fonteTitulo: null, tamanhoTitulo: null, rev: 1, ...over,
});
/** O que o servidor tem guardado (a releitura devolve cópias disto). */
const servidor = { aparencias: [] as MuralAparencia[] };
/** Quantas leituras o quadro fez e, se houver, a porta que as segura. */
const leitura = { n: 0, porta: null as Promise<void> | null };

// ───────────────────────── harness ─────────────────────────
let root: Root | null = null;
let container: HTMLElement | null = null;
let qc: QueryClient;
function Tela({ faixas }: { faixas: FaixaMural[] }) {
  const q = useQuery({
    queryKey: ["mural-dados", "teste"], staleTime: Infinity,
    queryFn: async () => { leitura.n += 1; if (leitura.porta) await leitura.porta; return servidor.aparencias.map((a) => ({ ...a })); },
  });
  return createElement(MuralQuadro as any, { estado: "pronto", faixas, mostrarDatas: true, chavePref: "vista:teste", aparencias: q.data, onTentarDeNovo: () => {} });
}
/** `travada` = a página inteira em "somente leitura" (o `ReadOnlyScope` que `RequirePermission` põe para quem não edita a tela): a opção Aparência + a BASE funcionam MESMO assim. */
const arvore = (faixas: FaixaMural[], travada: boolean): ReactElement =>
  createElement(QueryClientProvider, { client: qc }, createElement(ReadOnlyScope, { value: travada }, createElement(Tela, { faixas })));
/** `leitor` = quem NÃO tem a opção Aparência (mesmo editando o Planejamento, o Desenvolvimento e o Mural); `chaves` = as únicas chaves que a pessoa edita. */
async function montar(opcoes: { leitor?: boolean; faixas?: FaixaMural[]; chaves?: string[]; travada?: boolean } = {}) {
  m.perm.concede = opcoes.chaves ? new Set(opcoes.chaves) : opcoes.leitor ? new Set([CHAVE_MURAL, "criacao_planejamento", "criacao_desenvolvimento"]) : null;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => { root!.render(arvore(opcoes.faixas ?? FAIXAS, opcoes.travada ?? false)); });
  await esperar();
}
const redesenhar = (faixas: FaixaMural[]) => act(() => { root!.render(arvore(faixas, false)); });
const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0)); });

const quadro = () => container!.querySelector<HTMLElement>('[data-testid="mural-quadro"]')!;
const estilo = () => container!.querySelector<HTMLStyleElement>("style[data-mural-aparencia]")!.textContent ?? "";
const pincel = (nome: string) => container!.querySelector<HTMLButtonElement>(`[data-mural-pincel][aria-label="Aparência de ${nome}: mudar cores e letra"]`);
const pinceis = () => Array.from(container!.querySelectorAll<HTMLElement>("[data-mural-pincel]")).map((b) => b.getAttribute("aria-label"));
const janela = () => document.querySelector<HTMLElement>("[data-mural-aparencia-dialog]");
const alerta = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const grupo = (nome: string) => janela()!.querySelector<HTMLElement>(`[role="group"][aria-label="${nome}"]`)!;
const radios = (nome: string) => janela()!.querySelector<HTMLElement>(`[role="radiogroup"][aria-label="${nome}"]`)!;
const marcado = (el: Element | null) => el?.getAttribute("aria-pressed") === "true" || el?.getAttribute("aria-checked") === "true";
const botaoDe = (raiz: ParentNode, texto: string) => Array.from(raiz.querySelectorAll<HTMLButtonElement>("button")).find((b) => (b.textContent ?? "").trim() === texto) ?? null;
const cor = (grp: "Cor de fundo" | "Cor do título", nome: string) => grupo(grp).querySelector<HTMLButtonElement>(`button[aria-label="${nome}"]`)!;
const padrao = (grp: "Cor de fundo" | "Cor do título") => botaoDe(grupo(grp), "Padrão")!;
const fonte = (nome: string) => botaoDe(radios("Fonte do título"), nome)!;
const tamanho = (nome: string) => botaoDe(radios("Tamanho do título"), nome)!;
const salvar = () => botaoDe(janela()!, "Salvar") ?? botaoDe(janela()!, "Salvando…")!;
const voltar = () => botaoDe(janela()!, "Voltar")!;
const voltarAoPadrao = () => botaoDe(janela()!, "Voltar ao padrão")!;
const clicar = (el: Element | null) => { expect(el).not.toBeNull(); act(() => { (el as HTMLElement).click(); }); };
const clicarEEsperar = async (el: Element | null) => { expect(el).not.toBeNull(); await act(async () => { (el as HTMLElement).click(); }); await esperar(); };
function escrever(campo: HTMLInputElement, texto: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => { set.call(campo, texto); campo.dispatchEvent(new Event("input", { bubbles: true })); });
}
const campoCor = (grp: "Cor de fundo" | "Cor do título") => grupo(grp).querySelector<HTMLInputElement>('input[type="color"]')!;
const campoTexto = (grp: "Cor de fundo" | "Cor do título") => grupo(grp).querySelector<HTMLInputElement>('input[type="text"]')!;
const abrir = async (nome: string) => { clicar(pincel(nome)); await esperar(); expect(janela()).not.toBeNull(); };
const chamadas = (nome: string) => m.rpc.mock.calls.filter((c) => c[0] === nome);

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  servidor.aparencias = [];
  m.perm.concede = null;
  leitura.n = 0; leitura.porta = null;
  m.rpc.mockReset();
  for (const f of Object.values(m.toast)) f.mockReset();
  // o servidor de mentira: salvar guarda a linha (rev + 1) e limpar a tira; a releitura devolve o que ficou. Como o de verdade (`_mural_salvar_aparencia_core` e `_mural_limpar_aparencia_core`, 950000), RECUSA com P0409 o `_rev_base` que não é o da
  // linha de agora (0 = alvo sem linha): sem isso nenhum teste provaria que a tela manda o rev certo.
  m.rpc.mockImplementation(async (nome: string, a: Record<string, unknown>) => {
    const mesmo = (x: MuralAparencia) => x.colecaoId === a._colecao_id && x.subcolecaoId === a._subcolecao_id && x.alvo === a._alvo;
    if ((nome === "mural_salvar_aparencia" || nome === "mural_limpar_aparencia") && a._rev_base !== (servidor.aparencias.find(mesmo)?.rev ?? 0)) {
      return { data: null, error: { code: "P0409", message: "conflito_versao: mural_aparencia" } };
    }
    if (nome === "mural_salvar_aparencia") {
      const antes = servidor.aparencias.find(mesmo);
      const nova: MuralAparencia = {
        id: antes?.id ?? "ap-nova", colecaoId: a._colecao_id as string, subcolecaoId: a._subcolecao_id as string | null, alvo: a._alvo as "faixa" | "painel",
        corFundo: a._cor_fundo as string | null, corTitulo: a._cor_titulo as string | null, fonteTitulo: a._fonte_titulo as MuralAparencia["fonteTitulo"], tamanhoTitulo: a._tamanho_titulo as MuralAparencia["tamanhoTitulo"], rev: (antes?.rev ?? 0) + 1,
      };
      servidor.aparencias = [...servidor.aparencias.filter((x) => !mesmo(x)), nova];
      return { data: { id: nova.id, rev: nova.rev }, error: null };
    }
    if (nome === "mural_limpar_aparencia") {
      const existia = servidor.aparencias.some(mesmo);
      servidor.aparencias = servidor.aparencias.filter((x) => !mesmo(x));
      return { data: { removida: existia }, error: null };
    }
    return { data: null, error: { code: "42883", message: `rpc inesperada: ${nome}` } };
  });
});
afterEach(() => {
  act(() => { root?.unmount(); });
  container?.remove();
  root = null; container = null;
  document.body.innerHTML = "";
});

// ───────────────────────── o pincel ─────────────────────────
describe("Mural — o pincel da aparência", () => {
  it("editor: pincel no título da faixa e de cada painel cadastrado, e no painel Sem subcoleção de coleção cadastrada", async () => {
    await montar();
    expect(pinceis().sort()).toEqual([
      "Aparência de FALL 27: mudar cores e letra",
      "Aparência de Fall 1: mudar cores e letra",
      "Aparência de Fall 2: mudar cores e letra",
      "Aparência de Sem subcoleção: mudar cores e letra",
    ].sort());
    const p = pincel("Fall 1")!;
    expect(p.getAttribute("type")).toBe("button");
    expect(p.getAttribute("title")).toBe("Mudar cores e letra");
    // o pincel fica ao lado do título (dentro do mesmo cabeçalho)
    expect(p.closest("header")?.querySelector("h3")?.textContent).toBe("Fall 1");
    expect(pincel("FALL 27")!.closest("section")?.querySelector("h2")?.textContent).toBe("FALL 27");
  });

  it("quem não tem a opção Aparência: nenhum [data-mural-pincel] no quadro", async () => {
    await montar({ leitor: true });
    expect(container!.querySelectorAll("[data-mural-pincel]")).toHaveLength(0);
    // o quadro continua com as marcas dos alvos (a aparência já gravada é vista por todos)
    expect(container!.querySelectorAll("[data-mural-ap]").length).toBeGreaterThan(0);
  });

  it("coleção só em texto e painel de subcoleção não cadastrada não têm pincel, nem para o editor", async () => {
    await montar();
    const faixaTexto = container!.querySelector('[data-mural-tipo="faixa"][data-mural-ancora="faixa:txt:Verão antigo"]')!;
    const painelTexto = container!.querySelector('[data-mural-tipo="painel"][data-mural-ancora="faixa:txt:Verão antigo"]')!;
    const naoCadastrada = container!.querySelector('[data-mural-tipo="painel"][data-mural-ancora^="solta:"]')!;
    for (const el of [faixaTexto, painelTexto, naoCadastrada]) {
      expect(el).not.toBeNull();
      expect(el.querySelector("[data-mural-pincel]")).toBeNull();
      expect(el.getAttribute("data-mural-ap")).toBeNull();
    }
  });

  it("o clique no pincel, depois de arrastar o quadro, não abre a janela (a guarda do arrasto engole o clique)", async () => {
    await montar();
    const fundo = quadro();
    const ponteiro = (tipo: string, x: number, y: number) => act(() => {
      fundo.dispatchEvent(new PointerEvent(tipo, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: tipo === "pointerup" ? 0 : 1, isPrimary: true, clientX: x, clientY: y }));
    });
    ponteiro("pointerdown", 10, 10);
    ponteiro("pointermove", 80, 90);
    ponteiro("pointerup", 80, 90);
    // o navegador manda um clique depois de soltar: ele é engolido e a janela não abre
    act(() => { pincel("Fall 1")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })); });
    await esperar();
    expect(janela()).toBeNull();
    // o clique seguinte (sem arrasto) abre
    act(() => { pincel("Fall 1")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })); });
    await esperar();
    expect(janela()).not.toBeNull();
  });
});

// ───────────────────────── a janela ─────────────────────────
describe("Mural — a janela da aparência", () => {
  it("clicar no pincel abre a janela com o nome do alvo e os valores salvos marcados", async () => {
    servidor.aparencias = [ap("painel", U_SUB, { corFundo: "#1c2742", corTitulo: "#ffffff", fonteTitulo: "playfair", tamanhoTitulo: "G", rev: 3 })];
    await montar();
    await abrir("Fall 1");
    expect(janela()!.textContent).toContain("Aparência — Fall 1");
    expect(marcado(cor("Cor de fundo", "Navy"))).toBe(true);
    expect(marcado(cor("Cor de fundo", "Branco"))).toBe(false);
    expect(marcado(padrao("Cor de fundo"))).toBe(false);
    expect(marcado(cor("Cor do título", "Branco"))).toBe(true);
    expect(marcado(fonte("Playfair Display"))).toBe(true);
    expect(marcado(fonte("Outfit"))).toBe(false);
    expect(marcado(tamanho("G"))).toBe(true);
    expect(marcado(tamanho("M"))).toBe(false);
    // as 12 cores de fundo, as 8 do título, as 8 fontes e os 4 tamanhos
    expect(grupo("Cor de fundo").querySelectorAll("button[aria-pressed]").length).toBe(13);   // Padrão + 12
    expect(grupo("Cor do título").querySelectorAll("button[aria-pressed]").length).toBe(9);   // Padrão + 8
    expect(radios("Fonte do título").querySelectorAll('[role="radio"]')).toHaveLength(8);
    expect(radios("Tamanho do título").querySelectorAll('[role="radio"]').length).toBe(4);
  });

  it("sem aparência salva: Padrão marcado nas duas cores, fonte nula marca Outfit e tamanho nulo marca M; cada opção de fonte é escrita na própria fonte", async () => {
    await montar();
    await abrir("Fall 2");
    expect(janela()!.textContent).toContain("Aparência — Fall 2");
    expect(marcado(padrao("Cor de fundo"))).toBe(true);
    expect(marcado(padrao("Cor do título"))).toBe(true);
    expect(marcado(fonte("Outfit"))).toBe(true);
    expect(marcado(tamanho("M"))).toBe(true);
    expect(fonte("Bebas Neue").style.fontFamily).toContain("Bebas Neue");
    expect(fonte("Caveat").style.fontFamily).toContain("Caveat");
    // a cor das bolinhas vem do estilo (sem hex no componente)
    expect(cor("Cor de fundo", "Navy").style.backgroundColor).not.toBe("");
  });

  it("a janela do título da faixa chama-se pelo nome da coleção, e a do painel Sem subcoleção, por esse nome", async () => {
    await montar();
    await abrir("FALL 27");
    expect(janela()!.textContent).toContain("Aparência — FALL 27");
    clicar(voltar());
    await esperar();
    expect(janela()).toBeNull();
    await abrir("Sem subcoleção");
    expect(janela()!.textContent).toContain("Aparência — Sem subcoleção");
  });

  it("a janela não é modal: não há película, o quadro não fica escondido nem travado, e clicar fora não fecha", async () => {
    await montar();
    await abrir("Fall 1");
    expect(document.querySelector(".bg-black\\/80")).toBeNull();                       // a película do DialogOverlay
    expect(document.body.style.pointerEvents).not.toBe("none");
    expect(quadro().closest('[aria-hidden="true"]')).toBeNull();
    expect(janela()!.getAttribute("data-state")).toBe("open");
    // um clique (e um arrasto) no quadro, e o foco que sai da janela: nada fecha
    act(() => { quadro().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 2, pointerType: "mouse", button: 0, buttons: 1, isPrimary: true, clientX: 5, clientY: 5 })); });
    act(() => { quadro().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerId: 2, pointerType: "mouse", button: 0, buttons: 0, isPrimary: true, clientX: 5, clientY: 5 })); });
    act(() => { quadro().dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })); });
    act(() => { quadro().focus(); document.body.dispatchEvent(new FocusEvent("focusin", { bubbles: true })); });
    await esperar();
    expect(janela()).not.toBeNull();
  });

  it("com a janela aberta o quadro leva data-mural-aparencia-aberta; fechou, o atributo sai", async () => {
    await montar();
    expect(quadro().hasAttribute("data-mural-aparencia-aberta")).toBe(false);
    await abrir("Fall 1");
    expect(quadro().hasAttribute("data-mural-aparencia-aberta")).toBe(true);
    clicar(voltar());
    await esperar();
    expect(janela()).toBeNull();
    expect(quadro().hasAttribute("data-mural-aparencia-aberta")).toBe(false);
  });

  it("com a janela aberta, outro clique de pincel (o teclado passa pelo CSS) não troca o alvo nem joga fora o rascunho", async () => {
    await montar();
    await abrir("Fall 1");
    clicar(cor("Cor de fundo", "Navy"));
    clicar(pincel("Fall 2"));
    await esperar();
    expect(janela()!.textContent).toContain("Aparência — Fall 1");
    expect(marcado(cor("Cor de fundo", "Navy"))).toBe(true);
    expect(estilo()).toContain(`painel:${U_COL}:${U_SUB}`);
  });
});

// ───────────────────────── a prévia ─────────────────────────
describe("Mural — a prévia ao vivo", () => {
  it("escolher fundo, cor do título, fonte e tamanho muda o <style> do quadro na hora e NÃO chama nenhuma RPC", async () => {
    await montar();
    await abrir("Fall 1");
    expect(estilo()).toBe("");
    clicar(cor("Cor de fundo", "Navy"));
    // as cores andam em par: o título ganha a tinta de maior contraste (o Branco)
    expect(estilo()).toBe(`[data-mural-ap="painel:${U_COL}:${U_SUB}"]{--mural-painel-fundo:#1c2742;--mural-painel-titulo-cor:#ffffff;--mural-painel-tinta:#ffffff;--mural-painel-tinta-suave:color-mix(in srgb,#ffffff 70%,transparent)}`);
    expect(marcado(cor("Cor do título", "Branco"))).toBe(true);
    clicar(cor("Cor do título", "Dourado"));
    expect(estilo()).toContain("--mural-painel-titulo-cor:#8a6a1f");
    expect(estilo()).toContain("--mural-painel-fundo:#1c2742");
    clicar(fonte("Bebas Neue"));
    expect(estilo()).toContain('--mural-painel-titulo-fonte:"Bebas Neue", Impact, sans-serif;--mural-painel-titulo-peso:400');
    clicar(tamanho("GG"));
    expect(estilo()).toContain("--mural-painel-titulo-tam:2.125rem");
    expect(m.rpc).not.toHaveBeenCalled();
    expect(leitura.n).toBe(1);
    // só o alvo da janela muda: os outros painéis e a faixa seguem sem regra
    expect(estilo().match(/\[data-mural-ap=/g)).toHaveLength(1);
  });

  it("escolher só a cor do título com o fundo no Padrão põe o Branco no fundo; escolher Padrão em uma zera as duas", async () => {
    await montar();
    await abrir("Fall 1");
    clicar(cor("Cor do título", "Vinho"));
    expect(marcado(cor("Cor de fundo", "Branco"))).toBe(true);
    expect(estilo()).toContain("--mural-painel-fundo:#ffffff;--mural-painel-titulo-cor:#6b1f33");
    clicar(padrao("Cor do título"));
    expect(estilo()).toBe("");
    expect(marcado(padrao("Cor de fundo"))).toBe(true);
    expect(marcado(padrao("Cor do título"))).toBe(true);
  });

  it("cor livre: o seletor de cor e o campo #rrggbb entram no rascunho; texto inválido não entra e mostra o formato", async () => {
    await montar();
    await abrir("Fall 1");
    escrever(campoCor("Cor de fundo"), "#336699");
    expect(estilo()).toContain("--mural-painel-fundo:#336699");
    expect(estilo()).toContain("--mural-painel-titulo-cor:#ffffff");   // o par veio junto
    escrever(campoTexto("Cor do título"), " #AABBCC ");
    expect(estilo()).toContain("--mural-painel-titulo-cor:#aabbcc");
    expect(grupo("Cor do título").textContent).not.toContain("Use o formato #rrggbb");
    // inválido: nada muda no quadro e o campo avisa
    escrever(campoTexto("Cor do título"), "azul");
    expect(estilo()).toContain("--mural-painel-titulo-cor:#aabbcc");
    expect(grupo("Cor do título").textContent).toContain("Use o formato #rrggbb");
    expect(m.rpc).not.toHaveBeenCalled();
    // voltar ao válido tira o aviso
    escrever(campoTexto("Cor do título"), "#123456");
    expect(estilo()).toContain("--mural-painel-titulo-cor:#123456");
    expect(grupo("Cor do título").textContent).not.toContain("Use o formato #rrggbb");
  });

  it("escolher uma cor da paleta mostra o #rrggbb dela no campo de texto", async () => {
    await montar();
    await abrir("Fall 1");
    clicar(cor("Cor de fundo", "Terracota"));
    expect(campoTexto("Cor de fundo").value).toBe("#b5533c");
    expect(campoCor("Cor de fundo").value).toBe("#b5533c");
    clicar(padrao("Cor de fundo"));
    expect(campoTexto("Cor de fundo").value).toBe("");
  });

  it("aviso de contraste: título #777777 em fundo #ffffff no painel traz os dois números e NÃO desabilita o Salvar; na faixa (limiar 3) não avisa", async () => {
    await montar();
    await abrir("Fall 1");
    expect(janela()!.querySelector('[role="status"]')).toBeNull();
    clicar(cor("Cor de fundo", "Branco"));
    escrever(campoTexto("Cor do título"), "#777777");
    const aviso = janela()!.querySelector<HTMLElement>('[role="status"]')!;
    expect(aviso).not.toBeNull();
    expect(aviso.textContent).toContain("O título pode ficar difícil de ler sobre este fundo");
    expect(aviso.textContent).toContain("contraste 4,4:1");   // 4,478 sem arredondar para cima: nunca "4,5:1" abaixo de "4,5:1"
    expect(aviso.textContent).toContain("o recomendado é 4,5:1");
    expect(salvar().disabled).toBe(false);
    // tamanho grande (G) baixa o limiar para 3: o aviso some
    clicar(tamanho("G"));
    expect(janela()!.querySelector('[role="status"]')).toBeNull();
  });

  it("na faixa o aviso usa o limiar 3: #959595 no branco avisa (2,9), #777777 não", async () => {
    await montar();
    await abrir("FALL 27");
    clicar(cor("Cor de fundo", "Branco"));
    escrever(campoTexto("Cor do título"), "#777777");
    expect(janela()!.querySelector('[role="status"]')).toBeNull();
    escrever(campoTexto("Cor do título"), "#959595");
    const aviso = janela()!.querySelector<HTMLElement>('[role="status"]')!;
    expect(aviso.textContent).toContain("contraste 2,9:1");
    expect(aviso.textContent).toContain("o recomendado é 3,0:1");
  });
});

// ───────────────────────── salvar, voltar ao padrão, fechar ─────────────────────────
describe("Mural — Salvar, Voltar ao padrão e fechar", () => {
  it("Salvar começa desabilitado; Voltar ao padrão também (o rascunho já é o padrão) e só habilita quando há algo a voltar", async () => {
    await montar();
    await abrir("Fall 1");
    expect(salvar().disabled).toBe(true);
    expect(voltarAoPadrao().disabled).toBe(true);
    expect(voltarAoPadrao().getAttribute("class")).toContain("outline");
    expect(salvar().getAttribute("class")).toContain("ml-auto");
    clicar(tamanho("G"));
    expect(salvar().disabled).toBe(false);
    expect(voltarAoPadrao().disabled).toBe(false);
    clicar(tamanho("M"));
    expect(salvar().disabled).toBe(true);
    expect(voltarAoPadrao().disabled).toBe(true);
  });

  it("clicar em Outfit e em M grava nulo: sem linha salva, escolher Outfit e M não habilita o Salvar nem põe regra no <style>", async () => {
    await montar();
    await abrir("Fall 1");
    clicar(fonte("Outfit"));
    clicar(tamanho("M"));
    expect(salvar().disabled).toBe(true);
    expect(estilo()).toBe("");
    expect(marcado(fonte("Outfit"))).toBe(true);
    expect(marcado(tamanho("M"))).toBe(true);
  });

  it("com fonte Playfair salva, escolher Outfit manda _fonte_titulo null (e a cor continua)", async () => {
    servidor.aparencias = [ap("painel", U_SUB, { corFundo: "#1c2742", corTitulo: "#ffffff", fonteTitulo: "playfair", rev: 2 })];
    await montar();
    await abrir("Fall 1");
    clicar(fonte("Outfit"));
    expect(salvar().disabled).toBe(false);
    await clicarEEsperar(salvar());
    expect(m.rpc).toHaveBeenCalledWith("mural_salvar_aparencia", { _colecao_id: U_COL, _subcolecao_id: U_SUB, _alvo: "painel", _cor_fundo: "#1c2742", _cor_titulo: "#ffffff", _fonte_titulo: null, _tamanho_titulo: null, _rev_base: 2 });
  });

  it("Salvar chama mural_salvar_aparencia com o alvo, os 4 valores e o rev_base, ESPERA a releitura e só então fecha", async () => {
    servidor.aparencias = [ap("painel", U_SUB, { tamanhoTitulo: "P", rev: 3 })];
    await montar();
    await abrir("Fall 1");
    clicar(cor("Cor de fundo", "Navy"));
    clicar(fonte("Playfair Display"));
    clicar(tamanho("G"));
    expect(estilo()).toContain("--mural-painel-fundo:#1c2742");
    const leiturasAntes = leitura.n;
    let liberar!: () => void;
    leitura.porta = new Promise<void>((r) => { liberar = r; });   // a releitura fica presa até o teste soltar
    await act(async () => { salvar().click(); });
    await esperar();
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("mural_salvar_aparencia", { _colecao_id: U_COL, _subcolecao_id: U_SUB, _alvo: "painel", _cor_fundo: "#1c2742", _cor_titulo: "#ffffff", _fonte_titulo: "playfair", _tamanho_titulo: "G", _rev_base: 3 });
    // a gravação foi, mas a releitura não chegou: a janela ainda está aberta e a prévia ainda vale
    expect(leitura.n).toBe(leiturasAntes + 1);
    expect(janela()).not.toBeNull();
    expect(salvar().textContent).toBe("Salvando…");
    expect(salvar().disabled).toBe(true);
    expect(estilo()).toContain("--mural-painel-fundo:#1c2742");
    // a releitura chega: a janela fecha e o quadro mostra a aparência GRAVADA (sem prévia)
    liberar();
    await esperar();
    expect(janela()).toBeNull();
    expect(estilo()).toContain(`[data-mural-ap="painel:${U_COL}:${U_SUB}"]{--mural-painel-fundo:#1c2742;--mural-painel-titulo-cor:#ffffff;--mural-painel-titulo-fonte:"Playfair Display", Georgia, serif;--mural-painel-titulo-peso:600;--mural-painel-titulo-tam:1.625rem`);
    expect(quadro().hasAttribute("data-mural-aparencia-aberta")).toBe(false);
  });

  it("ao salvar, o quadro NUNCA passa por um instante com a janela fechada e a aparência de antes (nada pisca): a janela só fecha com o dado gravado já na tela", async () => {
    await montar();
    await abrir("Fall 1");
    clicar(cor("Cor de fundo", "Navy"));
    const comPrevia = estilo();
    expect(comPrevia).toContain("--mural-painel-fundo:#1c2742");
    // todo estado do DOM visto depois do clique em Salvar: cada mutação (a leitura nova, o fechar) é observada à parte, em tarefas diferentes
    const vistos: Array<{ aberta: boolean; estilo: string }> = [];
    const observador = new MutationObserver(() => { vistos.push({ aberta: janela() !== null, estilo: estilo() }); });
    observador.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
    await clicarEEsperar(salvar());
    await esperar();
    observador.disconnect();
    expect(janela()).toBeNull();
    expect(vistos.length).toBeGreaterThan(0);
    // com a janela já fechada, o quadro mostra SEMPRE a aparência gravada (a mesma da prévia): nunca "" (a de antes)
    for (const v of vistos.filter((x) => !x.aberta)) expect(v.estilo).toBe(comPrevia);
  });

  it("a primeira aparência de um alvo sem linha manda _rev_base 0; a faixa manda _subcolecao_id null e _alvo faixa", async () => {
    await montar();
    await abrir("FALL 27");
    clicar(tamanho("GG"));
    await clicarEEsperar(salvar());
    expect(m.rpc).toHaveBeenCalledWith("mural_salvar_aparencia", { _colecao_id: U_COL, _subcolecao_id: null, _alvo: "faixa", _cor_fundo: null, _cor_titulo: null, _fonte_titulo: null, _tamanho_titulo: "GG", _rev_base: 0 });
    expect(janela()).toBeNull();
    expect(estilo()).toBe(`[data-mural-ap="faixa:${U_COL}"]{--mural-faixa-titulo-tam:3.25rem}`);
  });

  it("o painel Sem subcoleção grava com _subcolecao_id null e _alvo painel", async () => {
    await montar();
    await abrir("Sem subcoleção");
    clicar(fonte("Caveat"));
    await clicarEEsperar(salvar());
    expect(m.rpc).toHaveBeenCalledWith("mural_salvar_aparencia", { _colecao_id: U_COL, _subcolecao_id: null, _alvo: "painel", _cor_fundo: null, _cor_titulo: null, _fonte_titulo: "caveat", _tamanho_titulo: null, _rev_base: 0 });
    expect(estilo()).toContain(`[data-mural-ap="painel:${U_COL}:"]{--mural-painel-titulo-fonte:"Caveat", cursive;--mural-painel-titulo-peso:700}`);
  });

  it("Voltar ao padrão só zera o rascunho (a prévia tira a regra, 0 chamadas); o Salvar chama mural_limpar_aparencia com o rev_base", async () => {
    servidor.aparencias = [ap("painel", U_SUB, { corFundo: "#1c2742", corTitulo: "#ffffff", fonteTitulo: "playfair", tamanhoTitulo: "G", rev: 3 })];
    await montar();
    expect(estilo()).toContain(`painel:${U_COL}:${U_SUB}`);
    await abrir("Fall 1");
    expect(voltarAoPadrao().disabled).toBe(false);
    expect(salvar().disabled).toBe(true);   // ainda é o que está salvo
    clicar(voltarAoPadrao());
    expect(m.rpc).not.toHaveBeenCalled();
    expect(estilo()).toBe("");   // a prévia (4 nulos) TIRA a regra do alvo
    expect(marcado(padrao("Cor de fundo"))).toBe(true);
    expect(marcado(fonte("Outfit"))).toBe(true);
    expect(marcado(tamanho("M"))).toBe(true);
    expect(voltarAoPadrao().disabled).toBe(true);
    expect(salvar().disabled).toBe(false);
    await clicarEEsperar(salvar());
    expect(chamadas("mural_limpar_aparencia")).toHaveLength(1);
    expect(m.rpc).toHaveBeenCalledWith("mural_limpar_aparencia", { _colecao_id: U_COL, _subcolecao_id: U_SUB, _alvo: "painel", _rev_base: 3 });
    expect(chamadas("mural_salvar_aparencia")).toHaveLength(0);
    expect(janela()).toBeNull();
    expect(estilo()).toBe("");
  });

  it("fechar com mudança pede 'Descartar alterações?'; confirmar tira a prévia e o quadro volta ao que estava; 'Continuar editando' mantém tudo", async () => {
    servidor.aparencias = [ap("painel", U_SUB, { tamanhoTitulo: "P", rev: 1 })];
    await montar();
    const salvo = estilo();
    await abrir("Fall 1");
    expect(janela()!.textContent).not.toContain("alterações não salvas");
    clicar(cor("Cor de fundo", "Navy"));
    expect(janela()!.textContent).toContain("alterações não salvas");
    clicar(voltar());
    await esperar();
    expect(alerta()!.textContent).toContain("Descartar alterações?");
    // continuar editando: a janela, o rascunho e a prévia ficam
    clicar(botaoDe(alerta()!, "Continuar editando"));
    await esperar();
    expect(alerta()).toBeNull();
    expect(janela()).not.toBeNull();
    expect(estilo()).toContain("--mural-painel-fundo:#1c2742");
    // descartar: fecha, a prévia sai e o quadro volta ao que estava salvo
    clicar(voltar());
    await esperar();
    clicar(botaoDe(alerta()!, "Descartar"));
    await esperar();
    await esperar();
    expect(janela()).toBeNull();
    expect(estilo()).toBe(salvo);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("o Esc e o × também passam pelo 'Descartar alterações?' quando há mudança; sem mudança fecham direto", async () => {
    await montar();
    await abrir("Fall 1");
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    await esperar();
    expect(janela()).toBeNull();   // sem mudança: fecha direto
    await abrir("Fall 1");
    clicar(tamanho("G"));
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    await esperar();
    expect(alerta()).not.toBeNull();
    expect(janela()).not.toBeNull();
    clicar(botaoDe(alerta()!, "Continuar editando"));
    await esperar();
    clicar(janela()!.querySelector('button[class*="absolute right-4"]'));   // o × do DialogContent
    await esperar();
    expect(alerta()).not.toBeNull();
  });

  it("o Esc que larga um gesto do quadro (peça, adesivo, alça) NÃO fecha nem pergunta: é do gesto (final-B B1)", async () => {
    await montar();
    await abrir("Fall 1");
    clicar(tamanho("G"));
    // o quadro, no meio de um arrasto, marca o Esc com `preventDefault` na captura da janela (`useVistaQuadro`): chega à janela de aparência já "cancelado"
    const doGesto = (e: Event) => e.preventDefault();
    window.addEventListener("keydown", doGesto, true);
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    await esperar();
    window.removeEventListener("keydown", doGesto, true);
    expect(alerta()).toBeNull();
    expect(janela()).not.toBeNull();
    expect(marcado(tamanho("G"))).toBe(true);
    // sem gesto, o Esc volta a perguntar
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    await esperar();
    expect(alerta()).not.toBeNull();
  });

  it("fechar sem mudança fecha direto, sem pergunta e sem chamada", async () => {
    await montar();
    await abrir("Fall 1");
    clicar(voltar());
    await esperar();
    expect(alerta()).toBeNull();
    expect(janela()).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

// ───────────────────────── conflito, erro e o que muda por fora ─────────────────────────
describe("Mural — conflito de versão, outros erros e o dado novo com a janela aberta", () => {
  it("P0409: a janela fica aberta, mostra o aviso, mantém o rascunho e a prévia; o 2º Salvar usa o rev novo", async () => {
    servidor.aparencias = [ap("painel", U_SUB, { tamanhoTitulo: "P", rev: 3 })];
    await montar();
    await abrir("Fall 1");
    clicar(cor("Cor de fundo", "Navy"));
    // enquanto a pessoa decidia, OUTRA pessoa salvou (rev 4): o servidor recusa o rev 3
    servidor.aparencias = [ap("painel", U_SUB, { tamanhoTitulo: "GG", rev: 4 })];
    m.rpc.mockImplementationOnce(async () => ({ data: null, error: { code: "P0409", message: "conflito_versao: mural_aparencia" } }));
    await clicarEEsperar(salvar());
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc.mock.calls[0][1]).toMatchObject({ _rev_base: 3 });
    expect(m.toast.error).toHaveBeenCalledWith("Outra pessoa mudou esta aparência agora há pouco. Confira no quadro e salve de novo.", expect.anything());
    // a janela, o rascunho e a prévia continuam (o "manter o meu"); a releitura trouxe o rev 4 sem esperar o Realtime
    expect(janela()).not.toBeNull();
    expect(marcado(cor("Cor de fundo", "Navy"))).toBe(true);
    expect(estilo()).toContain("--mural-painel-fundo:#1c2742");
    expect(salvar().disabled).toBe(false);
    expect(leitura.n).toBeGreaterThanOrEqual(2);
    await clicarEEsperar(salvar());
    expect(m.rpc).toHaveBeenCalledTimes(2);
    expect(m.rpc.mock.calls[1][1]).toMatchObject({ _rev_base: 4, _cor_fundo: "#1c2742" });
    expect(janela()).toBeNull();
  });

  it("outro erro: aviso por mensagemErro, a janela e o rascunho ficam como estão", async () => {
    await montar();
    await abrir("Fall 1");
    clicar(cor("Cor de fundo", "Navy"));
    m.rpc.mockImplementationOnce(async () => ({ data: null, error: { code: "P0001", message: "mural_aparencia_invalida: cor_fundo" } }));
    await clicarEEsperar(salvar());
    expect(m.toast.error).toHaveBeenCalledWith("Cor inválida. Escolha uma cor da paleta ou use o formato #rrggbb.", expect.anything());
    expect(janela()).not.toBeNull();
    expect(estilo()).toContain("--mural-painel-fundo:#1c2742");
    expect(salvar().disabled).toBe(false);
  });

  it("com a janela aberta e SEM mudança, a aparência nova vinda do servidor refaz o rascunho e o Salvar manda o rev novo", async () => {
    await montar();
    await abrir("Fall 1");
    expect(marcado(tamanho("M"))).toBe(true);
    // outra pessoa salva o tamanho G (rev 1): a janela (sem mudança) se refaz, base e rev
    servidor.aparencias = [ap("painel", U_SUB, { tamanhoTitulo: "G", rev: 1 })];
    await act(async () => { await qc.invalidateQueries({ queryKey: ["mural-dados"] }); });
    await esperar();
    expect(marcado(tamanho("G"))).toBe(true);
    expect(salvar().disabled).toBe(true);
    // a pessoa mexe DEPOIS de ver o que a outra salvou: o rascunho começa no rev 1, e é isso que o servidor aceita
    clicar(tamanho("GG"));
    await clicarEEsperar(salvar());
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc.mock.calls[0][1]).toMatchObject({ _tamanho_titulo: "GG", _rev_base: 1 });
    expect(m.toast.error).not.toHaveBeenCalled();
    expect(servidor.aparencias[0]).toMatchObject({ tamanhoTitulo: "GG", rev: 2 });
    expect(janela()).toBeNull();
  });

  // Debugger E1 / C-033: duas pessoas salvam o MESMO alvo e a última apagava a outra sem aviso, porque o Salvar mandava o rev de AGORA (o que o Realtime já tinha trazido).
  describe("duas pessoas no mesmo alvo (C-033)", () => {
    /** O Realtime traz a gravação da outra pessoa com a janela já aberta e o rascunho sujo (a releitura chega em até 0,8 s). */
    async function outraPessoaSalva(nova: MuralAparencia) {
      servidor.aparencias = [nova];
      await act(async () => { await qc.invalidateQueries({ queryKey: ["mural-dados"] }); });
      await esperar();
    }

    it("o Realtime traz a outra gravação com o rascunho SUJO: o rascunho fica, o Salvar manda o rev de quando ele começou, o servidor recusa e NADA é apagado", async () => {
      await montar();
      await abrir("Fall 1");
      clicar(tamanho("G"));                                        // A mexe só no tamanho (rascunho começou sem linha: rev 0)
      await outraPessoaSalva(ap("painel", U_SUB, { corFundo: "#1c2742", corTitulo: "#ffffff", rev: 1 }));   // B salva a cor e o Realtime chega
      expect(marcado(tamanho("G"))).toBe(true);                    // o rascunho de A ficou
      await clicarEEsperar(salvar());
      // ia com o rev de AGORA (1) e apagava a cor de B em silêncio; agora vai com o de quando começou (0)
      expect(m.rpc).toHaveBeenCalledTimes(1);
      expect(m.rpc.mock.calls[0][1]).toMatchObject({ _rev_base: 0, _tamanho_titulo: "G" });
      expect(m.toast.error).toHaveBeenCalledWith("Outra pessoa mudou esta aparência agora há pouco. Confira no quadro e salve de novo.", expect.anything());
      expect(servidor.aparencias[0]).toMatchObject({ corFundo: "#1c2742", tamanhoTitulo: null, rev: 1 });   // a cor de B continua no servidor
      // a janela, o rascunho e a prévia ficam
      expect(janela()).not.toBeNull();
      expect(marcado(tamanho("G"))).toBe(true);
      expect(salvar().disabled).toBe(false);
    });

    it("o OUTRO caminho: a tela ainda tem a linha velha (o Realtime não chegou) — o Salvar é recusado, a releitura que a própria recusa dispara traz o rev novo, e o Salvar seguinte grava por cima", async () => {
      await montar();
      await abrir("Fall 1");
      clicar(tamanho("G"));
      // B grava no servidor e a tela de A NÃO é avisada: ela ainda acha que o alvo não tem linha (rev 0)
      servidor.aparencias = [ap("painel", U_SUB, { corFundo: "#1c2742", corTitulo: "#ffffff", rev: 1 })];
      await clicarEEsperar(salvar());
      expect(m.rpc).toHaveBeenCalledTimes(1);
      expect(m.rpc.mock.calls[0][1]).toMatchObject({ _rev_base: 0, _tamanho_titulo: "G" });
      expect(m.toast.error).toHaveBeenCalledWith("Outra pessoa mudou esta aparência agora há pouco. Confira no quadro e salve de novo.", expect.anything());
      expect(servidor.aparencias[0]).toMatchObject({ corFundo: "#1c2742", tamanhoTitulo: null, rev: 1 });   // a cor de B continua
      expect(janela()).not.toBeNull();
      expect(marcado(tamanho("G"))).toBe(true);
      await clicarEEsperar(salvar());                              // a releitura já trouxe o rev 1: grava por cima, sem recusar de novo
      expect(m.rpc).toHaveBeenCalledTimes(2);
      expect(m.rpc.mock.calls[1][1]).toMatchObject({ _rev_base: 1, _tamanho_titulo: "G" });
      expect(m.toast.error).toHaveBeenCalledTimes(1);
      expect(servidor.aparencias[0]).toMatchObject({ tamanhoTitulo: "G", rev: 2 });
      expect(janela()).toBeNull();
    });

    it("depois do aviso, o Salvar seguinte grava POR CIMA, com o rev que a janela viu ao avisar", async () => {
      await montar();
      await abrir("Fall 1");
      clicar(tamanho("G"));
      await outraPessoaSalva(ap("painel", U_SUB, { corFundo: "#1c2742", corTitulo: "#ffffff", rev: 1 }));
      await clicarEEsperar(salvar());
      expect(m.rpc).toHaveBeenCalledTimes(1);
      await clicarEEsperar(salvar());
      expect(m.rpc).toHaveBeenCalledTimes(2);
      expect(m.rpc.mock.calls[1][1]).toMatchObject({ _rev_base: 1, _tamanho_titulo: "G" });
      expect(servidor.aparencias[0]).toMatchObject({ tamanhoTitulo: "G", rev: 2 });
      expect(m.toast.success).toHaveBeenCalledWith("Aparência salva.");
      expect(janela()).toBeNull();
    });

    it("uma 3ª gravação depois do aviso e antes do 2º Salvar: o 2º Salvar volta a ser recusado (quem viu o aviso viu a versão de antes)", async () => {
      await montar();
      await abrir("Fall 1");
      clicar(tamanho("G"));
      await outraPessoaSalva(ap("painel", U_SUB, { corFundo: "#1c2742", corTitulo: "#ffffff", rev: 1 }));
      await clicarEEsperar(salvar());                              // aviso; a janela agora vale o rev 1
      await outraPessoaSalva(ap("painel", U_SUB, { corFundo: "#5b6b3a", corTitulo: "#ffffff", rev: 2 }));    // C salva no meio
      await clicarEEsperar(salvar());
      expect(m.rpc).toHaveBeenCalledTimes(2);
      expect(m.rpc.mock.calls[1][1]).toMatchObject({ _rev_base: 1 });
      expect(m.toast.error).toHaveBeenCalledTimes(2);              // recusado de novo, com aviso
      expect(servidor.aparencias[0]).toMatchObject({ corFundo: "#5b6b3a", rev: 2 });   // a cor de C continua
      expect(janela()).not.toBeNull();
      await clicarEEsperar(salvar());                              // agora sim: viu o aviso 2 e a versão 2
      expect(m.rpc.mock.calls[2][1]).toMatchObject({ _rev_base: 2, _tamanho_titulo: "G" });
      expect(janela()).toBeNull();
    });

    it("a outra pessoa apagou a aparência (Voltar ao padrão) com o meu rascunho sujo: recusa, e depois salvo por cima (rev 0)", async () => {
      servidor.aparencias = [ap("painel", U_SUB, { tamanhoTitulo: "P", rev: 3 })];
      await montar();
      await abrir("Fall 1");
      clicar(tamanho("G"));
      servidor.aparencias = [];
      await act(async () => { await qc.invalidateQueries({ queryKey: ["mural-dados"] }); });
      await esperar();
      await clicarEEsperar(salvar());
      expect(m.rpc.mock.calls[0][1]).toMatchObject({ _rev_base: 3 });
      expect(m.toast.error).toHaveBeenCalledTimes(1);
      await clicarEEsperar(salvar());
      expect(m.rpc.mock.calls[1][1]).toMatchObject({ _rev_base: 0, _tamanho_titulo: "G" });
      expect(janela()).toBeNull();
    });

    it("o rascunho que volta a ser IGUAL ao gravado adota o rev de agora: nenhum aviso à toa na mudança seguinte", async () => {
      await montar();
      await abrir("Fall 1");
      clicar(tamanho("G"));
      await outraPessoaSalva(ap("painel", U_SUB, { tamanhoTitulo: "P", rev: 1 }));
      clicar(tamanho("P"));                                        // igual ao que o servidor tem: sem mudança
      expect(salvar().disabled).toBe(true);
      clicar(tamanho("GG"));                                       // muda DEPOIS de ver a versão 1
      await clicarEEsperar(salvar());
      expect(m.rpc.mock.calls[0][1]).toMatchObject({ _rev_base: 1, _tamanho_titulo: "GG" });
      expect(m.toast.error).not.toHaveBeenCalled();
      expect(janela()).toBeNull();
    });

    it("a outra pessoa salvou o MESMO que o rascunho tem: nada a avisar, fica sem mudança e o Salvar seguinte usa o rev novo", async () => {
      await montar();
      await abrir("Fall 1");
      clicar(tamanho("G"));
      await outraPessoaSalva(ap("painel", U_SUB, { tamanhoTitulo: "G", rev: 1 }));
      expect(salvar().disabled).toBe(true);                        // o servidor já tem o que eu queria
      clicar(tamanho("GG"));
      await clicarEEsperar(salvar());
      expect(m.rpc.mock.calls[0][1]).toMatchObject({ _rev_base: 1, _tamanho_titulo: "GG" });
      expect(m.toast.error).not.toHaveBeenCalled();
    });

    it("'Voltar ao padrão' também manda o rev de quando o rascunho começou (mural_limpar_aparencia recusa o velho)", async () => {
      servidor.aparencias = [ap("painel", U_SUB, { tamanhoTitulo: "P", rev: 1 })];
      await montar();
      await abrir("Fall 1");
      clicar(voltarAoPadrao());
      await outraPessoaSalva(ap("painel", U_SUB, { tamanhoTitulo: "GG", rev: 2 }));
      await clicarEEsperar(salvar());
      expect(chamadas("mural_limpar_aparencia")).toHaveLength(1);
      expect(chamadas("mural_limpar_aparencia")[0][1]).toMatchObject({ _rev_base: 1 });
      expect(servidor.aparencias).toHaveLength(1);                 // a gravação de B não foi apagada
      expect(m.toast.error).toHaveBeenCalledWith("Outra pessoa mudou esta aparência agora há pouco. Confira no quadro e salve de novo.", expect.anything());
      await clicarEEsperar(salvar());
      expect(chamadas("mural_limpar_aparencia")[1][1]).toMatchObject({ _rev_base: 2 });
      expect(servidor.aparencias).toHaveLength(0);
    });
  });

  it("o alvo sai do quadro com a janela aberta: a janela fecha e a prévia é limpa", async () => {
    await montar();
    await abrir("Fall 1");
    clicar(cor("Cor de fundo", "Navy"));
    expect(estilo()).toContain("--mural-painel-fundo");
    redesenhar(FAIXAS_SEM_FALL1);
    await esperar();
    expect(janela()).toBeNull();
    expect(estilo()).toBe("");
    expect(quadro().hasAttribute("data-mural-aparencia-aberta")).toBe(false);
    expect(pincel("Fall 1")).toBeNull();
    // e voltando o painel, a prévia de antes não reaparece
    redesenhar(FAIXAS);
    await esperar();
    expect(estilo()).toBe("");
    expect(janela()).toBeNull();
  });

  it("a janela é de quem edita: o leitor nunca a abre (sem pincel) e o quadro dele mostra a aparência gravada", async () => {
    servidor.aparencias = [ap("faixa", null, { corFundo: "#f5efe6", corTitulo: "#1a1a1a", rev: 1 })];
    await montar({ leitor: true });
    expect(estilo()).toContain(`[data-mural-ap="faixa:${U_COL}"]{--mural-faixa-fundo:#f5efe6;--mural-faixa-titulo-cor:#1a1a1a}`);
    expect(container!.querySelectorAll("[data-mural-pincel]")).toHaveLength(0);
    expect(janela()).toBeNull();
  });
});

// ───────────────────────── a opção Aparência (23/dez): os 3 estados ─────────────────────────
describe("Mural — o pincel obedece a opção Aparência do Mural (+ a BASE: editar o Planejamento ou o Desenvolvimento)", () => {
  it("SEM a opção: nenhum pincel, mesmo editando o Mural, o Planejamento e o Desenvolvimento; a aparência gravada aparece a todos", async () => {
    servidor.aparencias = [ap("faixa", null, { corFundo: "#f5efe6", corTitulo: "#1a1a1a", rev: 1 })];
    await montar({ leitor: true });
    expect(pinceis()).toEqual([]);
    expect(estilo()).toContain(`[data-mural-ap="faixa:${U_COL}"]{--mural-faixa-fundo:#f5efe6;--mural-faixa-titulo-cor:#1a1a1a}`);
  });

  it("COM a opção e SEM a BASE: o pincel fica à vista e DESLIGADO (aria-disabled, não disabled), com o aviso na dica; o clique avisa e nenhuma janela abre", async () => {
    await montar({ chaves: [CHAVE_APARENCIA] });
    expect(pinceis()).toHaveLength(4);
    const p = pincel("Fall 1")!;
    expect(p.getAttribute("aria-disabled")).toBe("true");
    expect(p.disabled).toBe(false);
    expect(p.getAttribute("title")).toBe(`Mudar cores e letra — ${AVISO_FALTA_BASE}`);
    expect(p.className).toContain("aria-disabled:cursor-not-allowed");
    expect(p.className).toContain("aria-disabled:bg-muted");   // sólido de token, nunca `opacity` (ui-padroes Q10)
    expect(p.className).not.toMatch(/aria-disabled:opacity-(?!100\b)/);
    expect(p.getAttribute("style")).toBeNull();                 // sem a cor inline do título: o `text-muted-foreground` pega
    clicar(p);
    await esperar();
    expect(m.toast.info).toHaveBeenCalledWith(AVISO_FALTA_BASE, { id: "mural-perm" });
    expect(janela()).toBeNull();
    expect(chamadas("mural_salvar_aparencia")).toHaveLength(0);
  });

  it("COM a opção e a BASE só pelo Desenvolvimento (sem Editar do Mural nem do Planejamento): o pincel vale, e a janela grava MESMO com a página inteira em 'somente leitura'", async () => {
    await montar({ chaves: [CHAVE_APARENCIA, "criacao_desenvolvimento"], travada: true });
    expect(pincel("Fall 1")!.getAttribute("aria-disabled")).toBeNull();
    await abrir("Fall 1");
    expect(janela()!.closest("fieldset[disabled]")).toBeNull();
    expect(janela()!.querySelector("fieldset[disabled]")).toBeNull();
    clicar(cor("Cor de fundo", "Creme"));
    expect(salvar().hasAttribute("disabled")).toBe(false);
    await clicarEEsperar(salvar());
    expect(chamadas("mural_salvar_aparencia")).toHaveLength(1);
    expect(m.toast.info).not.toHaveBeenCalled();
  });
});
