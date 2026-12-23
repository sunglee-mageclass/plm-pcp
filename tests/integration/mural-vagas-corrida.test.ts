// MURAL (Parte 2, Tarefa 8) — CORRIDA REAL (2 ou 3 conexoes, COMMIT de verdade) das vagas do Mural. Mesmo molde do lacrado-corrida.test.ts: cada caso prova QUEM ESPERA QUEM e com que erro termina; a ordem decide
// pela trava de linha (`colecoes FOR UPDATE` quando ha vaga do plano, `colecoes FOR KEY SHARE` quando nao ha, `mural_vagas FOR UPDATE`, a vaga do plano FOR UPDATE) e nada disso aparece num teste de uma conexao so.
//
//   a) virar x virar (mesma vaga):  A vira o card (sem COMMIT); B tenta virar a MESMA vaga e ESPERA; A da COMMIT; B recebe P0002 nao_encontrado: mural_vaga; existe 1 card so e a vaga sumiu.
//   b) virar x excluir:             A vira (sem COMMIT); B (o autor) exclui e ESPERA; A da COMMIT; B recebe P0002 (a vaga ja foi levada). Inverso: B exclui (sem COMMIT); A vira e ESPERA; B da COMMIT;
//                                   A recebe P0002 e NAO nasce card.
//   c) 2 vagas x a MESMA vaga do plano: A ocupa a vaga do plano (sem COMMIT); B tenta ocupar a mesma com OUTRA vaga do Mural e ESPERA; A da COMMIT; B recebe P0001 mural_plano_vaga_indisponivel;
//                                   a vaga de B continua viva; existe 1 card so e a vaga do plano aponta para ele.
//   d) Salvar do Plan. Tecido x virar: B segura `colecoes FOR UPDATE` (como o Salvar do Plan. Tecido); A tenta virar e ESPERA ANTES de segurar qualquer coisa; B da COMMIT; A conclui o card. Sem deadlock.
//   e) concluir x concluir (Repeticao): A conclui (sem COMMIT); B conclui a MESMA vaga e ESPERA; A da COMMIT; B recebe P0002; a vaga sumiu.
//   f) clique duplo com vaga do plano, DETERMINISTICO (o ciclo da revisao): B segura a colecao (KEY SHARE de `mural_criar_vaga`, txn aberta); A vira a vaga com a vaga do plano e ESPERA (a 1a trava e `colecoes FOR UPDATE`,
//      o modo do Salvar do Plan. Tecido, e A ainda nao segurou NADA); B vira a MESMA vaga com a MESMA vaga do plano (a trava sobe de KEY SHARE para FOR UPDATE sem esperar: so ele a segura); B da COMMIT; A recebe P0002.
//      Com a trava antiga (colecoes FOR KEY SHARE primeiro) A segurava a vaga e a vaga do plano e esperava a KEY SHARE de B na derivacao do criar card, enquanto B esperava a vaga de A: 40P01.
//   Em NENHUM caso pode haver 40P01 (deadlock).
//
// ⚠️ ESTE TESTE EXIGE A MIGRATION 20261231940000_mural_vagas APLICADA DE VERDADE NA COPIA LOCAL (quem aplica e o coordenador, fora do teste, depois da revisao: o teste NUNCA aplica migration). Sem isso ele PULA
// SOZINHO, com o aviso `[mural-vagas-corrida] PULADO: ...` no console, e nao cria nada. So roda em 127.0.0.1:54422. Com `MURAL_TXN=1` (migration so dentro da txn de cada teste) as outras conexoes nao a enxergam e ele pula tambem.
// Os dados sao COMMITADOS na Loja Teste com a marca `MCORRIDA <codigo>` e apagados no `afterAll`, mesmo que um caso falhe (`Cena.limpa`); a Loja Teste so e mexida se faltar modulo (Criacao/OTB), e volta ao que era.
// O ENSAIO da cena e da limpeza (seeds + passos de DELETE) roda SEMPRE, dentro de uma txn revertida com a migration aplicada na txn: prova que o SQL da cena vale, sem commitar nada.
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { hasDb, ehBancoLocal, withTx, TENANT_TESTE } from "./db";
import { destinoDaCorrida, conecta, entra, sai, dispara, esperaBloqueio, pidDe, type Res } from "./lacrado-corrida-helpers";
import { aplicaMural, muralViva, concedeMural, chama, sucesso } from "./mural-helpers";

