// @vitest-environment happy-dom
// Tela de permissões — opção LIGA/DESLIGA (seção `soEdicao`) e a regra do "Ver" do Mural (plano 2026-12-23-mural-permissoes, Tarefa 7).
//  - `alternarPermissao` (puro): ligar uma opção do Mural liga o Ver da página-mãe; desligar mexe só na opção; tirar o Ver da página desliga as 6
//    opções; o "Editar" da página NÃO liga opção nenhuma; seção comum e Auditoria seguem a regra de hoje; `marcarTodosNoModulo` não mudou.
//  - As 2 grades (editor de usuário e de papel): a coluna Leitor da opção mostra o "—" e a coluna Editor tem a caixa única; o clique usa a regra.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PAGES_CATALOG, ALL_PAGE_KEYS } from "@/lib/permissions-catalog";
import { CHAVE_MURAL, CHAVE_MOVER, CHAVE_APROVAR_TROCA, CHAVE_VAGAS, CHAVE_ADESIVOS, CHAVE_REFERENCIAS, CHAVE_APARENCIA, CHAVES_OPCOES_MURAL } from "@/lib/mural/permissoes";
import { alternarPermissao, marcarTodosNoModulo, montarPermsPayload, PERM_VAZIA, type PermState } from "@/lib/permissoes-estado";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const ler = (p: string) => readFileSync(p, "utf8");

const LIGADA = { pode_ver: true, pode_editar: true };
const SO_VER = { pode_ver: true, pode_editar: false };
const DESLIGADA = { pode_ver: false, pode_editar: false };
const PLAN = "criacao_planejamento";
const CUSTOS = "criacao_planejamento:custos";
const APROVACAO_MO = "producao_servico_aprovacao";

/** O mesmo ponto de partida do editor: toda chave do catálogo com {false,false}. */
const vazio = (): PermState => Object.fromEntries(ALL_PAGE_KEYS.map((k) => [k, { ...PERM_VAZIA }]));
/** Só as chaves que mudaram em relação a `antes` (para provar que NADA além do esperado se mexeu). */
const mudou = (antes: PermState, depois: PermState) => Object.keys(depois).filter((k) => JSON.stringify(antes[k]) !== JSON.stringify(depois[k])).sort();

