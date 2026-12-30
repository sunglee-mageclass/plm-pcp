import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  REALTIME_INVALIDATION_TABLES,
  TAXONOMY_KEY_TOKENS,
  TENANT_CONFIG_EXTRA_KEYS,
  BUSINESS_KEY_TOKENS,
  BUSINESS_TABLES,
  matchesTable,
  type RealtimeTable,
} from "@/lib/realtime-invalidation-map";

// ANTI-DRIFT do mapa de invalidação Realtime (useRealtimeInvalidation). Duas garantias:
// 1) COMPORTAMENTO — cada tabela casa as queryKeys reais que a leem e NÃO casa as de outras.
// 2) KEY VIVA — todo token bespoke do mapa (e as EXTRA keys de tenant_config) ainda existe
//    literalmente em src/. Se alguém renomear/remover uma queryKey sem atualizar o mapa, o
//    teste quebra (senão o mapa apontaria pra key morta e a tela pararia de atualizar ao vivo).

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = path.join(ROOT, "src");

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !/\.test\.[tj]sx?$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}
// Concatena todo o código-fonte (menos testes) num blob p/ o grep de "key viva".
const SRC_BLOB = walk(SRC)
  .filter((f) => !f.endsWith(path.join("lib", "realtime-invalidation-map.ts")))
  .map((f) => fs.readFileSync(f, "utf8"))
  .join("\n");

describe("realtime-invalidation-map: tabelas", () => {
  it("cobre exatamente as tabelas de config/cadastro + negócio esperadas", () => {
    expect([...REALTIME_INVALIDATION_TABLES].sort()).toEqual(
      [
        // config/taxonomia
        "categorias_produto",
        "categorias_terceirizado",
        "cores",
        "cores_apelido",
        "grupos_produto",
        "linhas",
        "lojas_direcionamento",
        "meses",
        "subcategorias1_produto",
        "subcategorias2_produto",
        "tenant_config",
        // negócio (realtime leve nas listas — Fase 1)
        "modelos",
        "ocs_tecido",
        "colecoes",
        "producao_terceirizados",
        "controle_qualidade",
        // Fase 2 — OCs de compra + produtos
        "ocs_aviamento",
        "ocs_etiqueta",
        "ocs_p_acabado",
        "ocs_importado",
        "produtos_acabados",
        "produtos_importados",
        // Fase 2 — Financeiro
        "parcelas",
        "parcelas_servico",
        // Fase 2 (fechamento) — OSs + Cadastros
        "ordens_saida_tecido",
        "ordens_saida_aviamento",
        "artigos",
        "aviamentos",
        "empresas",
        "representantes",
        "colaboradores",
        "destinos_saida",
        "etiquetas",
        // Fase 2 (fechamento) — taxonomias de Atributos
        "anos",
        "categorias_fornecedor",
        "categorias_tecido",
        "categorias_aviamento",
        "subcategorias_aviamento",
        "materiais_aviamento",
        "intervalos_largura",
        "tipos_insumo",
        // Realtime Onda 1 (Task 2) — filhas das telas "parciais"
        "tipos_colaborador",
        "empresa_categorias_fornecedor",
        "empresa_categorias_servico",
        "enderecamento_tecido",
        "variantes_etiqueta",
        "variantes_aviamento",
        // Mural em Estilo & Engenharia (Parte 3) — os pedidos de troca de lançamento
        "mural_pedidos_troca",
        // Mural em Estilo & Engenharia (Parte 2, Task 10) — as vagas do quadro
        "mural_vagas",
        // Mural em Estilo & Engenharia (Parte 2, Task 12) — os adesivos do quadro
        "mural_adesivos",
        // Mural em Estilo & Engenharia (Parte 2, Task 12B) — as fotos de referência subidas e o arranjo delas
        "mural_referencias",
        "mural_referencias_arranjo",
        // Mural em Estilo & Engenharia (Parte 2, Task 12C) — a aparência (cores e letra do título) das faixas e dos painéis
        "mural_aparencia",
        // Deploy F (Tarefa 13) — o CQ do PCP: confirmar/reabrir/salvar medidas (outra pessoa) refaz a lista PCP › CQ ao vivo
        "producao_cq_pcp",
      ].sort(),
    );
  });

  it("toda tabela do mapa tem predicate (taxonomia OU negócio; tenant_config é próprio)", () => {
    const business = new Set<string>(BUSINESS_TABLES);
    for (const t of REALTIME_INVALIDATION_TABLES) {
      if (t === "tenant_config") continue;
      if (business.has(t)) {
        expect(BUSINESS_KEY_TOKENS[t as (typeof BUSINESS_TABLES)[number]]).toBeDefined();
      } else {
        expect(TAXONOMY_KEY_TOKENS[t as Exclude<RealtimeTable, "tenant_config" | (typeof BUSINESS_TABLES)[number]>]).toBeDefined();
      }
    }
  });
});

