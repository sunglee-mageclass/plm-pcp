// CQ do PCP (Deploy F, Tarefa 10): permissão PRÓPRIA `producao_cq_pcp` (módulo PCP, rótulo "CQ"), URL `/pcp/cq`, ícone e rota com portão.
// A página nasce FECHADA (nenhum papel padrão a recebe, nenhum backfill) e NÃO é o antigo "CQ" que virou "Expedição" (`producao_cq`, `/expedicao/cq`).
// A chave é LITERAL aqui, no catálogo, em `nav.ts` e na rota de propósito: o teste compara os lados, então erro de digitação em qualquer um aparece
// (o servidor confere `user_can_view('producao_cq_pcp')` nas RPCs `salvar_cq_pcp`/`reabrir_cq_pcp` — migration `20261231999900`).
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { Ruler } from "lucide-react";
import { ALL_PAGE_KEYS, PAGES_CATALOG, modulosExigidosDaPagina } from "@/lib/permissions-catalog";
import { PAGE_URLS, PAGE_ICONS } from "@/lib/nav";
import { rotuloPaginaPermissao, textoSemPermissaoPagina } from "@/lib/erro-mensagem";

const RAIZ = resolve(__dirname, "../../");
const ler = (rel: string) => readFileSync(resolve(RAIZ, rel), "utf8");

const pcp = PAGES_CATALOG.find((m) => m.module === "pcp")!;
const expedicao = PAGES_CATALOG.find((m) => m.module === "expedicao")!;
const pagina = pcp.pages.find((p) => p.key === "producao_cq_pcp");

describe("CQ do PCP — catálogo de permissões", () => {
  it("catalogo: producao_cq_pcp está no módulo pcp, rótulo 'CQ', gate 'producao', LOGO DEPOIS de producao_oficina", () => {
    expect(pagina).toBeDefined();
    expect(pagina!.label).toBe("CQ");
    expect(pagina!.description).toBe("Medidas da peça depois do recebimento na Expedição.");
    expect(pagina!.gate).toBe("producao");
    const chaves = pcp.pages.map((p) => p.key);
    expect(chaves.filter((k) => k === "producao_cq_pcp")).toHaveLength(1);
    expect(chaves.indexOf("producao_cq_pcp")).toBe(chaves.indexOf("producao_oficina") + 1);
    // só o módulo pcp a tem (a chave é única no catálogo inteiro)
    expect(PAGES_CATALOG.flatMap((m) => m.pages.map((p) => p.key)).filter((k) => k === "producao_cq_pcp")).toHaveLength(1);
  });

  it("a página tem Ver e Editar (não é soEdicao, não é só leitura, sem modes e sem seções)", () => {
    expect(pagina!.soEdicao).toBeUndefined();
    expect(pagina!.modes).toBeUndefined();
    expect(pagina!.sections).toBeUndefined();
    expect(ALL_PAGE_KEYS).toContain("producao_cq_pcp");
  });

  it("a mensagem de 'sem permissão' cita 'PCP › CQ' (e não 'Expedição')", () => {
    expect(rotuloPaginaPermissao("producao_cq_pcp")).toEqual({ modulo: "PCP", pagina: "CQ" });
    const txt = textoSemPermissaoPagina(["producao_cq_pcp"]);
    expect(txt).toContain("PCP › CQ");
    expect(txt).not.toContain("Expedição");
  });
});

describe("CQ do PCP — URL e ícone", () => {
  it("url_e_icone: PAGE_URLS.producao_cq_pcp === '/pcp/cq' e tem ícone (Ruler)", () => {
    expect(PAGE_URLS.producao_cq_pcp).toBe("/pcp/cq");
    expect(PAGE_ICONS.producao_cq_pcp).toBe(Ruler);
  });

  it("o menu e o card do hub são DERIVADOS do catálogo + PAGE_URLS: a página tem URL e descrição (o card some sem elas)", () => {
    // `SectionHub` e a sidebar filtram por `PAGE_URLS[p.key]`; o hub mostra `p.description`.
    expect(PAGE_URLS[pagina!.key]).toBeTruthy();
    expect(pagina!.description).toBeTruthy();
  });

  it("o módulo exigido é 'producao' UMA vez só (gate da página = gate do módulo PCP; sem repetir no aviso 'Esta área precisa de…')", () => {
    expect(modulosExigidosDaPagina("producao_cq_pcp")).toEqual(["producao"]);
    // as vizinhas não mudam: Etapas soma o módulo próprio; Serviços/Oficina só o do PCP; a Explosão segue com os 2 de sempre
    expect(modulosExigidosDaPagina("producao_etapas")).toEqual(["etapas_pl", "producao"]);
    expect(modulosExigidosDaPagina("producao_oficina")).toEqual(["producao"]);
    expect(modulosExigidosDaPagina("producao_explosao")).toEqual(["criacao", "entrada_saida"]);
  });

  it("a URL cai sob o basePath do módulo pcp", () => {
    expect(PAGE_URLS.producao_cq_pcp.startsWith(pcp.basePath + "/")).toBe(true);
  });
});

