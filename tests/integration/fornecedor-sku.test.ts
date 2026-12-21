/**
 * Deploy C Item 1 — Código do fornecedor no cadastro (`empresas.sigla_sku`) e no Formato do SKU (`partes` = 'fornecedor').
 * Roda SÓ na cópia local (ou clone temporário) em transações revertidas (`withTx`), nunca em produção.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { ehBancoLocal, hasDb, TENANT_TESTE as T, comoUsuario, semUsuario, um, withTx } from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();

const MIG_80 = "supabase/migrations/20261231800000_empresas_sigla_sku.sql";
const DOWN_80 = "supabase/rollback/20261231800000_empresas_sigla_sku_down.sql";
const DROP_80 = "supabase/rollback/20261231800000_empresas_sigla_sku_down_drop.sql";
const MIG_81 = "supabase/migrations/20261231810000_sku_parte_fornecedor.sql";
const DOWN_81 = "supabase/rollback/20261231810000_sku_parte_fornecedor_down.sql";
const MIG_92 = "supabase/migrations/20261231920000_codigos_sku_auto_2chars_unicidade.sql";
const DOWN_92 = "supabase/rollback/20261231920000_codigos_sku_auto_2chars_unicidade_down.sql";
const DROP_92 = "supabase/rollback/20261231920000_codigos_sku_auto_2chars_unicidade_down_drop.sql";

async function falha(c: Client, sql: string, params: unknown[] = []): Promise<{ code: string; message: string }> {
  await c.query("SAVEPOINT forn_sku_f");
  try {
    await c.query(sql, params);
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT forn_sku_f");
    const er = e as { code?: string; message?: string };
    return { code: String(er.code ?? ""), message: String(er.message ?? "") };
  }
  await c.query("RELEASE SAVEPOINT forn_sku_f");
  throw new Error(`esperava erro e passou: ${sql}`);
}

async function tentaArq(c: Client, rel: string): Promise<string> {
  try {
    await aplicarArquivo(c, rel);
    return "PASSOU";
  } catch (e) {
    const er = e as { code?: string; message?: string };
    return `${er.code} ${er.message}`;
  } finally {
    await c.query("SET LOCAL lock_timeout = '3s'");
  }
}

async function garanteAplicadas(c: Client): Promise<void> {
  const tem80 = (await um<{ ok: boolean }>(
    c,
    "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='empresas' AND column_name='sigla_sku') AS ok",
  )).ok;
  if (!tem80) await aplicarArquivo(c, MIG_80);
  const tem81 = (await um<{ ok: boolean }>(
    c,
    "SELECT to_regprocedure('public._sku_fornecedor_modelo(uuid)') IS NOT NULL AS ok",
  )).ok;
  if (!tem81) await aplicarArquivo(c, MIG_81);
}

const novoId = async (c: Client, sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;

async function semeiaBase(c: Client) {
  await c.query(
    `UPDATE public.tenant_config
        SET sku_config = '{"partes":["fornecedor","ref","cor_base","tamanho"],"separadores":{"fornecedor|ref":"-","ref|cor_base":"-","cor_base|tamanho":"-"}}'::jsonb,
            tamanhos_sku = '{"38":"38","P":"P","40":"40","M":"M"}'::jsonb,
            tamanhos_grade = '["38|P","40|M"]'::jsonb
      WHERE tenant_id = $1`,
    [T],
  );
  const cor = await novoId(c, "INSERT INTO public.cores (tenant_id, nome, sigla_sku) VALUES ($1, 'FSKU Preto', 'FP') RETURNING id", [T]);
  const empInt = await novoId(c, "INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia, sigla_sku) VALUES ($1, 'material', 'FSKU Têxtil 1', ' á-1 ') RETURNING id", [T]);
  const empT2 = await novoId(c, "INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia, sigla_sku) VALUES ($1, 'material', 'FSKU Têxtil 2', 'T2') RETURNING id", [T]);
  const empPa = await novoId(c, "INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia, sigla_sku) VALUES ($1, 'material', 'FSKU Acabado', 'P9') RETURNING id", [T]);
  const empPi = await novoId(c, "INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia, sigla_sku) VALUES ($1, 'material', 'FSKU Importado', 'I7') RETURNING id", [T]);
  const empSemCod = await novoId(c, "INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia) VALUES ($1, 'material', 'FSKU Sem Codigo') RETURNING id", [T]);
  // Pós-Deploy D Item 0 (920000), INSERT sem código auto-gera 2 chars — limpamos explicitamente no UPDATE para testar falta de código
  await c.query("UPDATE public.empresas SET sigla_sku = NULL WHERE id = $1", [empSemCod]);

  // 1) Produto interno com Tecido 1 (empInt) e Tecido 2 (empT2)
  const art1 = await novoId(c, "INSERT INTO public.artigos (tenant_id, nome, empresa_id) VALUES ($1, 'FSKU Art 1', $2) RETURNING id", [T, empInt]);
  const art2 = await novoId(c, "INSERT INTO public.artigos (tenant_id, nome, empresa_id) VALUES ($1, 'FSKU Art 2', $2) RETURNING id", [T, empT2]);
  const vt1 = await novoId(c, "INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id) VALUES ($1, $2, $3) RETURNING id", [T, art1, cor]);
  const mInt = await novoId(c, "INSERT INTO public.modelos (tenant_id, nome, ref, origem, tamanho_tipo) VALUES ($1, 'FSKU Interno', 'REFINT1', 'interno', 'letra') RETURNING id", [T]);
  const mt1 = await novoId(c, "INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo) VALUES ($1, $2, 1, 'tecido') RETURNING id", [mInt, art1]);
  await c.query("INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo) VALUES ($1, $2, 2, 'tecido')", [mInt, art2]);
  await c.query("INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 1)", [mt1, vt1]);
  await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{\"38|P\":2,\"40|M\":1}'::jsonb, 3)", [mInt]);

  // 2) Produto acabado (revenda)
  const mPa = await novoId(c, "INSERT INTO public.modelos (tenant_id, nome, ref, origem, tamanho_tipo) VALUES ($1, 'FSKU PA', 'REFPA1', 'revenda', 'letra') RETURNING id", [T]);
  const pa = await novoId(c, "INSERT INTO public.produtos_acabados (tenant_id, nome, ref, modelo_id, empresa_id) VALUES ($1, 'FSKU PA', 'REFPA1', $2, $3) RETURNING id", [T, mPa, empPa]);
  await c.query("INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, cor_id, ordem) VALUES ($1, $2, $3, 1)", [T, pa, cor]);
  await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{\"38|P\":5}'::jsonb, 5)", [mPa]);

  // 3) Produto importado
  const mPi = await novoId(c, "INSERT INTO public.modelos (tenant_id, nome, ref, origem, tamanho_tipo) VALUES ($1, 'FSKU PI', 'REFPI1', 'importado', 'numero') RETURNING id", [T]);
  const pi = await novoId(c, "INSERT INTO public.produtos_importados (tenant_id, nome, ref, modelo_id, empresa_id) VALUES ($1, 'FSKU PI', 'REFPI1', $2, $3) RETURNING id", [T, mPi, empPi]);
  await c.query("INSERT INTO public.produto_importado_variantes (tenant_id, produto_importado_id, cor_id, ordem) VALUES ($1, $2, $3, 1)", [T, pi, cor]);
  await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{\"38|P\":4}'::jsonb, 4)", [mPi]);

  // 4) Interno com fornecedor do Tecido 1 SEM código
  const artSem = await novoId(c, "INSERT INTO public.artigos (tenant_id, nome, empresa_id) VALUES ($1, 'FSKU Art SemCod', $2) RETURNING id", [T, empSemCod]);
  const vtSem = await novoId(c, "INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id) VALUES ($1, $2, $3) RETURNING id", [T, artSem, cor]);
  const mSemCod = await novoId(c, "INSERT INTO public.modelos (tenant_id, nome, ref, origem, tamanho_tipo) VALUES ($1, 'FSKU SemCod', 'REFSC1', 'interno', 'letra') RETURNING id", [T]);
  const mtSem = await novoId(c, "INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo) VALUES ($1, $2, 1, 'tecido') RETURNING id", [mSemCod, artSem]);
  await c.query("INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 1)", [mtSem, vtSem]);
  await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{\"38|P\":1}'::jsonb, 1)", [mSemCod]);

  // 5) PA sem fornecedor (empresa_id NULL)
  const mSemForn = await novoId(c, "INSERT INTO public.modelos (tenant_id, nome, ref, origem, tamanho_tipo) VALUES ($1, 'FSKU SemForn', 'REFSF1', 'revenda', 'letra') RETURNING id", [T]);
  const paSem = await novoId(c, "INSERT INTO public.produtos_acabados (tenant_id, nome, ref, modelo_id, empresa_id) VALUES ($1, 'FSKU SemForn', 'REFSF1', $2, NULL) RETURNING id", [T, mSemForn]);
  await c.query("INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, cor_id, ordem) VALUES ($1, $2, $3, 1)", [T, paSem, cor]);
  await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 1, '{\"38|P\":1}'::jsonb, 1)", [mSemForn]);

  return { cor, empInt, empT2, empPa, empPi, empSemCod, mInt, mPa, mPi, mSemCod, mSemForn };
}

describe.skipIf(!RODA)("Deploy C Item 1 — Código do fornecedor no cadastro e no Formato do SKU", () => {
  it("empresas.sigla_sku normaliza no gatilho e em set_empresa_categorias (omissão no UPDATE preserva; null limpa; audit_log registra)", async () => {
    await withTx(async (c) => {
      await garanteAplicadas(c);
      await comoUsuario(c);
      const catF = await um<{ id: string }>(c, "SELECT id FROM public.categorias_fornecedor WHERE tenant_id = $1 LIMIT 1", [T]);

      // INSERT via RPC normaliza sigla_sku (tira acento, espaço, hífen; MAIÚSCULAS; 2 chars)
      const id = (await um<{ id: string }>(
        c,
        "SELECT public.set_empresa_categorias($1::jsonb, $2::uuid[]) AS id",
        [JSON.stringify({ tipo: "material", nome_fantasia: "FSKU RPC Emp", sigla_sku: " ç-1 " }), [catF.id]],
      )).id;
      expect((await um<{ s: string | null }>(c, "SELECT sigla_sku AS s FROM public.empresas WHERE id = $1", [id])).s).toBe("C1");

      // UPDATE omitindo sigla_sku preserva o valor gravado (compatibilidade com chamador antigo)
      await c.query("SELECT public.set_empresa_categorias($1::jsonb, $2::uuid[])", [
        JSON.stringify({ id, tipo: "material", nome_fantasia: "FSKU RPC Emp 2" }),
        [catF.id],
      ]);
      expect((await um<{ s: string | null }>(c, "SELECT sigla_sku AS s FROM public.empresas WHERE id = $1", [id])).s).toBe("C1");

      // UPDATE alterando sigla_sku
      await c.query("SELECT public.set_empresa_categorias($1::jsonb, $2::uuid[])", [
        JSON.stringify({ id, tipo: "material", nome_fantasia: "FSKU RPC Emp 2", sigla_sku: "f 2" }),
        [catF.id],
      ]);
      expect((await um<{ s: string | null }>(c, "SELECT sigla_sku AS s FROM public.empresas WHERE id = $1", [id])).s).toBe("F2");

      // Auditoria registrou a mudança de sigla_sku
      const aud = await um<{ n: number }>(
        c,
        "SELECT count(*)::int AS n FROM public.audit_log WHERE tabela = 'empresas' AND registro_id = $1 AND acao = 'editar' AND dados ? 'sigla_sku'",
        [id],
      );
      expect(aud.n).toBeGreaterThanOrEqual(1);

      // UPDATE com sigla_sku vazia/espaços → NULL
      await c.query("SELECT public.set_empresa_categorias($1::jsonb, $2::uuid[])", [
        JSON.stringify({ id, tipo: "material", nome_fantasia: "FSKU RPC Emp 2", sigla_sku: "   " }),
        [catF.id],
      ]);
      expect((await um<{ s: string | null }>(c, "SELECT sigla_sku AS s FROM public.empresas WHERE id = $1", [id])).s).toBeNull();
    });
  });

  it("interno (Tecido 1), acabado (PA), importado (PI), fornecedor sem código e produto sem fornecedor", async () => {
    await withTx(async (c) => {
      await garanteAplicadas(c);
      const s = await semeiaBase(c);
      await comoUsuario(c);

      // Trigger normalizou ' á-1 ' -> 'A1'
      expect((await um<{ s: string }>(c, "SELECT sigla_sku AS s FROM public.empresas WHERE id = $1", [s.empInt])).s).toBe("A1");

      // Interno usa Tecido 1 (A1), ignorando Tecido 2 (T2)
      const rInt = (await um<{ v: any }>(c, "SELECT public.gerar_skus_modelo($1, false) AS v", [s.mInt])).v;
      expect(rInt.criados).toBe(2);
      expect(rInt.linhas.map((l: any) => l.sku)).toEqual(["A1-REFINT1-FP-P", "A1-REFINT1-FP-M"]);

      // Acabado usa empresa_id de produtos_acabados (P9)
      const rPa = (await um<{ v: any }>(c, "SELECT public.gerar_skus_modelo($1, false) AS v", [s.mPa])).v;
      expect(rPa.criados).toBe(1);
      expect(rPa.linhas[0].sku).toBe("P9-REFPA1-FP-P");

      // Importado usa empresa_id de produtos_importados (I7) + tamanho_tipo = numero (38)
      const rPi = (await um<{ v: any }>(c, "SELECT public.gerar_skus_modelo($1, false) AS v", [s.mPi])).v;
      expect(rPi.criados).toBe(1);
      expect(rPi.linhas[0].sku).toBe("I7-REFPI1-FP-38");

      // Fornecedor sem código: bloqueia linha com estado='falta' e faltas=[{atributo:'fornecedor', id, nome}]
      const rSemCod = (await um<{ v: any }>(c, "SELECT public.gerar_skus_modelo($1, false) AS v", [s.mSemCod])).v;
      expect(rSemCod.criados).toBe(0);
      expect(rSemCod.linhas[0].estado).toBe("falta");
      expect(rSemCod.linhas[0].sku).toBeNull();
      expect(rSemCod.linhas[0].faltas).toEqual([{ atributo: "fornecedor", id: s.empSemCod, nome: "FSKU Sem Codigo" }]);

      // Produto sem fornecedor: bloqueia linha com estado='falta' e faltas=[{atributo:'fornecedor', id:null, nome:null}]
      const rSemForn = (await um<{ v: any }>(c, "SELECT public.gerar_skus_modelo($1, false) AS v", [s.mSemForn])).v;
      expect(rSemForn.criados).toBe(0);
      expect(rSemForn.linhas[0].estado).toBe("falta");
      expect(rSemForn.linhas[0].sku).toBeNull();
      expect(rSemForn.linhas[0].faltas).toEqual([{ atributo: "fornecedor", id: null, nome: null }]);
    });
  });

  it("alterar código do fornecedor NÃO muda SKU já gravado; só Regerar (card ou loja) atualiza (e preserva manual)", async () => {
    await withTx(async (c) => {
      await garanteAplicadas(c);
      const s = await semeiaBase(c);
      await comoUsuario(c);

      await c.query("SELECT public.gerar_skus_modelo($1, false)", [s.mInt]);
      await c.query("SELECT public.gerar_skus_modelo($1, false)", [s.mPa]);

      // Marca a 2ª linha do interno como manual
      const rowM = await um<{ id: string; rev: number }>(
        c,
        "SELECT id, rev FROM public.modelo_skus WHERE modelo_id = $1 AND tamanho_key = '40|M'",
        [s.mInt],
      );
      await c.query("SELECT public.salvar_sku_manual($1, 'MANUAL-M', $2)", [rowM.id, rowM.rev]);

      // Altera o código do fornecedor do Tecido 1 e do PA
      await c.query("UPDATE public.empresas SET sigla_sku = 'N1' WHERE id = $1", [s.empInt]);
      await c.query("UPDATE public.empresas SET sigla_sku = 'NP' WHERE id = $1", [s.empPa]);

      // SKUs gravados continuam INTACTOS!
      const gravInt = (await c.query("SELECT tamanho_key, sku, manual FROM public.modelo_skus WHERE modelo_id = $1 ORDER BY tamanho_key", [s.mInt])).rows;
      expect(gravInt).toEqual([
        { tamanho_key: "38|P", sku: "A1-REFINT1-FP-P", manual: false },
        { tamanho_key: "40|M", sku: "MANUAL-M", manual: true },
      ]);
      const gravPa = (await um<{ sku: string }>(c, "SELECT sku FROM public.modelo_skus WHERE modelo_id = $1", [s.mPa])).sku;
      expect(gravPa).toBe("P9-REFPA1-FP-P");

      // Matriz mostra a linha automática como 'divergente' com o novo sku_previsto
      const mz = (await um<{ v: any }>(c, "SELECT public.skus_modelo($1) AS v", [s.mInt])).v;
      const linP = mz.linhas.find((l: any) => l.tamanho_key === "38|P");
      expect(linP.estado).toBe("divergente");
      expect(linP.sku_previsto).toBe("N1-REFINT1-FP-P");

      // Regerar no card (skus_previa + aplicar_skus_modelo) atualiza só a automática, preservando a manual
      const prev = (await um<{ v: any }>(c, "SELECT public.skus_previa($1, 'REFINT1', 'letra', '[]'::jsonb, 'regerar') AS v", [s.mInt])).v;
      expect(prev.atualizados).toBe(1);
      await c.query("SELECT public.aplicar_skus_modelo($1, '[]'::jsonb, 'regerar', $2)", [s.mInt, prev.assinatura]);
      const gravIntDep = (await c.query("SELECT tamanho_key, sku, manual FROM public.modelo_skus WHERE modelo_id = $1 ORDER BY tamanho_key", [s.mInt])).rows;
      expect(gravIntDep).toEqual([
        { tamanho_key: "38|P", sku: "N1-REFINT1-FP-P", manual: false },
        { tamanho_key: "40|M", sku: "MANUAL-M", manual: true },
      ]);

      // Regerar todos os SKUs da loja atualiza o PA
      const itemPa = (await um<{ v: any }>(c, "SELECT public._regerar_skus_item_core($1) AS v", [s.mPa])).v;
      expect(itemPa.estado).toBe("muda");
      const resLoja = (await um<{ v: any }>(
        c,
        "SELECT public.regerar_skus_loja_aplicar($1, $2::jsonb) AS v",
        [T, JSON.stringify([{ modelo_id: s.mPa, assinatura: itemPa.assinatura }])],
      )).v;
      expect(resLoja.gravados).toBe(1);
      expect((await um<{ sku: string }>(c, "SELECT sku FROM public.modelo_skus WHERE modelo_id = $1", [s.mPa])).sku).toBe("NP-REFPA1-FP-P");
    });
  });

  it("consumidores: Exportar (nível 2 e 3), Armário (sku_pai) e Integração retrato (pai por cor) respeitam fornecedor", async () => {
    await withTx(async (c) => {
      await garanteAplicadas(c);
      const s = await semeiaBase(c);
      await comoUsuario(c);

      // Exportar nível 2 (Até cor) e nível 3 (SKU previsto)
      const exp = (await um<{ v: any }>(
        c,
        "SELECT public._exportar_produtos_core($1, NULL, NULL, ARRAY['ref_sku']::text[], ARRAY['2','3']::text[], NULL, 0) AS v",
        [T],
      )).v;
      const n2Int = exp.niveis["2"].find((l: any) => l._modelo_id === s.mInt && l._variante_ordem === 1);
      const n2Pa = exp.niveis["2"].find((l: any) => l._modelo_id === s.mPa && l._variante_ordem === 1);
      const n2Sem = exp.niveis["2"].find((l: any) => l._modelo_id === s.mSemCod && l._variante_ordem === 1);
      expect(n2Int.ref_sku).toBe("A1-REFINT1-FP");
      expect(n2Pa.ref_sku).toBe("P9-REFPA1-FP");
      expect(n2Sem.ref_sku).toBeNull();

      // Armário exportar (sku_pai)
      const arm = await novoId(c, "INSERT INTO public.armarios (tenant_id, nome) VALUES ($1, 'FSKU Armario') RETURNING id", [T]);
      await c.query(
        "INSERT INTO public.armario_itens (tenant_id, armario_id, modelo_id, origem, cor_id, ordem, variante_tecido_id) VALUES ($1, $2, $3, 'interno', $4, 0, gen_random_uuid()), ($1, $2, $5, 'revenda', $4, 1, gen_random_uuid())",
        [T, arm, s.mInt, s.cor, s.mPa],
      );
      const expArm = (await um<{ v: any }>(c, "SELECT public._exportar_armario_core($1, $2) AS v", [T, arm])).v;
      expect(expArm.linhas.map((l: any) => l.sku_pai)).toEqual(["A1-REFINT1-FP", "P9-REFPA1-FP"]);

      // Integração retrato (pai por cor + bloqueio sem código do fornecedor)
      const retOk = (await um<{ v: any }>(
        c,
        "SELECT public._integracao_retrato_core($1, ARRAY['nome','ref_sku','cor_base','tamanho']::text[], '{}'::jsonb) AS v",
        [s.mInt],
      )).v;
      expect(retOk.pais[0].sku_cor).toBe("A1-REFINT1-FP");

      const retSem = (await um<{ v: any }>(
        c,
        "SELECT public._integracao_retrato_core($1, ARRAY['nome','ref_sku','cor_base','tamanho']::text[], '{}'::jsonb) AS v",
        [s.mSemCod],
      )).v;
      expect(retSem.pais[0].sku_cor).toBeNull();
      expect(retSem.completo).toBe(false);
    });
  });

  it("ACLs: funções internas sem EXECUTE para PUBLIC/anon/authenticated; set_empresa_categorias só authenticated/service_role", async () => {
    await withTx(async (c) => {
      await garanteAplicadas(c);
      await semUsuario(c);
      const internas = [
        "public._sku_config_normaliza(jsonb)",
        "public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb,jsonb)",
        "public._sku_fornecedor_modelo(uuid)",
        "public._skus_calc_ref_tipo(uuid,text,text)",
        "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)",
        "public._exportar_armario_core(uuid,uuid)",
        "public._integracao_retrato_core(uuid,text[],jsonb)",
      ];
      for (const sig of internas) {
        const r = await um<{ anon: boolean; auth: boolean; svc: boolean }>(
          c,
          `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
                  has_function_privilege('authenticated', $1, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', $1, 'EXECUTE') AS svc`,
          [sig],
        );
        expect(r, sig).toEqual({ anon: false, auth: false, svc: true });
      }
      const empAcl = await um<{ anon: boolean; auth: boolean; svc: boolean }>(
        c,
        `SELECT has_function_privilege('anon', 'public.set_empresa_categorias(jsonb,uuid[])', 'EXECUTE') AS anon,
                has_function_privilege('authenticated', 'public.set_empresa_categorias(jsonb,uuid[])', 'EXECUTE') AS auth,
                has_function_privilege('service_role', 'public.set_empresa_categorias(jsonb,uuid[])', 'EXECUTE') AS svc`,
      );
      expect(empAcl).toEqual({ anon: false, auth: true, svc: true });
    });
  });

  it("ida -> idempotência -> guardas de volta -> volta LIFO -> _down_drop -> re-ida completa", async () => {
    await withTx(async (c) => {
      await garanteAplicadas(c);

      // Idempotência da 800000 vale sempre; a volta/re-ida da 810000 só se aplica antes de sucessoras (830000/850000) alterarem _exportar_produtos_core
      expect(await tentaArq(c, MIG_80)).toBe("PASSOU");
      const temSucessora81 = (await um<{ ok: boolean }>(
        c,
        "SELECT position('tonalidade' IN pg_get_functiondef('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)'::regprocedure)) > 0 AS ok",
      )).ok;
      if (temSucessora81) {
        expect(await tentaArq(c, DOWN_80)).toMatch(/^P0001 emp_sku800_down:/);
        return;
      }
      expect(await tentaArq(c, MIG_81)).toBe("PASSOU");

      // Guarda: 800000_down recusa enquanto 810000 está viva
      expect(await tentaArq(c, DOWN_80)).toMatch(/^P0001 emp_sku800_down:/);

      // Guarda: 810000_down recusa se alguma loja usa 'fornecedor' no sku_config
      await c.query(
        `UPDATE public.tenant_config SET sku_config = '{"partes":["fornecedor","ref"],"separadores":{}}'::jsonb WHERE tenant_id = $1`,
        [T],
      );
      expect(await tentaArq(c, DOWN_81)).toMatch(/^P0001 sku_forn810_down:/);

      // Remove 'fornecedor' do formato da loja -> 810000_down passa (e é idempotente)
      await c.query(`UPDATE public.tenant_config SET sku_config = '{"partes":["ref","cor_base","tamanho"],"separadores":{}}'::jsonb WHERE tenant_id = $1`, [T]);
      expect(await tentaArq(c, DOWN_81)).toBe("PASSOU");
      expect(await tentaArq(c, DOWN_81)).toBe("PASSOU");
      expect(await falha(c, `SELECT public._sku_config_normaliza('{"partes":["fornecedor","ref"]}'::jsonb)`)).toMatchObject({ code: "P0001" });

      // 800000_down passa (e é idempotente)
      expect(await tentaArq(c, DOWN_80)).toBe("PASSOU");
      expect(await tentaArq(c, DOWN_80)).toBe("PASSOU");

      // _down_drop recusa com dado sem confirmação; passa com confirmação (LIFO: se 920000 está viva, sai antes)
      const tem92 = (await um<{ ok: boolean }>(
        c,
        "SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.empresas'::regclass AND tgname='trg_empresas_sigla_sku_regras' AND NOT tgisinternal) AS ok",
      )).ok;
      if (tem92) {
        expect(await tentaArq(c, DOWN_92)).toBe("PASSOU");
        expect(await tentaArq(c, DROP_92)).toBe("PASSOU");
      }
      await c.query("INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia, sigla_sku) VALUES ($1, 'material', 'FSKU Drop Test', 'D1')", [T]);
      expect(await tentaArq(c, DROP_80)).toMatch(/^P0001 emp_sku800_dd:/);
      await c.query("SET LOCAL app.confirmo_apagar_empresas_sigla_sku = 'sim'");
      expect(await tentaArq(c, DROP_80)).toBe("PASSOU");
      expect(await tentaArq(c, DROP_80)).toBe("PASSOU");

      // Re-ida completa do zero (810000 recusa antes de 800000!)
      expect(await tentaArq(c, MIG_81)).toMatch(/^P0001 sku_forn810_dep:/);
      expect(await tentaArq(c, MIG_80)).toBe("PASSOU");
      expect(await tentaArq(c, MIG_81)).toBe("PASSOU");
      if (tem92) {
        expect(await tentaArq(c, MIG_92)).toBe("PASSOU");
      }
    });
  });
});
