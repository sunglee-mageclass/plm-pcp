import { describe, it, expect } from "vitest";
import { hasDb, ehBancoLocal, withTx, comoUsuario, um, TENANT_TESTE } from "./db";
// R13 (OC com varios produtos): a OC e montada/salva/recebida pelo contrato novo (`salvar_oc_p_acabado_itens` /
// `receber_item_oc_p_acabado`); o produto da OC mora no ITEM (`ocs_p_acabado_itens`), nao mais no ponteiro do cabecalho.
import { ocPaSalvar, ocPaReceber } from "./oc-itens-helpers";
import { aplicarAoModeloAposentado } from "./e2-grade-helpers"; // E2 T5 (999750): pino "ANTES ou DEPOIS" do nucleo do Aplicar ao modelo

describe.skipIf(!hasDb || !ehBancoLocal())("Produto Acabado — códigos automáticos", () => {
  it("REF não-acessório = 2G+1C+2S + nº de dígitos da loja (8 por padrão); acessório = 2G+3CAT; nº OC usa ACE p/ grupo Acessórios", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Feminino PATest') returning id`);
      const ga = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Acessórios PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido PATest') returning id`);
      const catB = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Bolsa PATest') returning id`);
      const s1 = await um<any>(c, `insert into subcategorias1_produto (tenant_id, nome, categoria_id) values ('${TENANT_TESTE}','Estampado PATest','${cat.id}') returning id`);
      const p1 = await um<any>(c, `insert into produtos_acabados (tenant_id, nome, grupo_id, categoria_id, subcategoria1_id)
        values ('${TENANT_TESTE}','Vestido X','${g.id}','${cat.id}','${s1.id}') returning ref`);
      // T1 (backend, 05/out): o nº tem os dígitos da config da loja (`_ref_num_digitos`, padrão 8 — invariante 11: contador único por loja a
      // partir de 10000000, "Começar em" da loja) e NÃO mais 7 (formato de ago/2026, antes do contador único de 8 dígitos). Lê da própria loja.
      const nd = (await um<any>(c, `select public._ref_num_digitos('${TENANT_TESTE}'::uuid) as n`)).n as number;
      expect(nd).toBe(8); // piso fixo do padrão (invariante 11): a Loja Teste não tem `num_digitos` em ref_config; pega regressão 8 → 7
      expect(p1.ref).toMatch(new RegExp(`^FEVES\\d{${nd}}$`));
      const p2 = await um<any>(c, `insert into produtos_acabados (tenant_id, nome, grupo_id, categoria_id)
        values ('${TENANT_TESTE}','Bolsa Y','${ga.id}','${catB.id}') returning ref`);
      expect(p2.ref).toMatch(new RegExp(`^ACBOL\\d{${nd}}$`));
      const emp = await um<any>(c, `insert into empresas (tenant_id, nome_fantasia, tipo) values ('${TENANT_TESTE}','Bella Couros PATest','material') returning id`);
      const oc = await um<any>(c, `insert into ocs_p_acabado (tenant_id, nome_produto, grupo_id, categoria_id, empresa_id)
        values ('${TENANT_TESTE}','Bolsa Y','${ga.id}','${catB.id}','${emp.id}') returning numero`);
      expect(oc.numero).toMatch(/^BELACE-\d{5}$/);
    });
  });
  it("vínculo único: 2ª OC no mesmo produto dá P0001 (guarda por ITEM, R13)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem2 PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Calça PATest') returning id`);
      const p = await um<any>(c, `insert into produtos_acabados (tenant_id, nome, grupo_id, categoria_id) values ('${TENANT_TESTE}','P','${g.id}','${cat.id}') returning id`);
      await ocPaSalvar(c, null, { nome_produto: "P", produto_acabado_id: p.id }, {});
      await expect(ocPaSalvar(c, null, { nome_produto: "P", produto_acabado_id: p.id }, {})).rejects.toThrow(/vinculada/);
    });
  });
});

