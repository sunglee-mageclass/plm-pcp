// @vitest-environment happy-dom
// Permissão "Ver Auditoria" (chave `auditoria`): entra no catálogo, só o SUPER ADMIN a concede (papel nunca a carrega), mas o admin da loja VÊ pelo cargo
// (como `_auditoria_pode` no banco: super admin OU admin da loja OU quem tem a permissão). Diferente da Integração: o admin da loja NÃO perde o acesso.
// Sem JSX (arquivo .ts). Espelha tests/unit/exportar-dados-sidebar.test.ts.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ALL_PAGE_KEYS, PAGES_CATALOG } from "@/lib/permissions-catalog";
import { MODULE_META, PAGE_URLS } from "@/lib/nav";
import { marcarTodosNoModulo, montarPermsPayload } from "@/lib/permissoes-estado";
import {
  CHAVE_AUDITORIA,
  MODULOS_SEM_BYPASS_DO_ALVO,
  MODULOS_SO_SUPER,
  ehChaveDaAuditoria,
  TEXTO_SO_VER,
  ehChaveSemBypassDeAdmin,
  ehChaveSoSuper,
  ehChaveSoVer,
  moduloRenomeavel,
  podeVerAuditoria,
} from "@/lib/auditoria/permissao";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const ler = (p: string) => readFileSync(p, "utf8");

