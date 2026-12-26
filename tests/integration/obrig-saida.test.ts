/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 6B (banco): o card NÃO sai da coluna enquanto um campo obrigatório está vazio (decisões D9 e R6 do dono).
 * Migration `supabase/migrations/20261231998500_obrig_saida_coluna.sql` (+ `_down`; nada novo é criado, então não há `_down_drop`). Plano: seções 7.5b e 7.7 de
 * `docs/superpowers/plans/2026-12-24-campos-obrigatorios.md`; tarefa: `.superpowers/sdd/2026-12-24-campos-obrigatorios/task-6B-brief.md` + `task-6B-coordenador.md`.
 *
 * O que cobre: (1) o MOTOR (`_kanban_derivar_lote` → `_kanban_aplicar`, a fila adiada, a prévia, o gate de status e quem lê o gate: REF, Regerar REF, Integração) para no limite do card;
 * (2) ARRASTAR (`kanban_mover`) não passa do limite e devolve `bloquear_obrigatorio`; (3) o card FIXADO à mão numa coluna manual vale pela coluna em que ESTÁ em todas as portas (`_obrig_posicoes`);
 * (4) o "como alguém fura isto?" (Step 4b): `fura_*` = tentativa de furar que TEM de ser recusada; `consequencia_*` = passa por decisão registrada; (5) o tempo (`tempo_*`).
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local, exceto `fura_duas_pessoas` (COMMIT real em 2 conexões; molde do `lacrado-corrida-helpers`; limpa tudo no `finally`).
 * Fluxo da maioria dos testes (a..e): desenho_tecnico, em_negociacao, em_modelagem (c), em_pilotagem (d), aprovado (e); NCM exigido a partir de `c`; coluna AUTOMÁTICA = tem o requisito `ordem_criacao_enviada`
 * (que o card cumpre), coluna MANUAL = sem requisito. A chave do kanban fica LIGADA (salvo indicação). Os cards nascem sob `app.kanban_sistema='teste'` (não entram na fila): o teste decide quando a fila roda.
 * `T6B_RED=1` roda tudo contra o texto de ANTES (devolve a 998500 dentro da txn): é a rodada que tem de FALHAR antes da migration.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { hasDb, withTx, um, semJwt, ehBancoLocal, TENANT_TESTE } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { OBRIG_998500_MD5 } from "./obrig-saida-dados";
import { md5BkSucessor } from "./bk-helpers";
import { conecta, destinoDaCorrida, dispara, entra, esperaBloqueio, pidDe } from "./lacrado-corrida-helpers";
import {
  FLUXO, OBRIG_FILA, T, U_COMUM, U_SUPER, rpc, criarCadastros, criarCard, entraComo, fechaPosicao, obrigViva, prepararLoja, salvarNucleo, type OpcoesLoja, sem999500,
} from "./obrig-helpers";

const MIG = "supabase/migrations/20261231998500_obrig_saida_coluna.sql";
const DOWN = "supabase/rollback/20261231998500_obrig_saida_coluna_down.sql";
const RODA = hasDb && ehBancoLocal();
const RED = process.env.T6B_RED === "1";
const SIG_DL = "public._kanban_derivar_lote(uuid,uuid[],jsonb)";
const SIG_KM = "public.kanban_mover(uuid,text)";
const SIG_OP = "public._obrig_posicoes(uuid,uuid[])";
const SIG_FE = "public._obrig_faltas_envio(uuid,uuid)";
const SIG_CC = "public._obrig_conferir_campos_envio(uuid,uuid,text,text)";
const NCM1 = "61044300";

const FLUXO5 = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "aprovado"] as const;
const [sa, sb, sc, sd, se] = FLUXO5;
const REQ = "ordem_criacao_enviada";
const OBR = "ncm_preenchido";

// ───────────────────────── infraestrutura ─────────────────────────
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}
async function aplica(c: Client, rel: string): Promise<void> {
  exigeBancoLocal();
  try {
    await aplicarArquivo(c, rel);
  } finally {
    await zeraTravas(c);
  }
}
/** A 998500 está viva (no texto de DEPOIS) NESTA txn? O motor cita o capador, o mover cita o limite e as 2 do envio citam o gate do kanban. */
const viva998500 = async (c: Client): Promise<boolean> =>
  (
    await um<{ v: boolean }>(
      c,
      `SELECT coalesce((SELECT position('_obrig_capar_derivacao(' in prosrc) > 0 FROM pg_proc WHERE oid = to_regprocedure($1)), false)
              AND coalesce((SELECT position('_obrig_limite_puro(' in prosrc) > 0 FROM pg_proc WHERE oid = to_regprocedure($2)), false)
              AND coalesce((SELECT position('_kanban_status_gate(' in prosrc) > 0 FROM pg_proc WHERE oid = to_regprocedure($3)), false)
              AND coalesce((SELECT position('_kanban_status_gate(' in prosrc) > 0 FROM pg_proc WHERE oid = to_regprocedure($4)), false) AS v`,
      [SIG_DL, SIG_KM, SIG_FE, SIG_CC],
    )
  ).v;
/** Garante o estado do teste NESTA txn: com `T6B_RED=1` o texto de ANTES (devolve a 998500 se estiver viva); sem ele, a 998500 viva. A fila de antes (994000…998000) TEM de estar viva. */
async function garante(c: Client): Promise<void> {
  await sem999500(c); // a 999500 (Task 12) redefine `_obrig_ativo`/`_obrig_colunas_efetivas` por cima (e a 999600, por cima dela): a guarda da ida da 998500 só aceita o texto de antes dela
  for (const e of OBRIG_FILA.filter((x) => x.id !== "998500" && x.id !== "999500" && x.id !== "999600")) { // a 999500 e a 999600 acabaram de sair (sem999500): ficam por cima da 998500
    if (!(await obrigViva(c, e))) throw new Error(`pré-requisito: a ${e.id} não está viva na cópia local (a 998500 vem por cima dela)`);
  }
  const viva = await viva998500(c);
  if (RED) {
    if (viva) await aplica(c, DOWN);
    return;
  }
  if (!viva) await aplica(c, MIG);
}
const texto = async (c: Client, sig: string): Promise<string> => (await um<{ t: string }>(c, "SELECT prosrc AS t FROM pg_proc WHERE oid = to_regprocedure($1)", [sig])).t;

/** Coluna AUTOMÁTICA = a que está em `auto`. O resto do fluxo é MANUAL (sem requisito). */
function lojaK(auto: readonly string[], o: { ncm?: string | null; fluxo?: readonly string[]; colunas?: Record<string, string>; colunasComprado?: Record<string, string>; kanbanAuto?: boolean; permitidos?: string[] } = {}): OpcoesLoja {
  return {
    permitidos: o.permitidos ?? [OBR],
    colunas: o.colunas ?? (o.ncm === null ? {} : { [OBR]: o.ncm ?? sc }),
    colunasComprado: o.colunasComprado,
    fluxo: o.fluxo ?? FLUXO5,
    kanbanAuto: o.kanbanAuto ?? true,
    requisitos: Object.fromEntries(auto.map((k) => [k, [REQ]])),
  };
}
const manuais = (...m: string[]): string[] => FLUXO5.filter((k) => !m.includes(k));
async function cena(c: Client, loja: OpcoesLoja): Promise<void> {
  await garante(c);
  await prepararLoja(c, loja);
  await semJwt(c, async () => {
    await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]);
  });
}
/** Card "antigo" da Loja Teste (sem marcador de criação), fora da fila do kanban. `ncm` null = vazio. */
async function card(c: Client, status: string | null, o: { ncm?: string | null; campos?: Record<string, unknown>; origem?: "interno" | "revenda" | "importado"; ordem?: boolean } = {}): Promise<string> {
  await c.query("SELECT set_config('app.kanban_sistema', 'teste', true)");
  try {
    return await criarCard(c, { autor: null, status, origem: o.origem, ordemEnviada: o.ordem, campos: { ...(o.ncm ? { ncm: o.ncm } : {}), ...(o.campos ?? {}) } });
  } finally {
    await c.query("SELECT set_config('app.kanban_sistema', '', true)");
  }
}
const campo = async (c: Client, id: string, col: string): Promise<any> => (await um<{ v: any }>(c, `SELECT "${col}" AS v FROM public.modelos WHERE id = $1`, [id])).v;
const statusDe = (c: Client, id: string): Promise<string | null> => campo(c, id, "status_desenvolvimento");
const nFila = async (c: Client): Promise<number> => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.kanban_recalculo_fila WHERE tenant_id = $1", [T])).n);
const historico = async (c: Client, id: string): Promise<string[]> =>
  (await c.query("SELECT status, origem FROM public.modelo_kanban_historico WHERE modelo_id = $1 ORDER BY entrou_at, created_at", [id])).rows.map((r) => `${r.status}:${r.origem}`);
