// Segurança do Deploy E, parte (b) — Tarefa 3 (20261231999802): as 3 funções que LEEM cadastro por id passam a filtrar a loja.
//   fn_modelo_markup_congela (2 leituras de linhas.markup), fn_modelo_ref_auto (categoria e subcategoria 1) e _ref_montar_sigla (4 leituras de nome).
// O furo: a chave estrangeira só confere que o id EXISTE; a função DEFINER lia o markup/o nome do cadastro de OUTRA loja e gravava no card da primeira.
// A 999801 (gatilho de loja) já recusa a gravação desse id; esta tarefa fecha a LEITURA por dentro (defesa em profundidade: 2ª camada).
// Como montar a linha cruzada: o gatilho da 999801 recusa o caminho normal. Os casos de REF montam a linha como DONO DO BANCO com
// `session_replication_role = replica` (nenhum gatilho dispara) e voltam a `origin` para o gatilho de REF rodar; os de markup aplicam o FREIO da 999801
// (`_down`, função passa-direto) dentro da transação, porque o ramo do markup só roda quando `linha_id` MUDA no próprio UPDATE/INSERT.
// SÓ na cópia local; tudo em BEGIN…ROLLBACK (a 999802 é aplicada DENTRO da transação quando ainda não está viva; nunca \i).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, um, RODA_SEGB, comoUsuarioRls, SEGB802_MD5, SEGB802_DOWN, md5Segb802, desfazSegB802SePreciso, segB802Viva } from "./seg-b-helpers";
import { TENANT_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";

const MIG = "supabase/migrations/20261231999802_seg_b_loja_leituras.sql";
const DOWN = SEGB802_DOWN;
const DOWN_801 = "supabase/rollback/20261231999801_seg_b_loja_fk_down.sql";
const A = TENANT_TESTE;
const TRES = Object.values(SEGB802_MD5);
const CFG_PARTES = { partes: ["familia", "grupo", "categoria", "sub1", "sub2"], separador: "-" };

type Ids = { grupo: string; cat: string; sub1: string; sub2: string; linha: string; colecao: string };
type Palco = { B: string; a: Ids; b: Ids; cardA: string; comumA: string };

/** O "antes": a 802 desfeita na transação (sem efeito se não estava viva). */
async function estadoAntes(c: Client): Promise<void> {
  await c.query("SET LOCAL statement_timeout = '180s'");
  await c.query("SET LOCAL lock_timeout = '10s'");
  await desfazSegB802SePreciso(c);
}
/** O "depois": aplica a 999802 dentro da transação (idempotente se já está viva). */
async function ida(c: Client): Promise<void> {
  await aplicarArquivo(c, MIG);
}

async function cadastros(c: Client, t: string, nomes: { g: string; c: string; s1: string; s2: string }, markup: number, rotulo: string): Promise<Ids> {
  const ins = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, `${sql} RETURNING id`, p)).id;
  const grupo = await ins(`INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, $2)`, [t, nomes.g]);
  const cat = await ins(`INSERT INTO public.categorias_produto (tenant_id, nome, grupo_id) VALUES ($1, $2, $3)`, [t, nomes.c, grupo]);
  const sub1 = await ins(`INSERT INTO public.subcategorias1_produto (tenant_id, nome, categoria_id) VALUES ($1, $2, $3)`, [t, nomes.s1, cat]);
  const sub2 = await ins(`INSERT INTO public.subcategorias2_produto (tenant_id, nome, categoria_id) VALUES ($1, $2, $3)`, [t, nomes.s2, cat]);
  const linha = await ins(`INSERT INTO public.linhas (tenant_id, nome, markup) VALUES ($1, $2, $3)`, [t, `SEGB802 linha ${rotulo}`, markup]);
  const colecao = await ins(`INSERT INTO public.colecoes (tenant_id, nome, status) VALUES ($1, $2, 'rascunho')`, [t, `SEGB802 col ${rotulo}`]);
  return { grupo, cat, sub1, sub2, linha, colecao };
}