async function montar(el: ReturnType<typeof createElement>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  await act(async () => { root.render(el); });
  return { container, root, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}

describe("catálogo de páginas", () => {
  it("a página `auditoria` existe: rótulo 'Ver Auditoria', rota /admin/auditoria, sem gate de módulo e sem filtro de perfil", () => {
    expect(CHAVE_AUDITORIA).toBe("auditoria");
    expect(ALL_PAGE_KEYS).toContain("auditoria");
    const m = PAGES_CATALOG.find((x) => x.module === "auditoria");
    expect(m).toBeTruthy();
    expect(m!.label).toBe("Auditoria");
    expect(m!.basePath).toBe("/admin/auditoria");
    expect(m!.gate).toBeUndefined();
    expect(m!.pages).toHaveLength(1);
    const p = m!.pages[0];
    expect(p.key).toBe("auditoria");
    expect(p.label).toBe("Ver Auditoria");
    expect(p.modes).toBeUndefined();
    expect(p.gate).toBeUndefined();
    expect(p.soEdicao).toBeFalsy();
    expect(p.sections ?? []).toHaveLength(0);
    expect(p.description).toMatch(/Auditoria|quem/i);
  });

  it("nav: o módulo tem título e ícone, e NÃO entra em PAGE_URLS (é link direto, como Exportar dados)", () => {
    expect(MODULE_META.auditoria.title).toBe("Auditoria");
    expect(MODULE_META.auditoria.icon).toBeTruthy();
    expect(Object.keys(PAGE_URLS)).not.toContain("auditoria");
  });

  it("lojas: a Auditoria NÃO é módulo contratável (fora dos interruptores de Gerenciar Lojas)", () => {
    const s = ler("src/routes/_authenticated/admin/lojas.tsx");
    expect(s).toMatch(/key === "importar" \|\| key === "integracao" \|\| key === "exportar_dados" \|\| key === "auditoria"/);
  });
});

describe("regras puras da chave", () => {
  it("ehChaveDaAuditoria: a chave e as futuras sub-chaves, nada parecido", () => {
    expect(ehChaveDaAuditoria("auditoria")).toBe(true);
    expect(ehChaveDaAuditoria("auditoria:custos")).toBe(true);
    expect(ehChaveDaAuditoria("auditoriax")).toBe(false);
    expect(ehChaveDaAuditoria("integracao")).toBe(false);
    expect(ehChaveDaAuditoria("")).toBe(false);
  });

  it("só o super admin concede: a Auditoria entra na lista 'só super', junto de Integração e Exportar dados", () => {
    expect([...MODULOS_SO_SUPER]).toEqual(["integracao", "exportar_dados", "auditoria"]);
    for (const k of ["integracao", "integracao:campos", "exportar_dados", "auditoria", "auditoria:x"]) expect(ehChaveSoSuper(k), k).toBe(true);
    for (const k of ["criacao_planejamento", "criacao_planejamento:preco_venda", "manual", "financeiro_resumo"]) expect(ehChaveSoSuper(k), k).toBe(false);
  });

  it("admin NÃO fura Integração e Exportar dados, mas FURA a Auditoria (vê pelo cargo)", () => {
    expect([...MODULOS_SEM_BYPASS_DO_ALVO]).toEqual(["integracao", "exportar_dados"]);
    expect(ehChaveSemBypassDeAdmin("integracao")).toBe(true);
    expect(ehChaveSemBypassDeAdmin("integracao:campos")).toBe(true);
    expect(ehChaveSemBypassDeAdmin("exportar_dados")).toBe(true);
    expect(ehChaveSemBypassDeAdmin("auditoria")).toBe(false);
    expect(ehChaveSemBypassDeAdmin("auditoria:x")).toBe(false);
  });

  it("podeVerAuditoria: super admin, admin da loja ou quem tem a permissão (espelho de _auditoria_pode)", () => {
    const nao = () => false;
    expect(podeVerAuditoria({ isSuperAdmin: true, isTenantAdmin: false, canView: nao })).toBe(true);
    expect(podeVerAuditoria({ isSuperAdmin: false, isTenantAdmin: true, canView: nao })).toBe(true);
    expect(podeVerAuditoria({ isSuperAdmin: false, isTenantAdmin: false, canView: (k) => k === "auditoria" })).toBe(true);
    expect(podeVerAuditoria({ isSuperAdmin: false, isTenantAdmin: false, canView: nao })).toBe(false);
    expect(podeVerAuditoria({ isSuperAdmin: false, isTenantAdmin: false, canView: (k) => k === "integracao" })).toBe(false);
  });
});

describe("useAuth REAL: quem vê a página `auditoria`", () => {
  async function montarSonda(opts: { roles: string[]; permissoes: { pagina: string; pode_ver: boolean; pode_editar: boolean }[] }) {
    vi.resetModules();
    const authStateCb: { current: ((event: string, session: unknown) => void) | null } = { current: null };
    vi.doMock("@/integrations/supabase/client", () => ({
      supabase: {
        auth: {
          onAuthStateChange: (cb: (event: string, session: unknown) => void) => { authStateCb.current = cb; return { data: { subscription: { unsubscribe: () => {} } } }; },
          getSession: async () => ({ data: { session: null } }),
        },
        from: (table: string) => {
          if (table === "user_roles") return { select: () => ({ eq: async () => ({ data: opts.roles.map((role) => ({ role })) }) }) };
          throw new Error(`tabela não mockada: ${table}`);
        },
        rpc: async (name: string) => {
          if (name === "minhas_permissoes_efetivas") return { data: opts.permissoes };
          throw new Error(`rpc não mockada: ${name}`);
        },
      },
    }));
    vi.doMock("@/lib/storage-tenant", () => ({ clearTenantPrefixCache: () => {} }));
    const { AuthProvider, useAuth } = await import("@/hooks/useAuth");
    const ref: { current: { canView: (p: string) => boolean; isSuperAdmin: boolean; isTenantAdmin: boolean; loading: boolean } | null } = { current: null };
    function Sonda() {
      const a = useAuth();
      ref.current = { canView: a.canView, isSuperAdmin: a.isSuperAdmin, isTenantAdmin: a.isTenantAdmin, loading: a.loading };
      return null;
    }
    const view = await montar(createElement(AuthProvider, null, createElement(Sonda)));
    await act(async () => {
      authStateCb.current?.("SIGNED_IN", { user: { id: "u1" } });
      await new Promise((r) => setTimeout(r, 10));
      view.root.render(createElement(AuthProvider, null, createElement(Sonda)));
    });
    for (let i = 0; i < 20 && ref.current?.loading; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    return { ref, unmount: view.unmount };
  }

  it("admin da loja vê SEM linha de permissão (como o banco: is_tenant_admin)", async () => {
    const { ref, unmount } = await montarSonda({ roles: ["tenant_admin"], permissoes: [] });
    expect(ref.current?.canView("auditoria")).toBe(true);
    expect(podeVerAuditoria({ isSuperAdmin: ref.current!.isSuperAdmin, isTenantAdmin: ref.current!.isTenantAdmin, canView: ref.current!.canView })).toBe(true);
    unmount();
  });

  it("super admin vê direto", async () => {
    const { ref, unmount } = await montarSonda({ roles: ["super_admin"], permissoes: [] });
    expect(ref.current?.canView("auditoria")).toBe(true);
    unmount();
  });

  it("usuário comum: só com a permissão concedida", async () => {
    const sem = await montarSonda({ roles: ["user"], permissoes: [] });
    expect(sem.ref.current?.canView("auditoria")).toBe(false);
    sem.unmount();
    const com = await montarSonda({ roles: ["user"], permissoes: [{ pagina: "auditoria", pode_ver: true, pode_editar: false }] });
    expect(com.ref.current?.canView("auditoria")).toBe(true);
    com.unmount();
    const outra = await montarSonda({ roles: ["user"], permissoes: [{ pagina: "integracao", pode_ver: true, pode_editar: true }] });
    expect(outra.ref.current?.canView("auditoria")).toBe(false);
    outra.unmount();
  });
});

function tanstackReactStartStub() {
  const chain: any = { middleware: () => chain, validator: () => chain, handler: (fn: unknown) => ({ __handler: fn }) };
  return { createServerFn: () => chain, createMiddleware: () => ({ server: (fn: unknown) => ({ __middleware: fn }) }), useServerFn: () => vi.fn(async () => undefined) };
}

async function prepararEditor(modo: "tenant" | "super") {
  vi.resetModules();
  vi.doMock("@tanstack/react-router", () => ({ useBlocker: () => ({ status: "idle", proceed: vi.fn(), reset: vi.fn() }) }));
  vi.doMock("@/hooks/useAuth", () => ({ useAuth: () => ({ canView: () => modo === "super", canEdit: () => modo === "super" }) }));
  vi.doMock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }) } }));
  vi.doMock("@tanstack/react-start", () => tanstackReactStartStub());
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const modal = await import("@/components/admin/PermissoesModal");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { QueryClient, QueryClientProvider, qc, ...modal };
}