describe("alternarPermissao — opção `soEdicao` do Mural (liga/desliga)", () => {
  it("ligar `vagas` num estado vazio: opção {ver,editar}, Ver da página-mãe ligado, Editar da página continua desligado, mais nada muda", () => {
    const s0 = vazio();
    const s1 = alternarPermissao(s0, CHAVE_VAGAS, "pode_editar", true, PAGES_CATALOG);
    expect(s1[CHAVE_VAGAS]).toEqual(LIGADA);
    expect(s1[CHAVE_MURAL]).toEqual(SO_VER);
    expect(s1[CHAVE_MURAL].pode_editar).toBe(false);
    expect(mudou(s0, s1)).toEqual([CHAVE_MURAL, CHAVE_VAGAS].sort());
  });

  it("vale para cada uma das 6 opções, e a coluna (`pode_ver` ou `pode_editar`) não importa: é um liga/desliga só", () => {
    for (const chave of CHAVES_OPCOES_MURAL) {
      for (const campo of ["pode_ver", "pode_editar"] as const) {
        const ligada = alternarPermissao(vazio(), chave, campo, true, PAGES_CATALOG);
        expect(ligada[chave], `${chave}/${campo}`).toEqual(LIGADA);
        expect(ligada[CHAVE_MURAL], `${chave}/${campo}`).toEqual(SO_VER);
        const desligada = alternarPermissao(ligada, chave, campo, false, PAGES_CATALOG);
        expect(desligada[chave], `${chave}/${campo}`).toEqual(DESLIGADA);
      }
    }
  });

  it("ligar o Editar da página `criacao_mural` NÃO liga opção nenhuma (Editar do Mural não dá 'Mover card')", () => {
    const s0 = vazio();
    const s1 = alternarPermissao(s0, CHAVE_MURAL, "pode_editar", true, PAGES_CATALOG);
    expect(s1[CHAVE_MURAL]).toEqual(LIGADA);
    for (const chave of CHAVES_OPCOES_MURAL) expect(s1[chave], chave).toEqual(DESLIGADA);
    expect(mudou(s0, s1)).toEqual([CHAVE_MURAL]);
  });

  it("`mover_lancamento` e `aprovar_troca_lancamento` são independentes: ligar uma não liga a outra, e desligar uma não desliga a outra", () => {
    const soMover = alternarPermissao(vazio(), CHAVE_MOVER, "pode_editar", true, PAGES_CATALOG);
    expect(soMover[CHAVE_MOVER]).toEqual(LIGADA);
    expect(soMover[CHAVE_APROVAR_TROCA]).toEqual(DESLIGADA);
    const soAprovar = alternarPermissao(vazio(), CHAVE_APROVAR_TROCA, "pode_editar", true, PAGES_CATALOG);
    expect(soAprovar[CHAVE_APROVAR_TROCA]).toEqual(LIGADA);
    expect(soAprovar[CHAVE_MOVER]).toEqual(DESLIGADA);
    const as2 = alternarPermissao(soMover, CHAVE_APROVAR_TROCA, "pode_editar", true, PAGES_CATALOG);
    expect([as2[CHAVE_MOVER], as2[CHAVE_APROVAR_TROCA]]).toEqual([LIGADA, LIGADA]);
    const semMover = alternarPermissao(as2, CHAVE_MOVER, "pode_editar", false, PAGES_CATALOG);
    expect([semMover[CHAVE_MOVER], semMover[CHAVE_APROVAR_TROCA]]).toEqual([DESLIGADA, LIGADA]);
  });

  it("desligar uma opção grava {false,false} SÓ nela: o Ver e o Editar da página e as outras opções ficam como estavam", () => {
    let s = vazio();
    for (const chave of CHAVES_OPCOES_MURAL) s = alternarPermissao(s, chave, "pode_editar", true, PAGES_CATALOG);
    s = alternarPermissao(s, CHAVE_MURAL, "pode_editar", true, PAGES_CATALOG); // página {true,true}
    const depois = alternarPermissao(s, CHAVE_ADESIVOS, "pode_editar", false, PAGES_CATALOG);
    expect(depois[CHAVE_ADESIVOS]).toEqual(DESLIGADA);
    expect(depois[CHAVE_MURAL]).toEqual(LIGADA);
    expect(mudou(s, depois)).toEqual([CHAVE_ADESIVOS]);
  });

  it("ligar uma opção com o Ver da página já ligado não mexe no Editar da página (Duplicar segue como estava)", () => {
    let s = alternarPermissao(vazio(), CHAVE_MURAL, "pode_editar", true, PAGES_CATALOG); // página {true,true}
    s = alternarPermissao(s, CHAVE_APARENCIA, "pode_editar", true, PAGES_CATALOG);
    expect(s[CHAVE_MURAL]).toEqual(LIGADA);
    expect(s[CHAVE_APARENCIA]).toEqual(LIGADA);
  });

  it("tirar o Ver da página `criacao_mural` desliga as 6 opções e o Editar da página", () => {
    let s = vazio();
    for (const chave of CHAVES_OPCOES_MURAL) s = alternarPermissao(s, chave, "pode_editar", true, PAGES_CATALOG);
    s = alternarPermissao(s, CHAVE_MURAL, "pode_editar", true, PAGES_CATALOG);
    expect(s[CHAVE_MURAL]).toEqual(LIGADA);
    const sem = alternarPermissao(s, CHAVE_MURAL, "pode_ver", false, PAGES_CATALOG);
    expect(sem[CHAVE_MURAL]).toEqual(DESLIGADA);
    for (const chave of CHAVES_OPCOES_MURAL) expect(sem[chave], chave).toEqual(DESLIGADA);
    expect(mudou(s, sem)).toEqual([CHAVE_MURAL, ...CHAVES_OPCOES_MURAL].sort());
  });

  it("tirar o Ver desliga as opções mesmo num estado sem a chave (linha que o estado não trouxe)", () => {
    const sem = alternarPermissao({}, CHAVE_MURAL, "pode_ver", false, PAGES_CATALOG);
    for (const chave of CHAVES_OPCOES_MURAL) expect(sem[chave], chave).toEqual(DESLIGADA);
    expect(sem[CHAVE_MURAL]).toEqual(DESLIGADA);
  });

  it("ligar o Ver da página `criacao_mural` (sozinho) não liga opção nenhuma", () => {
    const s = alternarPermissao(vazio(), CHAVE_MURAL, "pode_ver", true, PAGES_CATALOG);
    expect(s[CHAVE_MURAL]).toEqual(SO_VER);
    for (const chave of CHAVES_OPCOES_MURAL) expect(s[chave], chave).toEqual(DESLIGADA);
  });

  it("tirar o Ver de OUTRA página não mexe nas opções do Mural (e não toca as seções comuns da própria página)", () => {
    let s = vazio();
    s = alternarPermissao(s, CHAVE_VAGAS, "pode_editar", true, PAGES_CATALOG);
    s = alternarPermissao(s, CUSTOS, "pode_editar", true, PAGES_CATALOG); // seção comum {true,true}
    s = alternarPermissao(s, PLAN, "pode_editar", true, PAGES_CATALOG);
    const sem = alternarPermissao(s, PLAN, "pode_ver", false, PAGES_CATALOG);
    expect(sem[PLAN]).toEqual(DESLIGADA);
    expect(sem[CHAVE_VAGAS]).toEqual(LIGADA);
    expect(sem[CHAVE_MURAL]).toEqual(SO_VER);
    expect(sem[CUSTOS]).toEqual(LIGADA); // só as `soEdicao` caem junto; a seção comum fica (regra de hoje)
  });

  it("não muta o estado de entrada (o dirty-check do editor compara objetos)", () => {
    const s0 = vazio();
    const copia = JSON.parse(JSON.stringify(s0));
    const s1 = alternarPermissao(s0, CHAVE_VAGAS, "pode_editar", true, PAGES_CATALOG);
    alternarPermissao(s1, CHAVE_MURAL, "pode_ver", false, PAGES_CATALOG);
    expect(s0).toEqual(copia);
    expect(s1[CHAVE_MURAL]).not.toBe(s0[CHAVE_MURAL]);
  });
});

