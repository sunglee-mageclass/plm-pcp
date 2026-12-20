// Importar fotos por cor — anti-drift do catálogo de SKU "até a cor" contra o nível 2 do Exportar.
// O catálogo (src/lib/import/fotos-cor/catalogo.ts) é montado no navegador; o Exportar (`_exportar_produtos_core`,
// campo `ref_sku`, nível 2) é a fonte da verdade do que a loja chama de "SKU até a cor". Para TODA loja com formato de
// SKU, todo SKU até a cor que o Exportar entrega tem de estar no catálogo do mesmo produto. O inverso não vale: o Exportar
// só lista a cor que tem grade, o catálogo lista toda cor do produto (decisão do plano: cor sem grade entra).
//
// Roda SÓ na cópia local (txn revertida). Rode com:
//   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/fotos-cor-catalogo-antidrift.test.ts
// (sem a DATABASE_URL, o `db.ts` usa a cópia local; banco remoto só com ALLOW_REMOTE_DB=1 — o teste também exige `ehBancoLocal()`.)
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { ehBancoLocal, hasDb, TENANT_TESTE, withTx } from "./db";
import { montarCatalogo, type DadosCatalogo, type ParCor } from "@/lib/import/fotos-cor/catalogo";
import { normalizarRefSku, normalizarSigla } from "@/lib/sku-montar";

type Linha = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- linhas cruas do driver pg

const consulta = async (c: Client, sql: string, params: unknown[] = []): Promise<Linha[]> =>
  (await c.query(sql, params)).rows;

/** O `DadosCatalogo` da loja lido por SQL (como postgres, sempre filtrado por tenant_id), com as 3 origens. */
async function dadosDoBanco(c: Client, tenantId: string): Promise<DadosCatalogo> {
  const [cfg] = await consulta(
    c,
    `SELECT sku_config, tamanhos_sku FROM public.tenant_config WHERE tenant_id = $1`,
    [tenantId],
  );
  const modelos = await consulta(
    c,
    `SELECT id, nome, ref, origem, versao, modelo_base_id, status_planejamento, status_desenvolvimento
       FROM public.modelos WHERE tenant_id = $1 ORDER BY id`,
    [tenantId],
  );
  // Tecido 1 (tipo 'tecido', numero 1) de todo modelo da loja: 1 linha por linha de Tecido 1, com as cores das variantes e o fornecedor do artigo
  const tecido1 = await consulta(
    c,
    `SELECT mt.modelo_id,
            ar.empresa_id,
            coalesce(jsonb_agg(jsonb_build_object('cor_id', vt.cor_id, 'cor_apelido_id', vt.cor_apelido_id)
                               ORDER BY mtv.ordem, mtv.id) FILTER (WHERE vt.id IS NOT NULL), '[]'::jsonb) AS cores
       FROM public.modelo_tecidos mt
       JOIN public.modelos m ON m.id = mt.modelo_id AND m.tenant_id = $1
       LEFT JOIN public.artigos ar ON ar.id = mt.artigo_id AND ar.tenant_id = $1
       LEFT JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
       LEFT JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
      WHERE mt.tipo = 'tecido' AND mt.numero = 1
      GROUP BY mt.id, mt.modelo_id, ar.empresa_id ORDER BY mt.id`,
    [tenantId],
  );
  const acabados = await consulta(
    c,
    `SELECT pa.modelo_id, 'revenda'::text AS origem, pa.empresa_id,
            coalesce(jsonb_agg(jsonb_build_object('cor_id', pv.cor_id, 'cor_apelido_id', pv.cor_apelido_id)
                               ORDER BY pv.ordem, pv.id) FILTER (WHERE pv.id IS NOT NULL), '[]'::jsonb) AS cores
       FROM public.produtos_acabados pa
       LEFT JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
      WHERE pa.tenant_id = $1 AND pa.modelo_id IS NOT NULL
      GROUP BY pa.id, pa.modelo_id, pa.empresa_id ORDER BY pa.id`,
    [tenantId],
  );
  const importados = await consulta(
    c,
    `SELECT pi.modelo_id, 'importado'::text AS origem, pi.empresa_id,
            coalesce(jsonb_agg(jsonb_build_object('cor_id', iv.cor_id, 'cor_apelido_id', iv.cor_apelido_id)
                               ORDER BY iv.ordem, iv.id) FILTER (WHERE iv.id IS NOT NULL), '[]'::jsonb) AS cores
       FROM public.produtos_importados pi
       LEFT JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
      WHERE pi.tenant_id = $1 AND pi.modelo_id IS NOT NULL
      GROUP BY pi.id, pi.modelo_id, pi.empresa_id ORDER BY pi.id`,
    [tenantId],
  );
  const cores = await consulta(
    c,
    `SELECT id, nome, sigla_sku FROM public.cores WHERE tenant_id = $1 ORDER BY id`,
    [tenantId],
  );
  const apelidos = await consulta(
    c,
    `SELECT id, nome, sigla_sku FROM public.cores_apelido WHERE tenant_id = $1 ORDER BY id`,
    [tenantId],
  );
  const temSiglaEmp = (await consulta(
    c,
    `SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'empresas' AND column_name = 'sigla_sku') AS ok`,
  ))[0]?.ok === true;
  const empresas = temSiglaEmp
    ? await consulta(
        c,
        `SELECT id, nome_fantasia, sigla_sku FROM public.empresas WHERE tenant_id = $1 ORDER BY id`,
        [tenantId],
      )
    : [];
  return {
    skuConfig: cfg?.sku_config ?? null,
    tamanhosSku: cfg?.tamanhos_sku ?? null,
    modelos: modelos as DadosCatalogo["modelos"],
    tecido1: tecido1 as DadosCatalogo["tecido1"],
    produtos: [...acabados, ...importados] as DadosCatalogo["produtos"],
    cores: cores as DadosCatalogo["cores"],
    apelidos: apelidos as DadosCatalogo["apelidos"],
    empresas: empresas as DadosCatalogo["empresas"],
  };
}