describe("editor de usuário (PermissoesModal): a linha 'Ver Auditoria'", () => {
  async function abrirUsuario(modo: "tenant" | "super", role: string) {
    const { QueryClientProvider, qc, PermissoesModal } = await prepararEditor(modo);
    const view = await montar(createElement(QueryClientProvider, { client: qc },
      createElement(PermissoesModal, { user: { id: "u1", nome: "Fulano", tenant_id: "t1", role, papel_id: null }, mode: modo, onClose: () => {} })));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    return view;
  }
  const caixa = () => document.querySelector<HTMLElement>("#auditoria-ver");

  it("admin da loja editando (mode=tenant): a linha NÃO aparece", async () => {
    const view = await abrirUsuario("tenant", "user");
    expect(document.body.textContent).not.toContain("Ver Auditoria");
    expect(caixa()).toBeNull();
    view.unmount();
  });

  it("super admin editando um usuário comum: a linha aparece e pode ser marcada", async () => {
    const view = await abrirUsuario("super", "user");
    expect(document.body.textContent).toContain("Ver Auditoria");
    expect(caixa()).not.toBeNull();
    expect(caixa()!.hasAttribute("disabled")).toBe(false);
    expect(caixa()!.getAttribute("aria-checked")).toBe("false");
    view.unmount();
  });

  it("super admin editando um ADMIN da loja: a linha aparece MARCADA e travada (ele vê pelo cargo — não perde o acesso)", async () => {
    const view = await abrirUsuario("super", "tenant_admin");
    expect(caixa()).not.toBeNull();
    expect(caixa()!.getAttribute("aria-checked")).toBe("true");
    expect(caixa()!.hasAttribute("disabled")).toBe(true);
    view.unmount();
  });

  it("a Integração e o Exportar dados seguem do jeito de antes para o admin alvo (desmarcados e liberados)", async () => {
    const view = await abrirUsuario("super", "tenant_admin");
    const integ = document.querySelector<HTMLElement>("#integracao-ver");
    expect(integ).not.toBeNull();
    expect(integ!.getAttribute("aria-checked")).toBe("false");
    expect(integ!.hasAttribute("disabled")).toBe(false);
    view.unmount();
  });
});