describe.skipIf(!hasDb || !ehBancoLocal())("Produto Acabado — RPCs de escrita (Task 2)", () => {
  it("_split_maior_resto: Σ ≡ total, maior resto com desempate por chave", async () => {
    await withTx(async (c) => {
      const r1 = await um<any>(c, `select _split_maior_resto(100, '{"38":1,"40":1,"42":1}'::jsonb) as g`);
      expect(r1.g).toEqual({ "38": 34, "40": 33, "42": 33 });
      const r2 = await um<any>(c, `select _split_maior_resto(100, '{"a":1,"b":1,"c":1}'::jsonb) as g`);
      const soma2 = Object.values(r2.g as Record<string, number>).reduce((a, b) => a + b, 0);
      expect(soma2).toBe(100);
      const r3 = await um<any>(c, `select _split_maior_resto(198, '{"P":3,"B":2,"A":1}'::jsonb) as g`);
      expect(r3.g).toEqual({ P: 99, B: 66, A: 33 });
    });
  });

  it("_split_maior_resto: pesos todos 0 (degenerado) SEM perder Σ=total — split igualitário (fix round 1)", async () => {
    await withTx(async (c) => {
      const r1 = await um<any>(c, `select _split_maior_resto(10, '{"38":0,"40":0,"42":0}'::jsonb) as g`);
      expect(r1.g).toEqual({ "38": 4, "40": 3, "42": 3 });
      const soma1 = Object.values(r1.g as Record<string, number>).reduce((a, b) => a + b, 0);
      expect(soma1).toBe(10);
      // pesos negativos também caem no ramo degenerado (Σ dos positivos = 0)
      const r2 = await um<any>(c, `select _split_maior_resto(10, '{"a":-1,"b":-2,"c":0}'::jsonb) as g`);
      const soma2 = Object.values(r2.g as Record<string, number>).reduce((a, b) => a + b, 0);
      expect(soma2).toBe(10);
      // chave com peso 0 ENTRE pesos positivos continua recebendo 0 (comportamento preservado)
      const r3 = await um<any>(c, `select _split_maior_resto(100, '{"38":1,"40":1,"42":0}'::jsonb) as g`);
      expect(r3.g).toEqual({ "38": 50, "40": 50, "42": 0 });
    });
  });

  it("salvar_produto_acabado sem grupo/categoria no create rejeita (P0001, pendência da Task 1)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await expect(
        c.query(`select salvar_produto_acabado(null, '{"nome":"Sem grupo PATest"}'::jsonb, '[]'::jsonb)`),
      ).rejects.toThrow(/Informe grupo e categoria/);
    });
  });

  it("salvar_produto_acabado: Σ variantes ≠ total rejeita (P0001)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem T2a PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido T2a PATest') returning id`);
      const dados = { nome: "Vestido T2a", grupo_id: g.id, categoria_id: cat.id, qtd_total: 100 };
      const variantes = [{ ordem: 0, peso: 3, qtd: 50 }]; // soma 50 ≠ 100
      await expect(
        c.query(`select salvar_produto_acabado(null, $1::jsonb, $2::jsonb)`, [JSON.stringify(dados), JSON.stringify(variantes)]),
      ).rejects.toThrow(/A soma das variantes/);
    });
  });

  it("salvar_produto_acabado redistribuir=true: 100 em 3 cores peso 3:1:1 → 60/20/20", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem T2b PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido T2b PATest') returning id`);
      const dados = { nome: "Vestido T2b", grupo_id: g.id, categoria_id: cat.id, qtd_total: 100, redistribuir: "true" };
      const variantes = [
        { ordem: 0, peso: 3, qtd: 0 },
        { ordem: 1, peso: 1, qtd: 0 },
        { ordem: 2, peso: 1, qtd: 0 },
      ];
      const p = await um<any>(c, `select salvar_produto_acabado(null, $1::jsonb, $2::jsonb) as id`, [
        JSON.stringify(dados),
        JSON.stringify(variantes),
      ]);
      const rows = await c.query(`select ordem, qtd from produto_acabado_variantes where produto_acabado_id = $1 order by ordem`, [p.id]);
      expect(rows.rows.map((r: any) => Number(r.qtd))).toEqual([60, 20, 20]);
    });
  });

  it("salvar_produto_acabado redistribuir=true com pesos 0: Σ qtd = qtd_total (fix round 1 — não pode colapsar)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem T2b2 PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido T2b2 PATest') returning id`);
      const dados = { nome: "Vestido T2b2", grupo_id: g.id, categoria_id: cat.id, qtd_total: 100, redistribuir: "true" };
      const variantes = [
        { ordem: 0, peso: 0, qtd: 0 },
        { ordem: 1, peso: 0, qtd: 0 },
        { ordem: 2, peso: 0, qtd: 0 },
      ];
      const p = await um<any>(c, `select salvar_produto_acabado(null, $1::jsonb, $2::jsonb) as id`, [
        JSON.stringify(dados),
        JSON.stringify(variantes),
      ]);
      const rows = await c.query(`select qtd from produto_acabado_variantes where produto_acabado_id = $1 order by ordem`, [p.id]);
      const soma = rows.rows.reduce((a: number, r: any) => a + Number(r.qtd), 0);
      expect(soma).toBe(100);
    });
  });

  it("criar_card_produto_acabado: cria modelo espelho (origem revenda, ref copiada) + modelo_grades com Σ = qtd da cor; 2ª chamada é P0001", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem T2c PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido T2c PATest') returning id`);
      const dados = {
        nome: "Vestido T2c",
        grupo_id: g.id,
        categoria_id: cat.id,
        qtd_total: 100,
        grade_proporcao: { "38": 1, "40": 1, "42": 1 },
      };
      const variantes = [
        { ordem: 0, peso: 3, qtd: 60 },
        { ordem: 1, peso: 1, qtd: 20 },
        { ordem: 2, peso: 1, qtd: 20 },
      ];
      const prod = await um<any>(c, `select salvar_produto_acabado(null, $1::jsonb, $2::jsonb) as id`, [
        JSON.stringify(dados),
        JSON.stringify(variantes),
      ]);
      const produtoRef = await um<any>(c, `select ref from produtos_acabados where id = $1`, [prod.id]);

      const modelo = await um<any>(c, `select criar_card_produto_acabado($1) as id`, [prod.id]);
      const m = await um<any>(c, `select nome, origem, ref, categoria_principal_id from modelos where id = $1`, [modelo.id]);
      expect(m.origem).toBe("revenda");
      expect(m.ref).toBe(produtoRef.ref);
      expect(m.categoria_principal_id).toBe(cat.id);

      const grades = await c.query(`select variante_numero, grade_total from modelo_grades where modelo_id = $1 order by variante_numero`, [modelo.id]);
      expect(grades.rows.map((r: any) => Number(r.grade_total))).toEqual([60, 20, 20]);

      const vinculo = await um<any>(c, `select modelo_id from produtos_acabados where id = $1`, [prod.id]);
      expect(vinculo.modelo_id).toBe(modelo.id);

      await expect(c.query(`select criar_card_produto_acabado($1)`, [prod.id])).rejects.toThrow(/já tem card/);
    });
  });

  it("criar_card_produto_acabado (grupo Acessórios): modelo_grades grade única {UN: qtd}", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Acessórios T2d PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Bolsa T2d PATest') returning id`);
      const dados = { nome: "Bolsa T2d", grupo_id: g.id, categoria_id: cat.id, qtd_total: 10 };
      const variantes = [{ ordem: 0, peso: 1, qtd: 10 }];
      const prod = await um<any>(c, `select salvar_produto_acabado(null, $1::jsonb, $2::jsonb) as id`, [
        JSON.stringify(dados),
        JSON.stringify(variantes),
      ]);
      const modelo = await um<any>(c, `select criar_card_produto_acabado($1) as id`, [prod.id]);
      const grade = await um<any>(c, `select grades, grade_total from modelo_grades where modelo_id = $1`, [modelo.id]);
      expect(grade.grades).toEqual({ UN: 10 });
      expect(Number(grade.grade_total)).toBe(10);
    });
  });

  it("criar_card_produto_acabado com grade_proporcao toda 0: grade_total = qtd da variante, não some (fix round 1)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem T2d2 PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido T2d2 PATest') returning id`);
      const dados = {
        nome: "Vestido T2d2",
        grupo_id: g.id,
        categoria_id: cat.id,
        qtd_total: 50,
        grade_proporcao: { "38": 0, "40": 0, "42": 0 },
      };
      const variantes = [{ ordem: 0, peso: 1, qtd: 50 }];
      const prod = await um<any>(c, `select salvar_produto_acabado(null, $1::jsonb, $2::jsonb) as id`, [
        JSON.stringify(dados),
        JSON.stringify(variantes),
      ]);
      const modelo = await um<any>(c, `select criar_card_produto_acabado($1) as id`, [prod.id]);
      const grade = await um<any>(c, `select grades, grade_total from modelo_grades where modelo_id = $1`, [modelo.id]);
      expect(Number(grade.grade_total)).toBe(50);
      const soma = Object.values(grade.grades as Record<string, number>).reduce((a, b) => a + Number(b), 0);
      expect(soma).toBe(50);
    });
  });

  it("aplicar_produto_ao_modelo: com a 999750 (aposentado) recusa P0001 e o espelho automatico leva a grade; sem ela (texto antigo) sem espelho é P0001 e com espelho re-empurra modelo_grades", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const aposentado = await aplicarAoModeloAposentado(c); // ANTES ou DEPOIS da 999750
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem T2e PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido T2e PATest') returning id`);
      const dados = { nome: "Vestido T2e", grupo_id: g.id, categoria_id: cat.id, qtd_total: 0, grade_proporcao: { UN: 1 } };
      const prod = await um<any>(c, `select salvar_produto_acabado(null, $1::jsonb, '[]'::jsonb) as id`, [JSON.stringify(dados)]);

      await c.query("SAVEPOINT sp_sem_espelho");
      await expect(c.query(`select aplicar_produto_ao_modelo($1)`, [prod.id])).rejects.toThrow(aposentado ? /aplicar_ao_modelo_aposentado/ : /não tem card/);
      await c.query("ROLLBACK TO SAVEPOINT sp_sem_espelho");

      const modelo = await um<any>(c, `select criar_card_produto_acabado($1) as id`, [prod.id]);

      // muda a qtd_total/variantes do produto e reaplica
      const dados2 = { nome: "Vestido T2e", grupo_id: g.id, categoria_id: cat.id, qtd_total: 30, grade_proporcao: { "U": 1 } };
      const variantes2 = [{ ordem: 0, peso: 1, qtd: 30 }];
      await c.query(`select salvar_produto_acabado($1, $2::jsonb, $3::jsonb)`, [prod.id, JSON.stringify(dados2), JSON.stringify(variantes2)]);
      if (aposentado) {
        // 999750: o botao antigo so recusa; quem leva a grade do produto ao card e o espelho automatico do proprio Salvar do produto (999720)
        await c.query("SAVEPOINT sp_aposentado");
        await expect(c.query(`select aplicar_produto_ao_modelo($1)`, [prod.id])).rejects.toThrow(/aplicar_ao_modelo_aposentado/);
        await c.query("ROLLBACK TO SAVEPOINT sp_aposentado");
      } else {
        await c.query(`select aplicar_produto_ao_modelo($1)`, [prod.id]);
      }

      const grade = await um<any>(c, `select grade_total from modelo_grades where modelo_id = $1 and variante_numero = 0`, [modelo.id]);
      expect(Number(grade.grade_total)).toBe(30);
    });
  });

  it("vincular_oc_p_acabado: liga OC avulsa a produto; 2ª OC no mesmo produto falha", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem T2f PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido T2f PATest') returning id`);
      const dados = { nome: "Vestido T2f", grupo_id: g.id, categoria_id: cat.id };
      const prod = await um<any>(c, `select salvar_produto_acabado(null, $1::jsonb, '[]'::jsonb) as id`, [JSON.stringify(dados)]);

      const oc1 = await ocPaSalvar(c, null, { nome_produto: "OC1 PATest" }, {});
      const oc2 = await ocPaSalvar(c, null, { nome_produto: "OC2 PATest" }, {});

      // R13: o produto vinculado e o do ITEM (o ponteiro do cabecalho e legado e fica NULL)
      await c.query(`select vincular_oc_p_acabado($1, $2)`, [oc1, prod.id]);
      const check = await um<any>(c, `select produto_acabado_id from ocs_p_acabado_itens where oc_id = $1`, [oc1]);
      expect(check.produto_acabado_id).toBe(prod.id);
      const cab = await um<any>(c, `select produto_acabado_id from ocs_p_acabado where id = $1`, [oc1]);
      expect(cab.produto_acabado_id).toBeNull();

      await c.query("SAVEPOINT sp_vinculo_duplo");
      await expect(c.query(`select vincular_oc_p_acabado($1, $2)`, [oc2, prod.id])).rejects.toThrow(/vinculada/);
      await c.query("ROLLBACK TO SAVEPOINT sp_vinculo_duplo");

      // desvincular (NULL) funciona (OC de 1 item)
      await c.query(`select vincular_oc_p_acabado($1, null)`, [oc1]);
      const check2 = await um<any>(c, `select produto_acabado_id from ocs_p_acabado_itens where oc_id = $1`, [oc1]);
      expect(check2.produto_acabado_id).toBeNull();
    });
  });

  it("salvar_oc_p_acabado_itens deriva bruto/total-com-desconto/unit-real (198×99−20% → 19.602/15.681,60/79,20)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const dados = { nome_produto: "OC T2g PATest", qtd_total: 198, valor_unitario: 99, desconto_pct: 20 };
      const grade = { "0": { UN: { pedida: 198 } } };
      const ocId = await ocPaSalvar(c, null, dados, grade);
      // R13: bruto/total-com-desconto/unit-real sao derivados POR ITEM; o cabecalho guarda os totais (Σ dos itens)
      const row = await um<any>(
        c,
        `select valor_bruto, valor_total_desconto, valor_unitario_real from ocs_p_acabado_itens where oc_id = $1`,
        [ocId],
      );
      expect(Number(row.valor_bruto)).toBe(19602);
      expect(Number(row.valor_total_desconto)).toBe(15681.6);
      expect(Number(row.valor_unitario_real)).toBe(79.2);
      const cab = await um<any>(c, `select valor_bruto, valor_total_desconto from ocs_p_acabado where id = $1`, [ocId]);
      expect(Number(cab.valor_bruto)).toBe(19602);
      expect(Number(cab.valor_total_desconto)).toBe(15681.6);
    });
  });

  it("salvar_oc_p_acabado_itens: célula negativa e Σ pedida ≠ qtd_total do item rejeitam (P0001)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      // R13: a validacao de grade roda ao SALVAR o item existente (estado completo por id) — cria um item valido e edita.
      const ocId = await ocPaSalvar(c, null, { nome_produto: "OC grade PATest", qtd_total: 10 }, { "0": { P: { pedida: 10 } } });
      await c.query("SAVEPOINT sp_neg");
      await expect(ocPaSalvar(c, ocId, { qtd_total: 10 }, { "0": { P: { pedida: -5 } } })).rejects.toThrow(/negativas/);
      await c.query("ROLLBACK TO SAVEPOINT sp_neg");
      await expect(ocPaSalvar(c, ocId, { qtd_total: 100 }, { "0": { P: { pedida: 40 } } })).rejects.toThrow(/A soma da grade pedida/);
    });
  });
});

