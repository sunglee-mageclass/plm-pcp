// @vitest-environment happy-dom
// Auditoria global (Deploy B, Task 8) — render REAL da tela `/admin/auditoria` (react-dom + happy-dom, Radix de verdade) com as 3 RPCs trocadas por um servidor falso que
// devolve o formato REAL da migration 650000 (`auditoria_listar`, `auditoria_pessoas`, `auditoria_falhas_listar`): grupo com chave `s:…|…|…|faixa`, pessoa `{user_id, nome, removida}`,
// cursor `{q, c, t}`, `sistema_ocultas`, `busca_truncada`, `descricao_resumida`, `linhas_truncadas` e o valor escondido `{"de":null,"para":null,"oculto":true}`.
// (O arquivo é `.test.ts`: o `vitest.config.ts` só inclui `tests/**/*.test.ts`; sem JSX, com `createElement`.)
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};

type Chamada = { nome: string; args: any };
type Resp = { data: unknown; error: unknown };

const h = vi.hoisted(() => ({
  auth: { loading: false, isSuperAdmin: false, isTenantAdmin: true, isAdmin: true, permissions: [] as { pagina: string; pode_ver: boolean; pode_editar: boolean }[], user: { id: "u1" } },
  mods: { erro: false, tentando: false, isLoading: false, tentarDeNovo: () => {} },
  mobile: false,
  chamadas: [] as { nome: string; args: any }[],
  rpc: ((_n: string, _a: any) => ({ data: null, error: null })) as (n: string, a: any) => { data: unknown; error: unknown } | Promise<{ data: unknown; error: unknown }>,
  lojas: [] as { id: string; nome: string }[],
  navegou: [] as string[],
  xlsx: null as null | { nome: string; abas: { nome: string; matriz: (string | number)[][] }[] },
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string, args: any) => { h.chamadas.push({ nome, args }); return Promise.resolve().then(() => h.rpc(nome, args)); },
    from: (_t: string) => ({ select: () => ({ order: () => Promise.resolve({ data: h.lojas, error: null }) }) }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => {
    const a = h.auth;
    // o mesmo `canView` do `useAuth` real: admin (qualquer papel) fura; senão só a permissão explícita
    const canView = (p: string) => a.isSuperAdmin || a.isAdmin || a.permissions.some((x) => x.pagina === p && x.pode_ver);
    return { ...a, session: null, canView, canEdit: canView, signOut: async () => {} };
  },
}));
vi.mock("@/hooks/useTenantModules", () => ({
  useTenantModules: () => ({ modules: {}, isModuleEnabled: () => true, isStockOnly: false, firstActiveModulePath: "/", pronto: !h.mods.isLoading && !h.mods.erro, ...h.mods, tentarDeNovo: () => h.mods.tentarDeNovo() }),
}));
vi.mock("@/hooks/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "37889b78-fffb-404b-8c75-18b7e50a1d9b", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
  useActiveTenantId: () => "37889b78-fffb-404b-8c75-18b7e50a1d9b",
}));
vi.mock("@/hooks/useFilterUsage", () => ({ useFilterUsage: () => ({ counts: {}, record: vi.fn() }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => h.mobile }));
vi.mock("sonner", () => ({ toast: h.toast, Toaster: () => null }));
vi.mock("@tanstack/react-router", async () => {
  const { createElement } = await import("react");
  return {
    createFileRoute: () => (opts: any) => ({ options: opts }),
    Link: (p: any) => createElement("a", { href: String(p.to ?? "") }, p.children),
    Navigate: (p: any) => { h.navegou.push(String(p.to)); return createElement("div", { "data-navigate": String(p.to) }); },
  };
});
// `xlsx` capturado: guarda as abas que a tela mandou escrever e o nome do arquivo
vi.mock("xlsx", () => ({
  utils: {
    book_new: () => ({ abas: [] as { nome: string; matriz: unknown[][] }[] }),
    aoa_to_sheet: (matriz: unknown[][]) => ({ matriz }),
    book_append_sheet: (wb: any, ws: any, nome: string) => { wb.abas.push({ nome, matriz: ws.matriz }); },
  },
  writeFile: (wb: any, nome: string) => { h.xlsx = { nome, abas: wb.abas }; },
}));

import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { montar, esperar, aguardar, clicar, digitar, botaoPorTexto } from "./_fix_hidratacao/dom-helpers";
import { Route } from "@/routes/_authenticated/admin/auditoria";
import { AREAS_POR_TABELA } from "../fixtures/audit-campos-sensiveis";
import { TEXTO_VALOR_OCULTO } from "@/lib/audit-legivel";

// ── dados no formato REAL da 650000 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const LOJA_A = "37889b78-fffb-404b-8c75-18b7e50a1d9b";
const LOJA_B = "5b3a2c10-7a3e-4d57-9b0e-0c1d2e3f4a5b";
const ANA = "a0d80000-0000-4000-8000-000000000041";
const BRUNO = "b2ad8ade-ad4c-4083-8d1c-2d3715f2252b";
const MODELO = "9b4e079e-e204-47ff-9d62-73665da9c5ee";

function linha(o: Record<string, unknown> = {}) {
  return {
    id: "1b232014-385a-4962-9518-7a9939853507", quando: "2026-12-19T13:45:10.000200Z", acao: "editar", entidade: "Modelo", tabela: "modelos", registro_id: MODELO,
    descricao: "Editou Modelo \"Camisa Linho\"", dados: { nome: { de: "Camisa", para: "Camisa Linho" } }, verbo: "editou", area: "planejamento", rotulo: "REF 4821",
    modelo_id: MODELO, origem: "pessoa", motivo: null, user_id: ANA, user_nome: "Ana Admin", tenant_id: LOJA_A, oculto: false, descricao_resumida: false, ...o,
  };
}
function grupo(o: Record<string, unknown> = {}) {
  const linhas = (o.linhas as unknown[]) ?? [linha()];
  return {
    chave: `s:5a1e0000-0000-4000-8000-000000000001|${ANA}|${LOJA_A}|${Math.floor(Math.random() * 1e6)}`, quando: "2026-12-19T13:45:10.000200Z",
    pessoa: { user_id: ANA, nome: "Ana Admin", removida: false }, origem: "pessoa", motivo: null, verbo: "enviou_pcp", area: "planejamento", rotulo: "REF 4821",
    modelo_id: MODELO, tenant_id: LOJA_A, loja_nome: "Loja Teste", qtd: linhas.length, linhas_truncadas: false, ...o, linhas,
  };
}
const G_ENVIO = grupo({
  chave: `s:5a1e0000-0000-4000-8000-000000000001|${ANA}|${LOJA_A}|987654`,
  linhas: [
    linha({ id: "l1", dados: { status_desenvolvimento: { de: "explosao", para: "pcp" } }, descricao: "Editou Modelo \"Camisa Linho\"" }),
    linha({ id: "l2", entidade: "CAD", tabela: "cad", acao: "editar", dados: { "Tecido 1 · consumo": { de: "1.2", para: "1.4" } }, descricao: "Editou CAD — consumo do Tecido 1", area: "explosao" }),
  ],
});
const G_EXCLUIU_OC = grupo({
  chave: `t:2026-12-18T10:00:00.000000|${BRUNO}|${LOJA_A}`, quando: "2026-12-18T13:00:00.000000Z", pessoa: { user_id: BRUNO, nome: "Bruno Souza", removida: true }, verbo: "excluiu", area: "compras",
  rotulo: "OC 123", modelo_id: null,
  linhas: [linha({
    id: "x1", acao: "excluir", entidade: "OC de Tecido", tabela: "ocs_tecido", descricao: "Excluiu OC de Tecido \"123\"", rotulo: "OC 123", modelo_id: null, area: "compras", verbo: "excluiu",
    user_id: BRUNO, user_nome: "Bruno Souza", dados: { numero_pedido: { de: "123", para: null }, observacoes_entrega: { de: "Entrega urgente na sexta", para: null } },
  })],
});
const G_CAD_REMOVIDA = grupo({
  chave: `t:2026-12-17T10:00:00.000000|${ANA}|${LOJA_A}`, quando: "2026-12-17T13:00:00.000000Z", verbo: "excluiu", area: "explosao", rotulo: "REF 4821",
  linhas: [linha({ id: "c1", acao: "excluir", entidade: "CAD", tabela: "cad", descricao: "Excluiu CAD \"Tecido 2\"", area: "explosao", verbo: "excluiu", dados: { nome: { de: "Tecido 2", para: null } } })],
});
const G_SISTEMA = grupo({
  chave: `t:2026-12-16T10:00:00.000000|sistema:manutenção|${LOJA_A}`, quando: "2026-12-16T13:00:00.000000Z", pessoa: { user_id: null, nome: "Sistema (manutenção)", removida: false },
  origem: "sistema", motivo: "manutenção", verbo: "editou", area: "sistema", rotulo: null, modelo_id: null,
  linhas: [linha({ id: "s1", user_id: null, user_nome: "Sistema (manutenção)", origem: "sistema", motivo: "manutenção", modelo_id: null, rotulo: null, descricao: "Editou Modelo", area: "sistema" })],
});
const G_OCULTO = grupo({
  chave: `t:2026-12-15T10:00:00.000000|${ANA}|${LOJA_A}`, quando: "2026-12-15T13:00:00.000000Z", verbo: "editou", area: "financeiro", rotulo: "Parcela 1", modelo_id: null,
  linhas: [linha({
    id: "o1", entidade: "Parcela (a pagar)", tabela: "parcelas", descricao: "Editou Parcela \"Parcela 1\"", rotulo: "Parcela 1", modelo_id: null, area: "financeiro", oculto: true, descricao_resumida: true,
    dados: { valor: { de: null, para: null, oculto: true }, status: { de: "aberto", para: "pago" } },
  })],
});
const G_GRANDE = grupo({
  chave: `t:2026-12-14T10:00:00.000000|${ANA}|${LOJA_A}`, quando: "2026-12-14T13:00:00.000000Z", verbo: "salvou", area: "explosao", rotulo: "REF 77", modelo_id: null,
  qtd: 640, linhas_truncadas: true, linhas: [linha({ id: "g1", modelo_id: null, rotulo: "REF 77", area: "explosao", dados: { "Botão · a separar": { de: "10", para: "12" } } })],
});

function pagina(grupos: unknown[], extra: Record<string, unknown> = {}) {
  return { grupos, proximo_cursor: null, mascarado: false, sistema_ocultas: false, busca_truncada: false, ...extra };
}
const PESSOAS = {
  pessoas: [
    { user_id: ANA, nome: "Ana Admin", removida: false, ultima_acao: "2026-12-19T13:45:10.000200Z" },
    { user_id: BRUNO, nome: "Bruno Souza", removida: true, ultima_acao: "2026-12-18T13:00:00.000000Z" },
  ],
  sistema: { ultima_acao: "2026-12-16T13:00:00.000000Z" },
};
const FALHAS = {
  falhas: [
    { id: 1, quando: "2026-12-19T12:00:00.000000Z", tabela: "artigos", operacao: "UPDATE", sqlstate: "23505", mensagem: "duplicate key value", user_id: ANA, user_nome: "Ana Admin", tenant_id: LOJA_A, loja_nome: "Loja Teste" },
    { id: 2, quando: "2026-12-19T11:00:00.000000Z", tabela: "cad", operacao: "INSERT", sqlstate: "XX000", mensagem: "falha qualquer", user_id: null, user_nome: null, tenant_id: LOJA_A, loja_nome: "Loja Teste" },
    { id: 3, quando: "2026-12-18T11:00:00.000000Z", tabela: "colaboradores", operacao: "DELETE", sqlstate: "42501", mensagem: "outra", user_id: ANA, user_nome: "Ana Admin", tenant_id: LOJA_A, loja_nome: "Loja Teste" },
  ],
  qtd_24h: 3,
};
const ok = (data: unknown): Resp => ({ data, error: null });
const erro = (message: string, code?: string): Resp => ({ data: null, error: { message, code, details: null, hint: null } });

/** O servidor falso padrão: a lista de grupos muda conforme os filtros (como o banco faria) e avisa das automáticas escondidas. */
function servidorPadrao(nome: string, args: any): Resp {
  if (nome === "auditoria_listar") {
    const f = args?._filtros ?? {};
    const todos = [G_ENVIO, G_EXCLUIU_OC, G_CAD_REMOVIDA, G_OCULTO, G_GRANDE];
    let grupos: unknown[] = todos;
    if (f.areas?.length) grupos = todos.filter((g) => f.areas.includes((g as any).area));
    if (f.user_id === "sistema") grupos = [G_SISTEMA];
    else if (f.mostrar_sistema) grupos = [...grupos, G_SISTEMA];
    const escondidas = !f.mostrar_sistema && f.user_id !== "sistema";
    return ok(pagina(grupos, { sistema_ocultas: escondidas }));
  }
  if (nome === "auditoria_pessoas") return ok(PESSOAS);
  if (nome === "auditoria_falhas_listar") return ok(FALHAS);
  if (nome === "audit_resolver_referencias") return ok({});
  return ok(null);
}

// ── ajudantes de DOM ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const q = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s);
const qa = <T extends Element = HTMLElement>(s: string) => Array.from(document.querySelectorAll<T>(s));
const texto = () => document.body.textContent ?? "";
const gruposNaTela = () => qa('[data-testid="auditoria-grupo"]');
const listar = () => h.chamadas.filter((c) => c.nome === "auditoria_listar");
const filtrosDa = (c: Chamada) => c.args._filtros as Record<string, any>;
const ultimaListar = () => listar().at(-1)!;
const nomesChamados = () => h.chamadas.map((c) => c.nome);
const opcao = (t: string) => qa('[role="option"]').find((o) => (o.textContent ?? "").includes(t)) ?? null;
const tecla = async (el: HTMLElement, key: string) => { await esperar(0); el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); await esperar(40); };
/** O controle ligado a um rótulo (`<label for>`): é como o leitor de tela acha o filtro. */
const campo = (rotulo: string) => {
  const l = qa<HTMLLabelElement>("label").find((x) => (x.textContent ?? "").trim() === rotulo);
  return l && l.htmlFor ? document.getElementById(l.htmlFor) : null;
};