/** Nível 2 do Exportar (o campo `ref_sku`): 1 linha por cor com `_variante_ordem`; as linhas sem ele são a do produto. */
async function nivel2(
  c: Client,
  tenantId: string,
): Promise<{ modeloId: string; refSku: string | null }[]> {
  const [r] = await consulta(
    c,
    `SELECT public._exportar_produtos_core($1::uuid, NULL, NULL, ARRAY['ref_sku']::text[], ARRAY['2']::text[], NULL, 0) AS j`,
    [tenantId],
  );
  const linhas = r.j.niveis["2"] as Linha[];
  return linhas
    .filter((l) => "_variante_ordem" in l && l._variante_ordem !== null)
    .map((l) => ({
      modeloId: String(l._modelo_id),
      refSku: typeof l.ref_sku === "string" && l.ref_sku.trim() !== "" ? l.ref_sku : null,
    }));
}

/**
 * Compara o catálogo montado dos dados com o nível 2 do Exportar. Devolve o que quebra a regra "contido em"
 * (SKU do Exportar ausente do catálogo do mesmo produto), a regra "produto sem REF não tem item" e a regra "o que o
 * catálogo tem a mais é cor sem grade", e quanto foi comparado (para o teste provar que a comparação não ficou vazia).
 *
 * "A mais" = item do catálogo que o Exportar não lista. O Exportar parte de `_skus_calc_ref_tipo`, que só devolve a
 * variante que tem quantidade de grade (soma > 0); por isso um item "a mais" tem de não ter nenhuma linha lá
 * (`soNoCatalogoComGrade` lista os que têm: seria deriva de verdade, não cor sem grade).
 */
async function compara(c: Client, tenantId: string, dados: DadosCatalogo) {
  const catalogo = montarCatalogo(dados);
  const doCatalogo = new Map<string, Set<string>>();
  for (const i of catalogo.itens) {
    const s = doCatalogo.get(i.modeloId) ?? new Set<string>();
    s.add(i.skuCor);
    doCatalogo.set(i.modeloId, s);
  }
  const refDe = new Map(dados.modelos.map((m) => [m.id, m.ref]));
  const semRef = new Set(
    dados.modelos.filter((m) => normalizarRefSku(m.ref) === "").map((m) => m.id),
  );

  const faltantes: { modeloId: string; ref: string | null; sku: string }[] = [];
  let comparados = 0;
  const sqlSkus = new Set<string>(); // `${modelo}|${sku}` de tudo que o Exportar lista
  for (const l of await nivel2(c, tenantId)) {
    if (l.refSku !== null) sqlSkus.add(`${l.modeloId}|${l.refSku}`);
    if (l.refSku === null || semRef.has(l.modeloId)) continue; // sem REF o Exportar devolve só a sigla da cor: fora de comparação
    comparados++;
    if (!doCatalogo.get(l.modeloId)?.has(l.refSku))
      faltantes.push({ modeloId: l.modeloId, ref: refDe.get(l.modeloId) ?? null, sku: l.refSku });
  }
  const comItemSemRef = [...semRef].filter((id) => doCatalogo.has(id));
  return {
    catalogo,
    comparados,
    faltantes,
    comItemSemRef,
    ...(await soNoCatalogo(c, catalogo, sqlSkus)),
  };
}

