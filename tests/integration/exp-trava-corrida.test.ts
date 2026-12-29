/**
 * Recebimento confirmado trava as etapas anteriores (Deploy F / 71o, migration 20261231999930): CORRIDA com 2 (e 3) conexoes REAIS, dados COMMITADOS.
 *
 * Diferente de `exp-trava.test.ts` (tudo em `withTx`, uma conexao so), aqui cada lado e uma conexao propria com a sua transacao e COMMIT de verdade, porque a corrida que a trava fecha so existe
 * entre transacoes que se enxergam so depois do commit: o Confirmar e o Salvar do PCP/do card/da origem leem o estado um do outro DEPOIS de esperar a chave (READ COMMITTED).
 *
 * Os dados ficam numa LOJA DESCARTAVEL ("ITEST EXP CORRIDA ..."), criada por caso e apagada no `finally` pela `_wipe_tenant_core(loja, true)` (a mesma do Reset/Excluir loja) mais as tabelas
 * filhas sem `tenant_id`; o caso termina conferindo que nenhuma tabela guarda mais nada da loja. Sobra de uma rodada que morreu no meio sai no `beforeAll` (pelo prefixo do nome).
 * A Loja Teste e as outras lojas da copia nao sao tocadas. SO na copia local (`ehBancoLocal`). A 999930 tem de estar VIVA na copia: sem ela a corrida nao prova nada e o arquivo FALHA.
 *
 * Rodar UM arquivo por vez, com caminho literal:
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/exp-trava-corrida.test.ts --no-file-parallelism
 *
 * Espera = a conexao do lado que chegou depois fica parada numa trava (`pg_stat_activity.wait_event_type = 'Lock'`, lida por uma 3a conexao), nunca um `sleep` adivinhando.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { dbUrl, ehBancoLocal, hasDb, um } from "./db";
import { MSG_CONFIRMADO, MSG_PRE, blocosDoBanco, cabecalhoDoBanco, expTravaViva, linhasAtivas, palcoExpTrava, payloadDaTela, type OpcPalco, type PalcoExp } from "./exp-trava-helpers";

const RODA = hasDb && ehBancoLocal();
const T_CASO = 120_000;
const PREFIXO = "ITEST EXP CORRIDA";

const dorme = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const codigoDe = (r: Resultado) => (r.ok ? "ok" : r.code);

type Resultado = { ok: true; rows: any[] } | { ok: false; code: string; msg: string };
/** Espera a consulta terminar e vira dado: sucesso (linhas) ou erro (codigo SQLSTATE + mensagem). */
const desfecho = (p: Promise<{ rows: any[] }>): Promise<Resultado> =>
  p.then(
    (r) => ({ ok: true as const, rows: r.rows }),
    (e: any) => ({ ok: false as const, code: String(e?.code ?? ""), msg: String(e?.message ?? e) }),
  );

interface Sessao {
  c: Client;
  pid: number;
  uid: string | null;
}

/**
 * Uma conexao com a sua transacao aberta (BEGIN) ate o `commita`/`rollback`. Com `uid`: como o `authenticated` do PostgREST com o JWT dele (a RLS vale), como as RPCs da tela;
 * sem `uid`: como dono do banco, sem claims (caminho que nao passa por RPC, ex.: o UPDATE direto de `modelos.origem`).
 */
async function abre(uid: string | null): Promise<Sessao> {
  const c = new Client({ connectionString: dbUrl(), ssl: false });
  await c.connect();
  const pid = (await c.query("SELECT pg_backend_pid() AS p")).rows[0].p as number; // lido ANTES (a conexao ocupada enfileira consultas)
  await c.query("BEGIN");
  await c.query("SET LOCAL lock_timeout = '40s'");
  if (uid) {
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
    await c.query("SET LOCAL ROLE authenticated");
  }
  return { c, pid, uid };
}
const commita = async (s: Sessao) => void (await s.c.query("COMMIT"));
const desfaz = async (s: Sessao) => void (await s.c.query("ROLLBACK").catch(() => {}));
const fecha = async (...ss: Sessao[]) => {
  for (const s of ss) {
    await s.c.query("ROLLBACK").catch(() => {});
    await s.c.end().catch(() => {});
  }
};

