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
  tenantId: "37889b78-fffb-404b-8c75-18b7e50a1d9b",
  mobile: false,
  chamadas: [] as { nome: string; args: any }[],
  ordemEventos: [] as string[],
  rpc: ((_n: string, _a: any) => ({ data: null, error: null })) as (n: string, a: any) => { data: unknown; error: unknown } | Promise<{ data: unknown; error: unknown }>,
  lojas: [] as { id: string; nome: string }[],
  navegou: [] as string[],
  xlsx: null as null | { nome: string; abas: { nome: string; matriz: (string | number)[][] }[] },
  xlsxCount: 0,
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string, args: any) => {
      h.chamadas.push({ nome, args });
      if (nome === "auditoria_registrar_exportacao") h.ordemEventos.push("registrar");
      return Promise.resolve().then(() => h.rpc(nome, args));
    },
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
  useActiveTenant: () => ({ tenantId: h.tenantId, resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
  useActiveTenantId: () => h.tenantId,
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
  writeFile: (wb: any, nome: string) => {
    h.ordemEventos.push("xlsx");
    h.xlsxCount++;
    h.xlsx = { nome, abas: wb.abas };
  },
}));

import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { montar, esperar, aguardar, clicar, digitar, botaoPorTexto } from "./_fix_hidratacao/dom-helpers";
import { Route } from "@/routes/_authenticated/admin/auditoria";
import { deveRepetirConsultaAuditoria } from "@/components/auditoria/useAuditoria";
import { COLUNAS_EXCEL } from "@/lib/auditoria/exportar";
import { RespostaAuditoriaInvalida } from "@/lib/auditoria/leitor";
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
async function abrir(qc?: QueryClient) {
  const client = qc ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const C = (Route as any).options.component;
  const m = await montar(createElement(QueryClientProvider, { client }, createElement(C)));
  desmontar = m.desmontar;
  return client;
}
async function abrirELer(qc?: QueryClient) {
  const client = await abrir(qc);
  await aguardar(() => gruposNaTela().length > 0, "grupos na tela");
  return client;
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
  h.tenantId = LOJA_A;
  h.mobile = false;
  h.chamadas = [];
  h.ordemEventos = [];
  h.rpc = servidorPadrao;
  h.lojas = [{ id: LOJA_A, nome: "Loja Teste" }, { id: LOJA_B, nome: "Loja Dois" }];
  h.navegou = [];
  h.xlsx = null;
  h.xlsxCount = 0;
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
    await aguardar(() => botaoPorTexto("Limpar filtros") === null, "filtros limpos");
    // com staleTime (M-5), voltar ao filtro vazio reaproveita o cache; a exportação confirma que `montados.filtros` voltou a `{}`
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => h.xlsx !== null, "exportação sem filtros");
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
    // a pessoa tira a etiqueta: volta a lista sem produto (reaproveita o cache de `{}` via staleTime e remove `modelo_id` dos filtros ativos)
    await clicar(q('button[aria-label="Tirar o filtro de produto"]')!);
    await aguardar(() => q('[data-testid="auditoria-etiqueta-produto"]') === null, "etiqueta removida");
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => h.xlsx !== null, "exportação sem o produto");
    expect(filtrosDa(ultimaListar()).modelo_id).toBeUndefined();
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
    expect(h.xlsx!.nome).toMatch(/^auditoria-\d{8}-\d{4}\.xlsx$/);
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

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe("Rodada 1 — I-2, auditoria_registrar_exportacao (§12.1), M-1, M-4, M-5, M-6, M-7, M-10, M-13", () => {
  it("I-2: erro no Excel → digitar 2 letras bloqueia 'Tentar de novo' (disabled e nenhuma chamada nova)", async () => {
    let n = 0;
    h.rpc = (nome, a) => {
      if (nome !== "auditoria_listar") return servidorPadrao(nome, a);
      n++;
      if (n === 1) return ok(pagina([G_ENVIO]));
      return erro("timeout", "57014");
    };
    await abrirELer();
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => /Não foi possível gerar o Excel/.test(texto()), "alerta de erro do Excel");

    const inp = await abrirBusca();
    await digitar(inp, "ab");
    await esperar(700);
    expect(texto()).toContain("Digite pelo menos 3 letras");

    const btnTentar = botaoPorTexto("Tentar de novo") as HTMLButtonElement | null;
    expect(btnTentar).toBeTruthy();
    expect(btnTentar!.disabled).toBe(true);
    const antes = h.chamadas.length;
    await clicar(btnTentar!);
    await esperar(50);
    expect(h.chamadas.length).toBe(antes);
    expect(h.xlsx).toBeNull();
  });

  it("§12.1: chama `auditoria_registrar_exportacao` ANTES de baixar o Excel, com os mesmos `_filtros` e `_linhas`", async () => {
    await abrirELer();
    await abrirFiltros();
    await marcarNaLista("Área", "Explosão");
    await aguardar(() => !!listar().find((c) => filtrosDa(c).areas?.includes("explosao")), "filtro de área aplicado");
    h.ordemEventos = [];
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => h.xlsx !== null, "arquivo gerado");

    const reg = h.chamadas.filter((c) => c.nome === "auditoria_registrar_exportacao");
    expect(reg).toHaveLength(1);
    expect(reg[0].args).toEqual({ _filtros: { areas: ["explosao"] }, _linhas: 2 });
    expect(h.ordemEventos).toEqual(["registrar", "xlsx"]);
  });

  it("§12.1 (sem registro, sem exportação): falha em `auditoria_registrar_exportacao` mostra erro em PT e NÃO baixa o arquivo", async () => {
    h.rpc = (nome, a) => {
      if (nome === "auditoria_registrar_exportacao") return erro("auditoria_obrigatoria: audit_log", "P0001");
      return servidorPadrao(nome, a);
    };
    await abrirELer();
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => /Não foi possível gerar o Excel/.test(texto()), "erro na tela");
    expect(texto()).toContain("registrá-la na Auditoria");
    expect(h.xlsx).toBeNull();
    expect(h.xlsxCount).toBe(0);
  });

  it("§12.1: grupo com verbo `exportou` mostra 'Exportou' e formata 'Filtros usados' resolvendo nomes de pessoa e loja", async () => {
    h.auth = { ...h.auth, isSuperAdmin: true, isTenantAdmin: false };
    const G_EXP = grupo({
      chave: `t:2026-12-19T14:00:00.000000|${ANA}|${LOJA_A}`,
      verbo: "exportou",
      area: "sistema",
      rotulo: null,
      modelo_id: null,
      linhas: [linha({
        id: "e1",
        acao: "editar",
        entidade: "Auditoria",
        tabela: "audit_log",
        verbo: "exportou",
        area: "sistema",
        rotulo: null,
        modelo_id: null,
        descricao: "Exportou a Auditoria para Excel",
        dados: {
          "Linhas exportadas": { de: null, para: 42 },
          "Filtros usados": { de: null, para: { busca: "camisa", user_id: ANA, tenant_id: LOJA_A, areas: ["compras"] } },
        },
      })],
    });
    h.rpc = (n, a) => (n === "auditoria_listar" ? ok(pagina([G_EXP])) : servidorPadrao(n, a));
    await abrirELer();
    expect(gruposNaTela()[0].textContent).toContain("Exportou");
    await ABRIR_GRUPO(0);
    const det = q('[data-testid="auditoria-detalhe"]')!.textContent ?? "";
    expect(det).toContain("42");
    expect(det).toContain("Busca: camisa");
    expect(det).toContain("Pessoa: Ana Admin");
    expect(det).toContain("Loja: Loja Teste");
    expect(det).toContain("Área: Compras");
  });

  it("M-1 (RF-4): cache separa por usuário (`user.id` na queryKey) — usuário B não vê cache sem máscara do usuário A", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    h.auth = { ...h.auth, user: { id: "usuario-A" } };
    h.rpc = (n, a) => (n === "auditoria_listar" ? ok(pagina([G_ENVIO])) : servidorPadrao(n, a));
    await abrirELer(qc);
    expect(gruposNaTela()[0].textContent).toContain("REF 4821");
    await desmontar!(); desmontar = null; document.body.innerHTML = "";

    // Usuário B na MESMA loja, com RPC atrasada: NÃO pode enxergar o grupo em cache de A enquanto carrega
    let resolverB!: (r: Resp) => void;
    const pB = new Promise<Resp>((res) => { resolverB = res; });
    h.auth = { ...h.auth, user: { id: "usuario-B" } };
    h.rpc = (n, a) => (n === "auditoria_listar" ? pB : servidorPadrao(n, a));
    await abrir(qc);
    await esperar(40);
    expect(gruposNaTela().length).toBe(0);
    expect(texto()).not.toContain("REF 4821");

    resolverB(ok(pagina([G_OCULTO], { mascarado: true })));
    await aguardar(() => gruposNaTela().length === 1, "lista mascarada de B");
    expect(gruposNaTela()[0].textContent).toContain("Parcela 1");
  });

  it("M-4: aviso de SUCESSO da exportação some ao mudar filtro e tem botão fechar; aviso de ERRO também tem botão fechar", async () => {
    await abrirELer();
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => /Excel gerado:/.test(texto()), "aviso de sucesso");

    // botão fechar no sucesso
    await clicar(q('button[aria-label="Fechar aviso"]')!);
    await aguardar(() => !/Excel gerado:/.test(texto()), "sucesso fechado pelo botão");

    // gera de novo e muda filtro → sucesso some sozinho
    h.xlsx = null;
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => /Excel gerado:/.test(texto()), "aviso de sucesso de novo");
    await abrirFiltros();
    await clicar(botaoPorTexto("7 dias")!);
    await aguardar(() => !/Excel gerado:/.test(texto()), "sucesso sumiu ao mudar filtro");

    // erro da exportação tem botão fechar
    h.rpc = (nome, a) => (nome === "auditoria_registrar_exportacao" ? erro("auditoria_obrigatoria: audit_log", "P0001") : servidorPadrao(nome, a));
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => /Não foi possível gerar o Excel/.test(texto()), "aviso de erro");
    await clicar(q('button[aria-label="Fechar aviso"]')!);
    await aguardar(() => !/Não foi possível gerar o Excel/.test(texto()), "erro fechado pelo botão");
  });

  it("M-5: staleTime de 30 s evita recarregar ao voltar logo; erro de recarga com dados já na tela mostra aviso sem apagar a lista", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await abrirELer(qc);
    const chamadasInicial = listar().length;
    await desmontar!(); desmontar = null; document.body.innerHTML = "";

    // voltar dentro de 30 s reaproveita o cache (0 novas chamadas)
    await abrirELer(qc);
    await esperar(50);
    expect(listar().length).toBe(chamadasInicial);

    // forçar invalidação com erro no servidor → lista anterior permanece + aviso de erro de recarga aparece
    h.rpc = (n, a) => (n === "auditoria_listar" ? erro("timeout", "57014") : servidorPadrao(n, a));
    void qc.invalidateQueries({ queryKey: ["auditoria", "lista"] });
    await aguardar(() => /Não foi possível atualizar a lista/.test(texto()), "aviso de erro de recarga");
    expect(gruposNaTela().length).toBe(5);
    expect(botaoPorTexto("Tentar de novo")).toBeTruthy();
  });

  it("M-6: helper `deveRepetirConsultaAuditoria` respeita retry:false, bloqueia 42501/P0001/RespostaAuditoriaInvalida e limita transitórios a 2", () => {
    const transitorio = { code: "57014", message: "timeout" };
    expect(deveRepetirConsultaAuditoria(0, transitorio, false)).toBe(false);
    expect(deveRepetirConsultaAuditoria(0, { code: "42501", message: "sem_permissao_ver: auditoria" }, 3)).toBe(false);
    expect(deveRepetirConsultaAuditoria(0, { code: "P0001", message: "auditoria_filtro_invalido: de" }, 3)).toBe(false);
    expect(deveRepetirConsultaAuditoria(0, new RespostaAuditoriaInvalida("auditoria_listar", "torta"), 3)).toBe(false);
    expect(deveRepetirConsultaAuditoria(0, transitorio, 3)).toBe(true);
    expect(deveRepetirConsultaAuditoria(1, transitorio, 3)).toBe(true);
    expect(deveRepetirConsultaAuditoria(2, transitorio, 3)).toBe(false);
  });

  it("M-6: com QueryClient de produção (retry: 3), 42501 / P0001 / resposta inválida NÃO repetem (1 chamada só)", async () => {
    for (const [rotulo, resp] of [
      ["42501", erro("sem_permissao_ver: auditoria", "42501")],
      ["P0001", erro("auditoria_filtro_invalido: de", "P0001")],
      ["resposta inválida", ok({ grupos: "torta" })],
    ] as const) {
      h.chamadas = [];
      h.rpc = (n, a) => (n === "auditoria_listar" ? resp : servidorPadrao(n, a));
      const qc = new QueryClient({ defaultOptions: { queries: { retry: 3, retryDelay: 5 } } });
      await abrir(qc);
      await aguardar(() => !!q('[role="alert"]'), `alerta imediato para ${rotulo}`);
      await esperar(40);
      expect(listar().length, rotulo).toBe(1);
      await desmontar!(); desmontar = null; document.body.innerHTML = "";
    }
  });

  it("M-7: super admin troca a Loja → zera a Pessoa escolhida (não manda user_id velho nem mostra 'Pessoa escolhida')", async () => {
    h.auth = { ...h.auth, isSuperAdmin: true, isTenantAdmin: false };
    await abrirELer();
    await abrirFiltros();
    await escolher("Pessoa", "Ana Admin");
    await aguardar(() => filtrosDa(ultimaListar()).user_id === ANA, "Ana selecionada");

    // agora troca a Loja para Loja Dois
    await escolher("Loja", "Loja Dois");
    await aguardar(() => filtrosDa(ultimaListar()).tenant_id === LOJA_B, "Loja Dois aplicada");
    expect(filtrosDa(ultimaListar()).user_id).toBeUndefined();
    expect(campo("Pessoa")!.textContent).toContain("Todas as pessoas");
    expect(texto()).not.toContain("Pessoa escolhida");
  });

  it("M-10: resposta atrasada de filtro antigo NÃO sobrescreve o resultado do filtro novo", async () => {
    let resolverLenta!: (r: Resp) => void;
    const pLenta = new Promise<Resp>((res) => { resolverLenta = res; });
    h.rpc = (n, a) => {
      if (n !== "auditoria_listar") return servidorPadrao(n, a);
      const areas: string[] = a?._filtros?.areas ?? [];
      if (areas.length === 1 && areas[0] === "compras") return pLenta;
      if (areas.includes("explosao")) return ok(pagina([G_CAD_REMOVIDA]));
      return servidorPadrao(n, a);
    };
    await abrirELer();
    await abrirFiltros();
    // marca Compras (dispara chamada lenta) — o popover de Área continua aberto
    await marcarNaLista("Área", "Compras");
    await aguardar(() => listar().some((c) => filtrosDa(c).areas?.includes("compras")), "chamada lenta disparada");
    // antes de Compras voltar, marca Explosão no MESMO popover já aberto (chega rápido com G_CAD_REMOVIDA)
    const labelExplosao = qa<HTMLLabelElement>("label").find((x) => (x.textContent ?? "").trim() === "Explosão")!;
    await clicar(labelExplosao.querySelector<HTMLElement>('button[role="checkbox"]')!);
    await aguardar(() => gruposNaTela().length === 1 && (gruposNaTela()[0].textContent ?? "").includes("REF 4821"), "resultado novo na tela");

    // agora a resposta atrasada de Compras chega depois: NÃO pode sobrescrever a tela!
    resolverLenta(ok(pagina([G_EXCLUIU_OC])));
    await esperar(80);
    expect(gruposNaTela().length).toBe(1);
    expect(gruposNaTela()[0].textContent).toContain("REF 4821");
    expect(gruposNaTela()[0].textContent).not.toContain("OC 123");
  });

  it("M-10: troca da loja ativa separa o cache (não mostra dados da loja anterior)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    h.tenantId = LOJA_A;
    h.rpc = (n, a) => (n === "auditoria_listar" ? ok(pagina([G_ENVIO])) : servidorPadrao(n, a));
    await abrirELer(qc);
    expect(gruposNaTela()[0].textContent).toContain("REF 4821");
    await desmontar!(); desmontar = null; document.body.innerHTML = "";

    h.tenantId = LOJA_B;
    h.rpc = (n, a) => (n === "auditoria_listar" ? ok(pagina([G_EXCLUIU_OC])) : servidorPadrao(n, a));
    await abrirELer(qc);
    expect(gruposNaTela().length).toBe(1);
    expect(gruposNaTela()[0].textContent).toContain("OC 123");
    expect(texto()).not.toContain("REF 4821");
  });

  it("M-10: clique duplo no mesmo instante em 'Exportar Excel' gera e registra apenas UMA exportação", async () => {
    let resolverExport!: (r: Resp) => void;
    const pExport = new Promise<Resp>((res) => { resolverExport = res; });
    let chamouListaInicial = false;
    h.rpc = (n, a) => {
      if (n === "auditoria_listar") {
        if (!chamouListaInicial) {
          chamouListaInicial = true;
          return ok(pagina([G_ENVIO]));
        }
        return pExport;
      }
      return servidorPadrao(n, a);
    };
    await abrirELer();
    const btn = botaoPorTexto("Exportar Excel") as HTMLButtonElement;
    // dois cliques síncronos antes do React re-renderizar `disabled`
    btn.click();
    btn.click();
    await esperar(30);
    resolverExport(ok(pagina([G_ENVIO])));
    await aguardar(() => h.xlsxCount > 0, "arquivo gerado");
    await esperar(50);
    expect(h.chamadas.filter((c) => c.nome === "auditoria_registrar_exportacao")).toHaveLength(1);
    expect(h.xlsxCount).toBe(1);
  });

  it("M-13: placeholder da lupa é curto ('REF, nome, SKU ou OC') para não cortar no campo w-56", async () => {
    await abrirELer();
    const inp = await abrirBusca();
    expect(inp.placeholder).toBe("REF, nome, SKU ou OC");
  });

  it("R2-I1: busca digitada pendente no debounce (ou curta) desabilita 'Exportar Excel' imediatamente", async () => {
    await abrirELer();
    const inp = await abrirBusca();
    const btn = botaoPorTexto("Exportar Excel") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    await digitar(inp, "ab");
    expect(btn.disabled).toBe(true);
    await clicar(btn);
    await esperar(40);
    expect(h.chamadas.filter((c) => c.nome === "auditoria_registrar_exportacao")).toHaveLength(0);
    expect(h.xlsxCount).toBe(0);
  });

  it("R2-I2: 'Filtros usados' com `modelo_id` pede resolução via `conjunto_id` e exibe o nome do produto em vez do UUID", async () => {
    const G_EXP_PROD = grupo({
      chave: `t:2026-12-16T11:00:00.000000|${ANA}|${LOJA_A}`,
      verbo: "exportou",
      area: "sistema",
      rotulo: null,
      modelo_id: null,
      linhas: [linha({
        id: "ep1",
        acao: "editar",
        entidade: "Auditoria",
        tabela: "audit_log",
        verbo: "exportou",
        area: "sistema",
        rotulo: null,
        modelo_id: null,
        descricao: "Exportou a Auditoria para Excel",
        dados: {
          "Linhas exportadas": { de: null, para: 7 },
          "Filtros usados": { de: null, para: { modelo_id: MODELO } },
        },
      })],
    });
    h.rpc = (n, a) => {
      if (n === "auditoria_listar") return ok(pagina([G_EXP_PROD]));
      if (n === "audit_resolver_referencias") return ok({ [MODELO]: "Vestido Floral" });
      return servidorPadrao(n, a);
    };
    await abrirELer();
    await ABRIR_GRUPO(0);
    await aguardar(() => (q('[data-testid="auditoria-detalhe"]')?.textContent ?? "").includes("Produto: Vestido Floral"), "nome do produto resolvido em Filtros usados");
    expect(q('[data-testid="auditoria-detalhe"]')!.textContent).not.toContain(MODELO);
  });

  it("R2-I3: erro 42501 na lista desabilita 'Exportar Excel'; erro 42501 na exportação oculta 'Tentar de novo'", async () => {
    h.rpc = (n, a) => (n === "auditoria_listar" ? erro("sem_permissao_ver: auditoria", "42501") : servidorPadrao(n, a));
    await abrir();
    await aguardar(() => /Sem acesso à Auditoria/.test(texto()), "estado 42501 na lista");
    expect((botaoPorTexto("Exportar Excel") as HTMLButtonElement).disabled).toBe(true);
    await desmontar!(); desmontar = null; document.body.innerHTML = "";

    h.rpc = (n, a) => (n === "auditoria_registrar_exportacao" ? erro("sem_permissao_ver: auditoria", "42501") : servidorPadrao(n, a));
    await abrirELer();
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => /Não foi possível gerar o Excel/.test(texto()), "erro 42501 na exportação");
    expect(botaoPorTexto("Tentar de novo")).toBeNull();
  });

  it("R3-1: mudar a busca ENQUANTO o Excel é gerado não trava o botão: ele volta a ficar disponível", async () => {
    await abrirELer();
    let soltar: () => void = () => {};
    const porta = new Promise<void>((r) => { soltar = r; });
    h.rpc = async (n: string, a: unknown) => {
      if (n === "auditoria_registrar_exportacao") await porta;
      return (servidorPadrao as (n: string, a: unknown) => unknown)(n, a);
    };
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => h.chamadas.some((c) => c.nome === "auditoria_registrar_exportacao"), "exportação em andamento");
    const inp = await abrirBusca();
    await digitar(inp, "vestido");
    await esperar(700); // passa a pausa da busca: o filtro mudou no meio da exportação
    soltar();
    await aguardar(() => { const b = botaoPorTexto("Exportar Excel") as HTMLButtonElement | null; return Boolean(b) && !b!.disabled; }, "botão Exportar liberado de novo");
    // já registrada na Auditoria: o arquivo tem de ser entregue (senão a Auditoria diria que exportou algo que ninguém recebeu)
    expect(h.xlsxCount).toBe(1);
  });
});

