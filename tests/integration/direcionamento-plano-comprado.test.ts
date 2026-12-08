/**
 * Reforma do Direcionamento (rework, Task 1) — `direcionamento_plano_modelo` passa a devolver o PLANO tambem do produto COMPRADO
 * (revenda/importado), lendo `produto_acabado_variantes.distribuicao` / `produto_importado_variantes.distribuicao`
 * (forma {loja_id: {base, grades{tam:q}, manuais, ocultas?}}, 20261223100000_dist_pa_pi). Antes: plano NULL + motivo 'comprado'.
 * Migration: supabase/migrations/20261225100000_direcionamento_plano_comprado.sql (inverso em supabase/rollback/).
 *
 * SO na COPIA LOCAL (DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres), com a migration JA aplicada (psql -f).
 * Cada teste em BEGIN...ROLLBACK; nenhuma migration/DDL dentro da txn — o teste so cria dados (via _salvar_produto_*_core) e chama a RPC.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semJwt, um, TENANT_TESTE } from "./db";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261225100000_direcionamento_plano_comprado.sql";
const INV = "supabase/rollback/20261225100000_direcionamento_plano_comprado_down.sql";
const SIG = "public._direcionamento_plano_modelo_core(uuid,uuid)";
const MD5_ANTES = "f7d64d00d6219b56e2caec24252e3590";
const MD5_DEPOIS = "274161a52bf6f063cd174acb182e822a";
const T = TENANT_TESTE;
const LOCAL = hasDb && ehBancoLocal();
const ler = (rel: string) => readFileSync(ROOT + rel, "utf8");

// --------------------------------- estatico (sem banco) ---------------------------------
describe("plano do comprado — arquivos (estatico)", () => {
  it("ida e inverso carregam os 2 md5 (antes/depois) e o inverso devolve o comprado a plano NULL + 'comprado'", () => {
    const m = ler(MIG);
    const v = ler(INV);
    for (const t of [m, v]) {
      expect(t).toContain(MD5_ANTES);
      expect(t).toContain(MD5_DEPOIS);
      expect(t).toContain("CREATE OR REPLACE FUNCTION public._direcionamento_plano_modelo_core");
    }
    expect(m).toContain("produto_acabado_variantes");
    expect(m).toContain("produto_importado_variantes");
    expect(v).toContain("'plano', NULL, 'motivo_sem_plano', 'comprado'");
    expect(m).not.toContain("'motivo_sem_plano', 'comprado'");
  });
});

// --------------------------------- banco (copia local, migration aplicada) ---------------------------------
const LOJA_FANTASMA = "11111111-2222-4333-8444-555555555555"; // uuid valido que NAO existe em lojas_direcionamento
type Ctx = { grupo: string; cat: string; lojaA: string; lojaB: string; cor: string | null };

async function prepara(c: Client): Promise<Ctx> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL statement_timeout = '60s'");
  await comoUsuario(c);
  const r = await um<any>(
    c,
    `SELECT (SELECT id FROM public.grupos_produto WHERE tenant_id = $1 ORDER BY id LIMIT 1) AS grupo,
            (SELECT id FROM public.categorias_produto WHERE tenant_id = $1 ORDER BY id LIMIT 1) AS cat,
            (SELECT id FROM public.cores WHERE tenant_id = $1 ORDER BY id LIMIT 1) AS cor`,
    [T],
  );
  const lojas = (
    await c.query("SELECT id FROM public.lojas_direcionamento WHERE tenant_id = $1 ORDER BY is_default DESC, ordem NULLS LAST, id LIMIT 2", [T])
  ).rows.map((x) => x.id as string);
  expect(r.grupo && r.cat, "a copia precisa de 1 grupo e 1 categoria de produto na Loja Teste").toBeTruthy();
  expect(lojas.length, "a Loja Teste precisa de 2 lojas do Direcionamento na copia").toBe(2);
  return { grupo: r.grupo, cat: r.cat, lojaA: lojas[0], lojaB: lojas[1], cor: r.cor ?? null };
}

const dadosDe = (k: Ctx, qtd_total: number) => ({ nome: "PLANO-COMPRADO", grupo_id: k.grupo, categoria_id: k.cat, qtd_total });
const variante = (ordem: number, qtd: number, cor: string | null, dist?: Record<string, unknown>) => {
  const v: Record<string, unknown> = { ordem, peso: 1, qtd };
  if (cor) v.cor_id = cor;
  if (dist !== undefined) v.distribuicao = dist;
  return v;
};
const dist = (porLoja: Record<string, Record<string, number>>) =>
  Object.fromEntries(Object.entries(porLoja).map(([loja, grades]) => [loja, { base: 1, grades, manuais: [] }]));

const salvarPa = (c: Client, dados: Record<string, unknown>, variantes: unknown[]) =>
  um<{ id: string }>(c, "SELECT public._salvar_produto_acabado_core(NULL::uuid, $1::jsonb, $2::jsonb) AS id", [JSON.stringify(dados), JSON.stringify(variantes)]);
const salvarPi = (c: Client, dados: Record<string, unknown>, variantes: unknown[]) =>
  um<{ id: string }>(c, "SELECT public._salvar_produto_importado_core(NULL::uuid, $1::jsonb, $2::jsonb, '[]'::jsonb) AS id", [JSON.stringify(dados), JSON.stringify(variantes)]);

/** Cria o card (modelo, origem revenda|importado) e VINCULA o produto a ele (como o Sheet: o produto e salvo e depois recebe modelo_id). */
async function modeloDe(c: Client, tabela: "produtos_acabados" | "produtos_importados", pid: string): Promise<string> {
  const origem = tabela === "produtos_acabados" ? "revenda" : "importado";
  return semJwt(c, async () => {
    const mid = (
      await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, $3) RETURNING id", [T, `PLANO-COMPRADO ${origem}`, origem])
    ).id;
    const r = await c.query(`UPDATE public.${tabela} SET modelo_id = $2 WHERE id = $1`, [pid, mid]);
    expect(r.rowCount, `${tabela}: vinculo ao modelo`).toBe(1);
    return mid;
  });
}
async function plano(c: Client, modeloId: string): Promise<any> {
  return (await um<{ r: any }>(c, "SELECT public.direcionamento_plano_modelo($1::uuid) AS r", [modeloId])).r;
}