/** Os itens do catálogo que o Exportar não lista e, deles, os que mesmo assim têm variante com grade (deveria ser nenhum). */
async function soNoCatalogo(
  c: Client,
  catalogo: ReturnType<typeof montarCatalogo>,
  sqlSkus: Set<string>,
) {
  const aMais = catalogo.itens.filter((i) => !sqlSkus.has(`${i.modeloId}|${i.skuCor}`));
  const soNoCatalogoComGrade: string[] = [];
  const tipoDe = new Map<string, { ref: string | null; tipo: string }>();
  for (const i of aMais) {
    let m = tipoDe.get(i.modeloId);
    if (!m) {
      [m] = (await consulta(
        c,
        `SELECT ref, coalesce(tamanho_tipo, 'letra') AS tipo FROM public.modelos WHERE id = $1`,
        [i.modeloId],
      )) as { ref: string | null; tipo: string }[];
      tipoDe.set(i.modeloId, m);
    }
    const [r] = await consulta(
      c,
      `SELECT EXISTS (SELECT 1 FROM public._skus_calc_ref_tipo($1::uuid, $2, $3) k
                       WHERE k.variante_key = public._sku_variante_key($4::uuid, $5::uuid)) AS tem_grade`,
      [i.modeloId, m.ref, m.tipo, i.corId, i.corApelidoId],
    );
    if (r.tem_grade) soNoCatalogoComGrade.push(`${i.nome} (${i.modeloId}) ${i.skuCor}`);
  }
  return { soNoCatalogo: aMais.length, soNoCatalogoComGrade };
}

const sigla = (lista: { id: string; sigla_sku: string | null }[], id: string | null) =>
  (id && normalizarSigla(lista.find((x) => x.id === id)?.sigla_sku)) || "";

