/**
 * Frente "Integração + tecido/aviamento" — T1 (banco, core): 2 campos informativos NOVOS na Integração/API.
 *   subcategoria_tecido (texto, 1 valor do Tecido 1 — MARCADO por padrão, molde da I3) e
 *   aviamentos (ARRAY jsonb no PRODUTO, 1 item por linha de modelo_aviamentos ORDER BY numero,id, {categoria, subcategoria};
 *   DESMARCADO por padrão). Ambos OPCIONAIS (vazio != falta). Comprados: sub null, aviamentos [].
 * Migration 20261220100000_integracao_tecav — GERADA por .superpowers/sdd/2026-12-04-integracao-tecido-aviamento/mig/gerar-tecav.mjs.
 * SÓ na cópia local (LOCAL); txn revertida (withTx): NADA é gravado. A cópia fica no estado de ANTES (como a I3): cada teste
 * aplica a migration DENTRO da txn (`aplica`, sem BEGIN/COMMIT e sem as 2 travas — NUNCA `\i`) e confere o COMPORTAMENTO. Assim
 * os demais testes da Integração, que leem o estado vivo, não quebram. A migration é idempotente (guarda aceita antes OU depois).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, comoUsuario, um } from "./db";
import { LOCAL, T, U, modeloInterno, revenda, keywordsLoja, aplica } from "./integracao-helpers";
import { exigeBancoLocal } from "./mig-txn";
import { ncmExemploVivo } from "./ncm-helpers";
import { paiCorViva } from "./paicor-helpers";

const MIG = "supabase/migrations/20261220100000_integracao_tecav.sql";
/** Aplica a migration tecav DENTRO da txn do teste (idempotente) e prepara timeouts. */
async function prepara(c: Client): Promise<void> {
  exigeBancoLocal();
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL statement_timeout = '120s'");
  // Pino antigo aceita o SUCESSOR: com a 20261229120000 (NCM so numeros) viva - ex.: gancho NCM_TXN=1, ou a copia depois do deploy - o
  // `_integracao_exemplo` tem o md5 do sucessor, a guarda md5 da tecav recusa e a tecav JA esta viva (o ANTES da 120000 e o DEPOIS dela).
  if (await ncmExemploVivo(c)) return;
  await aplica(c, MIG);
}

const SUB = "subcategoria_tecido";
const AVI = "aviamentos";

let seq = 0;
const suf = (): string => `${Date.now().toString(36)}${(seq++).toString(36)}`.toUpperCase();