const autos = async (c: Client, id: string): Promise<string[]> => (await historico(c, id)).filter((h) => h.endsWith(":auto"));
const envelheceHistorico = (c: Client, id: string): Promise<unknown> => c.query("UPDATE public.modelo_kanban_historico SET entrou_at = entrou_at - interval '1 minute' WHERE modelo_id = $1", [id]);
/** Põe os cards na fila do kanban (como o gatilho faria) e roda a fila como o COMMIT: sem WARNING, fila cheia antes e VAZIA depois (a fila engole erro como WARNING: sem esta conferência "o card não mexeu" passaria vazio). */
async function motor(c: Client, ids: string[]): Promise<void> {
  await c.query("DELETE FROM public.kanban_recalculo_fila WHERE tenant_id = $1", [T]);
  for (const id of ids) await c.query("INSERT INTO public.kanban_recalculo_fila (modelo_id, tenant_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [id, T]);
  await fluxaFila(c, ids.length);
}
/** Roda a fila que JÁ está montada (a que o gatilho de verdade encheu). `esperados` = quantos cards a fila deve ter antes (null = só "não vazia"). */
async function fluxaFila(c: Client, esperados: number | null = null): Promise<void> {
  const avisos: string[] = [];
  const ouve = (n: { severity?: string; message?: string }) => avisos.push(`${n.severity}: ${n.message}`);
  c.on("notice", ouve);
  try {
    const antes = await nFila(c);
    if (esperados === null) expect(antes, "a fila do kanban tem o card antes de rodar").toBeGreaterThan(0);
    else expect(antes, "a fila do kanban tem os cards antes de rodar").toBe(esperados);
    await c.query("SET CONSTRAINTS trg_kanban_processar_fila IMMEDIATE");
    await c.query("SET CONSTRAINTS trg_kanban_processar_fila DEFERRED");
  } finally {
    c.off("notice", ouve);
  }
  expect(avisos.filter((a) => a.startsWith("WARNING")), "a fila não levanta WARNING").toEqual([]);
  expect(await nFila(c), "a fila esvaziou").toBe(0);
}
type Mov = { acao: string; status: string; faltando: string[]; rev: number };
const mover = (c: Client, id: string, para: string, como: "comum" | "super" = "comum"): Promise<Mov> => rpc(c, "public.kanban_mover($1::uuid, $2::text)", [id, para], como);
const derivar = async (c: Client, ids: string[]): Promise<any[]> =>
  (await c.query("SELECT modelo_id, status_atual, derivavel, alvo, resultado, fixado, primeira_falha, faltando FROM public._kanban_derivar_lote($1, $2::uuid[]) ORDER BY modelo_id", [T, ids])).rows;
const derivarUm = async (c: Client, id: string): Promise<any> => (await derivar(c, [id]))[0];
const gate = async (c: Client, id: string): Promise<string | null> => (await um<{ g: string | null }>(c, "SELECT public._kanban_status_gate($1, $2, (SELECT status_desenvolvimento FROM public.modelos WHERE id = $2)) AS g", [T, id])).g;
const posicao = async (c: Client, id: string): Promise<string | null> => (await um<{ p: any }>(c, "SELECT public._obrig_posicoes($1, ARRAY[$2]::uuid[]) -> $2::text AS p", [T, id])).p;
const salvarNcm = (c: Client, id: string, v = NCM1) => salvarNucleo(c, id, { header: { ncm: v } });
/** Foto do card + o que a recusa NÃO pode ter gravado (histórico do kanban e Auditoria). */
async function foto(c: Client, id: string): Promise<unknown> {
  return {
    row: (await um<{ j: unknown }>(c, "SELECT to_jsonb(m) AS j FROM public.modelos m WHERE id = $1", [id])).j,
    hist: Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelo_kanban_historico WHERE modelo_id = $1", [id])).n),
    audit: Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.audit_log WHERE modelo_id = $1 OR registro_id = $1", [id])).n),
  };
}
/** Cadastros que a categoria do card exige, para os testes de REF (grupo + categoria da Loja Teste, por criarCadastros). */
const pos1 = (fluxo: readonly string[], col: string | null): number => (col === null ? 0 : fluxo.indexOf(col) + 1);

// ───────────────────────── 0) a anatomia ─────────────────────────
describe.skipIf(!RODA)("obrig-saida — anatomia: o que a migration muda e o que ela deixa quieto", () => {
  it("anatomia: as 3 funções citam os helpers da 994000 só depois da 998500; o puro e o guard do status NÃO mudam; ACL igual", async () => {
    await withTx(async (c) => {
      await garante(c);
      const dl = await texto(c, SIG_DL);
      const km = await texto(c, SIG_KM);
      const op = await texto(c, SIG_OP);
      const puro = await texto(c, "public._kanban_derivar_puro(text[],jsonb,jsonb,jsonb,text,boolean)");
      const guard = await texto(c, "public.fn_kanban_status_guard()");
      expect(puro, "o puro (espelho TS) não cita nada de obrigatório").not.toMatch(/_obrig_/);
      expect(guard, "o guard do status não muda (a gravação direta é conferida pelo gatilho da Task 4)").not.toMatch(/_obrig_/);
      if (RED) {
        expect(dl).not.toMatch(/_obrig_/);
        expect(km).not.toMatch(/_obrig_/);
        return;
      }
      expect(dl.match(/_obrig_capar_derivacao\(/g)).toHaveLength(1);
      expect(dl.match(/_obrig_limite_puro\(/g)).toHaveLength(1);
      expect(dl.match(/_obrig_colunas_efetivas\(/g)).toHaveLength(2);
      expect(dl.match(/_obrig_ativo\(/g)).toHaveLength(2);
      expect(km.match(/_obrig_limite_puro\(/g)).toHaveLength(1);
      expect(km.match(/_obrig_destino_ok\(/g)).toHaveLength(1);
      expect(km, "o mover só olha o limite quando a regra está ligada").toMatch(/IF public\._obrig_ativo\(v_tenant\)/);
      expect(op).toMatch(/'fixado'/);
      // as 2 do envio: a mais adiantada entre a coluna gravada e o gate do kanban (a posição das portas de SALVAR segue sendo a gravada)
      for (const sig of [SIG_FE, SIG_CC]) {
        const t = await texto(c, sig);
        expect(t.match(/_kanban_status_gate\(/g), sig).toHaveLength(1);
        expect(t.match(/_kanban_fluxo\(/g), sig).toHaveLength(1);
        expect(t, `${sig}: o fallback da Ordem cancelada (coluna gravada) segue`).toMatch(/NOT coalesce\(m\.ordem_criacao_enviada, false\)/);
      }
      // ACL: nada passou a ser chamável pelo navegador, e o mover continua só para quem está logado
      const priv = (sig: string, quem: string) => um<{ x: boolean }>(c, "SELECT has_function_privilege($1, $2, 'EXECUTE') AS x", [quem, sig]).then((r) => r.x);
      expect([await priv(SIG_KM, "anon"), await priv(SIG_KM, "authenticated")]).toEqual([false, true]);
      expect([await priv(SIG_DL, "anon"), await priv(SIG_DL, "authenticated"), await priv(SIG_OP, "anon"), await priv(SIG_OP, "authenticated")]).toEqual([false, false, false, false]);
    });
  });

  it("registro: o cabeçalho ACCEPTED-MD5 da migration bate com o arquivo de dados e com o texto vivo; o _down devolve o ANTES registrado; a cadeia md5BkSucessor do kanban_mover inclui o DEPOIS", async (ctx) => {
    if (RED) ctx.skip();
    await withTx(async (c) => {
      await garante(c);
      const cab = readFileSync(MIG, "utf8").slice(0, readFileSync(MIG, "utf8").indexOf("SET client_encoding"));
      const md5 = async (sig: string) => (await um<{ m: string }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
      for (const f of Object.values(OBRIG_998500_MD5)) {
        const bloco = new RegExp(`${f.sig.replace(/[()[\]]/g, "\\$&")}\\s*\\n--\\s+ANTES\\s+([0-9a-f]{32})\\s*\\n--\\s+DEPOIS\\s+([0-9a-f]{32})`).exec(cab);
        expect(bloco, `${f.sig}: bloco ANTES/DEPOIS no cabeçalho`).not.toBeNull();
        expect([bloco![1], bloco![2]], `${f.sig}: cabeçalho = arquivo de dados`).toEqual([f.antes, f.depois]);
        expect(await md5(f.sig), `${f.sig}: texto vivo = DEPOIS`).toBe(f.depois);
      }
      await aplica(c, DOWN);
      for (const f of Object.values(OBRIG_998500_MD5)) expect(await md5(f.sig), `${f.sig}: _down = ANTES`).toBe(f.antes);
      // o pino antigo do kanban_mover (o DEPOIS da B3 = o ANTES desta) passa a aceitar o texto novo
      expect(md5BkSucessor(OBRIG_998500_MD5.mover.sig, OBRIG_998500_MD5.mover.antes)).toEqual([OBRIG_998500_MD5.mover.antes, OBRIG_998500_MD5.mover.depois]);
    });
  });

  it("anatomia_ida_e_volta: o _down devolve os 5 textos de antes (md5 igual ao vivo antes) e a ida de novo devolve os de depois", async (ctx) => {
    if (RED) ctx.skip();
    await withTx(async (c) => {
      await garante(c);
      const md5 = async (sig: string) => (await um<{ m: string }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
      const sigs = [SIG_DL, SIG_KM, SIG_OP, SIG_FE, SIG_CC];
      const depois = [] as string[];
      for (const s of sigs) depois.push(await md5(s));
      await aplica(c, DOWN);
      const antes = [] as string[];
      for (const s of sigs) antes.push(await md5(s));
      expect(antes.some((m, i) => m === depois[i]), "o _down muda os 5 textos").toBe(false);
      expect(await viva998500(c)).toBe(false);
      await aplica(c, DOWN); // idempotente: 2x = no-op
      expect([await md5(SIG_DL), await md5(SIG_KM), await md5(SIG_OP), await md5(SIG_FE), await md5(SIG_CC)]).toEqual(antes);
      await aplica(c, MIG);
      expect([await md5(SIG_DL), await md5(SIG_KM), await md5(SIG_OP), await md5(SIG_FE), await md5(SIG_CC)]).toEqual(depois);
    });
  });
});

// ───────────────────────── 1) o motor e a fila ─────────────────────────
describe.skipIf(!RODA)("obrig-saida — o motor do kanban para no limite do card", () => {
  it("auto_para_no_limite: card em a com NCM vazio vai para c e fica; a fila roda de novo e ele não anda; modelo_kanban_historico tem a linha auto para c e nenhuma para d/e", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const x = await card(c, sa);
      const y = await card(c, sa, { ncm: NCM1 });
      await motor(c, [x, y]);
      expect(await statusDe(c, x)).toBe(sc);
      expect(await autos(c, x)).toEqual([`${sc}:auto`]);
      expect(await statusDe(c, y), "o card completo vai até o fim, como sempre").toBe(se);
      await motor(c, [x]);
      expect(await statusDe(c, x)).toBe(sc);
      expect(await autos(c, x)).toEqual([`${sc}:auto`]);
      expect((await derivarUm(c, x)).fixado).toBe(false);
    });
  });

  it("auto_nao_recua: card gravado em d ou e com NCM vazio continua onde está (o limite nunca fica antes da coluna do card)", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const d = await card(c, sd);
      const e = await card(c, se);
      await motor(c, [d, e]);
      expect(await statusDe(c, d), "em d: sem o teto o motor o levaria a e").toBe(sd);
      expect(await statusDe(c, e)).toBe(se);
      expect(await autos(c, d)).toEqual([]);
    });
  });

  it("auto_avanca_ao_preencher: gravar o NCM pelo núcleo do Sheet enfileira o card e, no COMMIT, ele vai para e", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const x = await card(c, sa);
      await motor(c, [x]);
      expect(await statusDe(c, x)).toBe(sc);
      await envelheceHistorico(c, x); // escritas `auto` em menos de 10 s se fundem na mesma linha: envelhece a de c antes da próxima
      await salvarNcm(c, x);
      await fluxaFila(c); // a fila foi cheia pelo gatilho do próprio Salvar (ninguém inseriu na mão)
      expect(await statusDe(c, x)).toBe(se);
      expect(await autos(c, x)).toEqual([`${sc}:auto`, `${se}:auto`]);
    });
  });

  it("auto_recuo_normal_segue: card em d que perde o requisito de entrada de b recua para a como hoje (o teto só baixa, nunca segura um recuo)", async () => {
    await withTx(async (c) => {
      const loja = lojaK(FLUXO5);
      loja.requisitos = { ...loja.requisitos, [sb]: [REQ, "colecao_preenchida"] };
      await cena(c, loja);
      const x = await card(c, sd, { campos: { colecao: "COL T6B" } }); // cumpre b; NCM vazio (teto c, card já em d)
      await motor(c, [x]);
      expect(await statusDe(c, x)).toBe(sd);
      await semJwt(c, () => c.query("UPDATE public.modelos SET colecao = NULL WHERE id = $1", [x]));
      await motor(c, [x]);
      expect(await statusDe(c, x), "b deixou de ser cumprida: a derivação cai para a").toBe(sa);
    });
  });

  it("fila_nao_quebra_commit: 2 obrigatórios vazios; um Salvar que preenche só um passa e o COMMIT não levanta erro nem WARNING (o card fica em c)", async () => {
    await withTx(async (c) => {
      const loja = lojaK(FLUXO5);
      loja.permitidos = [OBR, "categoria_definida"];
      loja.colunas = { [OBR]: sc, categoria_definida: sc };
      await cena(c, loja);
      const x = await card(c, sa);
      await motor(c, [x]);
      expect(await statusDe(c, x)).toBe(sc);
      await salvarNcm(c, x);
      await fluxaFila(c); // zero WARNING e fila vazia (conferidos lá dentro)
      expect(await statusDe(c, x), "falta a Categoria: o card continua em c").toBe(sc);
      expect((await derivarUm(c, x)).faltando, "a derivação diz o que ainda falta para sair de c").toEqual(["categoria_definida"]);
    });
  });

  it("previa_bate_com_aplicar: kanban_previa_recalculo lista o destino que _kanban_aplicar grava, para cada card (a prévia e o motor leem a mesma conta)", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const x = await card(c, sa); // → c
      const y = await card(c, sa, { ncm: NCM1 }); // → e
      const d = await card(c, sd); // fica em d
      const ids = [x, y, d];
      const previa = await rpc(c, "public.kanban_previa_recalculo($1::jsonb)", ["{}"], "super");
      const lista = (previa.cards as Array<{ modelo_id: string; de: string; para: string }>).filter((k) => ids.includes(k.modelo_id));
      expect(Object.fromEntries(lista.map((k) => [k.modelo_id, k.para]))).toEqual({ [x]: sc, [y]: se });
      await entraComo(c, null);
      await c.query("SELECT public._kanban_aplicar($1, $2::uuid[], 'auto', NULL)", [T, ids]);
      expect([await statusDe(c, x), await statusDe(c, y), await statusDe(c, d)]).toEqual([sc, se, sd]);
    });
  });

  it("gate_segue_o_limite: _kanban_status_gate do card parado em c devolve c (não e); do card em a com NCM vazio, c; do completo, e", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const x = await card(c, sc);
      const y = await card(c, sa);
      const z = await card(c, sa, { ncm: NCM1 });
      expect([await gate(c, x), await gate(c, y), await gate(c, z)]).toEqual([sc, sc, se]);
    });
  });

  it("ref_e_integracao_seguem_o_teto (I-4): REF a partir de d, NCM a partir de c: o card parado em c não tem REF nem passa nos candidatos; preenchido o NCM, no COMMIT vai a e e a REF passa a valer; o card completo não muda", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      await semJwt(c, async () => {
        await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
        await c.query("UPDATE public.tenant_config SET ref_exibir_status = $2 WHERE tenant_id = $1", [T, sd]);
        await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
      });
      const cad = await criarCadastros(c);
      const campos = { categoria_principal_id: cad.cat1, ref_auto: "T6B-REF-0001" };
      const x = await card(c, sc, { campos }); // parado pelo teto, NCM vazio
      const z = await card(c, sa, { ncm: NCM1, campos: { ...campos, ref_auto: "T6B-REF-0002" } }); // completo, em a (o motor o leva a e)
      expect(await gate(c, x)).toBe(sc);
      const candidatos = async (): Promise<string[]> => (await c.query("SELECT modelo_id FROM public._ref_revelar_candidatos($1, $2)", [T, sd])).rows.map((r) => r.modelo_id as string);
      const lista = await candidatos();
      expect(lista, "o card parado em c não é candidato à REF; o completo (alvo e) é").not.toContain(x);
      expect(lista).toContain(z);
      const regerar = await um<{ r: any }>(c, "SELECT public._regerar_ref_calcular($1) AS r", [x]);
      expect(regerar.r.motivo, "Regerar REF não vê o card como revelado").toBe("nao_revelada");
      await entraComo(c, U_SUPER);
      const gates = await um<{ g: any }>(c, "SELECT public._integracao_gates($1) AS g", [x]);
      expect(gates.g.ref.ok, "a Integração não libera a REF do card parado").toBe(false);
      expect(String(gates.g.ref.motivo)).toMatch(/A REF aparece a partir da etapa/);
      await motor(c, [x, z]);
      expect([await statusDe(c, x), await statusDe(c, z)]).toEqual([sc, se]);
      expect(await campo(c, x, "ref"), "o card parado pelo teto não revela a REF").toBeFalsy();
      expect(await campo(c, z, "ref"), "o card completo (já em e) tem a REF").toBeTruthy();
      await envelheceHistorico(c, x);
      await salvarNcm(c, x);
      await fluxaFila(c);
      expect(await statusDe(c, x), "preenchido o NCM, no COMMIT o card vai a e").toBe(se);
      expect(await campo(c, x, "ref"), "e a REF nasce").toBeTruthy();
      await entraComo(c, U_SUPER);
      expect((await um<{ g: any }>(c, "SELECT public._integracao_gates($1) AS g", [x])).g.ref, "e o card passa a integrável pela REF").toEqual({ ok: true, motivo: null });
    });
  });
});

