// @vitest-environment happy-dom
// Mural — Task 6: o PAINEL LATERAL da peça (leitura). Desenho § 5.3; mockup `Main.dc.html` (aside "Detalhe da peça"); molde de leitor: `_fix_hidratacao/planejamento-leitor-navega.test.ts`.
// ⚠️ É `.test.ts` (não `.tsx`) e usa `createElement`: o `vitest.config.ts` só coleta `tests/**/*.test.ts` e o projeto NÃO tem `@testing-library`.
// O painel é um Sheet (Portal): as consultas olham `document`, não só o `container`. O happy-dom NÃO propaga `fieldset[disabled]` para `.disabled`: o helper `travado` aplica a
// regra do navegador (controle de formulário dentro de `fieldset[disabled]` não recebe clique), senão a varredura do leitor não enxerga o defeito.
//
// O que o teste fixa (além dos 4 do brief):
//   · o LEITOR confirma o aviso de sair e navega (o `AlertDialogAction` se desabilita sozinho no modo leitura; abrir o card só NAVEGA, não grava);
//   · abrir/fechar o painel NÃO re-renderiza as peças (o `onAbrirPeca` do quadro é estável; contagem pelo próprio `MuralPeca`, não pelas assinaturas de foto: o painel também assina a foto);
//   · o `rodape` (Parte 3) nasce travado para o leitor e vivo para quem edita;
//   · as datas: 3 `date` sem fuso (nunca `new Date()`), `lacrado_em` em hora LOCAL.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { etapasDoQuadro } from "@/lib/mural/etapas";
import { organizarMural } from "@/lib/mural/organizar";
import { dataBrLocal, dataBrTexto } from "@/lib/mural/formatar";
import { AVISO_ABRIR_FICHA, CHAVE_MOVER } from "@/lib/mural/permissoes";
import type { EntradaMural, FaixaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

// ───────────────────────── mocks ─────────────────────────
const m = vi.hoisted(() => ({
  assinadas: [] as Array<[string | null | undefined, string | undefined]>,
  dados: { faixas: [] as unknown[], entrada: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {}, pedidosPendentes: {} as Record<string, unknown>, resultadosTroca: {} as Record<string, unknown> },
  colecoes: { opcoes: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {} },
  pref: { valor: [] as string[] },
  rendersPeca: [] as string[],
  navegar: vi.fn(),
  /** QUEM está olhando: `leitor` (o `comPerfil`) tira o editar de tudo; `nega`/`negaVer` tiram só as chaves nomeadas. */
  perfil: { leitor: false, nega: new Set<string>(), negaVer: new Set<string>() },
}));

vi.mock("@/hooks/useSignedUrl", () => ({
  useSignedUrl: (path: string | null | undefined, bucket?: string) => {
    m.assinadas.push([path, bucket]);
    return path ? `https://assinada/${bucket}/${path}` : null;
  },
}));
vi.mock("@/hooks/useMuralDados", () => ({ useMuralDados: () => m.dados }));
vi.mock("@/hooks/useMuralColecoes", () => ({ useMuralColecoes: () => m.colecoes }));
vi.mock("@/hooks/useMuralEtapas", () => ({ useMuralEtapas: () => ({ etapas: null, carregando: false, erro: false, tentarDeNovo: () => {} }) }));   // Task 16E: a config das etapas da peça não é o assunto deste arquivo (o supabase de mentira daqui não a lê)
// o contador de "Aprovações" no nome da aba (Task 16) lê os pedidos pendentes: aqui nada chega ao cliente do supabase (o `.env` aponta para produção)
vi.mock("@/hooks/useMuralPedidos", () => ({ useMuralPedidos: () => ({ itens: undefined, carregando: false, erro: false, tentando: false, tentarDeNovo: () => {} }) }));
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: () => [m.pref.valor, () => {}] }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { id: "u1" }, session: null, loading: false,
    canView: (chave: string) => !m.perfil.negaVer.has(chave),
    canEdit: (chave: string) => !m.perfil.leitor && !m.perfil.nega.has(chave),
  }),
}));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  const { createElement: h } = await import("react");
  return { ...actual, Link: (p: { to?: string; children?: unknown }) => h("a", { href: p.to }, p.children as never), useNavigate: () => m.navegar };
});
// Conta quantas vezes CADA peça é desenhada (o `MuralPeca` real continua desenhando).
vi.mock("@/components/mural/MuralPeca", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/mural/MuralPeca")>();
  return { ...real, MuralPeca: (p: Parameters<typeof real.MuralPeca>[0]) => { m.rendersPeca.push(p.card.id); return real.MuralPeca(p); } };
});

