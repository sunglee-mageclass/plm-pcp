// Frente "OC Tecido › campo Entrada" — T1 (BANCO): 6 colunas em ocs_tecido + `_salvar_oc_tecido_core` regenerado (chave ausente = mantém) + RPC de leitura
// `opcoes_entrada_oc_tecido()` (migration `20261231250000_oc_tecido_entrada`; `_down` NEUTRO e `_down_drop` em supabase/rollback). Desenho:
// docs/superpowers/specs/2026-12-16-oc-tecido-campo-entrada-design.md (§3.1–3.3); plano: docs/superpowers/plans/2026-12-16-oc-tecido-campo-entrada.md (T1).
// Cada caso em transação revertida (withTx) e SÓ na cópia local: a migration e os inversos são aplicados DENTRO da txn (mig-txn/entrada-helpers, nunca \i) — NADA é
// aplicado na cópia compartilhada (a E1 roda a suíte na MESMA cópia: ver "Trava × E1" do plano). Fixtures = INSERT/UPDATE dentro da txn como postgres (tudo volta no ROLLBACK).
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semUsuario, um, dbUrl, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { md5AudgSucessor } from "./audg-helpers";
import {
  aplicaEntrada,
  voltaAuditoriaSeGancho,
  voltaEntradaExportSePreciso,
  entradaViva,
  ENTRADA_MIG,
  ENTRADA_DOWN,
  ENTRADA_DOWN_DROP,
  ENTRADA_MD5,
  ENTRADA_DEPS,
  ENTRADA_SIG_CORE,
  ENTRADA_SIG_OPCOES,
  ENTRADA_ACL_CORE,
  ENTRADA_ACL_OPCOES,
  ENTRADA_COLUNAS,
  ENTRADA_CHK,
  ENTRADA_FKEY,
  ENTRADA_IDX,
} from "./entrada-helpers";

const RODA = hasDb && ehBancoLocal();
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";
const AVE_RARA_COMUM = "174518a5-569f-4954-9010-24204b345508"; // alan.lima (sem super_admin)
const SEIS = Object.keys(ENTRADA_COLUNAS);
const CQ_DOWN = "supabase/rollback/20261107100000_cq_tecido_no_salvar_oc_down.sql";

type Oc = Record<string, unknown>;
type Opcoes = { colecoes: { id: string | null; nome: string; subcolecoes: string[] }[]; meses: { ordem: number; rotulo: string }[]; anos: string[] };