// ───────────────────────── 2) teto em coluna MANUAL (R6) ─────────────────────────
describe.skipIf(!RODA)("obrig-saida — R6: o teto cai numa coluna MANUAL", () => {
  it("auto_teto_em_coluna_manual_nao_fixa: c manual e NCM a partir de c: o card vai a b e fica; nunca grava c; a derivação seguinte não o dá como fixado; gate e prévia dizem b; arrastar a c fixa e d bloqueia", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(manuais(sc)));
      const x = await card(c, sa);
      const previa = await rpc(c, "public.kanban_previa_recalculo($1::jsonb)", ["{}"], "super");
      expect(previa.cards.filter((k: { modelo_id: string }) => k.modelo_id === x).map((k: { para: string }) => k.para), "a prévia lista b").toEqual([sb]);
      await motor(c, [x]);
      expect(await statusDe(c, x)).toBe(sb);
      expect(await autos(c, x)).toEqual([`${sb}:auto`]);
      expect((await historico(c, x)).some((h) => h.startsWith(`${sc}:`))).toBe(false);
      expect((await derivarUm(c, x)).fixado).toBe(false);
      expect(await gate(c, x)).toBe(sb);
      expect(await mover(c, x, sc)).toMatchObject({ acao: "fixar", status: sc });
      expect(await mover(c, x, sd)).toMatchObject({ acao: "bloquear_obrigatorio", status: sc, faltando: [OBR] });
    });
  });

  it("auto_teto_manual_avanca_ao_preencher: o mesmo card parado em b, com o NCM gravado pelo núcleo do Sheet, vai a e sozinho no COMMIT", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(manuais(sc)));
      const x = await card(c, sa);
      await motor(c, [x]);
      expect(await statusDe(c, x)).toBe(sb);
      await salvarNcm(c, x);
      await fluxaFila(c);
      expect(await statusDe(c, x)).toBe(se);
    });
  });

  it("auto_teto_manual_sem_automatica_antes: (1) a, b e c manuais: o card em a fica em a e não grava linha nova; (2) só b e c manuais: idem; nos dois, preenchido o NCM, vai a e", async () => {
    await withTx(async (c) => {
      for (const m of [[sa, sb, sc], [sb, sc]]) {
        await cena(c, lojaK(manuais(...m)));
        const x = await card(c, sa);
        const antes = await historico(c, x);
        await motor(c, [x]);
        expect(await statusDe(c, x), `manuais ${m.join(",")}`).toBe(sa);
        expect(await historico(c, x), "nenhuma linha nova").toEqual(antes);
        await salvarNcm(c, x);
        await fluxaFila(c);
        expect(await statusDe(c, x), `manuais ${m.join(",")} com NCM`).toBe(se);
      }
    });
  });

  it("soltar_antes_de_teto_manual: b e d manuais, c automática, NCM a partir de d e vazio: card fixado em b, arrastar a c solta e grava c (não d); com o NCM, o mesmo gesto leva a e", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(manuais(sb, sd), { ncm: sd }));
      const x = await card(c, sb);
      const y = await card(c, sb, { ncm: NCM1 });
      expect((await derivarUm(c, x)).fixado).toBe(true);
      expect(await mover(c, x, sc)).toMatchObject({ acao: "soltar", status: sc });
      expect((await derivarUm(c, x)).fixado, "c é automática: o card não fica fixado").toBe(false);
      expect(await mover(c, y, sc)).toMatchObject({ acao: "soltar", status: se });
    });
  });
});

