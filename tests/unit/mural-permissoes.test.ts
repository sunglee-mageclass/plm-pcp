// @vitest-environment happy-dom
// Mural com permissão própria — Tarefa 8: as BANDEIRAS (`permissoesDoMural`, fonte única), o hook, a rota, o item do menu e o atalho do celular.
//  · tabela de personas → bandeiras e avisos (as mesmas personas da Tarefa 2, no banco): cada uma com o `canView`/`canEdit` que ela teria;
//  · `useMuralPermissoes` = a mesma função sobre o `useAuth`, estável entre desenhos;
//  · a rota: `RequirePermission page="criacao_mural" editarCom={[...CHAVES_OPCOES_MURAL]}` (Ver do Mural abre; o selo "somente leitura" some para quem tem Editar ou uma opção);
//  · o menu: o Mural depende de `criacao_mural` (não do Planejamento) e não vira `PAGE_URLS`; no celular, `moduloTemTelaNoCelular` não conta o Mural como tela.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  auth: { canView: (_k: string) => false, canEdit: (_k: string) => false },
}));

vi.mock("@tanstack/react-router", () => ({
  Navigate: (p: any) => createElement("span", { "data-redirect": String(p.to) }),
  Link: (p: any) => createElement("a", { href: String(p.to) }, p.children),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ canView: h.auth.canView, canEdit: h.auth.canEdit, loading: false, isSuperAdmin: false }),
}));
vi.mock("@/hooks/useTenantModules", () => ({
  useTenantModules: () => ({
    isModuleEnabled: () => true, isStockOnly: false, firstActiveModulePath: "/criacao",
    isLoading: false, pronto: true, erro: false, tentando: false, tentarDeNovo: () => {},
  }),
}));

import {
  AVISO_ABRIR_FICHA, AVISO_DUPLICAR, AVISO_DUPLICAR_SEM_MURAL, AVISO_FALTA_BASE, AVISO_SEM_MOVER,
  CHAVE_ADESIVOS, CHAVE_APARENCIA, CHAVE_APROVAR_TROCA, CHAVE_MOVER, CHAVE_MURAL, CHAVE_REFERENCIAS, CHAVE_VAGAS, CHAVES_OPCOES_MURAL,
  permissoesDoMural, type PermissoesMural,
} from "@/lib/mural/permissoes";
import { useMuralPermissoes } from "@/hooks/useMuralPermissoes";
import { RequirePermission } from "@/components/RequirePermission";
import { CHAVES_SO_COMPUTADOR, LINKS_EXTRAS, PAGE_URLS, linksExtrasVisiveis, moduloTemTelaNoCelular } from "@/lib/nav";
import { PAGES_CATALOG } from "@/lib/permissions-catalog";

// Os textos escritos por extenso, de propósito (não lidos do código): mudar uma palavra tem de quebrar este teste.
const TEXTO_SEM_MOVER = "Você não tem a permissão “Mover card para outro lançamento”. Peça a quem administra a loja.";
const TEXTO_FALTA_BASE = "Para isto é preciso também poder editar o Planejamento de Produto ou o Desenvolvimento. Peça a quem administra a loja.";
const TEXTO_DUPLICAR = "Duplicar exige também poder editar o Planejamento de Produto. Peça a quem administra a loja.";
const TEXTO_DUPLICAR_SEM_MURAL = "Duplicar exige poder editar o Mural e o Planejamento de Produto. Peça a quem administra a loja.";
const TEXTO_ABRIR_FICHA = "Você vê a peça no Mural, mas a ficha do card abre só para quem tem o Planejamento de Produto.";

const PLAN = "criacao_planejamento";
const DEV = "criacao_desenvolvimento";
const OPCOES_COM_BASE = [CHAVE_VAGAS, CHAVE_ADESIVOS, CHAVE_REFERENCIAS, CHAVE_APARENCIA];

/** Uma pessoa: o que ela VÊ e o que ela EDITA (conjuntos separados, como as linhas de `user_permissions`). */
function pessoa(ver: string[], editar: string[]) {
  const v = new Set(ver), e = new Set(editar);
  return { canView: (k: string) => v.has(k), canEdit: (k: string) => e.has(k) };
}
const doPerfil = (p: ReturnType<typeof pessoa>) => permissoesDoMural(p.canView, p.canEdit);

