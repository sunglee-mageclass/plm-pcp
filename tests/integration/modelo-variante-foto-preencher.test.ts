/**
 * Importar fotos por cor - Tarefa 5B (banco): `modelo_variante_foto_preencher` (migration 20261227100000).
 * Grava a foto de uma cor SO se a cor ainda nao tem foto (INSERT ... ON CONFLICT DO NOTHING) e devolve 'gravado' | 'ja_tinha'.
 * Existe para o importador NUNCA sobrescrever uma foto que ja esta la (`modelo_variante_foto_salvar` sobrescreve e NAO muda).
 * SO na copia local, BEGIN...ROLLBACK (a migration e o inverso sao aplicados DENTRO da txn pelo harness `aplicarArquivo`: sem
 * BEGIN/COMMIT, NUNCA \i). Os testes passam COM ou SEM a migration ja viva na copia (aplicar e idempotente).
 * Pinos:
 *  (a) cor vazia -> 'gravado' (snapshot de cor derivado, loja certa) e o `_listar` mostra o path;
 *  (b) 2a chamada com outro path -> 'ja_tinha' e o path NAO muda;
 *  (c) depois de um `salvar` manual -> 'ja_tinha'; o `salvar` continua sobrescrevendo; remover pelo `salvar` libera o preencher;
 *  (d) path '' / branco / null -> P0001 mvf_path_obrigatorio e nada gravado;
 *  (e) ESPELHO: 6 entradas invalidas recebem o MESMO SQLSTATE e o mesmo prefixo antes do ':' em `salvar` e em `preencher`
 *      (comparados chamando os dois, nao fixados) e a validacao do `_core` e copia literal da do `_salvar_core`;
 *  (f) permissao: sem pagina / so ver / outra pagina = 42501 sem_permissao_pagina:; editar passa; modulo desligado e sem login = 42501;
 *  (g) ACL: `_core` sem EXECUTE p/ PUBLIC/anon/authenticated; wrapper sem anon; DEFINER + search_path=public; RAISE so ASCII; o `_core`
 *      nao cita helper que nao chama (aviso do `_down_drop`);
 *  (h) `_down` remove as 2 funcoes (idempotente) e reaplicar a ida e idempotente;
 *  + `salvar`, `_salvar_core` e `listar` byte a byte iguais (md5 do prosrc) antes e depois; a GUARDA recusa (nada criado) se o `_salvar_core`
 *    vivo diferir do corpo de que a validacao foi copiada.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import {
  hasDb,
  ehBancoLocal,
  withTx,
  comoUsuario,
  semUsuario,
  semJwt,
  um,
  TENANT_TESTE,
} from "./db";
import { aplicarArquivo } from "./mig-txn";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const MIG = "supabase/migrations/20261227100000_modelo_variante_foto_preencher.sql";
const DOWN = "supabase/rollback/20261227100000_modelo_variante_foto_preencher_down.sql";
const U_COMUM = "f5b00000-0000-4000-8000-0000000000c1";

const SIG_W = "public.modelo_variante_foto_preencher(uuid,uuid,uuid,text)";
const SIG_C = "public._modelo_variante_foto_preencher_core(uuid,uuid,uuid,text)";
const SIG_SALVAR = "public.modelo_variante_foto_salvar(uuid,uuid,uuid,uuid,uuid,text)";
const SIG_SALVAR_CORE = "public._modelo_variante_foto_salvar_core(uuid,uuid,uuid,uuid,uuid,text)";
const SIG_LISTAR = "public.modelo_variante_fotos_listar(uuid)";
// md5 do prosrc na copia local (e o que a guarda da migration confere no _salvar_core): estas 3 funcoes NAO podem mudar.
const MD5 = {
  [SIG_SALVAR_CORE]: "92ac7a0c7e6ae496c54b5d061a05c65f",
  [SIG_SALVAR]: "f53aceefa90d832571b64131c9d2d5a6",
  [SIG_LISTAR]: "b8653db2b9d364e2d3508494c92e5e2e",
};

async function aplica(c: Client): Promise<void> {
  await aplicarArquivo(c, MIG);
}

const id = async (c: Client, sql: string, p: unknown[] = []) =>
  (await um<{ id: string }>(c, sql + " RETURNING id", p)).id;

const md5De = async (c: Client, sig: string): Promise<string | null> =>
  (
    await um<{ m: string | null }>(
      c,
      "SELECT md5(prosrc) AS m FROM pg_proc WHERE oid = to_regprocedure($1)",
      [sig],
    )
  )?.m ?? null;
const prosrcDe = async (c: Client, sig: string): Promise<string> =>
  (
    await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [
      sig,
    ])
  ).s;
const md5Siblings = async (c: Client) => ({
  [SIG_SALVAR_CORE]: await md5De(c, SIG_SALVAR_CORE),
  [SIG_SALVAR]: await md5De(c, SIG_SALVAR),
  [SIG_LISTAR]: await md5De(c, SIG_LISTAR),
});

interface Seed {
  outroTenant: string;
  mOutro: string;
  mInt: string;
  mInt2: string;
  vt1: string;
  vt2: string;
  vtOutro: string;
  cor1: string;
  ap1: string;
  mRev: string;
  pav1: string;
}

async function semeia(c: Client): Promise<Seed> {
  const outroTenant = (
    await um<{ id: string }>(c, "SELECT id FROM public.tenants WHERE id <> $1 LIMIT 1", [T])
  ).id;
  const colA = await id(
    c,
    `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'Col MVFP')`,
    [T],
  );
  const colOutra = await id(
    c,
    `INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'Col MVFP Outra')`,
    [outroTenant],
  );
  const cor1 = await id(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'Azul MVFP')`, [
    T,
  ]);
  const cor2 = await id(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'Verde MVFP')`, [
    T,
  ]);
  const ap1 = await id(
    c,
    `INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id) VALUES ($1, 'Mar MVFP', $2)`,
    [T, cor1],
  );

  // INTERNO com Tecido 1 + 2 variantes (a 2a SEM apelido: cor_apelido_id NULL, exercita o NULLS NOT DISTINCT)
  const mInt = await id(
    c,
    `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id) VALUES ($1, 'Int MVFP', 'interno', $2)`,
    [T, colA],
  );
  const mt1 = await id(
    c,
    `INSERT INTO public.modelo_tecidos (modelo_id, numero, tipo) VALUES ($1, 1, 'tecido')`,
    [mInt],
  );
  const vt1 = await id(
    c,
    `INSERT INTO public.variantes_tecido (tenant_id, cor_id, cor_apelido_id) VALUES ($1, $2, $3)`,
    [T, cor1, ap1],
  );
  const vt2 = await id(
    c,
    `INSERT INTO public.variantes_tecido (tenant_id, cor_id, cor_apelido_id) VALUES ($1, $2, NULL)`,
    [T, cor2],
  );
  await c.query(
    `INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 1)`,
    [mt1, vt1],
  );
  await c.query(
    `INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 2)`,
    [mt1, vt2],
  );

  // OUTRO modelo interno da MESMA loja, com uma variante que NAO e do mInt (caso "variante de outro modelo")
  const mInt2 = await id(
    c,
    `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id) VALUES ($1, 'Int2 MVFP', 'interno', $2)`,
    [T, colA],
  );
  const mt2 = await id(
    c,
    `INSERT INTO public.modelo_tecidos (modelo_id, numero, tipo) VALUES ($1, 1, 'tecido')`,
    [mInt2],
  );
  const vtOutro = await id(
    c,
    `INSERT INTO public.variantes_tecido (tenant_id, cor_id, cor_apelido_id) VALUES ($1, $2, NULL)`,
    [T, cor2],
  );
  await c.query(
    `INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 1)`,
    [mt2, vtOutro],
  );

  // REVENDA com produto espelho + 1 variante
  const mRev = await id(
    c,
    `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id) VALUES ($1, 'Rev MVFP', 'revenda', $2)`,
    [T, colA],
  );
  const pa = await id(
    c,
    `INSERT INTO public.produtos_acabados (tenant_id, modelo_id, nome) VALUES ($1, $2, 'PA MVFP')`,
    [T, mRev],
  );
  const pav1 = await id(
    c,
    `INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, cor_id, cor_apelido_id) VALUES ($1, $2, 1, $3, $4)`,
    [T, pa, cor1, ap1],
  );

  // modelo de OUTRA loja (anti-cross-tenant); semeado como postgres, antes do JWT
  const mOutro = await id(
    c,
    `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id) VALUES ($1, 'Outro MVFP', 'interno', $2)`,
    [outroTenant, colOutra],
  );
  expect(
    (
      await um<{ t: string }>(c, "SELECT tenant_id AS t FROM public.modelos WHERE id = $1", [
        mOutro,
      ])
    ).t,
  ).toBe(outroTenant);

  return { outroTenant, mOutro, mInt, mInt2, vt1, vt2, vtOutro, cor1, ap1, mRev, pav1 };
}

/** Linha de `modelo_variante_fotos` (so as colunas que os testes leem). */
interface FotoRow {
  id: string;
  tenant_id: string;
  foto_path: string;
  cor_id: string | null;
  cor_apelido_id: string | null;
  variante_tecido_id: string | null;
  produto_variante_id: string | null;
}
/** Item devolvido por `modelo_variante_fotos_listar`. */
interface VarListada {
  variante_tecido_id: string | null;
  produto_variante_id: string | null;
  foto_path: string | null;
}
interface PrivInfo {
  anon: boolean;
  auth: boolean;
  srv: boolean;
  tem_acl: boolean;
  publico: number;
  definer: boolean;
  cfg: string[] | null;
  retorno: string;
}
interface ErroPg {
  code?: string;
  message?: string;
}
type Res = { ok: true; v: unknown } | { ok: false; code: string; msg: string };
/** Chama uma RPC como `authenticated` (PostgREST real). Sucesso PERSISTE na txn; erro volta ao savepoint (a txn segue usavel). */
async function rpc(c: Client, sql: string, params: unknown[]): Promise<Res> {
  await c.query("SAVEPOINT mvfp_rpc");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await um<{ r: unknown }>(c, `SELECT ${sql} AS r`, params);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT mvfp_rpc");
    return { ok: true, v: r.r };
  } catch (e: unknown) {
    const er = e as ErroPg;
    await c.query("ROLLBACK TO SAVEPOINT mvfp_rpc");
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT mvfp_rpc");
    return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}
