// Padrão único de nome de arquivo em todo download/exportação (Deploy D Item 2 — E6):
//   1. Testa `nomeArquivoExport` e `sanitizarTipoArquivo` (formato <tipo>-AAAAMMDD-HHMM[.ext], fuso horário,
//      zero-padding, meia-noite 0000, fuso inválido/fallback, sanitização, extensão opcional).
//   2. Testa todos os construtores de nome de arquivo do sistema para garantir consistência.
//   3. Anti-drift: varre `src/` atrás de TODO `XLSX.writeFile(` e `.download =` para garantir que nenhum ponto
//      de download exista fora da lista mapeada e que todo gerador de nome delegue para `nomeArquivoExport`.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { nomeArquivoExport, sanitizarTipoArquivo } from "@/lib/nome-arquivo-export";
import { nomeBaseArquivo } from "@/components/exportar/drivers/tipos";
import { nomeArquivoRelatorio } from "@/lib/relatorio/exportar";
import { nomeArquivoAuditoria } from "@/lib/auditoria/exportar";
import { nomeArquivoArmario } from "@/lib/armario/export-csv";
import { nomeArquivoJson } from "@/lib/integracao/gerar-json";
import { nomeArquivoFora } from "@/lib/import/fora";
import { nomeArquivoRelatorioFotos } from "@/lib/import/fotos-cor/relatorio";
import { nomeArquivoTemplate } from "@/lib/import/template";
import { nomeArquivoLeadtimeSla } from "@/lib/leadtime-sla";

const PADRAO_SEM_EXT = /^[a-z0-9]+(?:-[a-z0-9]+)*-\d{8}-\d{4}$/;
const PADRAO_COM_EXT = /^[a-z0-9]+(?:-[a-z0-9]+)*-\d{8}-\d{4}\.[a-z0-9]+$/;

describe("nomeArquivoExport — formato, fuso, sanitização e extensão", () => {
  it("gera <tipo>-AAAAMMDD-HHMM.<ext> no fuso da loja com data 8 dígitos e hora 4 dígitos", () => {
    // 2026-12-21T01:15:00Z = 2026-12-20 22:15 em America/Sao_Paulo (virada de dia)
    const d = new Date("2026-12-21T01:15:00Z");
    expect(nomeArquivoExport("produtos", "xlsx", d, "America/Sao_Paulo")).toBe("produtos-20261220-2215.xlsx");
    expect(nomeArquivoExport("tecidos", "csv", d, "America/Sao_Paulo")).toBe("tecidos-20261220-2215.csv");
    expect(nomeArquivoExport("auditoria", "xlsx", d, "UTC")).toBe("auditoria-20261221-0115.xlsx");
    expect(nomeArquivoExport("relatorio", "xlsx", d, "America/Manaus")).toBe("relatorio-20261220-2115.xlsx");
  });

  it("zero-padding em mês, dia, hora e minuto; meia-noite sai 0000 (nunca 2400)", () => {
    // 2026-01-03T03:00:00Z = 2026-01-03 00:00 em America/Sao_Paulo
    expect(nomeArquivoExport("auditoria", "xlsx", new Date("2026-01-03T03:00:00Z"), "America/Sao_Paulo")).toBe(
      "auditoria-20260103-0000.xlsx",
    );
    // 2026-02-05T07:09:00Z em UTC
    expect(nomeArquivoExport("produtos", "csv", new Date("2026-02-05T07:09:00Z"), "UTC")).toBe(
      "produtos-20260205-0709.csv",
    );
  });

  it("extensão é opcional e aceita ponto inicial ou maiúsculas", () => {
    const d = new Date("2026-12-21T01:15:00Z");
    expect(nomeArquivoExport("produtos", undefined, d, "America/Sao_Paulo")).toBe("produtos-20261220-2215");
    expect(nomeArquivoExport("produtos", "", d, "America/Sao_Paulo")).toBe("produtos-20261220-2215");
    expect(nomeArquivoExport("produtos", ".XLSX", d, "America/Sao_Paulo")).toBe("produtos-20261220-2215.xlsx");
    expect(nomeArquivoExport("produtos", "  .Csv  ", d, "America/Sao_Paulo")).toBe("produtos-20261220-2215.csv");
  });

  it("sanitiza tipo (minúsculo, sem acento, espaços/símbolos viram '-', sem hífens duplicados/pontas, fallback 'exportacao')", () => {
    const d = new Date("2026-12-21T01:15:00Z");
    expect(nomeArquivoExport("  Ação / Verão — 26!  ", "xlsx", d, "America/Sao_Paulo")).toBe(
      "acao-verao-26-20261220-2215.xlsx",
    );
    expect(nomeArquivoExport("---Relatório___Final---", "csv", d, "America/Sao_Paulo")).toBe(
      "relatorio-final-20261220-2215.csv",
    );
    expect(nomeArquivoExport("", "xlsx", d, "America/Sao_Paulo")).toBe("exportacao-20261220-2215.xlsx");
    expect(nomeArquivoExport("???###", "xlsx", d, "America/Sao_Paulo")).toBe("exportacao-20261220-2215.xlsx");
  });

  it("fuso omitido, vazio ou inválido cai com segurança em STORE_TIMEZONE (America/Sao_Paulo)", () => {
    const d = new Date("2026-12-21T01:15:00Z");
    expect(nomeArquivoExport("produtos", "xlsx", d)).toBe("produtos-20261220-2215.xlsx");
    expect(nomeArquivoExport("produtos", "xlsx", d, "")).toBe("produtos-20261220-2215.xlsx");
    expect(nomeArquivoExport("produtos", "xlsx", d, "Fuso/Inexistente")).toBe("produtos-20261220-2215.xlsx");
  });

  it("sem Date ou com Date inválida usa o instante atual e respeita o padrão", () => {
    expect(nomeArquivoExport("produtos")).toMatch(PADRAO_SEM_EXT);
    expect(nomeArquivoExport("produtos", "xlsx")).toMatch(PADRAO_COM_EXT);
    expect(nomeArquivoExport("produtos", "xlsx", new Date(Number.NaN))).toMatch(PADRAO_COM_EXT);
  });

  it("sanitizarTipoArquivo corta strings muito longas sem deixar hífen no fim", () => {
    const s = sanitizarTipoArquivo("a".repeat(79) + " bbb", 80);
    expect(s.length).toBeLessThanOrEqual(80);
    expect(s.endsWith("-")).toBe(false);
  });
});