/** As bandeiras de verdade de uma pessoa, na ordem do tipo (sem os avisos). */
const FLAGS = ["mover", "aprovar", "vagas", "adesivos", "referencias", "aparencia", "duplicar", "abrirFicha"] as const;
const bandeiras = (p: PermissoesMural) => Object.fromEntries(FLAGS.map((f) => [f, p[f]]));
const TUDO_FALSO = { mover: false, aprovar: false, vagas: false, adesivos: false, referencias: false, aparencia: false, duplicar: false, abrirFicha: false };
const AVISOS_NULOS = { mover: null, vagas: null, adesivos: null, referencias: null, aparencia: null, duplicar: null, abrirFicha: null };

describe("permissoesDoMural — os textos dos avisos", () => {
  it("são exatamente os do desenho (aspas curvas e pontuação inclusive)", () => {
    expect(AVISO_SEM_MOVER).toBe(TEXTO_SEM_MOVER);
    expect(AVISO_FALTA_BASE).toBe(TEXTO_FALTA_BASE);
    expect(AVISO_DUPLICAR).toBe(TEXTO_DUPLICAR);
    expect(AVISO_DUPLICAR_SEM_MURAL).toBe(TEXTO_DUPLICAR_SEM_MURAL);
    expect(AVISO_ABRIR_FICHA).toBe(TEXTO_ABRIR_FICHA);
  });

  it("linguagem neutra: nenhum aviso diz \"o administrador\" nem \"o admin\" (pede \"a quem administra a loja\")", () => {
    for (const aviso of [AVISO_SEM_MOVER, AVISO_FALTA_BASE, AVISO_DUPLICAR, AVISO_DUPLICAR_SEM_MURAL, AVISO_ABRIR_FICHA]) expect(aviso).not.toMatch(/administrador|\badmin\b/i);
    for (const aviso of [AVISO_SEM_MOVER, AVISO_FALTA_BASE, AVISO_DUPLICAR, AVISO_DUPLICAR_SEM_MURAL]) expect(aviso).toMatch(/Peça a quem administra a loja\.$/);
  });
});