// `IntersectionObserver` falso: marca tudo como perto na hora (o do happy-dom nunca dispara).
class IOFalso {
  cb: (e: unknown[]) => void;
  constructor(cb: (e: unknown[]) => void) { this.cb = cb; }
  observe(el: Element) { this.cb([{ target: el, isIntersecting: true }]); }
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

const { MuralPage } = await import("@/components/mural/MuralPage");
const { MuralPecaSheet } = await import("@/components/mural/MuralPecaSheet");
const { ReadOnlyScope } = await import("@/components/RequirePermission");

// ───────────────────────── fixtures ─────────────────────────
const COLECAO: MuralColecao = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB: MuralSubcolecao = {
  id: "s1", colecaoId: "c1", nome: "Fall 1", ordem: 1, semanas: ["1", "2"], datas: { "1": "2026-02-18", "2": "2026-03-04" }, dataPadrao: null,
};
// Lacre às 23h30 de São Paulo = 02h30 UTC do dia seguinte: `.slice(0, 10)` dá 04/02 em qualquer máquina; o certo é o dia em HORA LOCAL de quem olha (o esperado sai dos getters
// locais, então o teste vale em qualquer fuso — rode também com `TZ=Pacific/Auckland` e `TZ=America/Sao_Paulo`).
const LACRE = "2026-02-04T23:30:00-03:00";
const dois = (n: number) => String(n).padStart(2, "0");
const emHoraLocal = (iso: string) => { const d = new Date(iso); return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()}`; };
function card(over: Partial<MuralCard> = {}): MuralCard {
  return {
    id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: "a1",
    reprovado: false, lacrado: true, lacradoEm: LACRE, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
    dataDesenhoTecnico: "2026-01-05", dataAprovacao: "2026-01-12", dataPiloto1: "2026-01-20", statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: { fotos_modelo: ["loja/lis.jpg"] }, fotosReferencia: [], ...over,
  };
}
function entrada(cards: MuralCard[]): EntradaMural {
  return { colecoes: [COLECAO], subcolecoes: [SUB], cards, vagas: [], artigos: { a1: "Viscose Lisa" }, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false };
}
function carregou(e: EntradaMural): FaixaMural[] {
  const faixas = organizarMural(e);
  Object.assign(m.dados, { faixas, entrada: e, carregando: false, erro: false });
  return faixas;
}

// ───────────────────────── harness ─────────────────────────
let root: Root | null = null;
let container: HTMLElement | null = null;
function montar(el: ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
}
const rerender = (el: ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
};
/** `leitor` = só VÊ (a trava da página e nenhuma chave de edição). Para cruzar os eixos (a trava da página × a opção Mover), monte o `ReadOnlyScope` na mão e mexa em `m.perfil`. */
const comPerfil = (leitor: boolean, filho: ReactNode) => { m.perfil.leitor = leitor; return createElement(ReadOnlyScope, { value: leitor }, filho); };
const pagina = (leitor: boolean) => montar(comPerfil(leitor, createElement(MuralPage, { aba: "quadro", onAba: () => {} })));
const painel = (c: MuralCard | null, over: Record<string, unknown> = {}) =>
  createElement(MuralPecaSheet, { card: c, entrada: entrada(c ? [c] : []), onFechar: () => {}, ...over } as never);

const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]');
const aviso = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const textoDoPainel = () => dialogo()?.textContent ?? "";
const pecaDoQuadro = (id = "k1") => container!.querySelector<HTMLElement>(`button[data-mural-peca="${id}"]`)!;
const porTexto = (escopo: ParentNode, seletor: string, texto: string) =>
  Array.from(escopo.querySelectorAll<HTMLElement>(seletor)).find((e) => (e.textContent ?? "").trim() === texto) ?? null;
/** O valor (`dd`) da linha de data de rótulo `rotulo` no painel. */
const valorDe = (rotulo: string): string | null => {
  const dt = porTexto(dialogo()!, "dt", rotulo);
  return (dt?.nextElementSibling?.textContent ?? null);
};
const travado = (el: Element) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && ((el as HTMLButtonElement).disabled === true || el.closest("fieldset[disabled]") !== null);
const nomeDe = (el: Element) => el.getAttribute("aria-label") ?? (el.textContent ?? "").trim();
/** Controles HABILITADOS dentro do painel: form-controls não travados + `[role="button"]` não desabilitados. */
const habilitados = (): string[] => {
  const d = dialogo()!;
  return [
    ...Array.from(d.querySelectorAll("button, input, select, textarea")).filter((e) => !travado(e)),
    ...Array.from(d.querySelectorAll('[role="button"]:not([aria-disabled="true"])')),
  ].map(nomeDe);
};
const ROTULO_ABRIR = "Abrir card no Planejamento";
const botaoAbrir = () => porTexto(dialogo()!, '[role="button"], button', ROTULO_ABRIR);
const TITULO_AVISO = "Sair do Mural e abrir o card no Planejamento?";

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  m.assinadas.length = 0; m.rendersPeca.length = 0; m.navegar.mockClear();
  Object.assign(m.perfil, { leitor: false, nega: new Set<string>(), negaVer: new Set<string>() });
  m.pref.valor = ["id:c1"];
  Object.assign(m.colecoes, { opcoes: [COLECAO], carregando: false, erro: false });
  Object.assign(m.dados, { faixas: [], entrada: null, carregando: false, erro: false });
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.textContent = ""; // os portais (Sheet, AlertDialog) saem junto
});

// ───────────────────────── os 4 testes do brief ─────────────────────────
describe("Mural — painel da peça (Task 6)", () => {
  it("mostra as 4 datas do card (desenho técnico, aprovação, piloto 1 e lacre) em dd/mm/aaaa", () => {
    montar(comPerfil(false, painel(card())));
    expect(dialogo()).not.toBeNull();
    expect(valorDe("Desenho técnico")).toBe("05/01/2026");
    expect(valorDe("Aprovação")).toBe("12/01/2026");
    expect(valorDe("Piloto 1")).toBe("20/01/2026");
    expect(valorDe("Lacre (fechado em)")).toBe(emHoraLocal(LACRE));
  });

  it("data que falta aparece como — (e o lacre sem data também)", () => {
    montar(comPerfil(false, painel(card({ dataDesenhoTecnico: null, dataAprovacao: "", dataPiloto1: null, lacrado: false, lacradoEm: null }))));
    expect(valorDe("Desenho técnico")).toBe("—");
    expect(valorDe("Aprovação")).toBe("—");
    expect(valorDe("Piloto 1")).toBe("—");
    expect(valorDe("Lacre (fechado em)")).toBe("—");
  });

  it("lacre ANTIGO (lacrado, mas sem data) mostra 'Lacrado (sem data)' — como a peça do quadro mostra 'Lacrado' —; sem lacre segue '—'", () => {
    montar(comPerfil(false, painel(card({ lacrado: true, lacradoEm: null }))));
    expect(valorDe("Lacre (fechado em)")).toBe("Lacrado (sem data)");
    act(() => { root?.unmount(); });
    container!.remove();
    montar(comPerfil(false, painel(card({ lacrado: false, lacradoEm: null }))));
    expect(valorDe("Lacre (fechado em)")).toBe("—");
  });

  it("lacre com data continua mostrando a data (e não o texto do lacre antigo)", () => {
    montar(comPerfil(false, painel(card({ lacrado: true, lacradoEm: LACRE }))));
    expect(valorDe("Lacre (fechado em)")).toBe(emHoraLocal(LACRE));
    expect(textoDoPainel()).not.toContain("sem data");
  });

  it.each([["revenda", "Acabado (PA)"], ["importado", "Importado (PI)"]] as const)("peça %s (PA/PI) não mostra a linha 'Tecido 1' (comprado não tem tecido), mesmo com artigo no card", (origem, rotulo) => {
    montar(comPerfil(false, painel(card({ origem, artigoTecido1: "a1" }))));
    const t = textoDoPainel();
    expect(t).toContain(rotulo);
    expect(t).not.toContain("Tecido 1");
    expect(t).not.toContain("Viscose Lisa");
    expect(t).toContain("Lançamento: FALL 27 · Fall 1 · Lançamento 1 (18/02/2026)"); // o resto da linha de baixo segue
  });

  it("peça interna sem tecido mostra 'Tecido 1: —'; e o artigo que o quadro não conhece também", () => {
    montar(comPerfil(false, painel(card({ artigoTecido1: null }))));
    expect(textoDoPainel()).toContain("Tecido 1: —");
    act(() => { root?.unmount(); });
    container!.remove();
    montar(comPerfil(false, painel(card({ artigoTecido1: "inexistente" }))));
    expect(textoDoPainel()).toContain("Tecido 1: —");
  });

  it("a descrição para leitor de tela é neutra: não diz 'só para consulta' (a Parte 3 põe ações no rodapé)", () => {
    montar(comPerfil(false, painel(card())));
    const descricao = document.getElementById(dialogo()!.getAttribute("aria-describedby") ?? "");
    expect(descricao).not.toBeNull();
    expect(descricao!.textContent).toBe("Dados da peça no Mural.");
    expect(textoDoPainel().toLowerCase()).not.toContain("consulta");
  });

  it("leitor: abre a peça no quadro, fecha e chega ao aviso de sair (o controle é role=button e não está desabilitado)", () => {
    carregou(entrada([card()]));
    pagina(true);
    expect(dialogo()).toBeNull();
    act(() => { pecaDoQuadro().click(); });
    expect(dialogo()).not.toBeNull();
    const abrir = botaoAbrir()!;
    expect(abrir).not.toBeNull();
    expect(abrir.getAttribute("role")).toBe("button");
    expect(abrir.getAttribute("aria-disabled")).toBeNull();
    expect(travado(abrir)).toBe(false);

    // fecha pelo Close do Sheet e abre de novo
    act(() => { porTexto(dialogo()!, "button", "Close")!.click(); });
    expect(dialogo()).toBeNull();
    act(() => { pecaDoQuadro().click(); });
    expect(dialogo()).not.toBeNull();

    act(() => { botaoAbrir()!.click(); });
    expect(aviso()).not.toBeNull();
    expect(aviso()!.textContent).toContain(TITULO_AVISO);
    expect(m.navegar).not.toHaveBeenCalled();
  });

  it("leitor: nenhum <button>/<input> habilitado no painel além de Close (e do Abrir card, que é role=button); o rodapé da Parte 3 nasce travado", () => {
    const rodape = createElement("div", null,
      createElement("button", { type: "button" }, "Pedir aprovação"),
      createElement("input", { "aria-label": "Lançamento de destino" }),
      createElement("select", { "aria-label": "Outro lançamento" }));
    montar(comPerfil(true, painel(card(), { rodape })));
    const d = dialogo()!;
    expect(d.querySelector('button[type="button"]')).not.toBeNull();
    expect(Array.from(d.querySelectorAll("button, input, select, textarea")).filter((e) => !travado(e)).map(nomeDe)).toEqual(["Close"]);
    expect(habilitados().sort()).toEqual(["Close", ROTULO_ABRIR].sort());
    expect(travado(porTexto(d, "button", "Pedir aprovação")!)).toBe(true);
    expect(travado(d.querySelector('[aria-label="Lançamento de destino"]')!)).toBe(true);
  });

  it("não navega sem confirmar: Cancelar fecha o aviso e o painel continua aberto", () => {
    carregou(entrada([card()]));
    pagina(true);
    act(() => { pecaDoQuadro().click(); });
    act(() => { botaoAbrir()!.click(); });
    expect(aviso()).not.toBeNull();
    act(() => { porTexto(aviso()!, "button", "Cancelar")!.click(); });
    expect(aviso()).toBeNull();
    expect(dialogo()).not.toBeNull();
    expect(m.navegar).not.toHaveBeenCalled();
  });
});

// ───────────────────────── o que o brief não lista ─────────────────────────
describe("Mural — painel da peça: navegar, perfis e conteúdo", () => {
  it.each([["leitor", true], ["quem edita", false]])("%s confirma o aviso e navega UMA vez para o Planejamento com ?modelo=<id>", (_nome, leitor) => {
    carregou(entrada([card()]));
    pagina(leitor);
    act(() => { pecaDoQuadro().click(); });
    act(() => { botaoAbrir()!.click(); });
    const confirmar = Array.from(aviso()!.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent !== "Cancelar")!;
    expect(confirmar.disabled).toBe(false); // o leitor só NAVEGA: o confirmar não pode nascer morto
    act(() => { confirmar.click(); });
    expect(m.navegar).toHaveBeenCalledTimes(1);
    expect(m.navegar).toHaveBeenCalledWith({ to: "/criacao/planejamento", search: { modelo: "k1" } });
  });

  it("quem edita: o rodapé segue vivo, e Abrir card também funciona", () => {
    montar(comPerfil(false, painel(card(), { rodape: createElement("button", { type: "button" }, "Pedir aprovação") })));
    const d = dialogo()!;
    expect(travado(porTexto(d, "button", "Pedir aprovação")!)).toBe(false);
    expect(botaoAbrir()).not.toBeNull();
    expect(travado(botaoAbrir()!)).toBe(false);
  });

  it("sem `rodape` não aparece nada extra; com `rodape` ele vem DEPOIS das datas e do Abrir card", () => {
    montar(comPerfil(false, painel(card())));
    expect(dialogo()!.querySelector("[data-mural-rodape]")).toBeNull();
    act(() => { root?.unmount(); });
    container!.remove();
    montar(comPerfil(false, painel(card(), { rodape: createElement("p", { "data-teste": "r" }, "área da Parte 3") })));
    const r = dialogo()!.querySelector<HTMLElement>("[data-mural-rodape]")!;
    expect(r.textContent).toContain("área da Parte 3");
    const abrir = botaoAbrir()!;
    expect(abrir.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("mostra a ordem do mockup: REF · nome · versão · origem, Tecido 1, Lançamento com a data e a foto com a fonte", () => {
    montar(comPerfil(false, painel(card({ versao: 2 }))));
    const t = textoDoPainel();
    expect(t).toContain("1234");
    expect(t).toContain("Blusa Lis");
    expect(t).toContain("versão 2");
    expect(t).toContain("Interno");
    expect(t).toContain("Tecido 1: Viscose Lisa");
    expect(t).toContain("Lançamento: FALL 27 · Fall 1 · Lançamento 1 (18/02/2026)");
    expect(t).toContain("foto: modelo");
    const img = dialogo()!.querySelector("img") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("https://assinada/modelos/loja/lis.jpg");
    expect(m.assinadas).toContainEqual(["loja/lis.jpg", "modelos"]);
  });

  it("a data real do lançamento vence a prevista e leva o aviso 'real'", () => {
    montar(comPerfil(false, painel(card({ dataLancamentoReal: "2026-02-20" }))));
    expect(textoDoPainel()).toContain("(20/02/2026 · real)");
    expect(textoDoPainel()).not.toContain("18/02/2026");
  });

  it("sem foto: o aviso 'Sem foto' e nenhuma <img>; sem tecido, lançamento e REF: traços", () => {
    montar(comPerfil(false, painel(card({ fontesFoto: {}, artigoTecido1: null, semana: null, ref: null, dataLancamento: null }))));
    const t = textoDoPainel();
    expect(dialogo()!.querySelector("img")).toBeNull();
    expect(t).toContain("Sem foto");
    expect(t).toContain("Tecido 1: —");
    expect(t).toContain("Sem lançamento");
    expect(t).toContain("sem REF");
  });

  it("card nulo: painel fechado; ao trocar para nulo o painel fecha", () => {
    montar(comPerfil(false, painel(null)));
    expect(dialogo()).toBeNull();
    rerender(comPerfil(false, painel(card())));
    expect(dialogo()).not.toBeNull();
    rerender(comPerfil(false, painel(null)));
    expect(dialogo()).toBeNull();
  });

  it("o X / Esc do Sheet chama onFechar", () => {
    const onFechar = vi.fn();
    montar(comPerfil(false, painel(card(), { onFechar })));
    act(() => { porTexto(dialogo()!, "button", "Close")!.click(); });
    expect(onFechar).toHaveBeenCalledTimes(1);
  });
});

describe("Mural — painel da peça: a etapa no Desenvolvimento e nas Etapas PL (Task 16E, rodada 1)", () => {
  const LOJA = { status_kanban: ["Em Modelagem", "Corte de Piloto I", "Prova de Roupa III"], etapas_pl_kanban: ["Corte", "Costura"] };
  const comEtapa = (over: Partial<MuralCard> = {}) => card({ statusDesenvolvimento: "prova_roupa_3", statusEtapaPl: "costura", ...over });

  it.each([["leitor", true], ["quem edita", false]])("%s: escreve 'Etapa no Desenvolvimento: <nome inteiro>' e 'Etapa PL: <nome inteiro>' (a peça corta em 2 linhas; o toque não tem title)", (_n, leitor) => {
    montar(comPerfil(leitor, painel(comEtapa(), { etapas: etapasDoQuadro(LOJA, true) })));
    const t = textoDoPainel();
    expect(t).toContain("Etapa no Desenvolvimento: Prova de Roupa III");
    expect(t).toContain("Etapa PL: Costura");
  });

  it("as duas linhas ficam junto do Tecido 1 e do Lançamento (antes das datas)", () => {
    montar(comPerfil(false, painel(comEtapa(), { etapas: etapasDoQuadro(LOJA, true) })));
    const dev = porTexto(dialogo()!, "p", "Etapa no Desenvolvimento: Prova de Roupa III")!;
    const pl = porTexto(dialogo()!, "p", "Etapa PL: Costura")!;
    expect(dev).not.toBeNull();
    expect(dev.compareDocumentPosition(dialogo()!.querySelector("dl")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dev.compareDocumentPosition(pl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();   // Dev antes de PL
  });

  it("sem etapa PL (módulo desligado ou peça fora do PL): só a do Desenvolvimento; sem status de desenvolvimento: '—'", () => {
    montar(comPerfil(false, painel(comEtapa(), { etapas: etapasDoQuadro(LOJA, false) })));
    expect(textoDoPainel()).toContain("Etapa no Desenvolvimento: Prova de Roupa III");
    expect(textoDoPainel()).not.toContain("Etapa PL");
    act(() => { root?.unmount(); }); container!.remove(); document.body.textContent = "";
    montar(comPerfil(false, painel(comEtapa({ statusDesenvolvimento: null, statusEtapaPl: null }), { etapas: etapasDoQuadro(LOJA, true) })));
    expect(textoDoPainel()).toContain("Etapa no Desenvolvimento: —");
    expect(textoDoPainel()).not.toContain("Etapa PL");
  });

  it("sem as etapas (config ainda não lida ou prop ausente): nenhuma das duas linhas", () => {
    montar(comPerfil(false, painel(comEtapa())));
    expect(textoDoPainel()).not.toContain("Etapa no Desenvolvimento");
    expect(textoDoPainel()).not.toContain("Etapa PL");
  });
});

describe("Mural — abrir e fechar o painel não redesenha as peças", () => {
  it("o estado 'peça aberta' (e a aba re-renderizando por outro motivo) não re-renderiza nenhuma peça", () => {
    carregou(entrada([card(), card({ id: "k2", ref: "2000" }), card({ id: "k3", ref: "3000" })]));
    pagina(false);
    const iniciais = m.rendersPeca.length;
    expect(iniciais).toBeGreaterThanOrEqual(3);

    act(() => { pecaDoQuadro("k2").click(); });        // abre
    expect(dialogo()).not.toBeNull();
    expect(m.rendersPeca.length).toBe(iniciais);
    act(() => { porTexto(dialogo()!, "button", "Close")!.click(); }); // fecha
    expect(dialogo()).toBeNull();
    expect(m.rendersPeca.length).toBe(iniciais);

    // a aba re-renderiza por outro motivo (cada gravação da vista atualiza o cache de prefs): a função que desce ao quadro tem de ser a MESMA
    act(() => { (container!.querySelector("#mural-mostrar-reprovados") as HTMLElement).click(); });
    expect(m.rendersPeca.length).toBe(iniciais);
  });

  it("o painel só abre a peça clicada (e as outras seguem como estavam)", () => {
    carregou(entrada([card(), card({ id: "k2", ref: "2000", nome: "Saia Duna" })]));
    pagina(false);
    act(() => { pecaDoQuadro("k2").click(); });
    expect(textoDoPainel()).toContain("Saia Duna");
    expect(textoDoPainel()).not.toContain("Blusa Lis");
  });
});

describe("Mural — a peça aberta ganha a borda azul sem redesenhar as peças (7c, item 5)", () => {
  const tres = () => carregou(entrada([card(), card({ id: "k2", ref: "2000" }), card({ id: "k3", ref: "3000" })]));
  const marcadas = () => Array.from(container!.querySelectorAll("button[data-mural-peca][data-selecionada='true']")).map((e) => e.getAttribute("data-mural-peca"));

  it("a peça leva a classe que pinta a borda de primary quando marcada (token, nada de cor solta)", () => {
    tres();
    pagina(false);
    const classe = pecaDoQuadro("k1").className;
    expect(classe).toContain("data-[selecionada=true]:border-primary");
    expect(classe).toContain("border-2");
  });

  it("abrir marca SÓ a peça aberta; trocar de peça move a marca; fechar tira — sem redesenhar nenhuma peça", () => {
    tres();
    pagina(false);
    const iniciais = m.rendersPeca.length;
    expect(marcadas()).toEqual([]);

    act(() => { pecaDoQuadro("k2").click(); });
    expect(marcadas()).toEqual(["k2"]);
    expect(pecaDoQuadro("k2").getAttribute("data-selecionada")).toBe("true");

    act(() => { porTexto(dialogo()!, "button", "Close")!.click(); });
    expect(marcadas()).toEqual([]);
    act(() => { pecaDoQuadro("k3").click(); });
    expect(marcadas()).toEqual(["k3"]);
    act(() => { porTexto(dialogo()!, "button", "Close")!.click(); });
    expect(marcadas()).toEqual([]);

    expect(m.rendersPeca.length).toBe(iniciais); // a restrição: abrir/fechar não re-renderiza as peças
  });

  it("a marca sobrevive a uma releitura que muda a peça de lugar (o botão é outro, a borda continua)", () => {
    tres();
    pagina(false);
    act(() => { pecaDoQuadro("k2").click(); });
    const antigo = pecaDoQuadro("k2");
    // outra pessoa move o card k2 para o lançamento 2: o botão da peça é desenhado de novo noutro bloco
    carregou(entrada([card(), card({ id: "k2", ref: "2000", semana: "2" }), card({ id: "k3", ref: "3000" })]));
    act(() => { (container!.querySelector("#mural-mostrar-reprovados") as HTMLElement).click(); }); // a aba redesenha com a leitura nova
    expect(pecaDoQuadro("k2")).not.toBe(antigo);
    expect(marcadas()).toEqual(["k2"]);
    expect(dialogo()).not.toBeNull();
  });

  it("peça aberta que sumiu da leitura: o painel fecha e a marca não fica pendurada", () => {
    tres();
    pagina(false);
    act(() => { pecaDoQuadro("k2").click(); });
    carregou(entrada([card(), card({ id: "k3", ref: "3000" })]));
    act(() => { (container!.querySelector("#mural-mostrar-reprovados") as HTMLElement).click(); });
    expect(dialogo()).toBeNull();
    expect(marcadas()).toEqual([]);
  });
});

describe("Mural — datas puras (formatar.ts)", () => {
  it("dataBrTexto corta o texto AAAA-MM-DD: o dia nunca anda com o fuso", () => {
    expect(dataBrTexto("2026-01-01")).toBe("01/01/2026");
    expect(dataBrTexto("2026-12-31")).toBe("31/12/2026");
    expect(dataBrTexto(" 2026-02-04 ")).toBe("04/02/2026");
    expect(dataBrTexto("2026-02-30T00:00:00")).toBe("30/02/2026"); // não valida calendário (o banco já validou); só recusa o torto
  });
  it("dataBrTexto: vazio, nulo ou torto → null", () => {
    expect(dataBrTexto(null)).toBeNull();
    expect(dataBrTexto(undefined)).toBeNull();
    expect(dataBrTexto("")).toBeNull();
    expect(dataBrTexto("05/01/2026")).toBeNull();
    expect(dataBrTexto("2026-13-01")).toBeNull();
    expect(dataBrTexto("2026-00-10")).toBeNull();
  });
  it("dataBrLocal lê o dia em HORA LOCAL de quem olha (nunca .slice(0, 10))", () => {
    expect(dataBrLocal(LACRE)).toBe(emHoraLocal(LACRE));
    expect(dataBrLocal("2026-02-05T01:30:00+00:00")).toBe(emHoraLocal("2026-02-05T01:30:00+00:00"));
    expect(dataBrLocal("2026-02-04T12:00:00+00:00")).toMatch(/^0[345]\/02\/2026$/); // meio-dia UTC: dia 4 na maior parte do mundo, 3 ou 5 nos fusos extremos
  });
  it("dataBrLocal: vazio, nulo ou torto → null", () => {
    expect(dataBrLocal(null)).toBeNull();
    expect(dataBrLocal("")).toBeNull();
    expect(dataBrLocal("ontem")).toBeNull();
  });
});


// ═════════════════════════════ "Abrir card no Planejamento" e o rodapé pela permissão do Mural (23/dez) ═════════════════════════════
describe("Mural — painel da peça: a ficha do card e o rodapé pela permissão do Mural", () => {
  const semPlanejamento = () => { m.perfil.negaVer = new Set(["criacao_planejamento"]); };
  const textoDoAviso = () => Array.from(dialogo()!.querySelectorAll("p")).find((p) => (p.textContent ?? "").trim() === AVISO_ABRIR_FICHA) ?? null;

  it("SEM ver o Planejamento: 'Abrir card no Planejamento' fica desligado (aria-disabled), o aviso aparece ABAIXO dele e o clique não abre a pergunta", () => {
    semPlanejamento();
    montar(comPerfil(false, painel(card())));
    const abrir = botaoAbrir()!;
    expect(abrir).not.toBeNull();
    expect(abrir.getAttribute("aria-disabled")).toBe("true");
    const aviso1 = textoDoAviso();
    expect(aviso1).not.toBeNull();
    expect(abrir.compareDocumentPosition(aviso1!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(abrir.getAttribute("aria-describedby")).toBe(aviso1!.id);   // o leitor de tela lê o motivo junto do botão
    act(() => { abrir.click(); });
    act(() => { abrir.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
    expect(aviso()).toBeNull();
    expect(m.navegar).not.toHaveBeenCalled();
    expect(habilitados()).toEqual(["Close"]);   // o desligado não conta como controle vivo
  });

  it("SEM ver o Planejamento, no quadro: abre a peça, o botão segue desligado com o aviso, e nada navega", () => {
    semPlanejamento();
    carregou(entrada([card()]));
    pagina(false);
    act(() => { pecaDoQuadro().click(); });
    expect(dialogo()).not.toBeNull();
    expect(botaoAbrir()!.getAttribute("aria-disabled")).toBe("true");
    expect(textoDoAviso()).not.toBeNull();
    act(() => { botaoAbrir()!.click(); });
    expect(aviso()).toBeNull();
    expect(m.navegar).not.toHaveBeenCalled();
  });

  it("vendo o Planejamento (mesmo só vendo, sem editar) nada muda: botão vivo, sem aviso, a pergunta abre", () => {
    m.perfil.nega = new Set(["criacao_planejamento"]);   // só VÊ o Planejamento: o editar não é o que decide
    montar(comPerfil(false, painel(card())));
    const abrir = botaoAbrir()!;
    expect(abrir.getAttribute("aria-disabled")).toBeNull();
    expect(abrir.getAttribute("aria-describedby")).toBeNull();
    expect(textoDoAviso()).toBeNull();
    act(() => { abrir.click(); });
    expect(aviso()).not.toBeNull();
    expect(aviso()!.textContent).toContain(TITULO_AVISO);
  });

  it("o rodapé obedece à opção Mover, não à trava da página: SEM Mover (página livre) ele nasce travado; COM Mover (página travada) ele vive", () => {
    const rodape = () => createElement("button", { type: "button" }, "Pedir aprovação");
    m.perfil.nega = new Set([CHAVE_MOVER]);
    montar(comPerfil(false, painel(card(), { rodape: rodape() })));
    expect(travado(porTexto(dialogo()!, "button", "Pedir aprovação")!)).toBe(true);
    act(() => { root?.unmount(); });
    container!.remove();
    m.perfil.nega = new Set();
    montar(createElement(ReadOnlyScope, { value: true }, painel(card(), { rodape: rodape() })));   // a página só LÊ, mas a pessoa tem Mover
    expect(travado(porTexto(dialogo()!, "button", "Pedir aprovação")!)).toBe(false);
  });
});