describe("CQ do PCP — nasce fechada", () => {
  it("nasce_fechada: não está em ehPaginaSemBypassAdmin (admin da loja passa pelo bypass normal; só ninguém mais recebe sem conceder)", () => {
    const m = ler("src/hooks/useAuth.tsx").match(/const ehPaginaSemBypassAdmin =[\s\S]*?;\n/);
    expect(m).not.toBeNull();
    expect(m![0]).not.toContain("producao_cq_pcp");
    expect(m![0]).not.toContain("producao_cq"); // nem o antigo
  });

  it("nasce_fechada: nenhuma migration da frente dá a permissão a ninguém (sem INSERT em user_permissions / papel_permissoes)", () => {
    const dir = resolve(RAIZ, "supabase/migrations");
    const doCqPcp = readdirSync(dir).filter((f) => f.endsWith(".sql") && /cq_pcp/.test(f) && !/_down/.test(f));
    expect(doCqPcp.length).toBeGreaterThanOrEqual(3);
    for (const f of doCqPcp) {
      const sql = ler(`supabase/migrations/${f}`)
        .split("\n")
        .filter((l) => !l.trim().startsWith("--"))
        .join("\n");
      expect(sql, f).not.toMatch(/insert\s+into\s+(public\.)?(user_permissions|papel_permissoes)/i);
      expect(sql, f).not.toMatch(/update\s+(public\.)?(user_permissions|papel_permissoes)/i);
    }
  });

  it("nasce_fechada: não existe lista de permissão padrão no código — o editor de permissões parte de TUDO desligado para toda chave do catálogo", () => {
    const modal = ler("src/components/admin/PermissoesModal.tsx");
    // o estado inicial (usuário e papel) é `{ ...emptyPerm }` para cada chave do catálogo, e `emptyPerm` é tudo falso
    expect(modal).toMatch(/const emptyPerm = \{ pode_ver: false, pode_editar: false \};/);
    expect(modal).toMatch(/for \(const key of ALL_PAGE_KEYS_SEM_SO_SUPER\) base\[key\] = \{ \.\.\.emptyPerm \};/);
    // papéis são presets criados POR LOJA no banco: o código dos papéis nem lê o catálogo, então não há papel "de fábrica" com a chave
    for (const a of ["src/lib/papeis.functions.ts", "src/components/admin/GerenciarPapeisDialog.tsx"]) {
      expect(ler(a), a).not.toMatch(/ALL_PAGE_KEYS|PAGES_CATALOG|permissions-catalog/);
    }
  });

  it("nasce_fechada: quem grava permissão de usuário só repassa o que o editor mandou, e nenhum desses arquivos cita a chave", () => {
    for (const a of [
      "src/lib/admin.functions.ts", "src/lib/tenant-admin.functions.ts", "src/lib/papeis.functions.ts",
      "src/components/admin/PermissoesModal.tsx", "src/components/admin/GerenciarPapeisDialog.tsx", "src/lib/permissoes-estado.ts", "src/hooks/useAuth.tsx",
    ]) expect(ler(a), a).not.toContain("producao_cq_pcp");
  });
});

describe("CQ do PCP — não confunde com a Expedição (antigo CQ)", () => {
  it("nao_confunde: producao_cq continua 'Expedição' em '/expedicao/cq', na Expedição & Logística", () => {
    const antigo = expedicao.pages.find((p) => p.key === "producao_cq");
    expect(antigo).toBeDefined();
    expect(antigo!.label).toBe("Expedição");
    expect(PAGE_URLS.producao_cq).toBe("/expedicao/cq");
    expect(ler("src/lib/nav.ts")).toContain('producao_cq: "/expedicao/cq"');
    // e as duas chaves são DISTINTAS, com rótulos e módulos distintos
    expect(pagina!.key).not.toBe(antigo!.key);
    expect(PAGE_URLS.producao_cq_pcp).not.toBe(PAGE_URLS.producao_cq);
    expect(pcp.pages.some((p) => p.key === "producao_cq")).toBe(false);
    expect(expedicao.pages.some((p) => p.key === "producao_cq_pcp")).toBe(false);
  });

  it("nao_confunde: as páginas irmãs do PCP e da Expedição não mudam de ordem nem de rótulo", () => {
    expect(pcp.pages.map((p) => p.key)).toEqual([
      "producao_terceirizados", "producao_servico_aprovacao", "producao_oficina", "producao_cq_pcp", "producao_etapas",
    ]);
    expect(expedicao.pages.map((p) => p.key)).toEqual(["producao_cq", "producao_direcionamento", "producao_lancamentos"]);
    expect(expedicao.pages.map((p) => p.label)).toEqual(["Expedição", "Direcionamento", "Lançamentos"]);
  });
});

describe("CQ do PCP — rota", () => {
  const fonte = () => ler("src/routes/_authenticated/pcp.cq.tsx"); // lido DENTRO de cada teste: sem o arquivo, falha o teste e não o arquivo todo
  it("rota: pcp.cq.tsx usa RequirePermission page='producao_cq_pcp' em volta do Outlet, no caminho /pcp/cq", () => {
    expect(fonte()).toContain('createFileRoute("/_authenticated/pcp/cq")');
    expect(fonte()).toMatch(/<RequirePermission page="producao_cq_pcp">\s*<Outlet \/>\s*<\/RequirePermission>/);
  });
  it("rota: não usa a chave da Expedição", () => {
    expect(fonte()).not.toMatch(/page="producao_cq"/);
  });
});
