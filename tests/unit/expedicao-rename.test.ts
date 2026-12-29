// Rename (dono, 11/12/2026): "a aba controle de qualidade dever ser renomeada para expedição". Só o NOME da página na NAVEGAÇÃO muda
// (menu, hub, permissões, "sem permissão", caminhos no topo, atalho da Home, subtítulo do hub). Os textos de AÇÃO ("Confirmar Controle de
// Qualidade", "CQ Pré/Pós"), o grupo "Controle de Qualidade" dos requisitos do kanban, o conteúdo do Manual e o filtro/dado da Auditoria
// NÃO mudam. A chave da página (`producao_cq`) e a rota (`/expedicao/cq`) também ficam.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { resolve, join } from "node:path";
import { PAGES_CATALOG } from "@/lib/permissions-catalog";
import { rotuloPaginaPermissao, textoSemPermissaoPagina } from "@/lib/erro-mensagem";
import { MODULOS } from "@/lib/kanban-condicoes";
import { AREAS_POR_TABELA } from "../fixtures/audit-campos-sensiveis";
import { OPCOES_AREA } from "@/lib/auditoria/areas";
import { COLUNAS_EXCEL, linhasDoExcel } from "@/lib/auditoria/exportar";
import { nomeDaEntidade } from "@/lib/audit-legivel";
import type { GrupoAuditoria } from "@/lib/auditoria/leitor";

const RAIZ = resolve(__dirname, "../../");
const ler = (rel: string) => readFileSync(resolve(RAIZ, rel), "utf8");

// Um grupo da Auditoria com 1 linha cuja entidade é a dada: serve para rodar o `linhasDoExcel` de verdade e olhar a coluna "Entidade" do Excel.
function grupoComEntidade(entidade: string | null): GrupoAuditoria {
  return {
    chave: "g1",
    quando: "2026-12-18T15:00:00Z",
    pessoa: { userId: "u1", nome: "Ana", removida: false },
    origem: "pessoa",
    motivo: null,
    verbo: "editou",
    area: "cq_expedicao",
    rotulo: "Vestido Suelen",
    modeloId: "m1",
    tenantId: "t1",
    lojaNome: "Loja A",
    qtd: 1,
    linhasTruncadas: false,
    linhas: [
      {
        id: 1,
        quando: "2026-12-18T15:00:00Z",
        acao: "editar",
        entidade,
        tabela: "controle_qualidade",
        registroId: "r1",
        descricao: "linha 1",
        dados: {},
        verbo: "editou",
        area: "cq_expedicao",
        rotulo: "Vestido Suelen",
        modeloId: "m1",
        origem: "pessoa",
        motivo: null,
        userId: "u1",
        userNome: "Ana",
        tenantId: "t1",
        oculto: false,
        descricaoResumida: false,
      },
    ],
  };
}
const entidadeNoExcel = (entidade: string | null) =>
  linhasDoExcel([grupoComEntidade(entidade)], { nomes: {}, fuso: "America/Sao_Paulo" })[0][COLUNAS_EXCEL.indexOf("Entidade")];

describe("catálogo: a página producao_cq se chama 'Expedição' para todas as lojas", () => {
  const modulo = PAGES_CATALOG.find((m) => m.module === "expedicao")!;
  it("o grupo continua 'Expedição & Logística'; a página CQ vira 'Expedição'; as irmãs não mudam", () => {
    expect(modulo.label).toBe("Expedição & Logística");
    expect(modulo.pages.find((p) => p.key === "producao_cq")!.label).toBe("Expedição");
    expect(modulo.pages.map((p) => p.key)).toEqual(["producao_cq", "producao_direcionamento", "producao_lancamentos"]);
    expect(modulo.pages.map((p) => p.label)).toEqual(["Expedição", "Direcionamento", "Lançamentos"]);
  });
  it("a chave e a URL não mudam", () => {
    expect(ler("src/lib/nav.ts")).toContain('producao_cq: "/expedicao/cq"');
  });
  it("mensagem de 'sem permissão' e editor de permissões usam o nome novo", () => {
    expect(rotuloPaginaPermissao("producao_cq")).toEqual({ modulo: "Expedição & Logística", pagina: "Expedição" });
    expect(textoSemPermissaoPagina(["producao_cq"])).toContain("Expedição & Logística › Expedição");
    expect(textoSemPermissaoPagina(["producao_cq"])).not.toContain("Controle de Qualidade");
  });
});

describe("telas: Home, título, caminho no topo e subtítulo do hub mostram 'Expedição'", () => {
  it("atalho da Home", () => {
    expect(ler("src/components/home/HomeLogado.tsx")).toContain('{ key: "producao_cq", mod: "producao", label: "Expedição", path: "/expedicao/cq"');
  });
  it("título da lista (h1) e caminho no topo do detalhe", () => {
    expect(ler("src/routes/_authenticated/expedicao.cq.index.tsx")).toContain('tracking-tight">Expedição</h1>');
    expect(ler("src/routes/_authenticated/expedicao.cq.$modeloId.tsx")).toContain('{ label: "Expedição", to: "/expedicao/cq" }');
  });
  it("subtítulo do hub", () => {
    expect(ler("src/routes/_authenticated/expedicao.index.tsx")).toContain('subtitle="Expedição, direcionamento e lançamentos."');
  });
});