const T = TENANT_TESTE;
const SQL = {
  criar: `SELECT public.mural_criar_vaga($1::uuid, $2::uuid, $3::text, $4::text, $5::uuid, $6::text) AS r`,
  virar: `SELECT public.mural_vaga_virar_card($1::uuid, $2::uuid) AS r`,
  excluir: `SELECT public.mural_excluir_vaga($1::uuid) AS r`,
  concluir: `SELECT public.mural_vaga_concluir($1::uuid, $2::uuid) AS r`,
};

/** A corrida pode rodar? Destino certo + a migration aplicada DE VERDADE (commitada) na copia. Nunca cria nada. */
async function avaliaBancoMural(): Promise<{ ok: boolean; motivo: string }> {
  const d = destinoDaCorrida();
  if (!d.ok) return d;
  if (process.env.MURAL_TXN) return { ok: false, motivo: "MURAL_TXN esta ligado: a migration so existe dentro da txn de cada teste e as outras conexoes nao a enxergam" };
  let c: Client | null = null;
  try {
    c = await conecta();
    if (!(await muralViva(c, "940000"))) {
      return { ok: false, motivo: `falta aplicar de verdade na copia (${d.motivo}): 20261231940000_mural_vagas - quem aplica e o coordenador (fora do teste), depois da revisao; rode de novo` };
    }
    return { ok: true, motivo: `migration viva em ${d.motivo}` };
  } catch (e) {
    return { ok: false, motivo: `sem conexao com ${d.motivo}: ${(e as Error).message}` };
  } finally {
    await c?.end().catch(() => {});
  }
}

type Rastro = { users: string[]; colecoes: string[]; subs: string[]; artigos: string[]; cores: string[]; vts: string[]; vagas: string[]; modelos: string[] };