describe("todos os construtores de nome de arquivo do sistema seguem <tipo>-AAAAMMDD-HHMM", () => {
  const agora = new Date("2026-12-21T01:15:00Z"); // 2026-12-20 22:15 em America/Sao_Paulo
  const tz = "America/Sao_Paulo";

  it("Exportar dados (produtos, tecidos, aviamentos, insumos)", () => {
    expect(nomeBaseArquivo("produto", undefined, agora, tz)).toBe("produtos-20261220-2215");
    expect(nomeBaseArquivo("tecido", undefined, agora, tz)).toBe("tecidos-20261220-2215");
    expect(nomeBaseArquivo("aviamento", undefined, agora, tz)).toBe("aviamentos-20261220-2215");
    expect(nomeBaseArquivo("insumo", undefined, agora, tz)).toBe("insumos-20261220-2215");
  });

  it("Relatórios, Auditoria, Armário, Integração JSON e Importação", () => {
    expect(nomeArquivoRelatorio("Vendas Verão", agora, tz)).toBe("relatorio-vendas-verao-20261220-2215");
    expect(nomeArquivoRelatorio(null, agora, tz)).toBe("relatorio-20261220-2215");
    expect(nomeArquivoAuditoria(agora, tz)).toBe("auditoria-20261220-2215.xlsx");
    expect(nomeArquivoArmario("Vitrine Verão", agora, tz)).toBe("armario-vitrine-verao-20261220-2215");
    expect(nomeArquivoArmario(null, agora, tz)).toBe("armario-20261220-2215");
    expect(nomeArquivoJson("Minha Loja", agora, tz)).toBe("integracao-minha-loja-20261220-2215.json");
    expect(nomeArquivoFora(agora, tz)).toBe("importacao-nao-importados-20261220-2215.xlsx");
    expect(nomeArquivoRelatorioFotos(agora, tz)).toBe("importacao-fotos-por-cor-20261220-2215.xlsx");
    expect(nomeArquivoTemplate(agora, tz)).toBe("modelo-importacao-20261220-2215.xlsx");
    expect(nomeArquivoLeadtimeSla(agora, tz)).toBe("leadtime-sla-20261220-2215.xlsx");
  });
});