// custo_unitario_modelos, ramo revenda (Task 4): modelo origem='revenda' COM produto
// vinculado lê a cadeia de valores do produto/OC em vez do caminho CAD/cad_conf normal.
describe.skipIf(!hasDb || !ehBancoLocal())("custo_unitario_modelos — ramo revenda (Task 4)", () => {
  it("modelo revenda + OC recebida → previsto/real batem com a cadeia de valores + insumos; sem OC recebida real=null", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem T4 PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido T4 PATest') returning id`);

      const dadosProduto = {
        nome: "Vestido T4",
        grupo_id: g.id,
        categoria_id: cat.id,
        qtd_total: 198,
        valor_unitario: 99,
        desconto_pct: 20,
        grade_proporcao: { UN: 1 },
      };
      const variantes = [{ ordem: 0, peso: 1, qtd: 198 }];
      const prod = await um<any>(c, `select salvar_produto_acabado(null, $1::jsonb, $2::jsonb) as id`, [
        JSON.stringify(dadosProduto),
        JSON.stringify(variantes),
      ]);

      const modelo = await um<any>(c, `select criar_card_produto_acabado($1) as id`, [prod.id]);

      // insumos_por_peça = Σ custo_previsto = 1,5 (R16, preço M1: custo_previsto da linha JÁ é preço × consumo × (1+perda);
      // antes a fonte única multiplicava o consumo de novo: 2 × 1,5 = 3)
      await c.query(
        `insert into modelo_etiquetas (tenant_id, modelo_id, consumo, custo_previsto) values ('${TENANT_TESTE}', $1, 2, 1.5)`,
        [modelo.id],
      );

      const custoDe = async () =>
        (await um<any>(c, `select custo_unitario_modelos(array[$1::uuid]) -> $1::text as v`, [modelo.id])).v;

      // Antes de existir OC vinculada: previsto já reflete o produto (79,20 + 1,5 insumos); sem OC, real=null/não-confirmado
      const antes = await custoDe();
      expect(Number(antes.previsto)).toBeCloseTo(80.7, 2);
      expect(antes.real).toBeNull();
      expect(antes.confirmado).toBe(false);

      const ocId = await ocPaSalvar(
        c,
        null,
        { nome_produto: "OC T4 PATest", produto_acabado_id: prod.id, qtd_total: 198, valor_unitario: 99, desconto_pct: 20 },
        { "0": { UN: { pedida: 198 } } },
      );

      // OC vinculada mas ainda 'encomendado' (não recebida): real continua null, previsto igual
      const encomendado = await custoDe();
      expect(Number(encomendado.previsto)).toBeCloseTo(80.7, 2);
      expect(encomendado.real).toBeNull();
      expect(encomendado.confirmado).toBe(false);

      await ocPaReceber(
        c,
        ocId,
        { data_entrega: new Date().toISOString().slice(0, 10), nota_fiscal: "NF-T4" },
        { "0": { UN: { pedida: 198, recebida: 198, defeito: 0 } } },
      );

      // Recebida (status='recebido'): real = valor_unitario_real (79,20) + insumos (1,5) = 80,70; confirmado=true
      const depois = await custoDe();
      expect(Number(depois.previsto)).toBeCloseTo(80.7, 2);
      expect(Number(depois.real)).toBeCloseTo(80.7, 2);
      expect(depois.confirmado).toBe(true);
    });
  });
});

