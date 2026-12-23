// MURAL (Parte 3, Tarefa 14) — CORRIDA REAL (2 conexoes, COMMIT de verdade) dos pedidos de troca de lancamento. Mesmo molde do mural-vagas-corrida.test.ts: cada caso prova QUEM ESPERA QUEM e com que erro termina;
// a ordem decide pela trava de linha (destino `colecoes FOR KEY SHARE` -> card `modelos FOR UPDATE` -> pedido `FOR UPDATE`) e nada disso aparece num teste de uma conexao so.
//
//   a) pedir x pedir (mesmo card):   A pede (sem COMMIT); B pede para o MESMO card e ESPERA a linha do card; A da COMMIT; B recebe P0001 mural_troca_pendente_existe; existe 1 pedido pendente so.
//   b) decidir x UPDATE do card:     b1) A aprova (sem COMMIT, segura card e pedido); B grava o card direto (semana) e ESPERA; A da COMMIT; B conclui; o pedido fica `aprovado` (o gatilho do pedido velho nao toca decidido).
//                                    b2) B grava o card direto (sem COMMIT): o gatilho cancela o pedido; A aprova e ESPERA o card; B da COMMIT; A recebe P0001 mural_troca_ja_decidida; o pedido fica `cancelado` e a aprovacao NAO mexe no card.
//                                    Nunca `pendente` com o card fora do "de". Em NENHUM caso 40P01.
//   c) cancelar x UPDATE do card:    A cancela (sem COMMIT, segura SO o pedido); B grava o card direto e ESPERA no gatilho (o pedido); A da COMMIT; B conclui sem tocar o pedido (ja `cancelado` pelo autor). Sem ciclo: cancelar nao trava o card.
//   d) Salvar do Plan. Tecido (colecoes FOR UPDATE) x aprovar: B segura a colecao de destino; A aprova e ESPERA a colecao ANTES de segurar o card (o dono pega o card NOWAIT sem esperar); B da COMMIT; A conclui. Sem deadlock.
//   e) o mesmo para PEDIR: A pede e ESPERA a colecao antes de segurar o card.
//   f) pedir (para OUTRA colecao) x renomear a subcolecao de ORIGEM do card no OTB (rodada de correcao 1 da Tarefa 14, achado I-1): B segura a subcolecao FOR UPDATE (1o passo do renomear); A pede e ESPERA a
//      subcolecao ANTES de segurar o card (o dono pega o card NOWAIT); B renomeia (o gatilho fn_sync_modelo_subcolecao vai ao card, livre) e da COMMIT; A conclui; o pedido sai com o nome NOVO. Em NENHUM caso 40P01
//      (no desenho antigo o pedir ja segurava o card e esperava a subcolecao so no INSERT: ciclo).
//   g) a prova da ORDEM: com o card nas maos de outro, o pedir que espera o card JA segura a subcolecao de origem (FOR UPDATE NOWAIT nela = 55P03: e o que o renomear/apagar do OTB faria primeiro).
//   h) pedir x APAGAR a subcolecao de origem: o pedir espera, o apagar da COMMIT, o pedido sai sem id de subcolecao (texto guardado) em vez do 23503 cru do INSERT.
//   i) o card muda de subcolecao ENQUANTO o pedir espera o card: P0001 mural_troca_card_mudou (travar outra subcolecao com o card nas maos repetiria o ciclo); nada e gravado.
//   j) APROVAR x o Salvar do OTB que APAGA a subcolecao de origem e depois grava o card (SET NULL toma a linha do pedido): a aprovacao ESPERA a subcolecao com o card livre; sem 40P01; termina mural_troca_ja_decidida
//      (o gatilho do pedido velho cancelou o pedido no UPDATE do card).
//
// ⚠️ ESTE TESTE EXIGE AS MIGRATIONS 20261231940000_mural_vagas E 20261231960000_mural_pedidos_troca APLICADAS DE VERDADE NA COPIA LOCAL (quem aplica e o coordenador, fora do teste, depois da revisao: o teste NUNCA aplica
// migration). Sem isso ele PULA SOZINHO, com o aviso `[mural-troca-corrida] PULADO: ...` no console, e nao cria nada. So roda em 127.0.0.1:54422. Com `MURAL_TXN=1` (migration so dentro da txn de cada teste) as outras conexoes nao a
// enxergam e ele pula tambem. Os dados sao COMMITADOS na Loja Teste com a marca `MCORRIDA <codigo>` e apagados no `afterAll`, mesmo que um caso falhe (`Cena.limpa`); a Loja Teste so e mexida se faltar o modulo Criacao,
// e volta ao que era. O ENSAIO da cena e da limpeza (seeds + passos de DELETE) roda SEMPRE, dentro de uma txn revertida com a migration aplicada na txn: prova que o SQL da cena vale, sem commitar nada.
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { hasDb, ehBancoLocal, withTx, TENANT_TESTE } from "./db";
import { destinoDaCorrida, conecta, entra, sai, dispara, esperaBloqueio, pidDe, type Res } from "./lacrado-corrida-helpers";
import { aplicaMural, muralViva, concedeMural, chama, sucesso } from "./mural-helpers";