describe("realtime-invalidation-map: nenhuma key morta", () => {
  it("cada token bespoke de taxonomia existe literalmente em src/", () => {
    for (const [table, tokens] of Object.entries(TAXONOMY_KEY_TOKENS)) {
      for (const tok of tokens) {
        expect(SRC_BLOB.includes(`"${tok}"`), `token "${tok}" (${table}) sumiu de src/`).toBe(true);
      }
    }
  });

  it("cada EXTRA key de tenant_config existe literalmente em src/", () => {
    for (const tok of TENANT_CONFIG_EXTRA_KEYS) {
      expect(SRC_BLOB.includes(`"${tok}"`), `EXTRA key "${tok}" sumiu de src/`).toBe(true);
    }
  });

  // Tokens construídos por TEMPLATE (não existem como string literal p/ o grep): as OSs usam
  // `listKey = [\`os-${tipo}\`]` (OrdemSaidaPage) → "os-tecido"/"os-aviamento" nascem de `tipo`.
  const TOKENS_POR_TEMPLATE = new Set(["os-tecido", "os-aviamento"]);

  it("cada token de tabela de negócio existe literalmente em src/ (menos os construídos por template)", () => {
    for (const [table, tokens] of Object.entries(BUSINESS_KEY_TOKENS)) {
      for (const tok of tokens) {
        if (TOKENS_POR_TEMPLATE.has(tok)) continue;
        expect(SRC_BLOB.includes(`"${tok}"`), `token "${tok}" (${table}) sumiu de src/`).toBe(true);
      }
    }
  });

  // Tabelas acessadas por VARIÁVEL (não `.from("nome")` literal): as OSs via `.from(cfg.headerTable)`
  // (o nome literal "ordens_saida_tecido"/"_aviamento" está no `cfg`, conferido abaixo).
  const TABELAS_FROM_VARIAVEL = new Set(["ordens_saida_tecido", "ordens_saida_aviamento"]);
  // Tabelas lidas SÓ por EMBED dentro da consulta de outra tabela (nunca por `.from("<tabela>"`): a leitura viva é o embed `<tabela>(` no select.
  // `producao_cq_pcp` (Deploy F, Tarefa 13): a lista PCP › CQ lê o registro dentro de `modelos(...)`; a ficha (Tarefa 14) grava por RPC.
  const TABELAS_LIDAS_POR_EMBED = new Set(["producao_cq_pcp"]);

  it("cada nome de tabela aparece como .from(\"<tabela>\") em src/ (leitura viva)", () => {
    for (const t of REALTIME_INVALIDATION_TABLES) {
      if (TABELAS_FROM_VARIAVEL.has(t)) {
        // acessada por variável, mas o nome literal existe em src/ (no config do OrdemSaidaPage)
        expect(SRC_BLOB.includes(`"${t}"`), `tabela ${t} (from-variável) sem literal em src/`).toBe(true);
        continue;
      }
      if (TABELAS_LIDAS_POR_EMBED.has(t)) {
        expect(SRC_BLOB.includes(`${t}(`), `tabela ${t} (lida por embed) sem o embed "${t}(" em src/`).toBe(true);
        continue;
      }
      // lojas_direcionamento é lida via `.from("lojas_direcionamento" as any)`.
      expect(SRC_BLOB.includes(`.from("${t}"`), `tabela ${t} sem .from() em src/`).toBe(true);
    }
  });
});