/** O `pid` esta PARADO numa trava? Devolve o tipo da trava (`advisory`, `transactionid`, `tuple`...) ou null se nao parou em `ms`. A consulta vai por OUTRA conexao (`obs`). */
async function parouEm(obs: Client, pid: number, ms = 8000): Promise<string | null> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = await obs.query(
      `SELECT l.locktype FROM pg_stat_activity a JOIN pg_locks l ON l.pid = a.pid AND NOT l.granted
        WHERE a.pid = $1 AND a.wait_event_type = 'Lock' ORDER BY l.locktype LIMIT 1`,
      [pid],
    );
    if (r.rows[0]) return r.rows[0].locktype as string;
    await dorme(25);
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------- as chamadas, como a tela faz (so o SQL; a conexao e quem decide o momento)
const SQL_CONFIRMA = "SELECT public.salvar_cq($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb, $5::boolean, $6::jsonb)";
const argsConfirma = (cadId: string, confirmar = true) => [cadId, JSON.stringify({ observacoes_cq: null }), "[]", "[]", confirmar, null];
const confirma = (s: Sessao, p: PalcoExp) => s.c.query(SQL_CONFIRMA, argsConfirma(p.cadId));

const SQL_SERVICOS = "SELECT public.salvar_terceirizados($1::uuid, $2::jsonb, $3::text, $4::jsonb)";
/** `salvar_terceirizados` com o payload da tela (estado completo lido do banco COMMITADO por `obs`), `muda` mexe nos blocos. A leitura e feita ANTES de qualquer lado segurar trava: e a tela aberta. */
async function salvaServicos(s: Sessao, obs: Client, p: PalcoExp, muda: (blocos: any[]) => any[]) {
  const { blocos, revBase } = payloadDaTela(await linhasAtivas(obs, p.cadId));
  return s.c.query(SQL_SERVICOS, [p.cadId, JSON.stringify(muda(blocos)), null, JSON.stringify(revBase)]);
}
const trocaBloco = (id: string | null, f: (b: any) => any) => (blocos: any[]) => blocos.map((b) => (b.id === id ? f(b) : b));

const SQL_CARD = "SELECT public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::integer, $4::jsonb, $5::jsonb, $6::jsonb, NULL, NULL, NULL, '{}'::jsonb, NULL) AS r";
/** `salvar_card_planejamento` mexendo no TECIDO do card (ramo `_bom`; `_cad` e `_etiquetas` nulos), como a tela do Planejamento. A tela le o card COMMITADO antes. */
async function salvaCardTecido(s: Sessao, obs: Client, p: PalcoExp, consumo: number) {
  const header = await cabecalhoDoBanco(obs, p.modeloId);
  const b = await blocosDoBanco(obs, p.modeloId);
  b.bom.tecidos[0].consumo = consumo;
  const rev = Number((await um<{ rev: string }>(obs, "SELECT rev FROM public.modelos WHERE id = $1", [p.modeloId])).rev);
  return s.c.query(SQL_CARD, [p.modeloId, JSON.stringify(header), rev, JSON.stringify(b.bom), null, null]);
}

// ---------------------------------------------------------------------------------------------------------------- loja descartavel
let adm: Client; // conexao propria, SEM transacao (autocommit), como dono: semeia, observa e limpa
const lojasVivas = new Set<string>();

async function criaLoja(): Promise<string> {
  const nome = `${PREFIXO} ${randomUUID().slice(0, 8)}`;
  const id = (await um<{ id: string }>(adm, "INSERT INTO public.tenants (nome) VALUES ($1) RETURNING id", [nome])).id; // o gatilho cria a `tenant_config`
  lojasVivas.add(id);
  return id;
}

