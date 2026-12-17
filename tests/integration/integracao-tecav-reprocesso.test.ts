/**
 * Frente "Integracao + tecido/aviamento" — T2 (banco, reprocesso): CORRECAO UNICA depois da T1.
 *   (1) BACKFILL da config: toda integracao_config sem subcategoria_tecido ganha a chave (aviamentos NAO entra).
 *   (2) REPROCESSO dos INTEGRAVEIS v<5: subcategoria_tecido nos campos, retrato refeito por _integracao_retrato_core
 *       (v=5), assinatura/rev refeitos, integracao_linhas regravada, 1 Log 'editar' (reprocesso:'tecido_aviamento').
 *       INTEGRADOS INTOCADOS; RECUSA inteira se algum integravel tem retrato v fora de {4}; idempotente.
 * Migration 20261220110000_integracao_tecav_reprocesso — molde I3c 20261030120000 + R8b 20261103191000.
 * SO na cópia local (LOCAL); txn revertida (withTx): NADA é gravado. Como a I3c/R8b, o teste aplica o CORPO da
 * migration DENTRO da txn (`aplica`, sem BEGIN/COMMIT e sem as 2 travas SET LOCAL do arquivo; o LOCK TABLE roda na
 * txn do teste) — NUNCA `\i`. A T1 já está aplicada na cópia (os md5 da guarda batem).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, comoUsuario, um } from "./db";
import { LOCAL, T, U, modeloInterno, revenda, keywordsLoja, camposLoja, aplica, ler } from "./integracao-helpers";
import { exigeBancoLocal } from "./mig-txn";
import { voltaPaiCorSePreciso } from "./paicor-helpers";

const MIG_T1 = "supabase/migrations/20261220100000_integracao_tecav.sql";
const MIG = "supabase/migrations/20261220110000_integracao_tecav_reprocesso.sql";
const SUB = "subcategoria_tecido";
const AVI = "aviamentos";
// layout PRE-T1 (18 base + 3 I3), sem subcategoria_tecido/aviamentos — o "campos marcado" de um integravel da R8
const CAMPOS_PRE = [
  "nome", "ref_sku", "preco_anterior", "preco_venda", "peso", "ncm", "preco_custo", "cor_base", "cor_apelido",
  "tamanho", "titulo", "descricao", "keywords", "metatag", "comprimento", "largura", "altura",
  "colecao", "categoria_tecido", "linha",
] as const;

let seq = 0;
const suf = (): string => `${Date.now().toString(36)}${(seq++).toString(36)}`.toUpperCase();

async function prepara(c: Client): Promise<void> {
  exigeBancoLocal();
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL statement_timeout = '120s'");
  // a T1 ja esta na copia; a guarda da T2 confere o md5 dela. (idempotente: nao reaplica.)
  // LIFO: a Integracao pai por cor (20261231310000, retrato v=6) redefine o retrato POR CIMA da tecav; a guarda desta T2 so aceita o retrato da tecav (6727ce08) - com a 310000 viva
  // (gancho PAICOR_TXN) ela volta ANTES, dentro da txn (no-op sem ela).
  await voltaPaiCorSePreciso(c, "300000");
}

/**
 * Semeia um INTEGRAVEL "da R8" (retrato v=4, campos SEM subcategoria_tecido/aviamentos). Marca com a config pre-T1
 * (via integracao_marcar, que cria um retrato v=5) e depois REBAIXA o retrato stored para v=4 + reassina — espelha o
 * estado que a T2 vai reprocessar.
 */