// ── Mural: o banco (`fn_audit`) escreve o NOME DA TABELA em `entidade` e na `descricao` de adesivo e vaga, e deixa o `rotulo` vazio (medido na cópia local: 27 linhas de `mural_adesivos`, 1 de `mural_vagas`).
// A pessoa nunca vê "mural_adesivos": nem no título da linha da lista, nem nas colunas Entidade e Descrição do Excel. (Revisão final, rodada 2 — o `leitor.ts` não muda: a máscara de custo usa a entidade CRUA.)
describe("Auditoria × Mural — nome amigável na lista e no Excel (nunca o nome da tabela)", () => {
  const COL_ENTIDADE = COLUNAS_EXCEL.indexOf("Entidade");
  const COL_DESCRICAO = COLUNAS_EXCEL.indexOf("Descrição");
  const G_ADESIVO = grupo({
    chave: `t:2026-12-20T10:00:00.000000|${ANA}|${LOJA_A}`, verbo: "criou", area: "planejamento", rotulo: null, modelo_id: null,
    linhas: [linha({ id: "ma1", acao: "criar", entidade: "mural_adesivos", tabela: "mural_adesivos", descricao: "Criou mural_adesivos", rotulo: null, modelo_id: null, verbo: "criou", dados: { texto: { de: null, para: "Chegou o tecido" } } })],
  });
  const G_VAGA = grupo({
    chave: `t:2026-12-20T11:00:00.000000|${ANA}|${LOJA_A}`, verbo: "criou", area: "planejamento", rotulo: null, modelo_id: null,
    linhas: [linha({ id: "mv1", acao: "criar", entidade: "mural_vagas", tabela: "mural_vagas", descricao: "Criou mural_vagas", rotulo: null, modelo_id: null, verbo: "criou", dados: { numero: { de: null, para: 2 } } })],
  });
  const G_ADESIVO_COM_ROTULO = grupo({
    chave: `t:2026-12-20T12:00:00.000000|${ANA}|${LOJA_A}`, verbo: "editou", area: "planejamento", rotulo: "Mural do Verão", modelo_id: null,
    linhas: [linha({ id: "ma2", entidade: "mural_adesivos", tabela: "mural_adesivos", descricao: "Editou mural_adesivos", rotulo: "Mural do Verão", modelo_id: null, dados: { texto: { de: "a", para: "b" } } })],
  });
  const servidorMural = (n: string, a: unknown) => (n === "auditoria_listar" ? ok(pagina([G_ADESIVO, G_VAGA, G_ADESIVO_COM_ROTULO])) : (servidorPadrao as (n: string, a: unknown) => Resp)(n, a));

  it("o título de cada linha da lista é o nome amigável (adesivo e vaga sem rótulo); com rótulo, o rótulo manda", async () => {
    h.rpc = servidorMural;
    await abrirELer();
    const titulos = gruposNaTela().map((g) => g.querySelector(".line-clamp-2")?.textContent ?? "");
    expect(titulos).toEqual(["Adesivo do Mural", "Vaga do Mural", "Mural do Verão"]);
    expect(gruposNaTela().map((g) => g.textContent ?? "").join(" ")).not.toMatch(/mural_(adesivos|vagas)/);
  });

  it("o Excel traz o nome amigável nas colunas Entidade e Descrição, e nenhum `mural_*` em lugar nenhum da planilha", async () => {
    h.rpc = servidorMural;
    await abrirELer();
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => h.xlsx !== null, "arquivo gerado");
    const [cabecalho, ...linhas] = h.xlsx!.abas[0].matriz;
    expect(cabecalho[COL_ENTIDADE]).toBe("Entidade");
    expect(cabecalho[COL_DESCRICAO]).toBe("Descrição");
    expect(linhas.map((l) => [l[COL_ENTIDADE], l[COL_DESCRICAO]])).toEqual([
      ["Adesivo do Mural", "Criou Adesivo do Mural"],
      ["Vaga do Mural", "Criou Vaga do Mural"],
      ["Adesivo do Mural", "Editou Adesivo do Mural"],
    ]);
    expect(JSON.stringify(h.xlsx!.abas)).not.toMatch(/mural_(adesivos|vagas)/);
  });
});