// Item 3 do refino (ago/2026) — markups digitáveis: custo (valor_unitario×(1−desconto/100)
// + insumos) × markup_atacado = preço atacado; custo × markup_varejo = preço venda (varejo INDEPENDENTE do atacado desde set/2026).
// `_salvar_produto_acabado_core` persiste os 2 markups e recomputa `modelos.preco_atacado`/
// `preco_venda` do espelho a cada save; `salvar_markups_produto_acabado` é a RPC pequena
// usada pelo card revenda do Planejamento (grava só os 2 markups, sem tocar no resto).
describe.skipIf(!hasDb || !ehBancoLocal())("Produto Acabado — markups digitáveis → preço derivado (item 3 do refino)", () => {
  it("salvar_produto_acabado com markup_atacado/markup_varejo recomputa e persiste preco_atacado/preco_venda do espelho", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem MK PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido MK PATest') returning id`);
      const dados = {
        nome: "Vestido MK", grupo_id: g.id, categoria_id: cat.id,
        qtd_total: 100, valor_unitario: 50, desconto_pct: 10, grade_proporcao: { UN: 1 },
      };
      const variantes = [{ ordem: 0, peso: 1, qtd: 100 }];
      const prod = await um<any>(c, `select salvar_produto_acabado(null, $1::jsonb, $2::jsonb) as id`, [
        JSON.stringify(dados), JSON.stringify(variantes),
      ]);
      const modelo = await um<any>(c, `select criar_card_produto_acabado($1) as id`, [prod.id]);

      // insumos_por_peça = Σ custo_previsto = 1,5 (L8, preço M1: a linha JÁ é preço × consumo × (1+perda) — antes 2 × 1,5 = 3;
      // mesma base do ramo revenda do custo_unitario_modelos, R16)
      await c.query(
        `insert into modelo_etiquetas (tenant_id, modelo_id, consumo, custo_previsto) values ('${TENANT_TESTE}', $1, 2, 1.5)`,
        [modelo.id],
      );

      const dados2 = { ...dados, markup_atacado: 2.2, markup_varejo: 1.5 };
      await c.query(`select salvar_produto_acabado($1, $2::jsonb, $3::jsonb)`, [prod.id, JSON.stringify(dados2), JSON.stringify(variantes)]);

      // custo = 50×(1−10%) + 1,5 = 46,5; atacado = 46,5×2.2 = 102,30; varejo = 46,5×1.5 = 69,75 (INDEPENDENTE do atacado
      // desde set/2026 — o 158,40 encadeado era a regra velha; L8 conserta junto o insumo)
      const m = await um<any>(c, `select preco_atacado, preco_venda from modelos where id = $1`, [modelo.id]);
      expect(Number(m.preco_atacado)).toBeCloseTo(102.3, 2);
      expect(Number(m.preco_venda)).toBeCloseTo(69.75, 2);

      const p = await um<any>(c, `select markup_atacado, markup_varejo from produtos_acabados where id = $1`, [prod.id]);
      expect(Number(p.markup_atacado)).toBe(2.2);
      expect(Number(p.markup_varejo)).toBe(1.5);
    });
  });

  it("sem markups (null) → o preço do canal vem do preço FIXO; sem markup NEM fixo o preço fica NULL (não mantém valor antigo)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      // T1 (backend, 05/out): o teste antigo gravava `modelos.preco_atacado/preco_venda` direto (77/99) e esperava que o save sem markups os
      // PRESERVASSE. Duas regras vivas mudaram isso: (1) B1b (seg S1, CLAUDE.md "B1b"): `preco_venda` de comprado só muda pela GUC
      // `app.preco_comprado_sistema` (PATCH direto = 42501 `preco_comprado_derivado:`) — o preço "manual" do comprado é o preço FIXO do
      // produto (`preco_atacado_fixo`/`preco_varejo_fixo`, RPC `salvar_precos_fixo_produto_acabado`); (2) `_pa_recomputar_precos_modelo`: fixo
      // manda; senão markup; "senão NULL — NÃO manter o valor antigo, que vira lixo exibido como 'fixado' que o usuário nunca digitou".
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem MK2 PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido MK2 PATest') returning id`);
      const dados = { nome: "Vestido MK2", grupo_id: g.id, categoria_id: cat.id, qtd_total: 10, valor_unitario: 20, grade_proporcao: { UN: 1 } };
      const variantes = [{ ordem: 0, peso: 1, qtd: 10 }];
      const prod = await um<any>(c, `select salvar_produto_acabado(null, $1::jsonb, $2::jsonb) as id`, [JSON.stringify(dados), JSON.stringify(variantes)]);
      const modelo = await um<any>(c, `select criar_card_produto_acabado($1) as id`, [prod.id]);

      // preço manual = preço FIXO do produto (a via oficial); o espelho o recebe
      await c.query(`select salvar_precos_fixo_produto_acabado($1, true, 77, true, 99)`, [prod.id]);
      const fixo = await um<any>(c, `select preco_atacado, preco_venda from modelos where id = $1`, [modelo.id]);
      expect(Number(fixo.preco_atacado)).toBe(77);
      expect(Number(fixo.preco_venda)).toBe(99);

      // save SEM markups (null) não toca no fixo: os preços do espelho seguem os fixos
      await c.query(`select salvar_produto_acabado($1, $2::jsonb, $3::jsonb)`, [prod.id, JSON.stringify(dados), JSON.stringify(variantes)]);
      const m = await um<any>(c, `select preco_atacado, preco_venda from modelos where id = $1`, [modelo.id]);
      expect(Number(m.preco_atacado)).toBe(77);
      expect(Number(m.preco_venda)).toBe(99);

      // sem markup E sem fixo: não há preço (NULL), nunca o valor antigo
      await c.query(`select salvar_precos_fixo_produto_acabado($1, true, null, true, null)`, [prod.id]);
      await c.query(`select salvar_produto_acabado($1, $2::jsonb, $3::jsonb)`, [prod.id, JSON.stringify(dados), JSON.stringify(variantes)]);
      const n = await um<any>(c, `select preco_atacado, preco_venda from modelos where id = $1`, [modelo.id]);
      expect(n.preco_atacado).toBeNull();
      expect(n.preco_venda).toBeNull();
    });
  });

  it("markup ≤ 0 rejeita (P0001)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem MK3 PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido MK3 PATest') returning id`);
      const dados = { nome: "Vestido MK3", grupo_id: g.id, categoria_id: cat.id, markup_atacado: 0 };
      await expect(
        c.query(`select salvar_produto_acabado(null, $1::jsonb, '[]'::jsonb)`, [JSON.stringify(dados)]),
      ).rejects.toThrow(/markup precisa ser maior que zero/);
    });
  });

  it("salvar_markups_produto_acabado: grava só os 2 markups, sem mexer no resto do produto", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem MK4 PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido MK4 PATest') returning id`);
      const dados = { nome: "Vestido MK4", grupo_id: g.id, categoria_id: cat.id, ref_fornecedor: "REF-MK4", qtd_total: 10, valor_unitario: 40, grade_proporcao: { UN: 1 } };
      const variantes = [{ ordem: 0, peso: 1, qtd: 10 }];
      const prod = await um<any>(c, `select salvar_produto_acabado(null, $1::jsonb, $2::jsonb) as id`, [JSON.stringify(dados), JSON.stringify(variantes)]);
      const modelo = await um<any>(c, `select criar_card_produto_acabado($1) as id`, [prod.id]);

      await c.query(`select salvar_markups_produto_acabado($1, $2, $3)`, [prod.id, 3, 1.2]);

      const p = await um<any>(
        c,
        `select markup_atacado, markup_varejo, ref_fornecedor, grupo_id, categoria_id from produtos_acabados where id = $1`,
        [prod.id],
      );
      expect(Number(p.markup_atacado)).toBe(3);
      expect(Number(p.markup_varejo)).toBe(1.2);
      expect(p.ref_fornecedor).toBe("REF-MK4"); // resto do produto intocado
      expect(p.grupo_id).toBe(g.id);

      // custo = 40 (sem desconto, sem insumos); atacado = 40×3 = 120; varejo = 40×1,2 = 48 (INDEPENDENTE do atacado desde 87d373cf, 16/set;
      // o 144 = 120×1,2 era a regra velha de atacado × mk_varejo — ver `_pa_recomputar_precos_modelo`)
      const m = await um<any>(c, `select preco_atacado, preco_venda from modelos where id = $1`, [modelo.id]);
      expect(Number(m.preco_atacado)).toBe(120);
      expect(Number(m.preco_venda)).toBe(48);
    });
  });

  it("salvar_markups_produto_acabado: produto inexistente → erro", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await expect(
        c.query(`select salvar_markups_produto_acabado('00000000-0000-0000-0000-000000000000'::uuid, 2, 1.5)`),
      ).rejects.toThrow(/não encontrado/);
    });
  });

  it("salvar_markups_produto_acabado: markup ≤ 0 rejeita (P0001)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Fem MK5 PATest') returning id`);
      const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Vestido MK5 PATest') returning id`);
      const prod = await um<any>(c, `select salvar_produto_acabado(null, $1::jsonb, '[]'::jsonb) as id`, [
        JSON.stringify({ nome: "Vestido MK5", grupo_id: g.id, categoria_id: cat.id }),
      ]);
      await expect(
        c.query(`select salvar_markups_produto_acabado($1, -1, 1.5)`, [prod.id]),
      ).rejects.toThrow(/markup precisa ser maior que zero/);
    });
  });
});