describe("realtime-invalidation-map: comportamento do predicate", () => {
  it("tenant_config casa as queryKeys reais de config", () => {
    const casa = [
      ["tenant_config", "modules", "t1"],
      ["tenant_config", "timezone", "t1"],
      ["tenant-status-kanban", "t1"],
      ["tenant-kanban-requisitos", "t1"],
      ["tenant-kanban-auto", "t1"],
      ["tenant-config-grade", "t1"],
      ["tenant-config-tamanhos-planejamento", "t1"],
      ["cad-tenant-config-grade", "t1"],
      ["ft-tamanhos", "t1"],
      ["plan-tecido-tamanhos"],
      ["confeccao-prioridade", "t1"], // buraco fechado
      ["cq-confeccao-prioridade", "t1"], // buraco fechado
      ["plan-tecido-kanban-config", "t1"], // buraco fechado (F4a T6: substituiu a antiga ...-kanban-cols)
    ];
    for (const k of casa) expect(matchesTable("tenant_config", k), JSON.stringify(k)).toBe(true);
  });

  it("tenant_config NÃO casa keys de taxonomia/dados", () => {
    for (const k of [["cores-list"], ["linhas-markup"], ["modelos-desenvolvimento"], ["opt", "meses"]]) {
      expect(matchesTable("tenant_config", k), JSON.stringify(k)).toBe(false);
    }
  });

  it("taxonomias casam loaders genéricos (k[1]===tabela) e keys bespoke", () => {
    expect(matchesTable("linhas", ["opt", "linhas"])).toBe(true);
    expect(matchesTable("linhas", ["opt", "linhas", "com-markup"])).toBe(true);
    expect(matchesTable("linhas", ["linhas-markup"])).toBe(true);
    expect(matchesTable("linhas", ["plan-tecido-linhas-markup"])).toBe(true);
    expect(matchesTable("meses", ["opt-panel", "meses"])).toBe(true);
    expect(matchesTable("meses", ["opt-pv", "meses"])).toBe(true);
    expect(matchesTable("cores", ["opt-ocpa", "cores"])).toBe(true);
    expect(matchesTable("grupos_produto", ["opt-produto-acabado", "grupos_produto"])).toBe(true);
    expect(matchesTable("categorias_terceirizado", ["categorias_terceirizado", "colab"])).toBe(true);
    expect(matchesTable("categorias_terceirizado", ["cats-servico-ativas"])).toBe(true);
    expect(matchesTable("lojas_direcionamento", ["dir-lojas", "t1"])).toBe(true);
    expect(matchesTable("lojas_direcionamento", ["lojas-direcionamento"])).toBe(true);
  });

  it("taxonomia NÃO casa key de outra tabela", () => {
    expect(matchesTable("linhas", ["cores-list"])).toBe(false);
    expect(matchesTable("cores", ["opt", "linhas"])).toBe(false);
    expect(matchesTable("meses", ["tenant-status-kanban", "t1"])).toBe(false);
  });

  it("negócio casa as queryKeys de LISTA (canvas/kanban/listas)", () => {
    expect(matchesTable("modelos", ["modelos-planejamento"])).toBe(true);
    expect(matchesTable("modelos", ["modelos-desenvolvimento"])).toBe(true);
    expect(matchesTable("modelos", ["plan-custo-unit", ["a", "b"]])).toBe(true);
    expect(matchesTable("modelos", ["dir-list"])).toBe(true);
    // [Deploy E, Task 10B, A1] as condições do arraste do quadro do Desenvolvimento (a faixa "Para sair desta etapa, preencha: …") refazem quando `modelos` muda noutra aba
    expect(matchesTable("modelos", ["desenv-condicoes", ["m1", "m2"]])).toBe(true);
    // P-146/P-155 B: a versão anterior (Sheet + Integração) — repreçar/renomear a anterior noutra aba atualiza o automático
    expect(matchesTable("modelos", ["versao-anterior", "tenant-1", "m1", "m2"])).toBe(true);
    expect(matchesTable("modelos", ["versao-anterior"])).toBe(true);
    expect(matchesTable("controle_qualidade", ["versao-anterior", "tenant-1", "m1"])).toBe(false);
    expect(matchesTable("ocs_tecido", ["ocs_tecido", "tab-counts"])).toBe(true);
    expect(matchesTable("ocs_tecido", ["rolos"])).toBe(true);
    expect(matchesTable("colecoes", ["plan-tecido-colecoes"])).toBe(true);
    expect(matchesTable("producao_terceirizados", ["producao-terc-list"])).toBe(true);
    expect(matchesTable("controle_qualidade", ["producao-cq-list"])).toBe(true);
    // Fase 2 — OCs de compra (listas)
    expect(matchesTable("ocs_aviamento", ["ocs_aviamento", "encomendado"])).toBe(true);
    expect(matchesTable("ocs_aviamento", ["ocs-avi-totals", ["a", "b"]])).toBe(true);
    expect(matchesTable("ocs_etiqueta", ["ocs_etiqueta", "recebido"])).toBe(true);
    expect(matchesTable("ocs_p_acabado", ["ocs_p_acabado", "tab-counts"])).toBe(true);
    expect(matchesTable("ocs_importado", ["ocs_importado"])).toBe(true);
    expect(matchesTable("produtos_acabados", ["produtos-acabados"])).toBe(true);
    expect(matchesTable("produtos_importados", ["produtos-importados-estoque", ["x"]])).toBe(true);
    // [urg R13 T9] OC multiproduto: evento da OC também atualiza o chip/"tem pedido" do produto (e só da própria família)
    expect(matchesTable("ocs_p_acabado", ["produtos-acabados"])).toBe(true);
    expect(matchesTable("ocs_importado", ["produtos-importados"])).toBe(true);
    expect(matchesTable("ocs_p_acabado", ["produtos-importados"])).toBe(false);
    expect(matchesTable("ocs_importado", ["produtos-acabados"])).toBe(false);
    // não cruza: uma OC não casa a key de outra
    expect(matchesTable("ocs_aviamento", ["ocs_importado"])).toBe(false);
    expect(matchesTable("produtos_acabados", ["produtos-importados"])).toBe(false);
    // Fase 2 — Financeiro + Lançamentos
    expect(matchesTable("parcelas", ["parcelas"])).toBe(true);
    expect(matchesTable("parcelas", ["financeiro-pendencias-receb"])).toBe(true);
    expect(matchesTable("parcelas_servico", ["servicos-financeiro", "calendario"])).toBe(true);
    expect(matchesTable("modelos", ["lancamentos-cards", ["m1"], ["a1"]])).toBe(true);
    expect(matchesTable("modelos", ["lanc-custo-unit", ["m1"]])).toBe(true);
    expect(matchesTable("controle_qualidade", ["lancamentos-cards"])).toBe(true);
    // não cruza
    expect(matchesTable("parcelas", ["servicos-financeiro"])).toBe(false);
  });

  it("negócio NÃO casa as queryKeys de DETALHE (cobertas pelo colab por-registro)", () => {
    // detalhe = ["x", id] — refetch global aqui atrapalharia o merge do sheet aberto
    expect(matchesTable("modelos", ["modelo", "id-123"])).toBe(false);
    expect(matchesTable("modelos", ["mo-resumo", "id-123"])).toBe(false);
    expect(matchesTable("ocs_tecido", ["oc-tecido", "oc-123"])).toBe(false);
    expect(matchesTable("colecoes", ["plan-tecido-previa"])).toBe(true); // prévia é lista da coleção (ok)
    // e não casa key de outra classe
    expect(matchesTable("modelos", ["cores-list"])).toBe(false);
    expect(matchesTable("controle_qualidade", ["modelos-planejamento"])).toBe(false);
  });

  it("tokens AMBÍGUOS (plan-custo-unit, modelo-mo-resumo): casa LISTA (array/prefixo), NÃO o DETALHE (string id)", () => {
    // LISTA (k[1] = array de ids OU prefixo sem k[1]) → casa
    expect(matchesTable("modelos", ["plan-custo-unit", ["m1", "m2"]])).toBe(true);
    expect(matchesTable("modelos", ["plan-custo-unit"])).toBe(true);
    expect(matchesTable("modelos", ["modelo-mo-resumo"])).toBe(true);
    // DETALHE (k[1] = string id) → NÃO casa (é do sheet aberto, coberto pelo colab)
    expect(matchesTable("modelos", ["plan-custo-unit", "modelo-id-123"])).toBe(false);
    expect(matchesTable("modelos", ["modelo-mo-resumo", "modelo-id-123"])).toBe(false);
    // tokens NÃO-ambíguos com string no k[1] (sub-escopo de lista, não id) → casa
    expect(matchesTable("ocs_tecido", ["ocs_tecido", "tab-counts"])).toBe(true);
    expect(matchesTable("ocs_tecido", ["ocs_tecido", "encomendado", "", "", "", ""])).toBe(true);
    // oc-avi é AMBÍGUO: lista (prefixo) casa, detalhe (string id) não
    expect(matchesTable("ocs_aviamento", ["oc-avi"])).toBe(true);
    expect(matchesTable("ocs_aviamento", ["oc-avi", "oc-id-123"])).toBe(false);
    // ocs_importado/ocs_p_acabado com tab-string = LISTA (não ambíguos) → casa
    expect(matchesTable("ocs_importado", ["ocs_importado", "encomendado"])).toBe(true);
    expect(matchesTable("ocs_p_acabado", ["ocs_p_acabado", "recebido"])).toBe(true);
  });
});