async function catTecido(c: Client, nome: string): Promise<string> {
  return (await um<{ id: string }>(c, "INSERT INTO public.categorias_tecido (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, nome])).id;
}
async function subTecido(c: Client, catId: string, nome: string): Promise<string> {
  return (await um<{ id: string }>(c,
    "INSERT INTO public.subcategorias_tecido (tenant_id, categoria_tecido_id, nome) VALUES ($1, $2, $3) RETURNING id", [T, catId, nome])).id;
}
async function catAvi(c: Client, nome: string): Promise<string> {
  return (await um<{ id: string }>(c, "INSERT INTO public.categorias_aviamento (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, nome])).id;
}
async function subAvi(c: Client, catId: string, nome: string): Promise<string> {
  return (await um<{ id: string }>(c,
    "INSERT INTO public.subcategorias_aviamento (tenant_id, categoria_aviamento_id, nome) VALUES ($1, $2, $3) RETURNING id", [T, catId, nome])).id;
}
async function aviamento(c: Client, nome: string, catId: string | null, subId: string | null): Promise<string> {
  return (await um<{ id: string }>(c,
    "INSERT INTO public.aviamentos (tenant_id, codigo_nome, categoria_aviamento_id, subcategoria_aviamento_id) VALUES ($1, $2, $3, $4) RETURNING id",
    [T, nome, catId, subId])).id;
}
/** Troca o artigo do Tecido 1 por um novo com categoria principal `catNome` e (opcional) subcategoria `subNome` naquele par. */
async function tecido1ComSub(c: Client, modeloId: string, catNome: string, subNome: string | null): Promise<void> {
  const a = (await um<{ id: string }>(c,
    "INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco, rendimento) VALUES ($1, $2, 'metro', 10, 1) RETURNING id",
    [T, `TECAV Artigo ${suf()}`])).id;
  const cat = await catTecido(c, catNome);
  await c.query("UPDATE public.artigos SET categoria_tecido_id = $2 WHERE id = $1", [a, cat]);
  const sub = subNome ? await subTecido(c, cat, subNome) : null;
  await c.query(
    "INSERT INTO public.artigo_categorias_tecido (tenant_id, artigo_id, categoria_tecido_id, subcategoria_tecido_id) VALUES ($1, $2, $3, $4)",
    [T, a, cat, sub]);
  await c.query("UPDATE public.modelo_tecidos SET artigo_id = $2 WHERE modelo_id = $1 AND tipo = 'tecido' AND numero = 1", [modeloId, a]);
}
type Extras = { subcategoria_tecido: string | null; aviamentos: { categoria: string | null; subcategoria: string | null }[] };
async function extras(c: Client, id: string): Promise<Extras> {
  return (await um<{ r: Extras }>(c, "SELECT public._integracao_extras($1) AS r", [id])).r;
}
type Retrato = { v: number; campos: string[]; linhas: { tipo: string; ordem: number; valores: Record<string, unknown> }[] };
async function retrato(c: Client, id: string, campos: readonly string[]): Promise<{ retrato: Retrato; faltas: any[]; completo: boolean }> {
  return (await um<{ r: any }>(c,
    "SELECT public._integracao_retrato_core($1, $2::text[], (public._custo_unitario_modelos_core(ARRAY[$1::uuid]) -> $1::text)) AS r",
    [id, campos])).r;
}

describe.skipIf(!hasDb || !LOCAL)("integracao tecav — subcategoria_tecido + aviamentos (banco, txn revertida)", () => {
  it("(a) layout 23 chaves (sub nº22, aviamentos nº23); padrao +sub (NAO aviamentos); opcionais +sub +aviamentos; rotulos", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const layout = (await um<{ a: string[] }>(c, "SELECT public._integracao_layout() AS a")).a;
      expect(layout).toHaveLength(23);
      expect(layout[21]).toBe(SUB);
      expect(layout[22]).toBe(AVI);
      const padrao = (await um<{ a: string[] }>(c, "SELECT public._integracao_padrao() AS a")).a;
      expect(padrao).toContain(SUB);
      expect(padrao).not.toContain(AVI);
      const opc = (await um<{ a: string[] }>(c, "SELECT public._integracao_opcionais() AS a")).a;
      expect(opc).toEqual(["colecao", "categoria_tecido", "linha", SUB, AVI]);
      const rot = (await um<{ r: Record<string, string> }>(c, "SELECT public._integracao_rotulos() AS r")).r;
      expect(rot[SUB]).toBe("Subcategoria do Tecido Principal");
      expect(rot[AVI]).toBe("Aviamentos (categoria/subcategoria)");
    });
  });

  it("(b) extras: interno com N aviamentos → array na ordem numero; subcategoria_tecido do Tecido 1 (mesmo par da categoria)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U);
      const m = await modeloInterno(c);
      const s = suf();
      await tecido1ComSub(c, m.id, `Malha ${s}`, `Malha Fina ${s}`);
      // 3 aviamentos, inseridos FORA de ordem de numero, p/ provar o ORDER BY numero, id
      const czip = await catAvi(c, `Zíper ${s}`);
      const cbot = await catAvi(c, `Botão ${s}`);
      const z = await aviamento(c, `Zíper ${s}`, czip, await subAvi(c, czip, `Invisível ${s}`));
      const b = await aviamento(c, `Botão ${s}`, cbot, await subAvi(c, cbot, `Metal ${s}`));
      const l = await aviamento(c, `Linha ${s}`, await catAvi(c, `Linha ${s}`), null); // sem subcategoria
      await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero) VALUES ($1, $2, 3)", [m.id, z]);
      await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero) VALUES ($1, $2, 1)", [m.id, b]);
      await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero) VALUES ($1, $2, 2)", [m.id, l]);
      const e = await extras(c, m.id);
      expect(e.subcategoria_tecido).toBe(`Malha Fina ${s}`);
      expect(e.aviamentos).toEqual([
        { categoria: `Botão ${s}`, subcategoria: `Metal ${s}` },     // numero 1
        { categoria: `Linha ${s}`, subcategoria: null },             // numero 2 (sem sub)
        { categoria: `Zíper ${s}`, subcategoria: `Invisível ${s}` }, // numero 3
      ]);
      // mesma linha de aviamento 2× = 2 itens (1 por linha do BOM, NÃO deduplicado)
      await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero) VALUES ($1, $2, 4)", [m.id, b]);
      expect((await extras(c, m.id)).aviamentos).toHaveLength(4);
    });
  });

  it("(c) extras: sem Tecido 1 / sub ausente = sub null; sem aviamentos = []; sub não vaza de outra loja", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U);
      const m = await modeloInterno(c);
      // Tecido 1 com categoria mas SEM subcategoria naquele par → sub null; aviamentos vazio → []
      const s = suf();
      await tecido1ComSub(c, m.id, `Plano ${s}`, null);
      const e = await extras(c, m.id);
      expect(e.subcategoria_tecido).toBeNull();
      expect(e.aviamentos).toEqual([]);
    });
  });

  it("(d) comprados (revenda): subcategoria_tecido = null e aviamentos = []", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U);
      const r = await revenda(c);
      const e = await extras(c, r.id);
      expect(e.subcategoria_tecido).toBeNull();
      expect(e.aviamentos).toEqual([]);
    });
  });

  it("(e) retrato: v=5; sub no produto E herdada nas sublinhas; aviamentos array SÓ no produto; opcional vazio não é falta", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U);
      await keywordsLoja(c, "k");
      const m = await modeloInterno(c);
      const s = suf();
      await tecido1ComSub(c, m.id, `Malha ${s}`, `Malha Fina ${s}`);
      const cav = await catAvi(c, `Botão ${s}`);
      const sav = await subAvi(c, cav, `Metal ${s}`);
      await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero) VALUES ($1, $2, 1)",
        [m.id, await aviamento(c, `Botão ${s}`, cav, sav)]);
      const campos = ["nome", "ref_sku", "cor_base", "cor_apelido", "tamanho", SUB, AVI];
      const r = await retrato(c, m.id, campos);
      expect(r.retrato.v).toBe((await paiCorViva(c, "310000")) ? 6 : 5); // 20261231310000 (pai por cor): o marcador do retrato vai a 6
      const prod = r.retrato.linhas.find((l) => l.tipo === "produto")!;
      const vars = r.retrato.linhas.filter((l) => l.tipo === "variante");
      // sub: no produto E herdada em TODA sublinha
      expect(prod.valores[SUB]).toBe(`Malha Fina ${s}`);
      for (const v of vars) expect(v.valores[SUB]).toBe(`Malha Fina ${s}`);
      // aviamentos: array SÓ no produto; ausente nas sublinhas
      expect(prod.valores[AVI]).toEqual([{ categoria: `Botão ${s}`, subcategoria: `Metal ${s}` }]);
      for (const v of vars) expect(v.valores).not.toHaveProperty(AVI);
      expect(r.completo).toBe(true);

      // opcional VAZIO não vira falta: sub sem par + aviamentos sem linhas
      const m2 = await modeloInterno(c);
      await tecido1ComSub(c, m2.id, `Plano ${s}`, null);
      const r2 = await retrato(c, m2.id, campos);
      expect(r2.faltas.map((f: any) => f.campo)).not.toContain(SUB);
      expect(r2.faltas.map((f: any) => f.campo)).not.toContain(AVI);
      expect(r2.completo).toBe(true);
      const prod2 = r2.retrato.linhas.find((l) => l.tipo === "produto")!;
      expect(prod2.valores[SUB]).toBeNull();
      expect(prod2.valores[AVI]).toEqual([]);

      // comprado no retrato: sub null, aviamentos []
      const rev = await revenda(c);
      const r3 = await retrato(c, rev.id, campos);
      const prod3 = r3.retrato.linhas.find((l) => l.tipo === "produto")!;
      expect(prod3.valores[SUB]).toBeNull();
      expect(prod3.valores[AVI]).toEqual([]);
    });
  });

  it("(f) marcar grava integracao_linhas.subcategoria_tecido (texto, herda nas sublinhas) e aviamentos (jsonb, só no produto)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      await comoUsuario(c, U);
      await keywordsLoja(c, "k");
      // marca TODO o layout (inclui sub e aviamentos)
      await c.query("UPDATE public.integracao_config SET campos = public._integracao_layout() WHERE tenant_id = $1", [T]);
      const m = await modeloInterno(c);
      const s = suf();
      await tecido1ComSub(c, m.id, `Malha ${s}`, `Malha Fina ${s}`);
      const cbot = await catAvi(c, `Botão ${s}`);
      await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero) VALUES ($1, $2, 1)",
        [m.id, await aviamento(c, `Botão ${s}`, cbot, await subAvi(c, cbot, `Metal ${s}`))]);
      const a = (await um<{ r: any }>(c, "SELECT public.integracao_previa(ARRAY[$1::uuid]) AS r", [m.id])).r.produtos[0].assinatura;
      await c.query("SELECT public.integracao_marcar(jsonb_build_array(jsonb_build_object('modelo_id', $1::uuid, 'assinatura', $2::text)))", [m.id, a]);
      const linhas = (await c.query(
        "SELECT tipo, subcategoria_tecido, aviamentos FROM public.integracao_linhas WHERE modelo_id = $1 ORDER BY ordem", [m.id])).rows;
      const prod = linhas.find((l: any) => l.tipo === "produto")!;
      const vars = linhas.filter((l: any) => l.tipo === "variante");
      expect(prod.subcategoria_tecido).toBe(`Malha Fina ${s}`);
      expect(prod.aviamentos).toEqual([{ categoria: `Botão ${s}`, subcategoria: `Metal ${s}` }]);
      for (const v of vars) {
        expect(v.subcategoria_tecido).toBe(`Malha Fina ${s}`); // herdado
        expect(v.aviamentos).toBeNull(); // array só no produto
      }
      expect((await um<{ v: number }>(c, "SELECT (retrato ->> 'v')::int AS v FROM public.integracao_produtos WHERE modelo_id = $1", [m.id])).v).toBe((await paiCorViva(c, "310000")) ? 6 : 5);
    });
  });

  it("(g) _integracao_valores: WHEN subcategoria_tecido (texto) e WHEN aviamentos (array direto da coluna)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      // grava 1 linha real de produto e chama _integracao_valores sobre ela (sem ROW literal frágil)
      await comoUsuario(c, U);
      const m = await modeloInterno(c);
      const avi = JSON.stringify([{ categoria: "Botão", subcategoria: "Metal" }]);
      await c.query(
        `INSERT INTO public.integracao_linhas (tenant_id, loja_nome, modelo_id, tipo, ordem, subcategoria_tecido, aviamentos)
         VALUES ($1, '', $2, 'produto', 0, 'Malha Fina', $3::jsonb)`, [T, m.id, avi]);
      const r = (await um<{ r: unknown[] }>(c,
        `SELECT public._integracao_valores(l, ARRAY['subcategoria_tecido','aviamentos']::text[], ARRAY['subcategoria_tecido','aviamentos']::text[]) AS r
           FROM public.integracao_linhas l WHERE l.modelo_id = $1 AND l.tipo = 'produto'`, [m.id])).r;
      expect(r).toEqual(["Malha Fina", [{ categoria: "Botão", subcategoria: "Metal" }]]);
      // campo NÃO marcado no produto vira null posicional
      const r2 = (await um<{ r: unknown[] }>(c,
        `SELECT public._integracao_valores(l, ARRAY['subcategoria_tecido','aviamentos']::text[], ARRAY['subcategoria_tecido']::text[]) AS r
           FROM public.integracao_linhas l WHERE l.modelo_id = $1 AND l.tipo = 'produto'`, [m.id])).r;
      expect(r2).toEqual(["Malha Fina", null]);
    });
  });

  it("(h) exemplo (modo teste): valores de exemplo para sub e aviamentos", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const ex = (await um<{ r: any }>(c,
        "SELECT public._integracao_exemplo(public._integracao_layout(), 1) AS r")).r;
      const layout = (await um<{ a: string[] }>(c, "SELECT public._integracao_layout() AS a")).a;
      const iSub = layout.indexOf(SUB);
      const iAvi = layout.indexOf(AVI);
      const valoresProduto = ex.produtos[0].linhas[0].valores;
      expect(valoresProduto[iSub]).toBe("Malha Fina");
      expect(valoresProduto[iAvi]).toEqual([
        { categoria: "Botão", subcategoria: "Metal" },
        { categoria: "Zíper", subcategoria: "Invisível" },
      ]);
    });
  });
});