describe("alternarPermissao — o que NÃO muda (regra de hoje)", () => {
  it("seção comum: Editar liga o Ver da PRÓPRIA seção e não toca a página; tirar o Ver da seção desliga o Editar dela", () => {
    const s0 = vazio();
    const s1 = alternarPermissao(s0, CUSTOS, "pode_editar", true, PAGES_CATALOG);
    expect(s1[CUSTOS]).toEqual(LIGADA);
    expect(s1[PLAN]).toEqual(DESLIGADA);
    expect(mudou(s0, s1)).toEqual([CUSTOS]);
    const s2 = alternarPermissao(s1, CUSTOS, "pode_ver", false, PAGES_CATALOG);
    expect(s2[CUSTOS]).toEqual(DESLIGADA);
    const s3 = alternarPermissao(s0, CUSTOS, "pode_ver", true, PAGES_CATALOG);
    expect(s3[CUSTOS]).toEqual(SO_VER);
  });

  it("página comum: Editar liga o Ver da página; tirar o Ver desliga o Editar", () => {
    const s1 = alternarPermissao(vazio(), PLAN, "pode_editar", true, PAGES_CATALOG);
    expect(s1[PLAN]).toEqual(LIGADA);
    expect(alternarPermissao(s1, PLAN, "pode_ver", false, PAGES_CATALOG)[PLAN]).toEqual(DESLIGADA);
    expect(alternarPermissao(vazio(), PLAN, "pode_ver", true, PAGES_CATALOG)[PLAN]).toEqual(SO_VER);
  });

  it("página `soEdicao` de hoje (aprovação de mão de obra) segue a regra antiga: Editar liga o Ver dela e nada mais", () => {
    const s0 = vazio();
    const s1 = alternarPermissao(s0, APROVACAO_MO, "pode_editar", true, PAGES_CATALOG);
    expect(s1[APROVACAO_MO]).toEqual(LIGADA);
    expect(mudou(s0, s1)).toEqual([APROVACAO_MO]);
  });

  it("`ehChaveSoVer` continua barrando o Editar da Auditoria (devolve o MESMO estado) e deixa ligar/desligar o Ver", () => {
    const s0 = vazio();
    expect(alternarPermissao(s0, "auditoria", "pode_editar", true, PAGES_CATALOG)).toBe(s0);
    const ver = alternarPermissao(s0, "auditoria", "pode_ver", true, PAGES_CATALOG);
    expect(ver.auditoria).toEqual(SO_VER);
    expect(alternarPermissao(ver, "auditoria", "pode_ver", false, PAGES_CATALOG).auditoria).toEqual(DESLIGADA);
  });

  it("chave que o catálogo não conhece segue a regra de hoje (sem procurar página-mãe)", () => {
    const s = alternarPermissao({}, "chave_fantasma", "pode_editar", true, PAGES_CATALOG);
    expect(s).toEqual({ chave_fantasma: LIGADA });
  });
});