describe.skipIf(!hasDb || !ehBancoLocal())("Produto Acabado — excluir_produto_acabado (Task 6 fix round 1)", () => {
  async function novoProduto(c: any, sufixo: string) {
    const g = await um<any>(c, `insert into grupos_produto (tenant_id, nome) values ('${TENANT_TESTE}','Grupo excluir ${sufixo}') returning id`);
    const cat = await um<any>(c, `insert into categorias_produto (tenant_id, nome) values ('${TENANT_TESTE}','Cat excluir ${sufixo}') returning id`);
    return um<any>(
      c,
      `select salvar_produto_acabado(null, $1::jsonb, $2::jsonb) as id`,
      [
        JSON.stringify({ nome: `Produto excluir ${sufixo}`, grupo_id: g.id, categoria_id: cat.id, qtd_total: 10, valor_unitario: 50 }),
        JSON.stringify([{ ordem: 0, peso: 1, qtd: 10 }]),
      ],
    );
  }

  it("sem OC vinculada: apaga o produto; variantes somem via cascade", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const p = await novoProduto(c, "PA6Test-a");
      const variantesAntes = await c.query(`select id from produto_acabado_variantes where produto_acabado_id = $1`, [p.id]);
      expect(variantesAntes.rows.length).toBeGreaterThan(0);

      await c.query(`select excluir_produto_acabado($1)`, [p.id]);

      const depois = await c.query(`select id from produtos_acabados where id = $1`, [p.id]);
      expect(depois.rows).toHaveLength(0);
      const variantesDepois = await c.query(`select id from produto_acabado_variantes where produto_acabado_id = $1`, [p.id]);
      expect(variantesDepois.rows).toHaveLength(0); // cascade
    });
  });

  it("com OC vinculada (qualquer status) → P0001, não exclui", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const p = await novoProduto(c, "PA6Test-b");
      await ocPaSalvar(c, null, { nome_produto: "OC excluir PA6Test-b", produto_acabado_id: p.id }, {});

      await c.query("SAVEPOINT sp_excluir_produto_com_oc");
      await expect(c.query(`select excluir_produto_acabado($1)`, [p.id])).rejects.toThrow(/Desvincule a OC/);
      await c.query("ROLLBACK TO SAVEPOINT sp_excluir_produto_com_oc");

      const aindaExiste = await c.query(`select id from produtos_acabados where id = $1`, [p.id]);
      expect(aindaExiste.rows).toHaveLength(1);
    });
  });

  it("com card espelho (modelo_id) mas sem OC: apaga o produto; o modelo NÃO é apagado (vira independente)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const p = await novoProduto(c, "PA6Test-c");
      const modelo = await um<any>(c, `select criar_card_produto_acabado($1) as id`, [p.id]);

      await c.query(`select excluir_produto_acabado($1)`, [p.id]);

      const produtoDepois = await c.query(`select id from produtos_acabados where id = $1`, [p.id]);
      expect(produtoDepois.rows).toHaveLength(0);
      const modeloDepois = await c.query(`select id from modelos where id = $1`, [modelo.id]);
      expect(modeloDepois.rows).toHaveLength(1); // não cai — vira modelo independente
    });
  });

  it("produto inexistente → erro (não encontrado)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      // Backend B3 (20261103147000): P0002 em ASCII `nao_encontrado: produto` (antes: "Produto não encontrado.").
      await expect(c.query(`select excluir_produto_acabado('00000000-0000-0000-0000-000000000000'::uuid)`)).rejects.toMatchObject({
        code: "P0002",
        message: expect.stringMatching(/^(Produto não encontrado\.|nao_encontrado: produto)$/),
      });
    });
  });
});