const T = TENANT_TESTE;
const SQL = {
  pedir: `SELECT public.mural_pedir_troca($1::uuid, $2::uuid, $3::uuid, $4::text, $5::text) AS r`,
  cancelar: `SELECT public.mural_cancelar_troca($1::uuid) AS r`,
  decidir: `SELECT public.mural_decidir_troca($1::uuid, $2::boolean, $3::text) AS r`,
};

/** A corrida pode rodar? Destino certo + as 2 migrations aplicadas DE VERDADE (commitadas) na copia. Nunca cria nada. */
async function avaliaBancoMural(): Promise<{ ok: boolean; motivo: string }> {
  const d = destinoDaCorrida();
  if (!d.ok) return d;
  if (process.env.MURAL_TXN) return { ok: false, motivo: "MURAL_TXN esta ligado: a migration so existe dentro da txn de cada teste e as outras conexoes nao a enxergam" };
  let c: Client | null = null;
  try {
    c = await conecta();
    const faltam: string[] = [];
    for (const id of ["940000", "960000"] as const) if (!(await muralViva(c, id))) faltam.push(id);
    if (faltam.length > 0) {
      return { ok: false, motivo: `falta aplicar de verdade na copia (${d.motivo}): ${faltam.join(", ")} - quem aplica e o coordenador (fora do teste), depois da revisao; rode de novo` };
    }
    return { ok: true, motivo: `migrations vivas em ${d.motivo}` };
  } catch (e) {
    return { ok: false, motivo: `sem conexao com ${d.motivo}: ${(e as Error).message}` };
  } finally {
    await c?.end().catch(() => {});
  }
}

type Rastro = { users: string[]; colecoes: string[]; modelos: string[] };

