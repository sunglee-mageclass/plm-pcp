// F5-3 Task 4 — RPC `historico_modelo(_modelo_id)` = LEITURA cruzada do historico do produto.
// Junta os eventos de `audit_log` cujo `registro_id` esta no grafo do modelo (modelo, cad, cq, produto acabado, OC de tecido ligada
// pelos links do BOM) + as mudancas de etapa (`modelo_kanban_historico`), ordenado do mais recente ao mais antigo, sem vazar
// outro modelo. DEFINER, sem portao de pagina (usuario comum le), anon sem EXECUTE, inexistente/outra loja = P0002 ASCII.
//
// TUDO em BEGIN...ROLLBACK (`withTx`), SO na copia local (`ehBancoLocal`). Fixtures como postgres SEM JWT (semJwt); a RPC roda como
// o PAPEL `authenticated` (SET LOCAL ROLE) com o JWT do usuario. A migration (20261121100000, Task 4) ja esta aplicada na copia.
// T4 do lote 61 (14/dez, 20261231120000): `quem` das etapas = autor do GEMEO no audit_log (mesmo instante) e o "Editou Modelo" gemeo perde
// `status_desenvolvimento` (ou some, se so sobra ruido). O shape do evento (6 chaves) NAO muda. Os casos novos rodam contra a copia no DEPOIS
// (ou com `HISTQ_TXN=1`, que aplica a migration DENTRO de cada txn); o caso de migration aplica/volta ela mesmo (mig-txn, nunca \i).
import { describe, it, expect } from "vitest";
import { Client as PgClient } from "pg";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, um, semJwt, dbUrl, TENANT_TESTE, USER_TESTE } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { HISTQ_MIG, HISTQ_DOWN, HISTQ_MD5, HISTQ_SIG, HISTQ_ACL, aplicaHistq, voltaHistqSePreciso, histqViva } from "./histq-helpers";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";
const U_COMUM = "f5f5f5f5-0000-4000-8000-0000000000c4"; // role user, loja de teste, SEM nenhuma user_permissions
const NADA = "00000000-f5f5-4000-8000-00000000dead";

type Ev = { tipo: "audit" | "etapa"; entidade: string; acao: string; quem: string | null; quando: string; dados: any };

async function jwt(c: Client, uid: string | null): Promise<void> {
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : ""]);
  if (uid === USER_TESTE) await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, USER_TESTE]);
}

/** Chama a RPC como o papel `authenticated` (PostgREST real) num SAVEPOINT; erro volta ao savepoint e vem como {code,msg}. */
async function hist(c: Client, m: string): Promise<{ ok: true; evs: Ev[] } | { ok: false; code: string; msg: string }> {
  await c.query("SAVEPOINT h4");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await um<{ r: Ev[] }>(c, "select public.historico_modelo($1::uuid) as r", [m]);
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT h4");
    return { ok: true, evs: r.r };
  } catch (e) {
    const er = e as { code?: string; message?: string };
    await c.query("ROLLBACK TO SAVEPOINT h4");
    await c.query("RELEASE SAVEPOINT h4");
    return { ok: false, code: String(er.code ?? ""), msg: String(er.message ?? "") };
  }
}