function listarArquivosTs(dir: string): string[] {
  const out: string[] = [];
  for (const nome of readdirSync(dir)) {
    const cheio = join(dir, nome);
    const st = statSync(cheio);
    if (st.isDirectory()) out.push(...listarArquivosTs(cheio));
    else if (/\.(ts|tsx)$/.test(nome)) out.push(cheio);
  }
  return out;
}

describe("anti-drift — todo download em src/ usa o padrão central nomeArquivoExport", () => {
  const raiz = process.cwd();
  const srcDir = join(raiz, "src");
  const arquivosSrc = listarArquivosTs(srcDir);

  it("todo arquivo em src/ que dispara download (XLSX.writeFile ou .download =) está na lista mapeada", () => {
    const mapeados = new Set([
      "src/components/dashboard/relatorio/DocumentoAcoes.tsx",
      "src/components/integracao/GerarJsonDialog.tsx",
      "src/lib/auditoria/exportar.ts",
      "src/lib/import/template.ts",
      "src/lib/integracao/export.ts",
      "src/lib/leadtime-sla.ts",
      "src/lib/relatorio/exportar.ts",
    ]);
    const encontrados = arquivosSrc
      .filter((f) => {
        const conteudo = readFileSync(f, "utf8");
        return /XLSX\.writeFile\s*\(|\.download\s*=/.test(conteudo);
      })
      .map((f) => relative(raiz, f).replace(/\\/g, "/"))
      .sort();

    expect(encontrados).toEqual([...mapeados].sort());
  });

  it("todos os construtores de nome de arquivo importam e chamam nomeArquivoExport (sem data AAAA-MM-DD manual)", () => {
    const construtores = [
      "src/components/exportar/drivers/tipos.ts",
      "src/lib/relatorio/exportar.ts",
      "src/lib/auditoria/exportar.ts",
      "src/lib/armario/export-csv.ts",
      "src/lib/integracao/gerar-json.ts",
      "src/lib/import/fora.ts",
      "src/lib/import/fotos-cor/relatorio.ts",
      "src/lib/import/template.ts",
      "src/lib/leadtime-sla.ts",
    ];
    for (const rel of construtores) {
      const texto = readFileSync(join(raiz, rel), "utf8");
      expect(texto, `${rel} deve importar nomeArquivoExport`).toMatch(
        /import\s+\{[^}]*\bnomeArquivoExport\b[^}]*\}\s+from\s+"@\/lib\/nome-arquivo-export"/,
      );
      expect(texto, `${rel} deve chamar nomeArquivoExport(...)`).toMatch(/\bnomeArquivoExport\s*\(/);
    }
  });

  it("os pontos de download em tela delegam o nome aos construtores que usam nomeArquivoExport", () => {
    const pares: [string, RegExp][] = [
      ["src/components/exportar/ExportarDados.tsx", /recorte\.nomeBaseArquivo\(/],
      ["src/components/dashboard/relatorio/DocumentoAcoes.tsx", /nomeArquivoRelatorio\(/],
      ["src/components/dashboard/relatorio/ResultadoAcoes.tsx", /baixarRelatorio\(/],
      ["src/components/auditoria/useAuditoria.ts", /nomeArquivoAuditoria\(/],
      ["src/components/armario/ExportarArmarioDialog.tsx", /baixarCsvArmario\(/],
      ["src/components/integracao/GerarJsonDialog.tsx", /nomeArquivoJson\(/],
      ["src/components/importar/fotos-cor/ResultadoFotosPorCor.tsx", /nomeArquivoRelatorioFotos\(/],
      ["src/routes/_authenticated/cadastro.importar.tsx", /nomeArquivoFora\(/],
      ["src/routes/_authenticated/cadastro.importar.tsx", /nomeArquivoTemplate\(/],
      ["src/components/dashboard/LeadtimeSlaTabela.tsx", /nomeArquivoLeadtimeSla\(/],
    ];
    for (const [rel, rx] of pares) {
      const texto = readFileSync(join(raiz, rel), "utf8");
      expect(texto, `${rel} deve usar ${rx}`).toMatch(rx);
    }
  });
});