describe("realtime-invalidation-map: CQ do PCP (Deploy F, Tarefa 13)", () => {
  it("mapa_realtime: producao_cq_pcp está no mapa, é tabela de negócio e invalida 'pcp-cq-list'", () => {
    expect(REALTIME_INVALIDATION_TABLES as readonly string[]).toContain("producao_cq_pcp");
    expect(BUSINESS_TABLES as readonly string[]).toContain("producao_cq_pcp");
    expect(BUSINESS_KEY_TOKENS.producao_cq_pcp).toEqual(["pcp-cq-list", "sheet-cq-pcp-medidas"]);
    expect(matchesTable("producao_cq_pcp", ["pcp-cq-list"])).toBe(true);
    // pós-F (Task 2): o bloco "Medidas do CQ do PCP" do Sheet do Planejamento (`["sheet-cq-pcp-medidas", modeloId]`) também refaz com o CQ do PCP, e só com ele.
    expect(matchesTable("producao_cq_pcp", ["sheet-cq-pcp-medidas", "mod-1"])).toBe(true);
    expect(matchesTable("modelos", ["sheet-cq-pcp-medidas", "mod-1"])).toBe(false);
    expect(matchesTable("controle_qualidade", ["sheet-cq-pcp-medidas", "mod-1"])).toBe(false);
  });

  it("mapa_realtime: modelos, controle_qualidade e producao_terceirizados também invalidam 'pcp-cq-list' (o `_cq_liberado` lê o CQ da Expedição e os serviços)", () => {
    expect(matchesTable("modelos", ["pcp-cq-list"])).toBe(true);
    expect(matchesTable("controle_qualidade", ["pcp-cq-list"])).toBe(true);
    expect(matchesTable("producao_terceirizados", ["pcp-cq-list"])).toBe(true);
  });

  it("mapa_realtime: a config da loja (tenant_config) refaz a lista pela key própria da config, e producao_cq_pcp não invalida as listas de outras telas", () => {
    expect(matchesTable("tenant_config", ["tenant_config", "cq_pcp", "t1"])).toBe(true);
    for (const k of [["producao-cq-list"], ["producao-terc-list"], ["lancamentos-cards"], ["modelos-planejamento"]]) {
      expect(matchesTable("producao_cq_pcp", k), JSON.stringify(k)).toBe(false);
    }
    // e a lista PCP › CQ não é invalidada por tabelas que ela não lê
    expect(matchesTable("colecoes", ["pcp-cq-list"])).toBe(false);
    expect(matchesTable("ocs_tecido", ["pcp-cq-list"])).toBe(false);
  });
});