/** A cena dos casos: dados COMMITADOS (ou, no ensaio, dentro da txn) com a marca da rodada; tudo anotado NA HORA para a limpeza achar. */
class Cena {
  readonly marca = `MCORRIDA ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  /** ed/ed2 editam o Planejamento; ap so tem a secao de aprovar (NAO edita a pagina). */
  readonly u = { ed: randomUUID(), ed2: randomUUID(), ap: randomUUID() };
  readonly r: Rastro = { users: [], colecoes: [], modelos: [] };
  private modulosAntes: { tinha: boolean; valor: unknown } | null = null;
  colecao = "";
  /** A 2a colecao (sem subcolecao): o destino dos casos f-i, que pedem a troca para OUTRA colecao. */
  colecao2 = "";
  subA = "";
  subB = "";
  private seq = 0;

  /** Modulo Criacao ligado na Loja Teste (o valor de antes volta no `limpa`), 3 usuarios COMUNS, a colecao (Poder de Venda) com 2 subcolecoes. `c` = conexao SEM JWT. */
  async prepara(c: Client): Promise<void> {
    const tc = (await c.query(`SELECT modules FROM public.tenant_config WHERE tenant_id = $1`, [T])).rows[0];
    if (!tc) throw new Error("a Loja Teste nao tem linha em tenant_config");
    const modulos = (tc.modules ?? {}) as Record<string, unknown>;
    if (modulos.criacao !== true) {
      this.modulosAntes = { tinha: tc.modules !== null, valor: tc.modules };
      await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{"criacao": true}'::jsonb WHERE tenant_id = $1`, [T]);
    }
    for (const [k, id] of Object.entries(this.u)) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [id, `${id}@mcorrida.teste`]);
      this.r.users.push(id);
      await c.query(`INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')`, [id, T, `${id}@mcorrida.teste`, `${this.marca} ${k}`]);
      // as chaves novas E as antigas do Mural (vale antes e depois da 992000): ed/ed2 editam (e movem a peca) e tem o Plan. Tecido; ap SO aprova (NAO edita o Planejamento nem move peca)
      await concedeMural(c, id, T, k === "ap" ? "aprovador" : "editorCompleto");
      if (k !== "ap") await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_plan_tecido', true, true)`, [id, T]);
    }
    const col = await c.query(`INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, $2, 'poder_venda') RETURNING id`, [T, `${this.marca} colecao`]);
    this.colecao = col.rows[0].id as string;
    this.r.colecoes.push(this.colecao);
    const col2 = await c.query(`INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, $2, 'poder_venda') RETURNING id`, [T, `${this.marca} colecao 2`]);
    this.colecao2 = col2.rows[0].id as string;
    this.r.colecoes.push(this.colecao2);
    const sub = (nome: string, ordem: number, datas: string, data: string) =>
      c.query(
        `INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem, semanas, datas_semanas, data_lancamento) VALUES ($1, $2, $3, $4, '{1,2}', $5::jsonb, $6) RETURNING id`,
        [T, this.colecao, nome, ordem, datas, data],
      );
    this.subA = (await sub("A", 0, '{"1": "2027-02-18", "2": "2027-03-04"}', "2027-02-01")).rows[0].id as string;
    this.subB = (await sub("B", 1, "{}", "2027-05-05")).rows[0].id as string;
  }

  /** Uma subcolecao a mais na colecao 1 (para os casos que a apagam). A limpeza a leva junto com a colecao (cascata). */
  async criaSub(c: Client, nome: string): Promise<string> {
    return (await c.query(`INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem, semanas, datas_semanas) VALUES ($1, $2, $3, 9, '{1}', '{}'::jsonb) RETURNING id`, [T, this.colecao, nome])).rows[0].id as string;
  }

  /** Um card interno da colecao, na subcolecao `sub` (padrao A), lancamento 1 (o "de" dos pedidos). */
  async criaCard(c: Client, sub = "A"): Promise<string> {
    const nome = `${this.marca} card ${++this.seq}`;
    const id = (
      await c.query(`INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao, subcolecao, semana) VALUES ($1, $2, 'interno', $3, 1, $4, '1') RETURNING id`, [T, nome, this.colecao, sub])
    ).rows[0].id as string;
    this.r.modelos.push(id);
    return id;
  }

  /** Os argumentos do pedido padrao: o card vai para a subcolecao B, lancamento 2. */
  args(card: string): unknown[] {
    return [card, this.colecao, this.subB, "2", "motivo do teste"]; // com motivo: a 980000 o exige (a 960000 o aceita)
  }

  /** O pedido para OUTRA colecao (a 2a, sem subcolecao), lancamento 2: o destino nao e a colecao do card nem a do Salvar que renomeia a subcolecao de origem. */
  args2(card: string): unknown[] {
    return [card, this.colecao2, null, "2", "motivo do teste"];
  }

  /** Os passos da limpeza, em ordem (respeita as FKs). Publico so para o ensaio dentro de uma txn revertida executa-los com savepoint. */
  passosDeLimpeza(): { nome: string; sql: string; p: unknown[] }[] {
    const r = this.r;
    const passos: { nome: string; sql: string; p: unknown[] }[] = [];
    const add = (nome: string, sql: string, p: unknown[] = []) => passos.push({ nome, sql, p });
    add("pedidos de troca", `DELETE FROM public.mural_pedidos_troca WHERE modelo_id = ANY($1::uuid[]) OR para_colecao_id = ANY($2::uuid[]) OR pedido_por = ANY($3::uuid[])`, [r.modelos, r.colecoes, r.users]);
    add("cards", `DELETE FROM public.modelos WHERE colecao_id = ANY($1::uuid[]) OR id = ANY($2::uuid[]) OR nome LIKE $3`, [r.colecoes, r.modelos, `${this.marca}%`]);
    add("filas do custo", `DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [r.modelos]);
    add("filas do kanban", `DELETE FROM public.kanban_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [r.modelos]);
    add("colecoes (a cascata leva as subcolecoes)", `DELETE FROM public.colecoes WHERE id = ANY($1::uuid[])`, [r.colecoes]);
    add("permissoes", `DELETE FROM public.user_permissions WHERE user_id = ANY($1::uuid[])`, [r.users]);
    add("users", `DELETE FROM public.users WHERE id = ANY($1::uuid[])`, [r.users]);
    add("auth.users", `DELETE FROM auth.users WHERE id = ANY($1::uuid[])`, [r.users]);
    if (this.modulosAntes) {
      add("tenant_config", `UPDATE public.tenant_config SET modules = $2::jsonb WHERE tenant_id = $1`, [T, this.modulosAntes.valor === null ? null : JSON.stringify(this.modulosAntes.valor)]);
    }
    // por ultimo: a propria limpeza e as RPCs tambem deixam linhas na auditoria
    add(
      "auditoria",
      `DELETE FROM public.audit_log WHERE tenant_id = $1 AND (user_id = ANY($2::uuid[]) OR registro_id = ANY($3::uuid[]) OR coalesce(descricao, '') LIKE $4 OR dados::text LIKE $4)`,
      [T, r.users, [...r.modelos, ...r.colecoes, ...r.users], `%${this.marca}%`],
    );
    return passos;
  }

  /** Apaga TUDO que a rodada criou (sem JWT). Passo que falha nao impede os outros; o que sobrar vem no erro final. */
  async limpa(c: Client): Promise<void> {
    const falhas: string[] = [];
    await sai(c).catch(() => {});
    for (const x of this.passosDeLimpeza()) {
      try {
        await c.query(x.sql, x.p as any[]);
      } catch (e) {
        falhas.push(`${x.nome}: ${(e as Error).message}`);
      }
    }
    if (falhas.length > 0) throw new Error(`limpeza da corrida incompleta (marca ${this.marca}): ${falhas.join(" | ")}`);
  }
}