describe("M-6: a linha 'Ver Auditoria' só tem Leitor (ver) — nada de Editor", () => {
  it("ehChaveSoVer: a Auditoria e as futuras sub-chaves, nada parecido", () => {
    expect(ehChaveSoVer("auditoria")).toBe(true);
    expect(ehChaveSoVer("auditoria:algo")).toBe(true);
    expect(ehChaveSoVer("auditoriax")).toBe(false);
    expect(ehChaveSoVer("integracao")).toBe(false);
    expect(ehChaveSoVer("criacao_planejamento")).toBe(false);
    expect(TEXTO_SO_VER).toMatch(/s[óo] tem Leitor/i);
  });

  it("marcarTodosNoModulo: o master Editor NÃO marca a Auditoria (mas o Leitor marca)", () => {
    const mod = PAGES_CATALOG.find((x) => x.module === "auditoria")!;
    const vazio = { auditoria: { pode_ver: false, pode_editar: false } };
    const editor = marcarTodosNoModulo(vazio, mod, "pode_editar", true, () => false);
    expect(editor.auditoria).toEqual({ pode_ver: false, pode_editar: false });
    const leitor = marcarTodosNoModulo(vazio, mod, "pode_ver", true, () => false);
    expect(leitor.auditoria).toEqual({ pode_ver: true, pode_editar: false });
  });

  it("marcarTodosNoModulo continua marcando Editor nos módulos de sempre (a regra só poupa a Auditoria)", () => {
    const mod = PAGES_CATALOG.find((x) => x.module === "criacao")!;
    const key = mod.pages.find((p) => !p.soEdicao)!.key;
    const r = marcarTodosNoModulo({ [key]: { pode_ver: false, pode_editar: false } }, mod, "pode_editar", true, () => false);
    expect(r[key]).toEqual({ pode_ver: true, pode_editar: true });
  });

  it("montarPermsPayload: nunca grava `pode_editar` na Auditoria, nem se o estado antigo trouxer true", () => {
    const estado = { auditoria: { pode_ver: true, pode_editar: true }, criacao_planejamento: { pode_ver: true, pode_editar: true } };
    const r = montarPermsPayload(["auditoria", "criacao_planejamento"] as any, estado);
    expect(r.find((x) => x.pagina === "auditoria")).toEqual({ pagina: "auditoria", pode_ver: true, pode_editar: false });
    expect(r.find((x) => x.pagina === "criacao_planejamento")).toEqual({ pagina: "criacao_planejamento", pode_ver: true, pode_editar: true });
  });

  it("montarPermsPayload: Auditoria só com `pode_editar` (sem ver) some do envio — não vira linha vazia", () => {
    const r = montarPermsPayload(["auditoria"] as any, { auditoria: { pode_ver: false, pode_editar: true } });
    expect(r).toEqual([]);
  });

  describe("editor de usuário (render)", () => {
    async function abrirSuper() {
      const { QueryClientProvider, qc, PermissoesModal } = await prepararEditor("super");
      const view = await montar(createElement(QueryClientProvider, { client: qc },
        createElement(PermissoesModal, { user: { id: "u1", nome: "Fulano", tenant_id: "t1", role: "user", papel_id: null }, mode: "super", onClose: () => {} })));
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      return view;
    }
    const linha = () => document.querySelector<HTMLElement>("#auditoria-ver")!.closest<HTMLElement>("div.grid")!;

    it("a linha tem UMA caixa (Leitor) e um traço explicando no lugar do Editor", async () => {
      const view = await abrirSuper();
      const l = linha();
      expect(l.querySelectorAll("[role=checkbox]")).toHaveLength(1);
      const traco = l.querySelector<HTMLElement>("span[title]");
      expect(traco?.textContent).toBe("—");
      expect(traco?.getAttribute("title")).toBe(TEXTO_SO_VER);
      view.unmount();
    });

    it("o master 'Editor' do módulo Auditoria fica desabilitado e vazio; o 'Leitor' segue habilitado", async () => {
      const view = await abrirSuper();
      const editor = document.querySelector<HTMLElement>('[aria-label="Marcar todos como editor em Auditoria"]');
      const leitor = document.querySelector<HTMLElement>('[aria-label="Marcar todos como leitor em Auditoria"]');
      expect(editor).not.toBeNull();
      expect(editor!.hasAttribute("disabled")).toBe(true);
      expect(editor!.getAttribute("aria-checked")).toBe("false");
      expect(leitor).not.toBeNull();
      expect(leitor!.hasAttribute("disabled")).toBe(false);
      view.unmount();
    });

    it("outros módulos mantêm a caixa de Editor (o traço é só da Auditoria)", async () => {
      const view = await abrirSuper();
      const outra = document.querySelector<HTMLElement>("#integracao-ver")!.closest<HTMLElement>("div.grid")!;
      expect(outra.querySelectorAll("[role=checkbox]")).toHaveLength(2);
      view.unmount();
    });
  });
});

