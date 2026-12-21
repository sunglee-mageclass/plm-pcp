import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CAMPOS_TECIDO, CAMPOS_AVIAMENTO, CAMPOS_INSUMO, catalogoDoTipo } from "@/lib/exportar/campos-por-tipo";

type TipoSql = "tecidos" | "aviamentos" | "insumos";

// A migration MAIS NOVA que define o `_exportar_<tipo>_core` (CREATE OR REPLACE FUNCTION public._exportar_<tipo>_core): o `_core` de cada tipo nasceu em
// 20261212100000_exportar_por_tipo e o do TECIDO foi redefinido em 20261226110000_export_tecido_colunas (as 12 colunas de OC/estoque/CQ/compras) e em
// 20261231110000_exportar_tecido_por_mes (a chave `tipo`; `oc_pedido_m` segue no catálogo SQL mas oculta no TS) e em 20261231111000_exportar_tecido_por_pedido
// (a chave `oc_numero_pedido`, no fim) e em 20261231260000_exportar_tecido_entrada (as 5 colunas da Entrada da OC, no fim, depois dela).
// A escolha é SÓ por esse CREATE OR REPLACE (mesmo critério do anti-drift do produto em campos-export.test.ts): se uma migration mais nova escrever o
// `v_catalogo` de outro jeito, `vCatalogo` FALHA ALTO em vez de este teste ignorá-la em silêncio e comparar com uma migration velha.
// Candidata nova = regerar o `_core` sobre o vivo com timestamp maior; o teste passa a ler a nova sozinho. As `_down` ficam em supabase/rollback (fora daqui).
const cache = new Map<TipoSql, { arquivo: string; sql: string }>();
function migracaoMaisNova(tipo: TipoSql): { arquivo: string; sql: string } {
  const hit = cache.get(tipo);
  if (hit) return hit;
  const dir = resolve(__dirname, "../../supabase/migrations");
  const re = new RegExp(`CREATE OR REPLACE FUNCTION public\\._exportar_${tipo}_core\\b`);
  const candidatas = readdirSync(dir)
    // o `_core` por tipo nasceu na 20261212100000: nada anterior pode defini-lo (poupa ler as ~900 migrations)
    .filter((f) => f.endsWith(".sql") && f >= "20261212100000")
    .sort()
    .map((f) => ({ arquivo: f, sql: readFileSync(resolve(dir, f), "utf8") }))
    .filter(({ sql }) => re.test(sql));
  expect(candidatas.length, `nenhuma migration define _exportar_${tipo}_core`).toBeGreaterThan(0);
  const nova = candidatas[candidatas.length - 1];
  cache.set(tipo, nova);
  return nova;
}