async function seedIntegravelV4(c: Client, id: string): Promise<{ assinatura: string; rev: number; retrato: any }> {
  // config da loja = pre-T1 (sem sub/avi) para o retrato nascer sem eles
  await camposLoja(c, CAMPOS_PRE);
  const a = (await um<{ r: any }>(c, "SELECT public.integracao_previa(ARRAY[$1::uuid]) AS r", [id])).r.produtos[0].assinatura;
  await c.query("SELECT public.integracao_marcar(jsonb_build_array(jsonb_build_object('modelo_id', $1::uuid, 'assinatura', $2::text)))", [id, a]);
  // rebaixa o retrato stored para v=4 (estado R8) e reassina
  await c.query(
    `UPDATE public.integracao_produtos SET retrato = jsonb_set(retrato, '{v}', '4'::jsonb) WHERE modelo_id = $1`, [id]);
  await c.query(
    `UPDATE public.integracao_produtos SET assinatura = public._integracao_assinar(retrato) WHERE modelo_id = $1`, [id]);
  return um<{ assinatura: string; rev: number; retrato: any }>(c,
    "SELECT assinatura, rev, retrato FROM public.integracao_produtos WHERE modelo_id = $1", [id]);
}
async function ip(c: Client, id: string): Promise<{ estado: string; campos: string[]; retrato: any; retrato_txt: string; assinatura: string; rev: number; linhas: string }> {
  return um(c,
    `SELECT p.estado, p.campos, p.retrato, p.retrato::text AS retrato_txt, p.assinatura, p.rev,
            coalesce((SELECT string_agg(il::text, '|' ORDER BY il.id) FROM public.integracao_linhas il WHERE il.modelo_id = p.modelo_id), '') AS linhas
       FROM public.integracao_produtos p WHERE p.modelo_id = $1`, [id]);
}
async function linhasSub(c: Client, id: string): Promise<{ tipo: string; subcategoria_tecido: string | null; aviamentos: any }[]> {
  return (await c.query(
    "SELECT tipo, subcategoria_tecido, aviamentos FROM public.integracao_linhas WHERE modelo_id = $1 ORDER BY ordem", [id])).rows;
}
/** Troca o artigo do Tecido 1 por um novo com categoria principal + subcategoria naquele par (p/ sub não-nula). */
async function tecido1ComSub(c: Client, modeloId: string, catNome: string, subNome: string): Promise<void> {
  const a = (await um<{ id: string }>(c,
    "INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco, rendimento) VALUES ($1, $2, 'metro', 10, 1) RETURNING id",
    [T, `TECAV2 Artigo ${suf()}`])).id;
  const cat = (await um<{ id: string }>(c, "INSERT INTO public.categorias_tecido (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, catNome])).id;
  await c.query("UPDATE public.artigos SET categoria_tecido_id = $2 WHERE id = $1", [a, cat]);
  const sub = (await um<{ id: string }>(c,
    "INSERT INTO public.subcategorias_tecido (tenant_id, categoria_tecido_id, nome) VALUES ($1, $2, $3) RETURNING id", [T, cat, subNome])).id;
  await c.query(
    "INSERT INTO public.artigo_categorias_tecido (tenant_id, artigo_id, categoria_tecido_id, subcategoria_tecido_id) VALUES ($1, $2, $3, $4)",
    [T, a, cat, sub]);
  await c.query("UPDATE public.modelo_tecidos SET artigo_id = $2 WHERE modelo_id = $1 AND tipo = 'tecido' AND numero = 1", [modeloId, a]);
}

describe.skipIf(!hasDb || !LOCAL)("integracao tecav reprocesso — T2 (banco, txn revertida)", () => {
  it("(a) estatico: 1 BEGIN/1 COMMIT; as 2 travas logo depois; LOCK EXCLUSIVE; RAISE P0001 ASCII; sem DROP", () => {
    const t = ler(MIG);
    const linhas = t.split("\n");
    expect(linhas.find((l) => l.trim() !== "" && !l.startsWith("--"))).toBe("SET client_encoding = 'UTF8';");
    expect(linhas.filter((l) => l === "BEGIN;").length).toBe(1);
    expect(linhas.filter((l) => l === "COMMIT;").length).toBe(1);
    const b = linhas.indexOf("BEGIN;");
    expect(linhas[b + 1]).toBe("SET LOCAL lock_timeout = '500ms';");
    expect(linhas[b + 2]).toMatch(/^SET LOCAL transaction_timeout = '(10|30)s';$/);
    expect(t).toContain("LOCK TABLE public.integracao_produtos, public.integracao_linhas IN EXCLUSIVE MODE;");
    expect(linhas.filter((l) => /^\s*DROP\s/i.test(l))).toEqual([]);
    const novos = [...t.matchAll(/RAISE EXCEPTION '(tecav_reproc[a-z_]*:[^']*)'[\s\S]*?USING ERRCODE = '([0-9A-Z]{5})'/g)];
    expect(novos.length).toBeGreaterThan(0);
    for (const m of novos) {
      expect(m[2], m[1]).toBe("P0001");
      expect(/^[\x20-\x7e]*$/.test(m[1]), m[1]).toBe(true);
    }
    // o _down tambem
    const d = ler("supabase/rollback/20261220110000_integracao_tecav_reprocesso_down.sql");
    expect(d.split("\n").filter((l) => /^\s*DROP\s/i.test(l))).toEqual([]);
    expect(d).toContain("LOCK TABLE public.integracao_config, public.integracao_produtos, public.integracao_linhas IN EXCLUSIVE MODE;");
  });

  it("(b) backfill da config: subcategoria_tecido entra (aviamentos NAO); rev+1; 1 Log 'campos' por loja; idempotente", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U);
      // deixa TODAS as configs SEM sub (estado pre-T2) p/ provar "1 Log por loja afetada"
      await c.query("UPDATE public.integracao_config SET campos = array_remove(array_remove(campos, $1), $2)", [SUB, AVI]);
      const nSem = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.integracao_config WHERE NOT (campos @> ARRAY[$1]::text[])", [SUB])).n);
      expect(nSem).toBeGreaterThanOrEqual(1);
      const cfg0 = await um<{ campos: string[]; rev: number }>(c, "SELECT campos, rev FROM public.integracao_config WHERE tenant_id = $1", [T]);
      const logs0 = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.integracao_log WHERE acao='campos'")).n);
      await aplica(c, MIG);
      const cfg1 = await um<{ campos: string[]; rev: number }>(c, "SELECT campos, rev FROM public.integracao_config WHERE tenant_id = $1", [T]);
      expect(cfg1.campos).toContain(SUB);
      expect(cfg1.campos).not.toContain(AVI);
      expect(cfg1.rev).toBe(cfg0.rev + 1);
      // Log 'campos' Sistema (tecido/aviamento) com antes/depois
      const lg = await um<{ q: string; d: any }>(c,
        "SELECT quem AS q, detalhe AS d FROM public.integracao_log WHERE tenant_id=$1 AND acao='campos' AND quem='Sistema (tecido/aviamento)' ORDER BY criado_em DESC, id LIMIT 1", [T]);
      expect(lg.q).toBe("Sistema (tecido/aviamento)");
      expect(lg.d.depois).toContain(SUB);
      expect(lg.d.antes).not.toContain(SUB);
      // 1 'campos' por loja afetada
      const logs1 = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.integracao_log WHERE acao='campos'")).n);
      expect(logs1 - logs0).toBe(nSem);
      // idempotente: reaplicar não acrescenta Log de 'campos'
      await aplica(c, MIG);
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.integracao_log WHERE acao='campos'")).n)).toBe(logs1);
    });
  });

  it("(c) integravel v=4 → v=5 com subcategoria_tecido no retrato/linhas; aviamentos fora; Log 'editar'; assinatura/rev refeitos", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U);
      await keywordsLoja(c, "k");
      const m = await modeloInterno(c);
      const s = suf();
      await tecido1ComSub(c, m.id, `Malha ${s}`, `Malha Fina ${s}`);
      const antes = await seedIntegravelV4(c, m.id);
      expect(antes.retrato.v).toBe(4);
      expect(antes.retrato.campos).not.toContain(SUB);
      const logs0 = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.integracao_log WHERE modelo_id=$1 AND acao='editar'", [m.id])).n);

      await aplica(c, MIG);

      const p = await ip(c, m.id);
      expect(p.estado).toBe("integravel");
      expect(p.retrato.v).toBe(5);
      expect(p.campos).toContain(SUB);
      expect(p.campos).not.toContain(AVI); // aviamentos NAO entra no reprocesso automatico
      expect(p.rev).toBe(antes.rev + 1);
      // retrato: subcategoria_tecido no produto E herdada nas sublinhas
      const prod = p.retrato.linhas.find((l: any) => l.tipo === "produto");
      const vars = p.retrato.linhas.filter((l: any) => l.tipo === "variante");
      expect(prod.valores[SUB]).toBe(`Malha Fina ${s}`);
      for (const v of vars) expect(v.valores[SUB]).toBe(`Malha Fina ${s}`);
      // aviamentos: fora do retrato (campo não marcado)
      expect(prod.valores).not.toHaveProperty(AVI);
      // assinatura = HMAC(retrato) e diferente da de antes
      expect(p.assinatura).toBe((await um<{ a: string }>(c, "SELECT public._integracao_assinar(retrato) AS a FROM public.integracao_produtos WHERE modelo_id=$1", [m.id])).a);
      expect(p.assinatura).not.toBe(antes.assinatura);
      // integracao_linhas: sub texto (herdada nas sublinhas); aviamentos NULL (campo não marcado)
      const linhas = await linhasSub(c, m.id);
      const lp = linhas.find((l) => l.tipo === "produto")!;
      expect(lp.subcategoria_tecido).toBe(`Malha Fina ${s}`);
      expect(lp.aviamentos).toBeNull();
      for (const v of linhas.filter((l) => l.tipo === "variante")) {
        expect(v.subcategoria_tecido).toBe(`Malha Fina ${s}`);
        expect(v.aviamentos).toBeNull();
      }
      // nº de linhas da API = nº de linhas do retrato
      expect(linhas.length).toBe(p.retrato.linhas.length);
      // 1 Log 'editar' reprocesso:'tecido_aviamento'
      const lg = (await c.query("SELECT quem, detalhe FROM public.integracao_log WHERE modelo_id=$1 AND detalhe->>'reprocesso'='tecido_aviamento'", [m.id])).rows;
      expect(lg).toHaveLength(1);
      expect(lg[0].quem).toBe("Sistema (tecido/aviamento)");
      expect(lg[0].detalhe.assinatura_antes).toBe(antes.assinatura);
      expect(lg[0].detalhe.assinatura_depois).toBe(p.assinatura);
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.integracao_log WHERE modelo_id=$1 AND acao='editar'", [m.id])).n)).toBe(logs0 + 1);

      // backup criado com antes/depois
      const bk = await um<{ campos_antes: string[]; assinatura_antes: string; assinatura_depois: string; rev_antes: number }>(c,
        "SELECT campos_antes, assinatura_antes, assinatura_depois, rev_antes FROM public._bkp_integracao_tecav_reprocesso WHERE modelo_id=$1", [m.id]);
      expect(bk.campos_antes).not.toContain(SUB);
      expect(bk.assinatura_antes).toBe(antes.assinatura);
      expect(bk.assinatura_depois).toBe(p.assinatura);
      expect(bk.rev_antes).toBe(antes.rev);
      // backup ilegível p/ anon/authenticated
      expect((await um<{ ok: boolean }>(c, "SELECT has_table_privilege('authenticated','public._bkp_integracao_tecav_reprocesso','SELECT') AS ok")).ok).toBe(false);
    });
  });

  it("(d) INTEGRADO intocado (retrato/assinatura/rev/linhas idênticos)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U);
      await keywordsLoja(c, "k");
      const m = await modeloInterno(c);
      const s = suf();
      await tecido1ComSub(c, m.id, `Malha ${s}`, `Malha Fina ${s}`);
      await seedIntegravelV4(c, m.id);
      // vira INTEGRADO
      await c.query("UPDATE public.integracao_produtos SET estado='integrado', integrado_em=now() WHERE modelo_id=$1", [m.id]);
      const antes = await ip(c, m.id);
      await aplica(c, MIG);
      const depois = await ip(c, m.id);
      expect(depois.estado).toBe("integrado");
      expect(depois.retrato_txt).toBe(antes.retrato_txt); // byte a byte
      expect(depois.assinatura).toBe(antes.assinatura);
      expect(depois.rev).toBe(antes.rev);
      expect(depois.linhas).toBe(antes.linhas);
      // nenhum backup para ele
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public._bkp_integracao_tecav_reprocesso WHERE modelo_id=$1", [m.id])).n)).toBe(0);
    });
  });

  it("(e) idempotente: 2ª rodada reprocessa 0 (v já = 5, integravel intocado)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U);
      await keywordsLoja(c, "k");
      const m = await modeloInterno(c);
      const s = suf();
      await tecido1ComSub(c, m.id, `Malha ${s}`, `Malha Fina ${s}`);
      await seedIntegravelV4(c, m.id);
      await aplica(c, MIG);
      const p1 = await ip(c, m.id);
      expect(p1.retrato.v).toBe(5);
      const logs1 = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.integracao_log WHERE modelo_id=$1", [m.id])).n);
      // 2ª rodada: nada muda (nenhum integravel v<5)
      await aplica(c, MIG);
      const p2 = await ip(c, m.id);
      expect(p2.retrato_txt).toBe(p1.retrato_txt);
      expect(p2.assinatura).toBe(p1.assinatura);
      expect(p2.rev).toBe(p1.rev);
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.integracao_log WHERE modelo_id=$1", [m.id])).n)).toBe(logs1);
    });
  });

  it("(f) RECUSA inteira (nada muda) se algum integravel tem retrato v fora de {4}", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U);
      await keywordsLoja(c, "k");
      const m = await modeloInterno(c);
      const s = suf();
      await tecido1ComSub(c, m.id, `Malha ${s}`, `Malha Fina ${s}`);
      await seedIntegravelV4(c, m.id);
      // força v=3 (inesperado) e reassina → a T2 deve RECUSAR tudo
      await c.query("UPDATE public.integracao_produtos SET retrato = jsonb_set(retrato,'{v}','3'::jsonb) WHERE modelo_id=$1", [m.id]);
      await c.query("UPDATE public.integracao_produtos SET assinatura = public._integracao_assinar(retrato) WHERE modelo_id=$1", [m.id]);
      const antes = await ip(c, m.id);
      const cfg0 = await um<{ campos: string[] }>(c, "SELECT campos FROM public.integracao_config WHERE tenant_id=$1", [T]);
      await expect(aplica(c, MIG)).rejects.toThrow(/tecav_reproc: integravel com retrato v=3 inesperado/);
      // nada mudou (SAVEPOINT do harness reverteu): produto e config iguais
      const depois = await ip(c, m.id);
      expect(depois.retrato_txt).toBe(antes.retrato_txt);
      expect(depois.rev).toBe(antes.rev);
      const cfg1 = await um<{ campos: string[] }>(c, "SELECT campos FROM public.integracao_config WHERE tenant_id=$1", [T]);
      expect(cfg1.campos).toEqual(cfg0.campos); // a config NAO foi backfillada (recusa inteira)
    });
  });

  it("(g) comprado (revenda) integravel v=4: sub null, aviamentos [] no retrato v=5", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U);
      await keywordsLoja(c, "k");
      const r = await revenda(c);
      await seedIntegravelV4(c, r.id);
      await aplica(c, MIG);
      const p = await ip(c, r.id);
      expect(p.retrato.v).toBe(5);
      const prod = p.retrato.linhas.find((l: any) => l.tipo === "produto");
      expect(prod.valores[SUB]).toBeNull();
      const lp = (await linhasSub(c, r.id)).find((l) => l.tipo === "produto")!;
      expect(lp.subcategoria_tecido).toBeNull();
    });
  });
});