describe("editor de papel (PapelEditor): papel NUNCA carrega a Auditoria", () => {
  it("a linha 'Ver Auditoria' não existe no editor de papel (nem para o super admin)", async () => {
    const { QueryClientProvider, qc, PapelEditor } = await prepararEditor("super");
    const view = await montar(createElement(QueryClientProvider, { client: qc },
      createElement(PapelEditor, { papel: { id: null, nome: "Teste", tenant_id: "t1" }, onClose: () => {} })));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(document.body.textContent).not.toContain("Ver Auditoria");
    expect(document.querySelector("#papel-auditoria-ver")).toBeNull();
    expect(document.body.textContent).not.toContain("Exportar dados"); // prova de que o editor montou e filtra os só-super
    view.unmount();
  });

  it("o código do editor usa as regras puras (nenhuma cópia local da lista 'só super')", () => {
    const s = ler("src/components/admin/PermissoesModal.tsx");
    expect(s).toMatch(/from "@\/lib\/auditoria\/permissao"/);
    expect(s).not.toMatch(/const ehChaveSoSuper =/);
    expect(s).not.toMatch(/const KEYS_SO_SUPER =/);
  });
});

describe("M-5: a aba Auditoria não se renomeia em Configurações (Nomenclaturas)", () => {
  it("moduloRenomeavel: só a Auditoria fica de fora; todos os outros módulos do catálogo seguem renomeáveis", () => {
    expect(moduloRenomeavel("auditoria")).toBe(false);
    const modulos = PAGES_CATALOG.map((m) => m.module);
    expect(modulos).toContain("auditoria");
    expect(modulos.filter((m) => !moduloRenomeavel(m))).toEqual(["auditoria"]);
    for (const m of ["cadastro", "criacao", "integracao", "exportar_dados", "dashboard"]) expect(moduloRenomeavel(m), m).toBe(true);
  });

  it("a tela de Nomenclaturas só lista módulos renomeáveis (e a regra é a mesma do helper, não uma cópia)", () => {
    const fonte = ler("src/routes/_authenticated/admin/configuracoes.tsx");
    expect(fonte).toContain('import { moduloRenomeavel } from "@/lib/auditoria/permissao"');
    expect(fonte).toMatch(/const enabledModules = PAGES_CATALOG\.filter\(\(m\) => modules\[m\.module\] !== false && moduloRenomeavel\(m\.module\)\);/);
    // o catálogo continua com a Auditoria (permissão e sidebar não mudam): só o editor de nomes a esconde
    expect(PAGES_CATALOG.some((m) => m.module === "auditoria")).toBe(true);
  });
});