/** Extrai o array literal do v_catalogo do _core daquele tipo, NA ORDEM (a partir do CREATE FUNCTION, nunca do comentario do cabecalho da migration). */
function vCatalogo(tipo: TipoSql): { arquivo: string; chaves: string[] } {
  const { arquivo, sql } = migracaoMaisNova(tipo);
  const i = sql.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\._exportar_${tipo}_core\\b`));
  // so o corpo DESTA funcao (ate a proxima CREATE OR REPLACE FUNCTION), para nao pegar o v_catalogo de outro tipo
  const resto = sql.slice(i + 1);
  const fim = resto.search(/CREATE OR REPLACE FUNCTION/);
  const corpo = sql.slice(i, fim < 0 ? sql.length : i + 1 + fim);
  const m = corpo.match(/v_catalogo\s+constant\s+text\[\]\s*:=\s*ARRAY\[([^\]]+)\]/);
  if (!m) throw new Error(`v_catalogo de ${tipo} nao encontrado em ${arquivo}`);
  // comentario SQL dentro do array injetaria chaves falsas no parse (o teste de integracao do banco tambem proibe `--` ali)
  if (/--/.test(m[1])) throw new Error(`v_catalogo de ${tipo} em ${arquivo} tem comentario (--) dentro do array: o anti-drift nao consegue ler`);
  const chaves = Array.from(m[1].matchAll(/'([a-z0-9_]+)'/g)).map((x) => x[1]);
  // cada elemento do array e uma chave entre aspas: o numero de virgulas+1 tem de bater com o que o regex achou (pega elemento fora do padrao)
  expect(chaves.length, `elementos do v_catalogo de ${tipo} em ${arquivo}`).toBe(m[1].split(",").filter((s) => s.trim() !== "").length);
  expect(chaves.length, `v_catalogo de ${tipo} vazio em ${arquivo}`).toBeGreaterThan(0);
  return { arquivo, chaves };
}

/** As 12 colunas de OC / estoque / CQ / compras do tecido (pedido do dono 09/dez): chave, rotulo e grupo exatos, na ordem do catalogo. */
const TECIDO_NOVAS: [string, string, string][] = [
  ["oc_pedido_m", "Pedido (m)", "OC"],
  ["oc_recebido_m", "Recebido (m)", "OC"],
  ["oc_a_receber_m", "A receber (m)", "OC"],
  ["est_fisico_m", "Estoque físico (m)", "Estoque"],
  ["est_previsto_m", "Estoque previsto (m)", "Estoque"],
  ["est_reservado_m", "Reservado (m)", "Estoque"],
  ["cq_ok_m", "CQ OK (m)", "CQ"],
  ["cq_pendente_m", "CQ pendente (m)", "CQ"],
  ["cq_alerta_m", "CQ alerta (m)", "CQ"],
  ["oc_qtd", "Nº de OCs", "Compras"],
  ["oc_cancelado_m", "Cancelado (m)", "Compras"],
  ["oc_ultima_entrega", "Última entrega", "Compras"],
];
/** A 30ª chave (migration 20261231111000, opção A do dono 14/dez): Nº do pedido, no FIM do catálogo, grupo "Compras". */
const TECIDO_PEDIDO: [string, string, string] = ["oc_numero_pedido", "Nº do pedido", "Compras"];
/** As chaves 31ª a 35ª (migration 20261231260000, frente "Entrada da OC Tecido", resposta B do dono): as 5 colunas da Entrada, no FIM do catálogo (depois do Nº do pedido), grupo "Compras". */
const TECIDO_ENTRADA: [string, string, string][] = [
  ["oc_entrada", "Entrada", "Compras"],
  ["oc_entrada_colecao", "Entrada · Coleção", "Compras"],
  ["oc_entrada_subcolecao", "Entrada · Subcoleção", "Compras"],
  ["oc_entrada_mes", "Entrada · Mês", "Compras"],
  ["oc_entrada_ano", "Entrada · Ano", "Compras"],
];

describe("catalogos de export por tipo", () => {
  it("TECIDO: chaves exatas (as 16 de antes + `tipo` + `tonalidade` + as 12 de OC/estoque/CQ/compras + `oc_numero_pedido` + as 5 da Entrada no fim, nessa ordem) e soVariante", () => {
    expect(CAMPOS_TECIDO.map((c) => c.key)).toEqual([
      "nome","unidade","composicao","rendimento","ncm","preco","preco_por_metro","largura","fornecedor","mes","ano",
      "categorias","subcategoria_tecido","tipo","cor_base","cor_apelido","tonalidade","codigo_variante",
      "oc_pedido_m","oc_recebido_m","oc_a_receber_m","est_fisico_m","est_previsto_m","est_reservado_m",
      "cq_ok_m","cq_pendente_m","cq_alerta_m","oc_qtd","oc_cancelado_m","oc_ultima_entrega","oc_numero_pedido",
      "oc_entrada","oc_entrada_colecao","oc_entrada_subcolecao","oc_entrada_mes","oc_entrada_ano",
    ]);
    expect(CAMPOS_TECIDO).toHaveLength(36);
    expect(CAMPOS_TECIDO.at(-1)!.key).toBe("oc_entrada_ano"); // no FIM (a 36ª): o mesmo lugar do v_catalogo
    expect(CAMPOS_TECIDO.at(-6)!.key).toBe("oc_numero_pedido"); // o Nº do pedido vem logo antes das 5 da Entrada
    expect(CAMPOS_TECIDO.map((c) => c.key).indexOf("tipo")).toBe(13); // logo depois de subcategoria_tecido (D2 do plano)
    // `oc_pedido_m` fica no catálogo (o servidor a aceita e o anti-drift compara todas as chaves) mas é OCULTA na tela: a única com `oculto`
    expect(CAMPOS_TECIDO.filter((c) => c.oculto).map((c) => c.key)).toEqual(["oc_pedido_m"]);
    // Estoque físico/previsto/reservado ficam FORA da Base plana ("3"); as demais de movimentação valem em todos os níveis.
    const ESTOQUE = new Set(["est_fisico_m", "est_previsto_m", "est_reservado_m"]);
    expect(CAMPOS_TECIDO.filter((c) => c.soVariante).map((c) => c.key)).toEqual(["cor_base","cor_apelido","tonalidade","codigo_variante"]);
    for (const [key] of [...TECIDO_NOVAS, TECIDO_PEDIDO, ...TECIDO_ENTRADA]) {
      const c = CAMPOS_TECIDO.find((x) => x.key === key)!;
      expect(c.soVariante, key).toBe(false);
      if (ESTOQUE.has(key)) expect(c.niveis, key).toEqual(["1", "2"]);
      else expect(c.niveis, key).toBeUndefined();
    }
  });
  it("TECIDO: rotulo e grupo (OC / Estoque / CQ / Compras) das 12 novas + Nº do pedido + as 5 da Entrada, exatos; as de antes + `tipo` + `tonalidade` ficam no grupo 'Cadastro'", () => {
    const novas = CAMPOS_TECIDO.slice(18);
    expect(novas.map((c) => [c.key, c.rotulo, c.grupo])).toEqual([...TECIDO_NOVAS, TECIDO_PEDIDO, ...TECIDO_ENTRADA]);
    expect(CAMPOS_TECIDO.filter((c) => c.grupo === "Compras").map((c) => c.key)).toEqual([
      "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega", "oc_numero_pedido", "oc_entrada", "oc_entrada_colecao", "oc_entrada_subcolecao", "oc_entrada_mes", "oc_entrada_ano",
    ]);
    for (const c of CAMPOS_TECIDO.slice(0, 18)) expect(c.grupo, c.key).toBe("Cadastro");
    const tipo = CAMPOS_TECIDO.find((c) => c.key === "tipo")!;
    expect([tipo.rotulo, tipo.soVariante, tipo.niveis, tipo.oculto]).toEqual(["Tipo", false, undefined, undefined]); // vale nos 2 níveis
    // rotulos unicos (a tela e o cabecalho do arquivo se leem por eles)
    const rotulos = CAMPOS_TECIDO.map((c) => c.rotulo);
    expect(new Set(rotulos).size).toBe(rotulos.length);
  });
  it("AVIAMENTO: 'nome' presente (vem de codigo_nome no SQL) e soVariante (com tonalidade)", () => {
    expect(CAMPOS_AVIAMENTO.map((c) => c.key)).toEqual([
      "nome","codigo","ncm","composicao","preco","categoria","subcategoria","material","fornecedor",
      "cor_base_cab","cor_apelido_cab","cor_base","cor_apelido","tonalidade","codigo_variante","preco_variante",
    ]);
    expect(CAMPOS_AVIAMENTO.filter((c) => c.soVariante).map((c) => c.key))
      .toEqual(["cor_base","cor_apelido","tonalidade","codigo_variante","preco_variante"]);
  });
  it("INSUMO: cor x tamanho (sem apelido)", () => {
    expect(CAMPOS_INSUMO.map((c) => c.key)).toEqual([
      "nome","unidade","tipo_insumo","formato_tamanho","preco","fornecedor","observacoes","cor","tamanho","preco_variante",
    ]);
    expect(CAMPOS_INSUMO.filter((c) => c.soVariante).map((c) => c.key)).toEqual(["cor","tamanho","preco_variante"]);
  });

  it("anti-drift TS<->SQL: as chaves do catalogo TS == v_catalogo do _core MAIS NOVO de cada tipo (mesmo conjunto, mesma ordem)", () => {
    const pares: [TipoSql, readonly { key: string }[]][] = [
      ["tecidos", CAMPOS_TECIDO], ["aviamentos", CAMPOS_AVIAMENTO], ["insumos", CAMPOS_INSUMO],
    ];
    for (const [tipo, cat] of pares) {
      const { arquivo, chaves } = vCatalogo(tipo);
      expect(cat.map((c) => c.key), `${tipo}: TS x ${arquivo}`).toEqual(chaves);
    }
  });

  it("anti-drift do TECIDO le a migration da Tonalidade (20261231830000) ou mais nova; 36 chaves (inclusive a `oc_pedido_m`, oculta no TS); sem repeticao; as 18 de cadastro primeiro; as 5 da Entrada por ultimo", () => {
    const { arquivo, chaves } = vCatalogo("tecidos");
    expect(arquivo >= "20261231830000_tonalidade_exportar_relatorio.sql", `migration mais nova lida: ${arquivo}`).toBe(true);
    expect(chaves).toHaveLength(36);
    expect(new Set(chaves).size).toBe(36);
    expect(chaves.slice(0, 18)).toEqual(CAMPOS_TECIDO.slice(0, 18).map((c) => c.key));
    expect(chaves[13]).toBe("tipo");
    expect(chaves[16]).toBe("tonalidade");
    expect(chaves.slice(18)).toEqual([...TECIDO_NOVAS, TECIDO_PEDIDO, ...TECIDO_ENTRADA].map(([k]) => k));
    expect(chaves.at(-1)).toBe("oc_entrada_ano");
    expect(chaves.at(-6)).toBe("oc_numero_pedido");
    // a oculta continua NO catalogo SQL (o servidor a aceita): o anti-drift acima compara todas as chaves, inclusive ela
    expect(chaves).toContain("oc_pedido_m");
  });

  it("AVIAMENTO le a migration da Tonalidade (20261231830000) e INSUMO segue na 20261212100000", () => {
    expect(migracaoMaisNova("aviamentos").arquivo).toBe("20261231830000_tonalidade_exportar_relatorio.sql");
    expect(migracaoMaisNova("insumos").arquivo).toBe("20261212100000_exportar_por_tipo.sql");
  });

  it("catalogoDoTipo('produto') reusa o catalogo do produto (intocado)", () => {
    expect(catalogoDoTipo("produto").some((c) => c.key === "subcategoria1")).toBe(true);
  });
});