const preencher = (
  c: Client,
  modelo: string | null,
  vt: string | null,
  pv: string | null,
  foto: string | null,
) =>
  rpc(c, "public.modelo_variante_foto_preencher($1::uuid, $2::uuid, $3::uuid, $4::text)", [
    modelo,
    vt,
    pv,
    foto,
  ]);
const salvar = (
  c: Client,
  modelo: string | null,
  vt: string | null,
  pv: string | null,
  foto: string | null,
) =>
  rpc(c, "public.modelo_variante_foto_salvar($1::uuid, $2::uuid, $3::uuid, NULL, NULL, $4::text)", [
    modelo,
    vt,
    pv,
    foto,
  ]);
const listar = async (c: Client, modelo: string): Promise<VarListada[]> =>
  okV<VarListada[]>(await rpc(c, "public.modelo_variante_fotos_listar($1::uuid)", [modelo]));

const txt = (r: Res) => (r.ok ? "PASSOU" : `${r.code} ${r.msg}`);
const okV = <T = unknown>(r: Res): T => {
  if (!r.ok) throw new Error(`esperava passar: ${r.code} ${r.msg}`);
  return r.v as T;
};
const prefixo = (r: Res) => (r.ok ? "" : r.msg.split(":")[0]);

const nLinhas = async (c: Client, modelo: string): Promise<number> =>
  Number(
    (
      await um<{ n: string }>(
        c,
        "SELECT count(*) n FROM public.modelo_variante_fotos WHERE modelo_id = $1",
        [modelo],
      )
    ).n,
  );
