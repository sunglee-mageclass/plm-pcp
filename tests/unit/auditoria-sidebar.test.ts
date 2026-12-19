// Sidebar e rota da Auditoria (Task 8, M-4 e M-7), conferidos no código-fonte: o render real da rota está em `auditoria-tela.test.ts` (acesso) e o do editor de permissões em
// `auditoria-permissao.test.ts`. Aqui o que não dá para ver no render sem montar o menu inteiro: o critério do item e o lugar dele no menu.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const ler = (p: string) => readFileSync(p, "utf8");
/** O código sem comentários (os comentários citam `canView("auditoria")` justamente para explicar por que NÃO usar). */
const semComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
const sidebar = ler("src/components/app-sidebar.tsx");
const rota = ler("src/routes/_authenticated/admin/auditoria.tsx");
const hook = ler("src/hooks/useAcessoAuditoria.ts");

describe("app-sidebar — item 'Auditoria' (M-4, M-7)", () => {
  it("M-7: /admin/auditoria está em URLS_FORA_DO_FLUXO (sai de 'Operação' e vai para 'Sistema')", () => {
    const m = sidebar.match(/const URLS_FORA_DO_FLUXO = new Set\(\[([^\]]*)\]\)/);
    expect(m).not.toBeNull();
    expect(m![1]).toContain('"/admin/auditoria"');
  });

  it("M-4: quem vê o item é decidido por `useAcessoAuditoria` (critério do servidor), e o filtro de módulo usa isso — não `isAdmin` nem `canView` solto", () => {
    expect(sidebar).toMatch(/import \{ useAcessoAuditoria \} from "@\/hooks\/useAcessoAuditoria"/);
    expect(sidebar).toMatch(/const \{ pode: podeVerAuditoriaMenu \} = useAcessoAuditoria\(\)/);
    const i = sidebar.indexOf("const visibleMainItems");
    const filtro = sidebar.slice(i, sidebar.indexOf(".map(", i));
    expect(filtro).toMatch(/m\.module === "auditoria"\s*\?\s*podeVerAuditoriaMenu/);
  });

  it("nenhum `canView(\"auditoria\")` solto na sidebar nem na rota (o `canView` libera o papel antigo `admin`, que o banco recusa)", () => {
    for (const fonte of [sidebar, rota].map(semComentarios)) {
      expect(fonte).not.toMatch(/canView\(\s*["']auditoria["']\s*\)/);
    }
  });

  it("o hook lê a permissão EXATA da lista efetiva e usa `podeVerAuditoria` (espelho de `_auditoria_pode`)", () => {
    expect(hook).toMatch(/podeVerAuditoria\(/);
    expect(hook).toMatch(/permissions\.some\(\(p\) => p\.pagina === pagina && p\.pode_ver\)/);
    expect(hook).not.toMatch(/\bcanView\b[^(]*=\s*useAuth|const \{[^}]*\bcanView\b[^}]*\} = useAuth/);
  });

  it("o item entra no grupo 'Sistema': na condição do grupo e renderizado depois de Exportar dados e Integração", () => {
    expect(sidebar).toMatch(/const auditoriaItem = visibleMainItems\.find\(\(x\) => x\.url === "\/admin\/auditoria"\)/);
    expect(sidebar).toMatch(/\(isAdmin \|\| exportarItem \|\| integracaoItem \|\| auditoriaItem\) && \(/);
    const iExp = sidebar.indexOf("{exportarItem && renderItem(exportarItem)}");
    const iInt = sidebar.indexOf("{integracaoItem && renderItem(integracaoItem)}");
    const iAud = sidebar.indexOf("{auditoriaItem && renderItem(auditoriaItem)}");
    expect(iExp).toBeGreaterThan(-1);
    expect(iInt).toBeGreaterThan(iExp);
    expect(iAud).toBeGreaterThan(iInt);
  });

  it("o botão 'Admin' não fica aceso quando a Auditoria é a tela atual (/admin/auditoria também começa por /admin)", () => {
    expect(sidebar).toMatch(/isActive=\{isActive\("\/admin"\) && !isActive\("\/admin\/auditoria"\)\}/);
  });

  it("a Auditoria NÃO ganhou `max-md:hidden` (funciona no celular, 360 px)", () => {
    for (const m of sidebar.matchAll(/max-md:hidden/g)) {
      expect(sidebar.slice(Math.max(0, m.index! - 200), m.index! + 200).toLowerCase()).not.toContain("auditoria");
    }
  });
});

describe("rota /admin/auditoria — guarda fina", () => {
  it("não lê `audit_log` direto (só as RPCs da tela) e não guarda lógica de consulta", () => {
    expect(rota).not.toMatch(/audit_log/);
    expect(rota).not.toMatch(/supabase/);
  });

  it("espera permissões e loja carregarem antes de decidir; erro de loja/módulo mostra o aviso com 'Tentar de novo'; sem acesso volta para o início", () => {
    expect(rota).toMatch(/useTenantModules\(\)/);
    expect(rota).toMatch(/if \(erro\) return <LojaErroAviso/);
    expect(rota).toMatch(/acesso\.carregando \|\| isLoading/);
    expect(rota).toMatch(/<Navigate to="\/" replace \/>/);
    // a ordem importa: erro e carregando ANTES do redirecionamento
    expect(rota.indexOf("if (erro)")).toBeLessThan(rota.indexOf("acesso.carregando"));
    expect(rota.indexOf("acesso.carregando")).toBeLessThan(rota.indexOf("!acesso.pode"));
  });
});