// ───────────────────────────────────────────── ENSAIO (sempre roda; txn revertida) ─────────────────────────────────────────────
describe.skipIf(!(hasDb && ehBancoLocal()))("Mural - corrida dos pedidos de troca: ensaio da cena e da limpeza (txn revertida, nada commitado)", () => {
  it("a cena vale para as 3 RPCs (pedir, cancelar, aprovar, recusar) e a limpeza apaga TUDO da marca", async () => {
    await withTx(async (c) => {
      await aplicaMural(c);
      const cena = new Cena();
      await cena.prepara(c);
      const c1 = await cena.criaCard(c);
      const c2 = await cena.criaCard(c);
      const c3 = await cena.criaCard(c);
      // pedir -> aprovar (quem so tem a secao); o card muda e o pedido fica aprovado
      const p1 = sucesso<string>(await chama(c, cena.u.ed, SQL.pedir, cena.args(c1)));
      const dec = sucesso<any>(await chama(c, cena.u.ap, SQL.decidir, [p1, true, null]));
      expect(dec).toMatchObject({ status: "aprovado" });
      expect((await c.query(`SELECT subcolecao, semana FROM public.modelos WHERE id = $1`, [c1])).rows[0]).toEqual({ subcolecao: "B", semana: "2" });
      // pedir -> cancelar pelo autor; e pedir -> recusar com motivo
      const p2 = sucesso<string>(await chama(c, cena.u.ed, SQL.pedir, cena.args(c2)));
      expect((await chama(c, cena.u.ed, SQL.cancelar, [p2])).ok).toBe(true);
      const p3 = sucesso<string>(await chama(c, cena.u.ed2, SQL.pedir, cena.args(c3)));
      expect(sucesso<any>(await chama(c, cena.u.ap, SQL.decidir, [p3, false, "agora nao"]))).toEqual({ status: "recusado", aviso: null });
      // o UPDATE direto de um card com pedido pendente o cancela (gatilho do pedido velho)
      const p4 = sucesso<string>(await chama(c, cena.u.ed, SQL.pedir, cena.args(c3)));
      expect((await chama(c, cena.u.ed2, `UPDATE public.modelos SET semana = '3' WHERE id = $1`, [c3])).ok).toBe(true);
      expect((await c.query(`SELECT status FROM public.mural_pedidos_troca WHERE id = $1`, [p4])).rows[0].status).toBe("cancelado");
      // pedir para OUTRA colecao (a 2a): o "de" guarda o id e o nome da subcolecao A da colecao 1
      const c4 = await cena.criaCard(c);
      const p5 = sucesso<string>(await chama(c, cena.u.ed, SQL.pedir, cena.args2(c4)));
      const ped = async (id: string) => (await c.query(`SELECT status, de_subcolecao_id, de_subcolecao_nome, para_colecao_id FROM public.mural_pedidos_troca WHERE id = $1`, [id])).rows[0];
      expect(await ped(p5)).toEqual({ status: "pendente", de_subcolecao_id: cena.subA, de_subcolecao_nome: "A", para_colecao_id: cena.colecao2 });
      // renomear a subcolecao de origem (o que os casos f/g fazem de verdade) e voltar: o pedido continua pendente e acompanha o nome
      await c.query(`UPDATE public.colecao_subcolecoes SET nome = 'A2' WHERE id = $1`, [cena.subA]);
      expect(await ped(p5)).toMatchObject({ status: "pendente", de_subcolecao_nome: "A2" });
      await c.query(`UPDATE public.colecao_subcolecoes SET nome = 'A' WHERE id = $1`, [cena.subA]);
      expect(await ped(p5)).toMatchObject({ status: "pendente", de_subcolecao_nome: "A" });
      // subcolecao de origem apagada (o caso h): o card guarda so o texto; o pedido sai sem id de subcolecao e com o texto
      const subC = await cena.criaSub(c, "C");
      const c5 = await cena.criaCard(c, "C");
      await c.query(`DELETE FROM public.colecao_subcolecoes WHERE id = $1`, [subC]);
      const p6 = sucesso<string>(await chama(c, cena.u.ed, SQL.pedir, cena.args2(c5)));
      expect(await ped(p6)).toEqual({ status: "pendente", de_subcolecao_id: null, de_subcolecao_nome: "C", para_colecao_id: cena.colecao2 });
      // aprovar esses 2 pedidos (a subcolecao de origem ainda existe num e foi apagada no outro): as travas novas do aprovar (subcolecoes de origem e de destino por id) nao atrapalham
      expect(sucesso<any>(await chama(c, cena.u.ap, SQL.decidir, [p5, true, null]))).toMatchObject({ status: "aprovado" });
      expect(sucesso<any>(await chama(c, cena.u.ap, SQL.decidir, [p6, true, null]))).toMatchObject({ status: "aprovado" });
      expect((await c.query(`SELECT colecao_id, semana FROM public.modelos WHERE id = ANY($1::uuid[]) ORDER BY id`, [[c4, c5]])).rows).toEqual([
        { colecao_id: cena.colecao2, semana: "2" },
        { colecao_id: cena.colecao2, semana: "2" },
      ]);
      // a limpeza (um savepoint por passo: o erro de um nao aborta a txn) deixa NADA da marca
      for (const x of cena.passosDeLimpeza()) {
        await c.query("SAVEPOINT limpa");
        try {
          await c.query(x.sql, x.p as any[]);
          await c.query("RELEASE SAVEPOINT limpa");
        } catch (e) {
          await c.query("ROLLBACK TO SAVEPOINT limpa");
          throw new Error(`passo "${x.nome}" falhou: ${(e as Error).message}`);
        }
      }
      const resto = async (sql: string, p: unknown[]) => (await c.query(sql, p)).rowCount;
      expect(await resto(`SELECT 1 FROM public.mural_pedidos_troca WHERE modelo_id = ANY($1::uuid[]) OR pedido_por = ANY($2::uuid[])`, [cena.r.modelos, cena.r.users])).toBe(0);
      expect(await resto(`SELECT 1 FROM public.modelos WHERE nome LIKE $1 OR colecao_id = ANY($2::uuid[])`, [`${cena.marca}%`, cena.r.colecoes])).toBe(0);
      expect(await resto(`SELECT 1 FROM public.colecoes WHERE id = ANY($1::uuid[])`, [cena.r.colecoes])).toBe(0);
      expect(await resto(`SELECT 1 FROM public.users WHERE id = ANY($1::uuid[])`, [cena.r.users])).toBe(0);
      expect(await resto(`SELECT 1 FROM public.audit_log WHERE tenant_id = $1 AND (dados::text LIKE $2 OR descricao LIKE $2 OR user_id = ANY($3::uuid[]))`, [T, `%${cena.marca}%`, cena.r.users])).toBe(0);
    });
  });
});