describe("permissoesDoMural — personas (as mesmas da Tarefa 2, no banco)", () => {
  it("soVer: tudo falso; avisa só 'mover' e 'abrirFicha'", () => {
    const p = doPerfil(pessoa([CHAVE_MURAL], []));
    expect(bandeiras(p)).toEqual(TUDO_FALSO);
    expect(p.aviso).toEqual({ ...AVISOS_NULOS, mover: TEXTO_SEM_MOVER, abrirFicha: TEXTO_ABRIR_FICHA });
  });

  it("editarSemMover (Editar do Mural + Planejamento, nenhuma opção): NÃO move, NÃO aprova, mas duplica; abre a ficha", () => {
    const p = doPerfil(pessoa([CHAVE_MURAL, PLAN], [CHAVE_MURAL, PLAN]));
    expect(p.mover).toBe(false);
    expect(p.aviso.mover).toBe(AVISO_SEM_MOVER);
    expect(p.aprovar).toBe(false);
    expect(p.duplicar).toBe(true);
    expect(bandeiras(p)).toEqual({ ...TUDO_FALSO, duplicar: true, abrirFicha: true });
    // sem as opções com BASE o controle some e não há o que avisar
    expect(p.aviso).toEqual({ ...AVISOS_NULOS, mover: TEXTO_SEM_MOVER });
  });

  it("soMover: só 'mover' (sem aprovar, sem a BASE, sem a ficha)", () => {
    const p = doPerfil(pessoa([CHAVE_MURAL], [CHAVE_MOVER]));
    expect(bandeiras(p)).toEqual({ ...TUDO_FALSO, mover: true });
    expect(p.aprovar).toBe(false);
    expect(p.aviso).toEqual({ ...AVISOS_NULOS, abrirFicha: TEXTO_ABRIR_FICHA });
  });

  it("soAprovar: só 'aprovar' (quem aprova não pede só por aprovar)", () => {
    const p = doPerfil(pessoa([CHAVE_MURAL], [CHAVE_APROVAR_TROCA]));
    expect(bandeiras(p)).toEqual({ ...TUDO_FALSO, aprovar: true });
    expect(p.mover).toBe(false);
    expect(p.aviso).toEqual({ ...AVISOS_NULOS, mover: TEXTO_SEM_MOVER, abrirFicha: TEXTO_ABRIR_FICHA });
  });

  it("mover e aprovar são independentes: as duas ligadas valem as duas, sem BASE", () => {
    const p = doPerfil(pessoa([CHAVE_MURAL], [CHAVE_MOVER, CHAVE_APROVAR_TROCA]));
    expect(bandeiras(p)).toEqual({ ...TUDO_FALSO, mover: true, aprovar: true });
  });

  it("opcoesSemBase (as 4 opções + Editar do Mural, sem Planejamento nem Desenvolvimento): as 4 falsas com o aviso da BASE, 'duplicar' falso com o aviso do Duplicar", () => {
    const p = doPerfil(pessoa([CHAVE_MURAL], [CHAVE_MURAL, ...OPCOES_COM_BASE]));
    expect(bandeiras(p)).toEqual(TUDO_FALSO);
    expect(p.aviso).toEqual({
      mover: TEXTO_SEM_MOVER, vagas: TEXTO_FALTA_BASE, adesivos: TEXTO_FALTA_BASE, referencias: TEXTO_FALTA_BASE, aparencia: TEXTO_FALTA_BASE,
      duplicar: TEXTO_DUPLICAR, abrirFicha: TEXTO_ABRIR_FICHA,
    });
  });

  it("opcoesComDev (o mesmo + editar o Desenvolvimento): as 4 verdadeiras; 'duplicar' segue falso (exige o Planejamento) com o aviso", () => {
    const p = doPerfil(pessoa([CHAVE_MURAL, DEV], [CHAVE_MURAL, DEV, ...OPCOES_COM_BASE]));
    expect(bandeiras(p)).toEqual({ ...TUDO_FALSO, vagas: true, adesivos: true, referencias: true, aparencia: true });
    expect(p.aviso.vagas).toBeNull();
    expect(p.aviso.adesivos).toBeNull();
    expect(p.aviso.referencias).toBeNull();
    expect(p.aviso.aparencia).toBeNull();
    expect(p.duplicar).toBe(false);
    expect(p.aviso.duplicar).toBe(AVISO_DUPLICAR);
  });

  it("as 4 opções com o Planejamento (sem Editar do Mural): verdadeiras; 'duplicar' falso e SEM aviso (a pessoa nem tem o Editar do Mural)", () => {
    const p = doPerfil(pessoa([CHAVE_MURAL, PLAN], [PLAN, ...OPCOES_COM_BASE]));
    expect(bandeiras(p)).toEqual({ ...TUDO_FALSO, vagas: true, adesivos: true, referencias: true, aparencia: true, abrirFicha: true });
    expect(p.aviso).toEqual({ ...AVISOS_NULOS, mover: TEXTO_SEM_MOVER });
  });

  it("só VER o Planejamento (sem editar) não é a BASE: opção ligada fica falsa com o aviso; a ficha abre", () => {
    const p = doPerfil(pessoa([CHAVE_MURAL, PLAN], [CHAVE_VAGAS, CHAVE_ADESIVOS]));
    expect(p.vagas).toBe(false);
    expect(p.adesivos).toBe(false);
    expect(p.aviso.vagas).toBe(AVISO_FALTA_BASE);
    expect(p.aviso.adesivos).toBe(AVISO_FALTA_BASE);
    // as que a pessoa NÃO tem seguem sem aviso (o controle some)
    expect(p.aviso.referencias).toBeNull();
    expect(p.aviso.aparencia).toBeNull();
    expect(p.abrirFicha).toBe(true);
    expect(p.aviso.abrirFicha).toBeNull();
  });

  it("cada opção com BASE vale sozinha: só a dela liga", () => {
    for (const chave of OPCOES_COM_BASE) {
      const p = doPerfil(pessoa([CHAVE_MURAL], [chave, PLAN]));
      const ligadas = (["vagas", "adesivos", "referencias", "aparencia"] as const).filter((f) => p[f]);
      expect(ligadas, chave).toHaveLength(1);
    }
  });

  it("editor completo com Planejamento (Editar do Mural + as 6 opções): tudo verdadeiro e todos os avisos nulos", () => {
    const tudo = [CHAVE_MURAL, PLAN, ...CHAVES_OPCOES_MURAL];
    const p = doPerfil(pessoa(tudo, tudo));
    expect(bandeiras(p)).toEqual(Object.fromEntries(FLAGS.map((f) => [f, true])));
    expect(p.aviso).toEqual(AVISOS_NULOS);
  });

  it("admin (canView/canEdit sempre verdadeiros): tudo verdadeiro e sem aviso", () => {
    const p = permissoesDoMural(() => true, () => true);
    expect(bandeiras(p)).toEqual(Object.fromEntries(FLAGS.map((f) => [f, true])));
    expect(p.aviso).toEqual(AVISOS_NULOS);
  });

  it("quem só tem o Planejamento (nada do Mural): tudo falso, mas abre a ficha; o Mural em si não é dele", () => {
    const p = doPerfil(pessoa([PLAN], [PLAN]));
    expect(bandeiras(p)).toEqual({ ...TUDO_FALSO, abrirFicha: true });
    expect(p.aviso).toEqual({ ...AVISOS_NULOS, mover: TEXTO_SEM_MOVER });
  });

  it("as chaves consultadas são as do plano (nenhuma a mais, nenhuma a menos)", () => {
    const vistas = new Set<string>(), editadas = new Set<string>();
    permissoesDoMural((k) => { vistas.add(k); return false; }, (k) => { editadas.add(k); return false; });
    expect([...vistas].sort()).toEqual([PLAN]);
    expect([...editadas].sort()).toEqual([PLAN, DEV, CHAVE_MURAL, CHAVE_MOVER, CHAVE_APROVAR_TROCA, ...OPCOES_COM_BASE].sort());
  });
});