async function usuarioComum(c: Client, uid: string, tenant: string): Promise<void> {
  await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [uid, `${uid}@teste`]);
  await c.query(
    `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'Segb802 comum', 'user')
     ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`, [uid, tenant, `${uid}@teste`]);
  await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [uid]);
  for (const p of ["criacao_planejamento", "criacao_desenvolvimento"]) {
    await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [uid, tenant, p]);
  }
}

/** Palco: loja A (a do teste) e outra loja ativa B, cada uma com grupo/categoria/sub1/sub2/linha/coleção; um card de A (categoria e sub1 de A, SEM linha: markup_editado nulo). */
async function palco(c: Client): Promise<Palco> {
  await c.query("SELECT set_config('request.jwt.claims', '', true)");
  const B = (await um<{ id: string }>(c, `SELECT id FROM public.tenants WHERE id <> $1 AND coalesce(ativo, true) ORDER BY nome, id LIMIT 1`, [A])).id;
  for (const m of ["criacao"]) {
    await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || jsonb_build_object($2::text, true) WHERE tenant_id = $1`, [A, m]);
  }
  // nomes SO com letras (a sigla usa so letras); os da loja B tem letras que nenhum nome da loja A tem (Z, Q, X): se uma delas aparecer na REF da A, vazou
  const a = await cadastros(c, A, { g: "Alfagrp", c: "Alfacat", s1: "Alfaum", s2: "Alfadois" }, 2.0, "a");
  const b = await cadastros(c, B, { g: "Zqxgrp", c: "Zqxcat", s1: "Zqxum", s2: "Zqxdois" }, 4.84, "b");
  const comumA = "b8020000-0000-4000-8000-0000000000c1";
  await usuarioComum(c, comumA, A);
  const cardA = (await um<{ id: string }>(c,
    `INSERT INTO public.modelos (tenant_id, nome, colecao_id, origem, categoria_principal_id, subcategoria1_id)
     VALUES ($1, 'SEGB802 card A', $2, 'interno', $3, $4) RETURNING id`, [A, a.colecao, a.cat, a.sub1])).id; // sem linha: markup_editado nasce nulo
  return { B, a, b, cardA, comumA };
}

/** Monta um card de A com categoria e subcategoria 1 da loja B, como dono do banco com os gatilhos desligados (replica), e devolve ao modo normal. */
async function cruzaRef(c: Client, p: Palco): Promise<void> {
  await c.query("SET LOCAL session_replication_role = replica");
  await c.query(
    `UPDATE public.modelos SET categoria_principal_id = $2, subcategoria1_id = $3, ordem_criacao_enviada = true, ref_auto = NULL, ref = NULL WHERE id = $1`,
    [p.cardA, p.b.cat, p.b.sub1]);
  await c.query("SET LOCAL session_replication_role = origin");
}
/** Rodada 1 (I-1 da revisao): a categoria de A passa a apontar para o GRUPO de B (so o dono do banco com os gatilhos desligados monta isso: a 999801 recusa o caminho normal). */
async function cruzaGrupo(c: Client, p: Palco): Promise<void> {
  await c.query("SET LOCAL session_replication_role = replica");
  await c.query(`UPDATE public.categorias_produto SET grupo_id = $2 WHERE id = $1`, [p.a.cat, p.b.grupo]);
  await c.query(`UPDATE public.modelos SET ordem_criacao_enviada = true, ref_auto = NULL, ref = NULL WHERE id = $1`, [p.cardA]);
  await c.query("SET LOCAL session_replication_role = origin");
}
const cfg = (c: Client, v: unknown) => c.query(`UPDATE public.tenant_config SET ref_config = $2::jsonb WHERE tenant_id = $1`, [A, v === null ? null : JSON.stringify(v)]);
/** Dispara o gatilho de REF no card (nenhuma coluna de FK muda: o gatilho de loja não entra) e devolve a REF. */
async function refDe(c: Client, id: string): Promise<string | null> {
  await c.query(`UPDATE public.modelos SET ref_auto = NULL, ref = NULL WHERE id = $1`, [id]);
  return (await um<{ r: string | null }>(c, `SELECT ref_auto AS r FROM public.modelos WHERE id = $1`, [id])).r;
}
const semNumero = (r: string | null) => (r ?? "").replace(/[0-9]+$/, "");
const mk = async (c: Client, id: string) => (await um<{ m: number | null }>(c, `SELECT markup_editado::float8 AS m FROM public.modelos WHERE id = $1`, [id])).m;

describe.skipIf(!RODA_SEGB)("Tarefa 3 (999802): markup e REF leem cadastro só da própria loja", () => {
  it("markup: UPDATE de linha_id para a linha da loja B não copia o markup de B (card com markup_editado nulo continua nulo)", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      const p = await palco(c);
      await aplicarArquivo(c, DOWN_801); // FREIO da 999801: sem ele a 999801 recusa antes e a leitura nem chega a rodar
      await ida(c);
      expect(await mk(c, p.cardA)).toBeNull();
      await c.query(`UPDATE public.modelos SET linha_id = $2 WHERE id = $1`, [p.cardA, p.b.linha]);
      expect(await mk(c, p.cardA)).toBeNull(); // antes da 999802: 4.84 (o markup de B)
    }));

  it("markup: o mesmo furo como USUARIO COMUM (papel authenticated, RLS valendo) também não copia o markup de B", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      const p = await palco(c);
      await aplicarArquivo(c, DOWN_801);
      await ida(c);
      await comoUsuarioRls(c, p.comumA, async () => {
        await c.query(`UPDATE public.modelos SET linha_id = $2 WHERE id = $1`, [p.cardA, p.b.linha]);
      });
      expect(await mk(c, p.cardA)).toBeNull();
    }));

  it("markup: INSERT de card com linha_id da loja B deixa markup_editado nulo; com a linha da própria loja segue copiando (2); troca de linha da própria loja também", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      const p = await palco(c);
      await aplicarArquivo(c, DOWN_801);
      await ida(c);
      const ins = async (linha: string) =>
        (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, linha_id, colecao_id, origem) VALUES ($1, 'SEGB802 novo', $2, $3, 'interno') RETURNING id`,
          [A, linha, p.a.colecao])).id;
      expect(await mk(c, await ins(p.b.linha))).toBeNull(); // antes da 999802: 4.84
      expect(await mk(c, await ins(p.a.linha))).toBe(2); // controle: a linha da própria loja copia
      // UPDATE (ramo "trocou de linha e nunca teve markup"): outra linha da própria loja
      const outra = (await um<{ id: string }>(c, `INSERT INTO public.linhas (tenant_id, nome, markup) VALUES ($1, 'SEGB802 linha a2', 3.5) RETURNING id`, [A])).id;
      await c.query(`UPDATE public.modelos SET linha_id = $2 WHERE id = $1`, [p.cardA, outra]);
      expect(await mk(c, p.cardA)).toBe(3.5);
    }));

  it("REF (com montagem configurada): card de A com categoria/sub1 de B não ganha letra do nome de B na REF", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      const p = await palco(c);
      await cfg(c, CFG_PARTES);
      await ida(c);
      await cruzaRef(c, p);
      const ref = await refDe(c, p.cardA);
      expect(ref, "a REF deveria nascer so com a familia").toMatch(/^I/);
      expect(ref).not.toMatch(/[ZQXzqx]/); // antes da 999802: "I-ZQ-Z-ZQ..." (nome de B)
    }));

  it("REF (sem montagem configurada, caminho de reserva): card de A com categoria/sub1 de B não gera sigla com o nome de B", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      const p = await palco(c);
      await cfg(c, null);
      await ida(c);
      await cruzaRef(c, p);
      const ref = await refDe(c, p.cardA);
      expect(ref ?? "").not.toMatch(/[ZQXzqx]/); // antes da 999802: "ZQZZQ..." (nome de B)
      expect(semNumero(ref)).toBe("");
    }));

  it("REF (Rodada 1, I-1): categoria da PROPRIA loja apontando para o GRUPO de B nao leva letras do nome do grupo de B (reserva e montagem); com o texto antigo leva", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      const p = await palco(c);
      await cruzaGrupo(c, p);
      await cfg(c, null);
      expect(await refDe(c, p.cardA), "reserva, texto de ANTES da 999802 (o JOIN do grupo nao filtra a loja)").toMatch(/[ZQX]/);
      await ida(c);
      await cfg(c, null);
      const reserva = await refDe(c, p.cardA);
      expect(reserva ?? "", "reserva, com a 999802: sem letra do grupo de B").not.toMatch(/[ZQXzqx]/);
      expect(semNumero(reserva), "sem o grupo de B a sigla fica so com categoria e sub1 de A").toBe("AAL");
      await cfg(c, CFG_PARTES);
      const montada = await refDe(c, p.cardA);
      expect(montada, "montagem configurada: a familia e o que sobra").toMatch(/^I/);
      expect(montada ?? "").not.toMatch(/[ZQXzqx]/);
    }));

  it("REF (Rodada 1): categoria de A SEM grupo de outra loja gera a MESMA REF de antes (controle: o filtro novo nao esconde o grupo da propria loja)", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      const p = await palco(c);
      await c.query(`UPDATE public.modelos SET ordem_criacao_enviada = true, ref_auto = NULL, ref = NULL WHERE id = $1`, [p.cardA]);
      await cfg(c, null);
      const antes = semNumero(await refDe(c, p.cardA));
      expect(antes).toBe("ALAAL");
      await ida(c);
      expect(semNumero(await refDe(c, p.cardA))).toBe("ALAAL");
    }));

  it("REF: card normal de A gera a MESMA REF de antes (com e sem montagem configurada), comparada na mesma transação", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      const p = await palco(c);
      await c.query(`UPDATE public.modelos SET ordem_criacao_enviada = true, ref_auto = NULL, ref = NULL WHERE id = $1`, [p.cardA]);
      const antes: Record<string, string> = {};
      for (const [k, v] of [["cfg", CFG_PARTES], ["reserva", null]] as const) {
        await cfg(c, v);
        antes[k] = semNumero(await refDe(c, p.cardA));
      }
      expect(antes.cfg).toBe("I-AL-A-AL"); // o que a loja A gera hoje (familia, grupo, categoria, sub1; sub2 vazia)
      expect(antes.reserva).toBe("ALAAL");
      await ida(c);
      for (const [k, v] of [["cfg", CFG_PARTES], ["reserva", null]] as const) {
        await cfg(c, v);
        expect(semNumero(await refDe(c, p.cardA)), k).toBe(antes[k]);
      }
    }));

  it("_ref_montar_sigla(loja A, 'interno', grupo/categoria/sub1/sub2 de B) não devolve trecho de nome de B; com os ids de A devolve o mesmo de antes", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      const p = await palco(c);
      await cfg(c, CFG_PARTES);
      const montar = (g: string | null, ct: string | null, s1: string | null, s2: string | null) =>
        um<{ s: string | null }>(c, `SELECT public._ref_montar_sigla($1::uuid, 'interno', $2::uuid, $3::uuid, $4::uuid, $5::uuid) AS s`, [A, g, ct, s1, s2]).then((r) => r.s);
      const proprioAntes = await montar(p.a.grupo, p.a.cat, p.a.sub1, p.a.sub2);
      expect(proprioAntes).toBe("I-AL-A-AL-AL");
      await ida(c);
      expect(await montar(p.a.grupo, p.a.cat, p.a.sub1, p.a.sub2)).toBe(proprioAntes);
      const cruzado = await montar(p.b.grupo, p.b.cat, p.b.sub1, p.b.sub2); // as 4 leituras de uma vez
      expect(cruzado).toBe("I"); // antes da 999802: "I-ZQ-Z-ZQ-ZQ"
      // cada uma das 4 sozinha
      expect(await montar(p.b.grupo, null, null, null)).toBe("I");
      expect(await montar(null, p.b.cat, null, null)).toBe("I");
      expect(await montar(null, null, p.b.sub1, null)).toBe("I");
      expect(await montar(null, null, null, p.b.sub2)).toBe("I");
    }));

  it("md5 DEPOIS das 3 funções, ACL/SECURITY/search_path/volatilidade preservados e ciclo ida -> _down -> ida (idempotente)", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      const traits = async () =>
        (await c.query(
          `SELECT p.oid::regprocedure::text AS sig, coalesce(p.proacl::text, '') AS acl, p.prosecdef, p.provolatile, coalesce(p.proconfig::text, '') AS cfg, p.proowner::regrole::text AS dono,
                  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
             FROM pg_proc p WHERE p.oid = ANY (ARRAY[${TRES.map((f) => `to_regprocedure('${f.sig}')`).join(", ")}]) ORDER BY 1`)).rows;
      for (const f of TRES) expect(await md5Segb802(c, f.sig), `${f.sig} antes`).toBe(f.antes);
      const t0 = await traits();
      expect(t0).toHaveLength(3);
      await ida(c);
      for (const f of TRES) expect(await md5Segb802(c, f.sig), `${f.sig} depois`).toBe(f.depois);
      expect(await traits()).toEqual(t0); // ACL, DEFINER/INVOKER, search_path, volatilidade, dono: iguais
      await ida(c); // idempotente
      for (const f of TRES) expect(await md5Segb802(c, f.sig), `${f.sig} depois (2a ida)`).toBe(f.depois);
      expect(await segB802Viva(c)).toBe(true);
      await aplicarArquivo(c, DOWN);
      for (const f of TRES) expect(await md5Segb802(c, f.sig), `${f.sig} _down`).toBe(f.antes);
      expect(await traits()).toEqual(t0);
      expect(await segB802Viva(c)).toBe(false);
      await aplicarArquivo(c, DOWN); // _down repetido: aceita o ANTES
      await ida(c);
      for (const f of TRES) expect(await md5Segb802(c, f.sig), `${f.sig} ida de novo`).toBe(f.depois);
    }));

  it("desfazSegB802SePreciso: com a 802 viva volta ao ANTES; sem ela não faz nada", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      await desfazSegB802SePreciso(c); // nao viva: sem efeito
      for (const f of TRES) expect(await md5Segb802(c, f.sig)).toBe(f.antes);
      await ida(c);
      await desfazSegB802SePreciso(c);
      for (const f of TRES) expect(await md5Segb802(c, f.sig)).toBe(f.antes);
    }));

  it("o teste enxerga o furo: com o _down (texto antigo) o markup de B VAZA; com a ida, não (prova de que os casos acima não passam por acaso)", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      const p = await palco(c);
      await aplicarArquivo(c, DOWN_801);
      await c.query(`UPDATE public.modelos SET linha_id = $2 WHERE id = $1`, [p.cardA, p.b.linha]);
      expect(await mk(c, p.cardA), "com o texto antigo").toBe(4.84);
      await ida(c);
      const outro = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, colecao_id, origem) VALUES ($1, 'SEGB802 card A2', $2, 'interno') RETURNING id`, [A, p.a.colecao])).id;
      await c.query(`UPDATE public.modelos SET linha_id = $2 WHERE id = $1`, [outro, p.b.linha]);
      expect(await mk(c, outro), "com a 999802").toBeNull();
    }));

  it("o teste enxerga o furo da REF: com o texto antigo a REF de A leva letras do nome de B (nos 2 caminhos e na sigla direta); com a 999802, não", () =>
    withTx(async (c) => {
      await estadoAntes(c);
      const p = await palco(c);
      await cruzaRef(c, p);
      await cfg(c, CFG_PARTES);
      expect(await refDe(c, p.cardA), "montagem configurada, texto antigo").toMatch(/[ZQX]/);
      const direta = () => um<{ s: string }>(c, `SELECT public._ref_montar_sigla($1::uuid, 'interno', $2::uuid, $3::uuid, $4::uuid, $5::uuid) AS s`, [A, p.b.grupo, p.b.cat, p.b.sub1, p.b.sub2]);
      expect((await direta()).s, "sigla direta, texto antigo").toMatch(/[ZQX]/);
      await cfg(c, null);
      expect(await refDe(c, p.cardA), "caminho de reserva, texto antigo").toMatch(/[ZQX]/);
      await ida(c);
      await cfg(c, CFG_PARTES);
      expect((await direta()).s).toBe("I");
      expect(await refDe(c, p.cardA)).not.toMatch(/[ZQXzqx]/);
      await cfg(c, null);
      expect(await refDe(c, p.cardA) ?? "").not.toMatch(/[ZQXzqx]/);
    }));
});