/** Palco COMMITADO na loja descartavel (cada INSERT do palco e um comando em autocommit). */
async function palco(loja: string, o: OpcPalco = {}): Promise<PalcoExp> {
  return palcoExpTrava(adm, { ...o, loja });
}

/** Tabelas do `public` (nao views) que tem a coluna `col`. */
async function tabelasComColuna(col: string): Promise<string[]> {
  return (
    await adm.query(
      `SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
        WHERE c.table_schema = 'public' AND c.column_name = $1 ORDER BY c.table_name`,
      [col],
    )
  ).rows.map((r) => r.table_name as string);
}

/** Apaga a loja descartavel e tudo o que ela criou; devolve as sobras (vazio = limpo). Tudo numa transacao so, `session_replication_role = replica` (sem gatilho, sem cascata: por isso as filhas sem `tenant_id` saem primeiro). */
async function apagaLoja(loja: string): Promise<string[]> {
  const cads = (await adm.query("SELECT id FROM public.cad WHERE tenant_id = $1", [loja])).rows.map((r) => r.id as string);
  const modelos = (await adm.query("SELECT id FROM public.modelos WHERE tenant_id = $1", [loja])).rows.map((r) => r.id as string);
  const users = (await adm.query("SELECT id FROM public.users WHERE tenant_id = $1", [loja])).rows.map((r) => r.id as string);
  const porCad = await tabelasComColuna("cad_id");
  const porModelo = await tabelasComColuna("modelo_id");
  await adm.query("BEGIN");
  try {
    await adm.query("SET LOCAL session_replication_role = replica");
    for (const t of porCad) await adm.query(`DELETE FROM public."${t}" WHERE cad_id = ANY($1::uuid[])`, [cads]);
    for (const t of porModelo) await adm.query(`DELETE FROM public."${t}" WHERE modelo_id = ANY($1::uuid[])`, [modelos]);
    await adm.query("SELECT public._wipe_tenant_core($1::uuid, true)", [loja]);
    await adm.query("DELETE FROM public.tenants WHERE id = $1", [loja]);
    if (users.length > 0) await adm.query("DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [users]);
    await adm.query("COMMIT");
  } catch (e) {
    await adm.query("ROLLBACK").catch(() => {});
    throw e;
  }
  lojasVivas.delete(loja);
  // conferencia: nada da loja sobrou em tabela nenhuma
  const sobras: string[] = [];
  for (const t of await tabelasComColuna("tenant_id")) {
    const n = (await um<{ n: number }>(adm, `SELECT count(*)::int AS n FROM public."${t}" WHERE tenant_id = $1`, [loja])).n;
    if (n > 0) sobras.push(`${t}.tenant_id=${n}`);
  }
  for (const t of porCad) {
    const n = (await um<{ n: number }>(adm, `SELECT count(*)::int AS n FROM public."${t}" WHERE cad_id = ANY($1::uuid[])`, [cads])).n;
    if (n > 0) sobras.push(`${t}.cad_id=${n}`);
  }
  for (const t of porModelo) {
    const n = (await um<{ n: number }>(adm, `SELECT count(*)::int AS n FROM public."${t}" WHERE modelo_id = ANY($1::uuid[])`, [modelos])).n;
    if (n > 0) sobras.push(`${t}.modelo_id=${n}`);
  }
  const l = (await um<{ n: number }>(adm, "SELECT count(*)::int AS n FROM public.tenants WHERE id = $1", [loja])).n;
  if (l > 0) sobras.push("tenants=1");
  if (users.length > 0) {
    const n = (await um<{ n: number }>(adm, "SELECT count(*)::int AS n FROM auth.users WHERE id = ANY($1::uuid[])", [users])).n;
    if (n > 0) sobras.push(`auth.users=${n}`);
  }
  return sobras;
}

/** Roda um caso numa loja descartavel nova: o `finally` fecha as conexoes e apaga a loja; sobra de limpeza falha o caso (depois do erro do proprio caso, se houve). */
async function emLoja(fn: (loja: string) => Promise<void>): Promise<void> {
  const loja = await criaLoja();
  let falha: unknown;
  try {
    await fn(loja);
  } catch (e) {
    falha = e;
  }
  const sobras = await apagaLoja(loja);
  if (falha) throw falha;
  expect(sobras, "a limpeza da loja descartavel deixou sobra").toEqual([]);
}

const cqStatus = async (cadId: string) => (await adm.query("SELECT status FROM public.controle_qualidade WHERE cad_id = $1", [cadId])).rows[0]?.status as string | undefined;
const origemDe = async (modeloId: string) => (await um<{ origem: string }>(adm, "SELECT origem FROM public.modelos WHERE id = $1", [modeloId])).origem;
const preBlocos = async (cadId: string) =>
  (
    await adm.query(
      `SELECT pt.id, pt.quantidade_enviada, pt.data_entregue::text AS data_entregue, pt.data_prevista::text AS data_prevista FROM public.producao_terceirizados pt
         JOIN public.categorias_terceirizado ct ON ct.id = pt.categoria_terceirizado_id
        WHERE pt.cad_id = $1 AND pt.ativo AND ct.etapa = 'ate_costura' ORDER BY pt.created_at, pt.id`,
      [cadId],
    )
  ).rows;

// ---------------------------------------------------------------------------------------------------------------- os casos
describe.skipIf(!RODA)("exp-trava-corrida: 2 conexoes reais, dados commitados numa loja descartavel (Deploy F / 71o, 999930)", () => {
  beforeAll(async () => {
    adm = new Client({ connectionString: dbUrl(), ssl: false });
    await adm.connect();
    // a 999930 tem de estar VIVA (commitada) na copia: sem ela a corrida passaria sem provar nada
    expect(await expTravaViva(adm), "a 999930 nao esta viva na copia local: aplique a ida (fn_exp_trava_servico ausente ou no NEUTRO)").toBe(true);
    // sobra de uma rodada que morreu no meio (pelo prefixo do nome da loja)
    for (const r of (await adm.query("SELECT id FROM public.tenants WHERE nome LIKE $1", [PREFIXO + "%"])).rows) {
      expect(await apagaLoja(r.id as string), "sobra de rodada anterior").toEqual([]);
    }
  }, T_CASO);

  afterAll(async () => {
    if (!adm) return;
    for (const loja of [...lojasVivas]) await apagaLoja(loja).catch(() => {});
    await adm.end().catch(() => {});
  }, T_CASO);

  it(
    "corrida_confirmar_x_pcp: PCP segura o Salvar aberto -> o Confirmar ESPERA; PCP commita -> Confirmar conclui sobre o servico novo; se o Salvar do PCP desfinalizou o servico, o Confirmar e recusado com exp_pre_nao_finalizado:",
    async () => {
      await emLoja(async (loja) => {
        // (a) o Salvar do PCP DESFINALIZA o servico ate a costura (tira a data de entrega): o Confirmar que esperou le o estado novo e recusa
        {
          const p = await palco(loja);
          const pcp = await abre(p.editor);
          const exp = await abre(p.editor);
          try {
            ok(await desfecho(salvaServicos(pcp, adm, p, trocaBloco(p.preId, (b) => ({ ...b, data_entregue: null })))));
            expect((await preBlocos(p.cadId))[0].data_entregue, "o Salvar do PCP ainda nao commitou: o banco commitado nao mudou").not.toBeNull();
            const pe = desfecho(confirma(exp, p));
            const trava = await parouEm(adm, exp.pid);
            expect(trava, "o Confirmar tinha de ESPERAR o Salvar do PCP (chave do CAD)").toBe("advisory");
            await commita(pcp);
            const r = await pe;
            expect(r.ok, "o Confirmar tinha de ser recusado: o servico foi desfinalizado pelo Salvar do PCP").toBe(false);
            if (!r.ok) {
              expect(r.msg).toMatch(MSG_PRE);
              expect(r.code).toBe("P0001");
            }
            await desfaz(exp);
            expect(await cqStatus(p.cadId), "recusado: o CQ segue pendente").toBe("pendente");
            expect((await preBlocos(p.cadId))[0].data_entregue, "o Salvar do PCP commitou: a data de entrega saiu").toBeNull();
          } finally {
            await fecha(pcp, exp);
          }
        }
        // (b) o Salvar do PCP so ACRESCENTA um servico ate a costura ja finalizado e muda uma data: o Confirmar espera, conclui, e o servico novo esta la
        {
          const p = await palco(loja);
          const pcp = await abre(p.editor);
          const exp = await abre(p.editor);
          try {
            ok(
              await desfecho(
                salvaServicos(pcp, adm, p, (bl) => [
                  ...bl.map((b) => (b.id === p.preId ? { ...b, data_prevista: "2026-12-15" } : b)),
                  { ...bl.find((b) => b.id === p.preId), id: null, categoria_terceirizado_id: p.catPre2 },
                ]),
              ),
            );
            const pe = desfecho(confirma(exp, p));
            expect(await parouEm(adm, exp.pid), "o Confirmar tinha de ESPERAR o Salvar do PCP").toBe("advisory");
            await commita(pcp);
            ok(await pe);
            await commita(exp);
            expect(await cqStatus(p.cadId)).toBe("confirmado");
            const bl = await preBlocos(p.cadId);
            expect(bl.length, "o servico novo do Salvar do PCP esta no CAD confirmado").toBe(2);
            expect(bl.some((b) => b.data_prevista === "2026-12-15")).toBe(true);
          } finally {
            await fecha(pcp, exp);
          }
        }
      });
    },
    T_CASO,
  );

  it(
    "corrida_pcp_x_confirmar: Confirmar aberto -> o Salvar do PCP ESPERA e, liberado, e recusado com exp_recebimento_confirmado: (tela com versao velha: conflito_versao: antes)",
    async () => {
      await emLoja(async (loja) => {
        // (a) o Salvar do PCP sem controle de versao (`_rev_base` nulo: o chamador que nao le a versao, como o Salvar antigo e as integracoes): quem barra e a TRAVA, com a mensagem da trava
        {
          const p = await palco(loja);
          const exp = await abre(p.editor);
          const pcp = await abre(p.editor);
          try {
            ok(await desfecho(confirma(exp, p))); // o Confirmar aberto (ainda nao commitado)
            const { blocos } = payloadDaTela(await linhasAtivas(adm, p.cadId));
            const novo = blocos.map((b) => (b.id === p.preId ? { ...b, quantidade_enviada: b.quantidade_enviada + 1 } : b));
            const pe = desfecho(pcp.c.query(SQL_SERVICOS, [p.cadId, JSON.stringify(novo), null, null]));
            expect(await parouEm(adm, pcp.pid), "o Salvar do PCP tinha de ESPERAR o Confirmar (chave do CAD)").toBe("advisory");
            await commita(exp);
            const r = await pe;
            expect(r.ok, "o Salvar do PCP tinha de ser recusado: o recebimento foi confirmado enquanto ele esperava").toBe(false);
            if (!r.ok) expect(r.msg).toMatch(MSG_CONFIRMADO);
            await desfaz(pcp);
            expect(await cqStatus(p.cadId)).toBe("confirmado");
            expect((await preBlocos(p.cadId))[0].quantidade_enviada, "a recusa nao gravou nada").toBe(20);
          } finally {
            await fecha(exp, pcp);
          }
        }
        // (b) a tela do PCP aberta ANTES do Confirmar (versao do bloco de antes): o Confirmar commita e sobe a versao do bloco-fonte; o Salvar velho cai no conflito de versao (barra antes da trava, nada grava);
        // a tela recarregada, ao salvar de novo, cai na trava (segunda parte)
        {
          const p = await palco(loja);
          const exp = await abre(p.editor);
          const pcp = await abre(p.editor);
          try {
            ok(await desfecho(confirma(exp, p)));
            const pe = desfecho(salvaServicos(pcp, adm, p, trocaBloco(p.preId, (b) => ({ ...b, quantidade_enviada: b.quantidade_enviada + 1 }))));
            expect(await parouEm(adm, pcp.pid)).toBe("advisory");
            await commita(exp);
            const r = await pe;
            expect(r.ok).toBe(false);
            if (!r.ok) expect(r.msg).toMatch(/^conflito_versao:/);
            await desfaz(pcp);
            expect((await preBlocos(p.cadId))[0].quantidade_enviada, "a recusa nao gravou nada").toBe(20);
          } finally {
            await fecha(exp, pcp);
          }
          const recarregada = await abre(p.editor);
          try {
            const r = await desfecho(salvaServicos(recarregada, adm, p, trocaBloco(p.preId, (b) => ({ ...b, quantidade_enviada: b.quantidade_enviada + 1 }))));
            expect(r.ok, "tela recarregada, recebimento confirmado: a trava recusa").toBe(false);
            if (!r.ok) expect(r.msg).toMatch(MSG_CONFIRMADO);
          } finally {
            await fecha(recarregada);
          }
        }
      });
    },
    T_CASO,
  );

  it(
    "sem impasse: salvar_cq x aprovar M.O. x salvar_terceirizados no mesmo CAD nao da 40P01",
    async () => {
      await emLoja(async (loja) => {
        const p = await palco(loja);
        // 1 linha de M.O. pendente (valor > 0) ligada ao bloco ate a costura: o aprovar grava o preco no bloco (a mesma linha que o Confirmar e o Salvar do PCP disputam)
        const linha = (
          await um<{ id: string }>(
            adm,
            "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor) VALUES ($1, $2, $3, 7.5) RETURNING id",
            [loja, p.modeloId, p.catPre],
          )
        ).id;
        // volta o palco ao estado de largada, como dono e SEM gatilho (o gatilho da aprovacao de M.O. exige JWT de quem aprova): CQ pendente, linha de M.O. pendente, bloco sem preco
        const reseta = async () => {
          await adm.query("BEGIN");
          try {
            await adm.query("SET LOCAL session_replication_role = replica");
            await adm.query("UPDATE public.controle_qualidade SET status = 'pendente' WHERE cad_id = $1", [p.cadId]);
            await adm.query("UPDATE public.modelo_servico_mo SET aprovado = NULL, motivo_reprovacao = NULL WHERE id = $1", [linha]);
            await adm.query("UPDATE public.producao_terceirizados SET mo_linha_id = $2, preco_metro_unidade = NULL WHERE id = $1", [p.preId, linha]);
            await adm.query("COMMIT");
          } catch (e) {
            await adm.query("ROLLBACK").catch(() => {});
            throw e;
          }
        };
        // as 3 chamadas, cada uma na sua conexao e com o seu COMMIT; a ordem de largada gira pelas 6 permutacoes, 2 voltas (12 rodadas)
        const ordens = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
        const codigos: string[] = [];
        for (let rodada = 0; rodada < 12; rodada++) {
          await reseta();
          const ordem = ordens[rodada % 6];
          const { blocos, revBase } = payloadDaTela(await linhasAtivas(adm, p.cadId));
          const chamadas: Array<() => Promise<Resultado>> = [
            // 0 = Confirmar (Expedicao)
            async () => {
              const s = await abre(p.editor);
              try {
                const r = await desfecho(confirma(s, p));
                if (r.ok) await commita(s);
                return r;
              } finally {
                await fecha(s);
              }
            },
            // 1 = aprovar a M.O. (grava o preco no bloco)
            async () => {
              const s = await abre(p.editor);
              try {
                const r = await desfecho(s.c.query("SELECT public.aprovar_servico_mo($1::uuid, $2::uuid, true, NULL)", [p.modeloId, linha]));
                if (r.ok) await commita(s);
                return r;
              } finally {
                await fecha(s);
              }
            },
            // 2 = Salvar do PCP (so a observacao do bloco de pos-costura, que a trava nunca recusa)
            async () => {
              const s = await abre(p.editor);
              try {
                const r = await desfecho(
                  s.c.query(SQL_SERVICOS, [p.cadId, JSON.stringify(blocos.map((b) => (b.id === p.posId ? { ...b, observacao: `rodada ${rodada}` } : b))), null, JSON.stringify(revBase)]),
                );
                if (r.ok) await commita(s);
                return r;
              } finally {
                await fecha(s);
              }
            },
          ];
          const resultados = await Promise.all(
            ordem.map(async (i, pos) => {
              await dorme(pos * 15);
              return [i, await chamadas[i]()] as const;
            }),
          );
          for (const [i, r] of resultados) {
            const cod = `${["confirmar", "aprovar", "pcp"][i]}:${codigoDe(r)}`;
            codigos.push(cod);
            expect(r.ok || (r.code !== "40P01" && r.code !== "55P03"), `rodada ${rodada}, ${cod}: impasse ou espera estourada (${r.ok ? "" : r.msg})`).toBe(true);
          }
        }
        // nenhum 40P01/55P03 em 36 chamadas, e todas terminam: o Confirmar e o aprovar sempre `ok`; o Salvar do PCP `ok` ou, se a tela dele ficou com a versao velha porque o Confirmar/o aprovar
        // commitou antes (sobem a versao do bloco), `P0409` (conflito de versao: recusa de negocio, nada grava). Erro tecnico (impasse, espera estourada, outro codigo) falha.
        expect(codigos.length).toBe(36);
        for (const cod of codigos) expect(cod, "desfecho de cada chamada").toMatch(/^(confirmar:ok|aprovar:ok|pcp:ok|pcp:P0409)$/);
        expect(codigos.filter((c) => c === "pcp:ok").length, "o Salvar do PCP precisa ter passado em alguma rodada (senao o PCP nunca entrou na disputa)").toBeGreaterThan(0);
      });
    },
    T_CASO * 2,
  );

  it(
    "corrida_card_x_confirmar: Salvar do card mudando material aberto -> o Confirmar ESPERA (mesma chave do CAD); na ordem inversa o card e recusado",
    async () => {
      await emLoja(async (loja) => {
        // (a) o card salva primeiro (aberto): o Confirmar espera, conclui depois, e o material novo esta gravado
        {
          const p = await palco(loja);
          const card = await abre(p.editor);
          const exp = await abre(p.editor);
          try {
            ok(await desfecho(salvaCardTecido(card, adm, p, 9)));
            const pe = desfecho(confirma(exp, p));
            expect(await parouEm(adm, exp.pid), "o Confirmar tinha de ESPERAR o Salvar do card").not.toBeNull();
            await commita(card);
            ok(await pe);
            await commita(exp);
            expect(await cqStatus(p.cadId)).toBe("confirmado");
            const c = (await um<{ consumo: string }>(adm, "SELECT consumo::text AS consumo FROM public.modelo_tecidos WHERE modelo_id = $1", [p.modeloId])).consumo;
            expect(Number(c), "o material mudou ANTES de confirmar: vale").toBe(9);
          } finally {
            await fecha(card, exp);
          }
        }
        // (b) o Confirmar vai primeiro (aberto): o Salvar do card espera e, liberado, e recusado; o material fica como estava
        {
          const p = await palco(loja);
          const exp = await abre(p.editor);
          const card = await abre(p.editor);
          try {
            ok(await desfecho(confirma(exp, p)));
            const pe = desfecho(salvaCardTecido(card, adm, p, 9));
            expect(await parouEm(adm, card.pid), "o Salvar do card tinha de ESPERAR o Confirmar").not.toBeNull();
            await commita(exp);
            const r = await pe;
            expect(r.ok, "o Salvar do card tinha de ser recusado: o recebimento foi confirmado enquanto ele esperava").toBe(false);
            if (!r.ok) expect(r.msg).toMatch(MSG_CONFIRMADO);
            await desfaz(card);
            expect(await cqStatus(p.cadId)).toBe("confirmado");
            const c = (await um<{ consumo: string }>(adm, "SELECT consumo::text AS consumo FROM public.modelo_tecidos WHERE modelo_id = $1", [p.modeloId])).consumo;
            expect(Number(c), "a recusa nao gravou o material").toBe(1.5);
          } finally {
            await fecha(exp, card);
          }
        }
      });
    },
    T_CASO,
  );

  it(
    "corrida_origem_x_confirmar: 1o o Confirmar -> a troca de origem revenda->interno ESPERA a linha do card e e recusada; 1o a troca -> o Confirmar ESPERA e e recusado (interno sem servico finalizado)",
    async () => {
      await emLoja(async (loja) => {
        // (a) Confirmar de REVENDA aberto (segura a linha de `modelos` com FOR SHARE): o UPDATE direto da origem (caminho que NAO pega a chave do CAD) espera, e depois e recusado
        {
          const p = await palco(loja, { origem: "revenda", preFinalizado: false });
          const exp = await abre(p.editor);
          const dono = await abre(null);
          try {
            ok(await desfecho(confirma(exp, p)));
            const pe = desfecho(dono.c.query("UPDATE public.modelos SET origem = 'interno' WHERE id = $1", [p.modeloId]));
            const trava = await parouEm(adm, dono.pid);
            expect(["transactionid", "tuple"], "a troca de origem tinha de ESPERAR a linha do card (travada pelo Confirmar), nao a chave do CAD").toContain(trava);
            await commita(exp);
            const r = await pe;
            expect(r.ok, "a troca de origem tinha de ser recusada: o recebimento foi confirmado enquanto ela esperava").toBe(false);
            if (!r.ok) expect(r.msg).toMatch(MSG_CONFIRMADO);
            await desfaz(dono);
            expect(await cqStatus(p.cadId)).toBe("confirmado");
            expect(await origemDe(p.modeloId), "o produto segue revenda").toBe("revenda");
          } finally {
            await fecha(exp, dono);
          }
        }
        // (b) a troca de origem revenda->interno vai primeiro (aberta): o Confirmar espera a linha do card e, liberado, le a origem NOVA: interno sem servico finalizado e recusado (E3)
        {
          const p = await palco(loja, { origem: "revenda", preFinalizado: false });
          const dono = await abre(null);
          const exp = await abre(p.editor);
          try {
            ok(await desfecho(dono.c.query("UPDATE public.modelos SET origem = 'interno' WHERE id = $1", [p.modeloId])));
            const pe = desfecho(confirma(exp, p));
            const trava = await parouEm(adm, exp.pid);
            expect(["transactionid", "tuple"], "o Confirmar tinha de ESPERAR a linha do card (travada pela troca de origem)").toContain(trava);
            await commita(dono);
            const r = await pe;
            expect(r.ok, "o Confirmar tinha de ser recusado: depois da troca o produto e interno e o servico ate a costura nao esta finalizado").toBe(false);
            if (!r.ok) expect(r.msg).toMatch(MSG_PRE);
            await desfaz(exp);
            expect(await cqStatus(p.cadId), "recusado: o CQ segue pendente").toBe("pendente");
            expect(await origemDe(p.modeloId)).toBe("interno");
          } finally {
            await fecha(dono, exp);
          }
        }
      });
    },
    T_CASO,
  );
});

function ok(r: Resultado): any[] {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg}`);
  return r.rows;
}