// Fast-follow Revenda (ago/2026, migration 20260811130000): trava otimista (rev +
// _rev_base + P0409) na grade cor×tamanho do card de Revenda — fecha o last-write-wins do
// antigo delete+insert cru em `modelo_grades` feito direto pelo front. Mesmo molde do
// rev-check de `salvar_modelo_bom` (ver colab-trava.test.ts); NÃO é merge por célula.
describe.skipIf(!hasDb || !ehBancoLocal())("Produto Acabado — salvar_grade_revenda (fast-follow trava otimista)", () => {
  it("_rev_base correto grava e bumpa rev; save seguinte com linha ausente apaga", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      // Card criado num SAVEPOINT (t5-review M3): com a Modularidade T5 (rev 1x por transação), um card INSERIDO no nível de
      // topo desta mesma txn já tem o rev dela e o bump das filhas não somaria; no savepoint o xmin dele é o da subtransação,
      // então o Salvar abaixo (no topo) sobe +1 como em produção, com ou sem a T5.
      await c.query("SAVEPOINT pa_card_t1");
      const m = await um<{ id: string; rev: number }>(
        c,
        `insert into modelos (tenant_id, nome, origem) values ($1,'Grade Revenda T1','revenda') returning id, rev`,
        [TENANT_TESTE],
      );
      await c.query("RELEASE SAVEPOINT pa_card_t1");

      await um(c, `select salvar_grade_revenda($1, $2::jsonb, $3)`, [
        m.id,
        JSON.stringify([
          { variante_numero: 0, grades: { "38": 5, "40": 3 }, grade_total: 8 },
          { variante_numero: 1, grades: { "38": 2 }, grade_total: 2 },
        ]),
        m.rev,
      ]);
      const rows1 = await c.query(
        `select variante_numero, grade_total from modelo_grades where modelo_id=$1 order by variante_numero`,
        [m.id],
      );
      expect(rows1.rows.map((r: any) => [r.variante_numero, Number(r.grade_total)])).toEqual([
        [0, 8],
        [1, 2],
      ]);
      const r1 = await um<{ rev: number }>(c, `select rev from modelos where id=$1`, [m.id]);
      expect(r1.rev).toBeGreaterThan(m.rev); // modelo_grades tem trg_colab_bump (infra 2026-08-03) — bumpa sozinho

      // Estado COMPLETO no 2º save, omitindo variante_numero=0 → linha ausente é APAGADA.
      await um(c, `select salvar_grade_revenda($1, $2::jsonb, $3)`, [
        m.id,
        JSON.stringify([{ variante_numero: 1, grades: { "38": 4 }, grade_total: 4 }]),
        r1.rev,
      ]);
      const rows2 = await c.query(
        `select variante_numero, grade_total from modelo_grades where modelo_id=$1 order by variante_numero`,
        [m.id],
      );
      expect(rows2.rows.map((r: any) => [r.variante_numero, Number(r.grade_total)])).toEqual([[1, 4]]);
    });
  });

  it("_rev_base velho → P0409; null bypassa mesmo com rev desatualizado", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const m = await um<{ id: string; rev: number }>(
        c,
        `insert into modelos (tenant_id, nome, origem) values ($1,'Grade Revenda T2','revenda') returning id, rev`,
        [TENANT_TESTE],
      );

      await c.query("SAVEPOINT sp_grade_revenda_rev_velho");
      await expect(
        um(c, `select salvar_grade_revenda($1, '[]'::jsonb, $2)`, [m.id, m.rev + 99]),
      ).rejects.toMatchObject({ code: "P0409" });
      await c.query("ROLLBACK TO SAVEPOINT sp_grade_revenda_rev_velho");

      // Simula "outra pessoa salvou": qualquer UPDATE em modelos bumpa rev (trg_colab_rev).
      await c.query(`update modelos set nome = nome where id = $1`, [m.id]);

      // _rev_base null = bypass total, mesmo com `m.rev` (capturado antes) já desatualizado.
      await um(c, `select salvar_grade_revenda($1, $2::jsonb, null)`, [
        m.id,
        JSON.stringify([{ variante_numero: 0, grades: { "38": 1 }, grade_total: 1 }]),
      ]);
      const rows = await c.query(`select variante_numero from modelo_grades where modelo_id=$1`, [m.id]);
      expect(rows.rows).toHaveLength(1);
    });
  });

  it("modelo não-revenda (origem='interno') → P0001", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      const m = await um<{ id: string; rev: number }>(
        c,
        `insert into modelos (tenant_id, nome) values ($1,'Grade Revenda T3') returning id, rev`,
        [TENANT_TESTE],
      );
      await expect(
        um(c, `select salvar_grade_revenda($1, '[]'::jsonb, $2)`, [m.id, m.rev]),
      ).rejects.toThrow(/não é de Revenda/);
    });
  });
});
