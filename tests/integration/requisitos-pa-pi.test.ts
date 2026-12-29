// Deploy D Item 3: Requisitos dos comprados (PA/PI) com TODOS os campos do Sheet + "nao se aplica" no SQL.
// Prova:
//  (1) Anti-drift SQL <-> TS: `_kanban_cond_na_comprado()` === `REVENDA_COND_NA` (7 chaves);
//      `avaliar_condicoes_kanban` devolve exatamente as 61 chaves de `CONDICAO_KEYS` sem `ajustes_prova_resolvidos` (a 62ª é da 999940, por cima da 999600; este teste roda sem ela).
//  (2) PA (`origem='revenda'`) e PI (`origem='importado'`) recebem `true` ("nao se aplica") para TODAS as 7 chaves
//      de `_kanban_cond_na_comprado()`, mesmo sem tecido/CAD/molde/grade cortada; `origem='interno'` recebe `false`.
//  (3) Todas as 23 novas condicoes avaliam `false -> true` corretamente no banco (incl. `fornecedor_definido` em
//      interno, PA e PI; `dimensoes_preenchidas` exigindo C, L e A > 0; `shooting_feito` exigindo `foto: true`).
//  (4) Gatilhos de fila do Kanban Automatico enfileiram mudancas nas novas colunas de `modelos` e nas tabelas
//      `modelo_skus`, `modelo_etiquetas`, `produtos_acabados` e `produtos_importados`.
//  (5) Ciclo completo da migration 20261231910000: ida idempotente, ACLs, `_down_drop` recusa com ida viva,
//      `_down` idempotente, `_down_drop` idempotente e re-ida com md5s exatos.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semJwt, um, TENANT_TESTE } from "./db";
import { sem999600 } from "./obrig-helpers";
import { aplicarArquivo } from "./mig-txn";
import { CONDICAO_KEYS, REVENDA_COND_NA } from "@/lib/kanban-condicoes";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;

const MIG = "supabase/migrations/20261231910000_requisitos_kanban_todos_campos_pa_pi.sql";
const DOWN = "supabase/rollback/20261231910000_requisitos_kanban_todos_campos_pa_pi_down.sql";
const DOWN_DROP = "supabase/rollback/20261231910000_requisitos_kanban_todos_campos_pa_pi_down_drop.sql";

const SIG_NA = "public._kanban_cond_na_comprado()";
const SIG_CORE = "public._avaliar_condicoes_kanban_core(uuid,uuid[])";
const SIG_MAPA = "public._corvo_mapa_permissao()";

const MD5 = {
  naDepois: "1ddaf21ac003082d2f10c74cc1de3598",
  coreAntes: "440083140abc08d6b07726518a35f714",
  coreDepois: "02b58368012eb56952b701029363ecfa",
  mapaAntes: "de4777887b0c2c383768f1126f79a1d7",
  mapaDepois: "a87d9ea9b4394d0d127f048595b61a4e",
} as const;