let desmontar: (() => Promise<void>) | null = null;
async function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const C = (Route as any).options.component;
  const m = await montar(createElement(QueryClientProvider, { client: qc }, createElement(C)));
  desmontar = m.desmontar;
}
async function abrirELer() {
  await abrir();
  await aguardar(() => gruposNaTela().length > 0, "grupos na tela");
}
async function abrirFiltros() {
  await clicar(q('button[aria-label="Filtros"]')!);
  await aguardar(() => !!campo("Pessoa"), "painel de filtros");
}
async function escolher(rotulo: string, texto: string) {
  const t = campo(rotulo)!;
  expect(t, `controle de "${rotulo}"`).toBeTruthy();
  await tecla(t, "Enter");
  await aguardar(() => !!opcao(texto), `opção ${texto}`);
  await tecla(opcao(texto)!, "Enter");
}
async function marcarNaLista(rotulo: string, texto: string) {
  const t = campo(rotulo)!;
  expect(t, `controle de "${rotulo}"`).toBeTruthy();
  await clicar(t);
  await aguardar(() => qa<HTMLLabelElement>("label").some((l) => (l.textContent ?? "").trim() === texto), `item ${texto}`);
  const l = qa<HTMLLabelElement>("label").find((x) => (x.textContent ?? "").trim() === texto)!;
  await clicar(l.querySelector<HTMLElement>('button[role="checkbox"]')!);
}
async function abrirBusca() {
  const b = q('button[aria-label="Buscar na Auditoria"]');
  if (b) await clicar(b);
  await aguardar(() => !!q('input[aria-label="Buscar na Auditoria"]'), "campo de busca");
  return q<HTMLInputElement>('input[aria-label="Buscar na Auditoria"]')!;
}
const ABRIR_GRUPO = async (i: number) => { await clicar(gruposNaTela()[i].querySelector<HTMLElement>("button[aria-expanded]")!); };