// ───────────────────────── 3) arrastar (kanban_mover) ─────────────────────────
describe.skipIf(!RODA)("obrig-saida — kanban_mover não passa do limite", () => {
  it("mover_bloqueia: d manual; card em c com NCM vazio arrastado a d → bloquear_obrigatorio com ['ncm_preenchido'], status segue c, nada gravado", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(manuais(sd)));
      const x = await card(c, sc);
      const antes = await foto(c, x);
      expect(await mover(c, x, sd)).toMatchObject({ acao: "bloquear_obrigatorio", status: sc, faltando: [OBR] });
      expect(await foto(c, x)).toEqual(antes);
    });
  });

  it("mover_auto_alem_do_limite: d AUTOMÁTICA; card parado em c arrastado a d → bloquear_obrigatorio (não bloquear_ja_cumprida)", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const x = await card(c, sc);
      expect(await mover(c, x, sd)).toMatchObject({ acao: "bloquear_obrigatorio", status: sc, faltando: [OBR] });
      expect(await mover(c, x, se)).toMatchObject({ acao: "bloquear_obrigatorio", status: sc, faltando: [OBR] });
    });
  });

  it("soltar_vai_ate_o_limite: b manual; card fixado em b com NCM vazio, arrastar a c → soltar e grava c (não e); com o NCM, o mesmo gesto leva a e", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(manuais(sb)));
      const x = await card(c, sb);
      const y = await card(c, sb, { ncm: NCM1 });
      expect(await mover(c, x, sc)).toMatchObject({ acao: "soltar", status: sc });
      expect(await mover(c, y, sc)).toMatchObject({ acao: "soltar", status: se });
    });
  });

  it("soltar_no_teto_bloqueia (I-1): b manual e NCM a partir de b: o card fixado em b NÃO sai por soltar (a→bloqueia, c/d/e→bloqueia), segue fixado e nada é gravado; com o NCM, arrastar a a solta e vai a e. Segundo caso: fixado em d, depois do teto", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(manuais(sb), { ncm: sb }));
      const x = await card(c, sb);
      const antes = await foto(c, x);
      for (const para of [sa, sc, sd, se]) {
        expect(await mover(c, x, para), `de b para ${para}`).toMatchObject({ acao: "bloquear_obrigatorio", status: sb, faltando: [OBR] });
      }
      expect(await foto(c, x), "nada gravado (nem histórico, nem Auditoria, nem rev)").toEqual(antes);
      expect((await derivarUm(c, x)).fixado).toBe(true);
      await semJwt(c, () => c.query("UPDATE public.modelos SET ncm = $2 WHERE id = $1", [x, NCM1]));
      expect(await mover(c, x, sa)).toMatchObject({ acao: "soltar", status: se });
      // 2º caso: b e d manuais, teto b, card fixado em d (DEPOIS do teto)
      await cena(c, lojaK(manuais(sb, sd), { ncm: sb }));
      const w = await card(c, sd);
      const antesW = await foto(c, w);
      expect(await mover(c, w, sa)).toMatchObject({ acao: "bloquear_obrigatorio", status: sd, faltando: [OBR] });
      expect(await mover(c, w, sc)).toMatchObject({ acao: "bloquear_obrigatorio", status: sd, faltando: [OBR] });
      expect(await foto(c, w)).toEqual(antesW);
      expect(await mover(c, w, sb), "voltar para a manual é livre").toMatchObject({ acao: "fixar", status: sb });
    });
  });

  it("mover_ate_o_limite: c manual, card em a → arrastar a c fixa em c", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(manuais(sc)));
      const x = await card(c, sa);
      expect(await mover(c, x, sc)).toMatchObject({ acao: "fixar", status: sc });
    });
  });

  it("mover_para_tras_livre e mover_reprovado_livre: de c para b (manual) e para o Reprovado gravam", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(["desenho_tecnico", "em_modelagem", "em_pilotagem", "aprovado"], { fluxo: FLUXO }));
      const x = await card(c, sc);
      expect(await mover(c, x, sb)).toMatchObject({ acao: "fixar", status: sb });
      const y = await card(c, sc);
      expect(await mover(c, y, "reprovado")).toMatchObject({ acao: "fixar", status: "reprovado" });
    });
  });

  it("mover_saindo_de_reprovado_ate_o_teto (I-A): fluxo a,b,c,d,reprovado,e com b, c e d manuais: de reprovado com NCM vazio, d bloqueia, c e b fixam; com o NCM, d fixa", async () => {
    await withTx(async (c) => {
      const auto = ["desenho_tecnico", "aprovado"];
      await cena(c, lojaK(auto, { fluxo: FLUXO }));
      const x = await card(c, "reprovado");
      expect(await mover(c, x, sd)).toMatchObject({ acao: "bloquear_obrigatorio", status: "reprovado", faltando: [OBR] });
      expect(await mover(c, x, sc)).toMatchObject({ acao: "fixar", status: sc });
      const y = await card(c, "reprovado");
      expect(await mover(c, y, sb)).toMatchObject({ acao: "fixar", status: sb });
      const z = await card(c, "reprovado", { ncm: NCM1 });
      expect(await mover(c, z, sd)).toMatchObject({ acao: "fixar", status: sd });
    });
  });

  it("mover_completo_livre: card com NCM preenchido arrastado a d (manual) fixa em d", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(manuais(sd)));
      const x = await card(c, sc, { ncm: NCM1 });
      expect(await mover(c, x, sd)).toMatchObject({ acao: "fixar", status: sd });
    });
  });

  it("comprado_usa_fluxo_proprio: PA com a exigência escolhida só no fluxo de comprados: o teto vale para ele (motor e arrastar); o card interno da mesma loja não é afetado", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5, { ncm: null, colunasComprado: { [OBR]: sc } }));
      await semJwt(c, async () => {
        await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
        await c.query("UPDATE public.tenant_config SET revenda_kanban_requisitos = $2::jsonb WHERE tenant_id = $1", [T, JSON.stringify(Object.fromEntries(FLUXO5.map((k) => [k, [REQ]])))]);
        await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
      });
      const pa = await card(c, sa, { origem: "revenda" });
      const interno = await card(c, sa);
      await motor(c, [pa, interno]);
      expect(await statusDe(c, pa), "o comprado para no teto do fluxo de comprados").toBe(sc);
      expect(await statusDe(c, interno), "o interno não tem exigência: vai até o fim").toBe(se);
      expect(await mover(c, pa, sd)).toMatchObject({ acao: "bloquear_obrigatorio", status: sc, faltando: [OBR] });
      const outro = await card(c, sa);
      expect((await mover(c, outro, sd)).acao, "o interno não leva o bloqueio do obrigatório").not.toBe("bloquear_obrigatorio");
    });
  });

  it("restaurar_passa → VIRADO na Task 6C (item 8; C14 do dono: ninguém passa por cima, nem o super admin): kanban_restaurar NÃO devolve o card à coluna do retrato quando ela fica além do limite: vai até o limite (c) — a mesma conta do arraste", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5, { kanbanAuto: false }));
      const x = await card(c, se, { ncm: NCM1 });
      await entraComo(c, U_SUPER);
      const lig = await um<{ r: any }>(c, "SELECT public.kanban_definir_automatico(true) AS r", []);
      expect(lig.r.snapshot, "a chave ligada fotografou os cards").toBeGreaterThan(0);
      expect(await statusDe(c, x)).toBe(se);
      // depois do retrato: o card volta a a e o NCM é esvaziado (a posição de a não exige NCM), e a chave é desligada
      await semJwt(c, async () => {
        await c.query("SELECT set_config('app.kanban_sistema', 'teste', true)");
        await c.query("UPDATE public.modelos SET ncm = NULL, status_desenvolvimento = $2 WHERE id = $1", [x, sa]);
        await c.query("SELECT set_config('app.kanban_sistema', '', true)");
      });
      await entraComo(c, U_SUPER);
      await c.query("SELECT public.kanban_definir_automatico(false)");
      await entraComo(c, U_SUPER);
      const rest = await um<{ r: any }>(c, "SELECT public.kanban_restaurar($1) AS r", [lig.r.lote_id]);
      expect(rest.r.restaurados).toBeGreaterThan(0);
      expect(await statusDe(c, x), "o retrato guardou e, mas o NCM está vazio e é exigido a partir de c: capa no limite (c), não em e").toBe(sc);
    });
  });
});

