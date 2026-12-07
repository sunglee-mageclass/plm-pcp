import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  CAMPOS, CAMPOS_OPCIONAIS, infoCategoriaTecido, CAMPOS_PADRAO, CAMPO_BY_KEY, CONFIG_API, LAYOUT_KEYS, TEXTO_ALERTA_INTEGRAR, TEXTO_ALERTA_PAGINA_PLANO_GRATUITO,
  alertaPaginaPlanoGratuito, infoCusto, ordenarCampos, rotuloDaColuna, rotuloDoCampoTravado, validarConfigApi,
} from "@/lib/integracao/campos";
import { COLUNAS as COLUNAS_RASCUNHO } from "@/lib/integracao/rascunho";
import { modoCelula } from "@/lib/integracao/celula";
import { lerLista } from "@/lib/integracao/produtos";

const SQL1 = readFileSync("supabase/migrations/20261007100000_integracao_1_tabelas.sql", "utf8");
const SQL2 = readFileSync("supabase/migrations/20261007110000_integracao_2_retrato.sql", "utf8");
const SQL5 = readFileSync("supabase/migrations/20261007140000_integracao_5_salvar.sql", "utf8");

describe("integracao/campos — catálogo × SQL (anti-drift)", () => {
  // Release I3: as 18 primeiras = migration 1 (original); 19–21 vêm da I3b (`20261030110000_integracao_3_campos.sql`).
  // Frente tecido/aviamento (tecav, `20261220100000`): 22 subcategoria_tecido, 23 aviamentos. As chaves 19–23 ficam fixas
  // aqui no TS; o anti-drift integracao-campos-i3.test.ts compara TS × `_integracao_layout()` vivo (migration tecav).
  it("as 18 primeiras chaves na MESMA ordem do _integracao_layout() da migration 1; 19–23 = colecao, categoria_tecido, linha, subcategoria_tecido, aviamentos", () => {
    const arr = SQL1.match(/SELECT ARRAY\[([\s\S]*?)\]::text\[\]/)![1];
    const sql = [...arr.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(LAYOUT_KEYS.slice(0, 18)).toEqual(sql);
    expect(LAYOUT_KEYS.slice(18)).toEqual(["colecao", "categoria_tecido", "linha", "subcategoria_tecido", "aviamentos"]);
    expect(LAYOUT_KEYS).toHaveLength(23);
    // _integracao_padrao() = layout[1:17] || layout[19:22] (inclui subcategoria_tecido, MARCADA; NÃO inclui foto nem
    // aviamentos); _integracao_opcionais() = os 5 não obrigatórios.
    expect(CAMPOS_PADRAO).toEqual([...sql.slice(0, 17), "colecao", "categoria_tecido", "linha", "subcategoria_tecido"]);
    expect(CAMPOS_OPCIONAIS).toEqual(["colecao", "categoria_tecido", "linha", "subcategoria_tecido", "aviamentos"]);
  });
  it("os rótulos = _integracao_rotulos() da migration 2 + tecav (19–23 fixos no TS)", () => {
    const ini = SQL2.indexOf("FUNCTION public._integracao_rotulos()");
    expect(ini).toBeGreaterThan(-1);
    const bloco = SQL2.slice(ini, SQL2.indexOf("$function$;", ini));
    const pares = Object.fromEntries([...bloco.matchAll(/'([a-z_]+)', '([^']+)'/g)].map((m) => [m[1], m[2]]));
    for (const c of CAMPOS.slice(0, 18)) expect(pares[c.key], c.key).toBe(c.rotulo);
    // rótulos da I3b (19–21) + tecav (22–23); o texto vivo deles é conferido em integracao-campos-i3.test.ts.
    expect(CAMPOS.slice(18).map((c) => c.rotulo)).toEqual([
      "Coleção", "Categoria do Tecido Principal", "Linha", "Subcategoria do Tecido Principal", "Aviamentos (categoria/subcategoria)",
    ]);
  });
  // G-migration fix 5, item L2: garante que CampoDef.gate (TS) e o CASE de integracao_salvar (SQL, migration 5)
  // nunca driftem — cada CampoDef.coluna vira uma chave do CASE (v_k = jsonb_object_keys dos campos enviados no
  // save); o gate lido por coluna tem de bater com o gate SQL decide pra essa mesma chave.
  it("o gate por coluna = o CASE de integracao_salvar da migration 5 (nunca driftar)", () => {
    const ini = SQL5.indexOf("v_gate := CASE v_k");
    expect(ini).toBeGreaterThan(-1);
    const bloco = SQL5.slice(ini, SQL5.indexOf("END;", ini) + "END;".length);
    const whens = Object.fromEntries([...bloco.matchAll(/WHEN '([a-z_]+)' THEN '([a-z]+)'/g)].map((m) => [m[1], m[2]]));
    const elseGate = bloco.match(/ELSE '([a-z]+)' END;/)![1];
    for (const c of CAMPOS) {
      if (!c.coluna || !c.gate) continue;
      // Keywords (frente keywords por produto): coluna TRAVÁVEL mas não editável na aba Produtos — nunca é chave de `_itens` do
      // `integracao_salvar` (o gate `keywords` é do padrão da loja, lido de `p.gates.keywords`), então não está no CASE.
      if (c.coluna === "keywords") continue;
      const esperado = whens[c.coluna] ?? elseGate;
      expect(esperado, `${c.key} (coluna ${c.coluna})`).toBe(c.gate);
    }
  });
});

describe("integracao/campos — regras", () => {
  it("Foto fora do layout (P-83 A); cor/tamanho só variante; custo/cor/tamanho só leitura (P-80 A)", () => {
    expect(CAMPO_BY_KEY.get("foto")!.layout).toBe(false);
    expect(CAMPOS.filter((c) => c.soVariante).map((c) => c.key)).toEqual(["cor_base", "cor_apelido", "tamanho"]);
    expect(CAMPOS.filter((c) => c.tipo === "somente_leitura").map((c) => c.key)).toEqual(["preco_custo", "cor_base", "cor_apelido", "tamanho", "colecao", "categoria_tecido", "linha", "subcategoria_tecido", "aviamentos"]);
    // Release I3: os 3 informativos não são layout, vêm marcados por padrão, não são obrigatórios e não têm coluna/gate.
    for (const k of ["colecao", "categoria_tecido", "linha"] as const) {
      const c = CAMPO_BY_KEY.get(k)!;
      expect([c.layout, c.padrao, c.obrigatorio, c.coluna, c.gate]).toEqual([false, true, false, null, null]);
    }
    // tecav: subcategoria_tecido ESTÁ no layout, vem MARCADA no padrão, opcional, só leitura, sem coluna/gate.
    expect((({ layout, padrao, obrigatorio, coluna, gate }) => [layout, padrao, obrigatorio, coluna, gate])(CAMPO_BY_KEY.get("subcategoria_tecido")!))
      .toEqual([true, true, false, null, null]);
    // tecav: aviamentos ESTÁ no layout mas DESMARCADA no padrão, opcional, só leitura, sem coluna/gate (array à parte no produto).
    expect((({ layout, padrao, obrigatorio, coluna, gate }) => [layout, padrao, obrigatorio, coluna, gate])(CAMPO_BY_KEY.get("aviamentos")!))
      .toEqual([true, false, false, null, null]);
    expect(CAMPO_BY_KEY.get("foto")!.padrao).toBe(false);
    expect(CAMPO_BY_KEY.get("metatag")!.coluna).toBe("descricao_produto"); // Metatag = Descrição
    // Keywords por produto (task 5): travável (coluna `keywords`), mas NÃO é coluna editável da aba Produtos (R4) — fora do rascunho.
    expect(CAMPO_BY_KEY.get("keywords")!.coluna).toBe("keywords");
    expect(rotuloDaColuna("keywords")).toBe("Keywords");
    expect(COLUNAS_RASCUNHO as readonly string[]).not.toContain("keywords");
  });
  it("infoCategoriaTecido: texto por origem (interno = Tecido 1; revenda/importado = card do produto)", () => {
    expect(infoCategoriaTecido("interno")).toMatch(/Tecido 1/);
    expect(infoCategoriaTecido("revenda")).toMatch(/Produto Acabado/);
    expect(infoCategoriaTecido("importado")).toMatch(/Produto Importado/);
    expect(infoCategoriaTecido("revenda")).toMatch(/Material do aviamento/);
  });
  it("ordenarCampos: ordem fixa, descarta desconhecidos", () => {
    expect(ordenarCampos(["foto", "xyz", "nome", "ncm"])).toEqual(["nome", "ncm", "foto"]);
  });
  it("rótulo do campo travado (mensagem do banco)", () => {
    expect(rotuloDoCampoTravado("peso")).toBe("Peso");
    expect(rotuloDoCampoTravado("tamanho_tipo")).toBe("Tamanho em");
    expect(rotuloDoCampoTravado("sku")).toBe("SKUs");
    expect(rotuloDoCampoTravado("variantes")).toBe("cores/variantes");
  });
  it("info do custo por origem", () => {
    expect(infoCusto("interno")).toBe("Só leitura — soma da ficha: tecido + aviamentos + insumos + mão de obra.");
    expect(infoCusto("revenda")).toBe("Só leitura — revenda: valor da OC (bruto − desconto) + insumos.");
  });
  it("configurações da API: faixa = erro; fora do recomendado = alerta (não erro)", () => {
    expect(CONFIG_API.limite_por_minuto).toMatchObject({ recomendado: 60, min: 1, max: 600 });
    expect(CONFIG_API.max_por_pagina).toMatchObject({ recomendado: 50, min: 1, max: 500 }); // P-89 A: faixa do banco segue 1–500
    const a = validarConfigApi({ limite_por_minuto: 300, max_por_pagina: 200, validade_foto_dias: 7, bloqueio_tentativas: 150 });
    expect(a.erros.bloqueio_tentativas).toBe("Bloqueio de IP: 150 está fora da faixa permitida (3–100). Corrija para salvar.");
    // (fora da faixa é ERRO, não "fora do recomendado" — corrigido o esperado do plano b0c22294)
    expect(a.foraRecomendado).toEqual(["limite_por_minuto", "max_por_pagina"]);
    expect(validarConfigApi({ limite_por_minuto: 60, max_por_pagina: 50, validade_foto_dias: 7, bloqueio_tentativas: 10 }))
      .toEqual({ erros: {}, foraRecomendado: [] });
  });
  it("P-89 A: acima de 100 por página, alerta do plano gratuito (além do 'fora do recomendado')", () => {
    expect(alertaPaginaPlanoGratuito(100)).toBeNull();
    expect(alertaPaginaPlanoGratuito(101)).toBe(TEXTO_ALERTA_PAGINA_PLANO_GRATUITO);
    expect(TEXTO_ALERTA_PAGINA_PLANO_GRATUITO).toBe(
      "Acima de 100 pode passar do limite de processamento do plano gratuito do Cloudflare (10 ms por consulta). Só use com o plano pago (Workers Paid).");
  });
  it("texto do alerta do dono, verbatim", () => {
    expect(TEXTO_ALERTA_INTEGRAR).toBe("Você tem certeza? Se estiver errado, você poderá ser demitido");
  });
});

// G-migration fix 5 (decisão do dono 27/set 15h4x): "Descrição" (= Metatag) só edita quem tem o Planejamento,
// igual ao card — deixou de ser 'compartilhado' (Planejamento OU Desenvolvimento antes da Explosão).
describe("integracao/campos — Descrição só edita com Planejamento (G-migration fix 5)", () => {
  const g = (ok: boolean, motivo: string | null = null) => ({ ok, motivo });
  const produto = (planOk: boolean) => lerLista({
    campos: [], produtos: [{
      modelo_id: "m1", origem: "interno", estado: "nao_integravel", rev: 1,
      raw: { nome: "X", tamanho_tipo: "letra" },
      // 'compartilhado' fica sempre ABERTO (simula Dev sem Planejamento, que ainda cobre 'compartilhado' por
      // estar antes da Explosão) — se a célula ainda olhasse 'compartilhado' por engano, o teste passaria
      // mesmo com o bug: por isso a diferença entre os dois casos está SÓ em 'planejamento'.
      gates: { compartilhado: g(true), planejamento: g(planOk, planOk ? null : "Precisa da permissão de editar o Planejamento."),
        preco: g(true), ref: g(true), sku: g(true), keywords: g(true) },
    }],
  }).produtos[0];
  it("descricao/metatag: sem Planejamento (só Desenvolvimento) fica só leitura, mesmo com 'compartilhado' aberto", () => {
    const p = produto(false);
    expect(modoCelula(CAMPO_BY_KEY.get("descricao")!, p, false)).toEqual({ tipo: "leitura", motivo: "Precisa da permissão de editar o Planejamento.", travado: false });
    // metatag é sempre leitura por ser espelho (P-80 A) — mas o MOTIVO (quando travado) tem de vir do MESMO gate.
    expect(CAMPO_BY_KEY.get("metatag")!.gate).toBe("planejamento");
  });
  it("descricao: com Planejamento, edita", () => {
    const p = produto(true);
    expect(modoCelula(CAMPO_BY_KEY.get("descricao")!, p, false)).toEqual({ tipo: "editar" });
  });
});