describe("useMuralPermissoes", () => {
  let ultimo: PermissoesMural | null = null;
  const Sonda = () => { ultimo = useMuralPermissoes(); return null; };
  async function desenhar() {
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => { root.render(createElement(Sonda)); });
    return { root, redesenhar: () => act(async () => { root.render(createElement(Sonda)); }) };
  }

  beforeEach(() => { ultimo = null; });

  it("devolve `permissoesDoMural` sobre o canView/canEdit do useAuth", async () => {
    const p = pessoa([CHAVE_MURAL, PLAN], [CHAVE_MOVER, PLAN, CHAVE_VAGAS]);
    h.auth = p;
    const { root } = await desenhar();
    try {
      expect(ultimo).toEqual(permissoesDoMural(p.canView, p.canEdit));
      expect(ultimo!.mover).toBe(true);
      expect(ultimo!.vagas).toBe(true);
      expect(ultimo!.aprovar).toBe(false);
    } finally {
      act(() => root.unmount());
    }
  });

  it("é memoizado: o MESMO objeto enquanto canView/canEdit não mudam, e outro quando mudam", async () => {
    const p = pessoa([CHAVE_MURAL], [CHAVE_MOVER]);
    h.auth = p;
    const { root, redesenhar } = await desenhar();
    try {
      const primeiro = ultimo;
      await redesenhar();
      expect(ultimo).toBe(primeiro);
      h.auth = pessoa([CHAVE_MURAL], [CHAVE_MOVER, CHAVE_APROVAR_TROCA]);   // as permissões mudaram (novas funções)
      await redesenhar();
      expect(ultimo).not.toBe(primeiro);
      expect(ultimo!.aprovar).toBe(true);
    } finally {
      act(() => root.unmount());
    }
  });
});

describe("a rota do Mural — RequirePermission page=criacao_mural, editarCom=as 6 opções", () => {
  async function html(p: ReturnType<typeof pessoa>) {
    h.auth = p;
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(RequirePermission, { page: "criacao_mural", editarCom: [...CHAVES_OPCOES_MURAL] }, createElement("main", null, "CONTEUDO")));
      });
      return container.innerHTML;
    } finally {
      act(() => root.unmount());
    }
  }
  const SELO = "Modo somente leitura";

  it("sem o Ver do Mural: 'Acesso negado' (mesmo vendo e editando o Planejamento de Produto)", async () => {
    const out = await html(pessoa([PLAN], [PLAN]));
    expect(out).toContain("Acesso negado");
    expect(out).not.toContain("CONTEUDO");
  });

  it("só o Ver do Mural: abre, com o selo de somente leitura", async () => {
    const out = await html(pessoa([CHAVE_MURAL], []));
    expect(out).toContain("CONTEUDO");
    expect(out).toContain(SELO);
  });

  it("o Editar do Mural tira o selo", async () => {
    const out = await html(pessoa([CHAVE_MURAL], [CHAVE_MURAL]));
    expect(out).toContain("CONTEUDO");
    expect(out).not.toContain(SELO);
  });

  it("qualquer das 6 opções tira o selo (sem Editar do Mural)", async () => {
    for (const chave of CHAVES_OPCOES_MURAL) {
      const out = await html(pessoa([CHAVE_MURAL], [chave]));
      expect(out, chave).toContain("CONTEUDO");
      expect(out, chave).not.toContain(SELO);
    }
  });

  it("o arquivo da rota passa exatamente isso (a rota não é montada aqui)", () => {
    const fonte = readFileSync(resolve(__dirname, "../../src/routes/_authenticated/criacao.mural.tsx"), "utf8");
    expect(fonte).toContain('<RequirePermission page="criacao_mural" editarCom={[...CHAVES_OPCOES_MURAL]}>');
    expect(fonte).not.toContain('page="criacao_planejamento"');
  });
});