// ───────────────────────── 4) card FIXADO à mão: a posição das portas ─────────────────────────
describe.skipIf(!RODA)("obrig-saida — o card fixado em coluna manual vale pela coluna em que ESTÁ, em todas as portas", () => {
  it("posicao_fixado_manual_igual_em_todas_as_portas (APERTA): c, d, e manuais, NCM a partir de c, card fixado em d com NCM vazio: a posição é d (era b) e o Sheet, a massa, o envio e a gravação direta recusam", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(manuais(sc, sd, se)));
      const x = await card(c, sd);
      expect((await derivarUm(c, x)).fixado).toBe(true);
      expect(await posicao(c, x)).toBe(sd);
      expect((await um<{ a: any }>(c, "SELECT public._obrig_antes(ARRAY[$1]::uuid[]) AS a", [x])).a[x].pos).toBe(sd);
      expect((await um<{ f: string[] }>(c, "SELECT public._obrig_faltas_envio($1, $2) AS f", [T, x])).f, "o envio vê o NCM faltando").toEqual([OBR]);
      await expect(c.query("SAVEPOINT s1").then(() => um(c, "SELECT public._obrig_conferir_campos_envio($1, $2, 'obs t6b', NULL)", [T, x])).finally(() => c.query("ROLLBACK TO SAVEPOINT s1"))).rejects.toMatchObject({ code: "P0001", message: `obrigatorios_faltando: ${x}=${OBR}` });
      await expect(salvarNucleo(c, x, { header: { nome: "outro nome" } })).rejects.toMatchObject({ code: "P0001", message: `obrigatorios_faltando: ${x}=${OBR}` });
      await expect(rpc(c, "public.editar_cards_em_massa($1::jsonb)", [JSON.stringify([{ ids: [x], patch: { semana: "massa" } }])])).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/^obrigatorios_faltando/) });
      // controle: a gravação direta sempre julgou pela coluna gravada
      await entraComo(c, U_COMUM);
      await c.query("SAVEPOINT s2");
      await c.query("SET LOCAL ROLE authenticated");
      await expect(c.query("UPDATE public.modelos SET nome = 'direto' WHERE id = $1", [x])).rejects.toMatchObject({ code: "P0001" });
      await c.query("ROLLBACK TO SAVEPOINT s2");
    });
  });

  it("posicao_fixado_manual_igual_em_todas_as_portas (AFROUXA): a e b manuais, NCM a partir de d, card fixado em b com NCM vazio: a posição é b (era e) e o Sheet, a massa e a gravação direta GRAVAM; só o ENVIO julga pela mais adiantada (o gate d) e recusa", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(manuais(sa, sb), { ncm: sd }));
      const x = await card(c, sb);
      expect((await derivarUm(c, x)).fixado).toBe(true);
      expect(await posicao(c, x)).toBe(sb);
      expect((await um<{ a: any }>(c, "SELECT public._obrig_antes(ARRAY[$1]::uuid[]) AS a", [x])).a[x].pos).toBe(sb);
      // o ENVIO (Task 6B, achado da revisão de segurança): a mais adiantada entre a gravada (b) e o gate do kanban (d, o teto da regra)
      expect((await um<{ g: string }>(c, "SELECT public._kanban_status_gate($1, $2, $3) AS g", [T, x, sb])).g, "o gate (derivada capada) é d").toBe(sd);
      expect((await um<{ f: string[] }>(c, "SELECT public._obrig_faltas_envio($1, $2) AS f", [T, x])).f, "o envio vê o NCM faltando pela coluna d, não pela b").toEqual([OBR]);
      await expect(c.query("SAVEPOINT s0").then(() => um(c, "SELECT public._obrig_conferir_campos_envio($1, $2, 'obs t6b', NULL)", [T, x])).finally(() => c.query("ROLLBACK TO SAVEPOINT s0"))).rejects.toMatchObject({ code: "P0001", message: `obrigatorios_faltando: ${x}=${OBR}` });
      // as portas de GRAVAÇÃO seguem a coluna em que o card ESTÁ (b): nada exigido
      await salvarNucleo(c, x, { header: { nome: "nome novo" } });
      expect(await campo(c, x, "nome")).toBe("nome novo");
      await rpc(c, "public.editar_cards_em_massa($1::jsonb)", [JSON.stringify([{ ids: [x], patch: { semana: "massa" } }])]);
      expect(await campo(c, x, "semana")).toBe("massa");
      await entraComo(c, U_COMUM);
      await c.query("SET LOCAL ROLE authenticated");
      await c.query("UPDATE public.modelos SET nome = 'direto' WHERE id = $1", [x]);
      await c.query("RESET ROLE");
      expect(await campo(c, x, "nome")).toBe("direto");
    });
  });

  it("posicao_parada_pelo_teto (O-2): o card parado pelo teto tem como posição a coluna CAPADA (c), em todas as portas; o card não fixado e completo, a derivada", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const x = await card(c, sc);
      const y = await card(c, sa, { ncm: NCM1 });
      expect([await posicao(c, x), await posicao(c, y)]).toEqual([sc, se]);
      expect((await um<{ a: any }>(c, "SELECT public._obrig_antes(ARRAY[$1]::uuid[]) AS a", [x])).a[x].pos).toBe(sc);
    });
  });

  it("posicao_reprovado_e_sem_ordem_seguem_nulos: Reprovado e card sem Ordem de Criação continuam sem posição (a decisão de hoje não muda)", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5, { fluxo: FLUXO }));
      const r = await card(c, "reprovado");
      const s = await card(c, sc, { ordem: false });
      expect([await posicao(c, r), await posicao(c, s)]).toEqual([null, null]);
    });
  });
});

// ───────────────────────── 5) nada muda sem a regra ─────────────────────────
describe.skipIf(!RODA)("obrig-saida — sem a regra ativa (ou com o card completo) a derivação é a MESMA de antes da migration", () => {
  async function retrato(c: Client, ids: string[]): Promise<unknown> {
    return (await c.query("SELECT modelo_id, origem, status_atual, elegivel, fluxo, reqs, exc, cond, derivavel, entrada, alvo, resultado, fixado, primeira_falha, faltando FROM public._kanban_derivar_lote($1, $2::uuid[]) ORDER BY modelo_id", [T, ids])).rows;
  }
  async function populacao(c: Client, comNcm: string | null): Promise<string[]> {
    const ids: string[] = [];
    for (const s of [...FLUXO5, null, "reprovado", "desconhecido"]) for (const o of ["interno", "revenda"] as const) ids.push(await card(c, s, { ncm: comNcm, origem: o }));
    ids.push(await card(c, sc, { ncm: comNcm, ordem: false }), await card(c, sc, { ncm: comNcm, campos: { lancado: true } }));
    return ids;
  }
  for (const [nome, loja, ncm] of [
    ["sem_config_nada_muda: loja SEM a regra ativa (lista vazia)", (): OpcoesLoja => lojaK(manuais(sd), { permitidos: [], ncm: null }), null],
    ["config_ativa_card_completo_nada_muda: regra ativa, todos os cards completos", (): OpcoesLoja => lojaK(manuais(sd)), NCM1],
  ] as const) {
    it(`${nome}: _kanban_derivar_lote devolve exatamente o mesmo de antes (o _down) para ${"28"} cards`, async (ctx) => {
      if (RED) ctx.skip();
      await withTx(async (c) => {
        await cena(c, loja());
        const ids = await populacao(c, ncm);
        const depois = await retrato(c, ids);
        await aplica(c, DOWN);
        const antes = await retrato(c, ids);
        expect(depois).toEqual(antes);
        expect((depois as unknown[]).length).toBe(ids.length);
        await aplica(c, MIG);
      });
    });
  }
});