// ── Mural, rodada 4: as ações que o Mural grava por `_audit_acao` (aparência, fotos de referência, pedido de troca) chegam com entidade 'Mural' e a TABELA diz qual é. A frase do banco vem sem acento.
// Os formatos abaixo são os da cópia local (medidos no `audit_log`): aparência e fotos sem rótulo nem produto; o pedido de troca é do CARD (rótulo = a REF, `modelo_id` do card); o card criado pela vaga grava na `modelos`.
describe("Auditoria × Mural — ações da entidade 'Mural': nome pela tabela e frase com acento (lista, detalhe e Excel)", () => {
  const COL_ENTIDADE = COLUNAS_EXCEL.indexOf("Entidade");
  const COL_DESCRICAO = COLUNAS_EXCEL.indexOf("Descrição");
  const doMural = (id: string, quandoSeg: string, tabela: string, descricao: string, extra: Record<string, unknown>, dados: Record<string, unknown>) => grupo({
    chave: `t:2026-12-20T10:00:${quandoSeg}.000000|${ANA}|${LOJA_A}`, verbo: "editou", area: "planejamento", rotulo: null, modelo_id: null, ...extra,
    linhas: [linha({ id, acao: "editar", entidade: "Mural", tabela, descricao, rotulo: null, modelo_id: null, registro_id: id, verbo: "editou", dados, ...extra })],
  });
  const G_APARENCIA = doMural("ap1", "01", "mural_aparencia", "Aparencia do Mural alterada", {}, { alvo: { de: null, para: "faixa" }, para: { de: null, para: { cor_fundo: "#f8dfe3" } } });
  const G_FOTOS = doMural("fo1", "02", "mural_referencias_arranjo", "Fotos de referencia do Mural reorganizadas", {}, { fotos_na_ordem: { de: null, para: 3 } });
  const G_TROCA = doMural("tr1", "03", "mural_pedidos_troca", "Pedido de troca de lancamento", { rotulo: "REF 4821", modelo_id: MODELO }, { motivo: { de: null, para: "atraso do tecido" } });
  const G_CARD_DA_VAGA = doMural("cv1", "04", "modelos", "Card criado pela vaga do Mural", { rotulo: "REF 4822", modelo_id: MODELO, verbo: "criou", acao: "criar" }, { "Coleção": { de: null, para: "SUMMER 27" } });
  const G_REPETICAO = doMural("rp1", "05", "modelos", "Repeticao criada pela vaga do Mural", { rotulo: "REF 4823", modelo_id: MODELO, verbo: "criou", acao: "criar" }, { "Coleção": { de: null, para: "SUMMER 27" } });
  const G_DE_FORA = grupo({
    chave: `t:2026-12-20T10:00:06.000000|${ANA}|${LOJA_A}`, verbo: "editou", area: "financeiro", rotulo: null, modelo_id: null,
    linhas: [linha({ id: "of1", entidade: "Parcela", tabela: "parcelas", descricao: "Editou Parcela — lancamento do fornecedor", rotulo: null, modelo_id: null, dados: { valor: { de: 1, para: 2 } } })],
  });
  const todos = [G_APARENCIA, G_FOTOS, G_TROCA, G_CARD_DA_VAGA, G_REPETICAO, G_DE_FORA];
  const servidor = (n: string, a: unknown) => (n === "auditoria_listar" ? ok(pagina(todos)) : (servidorPadrao as (n: string, a: unknown) => Resp)(n, a));

  it("lista: aparência e fotos (sem rótulo) saem com o nome da ação; troca e cards da vaga mostram o rótulo (a REF); o que não é do Mural segue como estava", async () => {
    h.rpc = servidor;
    await abrirELer();
    const titulos = gruposNaTela().map((g) => g.querySelector(".line-clamp-2")?.textContent ?? "");
    expect(titulos).toEqual(["Aparência do Mural", "Fotos de referência do Mural", "REF 4821", "REF 4822", "REF 4823", "Parcela"]);
    expect(titulos.join(" ")).not.toMatch(/^Mural$|mural_/);
  });

  it("detalhe: a frase de cada ação do Mural aparece com acento; frase que já é certa e texto de fora do Mural ficam como vieram", async () => {
    h.rpc = servidor;
    await abrirELer();
    for (let i = 0; i < todos.length; i++) await ABRIR_GRUPO(i);
    await aguardar(() => qa('[data-testid="auditoria-detalhe"]').length === todos.length && !gruposNaTela().some((g) => (g.textContent ?? "").includes("Carregando")), "os 6 detalhes");
    const dets = qa('[data-testid="auditoria-detalhe"]').map((d) => d.textContent ?? "");
    expect(dets[0]).toContain("Aparência do Mural alterada");
    expect(dets[1]).toContain("Fotos de referência do Mural reorganizadas");
    expect(dets[2]).toContain("Pedido de troca de lançamento");
    expect(dets[3]).toContain("Card criado pela vaga do Mural");
    expect(dets[4]).toContain("Repetição criada pela vaga do Mural");
    expect(dets[5]).toContain("Editou Parcela");
    expect(dets[5]).toContain("lancamento do fornecedor");
    expect(dets.join(" ")).not.toMatch(/Aparencia|referencia do Mural|Repeticao|troca de lancamento/);
  });

  it("Excel: a coluna Entidade traz o nome da ação pela tabela e a coluna Descrição a frase com acento", async () => {
    h.rpc = servidor;
    await abrirELer();
    await clicar(botaoPorTexto("Exportar Excel")!);
    await aguardar(() => h.xlsx !== null, "arquivo gerado");
    const [, ...linhas] = h.xlsx!.abas[0].matriz;
    expect(linhas.map((l) => [l[COL_ENTIDADE], l[COL_DESCRICAO]])).toEqual([
      ["Aparência do Mural", "Aparência do Mural alterada"],
      ["Fotos de referência do Mural", "Fotos de referência do Mural reorganizadas"],
      ["Pedido de troca de lançamento", "Pedido de troca de lançamento"],
      ["Mural", "Card criado pela vaga do Mural"],
      ["Mural", "Repetição criada pela vaga do Mural"],
      ["Parcela", "Editou Parcela — lancamento do fornecedor"],
    ]);
  });
});