/** Roda `sql` num SAVEPOINT; erro volta ao savepoint e vira "<code> <message>" (+ constraint). */
async function tenta(c: Client, sql: string, params: unknown[] = []): Promise<string> {
  await c.query("SAVEPOINT entr_t");
  try {
    await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT entr_t");
    return "PASSOU";
  } catch (e) {
    const er = e as { code?: string; message?: string; constraint?: string };
    await c.query("ROLLBACK TO SAVEPOINT entr_t");
    await c.query("RELEASE SAVEPOINT entr_t");
    return `${er.code} ${er.message}${er.constraint ? ` [${er.constraint}]` : ""}`;
  }
}
/** aplicarArquivo que devolve "PASSOU" ou "<code> <message>" (o aplicarArquivo já volta ao savepoint dele) e zera as travas que a migration deixa na txn. */
async function aplica(c: Client, rel: string): Promise<string> {
  try {
    await voltaAuditoriaSeGancho(c); // sob AUDG_TXN=1 a guarda da 250000 (fn_audit 63e5855f) exige a auditoria desfeita nesta txn
    await aplicarArquivo(c, rel);
    return "PASSOU";
  } catch (e) {
    const er = e as { code?: string; message?: string };
    return `${er.code} ${er.message}`;
  } finally {
    await c.query("SET LOCAL transaction_timeout = 0");
    await c.query("SET LOCAL lock_timeout = '3s'");
    await c.query("SET LOCAL check_function_bodies = on");
  }
}
async function md5De(c: Client, sig: string): Promise<string | null> {
  return (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
}
/** A 250000 viva NESTA txn (aplica dentro da txn se a cópia ainda não a tem). Este arquivo é da 250000: sob `ENTRADA_TXN=1` a 260000 (core do Exportar, T2) já vem POR CIMA e tira-se ANTES (o `_down_drop` da 250000 recusa enquanto ela cita as colunas). */
async function viva(c: Client): Promise<void> {
  await aplicaEntrada(c, "250000");
  await voltaEntradaExportSePreciso(c);
  expect(await entradaViva(c)).toBe(true);
  expect(await md5De(c, ENTRADA_SIG_CORE)).toBe(ENTRADA_MD5.core.depois);
  expect(await md5De(c, ENTRADA_SIG_OPCOES)).toBe(ENTRADA_MD5.opcoes.depois);
}
async function colunasDaEntrada(c: Client): Promise<Record<string, string>> {
  const { rows } = await c.query<{ n: string; t: string }>(
    `SELECT a.attname::text AS n, format_type(a.atttypid, a.atttypmod) AS t FROM pg_attribute a
      WHERE a.attrelid = 'public.ocs_tecido'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attname::text = ANY ($1) ORDER BY 1`,
    [SEIS],
  );
  return Object.fromEntries(rows.map((r) => [r.n, r.t]));
}

// ---------------------------------------------------------------- fixtures de OC
type Fix = { art: string; varId: string; emp: string; col: string };
async function fixture(c: Client): Promise<Fix> {
  const av = await um<{ art: string; v: string } | undefined>(
    c,
    `SELECT a.id AS art, v.id AS v FROM variantes_tecido v JOIN artigos a ON a.id = v.artigo_id WHERE a.tenant_id = $1 ORDER BY v.id LIMIT 1`,
    [TENANT_TESTE],
  );
  const emp = await um<{ id: string } | undefined>(c, `SELECT id FROM empresas WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [TENANT_TESTE]);
  const col = await um<{ id: string } | undefined>(c, `SELECT id FROM colecoes WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [TENANT_TESTE]);
  expect(av && emp && col, "a Loja Teste precisa de tecido/variante, empresa e coleção").toBeTruthy();
  return { art: av!.art, varId: av!.v, emp: emp!.id, col: col!.id };
}
let SEQ = 0;
/** Cabeçalho SEM as chaves da Entrada (como o `_plan_tecido_fazer_pedido_core` monta o `_oc`). */
function ocBase(f: Fix, extra: Oc = {}): Oc {
  SEQ += 1;
  return {
    numero_pedido: `ZZ-ENT-${process.pid}-${SEQ}`,
    empresa_id: f.emp,
    data_pedido: "2026-12-01",
    data_prevista_entrega: "2027-01-10",
    prazo_pagamento: "30",
    quantidade_prazos: 1,
    parcelas_recebimento: [],
    valor_previsto_total: 500,
    valor_real_total: 0,
    status: "encomendado",
    ...extra,
  };
}
const itemNovo = (f: Fix, qtd = 100): Oc => ({
  id: null, artigo_id: f.art, artigo_numero: 1, variante_tecido_id: f.varId, quantidade_pedida: qtd, quantidade_recebida: 0, rendimento: null, cancelado: false,
});
async function itensPayload(c: Client, ocId: string, qtd?: number): Promise<Oc[]> {
  const { rows } = await c.query(
    `SELECT id, artigo_id, artigo_numero, variante_tecido_id, quantidade_pedida, quantidade_recebida, rendimento, cancelado FROM ocs_tecido_itens WHERE oc_tecido_id = $1 ORDER BY id`,
    [ocId],
  );
  return rows.map((r) => ({
    id: r.id, artigo_id: r.artigo_id, artigo_numero: r.artigo_numero, variante_tecido_id: r.variante_tecido_id,
    quantidade_pedida: qtd ?? Number(r.quantidade_pedida), quantidade_recebida: Number(r.quantidade_recebida ?? 0), rendimento: r.rendimento, cancelado: r.cancelado,
  }));
}
/** `_salvar_oc_tecido_core` direto (a conexão é postgres: ignora o REVOKE; auth.uid() vem das claims). */
async function salva(c: Client, ocId: string | null, oc: Oc, itens: Oc[], revBase: number | null = null): Promise<string> {
  const r = await um<{ id: string }>(c, `SELECT public._salvar_oc_tecido_core($1::uuid, $2::jsonb, $3::jsonb, $4::integer) AS id`, [ocId, JSON.stringify(oc), JSON.stringify(itens), revBase]);
  return r.id;
}
/** Cria a OC com `extra` no `_oc`; devolve `oc` SEM as 6 chaves da Entrada (o `_oc` de um Salvar "de aba velha"/CQ: quem quiser mandá-las acrescenta). */
async function criaOc(c: Client, f: Fix, extra: Oc = {}): Promise<{ id: string; oc: Oc }> {
  const criado = ocBase(f, extra);
  const id = await salva(c, null, criado, [itemNovo(f)]);
  const oc = Object.fromEntries(Object.entries(criado).filter(([k]) => !SEIS.includes(k)));
  return { id, oc };
}
async function linha(c: Client, id: string) {
  return um<{ entrada: string | null; entrada_colecao_id: string | null; entrada_colecao: string | null; entrada_subcolecao: string | null; entrada_mes: number | null; entrada_ano: string | null; rev: number; observacoes_entrega: string | null; status: string }>(
    c,
    `SELECT entrada, entrada_colecao_id, entrada_colecao, entrada_subcolecao, entrada_mes, entrada_ano, rev, observacoes_entrega, status FROM ocs_tecido WHERE id = $1`,
    [id],
  );
}
const SEIS_NULOS = { entrada: null, entrada_colecao_id: null, entrada_colecao: null, entrada_subcolecao: null, entrada_mes: null, entrada_ano: null };
/** Retrato inteiro da OC (linha + itens + parcelas) para provar "NADA gravado". */
async function retrato(c: Client, id: string) {
  return um<{ oc: unknown; itens: unknown; parcelas: number }>(
    c,
    `SELECT (SELECT to_jsonb(o) FROM ocs_tecido o WHERE o.id = $1) AS oc,
            (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id), '[]'::jsonb) FROM ocs_tecido_itens i WHERE i.oc_tecido_id = $1) AS itens,
            (SELECT count(*)::int FROM parcelas p WHERE p.oc_tecido_id = $1) AS parcelas`,
    [id],
  );
}
async function nOcs(c: Client): Promise<number> {
  return (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM ocs_tecido WHERE tenant_id = $1`, [TENANT_TESTE])).n;
}
const ENTRADA_COMPLETA = (colId: string): Oc => ({
  entrada: "  entrada de Novembro, coleção Resort 27, R1  ",
  entrada_colecao_id: colId,
  entrada_colecao: "  Resort 27 ",
  entrada_subcolecao: " R1 ",
  entrada_mes: 11,
  entrada_ano: " 2027 ",
});
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

// ---------------------------------------------------------------- helpers das opções (RPC de leitura)
async function como(c: Client, uid: string, tenant?: string): Promise<void> {
  await semUsuario(c);
  if (tenant) await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [tenant, uid]);
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
}
/** Chama a RPC como o PAPEL authenticated (como o PostgREST faz), com as claims já postas. */
async function opcoes(c: Client): Promise<Opcoes> {
  await c.query("SET LOCAL ROLE authenticated");
  try {
    return (await um<{ r: Opcoes }>(c, "SELECT public.opcoes_entrada_oc_tecido() AS r")).r;
  } finally {
    await c.query("RESET ROLE");
  }
}
const MESES_PT = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

describe.skipIf(!RODA)("OC Tecido › Entrada — T1 banco: colunas + _salvar_oc_tecido_core + opcoes_entrada_oc_tecido()", () => {
  // =============================================================== o core grava a Entrada
  it("INSERT grava as 6; '' e espaços = NULL; textos aparados", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      const { id } = await criaOc(c, f, ENTRADA_COMPLETA(f.col));
      expect(await linha(c, id)).toMatchObject({
        entrada: "entrada de Novembro, coleção Resort 27, R1",
        entrada_colecao_id: f.col,
        entrada_colecao: "Resort 27",
        entrada_subcolecao: "R1",
        entrada_mes: 11,
        entrada_ano: "2027",
      });
      // mês como TEXTO ("11") também vale; '' e só espaços = NULL nas 6
      const b = await criaOc(c, f, { ...SEIS_NULOS, entrada: "   ", entrada_colecao_id: "", entrada_colecao: "", entrada_subcolecao: "  ", entrada_mes: "", entrada_ano: " " });
      expect(await linha(c, b.id)).toMatchObject(SEIS_NULOS);
      const m = await criaOc(c, f, { entrada_mes: "11" });
      expect((await linha(c, m.id)).entrada_mes).toBe(11);
    });
  });

  it("UPDATE sem as 6 chaves mantém (aba velha / CQ de Tecido); pelo wrapper salvar_oc_tecido como authenticated também", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      const { id, oc } = await criaOc(c, f, ENTRADA_COMPLETA(f.col));
      const antes = await linha(c, id);
      // `_oc` do site velho: SEM nenhuma das 6 chaves (e com outro campo mudado: o UPDATE roda inteiro)
      await salva(c, id, { ...oc, observacoes_entrega: "mudou pela aba velha" }, await itensPayload(c, id));
      const depois = await linha(c, id);
      expect(depois.observacoes_entrega).toBe("mudou pela aba velha");
      for (const k of SEIS) expect(depois[k as keyof typeof depois], k).toEqual(antes[k as keyof typeof antes]);
      expect(depois.entrada_colecao_id).toBe(f.col);
      // pelo wrapper (S3a), como o papel do PostgREST: chave ausente continua mantendo
      await c.query("SET LOCAL ROLE authenticated");
      try {
        await c.query(`SELECT public.salvar_oc_tecido($1::uuid, $2::jsonb, $3::jsonb)`, [id, JSON.stringify({ ...oc, observacoes_entrega: "pelo wrapper" }), JSON.stringify(await itensPayload(c, id))]);
      } finally {
        await c.query("RESET ROLE");
      }
      const wrap = await linha(c, id);
      expect(wrap.observacoes_entrega).toBe("pelo wrapper");
      for (const k of SEIS) expect(wrap[k as keyof typeof wrap], k).toEqual(antes[k as keyof typeof antes]);
    });
  });

  it("UPDATE com null limpa (as 6 juntas, ou uma só)", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      const { id, oc } = await criaOc(c, f, ENTRADA_COMPLETA(f.col));
      // só o mês: null limpa o mês e mantém o resto
      await salva(c, id, { ...oc, entrada_mes: null }, await itensPayload(c, id));
      const um1 = await linha(c, id);
      expect(um1.entrada_mes).toBeNull();
      expect(um1).toMatchObject({ entrada: "entrada de Novembro, coleção Resort 27, R1", entrada_colecao_id: f.col, entrada_colecao: "Resort 27", entrada_subcolecao: "R1", entrada_ano: "2027" });
      // as 6 com null
      await salva(c, id, { ...oc, ...SEIS_NULOS }, await itensPayload(c, id));
      expect(await linha(c, id)).toMatchObject(SEIS_NULOS);
      // chave presente com valor grava de novo (e '' também limpa)
      await salva(c, id, { ...oc, entrada: "só texto", entrada_colecao_id: "" }, await itensPayload(c, id));
      expect(await linha(c, id)).toMatchObject({ entrada: "só texto", entrada_colecao_id: null });
    });
  });

  it("_core sem as chaves (como o _plan_tecido_fazer_pedido_core) cria OC com Entrada vazia", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      // o `_oc` do "Fazer pedido" (v_oc do _plan_tecido_fazer_pedido_core): sem nenhuma chave da Entrada, e sem o 5º argumento
      const oc: Oc = { numero_pedido: `T-ZZZ-${process.pid}`, empresa_id: f.emp, data_pedido: "2026-12-01", quantidade_prazos: 1, parcelas_recebimento: [], valor_previsto_total: 1000, valor_real_total: 0, status: "encomendado" };
      const r = await um<{ id: string }>(c, `SELECT public._salvar_oc_tecido_core(null, $1::jsonb, $2::jsonb) AS id`, [JSON.stringify(oc), JSON.stringify([itemNovo(f)])]);
      expect(await linha(c, r.id)).toMatchObject(SEIS_NULOS);
    });
  });

  it("entrada_colecao_id de outra loja → P0001 entrada_colecao_invalida e NADA gravado (linha, itens e rev iguais)", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      const { id, oc } = await criaOc(c, f, { observacoes_entrega: "original" });
      const outra = await um<{ id: string }>(c, `SELECT id FROM colecoes WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [AVE_RARA]);
      expect(outra, "a Ave Rara precisa de coleção").toBeTruthy();
      const antes = await retrato(c, id);
      const n0 = await nOcs(c);
      // UPDATE com TUDO mudado + coleção de outra loja: nada pode ficar
      const itens = await itensPayload(c, id, 999);
      expect(await tenta(c, `SELECT public._salvar_oc_tecido_core($1::uuid, $2::jsonb, $3::jsonb)`, [id, JSON.stringify({ ...oc, observacoes_entrega: "mudou", numero_pedido: "ZZ-OUTRO", entrada_colecao_id: outra.id, entrada: "x" }), JSON.stringify(itens)])).toMatch(
        /^P0001 entrada_colecao_invalida: colecao de outra loja ou inexistente/,
      );
      expect(await retrato(c, id)).toEqual(antes);
      expect((await linha(c, id)).rev).toBe((antes.oc as { rev: number }).rev);
      // INSERT com coleção de outra loja: nenhuma OC nova
      expect(await tenta(c, `SELECT public._salvar_oc_tecido_core(null, $1::jsonb, $2::jsonb)`, [JSON.stringify(ocBase(f, { entrada_colecao_id: outra.id })), JSON.stringify([itemNovo(f)])])).toMatch(/^P0001 entrada_colecao_invalida:/);
      expect(await nOcs(c)).toBe(n0);
    });
  });

  it("entrada_colecao_id inexistente → mesma recusa", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      const { id, oc } = await criaOc(c, f);
      const antes = await retrato(c, id);
      const sumida = "0e0e0e0e-0000-4000-8000-0000000000ff";
      expect(await tenta(c, `SELECT public._salvar_oc_tecido_core($1::uuid, $2::jsonb, $3::jsonb)`, [id, JSON.stringify({ ...oc, entrada_colecao_id: sumida }), JSON.stringify(await itensPayload(c, id))])).toMatch(
        /^P0001 entrada_colecao_invalida: colecao de outra loja ou inexistente/,
      );
      expect(await retrato(c, id)).toEqual(antes);
      const n0 = await nOcs(c);
      expect(await tenta(c, `SELECT public._salvar_oc_tecido_core(null, $1::jsonb, $2::jsonb)`, [JSON.stringify(ocBase(f, { entrada_colecao_id: sumida })), JSON.stringify([itemNovo(f)])])).toMatch(/^P0001 entrada_colecao_invalida:/);
      expect(await nOcs(c)).toBe(n0);
    });
  });

  it("entrada_mes 13 → 23514 (ocs_tecido_entrada_mes_chk), nada gravado", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      const { id, oc } = await criaOc(c, f, { observacoes_entrega: "original" });
      const antes = await retrato(c, id);
      expect(await tenta(c, `SELECT public._salvar_oc_tecido_core($1::uuid, $2::jsonb, $3::jsonb)`, [id, JSON.stringify({ ...oc, observacoes_entrega: "mudou", entrada_mes: 13 }), JSON.stringify(await itensPayload(c, id, 999))])).toMatch(
        new RegExp(`^23514 .*\\[${ENTRADA_CHK}\\]`),
      );
      expect(await retrato(c, id)).toEqual(antes);
      const n0 = await nOcs(c);
      expect(await tenta(c, `SELECT public._salvar_oc_tecido_core(null, $1::jsonb, $2::jsonb)`, [JSON.stringify(ocBase(f, { entrada_mes: 0 })), JSON.stringify([itemNovo(f)])])).toMatch(new RegExp(`^23514 .*\\[${ENTRADA_CHK}\\]`));
      expect(await nOcs(c)).toBe(n0);
    });
  });

  it("P0409 e oc_recebida_so_desmarcar seguem iguais (e nada da Entrada é gravado quando recusam)", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      // P0409: base velha (e base de uma 2ª pessoa que já salvou) recusa de cara
      const { id, oc } = await criaOc(c, f);
      const r0 = (await linha(c, id)).rev;
      const mudar = { ...oc, ...ENTRADA_COMPLETA(f.col) };
      for (const base of [r0 - 1, r0 + 1]) {
        expect(await tenta(c, `SELECT public._salvar_oc_tecido_core($1::uuid, $2::jsonb, $3::jsonb, $4::integer)`, [id, JSON.stringify(mudar), JSON.stringify(await itensPayload(c, id)), base])).toMatch(/^P0409 conflito_versao/);
      }
      expect(await linha(c, id)).toMatchObject({ ...SEIS_NULOS, rev: r0 });
      // a base certa passa, grava e a rev sobe
      await salva(c, id, mudar, await itensPayload(c, id), r0);
      const ok = await linha(c, id);
      expect(ok.rev).toBeGreaterThan(r0);
      expect(ok.entrada_colecao_id).toBe(f.col);
      // S6: OC recebida não volta a encomendada pelo Salvar (e a Entrada que veio junto não é gravada)
      const rec = await criaOc(c, f, { status: "recebido", prazo_pagamento: "30/60", quantidade_prazos: 2, valor_previsto_total: 500, valor_real_total: 500 });
      const antes = await retrato(c, rec.id);
      expect(await tenta(c, `SELECT public._salvar_oc_tecido_core($1::uuid, $2::jsonb, $3::jsonb)`, [rec.id, JSON.stringify({ ...rec.oc, status: "encomendado", ...ENTRADA_COMPLETA(f.col) }), JSON.stringify(await itensPayload(c, rec.id))])).toMatch(
        /^P0001 oc_recebida_so_desmarcar:/,
      );
      expect(await retrato(c, rec.id)).toEqual(antes);
      // recebida continua editável no que o Salvar já deixava (inclusive a Entrada)
      await salva(c, rec.id, { ...rec.oc, ...ENTRADA_COMPLETA(f.col) }, await itensPayload(c, rec.id));
      expect((await linha(c, rec.id)).entrada_ano).toBe("2027");
    });
  });

  // =============================================================== auditoria (o fn_audit INTOCADO cobre as colunas novas)
  it("Auditoria: mudar só a Entrada → 1 linha editar em ocs_tecido com user_id = USER_TESTE e dados = só as colunas entrada* {de,para}; criar → linha criar", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      const audit = async (id: string) =>
        (await c.query<{ id: string; acao: string; user_id: string; dados: Record<string, { de: unknown; para: unknown }> | null }>(
          `SELECT id, acao, user_id, dados FROM audit_log WHERE tabela = 'ocs_tecido' AND registro_id = $1`,
          [id],
        )).rows;
      const { id, oc } = await criaOc(c, f);
      const criadas = await audit(id);
      expect(criadas.map((r) => r.acao)).toEqual(["criar"]);
      expect(criadas[0].user_id).toBe(USER_TESTE);
      // o fn_audit (intocado) grava dados = NULL em TODO "criar" (só o UPDATE leva {de,para}): os valores criados se leem da própria linha
      expect(criadas[0].dados).toBeNull();
      const { id: id2 } = await criaOc(c, f, ENTRADA_COMPLETA(f.col));
      expect((await audit(id2)).map((r) => r.acao)).toEqual(["criar"]);
      expect((await linha(c, id2)).entrada_colecao_id).toBe(f.col);

      // as 6 mudam (de NULL para valor): 1 linha "editar", dados = SÓ as 6 colunas da Entrada
      const vistas = new Set((await audit(id)).map((r) => r.id));
      await salva(c, id, { ...oc, ...ENTRADA_COMPLETA(f.col) }, await itensPayload(c, id));
      const novas = (await audit(id)).filter((r) => !vistas.has(r.id));
      expect(novas.map((r) => r.acao)).toEqual(["editar"]);
      expect(novas[0].user_id).toBe(USER_TESTE);
      expect(Object.keys(novas[0].dados!).sort()).toEqual([...SEIS].sort());
      expect(novas[0].dados!.entrada).toEqual({ de: null, para: "entrada de Novembro, coleção Resort 27, R1" });
      expect(novas[0].dados!.entrada_mes).toEqual({ de: null, para: 11 });
      expect(novas[0].dados!.entrada_colecao_id).toEqual({ de: null, para: f.col });

      // só o texto muda: dados = só `entrada`
      const vistas2 = new Set((await audit(id)).map((r) => r.id));
      await salva(c, id, { ...oc, ...ENTRADA_COMPLETA(f.col), entrada: "outro texto" }, await itensPayload(c, id));
      const n2 = (await audit(id)).filter((r) => !vistas2.has(r.id));
      expect(n2.map((r) => r.acao)).toEqual(["editar"]);
      expect(Object.keys(n2[0].dados!)).toEqual(["entrada"]);
      expect(n2[0].dados!.entrada).toEqual({ de: "entrada de Novembro, coleção Resort 27, R1", para: "outro texto" });

      // nada muda (as mesmas 6 de novo): nenhuma linha nova (o fn_audit não loga UPDATE sem diferença)
      const vistas3 = new Set((await audit(id)).map((r) => r.id));
      await salva(c, id, { ...oc, ...ENTRADA_COMPLETA(f.col), entrada: "outro texto" }, await itensPayload(c, id));
      expect((await audit(id)).filter((r) => !vistas3.has(r.id))).toEqual([]);
    });
  });

  it("authenticated SEM UPDATE nas 6 colunas (has_column_privilege); a escrita direta é recusada (42501)", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      for (const col of SEIS) {
        for (const papel of ["authenticated", "anon"]) {
          expect((await um<{ p: boolean }>(c, `SELECT has_column_privilege($1, 'public.ocs_tecido', $2, 'UPDATE') AS p`, [papel, col])).p, `${papel}.${col}`).toBe(false);
        }
      }
      // controle: o teste não é vazio (uma das 7 colunas que a S3a deixa) — authenticated TEM UPDATE em numero_pedido
      expect((await um<{ p: boolean }>(c, `SELECT has_column_privilege('authenticated', 'public.ocs_tecido', 'numero_pedido', 'UPDATE') AS p`)).p).toBe(true);
      const { id } = await criaOc(c, f);
      await c.query("SET LOCAL ROLE authenticated");
      const r = await tenta(c, `UPDATE public.ocs_tecido SET entrada = 'direto' WHERE id = $1`, [id]);
      await c.query("RESET ROLE");
      expect(r).toMatch(/^42501 /);
      expect((await linha(c, id)).entrada).toBeNull();
    });
  });

  it("ON DELETE SET NULL: apagar a coleção (postgres) zera o id e mantém o texto", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      const col = await um<{ id: string }>(c, `INSERT INTO colecoes (tenant_id, nome) VALUES ($1, 'ZZ Entrada Apagar') RETURNING id`, [TENANT_TESTE]);
      const { id } = await criaOc(c, f, { ...ENTRADA_COMPLETA(col.id), entrada_colecao: "ZZ Entrada Apagar" });
      expect((await linha(c, id)).entrada_colecao_id).toBe(col.id);
      await c.query(`DELETE FROM colecoes WHERE id = $1`, [col.id]);
      expect(await linha(c, id)).toMatchObject({ entrada_colecao_id: null, entrada_colecao: "ZZ Entrada Apagar", entrada_mes: 11, entrada_ano: "2027" });
      // com a coleção apagada, mandar o id de novo é a recusa de "inexistente"
      expect(await tenta(c, `SELECT public._salvar_oc_tecido_core($1::uuid, $2::jsonb, $3::jsonb)`, [id, JSON.stringify({ ...ocBase(f), numero_pedido: "x", entrada_colecao_id: col.id }), JSON.stringify(await itensPayload(c, id))])).toMatch(/^P0001 entrada_colecao_invalida:/);
    });
  });

  // =============================================================== a RPC de leitura
  it("opcoes: forma {colecoes,meses,anos}; coleção do OTB sem card aparece; texto livre que não casa vem com id null; 'resort 27' × 'Resort 27' não duplica; subcoleções = OTB por ordem e depois as dos cards sem repetir; 12 meses por ordem; anos crescentes; nada de outra loja", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semUsuario(c);
      await como(c, USER_TESTE, TENANT_TESTE);
      const antes = await opcoes(c);
      expect(Object.keys(antes).sort()).toEqual(["anos", "colecoes", "meses"]);

      await semUsuario(c);
      const alfa = (await um<{ id: string }>(c, `INSERT INTO colecoes (tenant_id, nome) VALUES ($1, 'ZZ Entrada Alfa') RETURNING id`, [TENANT_TESTE])).id;
      const vazia = (await um<{ id: string }>(c, `INSERT INTO colecoes (tenant_id, nome) VALUES ($1, 'ZZ Entrada Vazia') RETURNING id`, [TENANT_TESTE])).id;
      // subcoleções do OTB com a ORDEM contrária à alfabética: R2 (ordem 1), R1 (ordem 2)
      await c.query(`INSERT INTO colecao_subcolecoes (tenant_id, colecao_id, nome, ordem) VALUES ($1,$2,'R2',1), ($1,$2,'R1',2)`, [TENANT_TESTE, alfa]);
      const { rows: cards } = await c.query<{ id: string }>(`SELECT id FROM modelos WHERE tenant_id = $1 ORDER BY id LIMIT 6`, [TENANT_TESTE]);
      expect(cards.length).toBe(5 + 1);
      const upd = (id: string, colecaoId: string | null, colecao: string | null, sub: string | null) =>
        c.query("UPDATE modelos SET colecao_id = $2, colecao = $3, subcolecao = $4 WHERE id = $1", [id, colecaoId, colecao, sub]);
      await upd(cards[0].id, alfa, "Texto Perdedor", "R3"); //            card do OTB (o nome do OTB ganha do texto) com subcoleção só de card
      await upd(cards[1].id, null, "zz entrada alfa", " r1 "); //          texto livre = o mesmo nome do OTB (sem caixa) → NÃO duplica; "r1" aparado = a R1 do OTB → não repete
      await upd(cards[2].id, null, "  ZZ Livre Ção  ", "L2"); //          texto livre que NÃO casa → id null
      await upd(cards[3].id, null, "zz livre cao", "L1"); //              o mesmo texto livre sem acento/caixa → 1 só entrada
      await upd(cards[4].id, null, "ZZ  Entrada   Alfa", "R4"); //        espaços repetidos também casam com a do OTB
      await upd(cards[5].id, null, "   ", "   "); //                      branco = fora
      // outra loja: nada disto pode vazar para a Loja Teste
      const ave = (await um<{ id: string }>(c, `INSERT INTO colecoes (tenant_id, nome) VALUES ($1, 'ZZ So Ave Rara Entrada') RETURNING id`, [AVE_RARA])).id;
      const cardAve = await um<{ id: string }>(c, `SELECT id FROM modelos WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [AVE_RARA]);
      await upd(cardAve.id, null, "ZZ Texto Ave Entrada", "AVSUB");
      await c.query(`INSERT INTO anos (tenant_id, ano) VALUES ($1, '1999')`, [AVE_RARA]);
      // anos da Loja Teste: um menor que todos, um maior, e um repetido com espaços
      await c.query(`INSERT INTO anos (tenant_id, ano) VALUES ($1, '2025'), ($1, ' 2028 '), ($1, ' 2027 ')`, [TENANT_TESTE]);

      await como(c, USER_TESTE, TENANT_TESTE);
      const r = await opcoes(c);
      const col = (n: string) => r.colecoes.find((x) => x.nome === n);
      expect(col("ZZ Entrada Alfa")).toEqual({ id: alfa, nome: "ZZ Entrada Alfa", subcolecoes: ["R2", "R1", "R3", "R4"] });
      expect(col("ZZ Entrada Vazia")).toEqual({ id: vazia, nome: "ZZ Entrada Vazia", subcolecoes: [] });
      // 'zz entrada alfa' (texto) e 'ZZ  Entrada   Alfa' NÃO viram entradas novas
      expect(r.colecoes.filter((x) => norm(x.nome) === "zz entrada alfa")).toHaveLength(1);
      expect(r.colecoes.some((x) => x.nome === "Texto Perdedor")).toBe(false);
      // texto livre que não casa: id null, 1 só por nome normalizado, com as subcoleções dos cards por nome
      const livres = r.colecoes.filter((x) => norm(x.nome) === "zz livre cao");
      expect(livres).toHaveLength(1);
      expect(livres[0].id).toBeNull();
      expect(["ZZ Livre Ção", "zz livre cao"]).toContain(livres[0].nome);
      expect(livres[0].subcolecoes).toEqual(["L1", "L2"]);
      expect(r.colecoes.some((x) => x.nome.trim() === "")).toBe(false);
      // ordem = nome normalizado: Alfa < Vazia < a livre (zz livre cao)
      const ix = (n: string) => r.colecoes.findIndex((x) => norm(x.nome) === n);
      expect(ix("zz entrada alfa")).toBeLessThan(ix("zz entrada vazia"));
      expect(ix("zz entrada vazia")).toBeLessThan(ix("zz livre cao"));
      // nada de outra loja
      expect(r.colecoes.some((x) => x.id === ave || x.nome.includes("Ave"))).toBe(false);
      expect(JSON.stringify(r)).not.toContain("AVSUB");
      expect(r.anos).not.toContain("1999");
      // meses: os 12 da loja, por ordem, rótulo = o nome da loja
      const meses = (await c.query<{ ordem: number; mes: string }>(`SELECT ordem, mes FROM meses WHERE tenant_id = $1 ORDER BY ordem`, [TENANT_TESTE])).rows;
      expect(r.meses).toEqual(meses.map((m) => ({ ordem: m.ordem, rotulo: m.mes })));
      expect(r.meses.map((m) => m.ordem)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      // anos: aparados, distintos e crescentes (numérico); os novos entram, o ' 2027 ' não duplica o '2027'
      const esperados = [...new Set([...antes.anos, "2025", "2028"])].sort((a, b) => Number(a) - Number(b));
      expect(r.anos).toEqual(esperados);
      expect(r.anos).toContain("2025");
      expect(r.anos).toContain("2028");
      expect(new Set(r.anos).size).toBe(r.anos.length);
      expect(r.anos.every((a) => a === a.trim())).toBe(true);
      // a Ave Rara (usuário comum dela) vê o que é dela e NADA da Loja Teste
      await como(c, AVE_RARA_COMUM);
      const rAve = await opcoes(c);
      expect(rAve.colecoes.some((x) => x.id === ave)).toBe(true);
      expect(rAve.colecoes.find((x) => x.nome === "ZZ Texto Ave Entrada")).toEqual({ id: null, nome: "ZZ Texto Ave Entrada", subcolecoes: ["AVSUB"] });
      expect(rAve.anos).toContain("1999");
      expect(rAve.colecoes.some((x) => x.id === alfa || x.id === vazia || x.nome.startsWith("ZZ Entrada") || x.nome.startsWith("ZZ Livre"))).toBe(false);
    });
  });

  it("opcoes na loja de meses '01'..'12': rotulo = '11' na ordem 11", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semUsuario(c);
      await c.query(`UPDATE meses SET mes = lpad(ordem::text, 2, '0') WHERE tenant_id = $1`, [TENANT_TESTE]);
      await como(c, USER_TESTE, TENANT_TESTE);
      const r = await opcoes(c);
      expect(r.meses).toHaveLength(12);
      expect(r.meses.map((m) => m.ordem)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      expect(r.meses.find((m) => m.ordem === 11)).toEqual({ ordem: 11, rotulo: "11" });
      expect(r.meses.map((m) => m.rotulo)).toEqual(["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"]);
    });
  });

  it("opcoes (Ruling E3): loja REAL sem nenhum mês cadastrado cai nos 12 nomes em português (ordem 1..12); loja inativa, sem login e service_role = listas vazias", async () => {
    await withTx(async (c) => {
      await viva(c);
      await semUsuario(c);
      const nova = (await um<{ id: string }>(c, `INSERT INTO tenants (nome) VALUES ('ZZ Entrada Sem Meses') RETURNING id`)).id;
      // a criação da loja semeia meses e anos (a "Controle de Estoque", de antes do seed, não tem nenhum): aqui tira-se o seed para ter a loja REAL sem mês
      await c.query(`DELETE FROM meses WHERE tenant_id = $1`, [nova]);
      await c.query(`DELETE FROM anos WHERE tenant_id = $1`, [nova]);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM meses WHERE tenant_id = $1`, [nova])).n).toBe(0);
      await como(c, USER_TESTE, nova);
      const r = await opcoes(c);
      expect(r.meses).toEqual(MESES_PT.map((m, i) => ({ ordem: i + 1, rotulo: m })));
      expect(r.colecoes).toEqual([]);
      expect(r.anos).toEqual([]);
      // a loja com meses próprios NÃO usa o fallback
      await como(c, USER_TESTE, TENANT_TESTE);
      expect((await opcoes(c)).meses).toHaveLength(12);

      // sem login (auth.uid() nulo → sentinela): TUDO vazio — o fallback dos meses NÃO vale para a loja-sentinela
      const VAZIO = { colecoes: [], meses: [], anos: [] };
      await semUsuario(c);
      expect((await um<{ r: Opcoes }>(c, "SELECT public.opcoes_entrada_oc_tecido() AS r")).r).toEqual(VAZIO);
      await c.query("SET LOCAL ROLE service_role");
      const srv = (await um<{ r: Opcoes }>(c, "SELECT public.opcoes_entrada_oc_tecido() AS r")).r;
      await c.query("RESET ROLE");
      expect(srv).toEqual(VAZIO);
      // usuário COMUM de loja INATIVA = sentinela = vazio
      await como(c, AVE_RARA_COMUM);
      expect((await opcoes(c)).colecoes.length).toBeGreaterThan(0);
      await semUsuario(c);
      await c.query("UPDATE tenants SET ativo = false WHERE id = $1", [AVE_RARA]);
      await como(c, AVE_RARA_COMUM);
      expect(await opcoes(c)).toEqual(VAZIO);
    });
  });

  it("opcoes: anon sem EXECUTE, authenticated com; STABLE DEFINER; ACL exata; dependências e o core no md5 esperado", async () => {
    await withTx(async (c) => {
      await viva(c);
      const p = await um<{ secdef: boolean; config: string[]; vol: string; ret: string; lang: string; anon: boolean; auth: boolean; srv: boolean; pub: number; acl: string }>(
        c,
        `SELECT p.prosecdef AS secdef, p.proconfig AS config, p.provolatile AS vol, p.prorettype::regtype::text AS ret, l.lanname AS lang,
                has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                has_function_privilege('service_role', p.oid, 'EXECUTE') AS srv,
                (SELECT count(*)::int FROM aclexplode(p.proacl) a WHERE a.grantee = 0) AS pub, p.proacl::text AS acl
           FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure($1)`,
        [ENTRADA_SIG_OPCOES],
      );
      expect(p).toMatchObject({ secdef: true, config: ["search_path=public"], vol: "s", ret: "jsonb", lang: "sql", anon: false, auth: true, srv: true, pub: 0, acl: ENTRADA_ACL_OPCOES });
      // o core segue só do service_role
      const k = await um<{ acl: string; anon: boolean; auth: boolean }>(
        c,
        `SELECT p.proacl::text AS acl, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
        [ENTRADA_SIG_CORE],
      );
      expect(k).toEqual({ acl: ENTRADA_ACL_CORE, anon: false, auth: false });
      // anon chamando de fato = 42501
      await c.query("SET LOCAL ROLE anon");
      const r = await tenta(c, "SELECT public.opcoes_entrada_oc_tecido()");
      await c.query("RESET ROLE");
      expect(r).toMatch(/^42501 /);
      // as dependências que a guarda confere seguem intocadas
      // (regra da casa md5…Sucessor: o pino do fn_audit aceita também o texto da 620000 quando o gancho AUDG_TXN está ligado)
      for (const [sig, m] of Object.entries(ENTRADA_DEPS)) expect(md5AudgSucessor(sig, m), sig).toContain((await md5De(c, sig)) ?? "");
      // a RPC chama o helper do rótulo da coleção e o normalizador (nunca uma 4ª cópia da regra)
      const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [ENTRADA_SIG_OPCOES])).s;
      expect(src).toMatch(/public\._modelo_colecao_rotulo\(m\.tenant_id, m\.colecao_id, m\.colecao\)/);
      expect(src).toMatch(/public\._import_nome_norm\(/);
      // …e NÃO cita os nomes que os outros _down_drop varrem no prosrc (com comentários), fora o helper que ela de fato chama
      for (const n of ["_kanban_cond_modulos", "_kanban_cond_na", "_exige_modulos", "_tenant_modulo_ligado", "_modelo_eh_reprovado", "_seg_exige_pagina", "opcoes_colecao_modelos"]) expect(src.includes(n), n).toBe(false);
      // o core também não (o _down_drop da S3a varre "_seg_exige_pagina" em toda função, menos no wrapper)
      const core = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [ENTRADA_SIG_CORE])).s;
      for (const n of ["_modelo_colecao_rotulo", "_seg_exige_pagina", "_exige_modulos", "_modelo_eh_reprovado"]) expect(core.includes(n), n).toBe(false);
    });
  });

  // =============================================================== a migration: trava, guarda, idempotência
  it("trava: AccessExclusive em ocs_tecido e ShareRowExclusive em colecoes; nada em auth/storage/realtime", async () => {
    await withTx(async (c) => {
      await voltaAuditoriaSeGancho(c); // sob AUDG_TXN a 640000 troca o core do tecido (md5 novo): desfaz antes de medir o "estado da cópia"
      if (await entradaViva(c)) return; // gancho ENTRADA_TXN=1: a ida já está nesta txn (a diferença de travas não se mede)
      await c.query("SET LOCAL statement_timeout = '180s'");
      const pid = (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
      type Trava = { rel: string | null; nsp: string | null; mode: string };
      const b = new Client({ connectionString: dbUrl()!, ssl: false });
      await b.connect();
      const travas = async (): Promise<Trava[]> =>
        (
          await b.query(
            `SELECT c.relname AS rel, n.nspname AS nsp, l.mode FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation LEFT JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE l.pid = $1 AND l.granted AND l.locktype = 'relation'`,
            [pid],
          )
        ).rows;
      const chave = (t: Trava) => `${t.nsp}.${t.rel}|${t.mode}`;
      let novas: Trava[] = [];
      try {
        const antes = new Set((await travas()).map(chave));
        await aplicarArquivo(c, ENTRADA_MIG);
        novas = (await travas()).filter((t) => !antes.has(chave(t)));
      } finally {
        await b.end();
        await c.query("SET LOCAL transaction_timeout = 0");
        await c.query("SET LOCAL lock_timeout = '3s'");
      }
      const set = new Set(novas.map(chave));
      expect(set.has("public.ocs_tecido|AccessExclusiveLock")).toBe(true);
      expect(set.has("public.colecoes|ShareRowExclusiveLock")).toBe(true);
      expect(novas.filter((t) => /^(auth|storage|realtime|supabase_functions|graphql|vault|extensions)$/.test(t.nsp ?? ""))).toEqual([]);
    });
  });

  it("guarda: recusa (P0001) com o core mexido, a dependência mexida, colunas pela metade; nada muda", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await voltaAuditoriaSeGancho(c); // sob AUDG_TXN a 640000 troca o core do tecido (md5 novo): desfaz antes de ler o texto "da cópia"
      if (await entradaViva(c)) return; // gancho ENTRADA_TXN=1: o estado "antes" não existe nesta txn
      const antes = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [ENTRADA_SIG_CORE])).d;
      // core com texto inesperado
      await c.query(antes.replace("BEGIN\n", "BEGIN\n  -- sonda\n"));
      expect(await aplica(c, ENTRADA_MIG)).toMatch(/^P0001 entrada_dep: public\._salvar_oc_tecido_core\(uuid,jsonb,jsonb,integer,jsonb\) com texto inesperado/);
      await c.query(antes);
      expect(await md5De(c, ENTRADA_SIG_CORE)).toBe(ENTRADA_MD5.core.antes);
      // dependência mexida (o normalizador ganha um comentário)
      const dep = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure('public._import_nome_norm(text)')) AS d")).d;
      await c.query(dep.replace("SELECT lower", "SELECT /* sonda */ lower"));
      expect(await aplica(c, ENTRADA_MIG)).toMatch(/^P0001 entrada_dep: public\._import_nome_norm\(text\) md5 /);
      await c.query(dep);
      // 1 das 6 colunas (sem as outras)
      await c.query("ALTER TABLE public.ocs_tecido ADD COLUMN entrada text");
      expect(await aplica(c, ENTRADA_MIG)).toMatch(/^P0001 entrada_dep: public\.ocs_tecido com 1 das 6 colunas da Entrada/);
      await c.query("ALTER TABLE public.ocs_tecido DROP COLUMN entrada");
      // a ida limpa passa e a pós-condição fecha
      expect(await aplica(c, ENTRADA_MIG)).toBe("PASSOU");
      expect(await entradaViva(c)).toBe(true);
    });
  });

  it("idempotente: 2ª aplicação = no-op (constraints, índice e colunas não são recriados)", async () => {
    await withTx(async (c) => {
      await viva(c);
      const estado = async () =>
        (
          await um<{ k: string; i: string; a: string }>(
            c,
            `SELECT (SELECT string_agg(oid::text || ':' || conname, ',' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'public.ocs_tecido'::regclass AND conname = ANY ($1)) AS k,
                    (SELECT oid::text FROM pg_class WHERE relname = $2 AND relnamespace = 'public'::regnamespace) AS i,
                    (SELECT string_agg(attnum::text || ':' || attname, ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = 'public.ocs_tecido'::regclass AND attname::text = ANY ($3) AND NOT attisdropped) AS a`,
            [[ENTRADA_CHK, ENTRADA_FKEY], ENTRADA_IDX, SEIS],
          )
        );
      const e0 = await estado();
      expect(e0.k).toContain(ENTRADA_CHK);
      expect(e0.k).toContain(ENTRADA_FKEY);
      expect(e0.i).toBeTruthy();
      expect(await aplica(c, ENTRADA_MIG)).toBe("PASSOU");
      expect(await aplica(c, ENTRADA_MIG)).toBe("PASSOU");
      expect(await estado()).toEqual(e0);
      expect(await md5De(c, ENTRADA_SIG_CORE)).toBe(ENTRADA_MD5.core.depois);
      expect(await md5De(c, ENTRADA_SIG_OPCOES)).toBe(ENTRADA_MD5.opcoes.depois);
      expect(await colunasDaEntrada(c)).toEqual(ENTRADA_COLUNAS);
      // as constraints têm a forma certa (CHECK 1..12; FK → colecoes ON DELETE SET NULL) e o índice é parcial
      const def = await um<{ chk: string; fk: string; fkdel: string; idx: string }>(
        c,
        `SELECT (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = $1 AND conrelid = 'public.ocs_tecido'::regclass) AS chk,
                (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = $2 AND conrelid = 'public.ocs_tecido'::regclass) AS fk,
                (SELECT confdeltype::text FROM pg_constraint WHERE conname = $2 AND conrelid = 'public.ocs_tecido'::regclass) AS fkdel,
                (SELECT indexdef FROM pg_indexes WHERE indexname = $3 AND schemaname = 'public') AS idx`,
        [ENTRADA_CHK, ENTRADA_FKEY, ENTRADA_IDX],
      );
      expect(def.chk).toBe("CHECK (((entrada_mes >= 1) AND (entrada_mes <= 12)))");
      expect(def.fk).toMatch(/^FOREIGN KEY \(entrada_colecao_id\) REFERENCES colecoes\(id\) ON DELETE SET NULL$/);
      expect(def.fkdel).toBe("n");
      expect(def.idx).toBe("CREATE INDEX idx_ocs_tecido_entrada_colecao ON public.ocs_tecido USING btree (entrada_colecao_id) WHERE (entrada_colecao_id IS NOT NULL)");
    });
  });

  // =============================================================== a volta
  it("_down: core volta a c2235ef6, RPC some, colunas e dados ficam; 20261107100000_down só passa depois dele", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      const { id, oc } = await criaOc(c, f, ENTRADA_COMPLETA(f.col));
      // com a ida viva, o inverso do CQ no Salvar (guarda c2235ef6) RECUSA
      expect(await aplica(c, CQ_DOWN)).toMatch(/^P0001 cq_no_salvar_oc_down: _salvar_oc_tecido_core\(5\) com texto inesperado/);
      expect(await md5De(c, ENTRADA_SIG_CORE)).toBe(ENTRADA_MD5.core.depois);

      expect(await aplica(c, ENTRADA_DOWN)).toBe("PASSOU");
      expect(await md5De(c, ENTRADA_SIG_CORE)).toBe(ENTRADA_MD5.core.antes);
      expect(await md5De(c, ENTRADA_SIG_OPCOES)).toBeNull();
      expect(await entradaViva(c)).toBe(false);
      // colunas, constraints, índice e DADOS ficam
      expect(await colunasDaEntrada(c)).toEqual(ENTRADA_COLUNAS);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'public.ocs_tecido'::regclass AND conname = ANY ($1)`, [[ENTRADA_CHK, ENTRADA_FKEY]])).n).toBe(2);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_class WHERE relname = $1 AND relnamespace = 'public'::regnamespace`, [ENTRADA_IDX])).n).toBe(1);
      expect(await linha(c, id)).toMatchObject({ entrada_colecao_id: f.col, entrada_mes: 11, entrada_ano: "2027" });
      // com o core de antes o Salvar ignora as chaves da Entrada (e não apaga nada): o dado fica como está
      await salva(c, id, { ...oc, observacoes_entrega: "depois do down", entrada: "ignorada", entrada_mes: 3 }, await itensPayload(c, id));
      expect(await linha(c, id)).toMatchObject({ observacoes_entrega: "depois do down", entrada_mes: 11, entrada_ano: "2027" });
      // ACL do core intacta; _down 2× = no-op
      expect((await um<{ acl: string }>(c, "SELECT proacl::text AS acl FROM pg_proc WHERE oid = to_regprocedure($1)", [ENTRADA_SIG_CORE])).acl).toBe(ENTRADA_ACL_CORE);
      expect(await aplica(c, ENTRADA_DOWN)).toBe("PASSOU");
      expect(await md5De(c, ENTRADA_SIG_CORE)).toBe(ENTRADA_MD5.core.antes);
      // agora o inverso do CQ passa (o core está em c2235ef6)
      expect(await aplica(c, CQ_DOWN)).toBe("PASSOU");
    });
  });

  it("LIFO com a Mod T3: a RPC viva (chama o helper do rótulo) entra na lista de quem trava o _down_drop dela; o _down da Entrada a tira", async () => {
    await withTx(async (c) => {
      await viva(c);
      const MOD3_DROP = "supabase/rollback/20261103120000_mod_kanban_colecao_down_drop.sql";
      // (outras funções da cópia também citam o helper — a recusa existe de qualquer jeito; o que importa é QUEM aparece na lista)
      expect(await aplica(c, MOD3_DROP)).toMatch(/^P0001 mod3_drop: rode o _down antes \(ainda citam os auxiliares: .*opcoes_entrada_oc_tecido\(\)/);
      expect(await aplica(c, ENTRADA_DOWN)).toBe("PASSOU");
      expect(await aplica(c, MOD3_DROP)).not.toMatch(/opcoes_entrada_oc_tecido/);
      // e o _down_drop da F2.1 (opcoes_colecao_modelos) varre o prosrc atrás do NOME da RPC antiga: a nova não pode citá-lo (nem em comentário)
      expect(await aplica(c, "supabase/rollback/20261103145000_bk_opcoes_colecao_down_drop.sql")).not.toMatch(/opcoes_entrada_oc_tecido/);
    });
  });

  it("_down / ida em ciclo: ida → _down → ida volta ao DEPOIS e os dados gravados seguem lá", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      const { id } = await criaOc(c, f, ENTRADA_COMPLETA(f.col));
      expect(await aplica(c, ENTRADA_DOWN)).toBe("PASSOU");
      expect(await aplica(c, ENTRADA_MIG)).toBe("PASSOU");
      expect(await entradaViva(c)).toBe(true);
      expect(await md5De(c, ENTRADA_SIG_OPCOES)).toBe(ENTRADA_MD5.opcoes.depois);
      expect(await linha(c, id)).toMatchObject({ entrada_colecao_id: f.col, entrada_mes: 11 });
    });
  });

  it("_down_drop: recusa sem o _down; com dado exige a GUC; apaga as 6", async () => {
    await withTx(async (c) => {
      await viva(c);
      await comoUsuario(c);
      const f = await fixture(c);
      // sem o _down antes: o core está no DEPOIS = recusa
      expect(await aplica(c, ENTRADA_DOWN_DROP)).toMatch(/^P0001 entrada_drop: rode o 20261231250000_oc_tecido_entrada_down antes \(public\._salvar_oc_tecido_core/);
      expect(await colunasDaEntrada(c)).toEqual(ENTRADA_COLUNAS);

      const { id } = await criaOc(c, f, ENTRADA_COMPLETA(f.col));
      expect(await aplica(c, ENTRADA_DOWN)).toBe("PASSOU");

      // a RPC de leitura ainda existindo (recriada à mão) = recusa
      await c.query(`CREATE FUNCTION public.opcoes_entrada_oc_tecido() RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{}'::jsonb $f$`);
      expect(await aplica(c, ENTRADA_DOWN_DROP)).toMatch(/^P0001 entrada_drop: rode o 20261231250000_oc_tecido_entrada_down antes \(public\.opcoes_entrada_oc_tecido\(\) ainda existe\)/);
      await c.query(`DROP FUNCTION public.opcoes_entrada_oc_tecido()`);

      // função que cita as colunas (ex.: a 260000 viva) = recusa, listando quem
      await c.query(`CREATE FUNCTION public.zz_entrada_cita() RETURNS text LANGUAGE sql AS $f$ SELECT 'entrada_mes'::text $f$`);
      expect(await aplica(c, ENTRADA_DOWN_DROP)).toMatch(/^P0001 entrada_drop: funcoes ainda citam as colunas da Entrada: (public\.)?zz_entrada_cita\(\)/);
      await c.query(`DROP FUNCTION public.zz_entrada_cita()`);

      // com Entrada gravada: exige a confirmação
      expect(await aplica(c, ENTRADA_DOWN_DROP)).toMatch(/^P0001 entrada_drop: 1 OC\(s\) com Entrada preenchida seriam apagadas/);
      expect(await colunasDaEntrada(c)).toEqual(ENTRADA_COLUNAS);
      await c.query("SELECT set_config('app.confirmo_apagar_entrada_oc', 'sim', true)");
      expect(await aplica(c, ENTRADA_DOWN_DROP)).toBe("PASSOU");
      await c.query("SELECT set_config('app.confirmo_apagar_entrada_oc', '', true)");
      expect(await colunasDaEntrada(c)).toEqual({});
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = 'public.ocs_tecido'::regclass AND conname = ANY ($1)`, [[ENTRADA_CHK, ENTRADA_FKEY]])).n).toBe(0);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_class WHERE relname = $1 AND relnamespace = 'public'::regnamespace`, [ENTRADA_IDX])).n).toBe(0);
      // a OC fica (só perdeu as colunas) e _down_drop 2× = no-op
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM ocs_tecido WHERE id = $1`, [id])).n).toBe(1);
      expect(await aplica(c, ENTRADA_DOWN_DROP)).toBe("PASSOU");

      // e a ida volta a funcionar do zero (colunas ausentes → recriadas)
      expect(await aplica(c, ENTRADA_MIG)).toBe("PASSOU");
      expect(await entradaViva(c)).toBe(true);
      expect(await colunasDaEntrada(c)).toEqual(ENTRADA_COLUNAS);
    });
  });

  it("_down_drop sem dado a perder apaga direto (sem a GUC)", async () => {
    await withTx(async (c) => {
      await viva(c);
      expect(await aplica(c, ENTRADA_DOWN)).toBe("PASSOU");
      // a cópia pode ter OC com Entrada? Não (as colunas são novas): confirma e apaga sem GUC
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM ocs_tecido WHERE entrada IS NOT NULL OR entrada_colecao_id IS NOT NULL OR entrada_colecao IS NOT NULL OR entrada_subcolecao IS NOT NULL OR entrada_mes IS NOT NULL OR entrada_ano IS NOT NULL`)).n).toBe(0);
      expect(await aplica(c, ENTRADA_DOWN_DROP)).toBe("PASSOU");
      expect(await colunasDaEntrada(c)).toEqual({});
    });
  });
});