// ───────────────────────── 6) Step 4b: como alguém fura esta trava? ─────────────────────────
describe.skipIf(!RODA)("obrig-saida — Step 4b: fura_* / consequencia_*", () => {
  const CONFIGS: Array<[string, string[], string]> = [
    ["todas automáticas, NCM a partir de c", [], sc],
    ["c manual", [sc], sc],
    ["b manual, NCM a partir de c", [sb], sc],
    ["b e d manuais", [sb, sd], sc],
    ["a, b e c manuais", [sa, sb, sc], sc],
    ["b manual e NCM a partir de b", [sb], sb],
    ["c, d e e manuais", [sc, sd, se], sc],
  ];
  it("fura_mover_toda_coluna: de QUALQUER coluna para QUALQUER coluna (e para fora do fluxo), em 7 configurações, o card nunca termina além de max(teto, onde estava) e o destino além do limite é sempre bloquear_obrigatorio", async () => {
    await withTx(async (c) => {
      for (const [nome, man, ncmCol] of CONFIGS) {
        await cena(c, lojaK(manuais(...man), { ncm: ncmCol }));
        const teto = pos1(FLUXO5, ncmCol);
        for (const de of FLUXO5) {
          for (const para of [...FLUXO5, "coluna_que_nao_existe", ""]) {
            const x = await card(c, de);
            const r = await mover(c, x, para);
            const depois = await statusDe(c, x);
            const limite = Math.max(teto, pos1(FLUXO5, de));
            const quem = `${nome}: ${de} → ${JSON.stringify(para)} (${r.acao})`;
            expect(pos1(FLUXO5, depois), quem).toBeLessThanOrEqual(limite);
            if (FLUXO5.includes(para as (typeof FLUXO5)[number]) && pos1(FLUXO5, para) > limite) expect(r.acao, quem).toBe("bloquear_obrigatorio");
            if (!FLUXO5.includes(para as (typeof FLUXO5)[number])) expect(depois, quem).toBe(de);
          }
        }
      }
    });
  });

  it("fura_mover_reprovado_e_volta: com o Reprovado dentro do fluxo, sair dele ou ir a ele nunca leva o card além do teto (de e para cada coluna, 3 configurações)", async () => {
    await withTx(async (c) => {
      for (const man of [[], ["em_negociacao", "em_modelagem", "em_pilotagem"], ["em_modelagem"]]) {
        await cena(c, lojaK(FLUXO.filter((k) => !man.includes(k) && k !== "reprovado"), { fluxo: FLUXO }));
        for (const de of FLUXO) {
          for (const para of FLUXO) {
            const x = await card(c, de);
            const r = await mover(c, x, para);
            const depois = await statusDe(c, x);
            const limite = Math.max(3, de === "reprovado" ? 1 : FLUXO.indexOf(de) + 1);
            const quem = `[${man.join(",")}] ${de} → ${para} (${r.acao})`;
            if (depois !== "reprovado") expect(FLUXO.indexOf(depois as string) + 1, quem).toBeLessThanOrEqual(limite);
          }
        }
      }
    });
  });

  it("fura_gravacao_direta_alem_do_limite: o UPDATE direto do status além do limite nunca move o card: com a chave LIGADA o guard do status devolve a coluna de antes (sem erro), com a chave DESLIGADA a trava da Task 4 recusa (controle do mover)", async () => {
    await withTx(async (c) => {
      for (const ligada of [true, false]) {
        await cena(c, lojaK(FLUXO5, { kanbanAuto: ligada }));
        const x = await card(c, sc);
        await entraComo(c, U_COMUM);
        await c.query("SAVEPOINT d1");
        await c.query("SET LOCAL ROLE authenticated");
        const r = await c.query("UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [x, se]).then(
          () => "gravou",
          (e: { code?: string }) => `recusou ${e.code}`,
        );
        await c.query("ROLLBACK TO SAVEPOINT d1");
        await c.query("RESET ROLE");
        expect(await statusDe(c, x), `chave ${ligada} (${r})`).toBe(sc);
        if (!ligada) expect(r).toBe("recusou P0001");
      }
    });
  });

  it("fura_chave_desligada_e_religada: desligar a chave não abre a porta (arrastar recusa com a chave off; o UPDATE direto segue recusado); religar não leva o card além do limite", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const x = await card(c, sc);
      await entraComo(c, U_SUPER);
      await c.query("SELECT public.kanban_definir_automatico(false)");
      await expect(mover(c, x, sd, "super")).rejects.toMatchObject({ code: "P0001" });
      await entraComo(c, U_COMUM);
      await c.query("SAVEPOINT d2");
      await c.query("SET LOCAL ROLE authenticated");
      await expect(c.query("UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [x, sd])).rejects.toMatchObject({ code: "P0001" });
      await c.query("ROLLBACK TO SAVEPOINT d2");
      await entraComo(c, U_SUPER);
      await c.query("SELECT public.kanban_definir_automatico(true)");
      expect(await statusDe(c, x)).toBe(sc);
      await motor(c, [x]);
      expect(await statusDe(c, x)).toBe(sc);
    });
  });

  it("fura_esvaziar_obrigatorio_do_card_que_ja_passou: esvaziar o NCM de card em e segue recusado (Sheet e gravação direta) e o motor NÃO o recua (consequência: card que passou fica onde está)", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const x = await card(c, se, { ncm: NCM1 });
      await expect(salvarNcm(c, x, "")).rejects.toMatchObject({ code: "P0001", message: `obrigatorios_faltando: ${x}=${OBR}` });
      await semJwt(c, () => c.query("UPDATE public.modelos SET ncm = NULL WHERE id = $1", [x])); // o dono do banco (um conserto) esvazia
      await motor(c, [x]);
      expect(await statusDe(c, x), "o motor não recua").toBe(se);
    });
  });

  it("fura_mudar_a_coluna_exigida_com_cards_adiante: exigir o NCM a partir de c com cards JÁ em e (NCM vazio) não os recua e não os deixa dar um passo para a frente; um card novo para em c", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5, { ncm: se })); // antes: NCM só a partir de e
      const x = await card(c, sa);
      const y = await card(c, sd);
      await motor(c, [x, y]);
      expect([await statusDe(c, x), await statusDe(c, y)], "NCM só a partir de e: o motor leva os dois até e").toEqual([se, se]);
      await semJwt(c, async () => {
        await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
        await c.query("UPDATE public.tenant_config SET obrig_colunas = $2::jsonb WHERE tenant_id = $1", [T, JSON.stringify({ proprio: { [OBR]: sc }, comprado: {} })]);
        await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
      });
      const z = await card(c, sa);
      await motor(c, [x, y, z]);
      expect([await statusDe(c, x), await statusDe(c, y)], "o card que já estava em e fica em e (o motor não recua)").toEqual([se, se]);
      expect(await statusDe(c, z), "o card novo para em c").toBe(sc);
      expect(await mover(c, z, sd)).toMatchObject({ acao: "bloquear_obrigatorio", status: sc, faltando: [OBR] });
      expect((await mover(c, x, sd)).acao, "para trás não é arrastar para a frente").not.toBe("fixar");
    });
  });

  it("fura_ida_e_volta (consequencia_ida_e_volta_nao_fura): voltar a uma coluna ANTES da exigida, esvaziar o campo ali e tentar avançar de novo: pode voltar e esvaziar (a regra é da coluna), mas não passa do limite", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(manuais(sb, sc, sd)));
      const x = await card(c, sd, { ncm: NCM1 });
      expect(await mover(c, x, sb)).toMatchObject({ acao: "fixar", status: sb });
      await salvarNcm(c, x, ""); // esvazia em b: o NCM só é exigido a partir de c
      expect(await campo(c, x, "ncm")).toBeNull();
      expect(await mover(c, x, sc)).toMatchObject({ acao: "fixar", status: sc });
      expect(await mover(c, x, sd)).toMatchObject({ acao: "bloquear_obrigatorio", status: sc, faltando: [OBR] });
      expect(await mover(c, x, se)).toMatchObject({ acao: "bloquear_obrigatorio", status: sc, faltando: [OBR] });
    });
  });

  it("fura_previa_com_config_nova: a prévia de uma configuração PROPOSTA (a) sem a coluna exigida no fluxo [consequência: coluna fora do fluxo não conta] e (b) com a coluna exigida virando manual [teto vira a última automática] segue a mesma conta do aplicar", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const x = await card(c, sa);
      const prop = (cfg: unknown) => rpc(c, "public.kanban_previa_recalculo($1::jsonb)", [JSON.stringify(cfg)], "super");
      const paraDe = (p: any) => p.cards.filter((k: { modelo_id: string }) => k.modelo_id === x).map((k: { para: string }) => k.para);
      // (b) c vira manual: a prévia diz b
      const semC = Object.fromEntries(manuais(sc).map((k) => [k, [REQ]]));
      expect(paraDe(await prop({ kanban_requisitos: semC })), "(b) c manual").toEqual([sb]);
      // (a) o fluxo proposto sem a coluna exigida (c): a exigência some do fluxo e o teto não vale (decisão registrada da Task 2)
      const fluxoSemC = [sa, sb, sd, se].map((k) => ({ key: k, label: k }));
      const reqs = Object.fromEntries([sa, sb, sd, se].map((k) => [k, [REQ]]));
      expect(paraDe(await prop({ status_kanban: fluxoSemC, kanban_requisitos: reqs })), "(a) sem c no fluxo").toEqual([se]);
      // e o aplicar com a config gravada continua com o teto (a prévia é só leitura)
      await motor(c, [x]);
      expect(await statusDe(c, x)).toBe(sc);
    });
  });

  it("fura_super_admin_de_outra_loja: arrastar card de OUTRA loja não acha o card (nao_encontrado) e não grava nada; a conta do limite é sempre a da loja do card", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const outra = await semJwt(c, async () => (await um<{ id: string }>(c, "INSERT INTO public.tenants (nome) VALUES ('ITEST T6B outra loja') RETURNING id")).id);
      const alheio = await semJwt(c, async () => (await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento) VALUES ($1, 'ITEST T6B alheio', 'interno', true, $2) RETURNING id", [outra, sa])).id);
      await expect(mover(c, alheio, sd, "super")).rejects.toMatchObject({ code: "P0002" });
      expect(await statusDe(c, alheio)).toBe(sa);
    });
  });

  /** Roda um comando como `authenticated` (usuário comum) num SAVEPOINT, com o julgamento de posição do COMMIT dentro: "gravou" ou "recusou <código>". */
  const tenta = async (c: Client, sql: string, args: unknown[]): Promise<string> => {
    await entraComo(c, U_COMUM);
    await c.query("SAVEPOINT volta");
    try {
      await c.query("SET LOCAL ROLE authenticated");
      await c.query(sql, args);
      await fechaPosicao(c);
      await c.query("RESET ROLE");
      await c.query("RELEASE SAVEPOINT volta");
      return "gravou";
    } catch (e) {
      await c.query("ROLLBACK TO SAVEPOINT volta");
      await c.query("RELEASE SAVEPOINT volta");
      return `recusou ${(e as { code?: string }).code}`;
    }
  };
  it("fura_card_lancado_arrastar_e_deslancar: arrastar o card LANÇADO para além do limite e depois deslançá-lo não o deixa no kanban em e com o NCM vazio (ou o arrastar bloqueia, ou a volta ao kanban é recusada)", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const l = await card(c, sa, { campos: { lancado: true } });
      const r1 = await mover(c, l, se).catch((e) => ({ acao: `erro ${e.code}`, status: "?" }));
      const v1 = await tenta(c, "SELECT public.lancar_modelo($1::uuid, NULL::date, false)", [l]);
      const lancado = await campo(c, l, "lancado");
      const st = await statusDe(c, l);
      expect(lancado === false && st === se, `lançado: arrastar=${r1.acao}, deslançar=${v1}, lancado=${lancado}, status=${st}`).toBe(false);
      expect(r1.acao, "o arrastar do lançado ALÉM do limite bloqueia (o card lançado tem as condições avaliadas, como na gravação direta)").toBe("bloquear_obrigatorio");
    });
  });

  it("fura_card_sem_ordem_arrastar_e_religar: arrastar o card SEM Ordem para além do limite e depois religar a Ordem não o deixa no kanban em e com o NCM vazio", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const s = await card(c, sa, { ordem: false });
      const r2 = await mover(c, s, se).catch((e) => ({ acao: `erro ${e.code}`, status: "?" }));
      const v2 = await tenta(c, "UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1", [s]);
      const ordem = await campo(c, s, "ordem_criacao_enviada");
      const st2 = await statusDe(c, s);
      expect(ordem === true && st2 === se, `sem Ordem: arrastar=${r2.acao}, religar=${v2}, ordem=${ordem}, status=${st2}`).toBe(false);
    });
  });

  it("fura_card_completo_nao_bloqueia: card completo, lançado ou sem Ordem, nunca é bloqueado pelo obrigatório (o limite é nulo quando nada falta)", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      const l = await card(c, sa, { ncm: NCM1, campos: { lancado: true } });
      const s = await card(c, sa, { ncm: NCM1, ordem: false });
      expect((await mover(c, l, se)).acao).not.toBe("bloquear_obrigatorio");
      expect((await mover(c, s, se)).acao).not.toBe("bloquear_obrigatorio");
    });
  });
});