describe("montarPermsPayload / marcarTodosNoModulo com as opções do Mural", () => {
  it("só `mover_lancamento` ligada: o payload leva 2 linhas (a página com Ver; a opção com Ver+Editar)", () => {
    const s = alternarPermissao(vazio(), CHAVE_MOVER, "pode_editar", true, PAGES_CATALOG);
    expect(montarPermsPayload(ALL_PAGE_KEYS, s)).toEqual([
      { pagina: CHAVE_MURAL, pode_ver: true, pode_editar: false },
      { pagina: CHAVE_MOVER, pode_ver: true, pode_editar: true },
    ]);
  });

  it("opção ligada e depois desligada: o payload não leva a linha dela (e a página, sozinha, leva só o Ver)", () => {
    let s = alternarPermissao(vazio(), CHAVE_VAGAS, "pode_editar", true, PAGES_CATALOG);
    s = alternarPermissao(s, CHAVE_VAGAS, "pode_editar", false, PAGES_CATALOG);
    expect(montarPermsPayload(ALL_PAGE_KEYS, s)).toEqual([{ pagina: CHAVE_MURAL, pode_ver: true, pode_editar: false }]);
  });

  const criacao = PAGES_CATALOG.find((m) => m.module === "criacao")!;
  const nada = () => false;

  it("marcarTodosNoModulo (Editor) no módulo `criacao` marca as PÁGINAS e nunca as seções: o Mural fica {ver,editar} e as 6 opções ficam desligadas", () => {
    const s0 = vazio();
    const s1 = marcarTodosNoModulo(s0, criacao, "pode_editar", true, nada);
    expect(mudou(s0, s1)).toEqual(criacao.pages.map((p) => p.key).sort());
    for (const p of criacao.pages) expect(s1[p.key], p.key).toEqual(LIGADA);
    for (const chave of [...CHAVES_OPCOES_MURAL, CUSTOS]) expect(s1[chave], chave).toEqual(DESLIGADA);
  });

  it("marcarTodosNoModulo (Leitor) no módulo `criacao` liga só o Ver das páginas, inclusive o do Mural, e nenhuma opção", () => {
    const s0 = vazio();
    const s1 = marcarTodosNoModulo(s0, criacao, "pode_ver", true, nada);
    expect(mudou(s0, s1)).toEqual(criacao.pages.map((p) => p.key).sort());
    for (const p of criacao.pages) expect(s1[p.key], p.key).toEqual(SO_VER);
    for (const chave of CHAVES_OPCOES_MURAL) expect(s1[chave], chave).toEqual(DESLIGADA);
  });

  it("marcarTodosNoModulo não desliga opção ao tirar o Leitor (limite aceito do plano: o servidor recusa a opção sem o Ver)", () => {
    let s = alternarPermissao(vazio(), CHAVE_VAGAS, "pode_editar", true, PAGES_CATALOG);
    s = marcarTodosNoModulo(s, criacao, "pode_ver", false, nada);
    expect(s[CHAVE_MURAL]).toEqual(DESLIGADA);
    expect(s[CHAVE_VAGAS]).toEqual(LIGADA);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// As 2 grades (usuário e papel): render de verdade.
// ─────────────────────────────────────────────────────────────────────────────
async function montar(el: ReturnType<typeof createElement>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  await act(async () => { root.render(el); });
  return { container, root, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}
const esperar = async (ms = 25) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
/** Espera (até 3 s) a grade hidratar: a caixa do Mural só existe depois do "Carregando…"; depois dá um respiro para o estado inicial assentar. */
const esperarGrade = async () => {
  for (let i = 0; i < 120 && !document.getElementById(`criacao_mural-ver`) && !document.getElementById(`papel-criacao_mural-ver`); i++) await esperar(25);
  await esperar(50);
};

function mockarBase(salvarSpy: ReturnType<typeof vi.fn>, existing: { pagina: string; pode_ver: boolean; pode_editar: boolean }[]) {
  vi.resetModules();
  vi.doMock("@tanstack/react-router", () => ({ useBlocker: () => ({ status: "idle", proceed: vi.fn(), reset: vi.fn() }) }));
  vi.doMock("@/hooks/useAuth", () => ({ useAuth: () => ({ canView: () => true, canEdit: () => true }) }));
  vi.doMock("@/integrations/supabase/client", () => ({
    supabase: { from: (t: string) => ({ select: () => ({ eq: async () => ({ data: t === "user_permissions" || t === "papel_permissoes" ? existing : [], error: null }) }) }) },
  }));
  const chain: any = { middleware: () => chain, validator: () => chain, handler: (fn: unknown) => ({ __handler: fn }) };
  vi.doMock("@tanstack/react-start", () => ({ createServerFn: () => chain, createMiddleware: () => ({ server: (fn: unknown) => ({ __middleware: fn }) }), useServerFn: () => salvarSpy }));
}

type Linha = { pagina: string; pode_ver: boolean; pode_editar: boolean };
type Grade = { prefixo: string; montarEditor: (existing?: Linha[]) => Promise<{ unmount: () => void; salvarSpy: ReturnType<typeof vi.fn> }> };

const grades: Record<"usuario" | "papel", Grade> = {
  usuario: {
    prefixo: "",
    montarEditor: async (existing = []) => {
      const salvarSpy = vi.fn(async () => undefined);
      mockarBase(salvarSpy, existing);
      const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
      const { PermissoesModal } = await import("@/components/admin/PermissoesModal");
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const view = await montar(createElement(QueryClientProvider, { client: qc },
        createElement(PermissoesModal, { user: { id: "u1", nome: "Fulano", tenant_id: "t1", role: "user", papel_id: null }, mode: "tenant", onClose: () => {} })));
      await esperarGrade();
      return { ...view, salvarSpy };
    },
  },
  papel: {
    prefixo: "papel-",
    montarEditor: async (existing = []) => {
      const salvarSpy = vi.fn(async () => ({ id: "p1" }));
      mockarBase(salvarSpy, existing);
      const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
      const { PapelEditor } = await import("@/components/admin/PermissoesModal");
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const view = await montar(createElement(QueryClientProvider, { client: qc },
        createElement(PapelEditor, { papel: { id: "papel1", nome: "Existente", descricao: null, tenant_id: "t1" }, onClose: () => {} })));
      await esperarGrade();
      return { ...view, salvarSpy };
    },
  },
};

describe.each(Object.entries(grades) as ["usuario" | "papel", Grade][])("grade do editor de %s — opção `soEdicao` do Mural", (_nome, g) => {
  const cel = (id: string) => document.getElementById(id) as HTMLButtonElement | null;
  const marcada = (id: string) => cel(id)!.getAttribute("data-state") === "checked";
  const idVer = (k: string) => `${g.prefixo}${k}-ver`;
  const idEditar = (k: string) => `${g.prefixo}${k}-editar`;
  /** A linha (div.grid) da opção e as caixas dela. */
  const linha = (k: string) => cel(idEditar(k))!.closest("div.grid") as HTMLElement;
  const caixas = (k: string) => Array.from(linha(k).querySelectorAll<HTMLButtonElement>("button[role=checkbox]"));
  /** As caixas (Leitor, Editor) da PÁGINA `criacao_mural` (a caixa do Editor dela não tem id). */
  const caixasPagina = () => Array.from(cel(idVer(CHAVE_MURAL))!.closest("div.grid")!.querySelectorAll<HTMLButtonElement>("button[role=checkbox]"));
  const clicar = async (el: HTMLElement) => { await act(async () => { el.click(); }); };
  const salvar = async (v: { salvarSpy: ReturnType<typeof vi.fn> }) => {
    const botao = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "Salvar") as HTMLButtonElement;
    await act(async () => { botao.click(); await new Promise((r) => setTimeout(r, 10)); });
    const chamada = v.salvarSpy.mock.calls[0][0] as { data: { perms: Linha[] } };
    return chamada.data.perms.filter((p) => p.pagina.startsWith("criacao_mural"));
  };

  it("as 6 opções aparecem com o '—' no lugar da coluna Leitor e UMA caixa só (a do Editor); a página `criacao_mural` segue com as 2 caixas", async () => {
    const v = await g.montarEditor();
    try {
      for (const chave of CHAVES_OPCOES_MURAL) {
        expect(cel(idVer(chave)), `${chave}: sem caixa de Leitor`).toBeNull();
        expect(caixas(chave), chave).toHaveLength(1);
        const traco = Array.from(linha(chave).querySelectorAll<HTMLElement>("span[title]")).find((s) => s.textContent === "—");
        expect(traco?.getAttribute("title"), chave).toBe("Permissão só de ação — use a coluna Editor");
      }
      expect(caixasPagina()).toHaveLength(2);
      expect(document.body.textContent).toContain("Mover card para outro lançamento");
    } finally {
      v.unmount();
    }
  });

  it("seção COMUM não mudou: `criacao_planejamento:custos` segue com as 2 caixas", async () => {
    const v = await g.montarEditor();
    try {
      expect(cel(idVer(CUSTOS))).not.toBeNull();
      expect(Array.from(cel(idVer(CUSTOS))!.closest("div.grid")!.querySelectorAll("button[role=checkbox]"))).toHaveLength(2);
    } finally {
      v.unmount();
    }
  });

  it("marcar a opção liga o Ver da página e NÃO o Editar dela; o Salvar leva 2 linhas; desmarcar a opção deixa o Ver da página", async () => {
    const v = await g.montarEditor();
    try {
      expect(marcada(idVer(CHAVE_MURAL))).toBe(false);
      await clicar(cel(idEditar(CHAVE_VAGAS))!);
      expect(marcada(idEditar(CHAVE_VAGAS))).toBe(true);
      expect(marcada(idVer(CHAVE_MURAL))).toBe(true);
      expect(caixasPagina()[1].getAttribute("data-state")).toBe("unchecked");
      expect(await salvar(v)).toEqual([
        { pagina: CHAVE_MURAL, pode_ver: true, pode_editar: false },
        { pagina: CHAVE_VAGAS, pode_ver: true, pode_editar: true },
      ]);
      await clicar(cel(idEditar(CHAVE_VAGAS))!);
      expect(marcada(idEditar(CHAVE_VAGAS))).toBe(false);
      expect(marcada(idVer(CHAVE_MURAL))).toBe(true);
    } finally {
      v.unmount();
    }
  });

  it("tirar o Leitor da página `criacao_mural` desliga as opções que estavam marcadas", async () => {
    const v = await g.montarEditor([
      { pagina: CHAVE_MURAL, pode_ver: true, pode_editar: false },
      { pagina: CHAVE_MOVER, pode_ver: true, pode_editar: true },
      { pagina: CHAVE_APROVAR_TROCA, pode_ver: true, pode_editar: true },
    ]);
    try {
      expect(marcada(idEditar(CHAVE_MOVER))).toBe(true);
      expect(marcada(idEditar(CHAVE_APROVAR_TROCA))).toBe(true);
      await clicar(cel(idVer(CHAVE_MURAL))!);
      expect(marcada(idVer(CHAVE_MURAL))).toBe(false);
      for (const chave of CHAVES_OPCOES_MURAL) expect(marcada(idEditar(chave)), chave).toBe(false);
    } finally {
      v.unmount();
    }
  });

  it("marcar o Editor da página `criacao_mural` não marca nenhuma opção", async () => {
    const v = await g.montarEditor();
    try {
      await clicar(caixasPagina()[1]);
      expect(caixasPagina().map((c) => c.getAttribute("data-state"))).toEqual(["checked", "checked"]);
      for (const chave of CHAVES_OPCOES_MURAL) expect(marcada(idEditar(chave)), chave).toBe(false);
    } finally {
      v.unmount();
    }
  });
});

describe("fonte do editor (as 2 grades usam a regra única)", () => {
  const f = ler("src/components/admin/PermissoesModal.tsx");
  it("os 2 `toggle` passam por `alternarPermissao` e a grade das 2 telas tem o ramo `s.soEdicao`", () => {
    expect(f.match(/alternarPermissao\(s, key, field, v, /g)?.length).toBe(2);
    expect(f.match(/s\.soEdicao \?/g)?.length).toBeGreaterThanOrEqual(2);
    expect(f).not.toMatch(/const next = \{ \.\.\.s, \[key\]: \{ \.\.\.s\[key\], \[field\]: v \} \}/); // a cópia local da regra saiu
  });
});