// ───────────────────────────────────────────── CORRIDA REAL (so com as migrations aplicadas na copia) ─────────────────────────────────────────────
const banco = await avaliaBancoMural();
if (!banco.ok) console.warn(`[mural-troca-corrida] PULADO: ${banco.motivo}`);
const descreve = describe.skipIf(!banco.ok);

function erroDe(r: Res): Extract<Res, { ok: false }> {
  if (r.ok) throw new Error("esperava erro, mas passou");
  return r;
}
function sucessoDe(r: Res): any {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg} | ${r.detail} | ${r.hint}`);
  return r.rows[0]?.r;
}
/** Nenhuma das respostas pode ser deadlock (40P01): a ordem das travas existe justamente para isso. */
function semDeadlock(...rs: Res[]): void {
  for (const r of rs) if (!r.ok) expect(r.code, `deadlock: ${r.msg}`).not.toBe("40P01");
}

descreve(`Mural - corrida REAL dos pedidos de troca (2 conexoes, COMMIT de verdade; migrations aplicadas na copia)${banco.ok ? "" : ` - PULADO: ${banco.motivo}`}`, () => {
  const cena = new Cena();
  let dono: Client; // SEM JWT (como o psql): prepara, le o resultado e observa quem esta esperando
  let A: Client;
  let B: Client;

  beforeAll(async () => {
    dono = await conecta();
    await cena.prepara(dono);
    A = await conecta();
    B = await conecta();
    for (const c of [A, B]) await c.query("SET lock_timeout = '20s'"); // rede de seguranca: um caso que travar nao pendura a rodada
  }, 60000);

  afterEach(async () => {
    for (const c of [A, B]) await c?.query("ROLLBACK").catch(() => {});
  });

  afterAll(async () => {
    for (const c of [A, B]) await c?.query("ROLLBACK").catch(() => {});
    try {
      if (dono) await cena.limpa(dono);
    } finally {
      for (const c of [A, B, dono]) await c?.end().catch(() => {});
    }
  }, 120000);

  const pedidoDe = async (id: string): Promise<any> => (await dono.query(`SELECT status, motivo_decisao, decidido_por FROM public.mural_pedidos_troca WHERE id = $1`, [id])).rows[0];
  const cardDe = async (id: string): Promise<any> => (await dono.query(`SELECT subcolecao, semana FROM public.modelos WHERE id = $1`, [id])).rows[0];
  const nPendentes = async (card: string): Promise<number> => (await dono.query(`SELECT count(*)::int AS n FROM public.mural_pedidos_troca WHERE modelo_id = $1 AND status = 'pendente'`, [card])).rows[0].n;
  /** Cria o card e o pedido (autocommit, como `ed`) e devolve os dois ids. */
  const comPedido = async (): Promise<{ card: string; id: string }> => {
    const card = await cena.criaCard(dono);
    await entra(A, cena.u.ed);
    const id = sucessoDe(await dispara(A, SQL.pedir, cena.args(card)));
    expect(id).toBeTruthy();
    return { card, id };
  };

  it("a) pedir x pedir (mesmo card): o 2o ESPERA a linha do card e recebe mural_troca_pendente_existe; existe 1 pedido pendente so", async () => {
    const card = await cena.criaCard(dono);
    await entra(A, cena.u.ed);
    await entra(B, cena.u.ed2);
    await A.query("BEGIN");
    const id = sucessoDe(await dispara(A, SQL.pedir, cena.args(card))); // A pede e segura o card (sem COMMIT)
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.pedir, cena.args(card));
    expect(await esperaBloqueio(dono, pidB), "o 2o pedir tem de ESPERAR o 1o").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }).toEqual({ code: "P0001", msg: "mural_troca_pendente_existe" });
    await B.query("ROLLBACK");
    expect(await nPendentes(card)).toBe(1);
    expect((await pedidoDe(id)).status).toBe("pendente");
  });

  it("b1) aprovar x UPDATE do card: o UPDATE ESPERA, conclui depois; o pedido fica aprovado (o gatilho do pedido velho nao toca decidido)", async () => {
    const { card, id } = await comPedido();
    await entra(A, cena.u.ap);
    await entra(B, cena.u.ed2);
    await A.query("BEGIN");
    expect(sucessoDe(await dispara(A, SQL.decidir, [id, true, null]))).toMatchObject({ status: "aprovado" }); // A segura card e pedido (sem COMMIT)
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, `UPDATE public.modelos SET semana = '3' WHERE id = $1`, [card]);
    expect(await esperaBloqueio(dono, pidB), "o UPDATE direto do card tem de ESPERAR a aprovacao").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect(rB.ok).toBe(true);
    await B.query("COMMIT");
    expect((await pedidoDe(id)).status).toBe("aprovado");
    expect(await cardDe(card)).toEqual({ subcolecao: "B", semana: "3" });
    expect(await nPendentes(card)).toBe(0);
  });

  it("b2) UPDATE do card x aprovar: o gatilho cancela o pedido; a aprovacao ESPERA o card e recebe mural_troca_ja_decidida; o card fica como o UPDATE o deixou", async () => {
    const { card, id } = await comPedido();
    await entra(A, cena.u.ap);
    await entra(B, cena.u.ed2);
    await B.query("BEGIN");
    expect((await dispara(B, `UPDATE public.modelos SET semana = '3' WHERE id = $1`, [card])).ok).toBe(true); // B segura o card e o pedido (cancelado pelo gatilho; sem COMMIT)
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.decidir, [id, true, null]);
    expect(await esperaBloqueio(dono, pidA), "a aprovacao tem de ESPERAR o card").toBe(true);
    await B.query("COMMIT");
    const rA = await pA;
    semDeadlock(rA);
    expect({ code: erroDe(rA).code, msg: erroDe(rA).msg }).toEqual({ code: "P0001", msg: "mural_troca_ja_decidida" });
    await A.query("ROLLBACK");
    expect(await pedidoDe(id)).toMatchObject({ status: "cancelado", motivo_decisao: "o card mudou por outro caminho" });
    expect(await cardDe(card)).toEqual({ subcolecao: "A", semana: "3" }); // a aprovacao NAO mexeu no card
    expect(await nPendentes(card)).toBe(0);
  });

  it("c) cancelar x UPDATE do card: o UPDATE ESPERA o pedido (no gatilho) e conclui sem toca-lo; cancelar nao trava o card (sem ciclo)", async () => {
    const { card, id } = await comPedido();
    await entra(A, cena.u.ed); // o autor
    await entra(B, cena.u.ed2);
    await A.query("BEGIN");
    expect((await dispara(A, SQL.cancelar, [id])).ok).toBe(true); // A segura SO o pedido (sem COMMIT)
    // o card esta livre: o dono o pega NOWAIT (prova que cancelar nao o travou)
    await dono.query("BEGIN");
    await dono.query(`SELECT id FROM public.modelos WHERE id = $1 FOR UPDATE NOWAIT`, [card]);
    await dono.query("ROLLBACK");
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, `UPDATE public.modelos SET semana = '3' WHERE id = $1`, [card]);
    expect(await esperaBloqueio(dono, pidB), "o UPDATE do card tem de ESPERAR o pedido no gatilho").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect(rB.ok).toBe(true);
    await B.query("COMMIT");
    expect(await pedidoDe(id)).toMatchObject({ status: "cancelado", motivo_decisao: null, decidido_por: cena.u.ed });
    expect(await cardDe(card)).toEqual({ subcolecao: "A", semana: "3" });
  });

  it("d) Salvar do Plan. Tecido (colecoes FOR UPDATE) x aprovar: a aprovacao ESPERA a colecao ANTES de segurar o card e conclui; sem deadlock", async () => {
    const { card, id } = await comPedido();
    await entra(A, cena.u.ap);
    await entra(B, cena.u.ed2);
    await B.query("BEGIN");
    await B.query(`SELECT id FROM public.colecoes WHERE id = $1 FOR UPDATE`, [cena.colecao]); // o Salvar do Plan. Tecido segura a colecao
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.decidir, [id, true, null]);
    expect(await esperaBloqueio(dono, pidA), "a aprovacao tem de ESPERAR a colecao de destino").toBe(true);
    // a aprovacao ainda nao segurou o card: o dono o pega NOWAIT (prova que a ordem e colecao ANTES do card)
    await dono.query("BEGIN");
    await dono.query(`SELECT id FROM public.modelos WHERE id = $1 FOR UPDATE NOWAIT`, [card]);
    await dono.query("ROLLBACK");
    await B.query("COMMIT");
    const rA = await pA;
    semDeadlock(rA);
    expect(sucessoDe(rA)).toMatchObject({ status: "aprovado" });
    await A.query("COMMIT");
    expect((await pedidoDe(id)).status).toBe("aprovado");
    expect(await cardDe(card)).toEqual({ subcolecao: "B", semana: "2" });
  });

  it("e) Salvar do Plan. Tecido (colecoes FOR UPDATE) x pedir: o pedido ESPERA a colecao ANTES de segurar o card e conclui; sem deadlock", async () => {
    const card = await cena.criaCard(dono);
    await entra(A, cena.u.ed);
    await entra(B, cena.u.ed2);
    await B.query("BEGIN");
    await B.query(`SELECT id FROM public.colecoes WHERE id = $1 FOR UPDATE`, [cena.colecao]);
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.pedir, cena.args(card));
    expect(await esperaBloqueio(dono, pidA), "o pedir tem de ESPERAR a colecao de destino").toBe(true);
    await dono.query("BEGIN");
    await dono.query(`SELECT id FROM public.modelos WHERE id = $1 FOR UPDATE NOWAIT`, [card]);
    await dono.query("ROLLBACK");
    await B.query("COMMIT");
    const rA = await pA;
    semDeadlock(rA);
    const id = sucessoDe(rA);
    await A.query("COMMIT");
    expect((await pedidoDe(id)).status).toBe("pendente");
    expect(await nPendentes(card)).toBe(1);
  });

  /** O card esta livre agora? (FOR UPDATE NOWAIT numa txn do dono, sempre desfeita): prova QUEM esta segurando o card. */
  const cardLivre = async (card: string): Promise<boolean> => {
    await dono.query("BEGIN");
    const r = await dispara(dono, `SELECT id FROM public.modelos WHERE id = $1 FOR UPDATE NOWAIT`, [card]);
    await dono.query("ROLLBACK");
    return r.ok;
  };

  it("f) pedir (outra colecao) x renomear a subcolecao de ORIGEM no OTB: o pedir ESPERA a subcolecao ANTES de segurar o card; o renomear nao da deadlock e o pedido sai com o nome novo", async () => {
    const card = await cena.criaCard(dono);
    await sai(B); // o Salvar do OTB roda sem o papel do usuario; os casos anteriores deixaram o SET ROLE na sessao
    await entra(A, cena.u.ed);
    try {
      await B.query("BEGIN");
      await B.query(`SELECT id FROM public.colecao_subcolecoes WHERE id = $1 FOR UPDATE`, [cena.subA]); // 1o passo do renomear: a linha da subcolecao
      const pidA = await pidDe(A);
      await A.query("BEGIN");
      const pA = dispara(A, SQL.pedir, cena.args2(card));
      expect(await esperaBloqueio(dono, pidA), "o pedir tem de ESPERAR a subcolecao de origem").toBe(true);
      expect(await cardLivre(card), "o pedir NAO pode segurar o card enquanto espera a subcolecao (e o ciclo do I-1)").toBe(true);
      // 2o passo do renomear: o UPDATE do nome; o gatilho fn_sync_modelo_subcolecao vai ao card (livre). No desenho antigo o card era do pedir: deadlock aqui.
      const rB = await dispara(B, `UPDATE public.colecao_subcolecoes SET nome = 'A2' WHERE id = $1`, [cena.subA]);
      semDeadlock(rB);
      expect(rB.ok).toBe(true);
      await B.query("COMMIT");
      const rA = await pA;
      semDeadlock(rA);
      const id = sucessoDe(rA);
      await A.query("COMMIT");
      expect((await dono.query(`SELECT status, de_subcolecao_id, de_subcolecao_nome, para_colecao_id FROM public.mural_pedidos_troca WHERE id = $1`, [id])).rows[0]).toEqual({
        status: "pendente",
        de_subcolecao_id: cena.subA,
        de_subcolecao_nome: "A2",
        para_colecao_id: cena.colecao2,
      });
      expect(await nPendentes(card)).toBe(1);
    } finally {
      for (const c of [A, B]) await c.query("ROLLBACK").catch(() => {});
      await dono.query(`UPDATE public.colecao_subcolecoes SET nome = 'A' WHERE id = $1`, [cena.subA]); // os outros casos esperam a subcolecao chamada A
    }
  });

  it("g) a ORDEM: o pedir que espera o card JA segura a subcolecao de origem (FOR UPDATE NOWAIT nela = 55P03) e conclui quando o card e solto", async () => {
    const card = await cena.criaCard(dono);
    await sai(B);
    await entra(A, cena.u.ed);
    await B.query("BEGIN");
    await B.query(`SELECT id FROM public.modelos WHERE id = $1 FOR UPDATE`, [card]); // outro caminho segura o card
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.pedir, cena.args2(card));
    expect(await esperaBloqueio(dono, pidA), "o pedir tem de ESPERAR o card").toBe(true);
    // o que o renomear/apagar do OTB faz primeiro (FOR UPDATE na subcolecao) nao passa: o pedir ja a tem (KEY SHARE) antes de pedir o card
    await dono.query("BEGIN");
    const trava = await dispara(dono, `SELECT id FROM public.colecao_subcolecoes WHERE id = $1 FOR UPDATE NOWAIT`, [cena.subA]);
    await dono.query("ROLLBACK");
    expect(erroDe(trava).code, "a subcolecao de origem tem de estar travada pelo pedir enquanto ele espera o card").toBe("55P03");
    await B.query("ROLLBACK");
    const rA = await pA;
    semDeadlock(rA);
    const id = sucessoDe(rA);
    await A.query("COMMIT");
    expect((await pedidoDe(id)).status).toBe("pendente");
    expect(await nPendentes(card)).toBe(1);
  });

  it("h) pedir x APAGAR a subcolecao de origem: o pedir espera, o apagar da COMMIT e o pedido sai sem id de subcolecao (texto guardado), nunca 23503 nem 40P01", async () => {
    const subC = await cena.criaSub(dono, "C");
    const card = await cena.criaCard(dono, "C");
    await sai(B);
    await entra(A, cena.u.ed);
    await B.query("BEGIN");
    await B.query(`DELETE FROM public.colecao_subcolecoes WHERE id = $1`, [subC]); // o Salvar do OTB apaga a subcolecao (sem COMMIT)
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.pedir, cena.args2(card));
    expect(await esperaBloqueio(dono, pidA), "o pedir tem de ESPERAR a subcolecao de origem").toBe(true);
    expect(await cardLivre(card), "o pedir NAO pode segurar o card enquanto espera a subcolecao").toBe(true);
    await B.query("COMMIT");
    const rA = await pA;
    semDeadlock(rA);
    const id = sucessoDe(rA); // no desenho antigo: 23503 (FK da subcolecao apagada no INSERT)
    await A.query("COMMIT");
    expect((await dono.query(`SELECT status, de_subcolecao_id, de_subcolecao_nome FROM public.mural_pedidos_troca WHERE id = $1`, [id])).rows[0]).toEqual({
      status: "pendente",
      de_subcolecao_id: null,
      de_subcolecao_nome: "C",
    });
  });

  it("i) o card muda de subcolecao ENQUANTO o pedir espera o card: mural_troca_card_mudou (nao trava outra subcolecao com o card nas maos); nada e gravado", async () => {
    const card = await cena.criaCard(dono);
    await sai(B);
    await entra(A, cena.u.ed);
    await B.query("BEGIN");
    await B.query(`UPDATE public.modelos SET subcolecao = 'B' WHERE id = $1`, [card]); // o Sheet do card muda a subcolecao (sem COMMIT)
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.pedir, cena.args2(card)); // leu o card ainda em A (sem trava), segurou a subcolecao A e espera o card
    expect(await esperaBloqueio(dono, pidA), "o pedir tem de ESPERAR o card").toBe(true);
    await B.query("COMMIT");
    const rA = await pA;
    semDeadlock(rA);
    expect({ code: erroDe(rA).code, msg: erroDe(rA).msg }).toEqual({ code: "P0001", msg: "mural_troca_card_mudou" });
    await A.query("ROLLBACK");
    expect(await nPendentes(card)).toBe(0);
    expect(await cardDe(card)).toEqual({ subcolecao: "B", semana: "1" });
  });

  it("j) aprovar x o Salvar do OTB que APAGA a subcolecao de origem e depois grava o card: a aprovacao ESPERA a subcolecao com o card livre; sem 40P01; termina mural_troca_ja_decidida", async () => {
    const subC = await cena.criaSub(dono, "C");
    const card = await cena.criaCard(dono, "C");
    await entra(A, cena.u.ed);
    const id = sucessoDe(await dispara(A, SQL.pedir, cena.args2(card))); // pedido pendente, de_subcolecao_id = subC (autocommit)
    expect((await dono.query(`SELECT de_subcolecao_id FROM public.mural_pedidos_troca WHERE id = $1`, [id])).rows[0].de_subcolecao_id).toBe(subC);
    await sai(B);
    await entra(A, cena.u.ap);
    await B.query("BEGIN");
    await B.query(`DELETE FROM public.colecao_subcolecoes WHERE id = $1`, [subC]); // o Salvar apaga a subcolecao: ON DELETE SET NULL toma a linha do pedido (sem COMMIT)
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.decidir, [id, true, null]);
    expect(await esperaBloqueio(dono, pidA), "a aprovacao tem de ESPERAR a subcolecao de origem").toBe(true);
    expect(await cardLivre(card), "a aprovacao NAO pode segurar o card enquanto espera a subcolecao (senao: card -> pedido contra pedido -> card)").toBe(true);
    // o mesmo Salvar grava o card em seguida (as atribuicoes): o gatilho do pedido velho cancela o pedido. No desenho antigo: deadlock aqui.
    const rB = await dispara(B, `UPDATE public.modelos SET subcolecao = NULL WHERE id = $1`, [card]);
    semDeadlock(rB);
    expect(rB.ok).toBe(true);
    await B.query("COMMIT");
    const rA = await pA;
    semDeadlock(rA);
    expect({ code: erroDe(rA).code, msg: erroDe(rA).msg }).toEqual({ code: "P0001", msg: "mural_troca_ja_decidida" });
    await A.query("ROLLBACK");
    expect(await pedidoDe(id)).toMatchObject({ status: "cancelado", motivo_decisao: "o card mudou por outro caminho" });
    expect(await cardDe(card)).toEqual({ subcolecao: null, semana: "1" });
  });
});