describe.skipIf(!(hasDb && ehBancoLocal()))(
  "Importar fotos por cor — catálogo × nível 2 do Exportar (anti-drift)",
  () => {
    it("toda loja com formato de SKU: o SKU do Exportar está no catálogo; produto sem REF não tem item", async () => {
      await withTx(async (c) => {
        const lojas = await consulta(
          c,
          `SELECT t.id, t.nome FROM public.tenants t JOIN public.tenant_config tc ON tc.tenant_id = t.id WHERE tc.sku_config IS NOT NULL ORDER BY t.nome`,
        );
        expect(lojas.length).toBeGreaterThanOrEqual(3); // Ave Rara, Delight e Loja Teste na cópia

        const comparadosPorLoja: Record<string, number> = {};
        for (const loja of lojas) {
          const r = await compara(c, loja.id, await dadosDoBanco(c, loja.id));
          expect(r.faltantes, `${loja.nome}: SKU do Exportar fora do catálogo`).toEqual([]);
          expect(r.comItemSemRef, `${loja.nome}: produto sem REF com item no catálogo`).toEqual([]);
          expect(
            r.soNoCatalogoComGrade,
            `${loja.nome}: item que o Exportar não lista mas que tem grade (deriva)`,
          ).toEqual([]);
          comparadosPorLoja[loja.nome] = r.comparados;
          if (loja.nome === "Ave Rara") {
            expect(r.catalogo.bloqueio).toBeNull();
            // sanidade: ~1.389 itens no catálogo da cópia (medido): ~1.246 batem com as linhas do Exportar e os ~143 só-do-catálogo
            // são as cores sem grade, que o Exportar não lista (1.389 = 1.246 + 143)
            expect(r.catalogo.itens.length).toBeGreaterThanOrEqual(1200);
            // a checagem das cores sem grade não pode ter ficado vazia: existem itens que só o catálogo tem
            expect(r.soNoCatalogo).toBeGreaterThan(0);
          }
        }
        // a comparação não pode ter ficado vazia onde há produto com REF e cor com sigla
        expect(comparadosPorLoja["Ave Rara"]).toBeGreaterThanOrEqual(1000);
        expect(comparadosPorLoja["Loja Teste"]).toBeGreaterThanOrEqual(1);
      });
    }, 180_000);

    // Formatos que nenhuma loja da cópia usa, aplicados à Loja Teste SÓ dentro desta transação (rollback ao fim). Sem claims
    // de usuário (como migration/psql): o gatilho de `tenant_config` valida o formato e as guardas de JWT não entram.
    const FORMATOS = [
      {
        nome: "tamanho no meio",
        cfg: {
          partes: ["ref", "tamanho", "cor_base"],
          separadores: { "ref|tamanho": "-", "tamanho|cor_base": "_" },
        },
        tamanhoNoMeio: true,
        esperado: (ref: string, cor: string) => `${ref}_${cor}`,
      },
      {
        nome: "tamanho no início",
        cfg: {
          partes: ["tamanho", "ref", "cor_base", "cor_apelido"],
          separadores: { "tamanho|ref": "-", "ref|cor_base": ".", "cor_base|cor_apelido": "-" },
        },
        tamanhoNoMeio: true,
        esperado: (ref: string, cor: string, apelido: string) =>
          `${ref}.${cor}${apelido ? `-${apelido}` : ""}`,
      },
      {
        nome: "separadores -",
        cfg: {
          partes: ["ref", "cor_base", "cor_apelido", "tamanho"],
          separadores: {
            "ref|cor_base": "-",
            "cor_base|cor_apelido": "-",
            "cor_apelido|tamanho": "-",
          },
        },
        tamanhoNoMeio: false,
        esperado: (ref: string, cor: string, apelido: string) =>
          `${ref}-${cor}${apelido ? `-${apelido}` : ""}`,
      },
      {
        nome: "tamanho entre a cor e o apelido",
        cfg: {
          partes: ["ref", "cor_base", "tamanho", "cor_apelido"],
          separadores: { "ref|cor_base": "-", "cor_base|tamanho": "/", "tamanho|cor_apelido": "." },
        },
        tamanhoNoMeio: true,
        esperado: (ref: string, cor: string, apelido: string) =>
          `${ref}-${cor}${apelido ? `.${apelido}` : ""}`,
      },
    ];

    it.each(FORMATOS)(
      "formato sintético ($nome) na Loja Teste: contido no Exportar e com o texto esperado",
      async (f) => {
        await withTx(async (c) => {
          await c.query(
            `UPDATE public.tenant_config SET sku_config = $2::jsonb WHERE tenant_id = $1`,
            [TENANT_TESTE, JSON.stringify(f.cfg)],
          );
          // o gatilho do banco normaliza o formato: o teste lê de volta o que ficou gravado
          const dados = await dadosDoBanco(c, TENANT_TESTE);
          expect((dados.skuConfig as { partes: string[] }).partes).toEqual(f.cfg.partes);

          const r = await compara(c, TENANT_TESTE, dados);
          expect(r.catalogo.bloqueio).toBeNull();
          expect(r.catalogo.tamanhoNoMeio).toBe(f.tamanhoNoMeio);
          expect(r.faltantes, "SKU do Exportar fora do catálogo").toEqual([]);
          expect(r.comItemSemRef).toEqual([]);
          expect(r.soNoCatalogoComGrade, "item sem linha no Exportar mas com grade").toEqual([]);
          expect(r.comparados).toBeGreaterThanOrEqual(1); // a comparação não pode ter ficado vazia
          // o separador cor_base|cor_apelido só é exercitado se algum item tem apelido COM sigla
          if (f.cfg.partes.includes("cor_apelido")) {
            expect(r.catalogo.itens.some((i) => sigla(dados.apelidos, i.corApelidoId) !== "")).toBe(
              true,
            );
          }

          // o texto do SKU até a cor segue o formato (refeito aqui por fora do resolvedor, a partir das siglas do cadastro)
          expect(r.catalogo.itens.length).toBeGreaterThanOrEqual(1);
          for (const i of r.catalogo.itens) {
            const cor = sigla(dados.cores, i.corId);
            const apelido = sigla(dados.apelidos, i.corApelidoId);
            expect(i.skuCor, `${i.nome} · ${i.corNome}`).toBe(
              f.esperado(normalizarRefSku(i.ref), cor, apelido),
            );
          }
        });
      },
      120_000,
    );

    it("formato sintético com parte fornecedor na Loja Teste: contido no Exportar e com o código do fornecedor", async () => {
      await withTx(async (c) => {
        const temForn = (await consulta(
          c,
          `SELECT to_regprocedure('public._sku_fornecedor_modelo(uuid)') IS NOT NULL AS ok`,
        ))[0]?.ok === true;
        if (!temForn) return;

        // Cadastra código em todos os fornecedores da Loja Teste que estejam sem código para exercitar o catálogo inteiro
        await c.query(
          `UPDATE public.empresas SET sigla_sku = coalesce(sigla_sku, 'F' || upper(left(replace(id::text, '-', ''), 4))) WHERE tenant_id = $1`,
          [TENANT_TESTE],
        );
        const cfg = {
          partes: ["fornecedor", "ref", "cor_base", "tamanho"],
          separadores: { "fornecedor|ref": "-", "ref|cor_base": "-", "cor_base|tamanho": "-" },
        };
        await c.query(
          `UPDATE public.tenant_config SET sku_config = $2::jsonb WHERE tenant_id = $1`,
          [TENANT_TESTE, JSON.stringify(cfg)],
        );
        const dados = await dadosDoBanco(c, TENANT_TESTE);
        const r = await compara(c, TENANT_TESTE, dados);
        expect(r.catalogo.bloqueio).toBeNull();
        expect(r.faltantes, "SKU do Exportar com fornecedor fora do catálogo").toEqual([]);
        expect(r.comItemSemRef).toEqual([]);
        expect(r.soNoCatalogoComGrade, "item com fornecedor sem linha no Exportar mas com grade").toEqual([]);
        expect(r.comparados).toBeGreaterThanOrEqual(1);
      });
    }, 120_000);
  },
);