const CHAVES_PLANO = ["celulas", "lojas", "sem_correspondencia", "tamanho_tipo", "tamanhos", "variantes"];
const CHAVES_CELULA = ["grades", "loja_id", "variante_numero"];
const CHAVES_VARIANTE = ["apelido_nome", "cor_nome", "variante_numero", "variante_tecido_id"];
const CHAVES_LOJA = ["ativo", "is_default", "loja_id", "nome", "ordem"];
const ks = (o: object) => Object.keys(o).sort();
const celula = (p: any, loja: string, vnum: number) => p.celulas.find((x: any) => x.loja_id === loja && x.variante_numero === vnum);

function conferePlanoComprado(r: any, k: Ctx, kind: string) {
  expect(r.motivo_sem_plano, `${kind}: motivo`).toBeNull();
  expect(r.plano, `${kind}: plano nao-nulo`).not.toBeNull();
  const p = r.plano;
  expect(ks(p), `${kind}: shape do plano`).toEqual(CHAVES_PLANO);
  // lojas: so as 2 lojas validas (a fantasma e a chave nao-uuid foram saneadas)
  expect(p.lojas.map((l: any) => l.loja_id).sort()).toEqual([k.lojaA, k.lojaB].sort());
  for (const l of p.lojas) expect(ks(l)).toEqual(CHAVES_LOJA);
  // variantes: ordem 1 e 2 (a 3 nao tem distribuicao)
  expect(p.variantes.map((v: any) => v.variante_numero)).toEqual([1, 2]);
  for (const v of p.variantes) {
    expect(ks(v)).toEqual(CHAVES_VARIANTE);
    expect(v.variante_tecido_id).toBeNull();
  }
  // celulas: (A,1)(B,1)(A,2) e mais nada
  expect(p.celulas).toHaveLength(3);
  for (const x of p.celulas) expect(ks(x)).toEqual(CHAVES_CELULA);
  expect(celula(p, k.lojaA, 1).grades).toEqual({ P: 2, M: 3, G: 1 });
  expect(celula(p, k.lojaB, 1).grades).toEqual({ P: 4, M: 0 });
  expect(celula(p, k.lojaA, 2).grades).toEqual({ P: 5, G: 6 }); // 5.4 -> 5 (round) e 6
  expect(celula(p, k.lojaB, 2)).toBeUndefined();
  expect(p.sem_correspondencia).toEqual([]);
  expect(["letra", "numero"]).toContain(p.tamanho_tipo);
  expect(Array.isArray(p.tamanhos)).toBe(true);
}