// ───────────────────────── 7) fura_duas_pessoas: 2 conexões, COMMIT de verdade ─────────────────────────
const PAGINAS = ["criacao_planejamento", "criacao_desenvolvimento"];
describe.skipIf(!RODA)("obrig-saida — fura_duas_pessoas (2 conexões, COMMIT real, cópia local)", () => {
  it("duas pessoas ao mesmo tempo: arrastar × apagar o NCM, nas duas ordens de COMMIT, nunca deixa card além do limite com o obrigatório vazio", async (ctx) => {
    if (RED) ctx.skip();
    const d = destinoDaCorrida();
    if (!d.ok) ctx.skip();
    const adm = await conecta();
    const pronto = (await adm.query(`SELECT position('_obrig_limite_puro(' in prosrc) > 0 AS ok FROM pg_proc WHERE oid = to_regprocedure($1)`, [SIG_KM])).rows[0]?.ok === true;
    if (!pronto) {
      await adm.end();
      ctx.skip(); // a migration não está aplicada DE VERDADE na cópia: quem aplica é o executor, fora do teste
    }
    const marca = `T6BCORRIDA ${Date.now().toString(36)}`;
    const u1 = randomUUID();
    const u2 = randomUUID();
    const cards: string[] = [];
    let c1: Client | null = null;
    let c2: Client | null = null;
    const COLS = "status_kanban, revenda_kanban_colunas, kanban_automatico, kanban_requisitos, obrig_colunas, obrig_exige_envio, modules";
    const cfgAntes = (await adm.query(`SELECT ${COLS} FROM public.tenant_config WHERE tenant_id = $1`, [T])).rows[0];
    const permAntes = (await adm.query("SELECT campos FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T])).rows[0] ?? null;
    const guc = (on: boolean) => adm.query("SELECT set_config('app.kanban_chave', $1, false), set_config('app.kanban_sistema', $2, false)", [on ? "rpc" : "", on ? "teste" : ""]);
    const novoCard = async (status: string, ncm: string | null): Promise<string> => {
      await adm.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: u1, role: "authenticated" })]);
      await adm.query("SELECT set_config('app.kanban_sistema', 'teste', false)");
      try {
        const id = (await adm.query("INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento, ncm) VALUES ($1, $2, 'interno', true, $3, $4) RETURNING id", [T, `${marca} card`, status, ncm])).rows[0].id as string;
        cards.push(id);
        return id;
      } finally {
        await adm.query("SELECT set_config('app.kanban_sistema', '', false)");
        await adm.query("SELECT set_config('request.jwt.claims', '', false)");
      }
    };
    const estado = async (id: string) => (await adm.query("SELECT status_desenvolvimento AS st, ncm FROM public.modelos WHERE id = $1", [id])).rows[0] as { st: string; ncm: string | null };
    try {
      for (const u of [u1, u2]) {
        await adm.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [u, `${u}@t6bcorrida.teste`]);
        await adm.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')", [u, T, `${u}@t6bcorrida.teste`, `${marca} ${u.slice(0, 4)}`]);
        for (const pg of PAGINAS) await adm.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [u, T, pg]);
      }
      await adm.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
      await adm.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, [OBR]]);
      await guc(true);
      await adm.query(
        `UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = '[]'::jsonb, kanban_automatico = true, kanban_requisitos = $4::jsonb,
                obrig_colunas = $3::jsonb, obrig_exige_envio = true, modules = coalesce(modules, '{}'::jsonb) || '{"criacao": true}'::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify(FLUXO5.map((k) => ({ key: k, label: k.toUpperCase() }))), JSON.stringify({ proprio: { [OBR]: sc }, comprado: {} }), JSON.stringify(Object.fromEntries(FLUXO5.map((k) => [k, [REQ]])))],
      );
      await guc(false);
      c1 = await conecta();
      c2 = await conecta();
      await c1.query("SET statement_timeout = '20s'");
      await c2.query("SET statement_timeout = '20s'");
      await entra(c1, u1);
      await entra(c2, u2);
      const pid2 = await pidDe(c2);
      const arrasta = (cn: Client, id: string, para: string) => dispara(cn, "SELECT public.kanban_mover($1::uuid, $2::text) AS r", [id, para]);

      // ordem 1: a pessoa 1 esvazia o NCM em b (nada exigido ali) e AINDA NÃO commitou; a pessoa 2 arrasta para e e espera a linha; depois do COMMIT o card é julgado SEM NCM
      const x = await novoCard(sb, NCM1);
      await c1.query("BEGIN");
      expect((await dispara(c1, "UPDATE public.modelos SET ncm = NULL WHERE id = $1", [x])).ok, "esvaziar o NCM em b passa").toBe(true);
      await c2.query("BEGIN");
      const p2 = arrasta(c2, x, se);
      expect(await esperaBloqueio(adm, pid2), "a pessoa 2 espera a linha da pessoa 1").toBe(true);
      await c1.query("COMMIT");
      const r2 = await p2;
      expect(r2.ok, "o arrastar roda sobre o estado de DEPOIS da pessoa 1").toBe(true);
      // (o COMMIT da pessoa 1 rodou a fila do kanban: o card sem NCM parou em c, o limite; é de lá que o arrastar é julgado)
      if (r2.ok) expect(r2.rows[0].r, JSON.stringify(r2.rows[0].r)).toMatchObject({ acao: "bloquear_obrigatorio", status: sc, faltando: [OBR] });
      await c2.query("ROLLBACK");
      expect(await estado(x)).toEqual({ st: sc, ncm: null });

      // ordem 2: a pessoa 2 arrasta o card completo para e e ainda não commitou; a pessoa 1 tenta esvaziar o NCM e espera; depois do COMMIT o card está em e e a recusa vale
      const y = await novoCard(sb, NCM1);
      await c2.query("BEGIN");
      const r2b = await arrasta(c2, y, se);
      expect(r2b.ok, "o card completo vai para e").toBe(true);
      if (r2b.ok) expect(r2b.rows[0].r, JSON.stringify(r2b.rows[0].r)).toMatchObject({ acao: "soltar", status: se });
      await c1.query("BEGIN");
      const pid1 = await pidDe(c1);
      const p1 = dispara(c1, "UPDATE public.modelos SET ncm = NULL WHERE id = $1", [y]);
      expect(await esperaBloqueio(adm, pid1), "a pessoa 1 espera a linha da pessoa 2").toBe(true);
      await c2.query("COMMIT");
      const r1 = await p1;
      expect(r1.ok, "com o card em e, esvaziar o NCM recusa").toBe(false);
      await c1.query("ROLLBACK");
      expect(await estado(y)).toEqual({ st: se, ncm: NCM1 });
    } finally {
      const falhas: string[] = [];
      for (const cn of [c1, c2]) {
        if (!cn) continue;
        await cn.query("ROLLBACK").catch(() => {});
        await cn.end().catch(() => {});
      }
      const passo = async (nome: string, sql: string, p: unknown[] = []) => adm.query(sql, p as any[]).catch((e: Error) => falhas.push(`${nome}: ${e.message}`));
      await adm.query("SELECT set_config('request.jwt.claims', '', false)").catch(() => {});
      await passo("historico", "DELETE FROM public.modelo_kanban_historico WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("snapshot", "DELETE FROM public.kanban_snapshot WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("filas custo", "DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("filas kanban", "DELETE FROM public.kanban_recalculo_fila WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("auditoria", "DELETE FROM public.audit_log WHERE modelo_id = ANY($1::uuid[]) OR registro_id = ANY($1::uuid[])", [cards]);
      await passo("cards", "DELETE FROM public.modelos WHERE id = ANY($1::uuid[])", [cards]);
      await passo("permissoes", "DELETE FROM public.user_permissions WHERE user_id = ANY($1::uuid[])", [[u1, u2]]);
      await passo("users", "DELETE FROM public.users WHERE id = ANY($1::uuid[])", [[u1, u2]]);
      await passo("auth.users", "DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [[u1, u2]]);
      await guc(true).catch(() => {});
      await passo(
        "tenant_config",
        `UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = $3::jsonb, kanban_automatico = $4, kanban_requisitos = $5::jsonb, obrig_colunas = $6::jsonb, obrig_exige_envio = $7, modules = $8::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify(cfgAntes.status_kanban), JSON.stringify(cfgAntes.revenda_kanban_colunas), cfgAntes.kanban_automatico, JSON.stringify(cfgAntes.kanban_requisitos), JSON.stringify(cfgAntes.obrig_colunas), cfgAntes.obrig_exige_envio, JSON.stringify(cfgAntes.modules)],
      );
      await guc(false).catch(() => {});
      await passo("permitidos", "DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
      if (permAntes) await passo("permitidos volta", "INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, permAntes.campos]);
      const sobrou = (await adm.query("SELECT count(*) AS n FROM public.modelos WHERE nome LIKE $1", [`${marca}%`]).catch(() => ({ rows: [{ n: "?" }] }))).rows[0].n;
      await adm.end().catch(() => {});
      expect(falhas, "a limpeza não falhou").toEqual([]);
      expect(String(sobrou), "nada da corrida sobrou").toBe("0");
    }
  }, 90_000);
});