beforeEach(() => {
  h.auth = { loading: false, isSuperAdmin: false, isTenantAdmin: true, isAdmin: true, permissions: [], user: { id: "u1" } };
  h.mods = { erro: false, tentando: false, isLoading: false, tentarDeNovo: () => {} };
  h.mobile = false;
  h.chamadas = [];
  h.rpc = servidorPadrao;
  h.lojas = [{ id: LOJA_A, nome: "Loja Teste" }, { id: LOJA_B, nome: "Loja Dois" }];
  h.navegou = [];
  h.xlsx = null;
  Object.values(h.toast).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("quem entra (M-4: podeVerAuditoria, nunca canView solto)", () => {
  it("o admin da loja entra, vê o título e a lista vem da RPC (nunca de `audit_log`)", async () => {
    await abrirELer();
    expect(texto()).toContain("Auditoria");
    expect(h.navegou).toEqual([]);
    expect(listar().length).toBeGreaterThan(0);
    expect(nomesChamados().every((n) => ["auditoria_listar", "auditoria_pessoas", "audit_resolver_referencias"].includes(n))).toBe(true);
  });

  it("o super admin entra", async () => {
    h.auth = { ...h.auth, isSuperAdmin: true, isTenantAdmin: false };
    await abrirELer();
    expect(h.navegou).toEqual([]);
  });

  it("quem só tem a permissão \"Ver Auditoria\" entra (sem ser admin)", async () => {
    h.auth = { ...h.auth, isAdmin: false, isTenantAdmin: false, permissions: [{ pagina: "auditoria", pode_ver: true, pode_editar: false }] };
    await abrirELer();
    expect(h.navegou).toEqual([]);
    // quem não é admin não tem o "Voltar ao Admin" (o /admin o mandaria embora)
    expect(qa("a").some((a) => a.getAttribute("href") === "/admin")).toBe(false);
  });

  it("os outros voltam ao início e a RPC nem é chamada", async () => {
    h.auth = { ...h.auth, isAdmin: false, isTenantAdmin: false, permissions: [{ pagina: "dashboard", pode_ver: true, pode_editar: true }] };
    await abrir();
    await aguardar(() => h.navegou.length > 0, "redirecionamento");
    expect(h.navegou).toEqual(["/"]);
    expect(h.chamadas).toEqual([]);
  });

  it("papel antigo `admin` (sem tenant_admin): o `canView` solto diria sim, o servidor diz não — a tela segue o servidor e manda para o início", async () => {
    h.auth = { ...h.auth, isAdmin: true, isTenantAdmin: false, isSuperAdmin: false, permissions: [] };
    await abrir();
    await aguardar(() => h.navegou.length > 0, "redirecionamento");
    expect(h.navegou).toEqual(["/"]);
    expect(h.chamadas).toEqual([]);
  });

  it("enquanto as permissões carregam NÃO redireciona (nem chama a RPC)", async () => {
    h.auth = { ...h.auth, loading: true, isAdmin: false, isTenantAdmin: false, permissions: [] };
    await abrir();
    await esperar(80);
    expect(h.navegou).toEqual([]);
    expect(h.chamadas).toEqual([]);
    expect(texto()).toContain("Carregando");
  });

  it("falha ao carregar a loja/módulos: aviso com \"Tentar de novo\" (não decide nada sobre o padrão) e a RPC não sai", async () => {
    const tentar = vi.fn();
    h.mods = { erro: true, tentando: false, isLoading: true, tentarDeNovo: tentar };
    await abrir();
    await esperar(60);
    expect(texto()).toContain("Não foi possível carregar a sua loja");
    expect(h.navegou).toEqual([]);
    expect(h.chamadas).toEqual([]);
    await clicar(botaoPorTexto("Tentar de novo")!);
    expect(tentar).toHaveBeenCalledTimes(1);
  });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("lista: 1 linha por gravação, que abre os detalhes", () => {
  it("mostra 1 linha por GRUPO (não por linha de dado), com o verbo, quem, quando no fuso da loja e o resumo", async () => {
    await abrirELer();
    expect(gruposNaTela().length).toBe(5);
    const g0 = gruposNaTela()[0].textContent ?? "";
    expect(g0).toContain("Enviou para PCP");
    expect(g0).toContain("Ana Admin");
    expect(g0).toContain("19/12/2026 10:45"); // 13:45Z em America/Sao_Paulo
    expect(g0).toContain("2 alterações");
    expect(g0).toContain("REF 4821");
    expect(g0).toContain("Planejamento e Desenvolvimento");
    // as linhas só aparecem depois de abrir
    expect(q('[data-testid="auditoria-detalhe"]')).toBeNull();
  });

  it("abrir a linha mostra de → para legível de cada alteração (e fecha de novo)", async () => {
    await abrirELer();
    const botao = gruposNaTela()[0].querySelector<HTMLElement>("button[aria-expanded]")!;
    expect(botao.getAttribute("aria-expanded")).toBe("false");
    await ABRIR_GRUPO(0);
    expect(botao.getAttribute("aria-expanded")).toBe("true");
    const det = q('[data-testid="auditoria-detalhe"]')!;
    expect(det.textContent).toContain("Etapa (Desenvolvimento)");
    expect(det.textContent).toContain("explosao");
    expect(det.textContent).toContain("pcp");
    expect(det.textContent).toContain("Tecido 1 · consumo");
    await ABRIR_GRUPO(0);
    expect(q('[data-testid="auditoria-detalhe"]')).toBeNull();
  });

  it("pessoa removida sai como \"Nome (removida)\" e o Sistema como \"Sistema (motivo)\"", async () => {
    await abrirELer();
    expect(gruposNaTela()[1].textContent).toContain("Bruno Souza (removida)");
    h.chamadas = [];
    await abrirFiltros();
    await escolher("Pessoa", "Sistema (ações automáticas)");
    await aguardar(() => gruposNaTela().length === 1 && (gruposNaTela()[0].textContent ?? "").includes("Sistema (manutenção)"), "grupo do Sistema");
    expect(filtrosDa(ultimaListar()).user_id).toBe("sistema");
  });

  it("a ficha do EXCLUÍDO aparece com o que foi apagado (de → vazio vira o valor)", async () => {
    await abrirELer();
    await ABRIR_GRUPO(1);
    const det = q('[data-testid="auditoria-detalhe"]')!.textContent ?? "";
    expect(det).toContain("Ficha do que foi excluído");
    expect(det).toContain("Nº do pedido");
    expect(det).toContain("123");
    expect(det).toContain("Entrega urgente na sexta");
  });

  it("linha REMOVIDA na Explosão (entidade \"CAD\", tabela cad) está na área Explosão: o filtro de área a mostra", async () => {
    // o banco decide a área pela TABELA: `cad` e `cad_*` caem na mesma área (fixture do anti-drift da 650000)
    expect(AREAS_POR_TABELA.cad).toBe("explosao");
    expect(AREAS_POR_TABELA.cad_tecidos).toBe("explosao");
    await abrirELer();
    await abrirFiltros();
    await marcarNaLista("Área", "Explosão");
    await aguardar(() => !!listar().find((c) => filtrosDa(c).areas?.includes("explosao")), "chamada com a área");
    expect(filtrosDa(ultimaListar()).areas).toEqual(["explosao"]);
    await aguardar(() => gruposNaTela().length === 2, "2 grupos da área Explosão");
    const todos = gruposNaTela().map((g) => g.textContent ?? "").join("|");
    expect(todos).toContain("Excluiu"); // o CAD removido
    await ABRIR_GRUPO(0);
    expect(q('[data-testid="auditoria-detalhe"]')!.textContent).toContain("CAD");
  });

  it("ações sem verbo próprio (confirmar_sobra, regerar_skus_loja) chegam como 'editou' do banco e o DETALHE mostra o rótulo certo (Confirmou sobra / Regerou SKUs)", async () => {
    const G_SOBRA = grupo({
      chave: `t:2026-12-13T10:00:00.000000|${ANA}|${LOJA_A}`, quando: "2026-12-13T13:00:00.000000Z", verbo: "editou", area: "planejamento", rotulo: "REF 4821",
      linhas: [linha({ id: "sb1", acao: "confirmar_sobra", entidade: "Grade", tabela: "modelo_grades", verbo: "editou", descricao: "Confirmou sobra — Grade v1 - Azul",
        dados: { "Grade v1 - Azul - sobra confirmada": { de: null, para: "total 12 - sobram 2" } } })],
    });
    const G_SKUS = grupo({
      chave: `t:2026-12-12T10:00:00.000000|${ANA}|${LOJA_A}`, quando: "2026-12-12T13:00:00.000000Z", verbo: "editou", area: "planejamento", rotulo: null, modelo_id: null,
      linhas: [linha({ id: "sk1", acao: "regerar_skus_loja", entidade: "SKU", tabela: "modelo_skus", verbo: "editou", rotulo: null, modelo_id: null, descricao: "Regerou os SKUs da loja", dados: {} })],
    });
    h.rpc = (n, a) => (n === "auditoria_listar" ? ok(pagina([G_SOBRA, G_SKUS])) : servidorPadrao(n, a));
    await abrirELer();
    await ABRIR_GRUPO(0);
    expect(q('[data-testid="auditoria-detalhe"]')!.textContent).toContain("Confirmou sobra");
    await ABRIR_GRUPO(1);
    const dets = qa('[data-testid="auditoria-detalhe"]').map((d) => d.textContent ?? "");
    expect(dets.some((t) => t.includes("Regerou SKUs"))).toBe(true);
  });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("lupa única", () => {
  it("há UMA lupa só (um único campo de busca na tela, com rótulo)", async () => {
    await abrirELer();
    const campos = qa('[aria-label="Buscar na Auditoria"]');
    expect(campos.length).toBe(1);
    await abrirBusca();
    expect(qa('[aria-label="Buscar na Auditoria"]').length).toBe(1);
    expect(qa('input[type="search"], input[aria-label^="Buscar"]').length).toBe(1);
  });

  it("1–2 letras: mostra o aviso, NÃO chama a RPC com a busca e NÃO mostra a lista de antes", async () => {
    await abrirELer();
    const antes = listar().length;
    const inp = await abrirBusca();
    await digitar(inp, "ca");
    await esperar(700);
    expect(texto()).toContain("Digite pelo menos 3 letras");
    expect(listar().length).toBe(antes); // nenhuma chamada nova
    expect(gruposNaTela().length).toBe(0); // a lista sem filtro (mesma chave de cache) não pode ficar de pé como se fosse o resultado
  });

  it("3 letras ou mais: vai para a RPC como `busca` (depois da pausa na digitação)", async () => {
    await abrirELer();
    const inp = await abrirBusca();
    await digitar(inp, "camisa");
    await aguardar(() => !!listar().find((c) => filtrosDa(c).busca === "camisa"), "chamada com a busca", 2500);
    expect(filtrosDa(ultimaListar()).busca).toBe("camisa");
  });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("filtros", () => {
  it("todos os filtros têm rótulo ligado ao controle (leitor de tela) e o painel é recolhível", async () => {
    await abrirELer();
    expect(campo("Pessoa")).toBeNull(); // recolhido
    await abrirFiltros();
    for (const r of ["Pessoa", "Ação", "Área", "De", "Até"]) expect(campo(r), r).toBeTruthy();
    expect(q('button[aria-label="Filtros"]')).toBeTruthy();
    expect(q('[role="switch"][aria-label], [role="switch"][id]')).toBeTruthy();
  });

  it("pessoa: lista as pessoas (a removida com \"(removida)\") e o \"Sistema\"", async () => {
    await abrirELer();
    await abrirFiltros();
    await tecla(campo("Pessoa")!, "Enter");
    await aguardar(() => !!opcao("Ana Admin"), "opções de pessoa");
    expect(opcao("Todas as pessoas")).toBeTruthy();
    expect(opcao("Bruno Souza (removida)")).toBeTruthy();
    expect(opcao("Sistema (ações automáticas)")).toBeTruthy();
    await tecla(opcao("Ana Admin")!, "Enter");
    await aguardar(() => !!listar().find((c) => filtrosDa(c).user_id === ANA), "chamada com a pessoa");
  });

  it("período: \"7 dias\" manda `de`/`ate` no fuso da loja; datas digitadas também", async () => {
    await abrirELer();
    await abrirFiltros();
    await clicar(botaoPorTexto("7 dias")!);
    await aguardar(() => !!ultimaListar() && !!filtrosDa(ultimaListar()).de, "chamada com período");
    const f = filtrosDa(ultimaListar());
    expect(f.de).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00-03:00$/);
    expect(f.ate).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00-03:00$/);
    expect(new Date(f.ate).getTime() - new Date(f.de).getTime()).toBe(7 * 24 * 3600 * 1000);
    await clicar(botaoPorTexto("Hoje")!);
    await aguardar(() => new Date(filtrosDa(ultimaListar()).ate).getTime() - new Date(filtrosDa(ultimaListar()).de).getTime() === 24 * 3600 * 1000, "janela de 1 dia");
  });

  it("período invertido: mostra o aviso do filtro e NÃO chama a RPC", async () => {
    await abrirELer();
    await abrirFiltros();
    const de = campo("De") as HTMLInputElement;
    const ate = campo("Até") as HTMLInputElement;
    await digitar(de, "20/12/2026");
    await digitar(ate, "10/12/2026");
    await esperar(60);
    expect(texto()).toContain("O período está invertido");
    const n = listar().length;
    await esperar(80);
    expect(listar().length).toBe(n);
    expect(gruposNaTela().length).toBe(0);
  });

  it("ação (verbo) e área vão como listas fechadas", async () => {
    await abrirELer();
    await abrirFiltros();
    await marcarNaLista("Ação", "Aprovou");
    await aguardar(() => !!listar().find((c) => filtrosDa(c).verbos?.includes("aprovou")), "chamada com o verbo");
    expect(filtrosDa(ultimaListar()).verbos).toEqual(["aprovou"]);
    await marcarNaLista("Área", "Compras");
    await aguardar(() => !!listar().find((c) => filtrosDa(c).areas?.includes("compras")), "chamada com a área");
    expect(filtrosDa(ultimaListar()).areas).toEqual(["compras"]);
    expect(filtrosDa(ultimaListar()).verbos).toEqual(["aprovou"]);
  });

  it("loja: só o super admin tem o filtro (e só ele manda `tenant_id`)", async () => {
    await abrirELer();
    await abrirFiltros();
    expect(campo("Loja")).toBeNull();
    expect(nomesChamados()).not.toContain("auditoria_falhas_listar");
    await desmontar!(); desmontar = null; document.body.innerHTML = "";

    h.auth = { ...h.auth, isSuperAdmin: true, isTenantAdmin: false };
    h.chamadas = [];
    await abrirELer();
    await abrirFiltros();
    expect(campo("Loja")).toBeTruthy();
    await escolher("Loja", "Loja Dois");
    await aguardar(() => !!listar().find((c) => filtrosDa(c).tenant_id === LOJA_B), "chamada com a loja");
    // as pessoas do filtro vêm da loja escolhida
    await aguardar(() => !!h.chamadas.find((c) => c.nome === "auditoria_pessoas" && c.args?._tenant_id === LOJA_B), "pessoas da loja escolhida");
  });

  it("\"mostrar automáticos\": a RPC avisa que escondeu linhas do sistema e a chave as mostra", async () => {
    await abrirELer();
    expect(texto()).toContain("ações automáticas do sistema");
    expect(filtrosDa(ultimaListar()).mostrar_sistema).toBeUndefined();
    await clicar(botaoPorTexto("Mostrar automáticos")!);
    await aguardar(() => !!listar().find((c) => filtrosDa(c).mostrar_sistema === true), "chamada com mostrar_sistema");
    await aguardar(() => gruposNaTela().some((g) => (g.textContent ?? "").includes("Sistema (manutenção)")), "grupo do sistema na lista");
    expect(texto()).not.toContain("ações automáticas do sistema escondidas");
  });

  it("\"Limpar filtros\" volta tudo ao começo", async () => {
    await abrirELer();
    await abrirFiltros();
    await clicar(botaoPorTexto("7 dias")!);
    await aguardar(() => !!filtrosDa(ultimaListar()).de, "período aplicado");
    await clicar(botaoPorTexto("Limpar filtros")!);
    await aguardar(() => filtrosDa(ultimaListar()).de === undefined, "filtros limpos");
    expect(Object.keys(filtrosDa(ultimaListar()))).toEqual([]);
  });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("atalhos do detalhe", () => {
  it("I-1 \"ver tudo deste produto\": manda `modelo_id` (nunca o rótulo como busca), sem os outros filtros, com a etiqueta \"Produto: …\" que a pessoa pode tirar", async () => {
    await abrirELer();
    await abrirFiltros();
    await clicar(botaoPorTexto("7 dias")!);
    await aguardar(() => !!filtrosDa(ultimaListar()).de, "período aplicado");
    await aguardar(() => gruposNaTela().length > 0, "lista do período");
    await ABRIR_GRUPO(0);
    await clicar(botaoPorTexto("Ver tudo deste produto")!);
    await aguardar(() => !!listar().find((c) => filtrosDa(c).modelo_id === MODELO), "chamada com o produto");
    const f = filtrosDa(ultimaListar());
    expect(f).toEqual({ modelo_id: MODELO }); // admin da loja: sem tenant_id, sem busca, sem período
    expect(listar().some((c) => filtrosDa(c).busca !== undefined)).toBe(false);
    expect(q('[data-testid="auditoria-etiqueta-produto"]')!.textContent).toContain("Produto: REF 4821");
    // a pessoa tira a etiqueta: volta a lista sem produto
    await clicar(q('button[aria-label="Tirar o filtro de produto"]')!);
    await aguardar(() => filtrosDa(ultimaListar()).modelo_id === undefined, "lista sem o produto");
    expect(q('[data-testid="auditoria-etiqueta-produto"]')).toBeNull();
  });

  it("I-1: o super admin manda `modelo_id` + `tenant_id` do GRUPO (nunca mistura lojas) e o Excel/Resumo diz \"Produto\"", async () => {
    h.auth = { ...h.auth, isSuperAdmin: true, isTenantAdmin: false };
    await abrirELer();
    await ABRIR_GRUPO(0);
    await clicar(botaoPorTexto("Ver tudo deste produto")!);
    await aguardar(() => !!listar().find((c) => filtrosDa(c).modelo_id === MODELO), "chamada com o produto");
    expect(filtrosDa(ultimaListar())).toEqual({ modelo_id: MODELO, tenant_id: LOJA_A });
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => h.xlsx !== null, "arquivo gerado");
    expect(filtrosDa(ultimaListar())).toEqual({ modelo_id: MODELO, tenant_id: LOJA_A }); // a exportação usou o MESMO filtro
    const resumo = new Map(h.xlsx!.abas.find((a) => a.nome === "Resumo")!.matriz.map((l) => [String(l[0]), String(l[1] ?? "")]));
    expect(resumo.get("Produto")).toBe("REF 4821");
    expect(resumo.get("Loja")).toBe("Loja Teste");
  });

  it("\"ver tudo desta pessoa neste dia\": a pessoa + o dia da LOJA (13:45Z = 10:45 em São Paulo, dia 19)", async () => {
    await abrirELer();
    await ABRIR_GRUPO(0);
    await clicar(botaoPorTexto("Ver tudo desta pessoa neste dia")!);
    await aguardar(() => !!listar().find((c) => filtrosDa(c).user_id === ANA), "chamada com a pessoa");
    const f = filtrosDa(ultimaListar());
    expect(f.de).toBe("2026-12-19T00:00:00-03:00");
    expect(f.ate).toBe("2026-12-20T00:00:00-03:00");
  });

  it("grupo sem produto não tem o atalho do produto", async () => {
    await abrirELer();
    await ABRIR_GRUPO(1);
    expect(botaoPorTexto("Ver tudo deste produto")).toBeNull();
    expect(botaoPorTexto("Ver tudo desta pessoa neste dia")).toBeTruthy();
  });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("o que o banco avisa nunca some em silêncio", () => {
  it("valor escondido (RF-4): \"sem permissão para ver valores\" no campo, nunca vazio nem —; selo da linha; aviso do topo", async () => {
    h.rpc = (n, a) => (n === "auditoria_listar" ? ok(pagina([G_OCULTO], { mascarado: true })) : servidorPadrao(n, a));
    await abrirELer();
    expect(texto()).toContain("não tem permissão para ver custos");
    await ABRIR_GRUPO(0);
    const det = q('[data-testid="auditoria-detalhe"]')!.textContent ?? "";
    expect(det).toContain("Valor");
    expect(det).toContain(TEXTO_VALOR_OCULTO);
    expect(det).toContain("pago"); // o campo comum aparece
    expect(det).not.toMatch(/Valor:\s*—/);
    expect(det).toContain("texto resumido"); // descricao_resumida
  });

  it("linhas_truncadas: avisa quantas não aparecem", async () => {
    await abrirELer();
    await ABRIR_GRUPO(4);
    expect(q('[data-testid="auditoria-detalhe"]')!.textContent).toContain("Mostrando 1 de 640 alterações");
  });

  it("busca_truncada: avisa que a busca parou nos 200 primeiros produtos", async () => {
    h.rpc = (n, a) => (n === "auditoria_listar" ? ok(pagina([G_ENVIO], { busca_truncada: true })) : servidorPadrao(n, a));
    await abrirELer();
    expect(texto()).toContain("200 primeiros produtos");
  });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("erro de carga nunca vira lista vazia", () => {
  it("erro da RPC: mostra a mensagem + \"Tentar de novo\" (que chama de novo) e NÃO diz \"nenhum registro\"", async () => {
    let falha = true;
    h.rpc = (n, a) => (n === "auditoria_listar" && falha ? erro("connection reset", "08006") : servidorPadrao(n, a));
    await abrir();
    await aguardar(() => /Não foi possível carregar a Auditoria/.test(texto()), "mensagem de erro");
    expect(texto()).not.toContain("Nenhum registro");
    expect(gruposNaTela().length).toBe(0);
    falha = false;
    await clicar(botaoPorTexto("Tentar de novo")!);
    await aguardar(() => gruposNaTela().length === 5, "lista depois de tentar de novo");
  });

  it("resposta torta (grupos não é lista): erro com \"Tentar de novo\", nunca \"nenhum registro\"", async () => {
    h.rpc = (n, a) => (n === "auditoria_listar" ? ok({ grupos: "oi", proximo_cursor: null }) : servidorPadrao(n, a));
    await abrir();
    await aguardar(() => /Não foi possível carregar a Auditoria/.test(texto()), "mensagem de erro");
    expect(texto()).toContain("não entendeu");
    expect(texto()).not.toContain("Nenhum registro");
    expect(botaoPorTexto("Tentar de novo")).toBeTruthy();
  });

  it("só `{grupos: []}` é página vazia (\"Nenhum registro\")", async () => {
    h.rpc = (n, a) => (n === "auditoria_listar" ? ok(pagina([])) : servidorPadrao(n, a));
    await abrir();
    await aguardar(() => /Nenhum registro/.test(texto()), "vazio de verdade");
    expect(texto()).not.toContain("Não foi possível carregar a Auditoria");
  });

  it("sem permissão no servidor (42501): diz que não há acesso, sem \"Tentar de novo\"", async () => {
    h.rpc = (n, a) => (n === "auditoria_listar" ? erro("sem_permissao_ver: auditoria", "42501") : servidorPadrao(n, a));
    await abrir();
    await aguardar(() => /Ver Auditoria/.test(texto()), "mensagem de falta de permissão");
    expect(texto()).not.toContain("Nenhum registro");
  });

  it("falha das pessoas do filtro: avisa no filtro (\"Tentar de novo\"), a lista segue", async () => {
    h.rpc = (n, a) => (n === "auditoria_pessoas" ? erro("timeout", "57014") : servidorPadrao(n, a));
    await abrirELer();
    await abrirFiltros();
    await aguardar(() => /Não foi possível carregar a lista de pessoas/.test(texto()), "aviso das pessoas");
  });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("mais páginas (cursor opaco)", () => {
  it("\"Carregar mais\" devolve o cursor EXATAMENTE como chegou e junta a página; erro da 2ª página não apaga as de cima", async () => {
    const cursor = { q: "2026-12-19T13:45:10.000200Z", c: "s:x|y|z|1", t: "2026-12-19T14:00:00.000000Z", extra: { novo: 1 } };
    let falhaPag2 = true;
    h.rpc = (n, a) => {
      if (n !== "auditoria_listar") return servidorPadrao(n, a);
      if (a._cursor == null) return ok(pagina([G_ENVIO, G_EXCLUIU_OC], { proximo_cursor: cursor }));
      if (falhaPag2) return erro("timeout", "57014");
      return ok(pagina([G_OCULTO]));
    };
    await abrirELer();
    expect(gruposNaTela().length).toBe(2);
    await clicar(botaoPorTexto("Carregar mais")!);
    await aguardar(() => /Não foi possível carregar mais/.test(texto()), "erro da 2ª página");
    expect(gruposNaTela().length).toBe(2); // nada some
    expect(listar().at(-1)!.args._cursor).toEqual(cursor);
    falhaPag2 = false;
    await clicar(botaoPorTexto("Tentar de novo")!);
    await aguardar(() => gruposNaTela().length === 3, "3 grupos");
    expect(botaoPorTexto("Carregar mais")).toBeNull();
  });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("alerta de falhas do registro (só super admin)", () => {
  it("o super admin vê o alerta com a contagem das últimas 24 h e abre a lista", async () => {
    h.auth = { ...h.auth, isSuperAdmin: true, isTenantAdmin: false };
    await abrirELer();
    await aguardar(() => /falhas de registro/.test(texto()), "alerta de falhas");
    expect(texto()).toContain("3 falhas de registro nas últimas 24 horas");
    await clicar(botaoPorTexto("Ver as falhas")!);
    await aguardar(() => /duplicate key value/.test(texto()), "lista das falhas");
    expect(texto()).toContain("artigos");
  });

  it("o admin da loja NÃO vê o alerta e a RPC das falhas nem é chamada", async () => {
    await abrirELer();
    await esperar(60);
    expect(texto()).not.toContain("falhas de registro");
    expect(nomesChamados()).not.toContain("auditoria_falhas_listar");
  });

  it("falha ao ler as falhas: avisa (\"Tentar de novo\"), não finge que não há nenhuma", async () => {
    h.auth = { ...h.auth, isSuperAdmin: true, isTenantAdmin: false };
    h.rpc = (n, a) => (n === "auditoria_falhas_listar" ? erro("timeout", "57014") : servidorPadrao(n, a));
    await abrirELer();
    await aguardar(() => /Não foi possível carregar o alerta de falhas/.test(texto()), "erro do alerta");
  });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("Exportar Excel (até 5.000 linhas, com aviso)", () => {
  const cursorN = (n: number) => ({ q: `2026-12-1${n}T00:00:00.000000Z`, c: `chave-${n}`, t: "2026-12-19T14:00:00.000000Z", opaco: { n } });
  const grupoDe = (n: number, linhas: number, extra: Record<string, unknown> = {}) => grupo({
    chave: `t:2026-11-${String(n + 10).padStart(2, "0")}T10:00:00.000000|${ANA}|${LOJA_A}`, qtd: linhas, rotulo: `Produto ${n}`, modelo_id: null,
    linhas: Array.from({ length: linhas }, (_, i) => linha({ id: `${n}-${i}`, rotulo: `Produto ${n}`, modelo_id: null, descricao: `=SOMA(${i})`, dados: { nome: { de: "a", para: `=SOMA(${i})` } } })), ...extra,
  });

  it("junta as páginas pelo cursor opaco até o teto de 5.000 linhas, corta nele e AVISA (na tela e no arquivo)", async () => {
    const chamadasExport: unknown[] = [];
    h.rpc = (n, a) => {
      if (n !== "auditoria_listar") return servidorPadrao(n, a);
      if (a._cursor == null && !h.xlsx && h.chamadas.filter((c) => c.nome === "auditoria_listar").length === 1) return ok(pagina([G_ENVIO], { proximo_cursor: cursorN(0) })); // a lista da tela
      chamadasExport.push(a._cursor);
      const k = chamadasExport.length;
      return ok(pagina([grupoDe(k, 2000)], { proximo_cursor: cursorN(k) }));
    };
    await abrirELer();
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => h.xlsx !== null, "arquivo gerado", 6000);
    // 2.000 + 2.000 + 1.000 (o resto da 3ª página cortado no teto); o cursor foi devolvido como chegou
    expect(chamadasExport.length).toBe(3);
    expect(chamadasExport[0] ?? null).toBeNull();
    expect(chamadasExport[1]).toEqual(cursorN(1));
    expect(chamadasExport[2]).toEqual(cursorN(2));
    const dados = h.xlsx!.abas[0].matriz;
    expect(dados.length).toBe(5001); // cabeçalho + 5.000 linhas
    expect(h.xlsx!.nome).toMatch(/^auditoria-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(texto()).toContain("5.000");
    expect(texto()).toContain("O Excel parou");
    // o corte também está DENTRO do arquivo (outra aba), não só na tela
    const resumo = h.xlsx!.abas.find((a) => a.nome === "Resumo")!;
    expect(resumo.matriz.flat().join(" ")).toContain("parou");
    // injeção de fórmula: célula que começaria com "=" ganha apóstrofo; nenhuma célula do arquivo começa com = + - @
    expect(dados.flat().some((c) => typeof c === "string" && c.startsWith("'=SOMA("))).toBe(true);
    expect(dados.slice(1).flat().some((c) => typeof c === "string" && /^[=+\-@\t\r]/.test(c))).toBe(false);
  });

  it("sem corte quando a lista acaba antes do teto: sem aviso de corte", async () => {
    h.rpc = (n, a) => (n === "auditoria_listar" ? ok(pagina([G_ENVIO, G_EXCLUIU_OC])) : servidorPadrao(n, a));
    await abrirELer();
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => h.xlsx !== null, "arquivo gerado");
    expect(h.xlsx!.abas[0].matriz.length).toBe(1 + 3); // 2 linhas do grupo 1 + 1 do grupo 2
    expect(texto()).not.toContain("O Excel parou");
  });

  it("o Excel respeita o valor escondido (RF-4): sai o texto de aviso, nunca o valor", async () => {
    h.rpc = (n, a) => (n === "auditoria_listar" ? ok(pagina([G_OCULTO], { mascarado: true })) : servidorPadrao(n, a));
    await abrirELer();
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => h.xlsx !== null, "arquivo gerado");
    const tudo = JSON.stringify(h.xlsx!.abas[0].matriz);
    expect(tudo).toContain(TEXTO_VALOR_OCULTO);
    expect(tudo).toContain("pago");
  });

  it("grupo cortado pelo banco (linhas_truncadas) e busca truncada também ficam avisados", async () => {
    h.rpc = (n, a) => (n === "auditoria_listar" ? ok(pagina([G_GRANDE], { busca_truncada: true })) : servidorPadrao(n, a));
    await abrirELer();
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => h.xlsx !== null, "arquivo gerado");
    expect(texto()).toContain("640");
    expect(texto()).toContain("200 primeiros produtos");
    const resumo = h.xlsx!.abas.find((a) => a.nome === "Resumo")!.matriz.flat().join(" ");
    expect(resumo).toContain("500");
    expect(resumo).toContain("200 primeiros produtos");
  });

  it("erro numa página do Excel: avisa e NÃO baixa um arquivo pela metade", async () => {
    let n = 0;
    h.rpc = (nome, a) => {
      if (nome !== "auditoria_listar") return servidorPadrao(nome, a);
      n++;
      if (n === 1) return ok(pagina([G_ENVIO], { proximo_cursor: cursorN(1) }));
      return erro("timeout", "57014");
    };
    await abrirELer();
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => /Não foi possível gerar o Excel/.test(texto()), "erro do Excel");
    expect(h.xlsx).toBeNull();
  });

  it("não exporta com filtro bloqueado (busca de 1–2 letras)", async () => {
    await abrirELer();
    const inp = await abrirBusca();
    await digitar(inp, "ab");
    await esperar(700);
    expect((botaoPorTexto("Exportar Excel") as HTMLButtonElement).disabled).toBe(true);
  });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("celular (360 px) e teclado: o que dá para provar sem navegador", () => {
  it("o botão de cada linha é um <button> com aria-expanded (teclado: Enter/Espaço abrem)", async () => {
    await abrirELer();
    for (const g of gruposNaTela()) {
      const b = g.querySelector("button[aria-expanded]")!;
      expect(b.tagName).toBe("BUTTON");
      expect(b.getAttribute("aria-controls") || b.getAttribute("aria-expanded")).toBeTruthy();
    }
  });
  it("no celular os filtros ficam num painel recolhível e a lupa abre numa janela (nada de campo espremido no topo)", async () => {
    h.mobile = true;
    await abrirELer();
    expect(q('input[aria-label="Buscar na Auditoria"]')).toBeNull();
    expect(q('button[aria-label="Buscar na Auditoria"]')).toBeTruthy();
    expect(campo("Pessoa")).toBeNull();
    await abrirFiltros();
    expect(campo("Pessoa")).toBeTruthy();
  });
});