describe("o item do menu do Mural segue o Ver do Mural", () => {
  it("aparece para quem vê `criacao_mural` e some para quem só vê o Planejamento", () => {
    expect(linksExtrasVisiveis("criacao", (k) => k === "criacao_mural").map((l) => l.url)).toEqual(["/criacao/mural"]);
    expect(linksExtrasVisiveis("criacao", (k) => k === "criacao_planejamento")).toEqual([]);
  });

  it("o Mural é página do catálogo, mas NÃO tem URL em PAGE_URLS (o link é só o de LINKS_EXTRAS)", () => {
    expect(Object.keys(PAGE_URLS)).not.toContain("criacao_mural");
    expect(LINKS_EXTRAS.find((l) => l.key === "mural")!.pageKey).toBe("criacao_mural");
  });

  it("`CHAVES_SO_COMPUTADOR` é exatamente as páginas dos links só-computador", () => {
    expect(CHAVES_SO_COMPUTADOR.has("criacao_mural")).toBe(true);
    expect(CHAVES_SO_COMPUTADOR.has("criacao_planejamento")).toBe(false);
    expect([...CHAVES_SO_COMPUTADOR]).toEqual(LINKS_EXTRAS.filter((l) => l.soComputador).map((l) => l.pageKey));
  });
});

describe("moduloTemTelaNoCelular — o atalho de Estilo & Engenharia na Home do celular", () => {
  const criacao = PAGES_CATALOG.find((m) => m.module === "criacao")!;

  it("só o Mural visível: sem tela no celular (o atalho cairia num índice vazio)", () => {
    expect(moduloTemTelaNoCelular(criacao, (k) => k === "criacao_mural")).toBe(false);
  });

  it("o Mural e o Planejamento visíveis: tem tela", () => {
    expect(moduloTemTelaNoCelular(criacao, (k) => k === "criacao_mural" || k === "criacao_planejamento")).toBe(true);
  });

  it("só o Planejamento visível: tem tela", () => {
    expect(moduloTemTelaNoCelular(criacao, (k) => k === "criacao_planejamento")).toBe(true);
  });

  it("nada visível: sem tela; as opções soEdicao do Mural sozinhas também não contam", () => {
    expect(moduloTemTelaNoCelular(criacao, () => false)).toBe(false);
    expect(moduloTemTelaNoCelular(criacao, (k) => CHAVES_OPCOES_MURAL.includes(k))).toBe(false);
  });

  it("outro módulo segue a regra de sempre (uma página real visível basta)", () => {
    const cadastro = PAGES_CATALOG.find((m) => m.module === "cadastro")!;
    expect(moduloTemTelaNoCelular(cadastro, (k) => k === cadastro.pages.find((p) => !p.soEdicao)!.key)).toBe(true);
    expect(moduloTemTelaNoCelular(cadastro, () => false)).toBe(false);
  });

  it("a Home usa essa função no filtro dos atalhos do celular (o componente não é montado aqui)", () => {
    const fonte = readFileSync(resolve(__dirname, "../../src/components/home/HomeLogado.tsx"), "utf8");
    expect(fonte).toContain("moduloTemTelaNoCelular(mod, podeVer)");
    expect(fonte).not.toContain("mod.pages.some((p) => !p.soEdicao && podeVer(p.key))");
  });
});