describe("o que NÃO muda", () => {
  // Ajuste da prévia do Deploy F (dono, 29/dez): "mudou para expedição, o botão deveria ser chamado de confirmar recebimento". Os textos da AÇÃO nesta tela passam a falar "Recebimento"/"Expedição";
  // o resto do CQ (abas "CQ Pré/Pós", "Confirmar CQ Pós", grupo do kanban, dado da Auditoria) segue como estava (testes abaixo).
  it("textos de ação da ficha da Expedição: 'Confirmar Recebimento', aviso, observações e guarda de alterações falam de Recebimento/Expedição", () => {
    const det = ler("src/routes/_authenticated/expedicao.cq.$modeloId.tsx");
    expect(det).toContain('aria-label="Confirmar Recebimento"');
    expect(det).toContain(">Confirmar Recebimento</span>");
    expect(det).toContain("Recebimento confirmado — enviado ao Direcionamento");
    expect(det).toContain("Observações da Expedição");
    expect(det).toContain("Há alterações não salvas na Expedição.");
    expect(ler("src/routes/_authenticated/expedicao.cq.index.tsx")).toContain("Há alterações não salvas na Expedição.");
    // o texto antigo do botão e do aviso saiu de verdade
    expect(det).not.toContain("Confirmar Controle de Qualidade");
    expect(det).not.toContain("Controle de Qualidade confirmado");
    expect(det).not.toContain("Observações do Controle de Qualidade");
    expect(det).not.toContain("no Controle de Qualidade.");
    // o que ficou de propósito: a aba Pós
    expect(det).toContain("Confirmar CQ Pós");
  });
  it("Manual e comentário do catálogo citam o botão novo; nenhum trecho do Manual cita 'Confirmar Controle de Qualidade'", () => {
    const manual = ler("src/lib/manual/conteudo/pcp-expedicao.ts");
    expect(manual).toContain("Clique em “Confirmar Recebimento” (ou “Confirmar CQ Pós”, na aba Pós).");
    expect(manual).not.toContain("Confirmar Controle de Qualidade");
    expect(manual).toContain("só aparece quando o produto tem um serviço de Oficina");
    expect(ler("src/lib/permissions-catalog.ts")).toContain('agora é "Confirmar Recebimento"');
  });
  it("grupo 'Controle de Qualidade' dos requisitos do kanban segue", () => {
    expect(MODULOS.find((m) => m.key === "cq")?.label).toBe("Controle de Qualidade");
  });
  // Task 8: a lista `ENTIDADES` saiu da tela nova (o filtro é por Área). O que importa continua: 'Controle de Qualidade' é o DADO gravado em audit_log.entidade (a página renomeada para
  // "Expedição" não muda o que o banco grava) e a tela mostra esse dado como veio (coluna "Entidade" do Excel). O filtro de Área nomeia a área "CQ e Expedição".
  it("Auditoria: 'Controle de Qualidade' segue como DADO do audit_log e cai na área CQ e Expedição (o nome da página não vira dado)", () => {
    expect(ler("supabase/migrations/20260626200000_auditoria_log.sql")).toContain("WHEN 'controle_qualidade' THEN 'Controle de Qualidade'");
    expect(AREAS_POR_TABELA.controle_qualidade).toBe("cq_expedicao");
    expect(OPCOES_AREA).toContainEqual({ value: "cq_expedicao", label: "CQ e Expedição" });
    // O Excel da Auditoria roda a função de verdade: a coluna "Entidade" traz o valor do banco como veio. Só as tabelas do Mural ganham nome amigável (`nomeDaEntidade`); nada vira "Expedição".
    expect(entidadeNoExcel("Controle de Qualidade")).toBe("Controle de Qualidade");
    expect(entidadeNoExcel("controle_qualidade")).toBe("controle_qualidade");
    expect(entidadeNoExcel(null)).toBe("");
    expect(nomeDaEntidade("Controle de Qualidade")).toBe("Controle de Qualidade");
    expect(nomeDaEntidade("controle_qualidade")).toBe("controle_qualidade");
    expect(nomeDaEntidade(null)).toBe("");
    expect(nomeDaEntidade(undefined)).toBe("");
    expect(entidadeNoExcel("mural_adesivos")).toBe("Adesivo do Mural"); // o contraste: a troca de nome é só do Mural
  });
  it("conteúdo do Manual segue (rodada 1 da Tarefa 16: o texto corrido chama a tela de Expedição e lembra o nome antigo uma vez; o rótulo exato de botão, como 'Confirmar CQ Pós', fica)", () => {
    const manual = ler("src/lib/manual/conteudo/pcp-expedicao.ts");
    expect(manual).toContain("A Expedição (antes chamada de Controle de Qualidade) é onde você confere");
    expect(manual).toContain("Confirmar CQ Pós");
  });
});

// Nenhuma lógica compara o RÓTULO da página (`label`) com o texto antigo: renomear não quebra nada que dependa dele.
function arquivos(dir: string, saida: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    const p = join(dir, nome);
    if (statSync(p).isDirectory()) arquivos(p, saida);
    else if (/\.(ts|tsx)$/.test(nome)) saida.push(p);
  }
  return saida;
}
describe("nenhum código decide nada comparando com o texto 'Controle de Qualidade'", () => {
  it("sem ===/!==/case/includes contra o rótulo antigo em src/", () => {
    const cmp = /(===|!==|==|!=)\s*["'`]Controle de Qualidade["'`]|["'`]Controle de Qualidade["'`]\s*(===|!==|==|!=)|case\s+["'`]Controle de Qualidade["'`]|\.(includes|startsWith|endsWith)\(\s*["'`]Controle de Qualidade["'`]/;
    const achados = arquivos(resolve(RAIZ, "src")).filter((f) => cmp.test(readFileSync(f, "utf8")));
    expect(achados).toEqual([]);
  });
});