/** A cena dos casos: dados COMMITADOS (ou, no ensaio, dentro da txn) com a marca da rodada; tudo anotado NA HORA para a limpeza achar. */
class Cena {
  readonly marca = `MCORRIDA ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  readonly u = { ed: randomUUID(), ed2: randomUUID() };
  readonly r: Rastro = { users: [], colecoes: [], subs: [], artigos: [], cores: [], vts: [], vagas: [], modelos: [] };
  private modulosAntes: { tinha: boolean; valor: unknown } | null = null;
  colecao = "";
  sub = "";
  artigo = "";
  private seq = 0;

  private async id(c: Client, sql: string, p: unknown[], lista: keyof Rastro): Promise<string> {
    const id = (await c.query(sql, p as any[])).rows[0].id as string;
    this.r[lista].push(id);
    return id;
  }

  /** Modulos Criacao/OTB ligados na Loja Teste (o valor de antes volta no `limpa`), 2 usuarios COMUNS com as 2 paginas, a colecao (Poder de Venda) com 1 subcolecao e 1 tecido. `c` = conexao SEM JWT. */
  async prepara(c: Client): Promise<void> {
    const tc = (await c.query(`SELECT modules FROM public.tenant_config WHERE tenant_id = $1`, [T])).rows[0];
    if (!tc) throw new Error("a Loja Teste nao tem linha em tenant_config");
    const modulos = (tc.modules ?? {}) as Record<string, unknown>;
    if (modulos.criacao !== true || modulos.otb !== true) {
      this.modulosAntes = { tinha: tc.modules !== null, valor: tc.modules };
      await c.query(`UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{"criacao": true, "otb": true}'::jsonb WHERE tenant_id = $1`, [T]);
    }
    for (const [k, id] of Object.entries(this.u)) {
      await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [id, `${id}@mcorrida.teste`]);
      this.r.users.push(id);
      await c.query(`INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')`, [id, T, `${id}@mcorrida.teste`, `${this.marca} ${k}`]);
      await concedeMural(c, id, T, "editorCompleto"); // as chaves novas E as antigas do Mural (vale antes e depois da 992000)
      await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_plan_tecido', true, true)`, [id, T]);
    }
    this.colecao = await this.id(c, `INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, $2, 'poder_venda') RETURNING id`, [T, `${this.marca} colecao`], "colecoes");
    this.sub = await this.id(
      c,
      `INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem, semanas, datas_semanas, data_lancamento) VALUES ($1, $2, 'A', 0, '{1}', '{"1": "2027-02-18"}'::jsonb, '2027-02-01') RETURNING id`,
      [T, this.colecao],
      "subs",
    );
    this.artigo = await this.id(c, `INSERT INTO public.artigos (tenant_id, nome, unidade_medida, preco) VALUES ($1, $2, 'metro', 10) RETURNING id`, [T, `${this.marca} tecido`], "artigos");
  }

  /** Uma vaga do Mural criada direto na tabela (a corrida e sobre as travas das RPCs de virar/excluir/concluir, nao sobre o criar). `autor` = quem a criou. */
  async criaVaga(c: Client, grupo: "novidade" | "repeticao", autor: string): Promise<{ id: string; nome: string }> {
    const nome = `${this.marca} vaga ${++this.seq}`;
    const id = await this.id(
      c,
      `INSERT INTO public.mural_vagas (tenant_id, colecao_id, subcolecao_id, semana, grupo, artigo_id, nome_provisorio, criado_por, criado_por_nome) VALUES ($1, $2, $3, '1', $4, $5, $6, $7, 'Corrida') RETURNING id`,
      [T, this.colecao, this.sub, grupo, this.artigo, nome, autor],
      "vagas",
    );
    return { id, nome };
  }

  /**
   * Uma vaga SIMPLES do Plan. Tecido (Tecido 1 = o tecido da cena, 1 cor com 20 pecas): a que as vagas do Mural podem ocupar. Devolve o id da vaga do plano.
   * Pode ser chamada mais de uma vez na rodada: o plano da colecao e unico (uq_plan_tecido_colecao), entao reusa plano, subcolecao e linha e so acrescenta a vaga (slot_index seguinte).
   */
  async criaVagaPlano(c: Client): Promise<string> {
    const plano =
      (await c.query(`SELECT id FROM public.plan_tecido WHERE colecao_id = $1`, [this.colecao])).rows[0]?.id ??
      (await c.query(`INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id`, [T, this.colecao])).rows[0].id;
    const ps =
      (await c.query(`SELECT id FROM public.plan_tecido_subcolecoes WHERE plan_id = $1 AND subcolecao_id = $2`, [plano, this.sub])).rows[0]?.id ??
      (await c.query(`INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, subcolecao_id, ordem) VALUES ($1, $2, $3, 0) RETURNING id`, [T, plano, this.sub])).rows[0].id;
    const ln =
      (await c.query(`SELECT id FROM public.plan_tecido_linhas WHERE sub_id = $1 ORDER BY ordem LIMIT 1`, [ps])).rows[0]?.id ??
      (await c.query(`INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 0) RETURNING id`, [T, ps])).rows[0].id;
    const indice = (await c.query(`SELECT coalesce(max(slot_index) + 1, 0)::int AS i FROM public.plan_tecido_slots WHERE linha_ref_id = $1`, [ln])).rows[0].i as number;
    const slot = (await c.query(`INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome) VALUES ($1, $2, $3, $4) RETURNING id`, [T, ln, indice, `${this.marca} vaga plano ${indice}`])).rows[0].id;
    const mat = (await c.query(`INSERT INTO public.plan_tecido_materiais (tenant_id, slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem) VALUES ($1, $2, $3, 'tecido', 1, 1.2, 5, 0) RETURNING id`, [T, slot, this.artigo])).rows[0].id;
    const cor = await this.id(c, `INSERT INTO public.cores (tenant_id, nome) VALUES ($1, $2) RETURNING id`, [T, `${this.marca} cor ${indice}`], "cores");
    const vt = await this.id(c, `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, nome_variante, cor_id) VALUES ($1, $2, $3, $4) RETURNING id`, [T, this.artigo, `v${indice}`, cor], "vts");
    await c.query(`INSERT INTO public.plan_tecido_variantes (tenant_id, material_id, variante_tecido_id, ordem, multiplicador, grade_total) VALUES ($1, $2, $3, 1, 1, 20)`, [T, mat, vt]);
    return slot;
  }

  /**
   * Um card interno versao 2 da colecao LIGADO AO LUGAR das vagas desta cena (o que o Duplicar do card faz): filho de um card base (modelo_base_id), na semana '1' e na subcolecao 'A' das vagas de `criaVaga`.
   * Tem de ser criado DEPOIS da vaga (`created_at >= criado_em`), senao o concluir o recusa (`mural_vaga_invalida: card`).
   */
  async criaCardV2(c: Client): Promise<string> {
    const base = await this.id(c, `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao) VALUES ($1, $2, 'interno', $3, 1) RETURNING id`, [T, `${this.marca} card base`, this.colecao], "modelos");
    return this.id(
      c,
      `INSERT INTO public.modelos (tenant_id, nome, origem, colecao_id, versao, modelo_base_id, semana, subcolecao) VALUES ($1, $2, 'interno', $3, 2, $4, '1', 'A') RETURNING id`,
      [T, `${this.marca} card v2`, this.colecao, base],
      "modelos",
    );
  }

  /** Ids dos cards que as RPCs criaram (por colecao): anotados ANTES da limpeza apaga-los, para achar a auditoria deles. */
  async registraDerivados(c: Client): Promise<void> {
    if (this.r.colecoes.length === 0) return;
    for (const x of (await c.query(`SELECT id FROM public.modelos WHERE colecao_id = ANY($1::uuid[])`, [this.r.colecoes])).rows) if (!this.r.modelos.includes(x.id)) this.r.modelos.push(x.id);
  }

  /** Os passos da limpeza, em ordem (respeita as FKs). Publico so para o ensaio dentro de uma txn revertida executa-los com savepoint. */
  passosDeLimpeza(): { nome: string; sql: string; p: unknown[] }[] {
    const r = this.r;
    const passos: { nome: string; sql: string; p: unknown[] }[] = [];
    const add = (nome: string, sql: string, p: unknown[] = []) => passos.push({ nome, sql, p });
    add("vagas do Mural", `DELETE FROM public.mural_vagas WHERE colecao_id = ANY($1::uuid[]) OR nome_provisorio LIKE $2`, [r.colecoes, `${this.marca}%`]);
    add("plano (a cascata leva subcolecoes, linhas, vagas, tecidos e cores)", `DELETE FROM public.plan_tecido WHERE colecao_id = ANY($1::uuid[])`, [r.colecoes]);
    add("cards", `DELETE FROM public.modelos WHERE colecao_id = ANY($1::uuid[]) OR id = ANY($2::uuid[]) OR nome LIKE $3`, [r.colecoes, r.modelos, `${this.marca}%`]);
    add("filas do custo", `DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [r.modelos]);
    add("filas do kanban", `DELETE FROM public.kanban_recalculo_fila WHERE modelo_id = ANY($1::uuid[])`, [r.modelos]);
    add("colecoes (a cascata leva as subcolecoes)", `DELETE FROM public.colecoes WHERE id = ANY($1::uuid[])`, [r.colecoes]);
    add("variantes de tecido", `DELETE FROM public.variantes_tecido WHERE id = ANY($1::uuid[]) OR artigo_id = ANY($2::uuid[])`, [r.vts, r.artigos]);
    add("artigos", `DELETE FROM public.artigos WHERE id = ANY($1::uuid[])`, [r.artigos]);
    add("cores", `DELETE FROM public.cores WHERE id = ANY($1::uuid[])`, [r.cores]);
    add("permissoes", `DELETE FROM public.user_permissions WHERE user_id = ANY($1::uuid[])`, [r.users]);
    add("users", `DELETE FROM public.users WHERE id = ANY($1::uuid[])`, [r.users]);
    add("auth.users", `DELETE FROM auth.users WHERE id = ANY($1::uuid[])`, [r.users]);
    if (this.modulosAntes) {
      add("tenant_config", `UPDATE public.tenant_config SET modules = $2::jsonb WHERE tenant_id = $1`, [T, this.modulosAntes.valor === null ? null : JSON.stringify(this.modulosAntes.valor)]);
    }
    // por ultimo: a propria limpeza e a Salvar das RPCs tambem deixam linhas na auditoria
    add(
      "auditoria",
      `DELETE FROM public.audit_log WHERE tenant_id = $1 AND (user_id = ANY($2::uuid[]) OR registro_id = ANY($3::uuid[]) OR coalesce(descricao, '') LIKE $4 OR dados::text LIKE $4)`,
      [T, r.users, [...r.vagas, ...r.modelos, ...r.colecoes, ...r.subs, ...r.artigos, ...r.cores, ...r.vts, ...r.users], `%${this.marca}%`],
    );
    return passos;
  }

  /** Apaga TUDO que a rodada criou (sem JWT). Passo que falha nao impede os outros; o que sobrar vem no erro final. */
  async limpa(c: Client): Promise<void> {
    const falhas: string[] = [];
    await sai(c).catch(() => {});
    await this.registraDerivados(c).catch((e) => falhas.push(`derivados: ${(e as Error).message}`));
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
describe.skipIf(!(hasDb && ehBancoLocal()))("Mural - corrida: ensaio da cena e da limpeza (txn revertida, nada commitado)", () => {
  it("a cena vale para as RPCs (virar sem e com vaga do plano, concluir) e a limpeza apaga TUDO da marca", async () => {
    await withTx(async (c) => {
      await aplicaMural(c, "940000");
      const cena = new Cena();
      await cena.prepara(c);
      const slot = await cena.criaVagaPlano(c);
      const v1 = await cena.criaVaga(c, "novidade", cena.u.ed);
      const v2 = await cena.criaVaga(c, "novidade", cena.u.ed2);
      const v3 = await cena.criaVaga(c, "repeticao", cena.u.ed);
      const v4 = await cena.criaVaga(c, "novidade", cena.u.ed);
      const v2card = await cena.criaCardV2(c);
      // o plano reconhece a vaga
      expect(sucesso<any[]>(await chama(c, cena.u.ed, `SELECT public.mural_vagas_plano($1::uuid, $2::uuid) AS j`, [cena.colecao, cena.artigo], false)).map((x) => x.slot_id)).toEqual([slot]);
      // as 3 RPCs funcionam sobre a cena
      expect(sucesso<string>(await chama(c, cena.u.ed, SQL.virar, [v1.id, slot]))).toBeTruthy();
      expect((await chama(c, cena.u.ed2, SQL.excluir, [v2.id])).ok).toBe(true);
      expect((await chama(c, cena.u.ed, SQL.concluir, [v3.id, v2card])).ok).toBe(true);
      expect(sucesso<string>(await chama(c, cena.u.ed, SQL.virar, [v4.id, null]))).toBeTruthy();
      // o caso f): a mesma pessoa cria uma vaga e, na MESMA txn, vira outra com a 2a vaga do plano (criaVagaPlano reusa plano/linha na 2a chamada)
      const slot2 = await cena.criaVagaPlano(c);
      expect(slot2).not.toBe(slot);
      const v5 = await cena.criaVaga(c, "novidade", cena.u.ed);
      const nova = sucesso<string>(await chama(c, cena.u.ed2, SQL.criar, [cena.colecao, cena.sub, "1", "novidade", cena.artigo, null]));
      expect(sucesso<string>(await chama(c, cena.u.ed2, SQL.virar, [v5.id, slot2]))).toBeTruthy();
      expect((await c.query(`SELECT 1 FROM public.mural_vagas WHERE id = $1`, [nova])).rowCount).toBe(1);
      expect((await c.query(`SELECT modelo_id FROM public.plan_tecido_slots WHERE id = $1`, [slot2])).rows[0].modelo_id).toBeTruthy();
      // a limpeza (um savepoint por passo: o erro de um nao aborta a txn) deixa NADA da marca
      await cena.registraDerivados(c);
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
      const marca = `${cena.marca}%`;
      expect(await resto(`SELECT 1 FROM public.mural_vagas WHERE colecao_id = ANY($1::uuid[])`, [cena.r.colecoes])).toBe(0);
      expect(await resto(`SELECT 1 FROM public.modelos WHERE nome LIKE $1 OR colecao_id = ANY($2::uuid[])`, [marca, cena.r.colecoes])).toBe(0);
      expect(await resto(`SELECT 1 FROM public.colecoes WHERE id = ANY($1::uuid[])`, [cena.r.colecoes])).toBe(0);
      expect(await resto(`SELECT 1 FROM public.artigos WHERE id = ANY($1::uuid[])`, [cena.r.artigos])).toBe(0);
      expect(await resto(`SELECT 1 FROM public.users WHERE id = ANY($1::uuid[])`, [cena.r.users])).toBe(0);
      expect(await resto(`SELECT 1 FROM public.audit_log WHERE tenant_id = $1 AND (dados::text LIKE $2 OR descricao LIKE $2 OR user_id = ANY($3::uuid[]))`, [T, `%${cena.marca}%`, cena.r.users])).toBe(0);
    });
  });
});

// ───────────────────────────────────────────── CORRIDA REAL (so com a migration aplicada na copia) ─────────────────────────────────────────────
const banco = await avaliaBancoMural();
if (!banco.ok) console.warn(`[mural-vagas-corrida] PULADO: ${banco.motivo}`);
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

descreve(`Mural - corrida REAL (2 conexoes, COMMIT de verdade; migration aplicada na copia)${banco.ok ? "" : ` - PULADO: ${banco.motivo}`}`, () => {
  const cena = new Cena();
  let dono: Client; // SEM JWT (como o psql): prepara, le o resultado e observa quem esta esperando
  let A: Client; // o editor `ed` (usuario comum, papel authenticated)
  let B: Client; // o editor `ed2`

  beforeAll(async () => {
    dono = await conecta();
    await cena.prepara(dono);
    A = await conecta();
    B = await conecta();
    for (const c of [A, B]) await c.query("SET lock_timeout = '20s'"); // rede de seguranca: um caso que travar nao pendura a rodada
    await entra(A, cena.u.ed);
    await entra(B, cena.u.ed2);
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

  const nVagas = async (id: string): Promise<number> => (await dono.query(`SELECT count(*)::int AS n FROM public.mural_vagas WHERE id = $1`, [id])).rows[0].n;
  const nCards = async (nome: string): Promise<number> => (await dono.query(`SELECT count(*)::int AS n FROM public.modelos WHERE nome = $1 AND colecao_id = $2`, [nome, cena.colecao])).rows[0].n;

  it("a) virar x virar na MESMA vaga: o 2o ESPERA e recebe P0002; existe 1 card so e a vaga sumiu", async () => {
    const v = await cena.criaVaga(dono, "novidade", cena.u.ed);
    await A.query("BEGIN");
    const card = sucessoDe(await dispara(A, SQL.virar, [v.id, null])); // A vira e segura as travas (sem COMMIT)
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.virar, [v.id, null]);
    expect(await esperaBloqueio(dono, pidB), "o 2o virar tem de ESPERAR o 1o").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    const e = erroDe(rB);
    expect({ code: e.code, msg: e.msg }).toEqual({ code: "P0002", msg: "nao_encontrado: mural_vaga" });
    await B.query("ROLLBACK");
    expect(card).toBeTruthy();
    expect(await nCards(v.nome)).toBe(1);
    expect(await nVagas(v.id)).toBe(0);
  });

  it("b) virar x excluir: o excluir ESPERA e recebe P0002; no inverso, o virar ESPERA, recebe P0002 e NAO nasce card", async () => {
    // A vira (sem COMMIT); B (autor) exclui e espera
    const v1 = await cena.criaVaga(dono, "novidade", cena.u.ed2);
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.virar, [v1.id, null]));
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.excluir, [v1.id]);
    expect(await esperaBloqueio(dono, pidB), "o excluir tem de ESPERAR o virar").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }).toEqual({ code: "P0002", msg: "nao_encontrado: mural_vaga" });
    await B.query("ROLLBACK");
    expect(await nCards(v1.nome)).toBe(1);
    expect(await nVagas(v1.id)).toBe(0);
    // inverso: B exclui (sem COMMIT); A vira e espera
    const v2 = await cena.criaVaga(dono, "novidade", cena.u.ed2);
    await B.query("BEGIN");
    sucessoDe(await dispara(B, SQL.excluir, [v2.id]));
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.virar, [v2.id, null]);
    expect(await esperaBloqueio(dono, pidA), "o virar tem de ESPERAR o excluir").toBe(true);
    await B.query("COMMIT");
    const rA = await pA;
    semDeadlock(rA);
    expect({ code: erroDe(rA).code, msg: erroDe(rA).msg }).toEqual({ code: "P0002", msg: "nao_encontrado: mural_vaga" });
    await A.query("ROLLBACK");
    expect(await nCards(v2.nome)).toBe(0);
    expect(await nVagas(v2.id)).toBe(0);
  });

  it("c) 2 vagas do Mural x a MESMA vaga do plano: a 2a ESPERA e recebe mural_plano_vaga_indisponivel; a vaga dela segue viva; 1 card so", async () => {
    const slot = await cena.criaVagaPlano(dono);
    const v1 = await cena.criaVaga(dono, "novidade", cena.u.ed);
    const v2 = await cena.criaVaga(dono, "novidade", cena.u.ed2);
    await A.query("BEGIN");
    const card = sucessoDe(await dispara(A, SQL.virar, [v1.id, slot])); // A ocupa a vaga do plano (sem COMMIT)
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.virar, [v2.id, slot]);
    expect(await esperaBloqueio(dono, pidB), "o 2o ocupar a mesma vaga do plano tem de ESPERAR o 1o").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }).toEqual({ code: "P0001", msg: "mural_plano_vaga_indisponivel" });
    await B.query("ROLLBACK");
    expect(await nVagas(v2.id)).toBe(1);
    expect(await nVagas(v1.id)).toBe(0);
    expect((await dono.query(`SELECT modelo_id FROM public.plan_tecido_slots WHERE id = $1`, [slot])).rows[0].modelo_id).toBe(card);
    expect(await nCards(v1.nome)).toBe(1);
    expect(await nCards(v2.nome)).toBe(0);
  });

  it("d) Salvar do Plan. Tecido (colecoes FOR UPDATE) x virar: o virar ESPERA a colecao ANTES de segurar qualquer coisa e conclui; sem deadlock", async () => {
    const v = await cena.criaVaga(dono, "novidade", cena.u.ed);
    await B.query("BEGIN");
    await B.query(`SELECT id FROM public.colecoes WHERE id = $1 FOR UPDATE`, [cena.colecao]); // o Salvar do Plan. Tecido segura a colecao
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.virar, [v.id, null]);
    expect(await esperaBloqueio(dono, pidA), "o virar tem de ESPERAR a colecao").toBe(true);
    // o virar ainda nao segurou a vaga: o dono a vira FOR UPDATE sem esperar (prova que a ordem e colecao ANTES da vaga)
    await dono.query("BEGIN");
    await dono.query("SET LOCAL lock_timeout = '1s'");
    await dono.query(`SELECT id FROM public.mural_vagas WHERE id = $1 FOR UPDATE NOWAIT`, [v.id]);
    await dono.query("ROLLBACK");
    await B.query("COMMIT");
    const rA = await pA;
    semDeadlock(rA);
    expect(sucessoDe(rA)).toBeTruthy();
    await A.query("COMMIT");
    expect(await nCards(v.nome)).toBe(1);
    expect(await nVagas(v.id)).toBe(0);
  });

  it("e) concluir x concluir (Repeticao): o 2o ESPERA e recebe P0002; a vaga sumiu", async () => {
    const v = await cena.criaVaga(dono, "repeticao", cena.u.ed);
    const card = await cena.criaCardV2(dono); // DEPOIS da vaga: o card tem de ser mais novo que ela
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.concluir, [v.id, card]));
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.concluir, [v.id, card]);
    expect(await esperaBloqueio(dono, pidB), "o 2o concluir tem de ESPERAR o 1o").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }).toEqual({ code: "P0002", msg: "nao_encontrado: mural_vaga" });
    await B.query("ROLLBACK");
    expect(await nVagas(v.id)).toBe(0);
  });

  it("f) clique duplo COM vaga do plano e outra txn segurando a colecao: sem 40P01 (a 1a trava e colecoes FOR UPDATE); quem esperava recebe P0002 e existe 1 card so", async () => {
    const slot = await cena.criaVagaPlano(dono);
    const v = await cena.criaVaga(dono, "novidade", cena.u.ed);
    // B segura a colecao: criar uma vaga pega colecoes FOR KEY SHARE e a mantem ate o fim da txn (sem COMMIT)
    await B.query("BEGIN");
    const nova = sucessoDe(await dispara(B, SQL.criar, [cena.colecao, cena.sub, "1", "novidade", cena.artigo, null]));
    // A vira a vaga com a vaga do plano e ESPERA a colecao: com a trava nova ainda NAO segurou nada (antes ja segurava a vaga e a vaga do plano e esperava na derivacao)
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.virar, [v.id, slot]);
    expect(await esperaBloqueio(dono, pidA), "o virar com vaga do plano tem de ESPERAR a colecao").toBe(true);
    // B vira a MESMA vaga com a MESMA vaga do plano: antes disto era o ciclo (A espera a KEY SHARE de B; B espera a vaga de A = 40P01); agora B so sobe a trava e A segue esperando a colecao
    const rB = await dispara(B, SQL.virar, [v.id, slot]);
    await B.query(rB.ok ? "COMMIT" : "ROLLBACK");
    const rA = await pA;
    await A.query("ROLLBACK");
    semDeadlock(rB, rA);
    const card = sucessoDe(rB);
    expect({ code: erroDe(rA).code, msg: erroDe(rA).msg }).toEqual({ code: "P0002", msg: "nao_encontrado: mural_vaga" });
    expect(card).toBeTruthy();
    expect(await nCards(v.nome)).toBe(1);
    expect(await nVagas(v.id)).toBe(0);
    expect((await dono.query(`SELECT modelo_id FROM public.plan_tecido_slots WHERE id = $1`, [slot])).rows[0].modelo_id).toBe(card);
    expect(await nVagas(nova)).toBe(1); // a vaga que B criou na mesma txn foi commitada junto
  });
});