const md5Fn = async (c: Client, sig: string): Promise<string | null> =>
  (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;

async function garante910(c: Client): Promise<void> {
  await sem999600(c); // a 999600 (as 4 condições da Integração) redefine `_avaliar_condicoes_kanban_core` por cima da 910000: o texto de antes dela é o que a guarda da ida da 910000 aceita
  if ((await md5Fn(c, SIG_CORE)) !== MD5.coreDepois) {
    await aplicarArquivo(c, MIG);
    await c.query("SET LOCAL lock_timeout = '3s'");
  }
}

async function avaliar(c: Client, id: string): Promise<Record<string, boolean>> {
  const r = await um<{ v: Record<string, boolean> }>(
    c,
    "SELECT public._avaliar_condicoes_kanban_core($1::uuid, ARRAY[$2::uuid]) -> $2::text AS v",
    [T, id],
  );
  return r.v;
}

async function criaModelo(c: Client, origem: "interno" | "revenda" | "importado"): Promise<string> {
  return semJwt(c, async () =>
    (await um<{ id: string }>(
      c,
      `INSERT INTO public.modelos (tenant_id, nome, versao, origem) VALUES ($1, $2, 1, $3) RETURNING id`,
      [T, `Req PA PI ${origem}`, origem],
    )).id,
  );
}

describe.skipIf(!RODA)("Deploy D Item 3 — requisitos PA/PI + 23 novos campos + nao se aplica", () => {
  it("anti-drift: _kanban_cond_na_comprado() === REVENDA_COND_NA (7 chaves) e avaliar_condicoes_kanban devolve as 61 chaves", async () => {
    await withTx(async (c) => {
      await garante910(c);
      const naSql = (await um<{ ks: string[] }>(c, "SELECT public._kanban_cond_na_comprado() AS ks")).ks;
      expect([...naSql].sort()).toEqual([...REVENDA_COND_NA].sort());
      expect(naSql).toHaveLength(7);

      const id = await criaModelo(c, "revenda");
      await comoUsuario(c);
      const rpc = (
        await um<{ v: Record<string, boolean> }>(
          c,
          "SELECT public.avaliar_condicoes_kanban(ARRAY[$1::uuid]) -> $2 AS v",
          [id, id],
        )
      ).v;
      // Pós-F: `ajustes_prova_resolvidos` (62ª chave) vive na migration 999940, que fica POR CIMA da 999600; este teste roda SEM a 999600 (`garante910`),
      // logo sem a 999940. O teste das 62 chaves está em `kanban-ajustes-prova.test.ts`.
      const SEM_POSF = CONDICAO_KEYS.filter((k) => k !== "ajustes_prova_resolvidos");
      expect(Object.keys(rpc).sort()).toEqual([...SEM_POSF].sort());
      expect(SEM_POSF).toHaveLength(61);
    });
  });

  it("PA (revenda) e PI (importado) recebem true em todas as 7 chaves de _kanban_cond_na_comprado(); interno recebe false", async () => {
    await withTx(async (c) => {
      await garante910(c);
      // Liga todos os modulos para garantir que o true venha de _kanban_cond_na_comprado() e nao de modulo desligado
      await semJwt(c, () =>
        c.query(
          `UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{"criacao":true,"entrada_saida":true,"producao":true,"produto_acabado":true,"produto_importado":true}'::jsonb WHERE tenant_id = $1`,
          [T],
        ),
      );
      const mInt = await criaModelo(c, "interno");
      const mRev = await criaModelo(c, "revenda");
      const mImp = await criaModelo(c, "importado");

      const cInt = await avaliar(c, mInt);
      const cRev = await avaliar(c, mRev);
      const cImp = await avaliar(c, mImp);

      for (const k of REVENDA_COND_NA) {
        expect(cInt[k], `interno.${k}`).toBe(false);
        expect(cRev[k], `revenda.${k}`).toBe(true);
        expect(cImp[k], `importado.${k}`).toBe(true);
      }
      // Condicoes que EXISTEM em PA/PI continuam false ate serem preenchidas
      for (const k of [
        "subcolecao_preenchida", "lancamento_semana_preenchido", "mes_definido", "ano_definido",
        "ncm_preenchido", "titulo_pagina_preenchido", "keywords_preenchidas", "descricao_produto_preenchida",
        "peso_preenchido", "dimensoes_preenchidas", "lacrado_fechado", "fornecedor_definido",
        "ref_preenchida", "skus_gerados", "preco_atacado_preenchido", "preco_anterior_preenchido",
        "custo_fechado", "preco_varejo_fechado", "preco_atacado_fechado", "insumo_definido",
        "fotos_referencia_anexadas", "shooting_feito",
      ]) {
        expect(cRev[k], `revenda.${k} vazio`).toBe(false);
        expect(cImp[k], `importado.${k} vazio`).toBe(false);
      }
    });
  });

  it("todas as 23 novas condicoes avaliam false -> true corretamente (modelos, skus, insumos, shooting e fornecedor em interno/PA/PI)", async () => {
    await withTx(async (c) => {
      await garante910(c);
      await semJwt(c, () =>
        c.query(
          `UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{"criacao":true,"entrada_saida":true,"producao":true,"produto_acabado":true,"produto_importado":true}'::jsonb WHERE tenant_id = $1`,
          [T],
        ),
      );
      const mInt = await criaModelo(c, "interno");
      const mRev = await criaModelo(c, "revenda");
      const mImp = await criaModelo(c, "importado");

      const mes = (await um<{ id: string }>(c, "SELECT id FROM public.meses WHERE tenant_id = $1 LIMIT 1", [T])).id;
      const ano = (await um<{ id: string }>(c, "SELECT id FROM public.anos WHERE tenant_id = $1 LIMIT 1", [T])).id;
      const empresa = (await um<{ id: string }>(c, "SELECT id FROM public.empresas WHERE tenant_id = $1 LIMIT 1", [T])).id;
      const etiqueta = (await um<{ id: string }>(c, "SELECT id FROM public.etiquetas WHERE tenant_id = $1 LIMIT 1", [T])).id;
      const artigoComForn = (await um<{ id: string }>(c, "SELECT id FROM public.artigos WHERE tenant_id = $1 AND empresa_id IS NOT NULL LIMIT 1", [T])).id;

      // 1) Campos diretos de public.modelos (testando dimensoes parciais = false)
      await semJwt(c, () =>
        c.query(
          `UPDATE public.modelos
              SET subcolecao = 'Drop 1',
                  semana = '1',
                  mes_id = $2,
                  ano_id = $3,
                  ncm = '62044300',
                  titulo_pagina = 'Vestido Linho',
                  keywords = 'vestido, linho',
                  descricao_produto = 'Peca leve',
                  peso_kg = 0.350,
                  comprimento_cm = 30,
                  largura_cm = 20,
                  altura_cm = 0,
                  lacrado = true,
                  molde = 'M-101',
                  ref = 'REF-910',
                  preco_atacado = 120,
                  preco_anterior = 299.90,
                  custo_fechado_em = now(),
                  custo_fechado_por_nome = 'Teste',
                  preco_varejo_fechado_em = now(),
                  preco_varejo_fechado_por_nome = 'Teste',
                  preco_atacado_fechado_em = now(),
                  preco_atacado_fechado_por_nome = 'Teste',
                  fotos_referencia = ARRAY['ref/foto1.jpg']
            WHERE id = $1`,
          [mInt, mes, ano],
        ),
      );
      const parcial = await avaliar(c, mInt);
      expect(parcial.subcolecao_preenchida).toBe(true);
      expect(parcial.lancamento_semana_preenchido).toBe(true);
      expect(parcial.mes_definido).toBe(true);
      expect(parcial.ano_definido).toBe(true);
      expect(parcial.ncm_preenchido).toBe(true);
      expect(parcial.titulo_pagina_preenchido).toBe(true);
      expect(parcial.keywords_preenchidas).toBe(true);
      expect(parcial.descricao_produto_preenchida).toBe(true);
      expect(parcial.peso_preenchido).toBe(true);
      expect(parcial.dimensoes_preenchidas).toBe(false); // altura = 0!
      expect(parcial.lacrado_fechado).toBe(true);
      expect(parcial.molde_preenchido).toBe(true);
      expect(parcial.ref_preenchida).toBe(true);
      expect(parcial.preco_atacado_preenchido).toBe(true);
      expect(parcial.preco_anterior_preenchido).toBe(true);
      expect(parcial.custo_fechado).toBe(true);
      expect(parcial.preco_varejo_fechado).toBe(true);
      expect(parcial.preco_atacado_fechado).toBe(true);
      expect(parcial.fotos_referencia_anexadas).toBe(true);

      // Completa altura > 0 -> dimensoes_preenchidas = true
      await semJwt(c, () => c.query("UPDATE public.modelos SET altura_cm = 5 WHERE id = $1", [mInt]));
      expect((await avaliar(c, mInt)).dimensoes_preenchidas).toBe(true);

      // 2) skus_gerados
      expect((await avaliar(c, mInt)).skus_gerados).toBe(false);
      await semJwt(c, () =>
        c.query(
          `INSERT INTO public.modelo_skus (tenant_id, modelo_id, variante_key, tamanho_key, sku)
           VALUES ($1, $2, gen_random_uuid(), 'P', 'REF910-BR-P')`,
          [T, mInt],
        ),
      );
      expect((await avaliar(c, mInt)).skus_gerados).toBe(true);

      // 3) insumo_definido
      expect((await avaliar(c, mInt)).insumo_definido).toBe(false);
      await semJwt(c, () =>
        c.query(
          `INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id)
           VALUES ($1, $2, $3)`,
          [T, mInt, etiqueta],
        ),
      );
      expect((await avaliar(c, mInt)).insumo_definido).toBe(true);

      // 4) shooting_feito (foto: false -> false; foto: true -> true)
      expect((await avaliar(c, mInt)).shooting_feito).toBe(false);
      const cadId = await semJwt(c, async () =>
        (await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id`, [T, mInt])).id,
      );
      const cqId = await semJwt(c, async () =>
        (await um<{ id: string }>(
          c,
          `INSERT INTO public.controle_qualidade (tenant_id, cad_id, shooting_variantes) VALUES ($1, $2, '{"1": {"foto": false, "data": "2026-12-20"}}'::jsonb) RETURNING id`,
          [T, cadId],
        )).id,
      );
      expect((await avaliar(c, mInt)).shooting_feito).toBe(false);
      await semJwt(c, () =>
        c.query(
          `UPDATE public.controle_qualidade SET shooting_variantes = '{"1": {"foto": true, "data": "2026-12-20"}}'::jsonb WHERE id = $1`,
          [cqId],
        ),
      );
      expect((await avaliar(c, mInt)).shooting_feito).toBe(true);

      // 5) fornecedor_definido em interno (Tecido 1), PA (produtos_acabados) e PI (produtos_importados)
      const mIntForn = await criaModelo(c, "interno");
      expect((await avaliar(c, mIntForn)).fornecedor_definido).toBe(false);
      await semJwt(c, () =>
        c.query(
          `INSERT INTO public.modelo_tecidos (modelo_id, tipo, numero, artigo_id) VALUES ($1, 'tecido', 1, $2)`,
          [mIntForn, artigoComForn],
        ),
      );
      expect((await avaliar(c, mIntForn)).fornecedor_definido).toBe(true);

      expect((await avaliar(c, mRev)).fornecedor_definido).toBe(false);
      await semJwt(c, () =>
        c.query(
          `INSERT INTO public.produtos_acabados (tenant_id, modelo_id, nome, empresa_id) VALUES ($1, $2, 'PA Forn', $3)`,
          [T, mRev, empresa],
        ),
      );
      expect((await avaliar(c, mRev)).fornecedor_definido).toBe(true);

      expect((await avaliar(c, mImp)).fornecedor_definido).toBe(false);
      await semJwt(c, () =>
        c.query(
          `INSERT INTO public.produtos_importados (tenant_id, modelo_id, nome, empresa_id) VALUES ($1, $2, 'PI Forn', $3)`,
          [T, mImp, empresa],
        ),
      );
      expect((await avaliar(c, mImp)).fornecedor_definido).toBe(true);
    });
  });

  it("gatilhos de fila do Kanban enfileiram mudancas nas novas colunas de modelos, modelo_skus, modelo_etiquetas, PA e PI", async () => {
    await withTx(async (c) => {
      await garante910(c);
      await c.query(`SELECT set_config('app.kanban_chave', 'rpc', true)`);
      await c.query(`UPDATE public.tenant_config SET kanban_automatico = true WHERE tenant_id = $1`, [T]);
      await c.query(`SELECT set_config('app.kanban_chave', '', true)`);

      const mInt = await semJwt(c, async () =>
        (await um<{ id: string }>(
          c,
          `INSERT INTO public.modelos (tenant_id, nome, versao, origem, ordem_criacao_enviada) VALUES ($1, 'Fila Int', 1, 'interno', true) RETURNING id`,
          [T],
        )).id,
      );
      const mRev = await semJwt(c, async () =>
        (await um<{ id: string }>(
          c,
          `INSERT INTO public.modelos (tenant_id, nome, versao, origem, ordem_criacao_enviada) VALUES ($1, 'Fila PA', 1, 'revenda', true) RETURNING id`,
          [T],
        )).id,
      );
      const mImp = await semJwt(c, async () =>
        (await um<{ id: string }>(
          c,
          `INSERT INTO public.modelos (tenant_id, nome, versao, origem, ordem_criacao_enviada) VALUES ($1, 'Fila PI', 1, 'importado', true) RETURNING id`,
          [T],
        )).id,
      );

      const naFila = async (id: string) =>
        Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.kanban_recalculo_fila WHERE modelo_id = $1", [id])).n);
      const limpaFila = () => c.query("DELETE FROM public.kanban_recalculo_fila WHERE tenant_id = $1", [T]);

      // Update de coluna nova em modelos (ncm)
      await limpaFila();
      await semJwt(c, () => c.query("UPDATE public.modelos SET ncm = '62044300' WHERE id = $1", [mInt]));
      expect(await naFila(mInt)).toBe(1);

      // Insert em modelo_skus
      await limpaFila();
      await semJwt(c, () =>
        c.query(
          `INSERT INTO public.modelo_skus (tenant_id, modelo_id, variante_key, tamanho_key, sku) VALUES ($1, $2, gen_random_uuid(), 'M', 'FILA-M')`,
          [T, mInt],
        ),
      );
      expect(await naFila(mInt)).toBe(1);

      // Insert em modelo_etiquetas
      const etiqueta = (await um<{ id: string }>(c, "SELECT id FROM public.etiquetas WHERE tenant_id = $1 LIMIT 1", [T])).id;
      await limpaFila();
      await semJwt(c, () =>
        c.query(`INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id) VALUES ($1, $2, $3)`, [T, mInt, etiqueta]),
      );
      expect(await naFila(mInt)).toBe(1);

      // Insert em produtos_acabados e produtos_importados
      const empresa = (await um<{ id: string }>(c, "SELECT id FROM public.empresas WHERE tenant_id = $1 LIMIT 1", [T])).id;
      await limpaFila();
      await semJwt(c, () =>
        c.query(`INSERT INTO public.produtos_acabados (tenant_id, modelo_id, nome, empresa_id) VALUES ($1, $2, 'PA Fila', $3)`, [T, mRev, empresa]),
      );
      expect(await naFila(mRev)).toBe(1);

      await limpaFila();
      await semJwt(c, () =>
        c.query(`INSERT INTO public.produtos_importados (tenant_id, modelo_id, nome, empresa_id) VALUES ($1, $2, 'PI Fila', $3)`, [T, mImp, empresa]),
      );
      expect(await naFila(mImp)).toBe(1);
    });
  });

  it("migration 910000: ida idempotente, ACLs, _down_drop recusa com ida viva, _down + _down_drop idempotentes e re-ida", async () => {
    await withTx(async (c) => {
      await garante910(c);
      // Idempotencia da ida
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_NA)).toBe(MD5.naDepois);
      expect(await md5Fn(c, SIG_CORE)).toBe(MD5.coreDepois);
      expect(await md5Fn(c, SIG_MAPA)).toBe(MD5.mapaDepois);

      // ACLs: revogadas de PUBLIC, anon, authenticated; service_role ok
      for (const sig of [SIG_NA, SIG_CORE, SIG_MAPA]) {
        const acl = await um<{ anon: boolean; auth: boolean; svc: boolean; pub: boolean }>(
          c,
          `SELECT has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
                  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', p.oid, 'EXECUTE') AS svc,
                  exists(select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where x.grantee = 0) AS pub
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
          [sig],
        );
        expect(acl, sig).toEqual({ anon: false, auth: false, svc: true, pub: false });
      }

      // _down_drop recusa enquanto a ida esta viva
      await expect(aplicarArquivo(c, DOWN_DROP)).rejects.toThrow(/req910_dd: rode 20261231910000_down antes/);

      // _down (idempotente) -> restaura md5s ANTES (funcao auxiliar e gatilhos ficam)
      await aplicarArquivo(c, DOWN);
      await aplicarArquivo(c, DOWN);
      expect(await md5Fn(c, SIG_CORE)).toBe(MD5.coreAntes);
      expect(await md5Fn(c, SIG_MAPA)).toBe(MD5.mapaAntes);
      expect(await md5Fn(c, SIG_NA)).toBe(MD5.naDepois);

      // _down_drop (idempotente) -> remove funcao auxiliar e gatilhos
      await aplicarArquivo(c, DOWN_DROP);
      await aplicarArquivo(c, DOWN_DROP);
      expect(await md5Fn(c, SIG_NA)).toBeNull();

      // re-ida recria tudo do zero com md5s exatos
      await aplicarArquivo(c, MIG);
      expect(await md5Fn(c, SIG_NA)).toBe(MD5.naDepois);
      expect(await md5Fn(c, SIG_CORE)).toBe(MD5.coreDepois);
      expect(await md5Fn(c, SIG_MAPA)).toBe(MD5.mapaDepois);
    });
  });
});