async function usuarioComum(c: Client): Promise<void> {
  await semJwt(c, async () => {
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [U_COMUM, `${U_COMUM}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'Fulana Comum', 'user')
       ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [U_COMUM, T, `${U_COMUM}@teste`],
    );
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U_COMUM]);
  });
}

type Fx = { m: string; m2: string; mOutraLoja: string; cad: string; cad2: string; cq: string; oc: string; ocSolta: string; pa: string };

/** Grafo do modelo M (cad, cq, produto acabado, OC ligada por link) + um OUTRO modelo M2 da mesma loja + um modelo de outra loja. */
async function fixture(c: Client): Promise<Fx> {
  return semJwt(c, async () => {
    const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
    const mod = (t: string, nome: string) => id(`insert into modelos (tenant_id, nome) values ($1, $2) returning id`, [t, nome]);
    const m = await mod(T, "HIST4 modelo");
    const m2 = await mod(T, "HIST4 outro modelo");
    const mOutraLoja = await mod(AVE_RARA, "HIST4 modelo de outra loja");
    const cad = await id(`insert into cad (tenant_id, modelo_id) values ($1, $2) returning id`, [T, m]);
    const cad2 = await id(`insert into cad (tenant_id, modelo_id) values ($1, $2) returning id`, [T, m2]);
    const cq = await id(`insert into controle_qualidade (tenant_id, cad_id) values ($1, $2) returning id`, [T, cad]);
    const pa = await id(`insert into produtos_acabados (tenant_id, nome, modelo_id) values ($1, 'HIST4 PA', $2) returning id`, [T, m]);
    const art = await id(`insert into artigos (tenant_id, nome, unidade_medida, preco) values ($1, 'HIST4 tecido', 'metro', 10) returning id`, [T]);
    const vt = await id(`insert into variantes_tecido (tenant_id, artigo_id, nome_variante) values ($1, $2, 'HIST4-v') returning id`, [T, art]);
    const oc = await id(`insert into ocs_tecido (tenant_id) values ($1) returning id`, [T]);
    const ocSolta = await id(`insert into ocs_tecido (tenant_id) values ($1) returning id`, [T]);
    const it = await id(`insert into ocs_tecido_itens (oc_tecido_id) values ($1) returning id`, [oc]);
    await c.query(
      `insert into modelo_tecido_oc_links (tenant_id, modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id)
       values ($1, $2, 'tecido', 1, 1, $3, $4)`,
      [T, m, vt, it],
    );
    // Limpa o que os gatilhos de auditoria gravaram ao criar a fixture: so os eventos semeados abaixo contam.
    await c.query(`delete from audit_log where registro_id = any($1::uuid[])`, [[m, m2, mOutraLoja, cad, cad2, cq, pa, oc, ocSolta]]);
    await c.query(`delete from modelo_kanban_historico where modelo_id = any($1::uuid[])`, [[m, m2, mOutraLoja]]);
    return { m, m2, mOutraLoja, cad, cad2, cq, oc, ocSolta, pa };
  });
}

/**
 * Evento de auditoria semeado (marca `t` em dados; instante fixo em 2020 para a ordem ser deterministica).
 * `dados` (T4): omitido = `{t}` como sempre; objeto = esse objeto; `null` = dados NULL (3.161 linhas de `modelos` na copia tem dados NULL).
 */
async function audit(
  c: Client, tenant: string, reg: string, entidade: string, tabela: string, quando: string, t: string, nome = "Ana", dados?: unknown,
): Promise<void> {
  const d = dados === undefined ? { t } : dados;
  await semJwt(c, () =>
    c.query(
      `insert into audit_log (tenant_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados, created_at)
       values ($1, $2, 'editar', $3, $4, $5, 'x', $6::jsonb, $7::timestamptz)`,
      [tenant, nome, entidade, tabela, reg, d === null ? null : JSON.stringify(d), quando],
    ),
  );
}
async function etapa(c: Client, tenant: string, m: string, status: string, quando: string, origem = "manual"): Promise<void> {
  await semJwt(c, () =>
    c.query(
      `insert into modelo_kanban_historico (tenant_id, modelo_id, status, entrou_at, origem) values ($1, $2, $3, $4::timestamptz, $5)`,
      [tenant, m, status, quando, origem],
    ),
  );
}
const marca = (e: Ev): string => (e.tipo === "audit" ? e.dados.t : `etapa:${e.dados.status}`);

/**
 * Com a 650000 viva (gancho `AUDG_TXN=1`), quem não vê custos recebe o `dados` MASCARADO (número/JSON fora da lista permitida e chave que a tabela de OC não conhece, como a marca `t`, somem). Os 2 testes
 * que leem o `dados` CRU (a marca `t` da OC e o `lat` numérico) usam uma pessoa que vê custos — para ela a resposta é exatamente a de antes, com ou sem a 650000.
 */
async function comCustos(c: Client): Promise<void> {
  await semJwt(c, () =>
    c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_planejamento:custos', true, false)
             ON CONFLICT DO NOTHING`, [U_COMUM, T]),
  );
}

describe.skipIf(!RODA)("F5-3 Task 4 — historico_modelo (leitura cruzada)", () => {
  it("devolve modelo+cad+cq+produto+oc+kanban, ordenado DESC, no shape combinado, sem vazar outro modelo", async () => {
    await withTx(async (c) => {
      const f = await fixture(c);
      await usuarioComum(c);
      await comCustos(c);
      // Do mais antigo ao mais recente: 01 etapa, 02 modelo, 03 cad, 04 etapa, 05 cq, 06 oc, 07 produto, 08 modelo
      await etapa(c, T, f.m, "Planejamento", "2020-01-01T10:00:00Z", "manual");
      await audit(c, T, f.m, "Tecidos", "modelo_tecidos", "2020-01-02T10:00:00Z", "02-modelo");
      await audit(c, T, f.cad, "CAD", "cad", "2020-01-03T10:00:00Z", "03-cad", "Beto");
      await etapa(c, T, f.m, "Desenvolvimento", "2020-01-04T10:00:00Z", "auto");
      await audit(c, T, f.cq, "Controle de Qualidade", "controle_qualidade", "2020-01-05T10:00:00Z", "05-cq");
      await audit(c, T, f.oc, "OC de Tecido", "ocs_tecido", "2020-01-06T10:00:00Z", "06-oc");
      await audit(c, T, f.pa, "Produto Acabado", "produtos_acabados", "2020-01-07T10:00:00Z", "07-pa");
      await audit(c, T, f.m, "Grade", "modelo_grades", "2020-01-08T10:00:00Z", "08-modelo");
      // Ruido que NAO pode aparecer: outro modelo (e o cad dele), OC nao ligada, e um evento de OUTRA loja no mesmo registro.
      await audit(c, T, f.m2, "Tecidos", "modelo_tecidos", "2020-02-01T10:00:00Z", "x-outro-modelo");
      await audit(c, T, f.cad2, "CAD", "cad", "2020-02-02T10:00:00Z", "x-outro-cad");
      await audit(c, T, f.ocSolta, "OC de Tecido", "ocs_tecido", "2020-02-03T10:00:00Z", "x-oc-solta");
      await audit(c, AVE_RARA, f.m, "Tecidos", "modelo_tecidos", "2020-02-04T10:00:00Z", "x-outra-loja");
      await etapa(c, T, f.m2, "Pronto", "2020-02-05T10:00:00Z");
      await audit(c, AVE_RARA, f.mOutraLoja, "Tecidos", "modelo_tecidos", "2020-02-06T10:00:00Z", "x-modelo-outra-loja");

      await jwt(c, U_COMUM);
      const r = await hist(c, f.m);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.evs.map(marca)).toEqual([
        "08-modelo",
        "07-pa",
        "06-oc",
        "05-cq",
        "etapa:Desenvolvimento",
        "03-cad",
        "02-modelo",
        "etapa:Planejamento",
      ]);
      // DESC por `quando`
      const ts = r.evs.map((e) => Date.parse(e.quando));
      expect([...ts].sort((a, b) => b - a)).toEqual(ts);
      // shape combinado
      for (const e of r.evs) expect(Object.keys(e).sort()).toEqual(["acao", "dados", "entidade", "quando", "quem", "tipo"]);
      const cad = r.evs.find((e) => e.dados?.t === "03-cad")!;
      expect(cad).toMatchObject({ tipo: "audit", entidade: "CAD", acao: "editar", quem: "Beto" });
      const et = r.evs.find((e) => e.tipo === "etapa" && e.dados.status === "Desenvolvimento")!;
      expect(et).toMatchObject({ tipo: "etapa", entidade: "Etapa", dados: { status: "Desenvolvimento", origem: "auto" } });
      // nenhum rastro dos ruidos
      expect(r.evs.some((e) => String(e.dados?.t ?? "").startsWith("x-"))).toBe(false);
    });
  });

  it("modelo sem eventos devolve array vazio; o outro modelo enxerga so o dele", async () => {
    await withTx(async (c) => {
      const f = await fixture(c);
      await usuarioComum(c);
      await audit(c, T, f.cad2, "CAD", "cad", "2020-03-01T10:00:00Z", "m2-cad");
      await jwt(c, U_COMUM);
      const vazio = await hist(c, f.m);
      expect(vazio.ok && vazio.evs).toEqual([]);
      const do2 = await hist(c, f.m2);
      expect(do2.ok && do2.evs.map(marca)).toEqual(["m2-cad"]);
    });
  });

  it("modelo de OUTRA loja ou inexistente = P0002 nao_encontrado: modelo (mesmo erro, ASCII); sem login = 42501", async () => {
    await withTx(async (c) => {
      const f = await fixture(c);
      await usuarioComum(c);
      await audit(c, AVE_RARA, f.mOutraLoja, "Tecidos", "modelo_tecidos", "2020-03-01T10:00:00Z", "outra");
      await jwt(c, U_COMUM);
      const outra = await hist(c, f.mOutraLoja);
      const nada = await hist(c, NADA);
      expect(outra).toEqual({ ok: false, code: "P0002", msg: "nao_encontrado: modelo" });
      expect(nada).toEqual(outra);
      expect(/^[\x20-\x7e]+$/.test((outra as { msg: string }).msg)).toBe(true);
      await jwt(c, null);
      const anonimo = await hist(c, f.m);
      expect(anonimo.ok).toBe(false);
      expect((anonimo as { code: string }).code).toBe("42501");
    });
  });

  it("usuario COMUM (role user, sem nenhuma permissao de pagina) consegue LER; super admin tambem", async () => {
    await withTx(async (c) => {
      const f = await fixture(c);
      await usuarioComum(c);
      await audit(c, T, f.m, "Tecidos", "modelo_tecidos", "2020-03-01T10:00:00Z", "lido");
      await jwt(c, U_COMUM);
      const papel = await um<{ n: number }>(c, "select count(*)::int n from public.user_roles where user_id = $1", [U_COMUM]);
      expect(papel.n).toBe(0); // nao e admin de nada
      const r = await hist(c, f.m);
      expect(r.ok && r.evs.map(marca)).toEqual(["lido"]);
      await jwt(c, USER_TESTE);
      const s = await hist(c, f.m);
      expect(s.ok && s.evs.map(marca)).toEqual(["lido"]);
    });
  });

  it("anon sem EXECUTE; authenticated e service_role com; DEFINER, STABLE, search_path=public", async () => {
    await withTx(async (c) => {
      const sig = "public.historico_modelo(uuid)";
      const q = (r: string) => um<{ v: boolean }>(c, "select has_function_privilege($1, $2, 'EXECUTE') v", [r, sig]);
      expect((await q("anon")).v).toBe(false);
      expect((await q("authenticated")).v).toBe(true);
      expect((await q("service_role")).v).toBe(true);
      const f = await um<{ definer: boolean; vol: string; cfg: string[]; acl: string }>(
        c,
        `select prosecdef definer, provolatile vol, proconfig cfg, proacl::text acl from pg_proc where oid = to_regprocedure($1)`,
        [sig],
      );
      expect(f.definer).toBe(true);
      expect(f.vol).toBe("s");
      expect(f.cfg).toContain("search_path=public");
      expect(f.acl).not.toMatch(/(^|[{,])=X/); // sem PUBLIC
    });
  });
});

// ============================================================================================================================================
// T4 do lote 61 (14/dez) — QUEM moveu o card. A etapa (`modelo_kanban_historico`) nao tem usuario, mas toda mudanca de coluna e tambem um UPDATE
// em `modelos`, e o `fn_audit` grava um "Editou Modelo" com `user_nome` e `dados ? 'status_desenvolvimento'` NO MESMO INSTANTE (mesma txn => now()
// igual): o GEMEO. A RPC (20261231120000) preenche `quem` da etapa com o autor do gemeo e tira o `status_desenvolvimento` do gemeo (ou omite o evento
// se so sobra ruido), acabando com a linha dupla. O shape do evento (6 chaves) NAO muda.
// ============================================================================================================================================
const Q = "2020-05-01T10:00:00Z"; // instante do movimento
const SD = (de: string, para: string) => ({ status_desenvolvimento: { de, para } });
const CHAVES = ["acao", "dados", "entidade", "quando", "quem", "tipo"];
const so = (evs: Ev[], tipo: "audit" | "etapa") => evs.filter((e) => e.tipo === tipo);

describe.skipIf(!RODA)("T4 lote 61 — historico_modelo: quem moveu o card (gemeo do audit_log)", () => {
  it("etapa com gemeo -> quem = user_nome do gemeo; o 'Editou Modelo' so-status (+ruido) some", async () => {
    await withTx(async (c) => {
      const f = await fixture(c);
      await usuarioComum(c);
      await etapa(c, T, f.m, "em_pilotagem", Q);
      await audit(c, T, f.m, "Modelo", "modelos", Q, "g", "Ianni", {
        ...SD("em_modelagem", "em_pilotagem"),
        updated_at: { de: "2020-01-01", para: Q },
        rev: { de: 3, para: 4 },
      });
      await jwt(c, U_COMUM);
      const r = await hist(c, f.m);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.evs).toHaveLength(1); // nenhuma linha em dobro
      expect(so(r.evs, "audit")).toEqual([]);
      const e = r.evs[0];
      expect(Object.keys(e).sort()).toEqual(CHAVES);
      expect(e).toMatchObject({ tipo: "etapa", entidade: "Etapa", acao: "mover", quem: "Ianni", dados: { status: "em_pilotagem", origem: "manual" } });
    });
  });

  it("gemeo com OUTROS campos -> fica, sem status_desenvolvimento nos dados, e a etapa recebe o quem", async () => {
    await withTx(async (c) => {
      const f = await fixture(c);
      await usuarioComum(c);
      await etapa(c, T, f.m, "prova_de_roupa", Q);
      await audit(c, T, f.m, "Modelo", "modelos", Q, "g", "Beto", {
        ...SD("em_pilotagem", "prova_de_roupa"),
        nome: { de: "Vestido A", para: "Vestido B" },
        rev: { de: 1, para: 2 },
      });
      await jwt(c, U_COMUM);
      const r = await hist(c, f.m);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.evs).toHaveLength(2);
      const a = so(r.evs, "audit")[0];
      expect(a).toMatchObject({ entidade: "Modelo", acao: "editar", quem: "Beto" });
      expect(a.dados).toEqual({ nome: { de: "Vestido A", para: "Vestido B" }, rev: { de: 1, para: 2 } }); // sem status_desenvolvimento; o resto intacto
      expect("status_desenvolvimento" in a.dados).toBe(false);
      expect(so(r.evs, "etapa")[0]).toMatchObject({ quem: "Beto", dados: { status: "prova_de_roupa", origem: "manual" } });
    });
  });

  it("etapa SEM gemeo -> quem null (as 2 de junho); 'Editou Modelo' de outro instante / de outro modelo NAO e gemeo e fica intacto", async () => {
    await withTx(async (c) => {
      const f = await fixture(c);
      await usuarioComum(c);
      await etapa(c, T, f.m, "Planejamento", "2020-06-16T10:00:00Z"); // sem nada no audit_log no mesmo instante
      await etapa(c, T, f.m2, "Pronto", Q); // etapa do OUTRO modelo no mesmo instante do audit abaixo
      // audit de m com status no instante Q, mas m NAO tem etapa em Q (so m2 tem): nao e gemeo de m -> intacto, com a chave e o ruido
      await audit(c, T, f.m, "Modelo", "modelos", Q, "g", "Carla", { ...SD("a", "b"), rev: { de: 1, para: 2 } });
      // audit so-ruido sem etapa no instante: NAO e gemeo -> NAO some
      await audit(c, T, f.m, "Modelo", "modelos", "2020-07-01T10:00:00Z", "r", "Dani", { rev: { de: 2, para: 3 } });
      await jwt(c, U_COMUM);
      const r = await hist(c, f.m);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const et = so(r.evs, "etapa");
      expect(et).toHaveLength(1);
      expect(et[0]).toMatchObject({ quem: null, dados: { status: "Planejamento" } });
      const au = so(r.evs, "audit");
      expect(au).toHaveLength(2);
      expect(au.find((e) => e.quem === "Carla")!.dados).toEqual({ ...SD("a", "b"), rev: { de: 1, para: 2 } });
      expect(au.find((e) => e.quem === "Dani")!.dados).toEqual({ rev: { de: 2, para: 3 } });
    });
  });

  it("origem auto com gemeo -> quem preenchido (disparado por quem), origem 'auto' continua nos dados", async () => {
    await withTx(async (c) => {
      const f = await fixture(c);
      await usuarioComum(c);
      await etapa(c, T, f.m, "aprovacao_de_custo", Q, "auto");
      await audit(c, T, f.m, "Modelo", "modelos", Q, "g", "Gleice Souza", SD("cadastro_do_modelo", "aprovacao_de_custo"));
      await jwt(c, U_COMUM);
      const r = await hist(c, f.m);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.evs).toHaveLength(1);
      expect(r.evs[0]).toMatchObject({ tipo: "etapa", quem: "Gleice Souza", dados: { status: "aprovacao_de_custo", origem: "auto" } });
    });
  });

  it("2 etapas no MESMO instante (lote) -> cada uma com quem; nada em dobro; 2 gemeos -> mesmo autor (menor id) nas duas, deterministico", async () => {
    await withTx(async (c) => {
      const f = await fixture(c);
      await usuarioComum(c);
      // lote: o card passou por 2 colunas na mesma transacao (mesmo now()): 2 etapas + 2 gemeos de autores diferentes no mesmo instante
      await etapa(c, T, f.m, "em_modelagem", Q);
      await etapa(c, T, f.m, "em_pilotagem", Q);
      await audit(c, T, f.m, "Modelo", "modelos", Q, "g1", "Ana Lote", SD("cadastro", "em_modelagem"));
      await audit(c, T, f.m, "Modelo", "modelos", Q, "g2", "Bia Lote", SD("em_modelagem", "em_pilotagem"));
      const menorId = (await um<{ n: string }>(c, `select user_nome n from audit_log where registro_id = $1 and tabela = 'modelos' order by id limit 1`, [f.m])).n;
      await jwt(c, U_COMUM);
      const r = await hist(c, f.m);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(so(r.evs, "audit")).toEqual([]); // os 2 gemeos so-status somem
      const et = so(r.evs, "etapa");
      expect(et).toHaveLength(2); // nem 4 (join multiplicado) nem 1
      expect(et.map((e) => e.dados.status).sort()).toEqual(["em_modelagem", "em_pilotagem"]);
      expect(et.map((e) => e.quem)).toEqual([menorId, menorId]);
      const r2 = await hist(c, f.m);
      expect(r2.ok && r2.evs.map((e) => e.quem)).toEqual(r.evs.map((e) => e.quem)); // mesma resposta de novo (ordem e quem estaveis)

      // 2 etapas + 1 gemeo so: as duas recebem o mesmo autor e a contagem fecha (2 eventos, nao 3)
      await semJwt(c, () => c.query(`delete from audit_log where registro_id = $1 and tabela = 'modelos' and dados #>> '{status_desenvolvimento,para}' = 'em_pilotagem'`, [f.m]));
      await jwt(c, U_COMUM);
      const r3 = await hist(c, f.m);
      expect(r3.ok).toBe(true);
      if (!r3.ok) return;
      expect(r3.evs).toHaveLength(2);
      expect(r3.evs.map((e) => e.quem)).toEqual(["Ana Lote", "Ana Lote"]);
    });
  });

  it("escopo do gemeo: de OUTRO modelo ou de OUTRA loja (mesmo registro/instante) nao da quem e nao vaza; dados NULL no mesmo instante continua aparecendo", async () => {
    await withTx(async (c) => {
      const f = await fixture(c);
      await usuarioComum(c);
      await etapa(c, T, f.m, "em_modelagem", Q);
      await audit(c, T, f.m2, "Modelo", "modelos", Q, "x", "Do Outro Modelo", SD("a", "b")); // outro modelo, mesmo instante
      await audit(c, AVE_RARA, f.m, "Modelo", "modelos", Q, "y", "De Outra Loja", SD("a", "b")); // outra loja, MESMO registro_id e instante
      await audit(c, T, f.m, "Modelo", "modelos", Q, "n", "Sem Dados", null); // dados NULL (3.161 na copia) no mesmo instante de uma etapa
      await jwt(c, U_COMUM);
      const r = await hist(c, f.m);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(so(r.evs, "etapa")[0].quem).toBeNull();
      const au = so(r.evs, "audit");
      expect(au).toHaveLength(1); // so o de dados NULL; nada dos outros
      expect(au[0]).toMatchObject({ quem: "Sem Dados", dados: null });
      expect(JSON.stringify(r.evs)).not.toMatch(/Do Outro Modelo|De Outra Loja/);
    });
  });

  it("omissao do gemeo: so some se so sobra a LISTA FIXA (tenant_id/rev/ref_auto/created_at/updated_at + status); QUALQUER outra chave mantem o evento, inclusive *_at de negocio", async () => {
    await withTx(async (c) => {
      const f = await fixture(c);
      await usuarioComum(c);
      await comCustos(c);
      const L = (i: number) => `2020-08-0${i}T10:00:00Z`;
      // 8 instantes, cada um com 1 etapa + 1 gemeo
      for (let i = 1; i <= 8; i++) await etapa(c, T, f.m, `col_${i}`, L(i));
      // 1: so a lista fixa de ruido -> some
      await audit(c, T, f.m, "Modelo", "modelos", L(1), "g1", "G1", {
        ...SD("a", "b"), tenant_id: { de: "x", para: "y" }, rev: { de: 1, para: 2 }, ref_auto: { de: null, para: "RF1" },
        created_at: { de: 1, para: 2 }, updated_at: { de: 1, para: 2 },
      });
      // 2: chave 'lat' (termina em "at" mas SEM "_") -> NAO e ruido -> fica
      await audit(c, T, f.m, "Modelo", "modelos", L(2), "g2", "G2", { ...SD("a", "b"), lat: { de: 1, para: 2 } });
      // 3: 'data_atual' (contem _at no meio, nao no fim) -> fica
      await audit(c, T, f.m, "Modelo", "modelos", L(3), "g3", "G3", { ...SD("a", "b"), data_atual: { de: 1, para: 2 } });
      // 4: so status -> some
      await audit(c, T, f.m, "Modelo", "modelos", L(4), "g4", "G4", SD("a", "b"));
      // 5: status + custo derivado (nao e ruido da lista) -> fica com o custo
      await audit(c, T, f.m, "Modelo", "modelos", L(5), "g5", "G5", { ...SD("a", "b"), custo_peca_previsto: { de: 1, para: 2 } });
      // 6 (revisao de seguranca): campo de NEGOCIO terminado em _at (quando a Ordem de Criacao foi enviada) + updated_at -> o evento FICA com a chave de negocio
      await audit(c, T, f.m, "Modelo", "modelos", L(6), "g6", "G6", {
        ...SD("a", "b"), ordem_criacao_enviada_at: { de: null, para: "2020-08-06T10:00:00Z" }, updated_at: { de: "x", para: "y" },
      });
      // 7: qualquer outro *_at (sufixo NAO e regra de omissao) -> fica
      await audit(c, T, f.m, "Modelo", "modelos", L(7), "g7", "G7", { ...SD("a", "b"), foo_at: { de: 1, para: 2 } });
      // 8: so created_at + updated_at (colunas de sistema) -> some
      await audit(c, T, f.m, "Modelo", "modelos", L(8), "g8", "G8", { ...SD("a", "b"), created_at: { de: 1, para: 2 }, updated_at: { de: 1, para: 2 } });
      await jwt(c, U_COMUM);
      const r = await hist(c, f.m);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(so(r.evs, "etapa")).toHaveLength(8);
      // a etapa de cada instante recebe o quem do seu gemeo, omitido ou nao
      const quemPorStatus = Object.fromEntries(so(r.evs, "etapa").map((e) => [e.dados.status, e.quem]));
      expect(quemPorStatus).toEqual({ col_1: "G1", col_2: "G2", col_3: "G3", col_4: "G4", col_5: "G5", col_6: "G6", col_7: "G7", col_8: "G8" });
      const au = so(r.evs, "audit");
      expect(au.map((e) => e.quem).sort()).toEqual(["G2", "G3", "G5", "G6", "G7"]); // G1, G4 e G8 (so lista fixa) somem
      expect(au.find((e) => e.quem === "G2")!.dados).toEqual({ lat: { de: 1, para: 2 } });
      expect(au.find((e) => e.quem === "G3")!.dados).toEqual({ data_atual: { de: 1, para: 2 } });
      expect(au.find((e) => e.quem === "G5")!.dados).toEqual({ custo_peca_previsto: { de: 1, para: 2 } });
      // ordem_criacao_enviada_at (negocio) fica, junto do updated_at; sem status_desenvolvimento
      expect(au.find((e) => e.quem === "G6")!.dados).toEqual({ ordem_criacao_enviada_at: { de: null, para: "2020-08-06T10:00:00Z" }, updated_at: { de: "x", para: "y" } });
      expect(au.find((e) => e.quem === "G7")!.dados).toEqual({ foo_at: { de: 1, para: 2 } });
    });
  });

  it("gemeo {status_desenvolvimento, ordem_criacao_enviada_at, updated_at} -> o evento FICA (com ordem_criacao_enviada_at) e a etapa recebe o quem", async () => {
    await withTx(async (c) => {
      const f = await fixture(c);
      await usuarioComum(c);
      await etapa(c, T, f.m, "em_pilotagem", Q);
      await audit(c, T, f.m, "Modelo", "modelos", Q, "g", "Marta Ordem", {
        ...SD("em_modelagem", "em_pilotagem"),
        ordem_criacao_enviada_at: { de: null, para: Q },
        updated_at: { de: "2020-04-01T00:00:00Z", para: Q },
      });
      await jwt(c, U_COMUM);
      const r = await hist(c, f.m);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.evs).toHaveLength(2); // o evento nao some e nada em dobro
      const a = so(r.evs, "audit")[0];
      expect(a).toMatchObject({ entidade: "Modelo", acao: "editar", quem: "Marta Ordem" });
      expect(a.dados).toEqual({ ordem_criacao_enviada_at: { de: null, para: Q }, updated_at: { de: "2020-04-01T00:00:00Z", para: Q } });
      expect("status_desenvolvimento" in a.dados).toBe(false);
      expect(so(r.evs, "etapa")[0]).toMatchObject({ quem: "Marta Ordem", dados: { status: "em_pilotagem", origem: "manual" } });
    });
  });

  it("migration: md5 ANTES 0962a09b / DEPOIS; ida 2x / _down 2x / ida; ACL, DEFINER, STABLE, search_path iguais; so catalogo (sem trava de tabela)", async () => {
    await withTx(async (c) => {
      expect(HISTQ_MD5.antes).toBe("0962a09b32b7ae16c4cc060c11863173");
      const confere = async (md5: string) => {
        const p = await um<{ m: string; acl: string; sd: boolean; vol: string; cfg: string[]; anon: boolean; auth: boolean; svc: boolean; ret: string }>(
          c,
          `SELECT md5(pg_get_functiondef(oid)) AS m, coalesce(proacl::text, '') AS acl, prosecdef AS sd, provolatile AS vol, proconfig AS cfg,
                  has_function_privilege('anon', oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', oid, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', oid, 'EXECUTE') AS svc, prorettype::regtype::text AS ret
             FROM pg_proc WHERE oid = to_regprocedure($1)`,
          [HISTQ_SIG],
        );
        expect(p).toEqual({ m: md5, acl: HISTQ_ACL, sd: true, vol: "s", cfg: ["search_path=public"], anon: false, auth: true, svc: true, ret: "jsonb" });
      };
      // so existe UMA assinatura (o CREATE OR REPLACE trocou a mesma funcao, sem sobrecarga nova)
      expect((await um<{ n: number }>(c, `select count(*)::int n from pg_proc where pronamespace = 'public'::regnamespace and proname = 'historico_modelo'`)).n).toBe(1);

      // estado de partida: ANTES (se a copia ja esta no DEPOIS, o _down de verdade a devolve ao ANTES)
      await voltaHistqSePreciso(c);
      await confere(HISTQ_MD5.antes);
      expect(await histqViva(c)).toBe(false);

      // travas vistas de FORA (2a sessao): so a DIFERENCA que o aplicarArquivo da ida pegou (os ganchos *_TXN seguram travas proprias)
      const pid = (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
      type Trava = { rel: string | null; nsp: string | null; mode: string };
      const b = new PgClient({ connectionString: dbUrl()!, ssl: false });
      await b.connect();
      const travas = async (): Promise<Trava[]> =>
        (
          await b.query(
            `SELECT c.relname AS rel, n.nspname AS nsp, l.mode
               FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation LEFT JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE l.pid = $1 AND l.granted AND l.locktype = 'relation'`,
            [pid],
          )
        ).rows;
      const chave = (t: Trava) => `${t.nsp}.${t.rel}|${t.mode}`;
      let novas: Trava[] = [];
      try {
        const antes = new Set((await travas()).map(chave));
        await aplicarArquivo(c, HISTQ_MIG);
        novas = (await travas()).filter((t) => !antes.has(chave(t)));
      } finally {
        await b.end();
      }
      expect(novas.filter((t) => /^(auth|storage|realtime|supabase_functions|graphql|vault)$/.test(t.nsp ?? ""))).toEqual([]);
      expect(novas.filter((t) => t.nsp === "public" && t.mode !== "AccessShareLock")).toEqual([]); // nenhuma trava de tabela de public
      expect(novas.filter((t) => t.mode === "AccessExclusiveLock")).toEqual([]);

      await confere(HISTQ_MD5.depois);
      expect(await histqViva(c)).toBe(true);
      await aplicarArquivo(c, HISTQ_MIG); // idempotente (guarda aceita ANTES ou DEPOIS)
      await confere(HISTQ_MD5.depois);
      await aplicarArquivo(c, HISTQ_DOWN); // devolve o texto de ANTES
      await confere(HISTQ_MD5.antes);
      await aplicarArquivo(c, HISTQ_DOWN); // 2a vez = no-op
      await confere(HISTQ_MD5.antes);
      await aplicarArquivo(c, HISTQ_MIG);
      await confere(HISTQ_MD5.depois);

      // a ida e o _down so tocam `historico_modelo` (nenhuma outra funcao de public muda de md5)
      const antesTudo = await um<{ h: string }>(c, `select md5(string_agg(md5(pg_get_functiondef(p.oid)), '' order by p.oid::regprocedure::text)) h
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname <> 'historico_modelo'`);
      await aplicarArquivo(c, HISTQ_DOWN);
      const depoisTudo = await um<{ h: string }>(c, `select md5(string_agg(md5(pg_get_functiondef(p.oid)), '' order by p.oid::regprocedure::text)) h
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname <> 'historico_modelo'`);
      expect(depoisTudo.h).toBe(antesTudo.h);
      await aplicaHistq(c);
      await confere(HISTQ_MD5.depois);
    });
  });
});