// ───────────────────────── 8) o tempo ─────────────────────────
describe.skipIf(!RODA)("obrig-saida — tempo (Step 6)", () => {
  const registra = (linha: string) => {
    if (process.env.T6B_TEMPOS) appendFileSync(process.env.T6B_TEMPOS, linha);
  };
  for (const auto of [false, true]) {
    it(`tempo_editar_cards_em_massa kanban automático ${auto ? "LIGADO" : "DESLIGADO"}: 300 cards num grupo (patch da Categoria: o caso que roda a REF por linha), regra ativa, cards completos, menos de 5 s (o critério do plano; medido ~3,2 s ligado e ~1,1 s desligado com a 998600, ~5,9 s e ~2,7 s sem ela)`, async () => {
      await withTx(async (c) => {
        await cena(c, lojaK(FLUXO5, { kanbanAuto: auto }));
        const cad = await criarCadastros(c);
        await c.query("SELECT set_config('app.kanban_sistema', 'teste', true)");
        const ids = (await semJwt(c, () => c.query(
          `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento, estilista_id)
           SELECT $1, 'ITEST T6B massa ' || g, 'interno', true, $2, $3 FROM generate_series(1, 300) g RETURNING id`, [T, sc, cad.colab]))).rows.map((r) => r.id as string);
        await semJwt(c, () => c.query("UPDATE public.modelos SET ncm = $2 WHERE id = ANY($1::uuid[])", [ids, NCM1]));
        await c.query("SELECT set_config('app.kanban_sistema', '', true)");
        await c.query("SET CONSTRAINTS ALL IMMEDIATE");
        await c.query("SET CONSTRAINTS ALL DEFERRED");
        await entraComo(c, U_COMUM);
        await c.query("SAVEPOINT tempo");
        await c.query("SET LOCAL ROLE authenticated");
        const t0 = performance.now();
        const r = await c.query("SELECT public.editar_cards_em_massa($1::jsonb) AS r", [JSON.stringify([{ ids, patch: { categoria_principal_id: cad.cat1 } }])]);
        await c.query("SET CONSTRAINTS ALL IMMEDIATE");
        const ms = performance.now() - t0;
        await c.query("SET CONSTRAINTS ALL DEFERRED");
        await c.query("RESET ROLE");
        await c.query("RELEASE SAVEPOINT tempo");
        expect(r.rows[0].r).toBe(300);
        const linha = `tempo_editar_cards_em_massa red=${RED ? 1 : 0} kanban_automatico=${auto ? "ligado" : "desligado"} ms=${Math.round(ms)}\n`;
        registra(linha);
        expect(ms, linha).toBeLessThan(5_000);
      });
    }, 60_000);
  }

  it("tempo_fila_e_derivar_lote: 300 cards parados pelo teto, a fila inteira e a derivação do lote", async () => {
    await withTx(async (c) => {
      await cena(c, lojaK(FLUXO5));
      await c.query("SELECT set_config('app.kanban_sistema', 'teste', true)");
      const ids = (await semJwt(c, () => c.query(
        `INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento)
         SELECT $1, 'ITEST T6B fila ' || g, 'interno', true, $2 FROM generate_series(1, 300) g RETURNING id`, [T, sa]))).rows.map((r) => r.id as string);
      await c.query("SELECT set_config('app.kanban_sistema', '', true)");
      const t0 = performance.now();
      await c.query("SELECT count(*) FROM public._kanban_derivar_lote($1, $2::uuid[])", [T, ids]);
      const msDeriva = performance.now() - t0;
      await c.query("DELETE FROM public.kanban_recalculo_fila WHERE tenant_id = $1", [T]);
      await c.query("INSERT INTO public.kanban_recalculo_fila (modelo_id, tenant_id) SELECT unnest($1::uuid[]), $2", [ids, T]);
      const t1 = performance.now();
      await fluxaFila(c, 300);
      const msFila = performance.now() - t1;
      registra(`tempo_fila_e_derivar_lote red=${RED ? 1 : 0} derivar_ms=${Math.round(msDeriva)} fila_ms=${Math.round(msFila)}\n`);
      expect(msDeriva).toBeLessThan(3_000);
      expect(msFila).toBeLessThan(6_500);
    });
  }, 60_000);
});