describe("realtime-invalidation-map: Onda 1 Task 2 (tabelas-filha das telas parciais)", () => {
  const FILHAS = [
    "tipos_colaborador",
    "empresa_categorias_fornecedor",
    "empresa_categorias_servico",
    "enderecamento_tecido",
    "variantes_etiqueta",
    "variantes_aviamento",
  ] as const;

  it("cada filha está no mapa com >=1 key de LISTA", () => {
    for (const t of FILHAS) {
      expect(REALTIME_INVALIDATION_TABLES as readonly string[], `${t} fora do mapa`).toContain(t);
      expect(BUSINESS_KEY_TOKENS[t].length, `${t} sem key de lista`).toBeGreaterThanOrEqual(1);
    }
  });

  it("producao_oficina NÃO entra no mapa (nenhuma LISTA depende dela; a Oficina é detalhe, via tabelasExtra do colab)", () => {
    expect(REALTIME_INVALIDATION_TABLES as readonly string[]).not.toContain("producao_oficina");
  });

  it("cada filha invalida as keys reais de lista das telas", () => {
    expect(matchesTable("tipos_colaborador", ["tipos-colaborador"])).toBe(true);
    expect(matchesTable("tipos_colaborador", ["tipos-colaborador", "categoria-map"])).toBe(true);
    expect(matchesTable("tipos_colaborador", ["tipos-colaborador-nomes"])).toBe(true);
    expect(matchesTable("empresa_categorias_fornecedor", ["empresa-categorias-links"])).toBe(true);
    expect(matchesTable("empresa_categorias_servico", ["empresa-categorias-servico-links"])).toBe(true);
    expect(matchesTable("empresa_categorias_servico", ["empresas-servico-sel"])).toBe(true);
    expect(matchesTable("enderecamento_tecido", ["end-tecido-rollup"])).toBe(true);
    expect(matchesTable("enderecamento_tecido", ["estoque-tecidos", "x"])).toBe(true);
    expect(matchesTable("enderecamento_tecido", ["end-tecido", "var-1", "manual"])).toBe(true);
    expect(matchesTable("variantes_etiqueta", ["etiquetas-cadastro"])).toBe(true);
    expect(matchesTable("variantes_aviamento", ["aviamentos-variantes"])).toBe(true);
    expect(matchesTable("variantes_aviamento", ["os-avi-variantes"])).toBe(true);
  });

  it("filhas NÃO cruzam com keys de outras telas", () => {
    expect(matchesTable("tipos_colaborador", ["empresa-categorias-links"])).toBe(false);
    expect(matchesTable("empresa_categorias_fornecedor", ["empresa-categorias-servico-links"])).toBe(false);
    expect(matchesTable("enderecamento_tecido", ["aviamentos-variantes"])).toBe(false);
    expect(matchesTable("variantes_etiqueta", ["aviamentos-variantes"])).toBe(false);
    expect(matchesTable("variantes_aviamento", ["etiquetas-cadastro"])).toBe(false);
  });

  it("Mural: o quadro (`mural-dados`) refaz ao vivo quando o card, a coleção ou o NOME DO TECIDO mudam", () => {
    const chave = ["mural-dados", "loja-1", ["c1"], []];
    expect(matchesTable("modelos", chave)).toBe(true);
    expect(matchesTable("colecoes", chave)).toBe(true);
    expect(matchesTable("artigos", chave)).toBe(true); // a fila do quadro mostra `artigos.nome`
    expect(matchesTable("empresas", chave)).toBe(false);
  });

  it("Mural: um pedido de troca criado, cancelado ou decidido por outra pessoa refaz o quadro (borda vermelha) ao vivo", () => {
    const chave = ["mural-dados", "loja-1", ["c1"], []];
    expect(matchesTable("mural_pedidos_troca", chave)).toBe(true);
    expect(matchesTable("mural_pedidos_troca", ["mural-dados", "opcoes", "loja-1"])).toBe(true);   // as opções do filtro leem o mesmo token (refazer a mais é inofensivo)
    expect(matchesTable("mural_pedidos_troca", ["modelos-planejamento"])).toBe(false);
    expect(matchesTable("mural_pedidos_troca", ["os-tecido"])).toBe(false);
  });

  it("Mural: a aba Aprovações (`mural-pedidos`, uma chave por status) refaz ao vivo quando outra pessoa pede, cancela ou decide um pedido", () => {
    for (const status of ["pendente", "aprovado", "recusado"]) {
      expect(matchesTable("mural_pedidos_troca", ["mural-pedidos", "loja-1", status]), status).toBe(true);
    }
    expect(matchesTable("modelos", ["mural-pedidos", "loja-1", "pendente"])).toBe(false);   // o card mudar não refaz a lista de pedidos (quem muda o lugar do card cancela o pedido, que é a tabela acima)
    expect(matchesTable("mural_pedidos_troca", ["mural-dados", "loja-1", ["c1"], []])).toBe(true);   // o quadro continua refazendo
  });

  it("Mural (Task 10): uma vaga criada, excluída ou usada por outra pessoa refaz o quadro ao vivo (e só o quadro)", () => {
    const chave = ["mural-dados", "loja-1", ["c1"], []];
    expect(matchesTable("mural_vagas", chave)).toBe(true);
    expect(matchesTable("mural_vagas", ["mural-dados", "opcoes", "loja-1"])).toBe(true);   // as opções do filtro leem o mesmo token (refazer a mais é inofensivo)
    expect(matchesTable("mural_vagas", ["mural-pedidos", "loja-1", "pendente"])).toBe(false);   // a aba Aprovações não lê vagas
    expect(matchesTable("mural_vagas", ["modelos-planejamento"])).toBe(false);
    expect(matchesTable("mural_vagas", ["plan-tecido-colecoes"])).toBe(false);
  });

  it("Mural (Task 12): um adesivo colado, editado, movido ou excluído por outra pessoa refaz o quadro ao vivo (e só o quadro)", () => {
    const chave = ["mural-dados", "loja-1", ["c1"], []];
    expect(matchesTable("mural_adesivos", chave)).toBe(true);
    expect(matchesTable("mural_adesivos", ["mural-dados", "opcoes", "loja-1"])).toBe(true);   // as opções do filtro leem o mesmo token (refazer a mais é inofensivo)
    expect(matchesTable("mural_adesivos", ["mural-pedidos", "loja-1", "pendente"])).toBe(false);   // a aba Aprovações não lê adesivos
    expect(matchesTable("mural_adesivos", ["modelos-planejamento"])).toBe(false);
    expect(matchesTable("mural_adesivos", ["plan-tecido-colecoes"])).toBe(false);
    expect(REALTIME_INVALIDATION_TABLES).toContain("mural_adesivos");
    expect(BUSINESS_TABLES).toContain("mural_adesivos");
  });

  it("Mural: mural_referencias e mural_referencias_arranjo refazem o quadro (mural-dados)", () => {
    const chave = ["mural-dados", "loja-1", ["c1"], []];
    for (const tabela of ["mural_referencias", "mural_referencias_arranjo"] as const) {
      expect(matchesTable(tabela, chave), tabela).toBe(true);
      expect(matchesTable(tabela, ["mural-dados", "opcoes", "loja-1"]), tabela).toBe(true);   // as opções do filtro leem o mesmo token (refazer a mais é inofensivo)
      expect(matchesTable(tabela, ["mural-pedidos", "loja-1", "pendente"]), tabela).toBe(false);   // a aba Aprovações não lê fotos
      expect(matchesTable(tabela, ["modelos-planejamento"]), tabela).toBe(false);
      expect(REALTIME_INVALIDATION_TABLES).toContain(tabela);
      expect(BUSINESS_TABLES).toContain(tabela);
    }
  });

  it("Mural (Task 12C): mural_aparencia refaz o quadro (mural-dados), em tempo real, para a outra aba e para quem só olha", () => {
    const chave = ["mural-dados", "loja-1", ["c1"], []];
    expect(matchesTable("mural_aparencia", chave)).toBe(true);
    expect(matchesTable("mural_aparencia", ["mural-dados", "opcoes", "loja-1"])).toBe(true);   // as opções do filtro leem o mesmo token (refazer a mais é inofensivo)
    expect(matchesTable("mural_aparencia", ["mural-pedidos", "loja-1", "pendente"])).toBe(false);   // a aba Aprovações não lê a aparência
    expect(matchesTable("mural_aparencia", ["modelos-planejamento"])).toBe(false);
    expect(matchesTable("mural_aparencia", ["plan-tecido-colecoes"])).toBe(false);
    expect(REALTIME_INVALIDATION_TABLES).toContain("mural_aparencia");
    expect(BUSINESS_TABLES).toContain("mural_aparencia");
  });

  it("Mural (Task 16E): a ETAPA da peça ('Dev: …' / 'PL: …') acompanha ao vivo: o status do card refaz o quadro e o nome da coluna (Config da Loja) refaz `tenant-mural-etapas`", () => {
    // o status do card (`status_desenvolvimento`/`status_etapa_pl`) mudar = `modelos` mudou: já refaz o quadro
    expect(matchesTable("modelos", ["mural-dados", "loja-1", ["c1"], []])).toBe(true);
    // o NOME da coluna e o módulo `etapas_pl` moram em `tenant_config`: a key da config das etapas começa por "tenant-"
    expect(matchesTable("tenant_config", ["tenant-mural-etapas", "loja-1"])).toBe(true);
    expect(matchesTable("modelos", ["tenant-mural-etapas", "loja-1"])).toBe(false);   // o card mudar não refaz a config (só o quadro)
  });
});