function variantesComDist(k: Ctx) {
  return [
    variante(1, 6, k.cor, {
      ...dist({ [k.lojaA]: { P: 2, M: 3, G: 1 }, [k.lojaB]: { P: 4, M: 0 } }),
      [LOJA_FANTASMA]: { base: 1, grades: { P: 99 }, manuais: [] }, // loja inexistente -> ignorada
      "nao-e-uuid": { base: 1, grades: { P: 99 }, manuais: [] },     // chave que nao e uuid -> ignorada
    }),
    variante(2, 6, null, dist({ [k.lojaA]: { P: 5.4 as number, G: 6, GG: 100000000000 as number } })), // GG enorme e IGNORADO (>9 digitos)
    variante(3, 1, null), // sem distribuicao -> fica de fora do plano
  ];
}

describe.skipIf(!LOCAL)("plano do comprado — banco (copia local)", () => {
  it("migration aplicada: md5 vivo = DEPOIS; EXECUTE do _core negado a PUBLIC/anon/authenticated (inv. #9)", async () => {
    await withTx(async (c) => {
      const r = await um<any>(
        c,
        `SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m,
                has_function_privilege('public', to_regprocedure($1), 'EXECUTE') AS p,
                has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS a,
                has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS u`,
        [SIG],
      );
      expect(r.m).toBe(MD5_DEPOIS);
      expect({ p: r.p, a: r.a, u: r.u }).toEqual({ p: false, a: false, u: false });
    });
  });

  it("(a) REVENDA com distribuicao em 2 lojas: plano.celulas com os grades certos por (loja, ordem)", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const pid = (await salvarPa(c, dadosDe(k, 13), variantesComDist(k))).id;
      const mid = await modeloDe(c, "produtos_acabados", pid);
      expect((await um<any>(c, "SELECT origem FROM public.modelos WHERE id = $1", [mid])).origem).toBe("revenda");
      const r = await plano(c, mid);
      conferePlanoComprado(r, k, "revenda");
      if (k.cor) {
        const nome = (await um<any>(c, "SELECT nome FROM public.cores WHERE id = $1", [k.cor])).nome;
        expect(r.plano.variantes.find((v: any) => v.variante_numero === 1).cor_nome).toBe(nome);
      }
    });
  });

  it("(b) IMPORTADO com distribuicao em 2 lojas: idem", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const pid = (await salvarPi(c, dadosDe(k, 13), variantesComDist(k))).id;
      const mid = await modeloDe(c, "produtos_importados", pid);
      expect((await um<any>(c, "SELECT origem FROM public.modelos WHERE id = $1", [mid])).origem).toBe("importado");
      conferePlanoComprado(await plano(c, mid), k, "importado");
    });
  });

  it("(c) comprado SEM distribuicao: plano VAZIO (celulas []), sem erro, nunca plano NULL + 'comprado'", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      for (const [tab, salvar] of [
        ["produtos_acabados", salvarPa],
        ["produtos_importados", salvarPi],
      ] as const) {
        const pid = (await salvar(c, dadosDe(k, 4), [variante(1, 2, k.cor), variante(2, 2, null, {})])).id;
        const r = await plano(c, await modeloDe(c, tab, pid));
        expect(r.motivo_sem_plano, tab).not.toBe("comprado");
        expect(r.motivo_sem_plano, tab).toBe("sem_distribuicao");
        expect(r.plano, tab).not.toBeNull();
        expect(ks(r.plano), tab).toEqual(CHAVES_PLANO);
        expect(r.plano.celulas, tab).toEqual([]);
        expect(r.plano.variantes, tab).toEqual([]);
        expect(r.plano.lojas, tab).toEqual([]);
        expect(r.plano.sem_correspondencia, tab).toEqual([]);
      }
    });
  });

  it("comprado com distribuicao SO em loja inexistente/chave invalida: plano vazio (saneado), sem erro", async () => {
    await withTx(async (c) => {
      const k = await prepara(c);
      const pid = (await salvarPa(c, dadosDe(k, 2), [variante(1, 2, k.cor, { [LOJA_FANTASMA]: { base: 1, grades: { P: 2 }, manuais: [] } })])).id;
      const r = await plano(c, await modeloDe(c, "produtos_acabados", pid));
      expect(r.plano.celulas).toEqual([]);
      expect(r.plano.lojas).toEqual([]);
    });
  });

  it("(d) INTERNO: shape inalterado — com Plan. Tecido distribuido devolve o mesmo shape e as celulas do plano; sem slot = plano NULL + 'sem_plano_tecido'", async () => {
    await withTx(async (c) => {
      await prepara(c);
      // (d1) interno COM distribuicao no Plan. Tecido (qualquer um da Loja Teste na copia; sem ele, o caso e pulado com aviso)
      const alvo = (
        await c.query(
          `SELECT sl.modelo_id
             FROM public.plan_tecido_slots sl
             JOIN public.modelos m ON m.id = sl.modelo_id AND COALESCE(NULLIF(m.origem, ''), 'interno') = 'interno'
             JOIN public.plan_tecido_linhas l ON l.id = sl.linha_ref_id
             JOIN public.plan_tecido_subcolecoes s ON s.id = l.sub_id
             JOIN public.plan_tecido p ON p.id = s.plan_id AND p.colecao_id = m.colecao_id
             JOIN public.plan_tecido_materiais pm ON pm.slot_id = sl.id AND pm.tipo = 'tecido' AND pm.numero = 1
             JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id AND pv.distribuicao <> '{}'::jsonb
            WHERE sl.tenant_id = $1 AND m.tenant_id = $1 AND m.colecao_id IS NOT NULL
            ORDER BY sl.modelo_id LIMIT 1`,
          [T],
        )
      ).rows[0]?.modelo_id as string | undefined;
      if (alvo) {
        const r = await plano(c, alvo);
        expect(ks(r), "resposta").toEqual(["direcionados", "motivo_sem_plano", "plano", "subcolecao"]);
        if (r.plano) {
          expect(r.motivo_sem_plano).toBeNull();
          expect(ks(r.plano)).toEqual(CHAVES_PLANO);
          for (const x of r.plano.celulas) expect(ks(x)).toEqual(CHAVES_CELULA);
          for (const v of r.plano.variantes) expect(ks(v)).toEqual(CHAVES_VARIANTE);
          for (const l of r.plano.lojas) expect(ks(l)).toEqual(CHAVES_LOJA);
          // continua vindo de plan_tecido_variantes (nao do ramo do comprado): variante_tecido_id preenchido nas variantes do interno
          expect(r.plano.variantes.length).toBeGreaterThan(0);
          expect(r.plano.variantes.some((v: any) => v.variante_tecido_id !== null)).toBe(true);
        } else {
          expect(["sem_distribuicao", "sem_plano_tecido"]).toContain(r.motivo_sem_plano);
        }
      } else {
        console.warn("(d1) pulado: a copia nao tem modelo interno da Loja Teste com distribuicao no Plan. Tecido");
      }
      // (d2) interno SEM slot no Plan. Tecido da colecao dele: plano NULL + 'sem_plano_tecido' (ramo intocado)
      const sem = (
        await c.query(
          `SELECT m.id FROM public.modelos m
            WHERE m.tenant_id = $1 AND COALESCE(NULLIF(m.origem, ''), 'interno') = 'interno'
              AND NOT EXISTS (SELECT 1 FROM public.plan_tecido_slots sl WHERE sl.modelo_id = m.id)
            ORDER BY m.id LIMIT 1`,
          [T],
        )
      ).rows[0]?.id as string | undefined;
      if (sem) {
        const r = await plano(c, sem);
        expect(r.plano).toBeNull();
        expect(r.motivo_sem_plano).toBe("sem_plano_tecido");
      } else {
        console.warn("(d2) pulado: a copia nao tem modelo interno sem slot na Loja Teste");
      }
    });
  });
});
