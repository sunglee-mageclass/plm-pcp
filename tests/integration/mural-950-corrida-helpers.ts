/**
 * MURAL em Estilo & Engenharia (Parte 2, Tarefa 11) — material de apoio das 2 CORRIDAS REAIS (`mural-referencias-corrida` e `mural-aparencia-corrida`): 2 ou 3 conexoes, COMMIT de verdade,
 * na copia local, com a migration 20261231950000_mural_adesivos_referencias JA APLICADA DE VERDADE (quem aplica e o coordenador, depois da revisao: estes testes NUNCA aplicam migration fora de txn).
 *
 * Mesmo molde de `mural-vagas-corrida.test.ts` (`lacrado-corrida-helpers`):
 *   • so roda em 127.0.0.1:54422; `MURAL_TXN=1` (migration so dentro da txn de cada teste) ou migration nao viva = a parte real PULA, com aviso, e NAO cria nada;
 *   • todo dado criado leva a MARCA `MCORRIDA <codigo>` (a rodada e unica), na Loja Teste, e fica anotado NA HORA para a limpeza achar; `limpa()` apaga tudo, mesmo que um passo falhe (continua
 *     nos outros e, no fim, diz o que nao conseguiu apagar);
 *   • a Loja Teste so e mexida se faltar o modulo Criacao: o valor de antes volta no `limpa()`;
 *   • o ENSAIO da cena e da limpeza (os mesmos SQL, num savepoint por passo) roda SEMPRE dentro de uma txn revertida, com a migration aplicada na txn: prova que o SQL vale sem commitar nada.
 */
import { expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { TENANT_TESTE } from "./db";
import { destinoDaCorrida, conecta } from "./lacrado-corrida-helpers";
import { muralViva } from "./mural-helpers";

export const T = TENANT_TESTE;
export const PAGINAS = ["criacao_planejamento"];
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const SQL = {
  referencias: `SELECT public.mural_salvar_referencias($1::uuid, $2::uuid, $3::text[], $4::text[], $5::text[], $6::uuid[], $7::integer) AS r`,
  aparencia: `SELECT public.mural_salvar_aparencia($1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::text, $7::text, $8::integer) AS r`,
  limpar: `SELECT public.mural_limpar_aparencia($1::uuid, $2::uuid, $3::text, $4::integer) AS r`,
};

/** Os parametros do `mural_salvar_referencias` (so o que o caso quer dizer). */
export const refArgs = (colecao: string, sub: string | null, o: { ordem?: string[]; esc?: string[]; add?: string[]; rem?: string[]; rev: number }): unknown[] => [
  colecao, sub, o.ordem ?? [], o.esc ?? [], o.add ?? [], o.rem ?? [], o.rev,
];
/** Os parametros do `mural_salvar_aparencia`. */
export const aparArgs = (colecao: string, sub: string | null, alvo: "faixa" | "painel", o: { fundo?: string | null; titulo?: string | null; fonte?: string | null; tamanho?: string | null; rev: number }): unknown[] => [
  colecao, sub, alvo, o.fundo ?? null, o.titulo ?? null, o.fonte ?? null, o.tamanho ?? null, o.rev,
];

/** A corrida pode rodar? Destino certo + a 950000 viva DE VERDADE (commitada) na copia. Nunca cria nada. */
export async function avaliaBanco950(): Promise<{ ok: boolean; motivo: string }> {
  const d = destinoDaCorrida();
  if (!d.ok) return d;
  if (process.env.MURAL_TXN) return { ok: false, motivo: "MURAL_TXN esta ligado: a migration so existe dentro da txn de cada teste e as outras conexoes nao a enxergam" };
  let c: Client | null = null;
  try {
    c = await conecta();
    if (!(await muralViva(c, "950000"))) {
      return { ok: false, motivo: `falta aplicar de verdade na copia (${d.motivo}): 20261231950000_mural_adesivos_referencias - quem aplica e o coordenador (fora do teste), depois da revisao; rode de novo` };
    }
    return { ok: true, motivo: `migration viva em ${d.motivo}` };
  } catch (e) {
    return { ok: false, motivo: `sem conexao com ${d.motivo}: ${(e as Error).message}` };
  } finally {
    await c?.end().catch(() => {});
  }
}

type Rastro = { users: string[]; colecoes: string[]; subs: string[] };
export type Escopo = { colecao: string; subA: string; subB: string };

/** A cena dos casos: dados COMMITADOS (ou, no ensaio, dentro da txn) com a marca da rodada; tudo anotado NA HORA para a limpeza achar. */
export class Cena950 {
  readonly marca = `MCORRIDA ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  readonly u = { ed: randomUUID(), ed2: randomUUID() };
  readonly r: Rastro = { users: [], colecoes: [], subs: [] };
  private modulosAntes: { tinha: boolean; valor: unknown } | null = null;
  private seq = 0;

  /** Modulo Criacao ligado na Loja Teste (o valor de antes volta no `limpa`) e 2 usuarios COMUNS com a pagina do Planejamento. `c` = conexao SEM JWT. */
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
      for (const p of PAGINAS) await c.query(`INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)`, [id, T, p]);
    }
  }

  /** Uma colecao NOVA com 2 subcolecoes ('A' e 'B'): cada caso usa a sua (os casos nao dividem estado). */
  async criaEscopo(c: Client): Promise<Escopo> {
    const n = ++this.seq;
    const colecao = (await c.query(`INSERT INTO public.colecoes (tenant_id, nome, tipo) VALUES ($1, $2, 'poder_venda') RETURNING id`, [T, `${this.marca} colecao ${n}`])).rows[0].id as string;
    this.r.colecoes.push(colecao);
    const sub = async (nome: string, ordem: number): Promise<string> => {
      const id = (
        await c.query(
          `INSERT INTO public.colecao_subcolecoes (tenant_id, colecao_id, nome, ordem, semanas, datas_semanas, data_lancamento) VALUES ($1, $2, $3, $4, '{1}', '{"1": "2027-02-18"}'::jsonb, '2027-02-01') RETURNING id`,
          [T, colecao, nome, ordem],
        )
      ).rows[0].id as string;
      this.r.subs.push(id);
      return id;
    };
    return { colecao, subA: await sub("A", 0), subB: await sub("B", 1) };
  }

  /** O caminho de uma foto desta colecao (`<loja>/mural/<colecao>/...`), com a marca no nome para a limpeza e a auditoria acharem. */
  caminho(colecao: string, nome: string): string {
    return `${T}/mural/${colecao}/${this.marca.replace(/ /g, "-")}-${nome}.jpg`;
  }

  /** Os passos da limpeza, em ordem (respeita as FKs). Publico so para o ensaio executa-los com savepoint. */
  passosDeLimpeza(): { nome: string; sql: string; p: unknown[] }[] {
    const r = this.r;
    const passos: { nome: string; sql: string; p: unknown[] }[] = [];
    const add = (nome: string, sql: string, p: unknown[] = []) => passos.push({ nome, sql, p });
    for (const t of ["mural_adesivos", "mural_referencias", "mural_referencias_arranjo", "mural_aparencia"]) {
      add(t, `DELETE FROM public.${t} WHERE colecao_id = ANY($1::uuid[])`, [r.colecoes]);
    }
    add("colecoes (a cascata leva as subcolecoes)", `DELETE FROM public.colecoes WHERE id = ANY($1::uuid[])`, [r.colecoes]);
    add("subcolecoes", `DELETE FROM public.colecao_subcolecoes WHERE id = ANY($1::uuid[])`, [r.subs]);
    add("permissoes", `DELETE FROM public.user_permissions WHERE user_id = ANY($1::uuid[])`, [r.users]);
    add("users", `DELETE FROM public.users WHERE id = ANY($1::uuid[])`, [r.users]);
    add("auth.users", `DELETE FROM auth.users WHERE id = ANY($1::uuid[])`, [r.users]);
    if (this.modulosAntes) {
      add("tenant_config", `UPDATE public.tenant_config SET modules = $2::jsonb WHERE tenant_id = $1`, [T, this.modulosAntes.valor === null ? null : JSON.stringify(this.modulosAntes.valor)]);
    }
    // por ultimo: as RPCs e a propria limpeza deixam linhas na auditoria (por autor, por registro e pelo que citam: a marca, a colecao, a subcolecao)
    const citam = [`%${this.marca}%`, `%${this.marca.replace(/ /g, "-")}%`, ...r.colecoes.map((x) => `%${x}%`), ...r.subs.map((x) => `%${x}%`)];
    add(
      "auditoria",
      `DELETE FROM public.audit_log WHERE tenant_id = $1 AND (user_id = ANY($2::uuid[]) OR registro_id = ANY($3::uuid[]) OR coalesce(descricao, '') LIKE ANY($4::text[]) OR dados::text LIKE ANY($4::text[]))`,
      [T, r.users, [...r.colecoes, ...r.subs, ...r.users], citam],
    );
    return passos;
  }

  /** Apaga TUDO que a rodada criou (sem JWT). Passo que falha nao impede os outros; o que sobrar vem no erro final. */
  async limpa(c: Client): Promise<void> {
    const falhas: string[] = [];
    await c.query("RESET ROLE").catch(() => {});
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

/** Roda a limpeza da cena dentro de uma txn do ensaio (um savepoint por passo) e confere que nada da marca sobrou. */
export async function limpaNoEnsaio(c: Client, cena: Cena950): Promise<void> {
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
  for (const t of ["mural_adesivos", "mural_referencias", "mural_referencias_arranjo", "mural_aparencia"]) {
    expect(await resto(`SELECT 1 FROM public.${t} WHERE colecao_id = ANY($1::uuid[])`, [cena.r.colecoes]), t).toBe(0);
  }
  expect(await resto(`SELECT 1 FROM public.colecoes WHERE id = ANY($1::uuid[])`, [cena.r.colecoes]), "colecoes").toBe(0);
  expect(await resto(`SELECT 1 FROM public.colecao_subcolecoes WHERE id = ANY($1::uuid[])`, [cena.r.subs]), "subcolecoes").toBe(0);
  expect(await resto(`SELECT 1 FROM public.users WHERE id = ANY($1::uuid[])`, [cena.r.users]), "users").toBe(0);
  expect(
    await resto(
      `SELECT 1 FROM public.audit_log WHERE tenant_id = $1 AND (user_id = ANY($2::uuid[]) OR registro_id = ANY($3::uuid[]) OR dados::text LIKE ANY($4::text[]))`,
      [T, cena.r.users, [...cena.r.colecoes, ...cena.r.subs], [`%${cena.marca}%`, ...cena.r.colecoes.map((x) => `%${x}%`)]],
    ),
    "auditoria",
  ).toBe(0);
}