const linha = async (c: Client, modelo: string, vt: string | null, pv: string | null) =>
  um<FotoRow>(
    c,
    `SELECT id, tenant_id, foto_path, cor_id, cor_apelido_id, variante_tecido_id, produto_variante_id FROM public.modelo_variante_fotos
      WHERE modelo_id = $1 AND variante_tecido_id IS NOT DISTINCT FROM $2::uuid AND produto_variante_id IS NOT DISTINCT FROM $3::uuid`,
    [modelo, vt, pv],
  );

async function usuarioComum(c: Client): Promise<void> {
  await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [
    U_COMUM,
    `${U_COMUM}@teste`,
  ]);
  await c.query(
    `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'MVFP comum', 'user')
     ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
    [U_COMUM, T, `${U_COMUM}@teste`],
  );
}
async function perm(c: Client, pagina: string, editar: boolean): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U_COMUM]);
    await c.query(
      `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, $4)`,
      [U_COMUM, T, pagina, editar],
    );
  });
}

describe.skipIf(!RODA)("Importar fotos por cor 5B - modelo_variante_foto_preencher", () => {
  it("(a) cor vazia -> 'gravado': snapshot de cor derivado, loja certa, e o _listar mostra o path; outra cor segue vazia", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplica(c);
      const s = await semeia(c);
      expect(await nLinhas(c, s.mInt)).toBe(0);
      expect(okV(await preencher(c, s.mInt, s.vt1, null, "modelos/variante-fotos/a1.jpg"))).toBe(
        "gravado",
      );
      const l = await linha(c, s.mInt, s.vt1, null);
      expect(l).toMatchObject({
        tenant_id: T,
        foto_path: "modelos/variante-fotos/a1.jpg",
        cor_id: s.cor1,
        cor_apelido_id: s.ap1,
        produto_variante_id: null,
      });
      const lst = await listar(c, s.mInt);
      expect(lst.find((v) => v.variante_tecido_id === s.vt1)?.foto_path).toBe(
        "modelos/variante-fotos/a1.jpg",
      );
      expect(lst.find((v) => v.variante_tecido_id === s.vt2)?.foto_path).toBeNull();
      // a 2a cor (SEM apelido: cor_apelido_id NULL) tambem grava, de forma independente
      expect(okV(await preencher(c, s.mInt, s.vt2, null, "modelos/variante-fotos/a2.jpg"))).toBe(
        "gravado",
      );
      expect(await nLinhas(c, s.mInt)).toBe(2);
      // path com espacos nas pontas e aparado
      expect(
        okV(await preencher(c, s.mRev, null, s.pav1, "  modelos/variante-fotos/rev.jpg  ")),
      ).toBe("gravado");
      expect((await linha(c, s.mRev, null, s.pav1)).foto_path).toBe(
        "modelos/variante-fotos/rev.jpg",
      );
    });
  });

  it("(b) 2a chamada com OUTRO path -> 'ja_tinha' e o path (e a linha) NAO mudam", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplica(c);
      const s = await semeia(c);
      expect(
        okV(await preencher(c, s.mInt, s.vt1, null, "modelos/variante-fotos/primeira.jpg")),
      ).toBe("gravado");
      const antes = await linha(c, s.mInt, s.vt1, null);
      expect(
        okV(await preencher(c, s.mInt, s.vt1, null, "modelos/variante-fotos/segunda.jpg")),
      ).toBe("ja_tinha");
      expect(
        okV(await preencher(c, s.mInt, s.vt1, null, "modelos/variante-fotos/primeira.jpg")),
      ).toBe("ja_tinha"); // mesmo path tambem
      expect(await linha(c, s.mInt, s.vt1, null)).toEqual(antes);
      expect(await nLinhas(c, s.mInt)).toBe(1);
      // a cor SEM apelido (NULL na tupla) tambem conflita: NULLS NOT DISTINCT
      expect(okV(await preencher(c, s.mInt, s.vt2, null, "modelos/variante-fotos/v2a.jpg"))).toBe(
        "gravado",
      );
      expect(okV(await preencher(c, s.mInt, s.vt2, null, "modelos/variante-fotos/v2b.jpg"))).toBe(
        "ja_tinha",
      );
      expect((await linha(c, s.mInt, s.vt2, null)).foto_path).toBe(
        "modelos/variante-fotos/v2a.jpg",
      );
      // revenda (ponteiro produto_variante_id)
      expect(okV(await preencher(c, s.mRev, null, s.pav1, "modelos/variante-fotos/r1.jpg"))).toBe(
        "gravado",
      );
      expect(okV(await preencher(c, s.mRev, null, s.pav1, "modelos/variante-fotos/r2.jpg"))).toBe(
        "ja_tinha",
      );
      expect(await linha(c, s.mRev, null, s.pav1)).toMatchObject({
        foto_path: "modelos/variante-fotos/r1.jpg",
        cor_id: s.cor1,
        cor_apelido_id: s.ap1,
      });
    });
  });

  it("(c) depois de um salvar MANUAL -> 'ja_tinha'; o salvar continua sobrescrevendo; remover pelo salvar libera o preencher", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplica(c);
      const s = await semeia(c);
      okV(await salvar(c, s.mInt, s.vt1, null, "modelos/variante-fotos/manual.jpg"));
      expect(
        okV(await preencher(c, s.mInt, s.vt1, null, "modelos/variante-fotos/importada.jpg")),
      ).toBe("ja_tinha");
      expect((await linha(c, s.mInt, s.vt1, null)).foto_path).toBe(
        "modelos/variante-fotos/manual.jpg",
      );
      // o salvar (que sobrescreve) segue igual: troca a foto
      okV(await salvar(c, s.mInt, s.vt1, null, "modelos/variante-fotos/manual2.jpg"));
      expect((await linha(c, s.mInt, s.vt1, null)).foto_path).toBe(
        "modelos/variante-fotos/manual2.jpg",
      );
      expect(
        okV(await preencher(c, s.mInt, s.vt1, null, "modelos/variante-fotos/importada.jpg")),
      ).toBe("ja_tinha");
      // remover (path '' no salvar) deixa a cor vazia de novo -> o preencher grava
      okV(await salvar(c, s.mInt, s.vt1, null, ""));
      expect(await nLinhas(c, s.mInt)).toBe(0);
      expect(okV(await preencher(c, s.mInt, s.vt1, null, "modelos/variante-fotos/nova.jpg"))).toBe(
        "gravado",
      );
      expect((await linha(c, s.mInt, s.vt1, null)).foto_path).toBe(
        "modelos/variante-fotos/nova.jpg",
      );
    });
  });

  it("(d) path '' / so espacos / null -> P0001 mvf_path_obrigatorio e NADA gravado", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplica(c);
      const s = await semeia(c);
      for (const p of ["", "   ", null]) {
        expect(txt(await preencher(c, s.mInt, s.vt1, null, p))).toMatch(
          /^P0001 mvf_path_obrigatorio:/,
        );
      }
      expect(await nLinhas(c, s.mInt)).toBe(0);
      // com foto ja gravada, o path vazio tambem recusa e NAO remove (remover e do salvar)
      okV(await preencher(c, s.mInt, s.vt1, null, "modelos/variante-fotos/fica.jpg"));
      expect(txt(await preencher(c, s.mInt, s.vt1, null, ""))).toMatch(
        /^P0001 mvf_path_obrigatorio:/,
      );
      expect((await linha(c, s.mInt, s.vt1, null)).foto_path).toBe(
        "modelos/variante-fotos/fica.jpg",
      );
    });
  });

  it("(e) ESPELHO: 6 entradas invalidas recebem o MESMO SQLSTATE e o mesmo prefixo no salvar e no preencher; validacao copiada do _salvar_core", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplica(c);
      const s = await semeia(c);
      const FOTO = "modelos/variante-fotos/espelho.jpg";
      const entradas: {
        nome: string;
        modelo: string | null;
        vt: string | null;
        pv: string | null;
      }[] = [
        { nome: "modelo de outra loja", modelo: s.mOutro, vt: s.vt1, pv: null },
        { nome: "variante de outro modelo", modelo: s.mInt, vt: s.vtOutro, pv: null },
        { nome: "interno com produto_variante_id", modelo: s.mInt, vt: null, pv: s.pav1 },
        { nome: "revenda com variante_tecido_id", modelo: s.mRev, vt: s.vt1, pv: null },
        { nome: "os dois ponteiros nulos", modelo: s.mInt, vt: null, pv: null },
        { nome: "os dois ponteiros preenchidos", modelo: s.mInt, vt: s.vt1, pv: s.pav1 },
        { nome: "modelo nulo (extra)", modelo: null, vt: s.vt1, pv: null },
      ];
      const dePar: { nome: string; salvar: Res; preencher: Res }[] = [];
      for (const e of entradas) {
        dePar.push({
          nome: e.nome,
          salvar: await salvar(c, e.modelo, e.vt, e.pv, FOTO),
          preencher: await preencher(c, e.modelo, e.vt, e.pv, FOTO),
        });
      }
      for (const p of dePar) {
        expect(p.salvar.ok, `${p.nome}: o salvar devia recusar`).toBe(false);
        expect(p.preencher.ok, `${p.nome}: o preencher devia recusar`).toBe(false);
        if (!p.salvar.ok && !p.preencher.ok) {
          expect(p.preencher.code, `${p.nome}: SQLSTATE`).toBe(p.salvar.code);
          expect(prefixo(p.preencher), `${p.nome}: prefixo`).toBe(prefixo(p.salvar));
        }
      }
      // sanidade da fixture (nao e a comparacao): os 6+1 casos caem em ramos DIFERENTES e todos sao P0001 (sem 42501 de gate falso)
      expect(dePar.every((p) => !p.salvar.ok && p.salvar.code === "P0001")).toBe(true);
      expect(new Set(dePar.map((p) => prefixo(p.salvar)))).toEqual(
        new Set([
          "mvf_modelo_invalido",
          "mvf_variante_invalida",
          "mvf_sem_variante",
          "mvf_variante_ambigua",
          "mvf_modelo_obrigatorio",
        ]),
      );
      expect(await nLinhas(c, s.mInt)).toBe(0);
      expect(await nLinhas(c, s.mRev)).toBe(0);

      // a validacao do _core novo e COPIA LITERAL da do _salvar_core (sem comentarios, espacos normalizados)
      const norm = (x: string) =>
        x
          .replace(/--[^\n]*/g, "")
          .replace(/\s+/g, " ")
          .trim();
      const fonteSalvar = norm(await prosrcDe(c, SIG_SALVAR_CORE));
      const fontePreencher = norm(await prosrcDe(c, SIG_C));
      const ini = fonteSalvar.indexOf("IF v_tenant IS NULL OR v_tenant =");
      const fimMarca =
        "RAISE EXCEPTION 'mvf_variante_invalida: variante inexistente ou que nao pertence a este produto' USING ERRCODE = 'P0001'; END IF;";
      const fim = fonteSalvar.indexOf(fimMarca);
      expect(ini).toBeGreaterThan(-1);
      expect(fim).toBeGreaterThan(ini);
      const validacao = fonteSalvar.slice(ini, fim + fimMarca.length);
      expect(validacao.length).toBeGreaterThan(800);
      expect(fontePreencher.includes(validacao)).toBe(true);
    });
  });

  it("(f) permissao: sem pagina / so ver / outra pagina = 42501 sem_permissao_pagina; editar passa; modulo desligado e sem login = 42501", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const s = await semeia(c);
      await usuarioComum(c);
      await c.query(`UPDATE public.users SET tenant_id = $1 WHERE id = $2`, [T, U_COMUM]);
      await comoUsuario(c, U_COMUM);
      const SEM = /^42501 sem_permissao_pagina:/;
      const tenta = () => preencher(c, s.mInt, s.vt1, null, "modelos/variante-fotos/perm.jpg");
      await semJwt(c, () =>
        c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U_COMUM]),
      );
      expect(txt(await tenta())).toMatch(SEM);
      await perm(c, "criacao_planejamento", false); // so VER
      expect(txt(await tenta())).toMatch(SEM);
      await perm(c, "criacao_armario", true); // outra pagina
      expect(txt(await tenta())).toMatch(SEM);
      expect(await nLinhas(c, s.mInt)).toBe(0); // as recusas nao gravaram nada
      // controle positivo: editar a pagina certa passa (a 42501 acima vem mesmo do portao de pagina)
      await perm(c, "criacao_planejamento", true);
      expect(okV(await tenta())).toBe("gravado");
      await perm(c, "criacao_desenvolvimento", true); // o OU: a outra pagina tambem serve
      expect(okV(await preencher(c, s.mInt, s.vt2, null, "modelos/variante-fotos/perm2.jpg"))).toBe(
        "gravado",
      );
      // modulo criacao desligado na loja (como o armario: SEM claims; 42501 modulo_desligado)
      await semJwt(c, () =>
        c.query(
          `UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{"criacao": false}'::jsonb WHERE tenant_id = $1`,
          [T],
        ),
      );
      expect(txt(await tenta())).toBe("42501 modulo_desligado: criacao");
      await semJwt(c, () =>
        c.query(
          `UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{"criacao": true}'::jsonb WHERE tenant_id = $1`,
          [T],
        ),
      );
      // sem login (auth.uid() nulo) = o mesmo erro do salvar
      await semUsuario(c);
      const semLogin = await tenta();
      expect(txt(semLogin)).toBe("42501 mvf_nao_autenticado");
      const semLoginSalvar = await salvar(c, s.mInt, s.vt1, null, "x.jpg");
      expect(txt(semLoginSalvar)).toBe(txt(semLogin));
    });
  });

  it("(g) ACL: _core sem EXECUTE p/ PUBLIC/anon/authenticated; wrapper sem anon e com authenticated/service_role; DEFINER + search_path; RAISE so ASCII; sem helper citado a toa", async () => {
    await withTx(async (c) => {
      await aplica(c);
      const priv = async (sig: string) =>
        um<PrivInfo>(
          c,
          `SELECT has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon,
                  has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth,
                  has_function_privilege('service_role', to_regprocedure($1), 'EXECUTE') AS srv,
                  (SELECT p.proacl IS NOT NULL FROM pg_proc p WHERE p.oid = to_regprocedure($1)) AS tem_acl,
                  (SELECT count(*) FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = to_regprocedure($1) AND a.grantee = 0)::int AS publico,
                  (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = to_regprocedure($1)) AS definer,
                  (SELECT p.proconfig FROM pg_proc p WHERE p.oid = to_regprocedure($1)) AS cfg,
                  (SELECT pg_get_function_result(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure($1)) AS retorno`,
          [sig],
        );
      const core = await priv(SIG_C);
      expect(core).toMatchObject({
        anon: false,
        auth: false,
        tem_acl: true,
        publico: 0,
        definer: true,
        retorno: "text",
      });
      expect(core.cfg).toEqual(["search_path=public"]);
      const w = await priv(SIG_W);
      expect(w).toMatchObject({
        anon: false,
        auth: true,
        srv: true,
        tem_acl: true,
        publico: 0,
        definer: true,
        retorno: "text",
      });
      expect(w.cfg).toEqual(["search_path=public"]);
      // RAISE so ASCII (acento em RAISE que o PostgREST devolve como 5xx quebra o codigo): o prosrc inteiro e ASCII
      for (const sig of [SIG_C, SIG_W]) {
        const fonte = await prosrcDe(c, sig);
        expect(
          [...fonte].every((ch) => ch.charCodeAt(0) < 128),
          `${sig} tem nao-ASCII`,
        ).toBe(true);
      }
      // o _core nao cita helper que nao chama (o _down_drop das outras frentes varre o prosrc, inclusive comentarios)
      const fonteCore = await prosrcDe(c, SIG_C);
      for (const h of [
        "_seg_exige_pagina",
        "tenant_module_enabled",
        "_exige_modulos",
        "_tenant_modulo_ligado",
        "_modelo_eh_reprovado",
      ]) {
        expect(fonteCore.includes(h), `core cita ${h}`).toBe(false);
      }
      // o wrapper chama os 2 portoes do irmao e o core novo (NAO o core que sobrescreve)
      const fonteW = await prosrcDe(c, SIG_W);
      expect(fonteW).toContain("tenant_module_enabled('criacao')");
      expect(fonteW).toContain(
        "_seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento')",
      );
      expect(fonteW).toContain("_modelo_variante_foto_preencher_core(");
      expect(fonteW).not.toContain("_modelo_variante_foto_salvar_core");
      expect(fonteCore).not.toContain("_modelo_variante_foto_salvar_core");
      expect(fonteCore).toMatch(
        /ON CONFLICT \(modelo_id, variante_tecido_id, produto_variante_id, cor_id, cor_apelido_id\)\s+DO NOTHING/,
      );
      // o alvo do ON CONFLICT e exatamente o indice unico uq_mvf_variante (mesmas 5 colunas, NULLS NOT DISTINCT)
      const idx = await um<{ cols: string[]; nnd: boolean; unico: boolean }>(
        c,
        `SELECT array_agg(a.attname::text ORDER BY k.ord) AS cols, i.indnullsnotdistinct AS nnd, i.indisunique AS unico
           FROM pg_index i
           CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY k(attnum, ord)
           JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
          WHERE i.indexrelid = 'public.uq_mvf_variante'::regclass
          GROUP BY i.indnullsnotdistinct, i.indisunique`,
      );
      expect(idx).toEqual({
        cols: [
          "modelo_id",
          "variante_tecido_id",
          "produto_variante_id",
          "cor_id",
          "cor_apelido_id",
        ],
        nnd: true,
        unico: true,
      });
    });
  });

  it("salvar, _salvar_core e _listar ficam BYTE A BYTE iguais (md5 do prosrc) antes e depois; aplicar a ida 2x e idempotente", async () => {
    await withTx(async (c) => {
      const antes = await md5Siblings(c);
      expect(antes).toEqual(MD5);
      await aplica(c);
      expect(await md5Siblings(c)).toEqual(antes);
      const m1 = { w: await md5De(c, SIG_W), c: await md5De(c, SIG_C) };
      const acl1 = (
        await c.query(
          `SELECT oid::regprocedure::text AS f, proacl::text AS acl FROM pg_proc WHERE oid = ANY(ARRAY[to_regprocedure($1), to_regprocedure($2)]) ORDER BY 1`,
          [SIG_W, SIG_C],
        )
      ).rows;
      expect(m1.w).not.toBeNull();
      expect(m1.c).not.toBeNull();
      await aplica(c); // 2a vez: CREATE OR REPLACE, mesma coisa
      expect({ w: await md5De(c, SIG_W), c: await md5De(c, SIG_C) }).toEqual(m1);
      const acl2 = (
        await c.query(
          `SELECT oid::regprocedure::text AS f, proacl::text AS acl FROM pg_proc WHERE oid = ANY(ARRAY[to_regprocedure($1), to_regprocedure($2)]) ORDER BY 1`,
          [SIG_W, SIG_C],
        )
      ).rows;
      expect(acl2).toEqual(acl1);
      expect(await md5Siblings(c)).toEqual(antes);
    });
  });

  it("TRAVA: a ida e SO catalogo - nenhuma trava de relacao em tabela de public/auth/storage/realtime (medida por diferenca)", async () => {
    await withTx(async (c) => {
      const travas = async (): Promise<string[]> =>
        (
          await c.query<{ k: string }>(
            `SELECT n.nspname || '.' || r.relname || ':' || l.mode AS k
               FROM pg_locks l
               JOIN pg_class r ON r.oid = l.relation
               JOIN pg_namespace n ON n.oid = r.relnamespace
              WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation'
                AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
              ORDER BY 1`,
          )
        ).rows.map((x) => x.k);
      const antes = new Set(await travas());
      await aplica(c);
      const novas = (await travas()).filter((k) => !antes.has(k));
      expect(novas, "a ida nao pode travar tabela").toEqual([]);
    });
  });

  it("GUARDA: se o _salvar_core vivo difere do corpo copiado, a ida RECUSA (mvf_preencher_dep) e NADA e criado", async () => {
    await withTx(async (c) => {
      await c.query("SAVEPOINT mvfp_guarda");
      // estado "sem a migration": apaga as 2 (se a copia ja as tem) dentro da txn
      await c.query(
        "DROP FUNCTION IF EXISTS public.modelo_variante_foto_preencher(uuid, uuid, uuid, text)",
      );
      await c.query(
        "DROP FUNCTION IF EXISTS public._modelo_variante_foto_preencher_core(uuid, uuid, uuid, text)",
      );
      // re-emite o _salvar_core com uma mudanca trivial de texto (md5 diferente)
      const def = (
        await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [
          SIG_SALVAR_CORE,
        ])
      ).d;
      const alterada = def.replace("RETURN v_id;", "RETURN v_id; -- drift de teste");
      expect(alterada).not.toBe(def);
      await c.query(alterada);
      expect(await md5De(c, SIG_SALVAR_CORE)).not.toBe(MD5[SIG_SALVAR_CORE]);
      const erro = (await aplicarArquivo(c, MIG).then(
        () => null,
        (e: unknown) => e,
      )) as ErroPg | null;
      expect(erro, "a ida devia recusar").not.toBeNull();
      expect(erro?.code).toBe("P0001");
      expect(String(erro?.message)).toMatch(/mvf_preencher_dep/);
      expect(await md5De(c, SIG_W)).toBeNull();
      expect(await md5De(c, SIG_C)).toBeNull();
      // desfaz a adulteracao do teste: o _salvar_core volta ao md5 de verdade
      await c.query("ROLLBACK TO SAVEPOINT mvfp_guarda");
      await c.query("RELEASE SAVEPOINT mvfp_guarda");
      expect(await md5De(c, SIG_SALVAR_CORE)).toBe(MD5[SIG_SALVAR_CORE]);
      // e com o corpo certo a ida passa
      await aplica(c);
      expect(await md5De(c, SIG_C)).not.toBeNull();
    });
  });

  it("(h) _down aplica e as 2 funcoes somem (idempotente; o resto intacto); reaplicar a ida e idempotente e volta a gravar", async () => {
    await withTx(async (c) => {
      await comoUsuario(c);
      await aplica(c);
      const s = await semeia(c);
      expect(await md5De(c, SIG_W)).not.toBeNull();
      expect(await md5De(c, SIG_C)).not.toBeNull();
      expect(okV(await preencher(c, s.mInt, s.vt1, null, "modelos/variante-fotos/h1.jpg"))).toBe(
        "gravado",
      );
      await aplicarArquivo(c, DOWN);
      expect(await md5De(c, SIG_W)).toBeNull();
      expect(await md5De(c, SIG_C)).toBeNull();
      expect(await md5Siblings(c)).toEqual(MD5); // nao toca nas irmas
      await aplicarArquivo(c, DOWN); // 2a vez: IF EXISTS
      expect(await md5De(c, SIG_W)).toBeNull();
      // a foto ja gravada fica (a volta so apaga funcao: nao ha dado a guardar) e o preencher some de verdade
      expect((await linha(c, s.mInt, s.vt1, null)).foto_path).toBe("modelos/variante-fotos/h1.jpg");
      const sem = await preencher(c, s.mInt, s.vt2, null, "modelos/variante-fotos/h2.jpg");
      expect(sem.ok).toBe(false);
      expect(!sem.ok && sem.code).toBe("42883");
      // reaplica a ida (2x): volta a funcionar, ainda respeitando a foto que ja estava la
      await aplica(c);
      await aplica(c);
      expect(okV(await preencher(c, s.mInt, s.vt1, null, "modelos/variante-fotos/h3.jpg"))).toBe(
        "ja_tinha",
      );
      expect(okV(await preencher(c, s.mInt, s.vt2, null, "modelos/variante-fotos/h2.jpg"))).toBe(
        "gravado",
      );
      expect(await md5Siblings(c)).toEqual(MD5);
    });
  });
});
