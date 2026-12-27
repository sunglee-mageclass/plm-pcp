/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 4 (banco): a TRAVA nas gravações DIRETAS (PostgREST) de dados e de mudança de coluna.
 * Migration `supabase/migrations/20261231996000_obrig_trava_direta.sql` + inversos `_down` / `_down_drop` em `supabase/rollback/`.
 * Plano: `docs/superpowers/plans/2026-12-24-campos-obrigatorios.md` (Task 4 e as seções 7.5 / 7.5b); tarefa: `.superpowers/sdd/2026-12-24-campos-obrigatorios/task-4-brief.md` + `task-4-coordenador.md`.
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local, exceto o caso de DUAS PESSOAS ao mesmo tempo (precisa de COMMIT real em 2 conexões: bloco `fura_duas_pessoas`, molde do `lacrado-corrida-helpers`).
 * A gravação direta roda como `authenticated` (o PostgREST), com JWT de um usuário COMUM da Loja Teste (ou do super admin). `criarCard` do helper roda como dono (sem `SET ROLE`): o gatilho nem o vê.
 * Fluxo da maioria dos testes (a..e): desenho_tecnico, em_negociacao, em_modelagem (c), em_pilotagem, aprovado; NCM exigido a partir de `c`. Os testes do Reprovado usam o fluxo com ele DENTRO (`FLUXO`).
 * Nomes: `direto_*` (UPDATE), `insert_*`, `mover_*`, `insumo` (modelo_etiquetas), `fura_*` = tentativa de furar que TEM de ser recusada, `consequencia_*` = passa por decisão registrada (Step 4b).
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, um, semJwt, ehBancoLocal, TENANT_TESTE } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { comVinculoDireto } from "./seg-b-helpers";
import { OBRIG_996000_MD5, OBRIG_996000_SUCESSORAS_BK } from "./obrig-trava-direta-dados";
import { md5BkSucessor } from "./bk-helpers";
import { BK_MD5 } from "./bk-5-dados";
import { conecta, destinoDaCorrida, dispara, entra, esperaBloqueio, pidDe } from "./lacrado-corrida-helpers";
import {
  FLUXO, OBRIG_FILA, T, U_COMUM, U_SUPER, rpc, criarCadastros, criarCard, criarCardComprado, criarProdutoSemCard, dropObrigSePreciso, entraComo, esperaRecusa, ligaModulosComprados, obrigViva,
  criarCategoriaComGrupo, fechaPosicao, prepararLoja, bom, salvarNucleo, type Cadastros, tabelaProduto, vencerMarcador, type OpcoesLoja, type OrigemComprada,
} from "./obrig-helpers";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231996000_obrig_trava_direta.sql";
const DOWN = "supabase/rollback/20261231996000_obrig_trava_direta_down.sql";
const DROP = "supabase/rollback/20261231996000_obrig_trava_direta_down_drop.sql";
const RODA = hasDb && ehBancoLocal();
const SIG_CONF = "public._obrig_conferir_direto(text,jsonb,jsonb)";
const SIG_TRG = "public.fn_obrig_trava_direta()";
const SIG_POS = "public.fn_obrig_ganha_posicao()";
const SIG_CCS = "public.criar_card_simulacao(uuid,uuid,text,uuid,uuid,uuid,jsonb,jsonb)";
const MD5_CCS_ANTES = OBRIG_996000_MD5.criarCardSimulacao.antes;
const NCM1 = "61044300";
const ler = (rel: string): string => readFileSync(ROOT + rel, "utf8");

/** Fluxo a..e (sem o Reprovado): desenho_tecnico, em_negociacao, em_modelagem (c), em_pilotagem (d), aprovado (e). */
const FLUXO5 = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "aprovado"] as const;
const [sa, sb, sc, sd, se] = FLUXO5;
/** NCM exigido a partir da coluna `c`. */
const LOJA: OpcoesLoja = { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: sc }, fluxo: FLUXO5 };
/** NCM e Categoria exigidos a partir de `c` (a regra 3 do envio NÃO vale na gravação direta: R2). */
const LOJA_NCM_CAT: OpcoesLoja = { permitidos: ["ncm_preenchido", "categoria_definida"], colunas: { ncm_preenchido: sc, categoria_definida: sc }, fluxo: FLUXO5 };
/** NCM exigido a partir de `c` num fluxo com o Reprovado DENTRO (depois de d). */
const LOJA_COMPRADO: OpcoesLoja = { ...LOJA, colunasComprado: { ncm_preenchido: sc } };
const LOJA_REPROVADO: OpcoesLoja = { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: sc }, fluxo: FLUXO };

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
const existe = async (c: Client, sig: string): Promise<boolean> => (await um<{ ok: boolean }>(c, "SELECT to_regprocedure($1) IS NOT NULL AS ok", [sig])).ok;
const md5Vivo = async (c: Client, sig: string): Promise<string | null> => (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
/** A conferente está no texto NEUTRO do `_down` (`RETURN false`)? */
const neutro = async (c: Client): Promise<boolean> => (await um<{ n: boolean }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) ~ 'neutro \\(freio' AS n", [SIG_CONF])).n;
const TRG_POS = "trg_zz_obrig_zz_posicao";
const TRG_POS_FIM = "trg_zz_obrig_zz_posicao_fim";
const nPosFim = async (c: Client): Promise<number> => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_trigger WHERE tgname = $1 AND NOT tgisinternal", [TRG_POS_FIM])).n);
const nPos = async (c: Client): Promise<number> => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_trigger WHERE tgname = $1 AND NOT tgisinternal", [TRG_POS])).n);
const E_996 = { id: "996000", sentinela: SIG_CONF } as const;
/** Garante a 996000 viva (no texto de DEPOIS) NESTA txn: a migration é idempotente e aceita o neutro. */
async function garante(c: Client): Promise<void> {
  if ((await existe(c, SIG_CONF)) && !(await neutro(c)) && (await existe(c, SIG_TRG))) return;
  await aplica(c, MIG);
}
/** Desfaz SÓ a 996000 NESTA txn (o `_down` e o `_down_drop`): a 995700 e as de baixo citam o conferente, e o `_down_drop` delas recusa enquanto ele existir (LIFO). */
async function sem996(c: Client): Promise<void> {
  await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id === "996000" || e.id === "997000" || e.id === "997500" || e.id === "998000" || e.id === "998500" || e.id === "998600" || e.id === "998700")); // a 997000 (Task 5) fica por cima e sai antes (a ida dela exige a 996000)
}

/**
 * Roda UM comando SQL como `authenticated` (o PostgREST), com o JWT de `uid` (null = sem login), num SAVEPOINT: a recusa volta ao savepoint (a txn do teste segue, o estado é o de antes da instrução) e o
 * erro do banco sobe para o teste.
 */
async function como(c: Client, uid: string | null, sql: string, args: unknown[] = []): Promise<{ rowCount: number | null; rows: any[] }> {
  await entraComo(c, uid);
  await c.query("SAVEPOINT obrig_dir");
  try {
    await c.query("SET LOCAL ROLE authenticated");
    const r = await c.query(sql, args);
    await fechaPosicao(c); // R8: o julgamento da posição é adiado ao fim da transação (o COMMIT do PostgREST); aqui ele dispara no fim da instrução
    await c.query("RESET ROLE");
    await c.query("RELEASE SAVEPOINT obrig_dir");
    return { rowCount: r.rowCount, rows: r.rows };
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT obrig_dir");
    await c.query("RELEASE SAVEPOINT obrig_dir");
    throw e;
  }
}
const comum = (c: Client, sql: string, args: unknown[] = []) => como(c, U_COMUM, sql, args);
/** Mesma instrução, mas como o DONO (sem `SET ROLE`): é o caminho de qualquer função DEFINER (RPC, gatilho, cascata). */
async function comoDono(c: Client, uid: string | null, sql: string, args: unknown[] = []): Promise<{ rowCount: number | null; rows: any[] }> {
  await entraComo(c, uid);
  const r = await c.query(sql, args);
  await fechaPosicao(c); // R8: o fim da requisição (veja `como`)
  return { rowCount: r.rowCount, rows: r.rows };
}
const recusaMsg = (msg: string) => ({ code: "P0001", message: msg });
/** A recusa única de vários cards: `<prefixo>: <id>=<chaves>;<id>=<chaves>` com os ids em ordem. */
const msgVarios = (prefixo: string, itens: Record<string, string[]>): string =>
  `${prefixo}: ${Object.keys(itens).sort().map((k) => `${k}=${itens[k].join(",")}`).join(";")}`;

const campo = async (c: Client, id: string, col: string): Promise<any> => (await um<{ v: any }>(c, `SELECT "${col}" AS v FROM public.modelos WHERE id = $1`, [id])).v;
const statusDe = (c: Client, id: string): Promise<string | null> => campo(c, id, "status_desenvolvimento");
const nomeDe = (c: Client, id: string): Promise<string> => campo(c, id, "nome");
const contaModelos = async (c: Client): Promise<number> => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelos WHERE tenant_id = $1", [T])).n);
const contaInsumos = async (c: Client, id: string): Promise<number> => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelo_etiquetas WHERE modelo_id = $1", [id])).n);
const NOME0 = "ITEST obrig card";

/** Monta a Loja Teste (regra ligada) e devolve os cards A (em `c`, NCM vazio) e B (em `c`, NCM preenchido). Cards criados como DONO e sem marcador de criação (autor = null: card "antigo"). */
async function montar(c: Client, loja: OpcoesLoja = LOJA): Promise<{ a: string; b: string }> {
  await garante(c);
  await prepararLoja(c, loja);
  await semJwt(c, async () => {
    await c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]);
  });
  const a = await criarCard(c, { autor: null, status: sc });
  const b = await criarCard(c, { autor: null, status: sc, campos: { ncm: NCM1 } });
  return { a, b };
}

// ───────────────────────── 1) a anatomia (nada de regra no gatilho) ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-direta — anatomia e ACL", () => {
  it("gatilho_sem_outra_copia: o texto da função do gatilho só cita o conferente e nenhuma outra _obrig_*", async () => {
    await withTx(async (c) => {
      await garante(c);
      const { src } = await um<{ src: string }>(c, "SELECT prosrc AS src FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG_TRG]);
      expect(src).toContain("_obrig_conferir_direto(");
      const todas = src.match(/_obrig_\w*/g) ?? [];
      expect([...new Set(todas)]).toEqual(["_obrig_conferir_direto"]);
      // não tem lista de colunas, normalização nem catálogo: só monta as listas e chama
      expect(src).not.toMatch(/_obrig_unidades|btrim|nullif\(|jsonb_object_keys/);
    });
  });

  it("gatilho_nunca_manda_null: o texto da chamada de conferência tem coalesce nos dois lados (NULL/NULL é o modo sonda)", async () => {
    await withTx(async (c) => {
      await garante(c);
      const { src } = await um<{ src: string }>(c, "SELECT prosrc AS src FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG_TRG]);
      expect(src).toMatch(/_obrig_conferir_direto\(\s*TG_TABLE_NAME\s*,\s*coalesce\([^)]*\)\s*,\s*coalesce\(/);
    });
  });

  it("acl: o conferente é concedido SÓ a authenticated (revogado de PUBLIC e anon), DEFINER, VOLATILE, search_path fixo; a função do gatilho não é chamável por ninguém", async () => {
    await withTx(async (c) => {
      await garante(c);
      const p = await um<{ definer: boolean; vol: string; cfg: string[] }>(c, "SELECT prosecdef AS definer, provolatile AS vol, proconfig AS cfg FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG_CONF]);
      expect(p).toEqual({ definer: true, vol: "v", cfg: ["search_path=public"] });
      const priv = (papel: string, sig: string): Promise<boolean> => um<{ x: boolean }>(c, "SELECT has_function_privilege($1, to_regprocedure($2), 'EXECUTE') AS x", [papel, sig]).then((r) => r.x);
      expect(await priv("authenticated", SIG_CONF)).toBe(true);
      expect(await priv("anon", SIG_CONF)).toBe(false);
      expect(await priv("authenticated", SIG_TRG)).toBe(false);
      expect(await priv("anon", SIG_TRG)).toBe(false);
      const publico = await c.query(
        "SELECT p.proname FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = ANY (ARRAY[to_regprocedure($1), to_regprocedure($2)]) AND a.privilege_type = 'EXECUTE' AND a.grantee = 0",
        [SIG_CONF, SIG_TRG],
      );
      expect(publico.rows).toEqual([]);
      // é a ÚNICA _obrig_* concedida a authenticated
      const concedidas = await c.query(
        "SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE '\\_obrig\\_%' AND has_function_privilege('authenticated', p.oid, 'EXECUTE') ORDER BY 1",
      );
      expect(concedidas.rows.map((r) => r.proname)).toEqual(["_obrig_conferir_direto"]);
    });
  });

  it("gatilhos: 7 AFTER STATEMENT com a função certa e as tabelas de transição certas", async () => {
    await withTx(async (c) => {
      await garante(c);
      const r = await c.query(
        `SELECT c.relname AS tab, t.tgname, t.tgtype, t.tgenabled, t.tgoldtable AS antigas, t.tgnewtable AS novas, t.tgfoid = to_regprocedure($1) AS funcao
           FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE t.tgname LIKE 'trg\\_zz\\_obrig\\_trava\\_direta%' AND NOT t.tgisinternal ORDER BY 1, 2`,
        [SIG_TRG],
      );
      expect(r.rows).toEqual([
        { tab: "modelo_etiquetas", tgname: "trg_zz_obrig_trava_direta_del", tgtype: 8, tgenabled: "O", antigas: "antigas", novas: null, funcao: true },
        { tab: "modelo_etiquetas", tgname: "trg_zz_obrig_trava_direta_ins", tgtype: 4, tgenabled: "O", antigas: null, novas: "novas", funcao: true },
        { tab: "modelo_etiquetas", tgname: "trg_zz_obrig_trava_direta_upd", tgtype: 16, tgenabled: "O", antigas: "antigas", novas: "novas", funcao: true },
        { tab: "modelos", tgname: "trg_zz_obrig_trava_direta", tgtype: 16, tgenabled: "O", antigas: "antigas", novas: "novas", funcao: true },
        { tab: "modelos", tgname: "trg_zz_obrig_trava_direta_ins", tgtype: 4, tgenabled: "O", antigas: null, novas: "novas", funcao: true },
        { tab: "produtos_acabados", tgname: "trg_zz_obrig_trava_direta", tgtype: 16, tgenabled: "O", antigas: "antigas", novas: "novas", funcao: true },
        { tab: "produtos_importados", tgname: "trg_zz_obrig_trava_direta", tgtype: 16, tgenabled: "O", antigas: "antigas", novas: "novas", funcao: true },
      ]);
    });
  });

  it("posicao_anatomia (R8): a função do gatilho de posição é DEFINER com search_path fixo, não é chamável por ninguém, só cita o conferente (nenhuma cópia da regra); o gatilho é AFTER UPDATE de comando em modelos, com as duas tabelas de transição, e dispara DEPOIS da trava direta", async () => {
    await withTx(async (c) => {
      await garante(c);
      const p = await um<{ definer: boolean; vol: string; cfg: string[]; src: string }>(c, "SELECT prosecdef AS definer, provolatile AS vol, proconfig AS cfg, prosrc AS src FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG_POS]);
      expect({ definer: p.definer, vol: p.vol, cfg: p.cfg }).toEqual({ definer: true, vol: "v", cfg: ["search_path=public"] });
      expect([...new Set(p.src.match(/_obrig_\w*/g) ?? [])]).toEqual(["_obrig_conferir_direto"]);
      expect(p.src).not.toMatch(/_obrig_unidades|btrim|jsonb_object_keys|_obrig_limite|_obrig_destino/);
      for (const papel of ["authenticated", "anon"]) expect((await um<{ x: boolean }>(c, "SELECT has_function_privilege($1, to_regprocedure($2), 'EXECUTE') AS x", [papel, SIG_POS])).x).toBe(false);
      const pub = await c.query("SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure($1) AND a.privilege_type = 'EXECUTE' AND a.grantee = 0", [SIG_POS]);
      expect(pub.rows).toEqual([]);
      const t = await c.query(
        "SELECT c.relname AS tab, t.tgtype, t.tgenabled, t.tgoldtable AS antigas, t.tgnewtable AS novas, t.tgfoid = to_regprocedure($1) AS funcao FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE t.tgname = $2 AND NOT t.tgisinternal",
        [SIG_POS, TRG_POS],
      );
      expect(t.rows).toEqual([{ tab: "modelos", tgtype: 16, tgenabled: "O", antigas: "antigas", novas: "novas", funcao: true }]);
      // os AFTER STATEMENT de UPDATE em modelos disparam em ordem alfabética: dados e mover (trava direta) antes da posição
      const ordem = (await c.query("SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND NOT tgisinternal AND tgtype = 16 ORDER BY tgname COLLATE \"C\"")).rows.map((r) => r.tgname);
      expect(ordem).toEqual(["trg_zz_obrig_trava_direta", TRG_POS]);
      // o 2º gatilho (julgamento no fim da transação): de RESTRICAO, ADIADO, por linha, só quando uma das 4 colunas do evento muda, e a MESMA função
      const f = await c.query(
        `SELECT c.relname AS tab, t.tgtype, t.tgenabled, t.tgdeferrable AS adiavel, t.tginitdeferred AS adiado, t.tgconstraint <> 0 AS restricao, t.tgoldtable AS antigas, t.tgnewtable AS novas,
                t.tgfoid = to_regprocedure($1) AS funcao, pg_get_triggerdef(t.oid) AS def
           FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE t.tgname = $2 AND NOT t.tgisinternal`,
        [SIG_POS, TRG_POS_FIM],
      );
      expect(f.rows.map(({ def, ...r }) => r)).toEqual([{ tab: "modelos", tgtype: 17, tgenabled: "O", adiavel: true, adiado: true, restricao: true, antigas: null, novas: null, funcao: true }]);
      expect(f.rows[0].def).toMatch(/DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN \(.*ordem_criacao_enviada.*status_planejamento.*lancado.*origem/);
      // a função tem os dois ramos: marcar (comando) e julgar (linha adiada), e só o 2º chama o conferente
      expect(p.src).toMatch(/TG_LEVEL = 'STATEMENT'/);
      expect(p.src.indexOf("set_config('app.obrig_posicao'")).toBeLessThan(p.src.indexOf("_obrig_conferir_direto"));
    });
  });

  it("filhas_sem_escrita_direta (anti-drift do I-1): toda tabela tab: de _obrig_unidades() sem escrita direta de authenticated OU com os gatilhos; hoje só modelo_etiquetas cai no 2º caso", async () => {
    await withTx(async (c) => {
      await garante(c);
      const tabs = (await c.query("SELECT DISTINCT substring(k from 5) AS tab FROM jsonb_object_keys(public._obrig_unidades()) AS k WHERE k LIKE 'tab:%' ORDER BY 1")).rows.map((r) => r.tab as string);
      expect(tabs.length, "8 tabelas tab: (não 9)").toBe(8);
      const comEscrita: string[] = [];
      for (const t of tabs) {
        const priv = (await um<{ i: boolean; u: boolean; d: boolean }>(
          c,
          `SELECT has_table_privilege('authenticated', $1, 'INSERT') AS i, has_table_privilege('authenticated', $1, 'UPDATE') AS u, has_table_privilege('authenticated', $1, 'DELETE') AS d`,
          [`public.${t}`],
        ));
        const algum = priv.i || priv.u || priv.d;
        const gatilhos = Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_trigger WHERE tgrelid = $1::regclass AND tgname LIKE 'trg\\_zz\\_obrig\\_trava\\_direta%' AND NOT tgisinternal", [`public.${t}`])).n);
        if (algum) {
          comEscrita.push(t);
          expect(gatilhos, `${t} tem escrita direta de authenticated: precisa dos gatilhos da trava (I-1)`).toBe(3);
        }
      }
      expect(comEscrita).toEqual(["modelo_etiquetas"]);
    });
  });
});

// ───────────────────────── 2) dados (UPDATE direto em modelos) ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-direta — dados (UPDATE direto em modelos)", () => {
  it("direto_outra_mudanca: NCM exigido e vazio, mudar o nome recusa com ncm_preenchido e o nome continua o de antes", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await esperaRecusa(comum(c, "UPDATE public.modelos SET nome = 'mudou' WHERE id = $1", [a]), a, ["ncm_preenchido"]);
      expect(await nomeDe(c, a)).toBe(NOME0);
    });
  });

  it("direto_preenche_tudo: preencher o único exigido vazio passa; direto_sem_regra_3 (R2): com NCM e Categoria vazios, preencher só o NCM recusa com categoria_definida (a regra 3 do envio não vale aqui)", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await comum(c, "UPDATE public.modelos SET ncm = $2 WHERE id = $1", [a, NCM1]);
      expect(await campo(c, a, "ncm")).toBe(NCM1);
    });
    await withTx(async (c) => {
      const { a } = await montar(c, LOJA_NCM_CAT);
      await esperaRecusa(comum(c, "UPDATE public.modelos SET ncm = $2 WHERE id = $1", [a, NCM1]), a, ["categoria_definida"]);
      expect(await campo(c, a, "ncm")).toBeNull();
    });
  });

  it("direto_lote_lista_todos: um UPDATE em 3 cards (2 faltando) recusa UMA vez com os 2 e nenhum dos 3 mudou", async () => {
    await withTx(async (c) => {
      const { a, b } = await montar(c);
      const cad = await criarCadastros(c);
      const c2 = await criarCard(c, { autor: null, status: sc });
      await expect(comum(c, "UPDATE public.modelos SET estilista_id = $4 WHERE id IN ($1, $2, $3)", [a, b, c2, cad.colab])).rejects.toMatchObject(recusaMsg(msgVarios("obrigatorios_faltando", { [a]: ["ncm_preenchido"], [c2]: ["ncm_preenchido"] })));
      for (const id of [a, b, c2]) expect(await campo(c, id, "estilista_id")).toBeNull();
    });
  });

  it("direto_lista_excel: o UPDATE da lista do Planejamento (descricao_produto + peso_kg, com o .eq(rev)) recusa", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      const rev = await campo(c, a, "rev");
      await esperaRecusa(comum(c, "UPDATE public.modelos SET descricao_produto = 'x', peso_kg = 1.5 WHERE id = $1 AND rev = $2", [a, rev]), a, ["ncm_preenchido"]);
      expect(await campo(c, a, "descricao_produto")).toBeNull();
    });
  });

  it("direto_so_mix / direto_so_ordem / direto_so_preco_lista: o que não é dado de campo passa, mesmo com NCM vazio", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      const mix = (await um<{ id: string }>(c, "INSERT INTO public.colecao_mixes (tenant_id, nome) VALUES ($1, 'ITEST obrig mix') RETURNING id", [T])).id;
      await comum(c, "UPDATE public.modelos SET mix_id = $2 WHERE id = $1", [a, mix]);
      expect(await campo(c, a, "mix_id")).toBe(mix);
      // a Ordem de Criação (liga/desliga) e o status do Planejamento não são unidade da trava
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1", [a]);
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = true, ordem_criacao_enviada_at = now() WHERE id = $1", [a]);
      await comum(c, "UPDATE public.modelos SET status_planejamento = 'em_analise' WHERE id = $1", [a]);
      expect(await campo(c, a, "status_planejamento")).toBe("em_analise");
      expect(await statusDe(c, a)).toBe(sc);
      // o preço de venda direto (a lista do Planejamento) é só col:preco_venda: descartado (C12)
      await como(c, U_SUPER, "UPDATE public.modelos SET preco_venda = 199.9 WHERE id = $1", [a]); // o portão do preço (outro gatilho) pede permissão de preço: o super admin tem
      expect(Number(await campo(c, a, "preco_venda"))).toBe(199.9);
    });
  });

  it("direto_loja_sem_config_passa / direto_como_dono_passa / direto_explosao_passa / direto_sem_login: a trava só vale para quem grava como authenticated em loja com a regra ligada", async () => {
    await withTx(async (c) => {
      // loja sem a regra: grava o que for
      await garante(c);
      await prepararLoja(c, { permitidos: [], colunas: {}, fluxo: FLUXO5 });
      const a0 = await criarCard(c, { autor: null, status: sc });
      await comum(c, "UPDATE public.modelos SET nome = 'livre' WHERE id = $1", [a0]);
      expect(await nomeDe(c, a0)).toBe("livre");
      // permitido pelo super admin mas SEM coluna escolhida = regra desligada também
      await prepararLoja(c, { permitidos: ["ncm_preenchido"], colunas: {}, fluxo: FLUXO5 });
      await comum(c, "UPDATE public.modelos SET nome = 'livre 2' WHERE id = $1", [a0]);
      expect(await nomeDe(c, a0)).toBe("livre 2");
    });
    await withTx(async (c) => {
      const { a } = await montar(c);
      // como DONO (função DEFINER, gatilho, cascata): passa e a linha muda
      await comoDono(c, U_COMUM, "UPDATE public.modelos SET nome = 'dono' WHERE id = $1", [a]);
      expect(await nomeDe(c, a)).toBe("dono");
      // com a GUC da Explosão (gravação do próprio servidor na Explosão): passa mesmo como authenticated
      await entraComo(c, U_COMUM);
      await c.query("SELECT set_config('app.explosao_sistema', 'on', true)");
      await c.query("SAVEPOINT x");
      await c.query("SET LOCAL ROLE authenticated");
      await c.query("UPDATE public.modelos SET nome = 'explosao' WHERE id = $1", [a]);
      await c.query("RESET ROLE");
      await c.query("RELEASE SAVEPOINT x");
      await c.query("SELECT set_config('app.explosao_sistema', '', true)");
      expect(await nomeDe(c, a)).toBe("explosao");
      // sem login nenhum (auth.uid() nulo): o conferente devolve false e não decide nada (a RLS/segurança é de outras camadas)
      expect(await um(c, "SELECT 1 AS x")).toBeTruthy();
      await entraComo(c, null);
      await c.query("SAVEPOINT y");
      await c.query("SET LOCAL ROLE authenticated");
      const ok = (await um<{ ok: boolean }>(c, "SELECT public._obrig_conferir_direto('modelos', NULL, NULL) AS ok")).ok;
      await c.query("ROLLBACK TO SAVEPOINT y");
      expect(ok).toBe(false);
    });
  });

  it("direto_reprovado_passa: card com o Planejamento Reprovado (ou sem Ordem) não tem etapa: nada é exigido; direto_ordem_cancelada_passa", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await comoDono(c, null, "UPDATE public.modelos SET status_planejamento = 'reprovado' WHERE id = $1", [a]);
      await comum(c, "UPDATE public.modelos SET nome = 'reprovado ok' WHERE id = $1", [a]);
      expect(await nomeDe(c, a)).toBe("reprovado ok");
      const sem = await criarCard(c, { autor: null, status: sd, ordemEnviada: false });
      await comum(c, "UPDATE public.modelos SET nome = 'sem ordem ok' WHERE id = $1", [sem]);
      expect(await nomeDe(c, sem)).toBe("sem ordem ok");
    });
  });

  it("direto_antes_da_coluna_passa: o exigido só vale a partir da coluna do card (card em b com NCM exigido em c: nome livre)", async () => {
    await withTx(async (c) => {
      await montar(c);
      const x = await criarCard(c, { autor: null, status: sb });
      await comum(c, "UPDATE public.modelos SET nome = 'antes da coluna' WHERE id = $1", [x]);
      expect(await nomeDe(c, x)).toBe("antes da coluna");
    });
  });
});

// ───────────────────────── 3) mover (D9): a troca de coluna não passa do limite ─────────────────────────
const msgMover = (id: string, chaves: string[] = ["ncm_preenchido"]): string => `obrigatorios_faltando_mover: ${id}=${chaves.join(",")}`;
const mover = (c: Client, id: string, para: string | null, uid: string | null = U_COMUM) => como(c, uid, "UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [id, para]);

describe.skipIf(!RODA)("obrig-trava-direta — mover (chave do kanban desligada)", () => {
  it("mover_direto_recusa: A de c para d (NCM vazio, teto c) recusa e o status segue c", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await expect(mover(c, a, sd)).rejects.toMatchObject(recusaMsg(msgMover(a)));
      expect(await statusDe(c, a)).toBe(sc);
    });
  });

  it("mover_direto_ate_o_limite: card em a com NCM vazio vai até c (o teto) e não passa de c", async () => {
    await withTx(async (c) => {
      await montar(c);
      const x = await criarCard(c, { autor: null, status: sa });
      await mover(c, x, sc);
      expect(await statusDe(c, x)).toBe(sc);
      await mover(c, x, sa);
      await expect(mover(c, x, sd)).rejects.toMatchObject(recusaMsg(msgMover(x)));
      expect(await statusDe(c, x)).toBe(sa);
    });
  });

  it("mover_direto_para_tras / mover_direto_reprovado / mover_direto_completo_livre: voltar, Reprovado e card completo não têm teto", async () => {
    await withTx(async (c) => {
      const { a, b } = await montar(c, LOJA_REPROVADO);
      await mover(c, a, sb); // voltar
      expect(await statusDe(c, a)).toBe(sb);
      await mover(c, a, sc);
      await mover(c, a, "reprovado"); // Reprovado é livre
      expect(await statusDe(c, a)).toBe("reprovado");
      await mover(c, b, se); // card completo: para onde quiser
      expect(await statusDe(c, b)).toBe(se);
    });
  });

  it("mover_direto_ja_adiante: card gravado em d com NCM vazio — para e recusa, para b passa, e depois da recusa segue em d", async () => {
    await withTx(async (c) => {
      await montar(c);
      const x = await criarCard(c, { autor: null, status: sd });
      await expect(mover(c, x, se)).rejects.toMatchObject(recusaMsg(msgMover(x)));
      expect(await statusDe(c, x)).toBe(sd);
      await mover(c, x, sb);
      expect(await statusDe(c, x)).toBe(sb);
    });
  });

  it("mover_direto_preenche_e_move: um UPDATE com ncm + status d passa (o estado julgado é o de DEPOIS)", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await comum(c, "UPDATE public.modelos SET ncm = $2, status_desenvolvimento = $3 WHERE id = $1", [a, NCM1, sd]);
      expect(await statusDe(c, a)).toBe(sd);
      expect(await campo(c, a, "ncm")).toBe(NCM1);
    });
  });

  it("mover_lote_lista_todos: um UPDATE de status em A, B (completo) e outro bloqueado recusa UMA vez com os 2 bloqueados e ninguém move", async () => {
    await withTx(async (c) => {
      const { a, b } = await montar(c);
      const x = await criarCard(c, { autor: null, status: sc });
      await expect(comum(c, "UPDATE public.modelos SET status_desenvolvimento = $4 WHERE id IN ($1, $2, $3)", [a, b, x, sd])).rejects.toMatchObject(
        recusaMsg(msgVarios("obrigatorios_faltando_mover", { [a]: ["ncm_preenchido"], [x]: ["ncm_preenchido"] })),
      );
      for (const id of [a, b, x]) expect(await statusDe(c, id)).toBe(sc);
    });
  });

  it("mover_direto_sem_ordem_alem_do_limite_recusa (I-2): sem Ordem o teto vale igual (e/ou sem status gravado conta como a 1ª coluna)", async () => {
    await withTx(async (c) => {
      await montar(c);
      const x = await criarCard(c, { autor: null, status: sc, ordemEnviada: false });
      await expect(mover(c, x, se)).rejects.toMatchObject(recusaMsg(msgMover(x)));
      await mover(c, x, sb); // voltar
      await mover(c, x, "reprovado"); // Reprovado
      expect(await statusDe(c, x)).toBe("reprovado");
      // sem Ordem e SEM status gravado: para d recusa (sem etapa = a 1ª coluna, o teto é c), para c passa
      const y = await criarCard(c, { autor: null, status: null, ordemEnviada: false });
      await expect(mover(c, y, sd)).rejects.toMatchObject(recusaMsg(msgMover(y)));
      await mover(c, y, sc);
      expect(await statusDe(c, y)).toBe(sc);
    });
  });

  it("ligar_ordem_na_coluna_exigida_passa: ligar/desligar a Ordem com o card NA coluna exigida passa (D4; R8: além dela, com o campo vazio, o religar é recusado: religar_ordem_alem_do_teto_vazio_recusa)", async () => {
    await withTx(async (c) => {
      await montar(c);
      const x = await criarCard(c, { autor: null, status: sc, ordemEnviada: false });
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = true, ordem_criacao_enviada_at = now() WHERE id = $1", [x]);
      expect(await campo(c, x, "ordem_criacao_enviada")).toBe(true);
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1", [x]);
      expect(await campo(c, x, "ordem_criacao_enviada")).toBe(false);
    });
  });

  it("consequencia_ida_e_volta_passa (ponto 15 — DECISÃO aceita, não é furo): voltar a b libera o dado; em b o nome muda; de volta a c passa, e o card termina em c com NCM vazio", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await mover(c, a, sb);
      await comum(c, "UPDATE public.modelos SET nome = 'ida e volta' WHERE id = $1", [a]); // em b nada é exigido
      await mover(c, a, sc);
      expect(await statusDe(c, a)).toBe(sc);
      expect(await nomeDe(c, a)).toBe("ida e volta");
      expect(await campo(c, a, "ncm")).toBeNull();
    });
  });

  it("mover_direto_saindo_de_reprovado (I-A): card em reprovado com NCM vazio (teto c) — para d recusa, para c e para b passam", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_REPROVADO);
      const x = await criarCard(c, { autor: null, status: "reprovado" });
      await expect(mover(c, x, sd)).rejects.toMatchObject(recusaMsg(msgMover(x)));
      expect(await statusDe(c, x)).toBe("reprovado");
      await mover(c, x, sc);
      expect(await statusDe(c, x)).toBe(sc);
      await mover(c, x, "reprovado");
      await mover(c, x, sb);
      expect(await statusDe(c, x)).toBe(sb);
    });
  });
});

// ───────────────────────── 4) criar card (INSERT direto): I-2 ─────────────────────────
type NovoCard = { id?: string; nome?: string; status?: string | null; ordem?: boolean; ncm?: string | null; enviado?: boolean };
/** INSERT direto como `authenticated` (a tela `criacao.planejamento`): devolve os ids na ordem. `como` só aceita 1 comando: monta o VALUES com parâmetros. */
async function inserir(c: Client, linhas: NovoCard[], uid: string | null = U_COMUM, sufixo = ""): Promise<string[]> {
  const ids = linhas.map((l) => l.id ?? randomUUID());
  const args: unknown[] = [];
  const valores = linhas.map((l, i) => {
    const base = args.length;
    args.push(ids[i], T, l.nome ?? "ITEST obrig insert", l.status ?? null, l.ordem ?? false, l.ncm ?? null, l.enviado ?? false);
    return `($${base + 1}::uuid, $${base + 2}::uuid, $${base + 3}, 'interno', $${base + 4}, $${base + 5}::boolean, $${base + 6}, $${base + 7}::boolean)`;
  });
  await como(c, uid, `INSERT INTO public.modelos (id, tenant_id, nome, origem, status_desenvolvimento, ordem_criacao_enviada, ncm, enviado_cad) VALUES ${valores.join(", ")} ${sufixo}`, args);
  return ids;
}

describe.skipIf(!RODA)("obrig-trava-direta — criar card (INSERT direto)", () => {
  it("insert_na_1a_coluna_passa: o que toda tela faz (sem status, sem Ordem, NCM vazio) passa; com Ordem e status = 1ª coluna também", async () => {
    await withTx(async (c) => {
      await montar(c);
      const [x] = await inserir(c, [{}]);
      expect(await statusDe(c, x)).toBeNull();
      const [y] = await inserir(c, [{ status: sa, ordem: true }]);
      expect(await statusDe(c, y)).toBe(sa);
    });
  });

  it("insert_ate_o_limite_passa: Ordem enviada + status c com NCM vazio passa (c é o teto; os DADOS do card novo não são julgados — C13)", async () => {
    await withTx(async (c) => {
      await montar(c);
      const [x] = await inserir(c, [{ status: sc, ordem: true }]);
      expect(await statusDe(c, x)).toBe(sc);
    });
  });

  it("insert_alem_do_teto_recusa / insert_sem_ordem_alem_do_teto_recusa: card criado adiantado (com ou sem Ordem) recusa e nada é criado", async () => {
    await withTx(async (c) => {
      await montar(c);
      const antes = await contaModelos(c);
      const x = randomUUID();
      await expect(inserir(c, [{ id: x, status: sd, ordem: true }])).rejects.toMatchObject(recusaMsg(msgMover(x)));
      const y = randomUUID();
      await expect(inserir(c, [{ id: y, status: se, ordem: false }])).rejects.toMatchObject(recusaMsg(msgMover(y)));
      expect(await contaModelos(c)).toBe(antes);
    });
  });

  it("insert_completo_adiantado_passa: NCM preenchido, Ordem + status e passa (sem teto)", async () => {
    await withTx(async (c) => {
      await montar(c);
      const [x] = await inserir(c, [{ status: se, ordem: true, ncm: NCM1 }]);
      expect(await statusDe(c, x)).toBe(se);
    });
  });

  it("insert_enviado_recusa: card criado já enviado à Explosão (enviado_cad = true) recusa com ou sem obrigatório vazio; em loja sem a regra passa como hoje", async () => {
    await withTx(async (c) => {
      await montar(c);
      const antes = await contaModelos(c);
      const x = randomUUID();
      const y = randomUUID();
      await expect(inserir(c, [{ id: x, enviado: true }])).rejects.toMatchObject(recusaMsg(`obrig_criar_enviado: ${x}`));
      await expect(inserir(c, [{ id: y, enviado: true, ncm: NCM1 }])).rejects.toMatchObject(recusaMsg(`obrig_criar_enviado: ${y}`));
      expect(await contaModelos(c)).toBe(antes);
      await prepararLoja(c, { permitidos: [], colunas: {}, fluxo: FLUXO5 });
      const [z] = await inserir(c, [{ enviado: true }]);
      expect(await campo(c, z, "enviado_cad")).toBe(true);
    });
  });

  it("insert_lote_lista_todos: um INSERT de 3 linhas (2 além do teto) recusa UMA vez com as 2 e nenhuma é criada", async () => {
    await withTx(async (c) => {
      await montar(c);
      const antes = await contaModelos(c);
      const [i1, i2, i3] = [randomUUID(), randomUUID(), randomUUID()];
      await expect(inserir(c, [{ id: i1, status: sd, ordem: true }, { id: i2, status: sc, ordem: true }, { id: i3, status: se }])).rejects.toMatchObject(
        recusaMsg(msgVarios("obrigatorios_faltando_mover", { [i1]: ["ncm_preenchido"], [i3]: ["ncm_preenchido"] })),
      );
      expect(await contaModelos(c)).toBe(antes);
    });
  });

  it("insert_como_dono_passa: sem SET ROLE (a criação por RPC do servidor) o card adiantado passa", async () => {
    await withTx(async (c) => {
      await montar(c);
      const id = randomUUID();
      await comoDono(c, U_COMUM, "INSERT INTO public.modelos (id, tenant_id, nome, origem, status_desenvolvimento, ordem_criacao_enviada) VALUES ($1, $2, 'dono', 'interno', $3, true)", [id, T, se]);
      expect(await statusDe(c, id)).toBe(se);
    });
  });

  it("insert_upsert_confere: INSERT … ON CONFLICT (id) DO UPDATE SET status = e em card existente com NCM vazio recusa (o gatilho de UPDATE confere o que o upsert alterou)", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await expect(inserir(c, [{ id: a, status: sc, ordem: true }], U_COMUM, "ON CONFLICT (id) DO UPDATE SET status_desenvolvimento = 'aprovado'")).rejects.toMatchObject(recusaMsg(msgMover(a)));
      expect(await statusDe(c, a)).toBe(sc);
    });
  });
});

// ───────────────────────── 5) mover com a chave do kanban LIGADA e a sequência da Ordem ─────────────────────────
/** a e b automáticas (exigem só a Ordem de Criação); c, d e e são colunas MANUAIS (sem requisito): o status gravado numa delas fica. */
const LOJA_CHAVE: OpcoesLoja = {
  permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: sc }, fluxo: FLUXO5, kanbanAuto: true,
  requisitos: { desenho_tecnico: ["ordem_criacao_enviada"], em_negociacao: ["ordem_criacao_enviada"] },
};

describe.skipIf(!RODA)("obrig-trava-direta — mover com a chave do kanban ligada; Ordem de Criação", () => {
  it("mover_direto_chave_ligada: com o kanban automático ligado, o UPDATE direto que fixaria o card numa coluna manual adiante recusa e o card segue em c", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c, LOJA_CHAVE);
      await expect(mover(c, a, sd)).rejects.toMatchObject(recusaMsg(msgMover(a)));
      expect(await statusDe(c, a)).toBe(sc);
      await mover(c, a, sa); // a 1ª coluna e voltar: livres
      expect(await statusDe(c, a)).toBe(sa);
    });
  });

  it("mover_direto_soltar_chave_ligada_recusa (M-3): o UPDATE direto que SOLTA o card fixado (o guard grava o alvo da derivação, e) recusa e o card segue fixado", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c, LOJA_CHAVE);
      // o status pedido é uma coluna AUTOMÁTICA (b): o guard troca pelo alvo da derivação pura (os requisitos de a e b estão cumpridos e c..e são manuais → o alvo é b; para ir além de c o alvo tem de ser e)
      await esperaMoverSolto(c, a);
    });
  });

  for (const ligada of [false, true]) {
    it(`cancelar_ordem_mover_reenviar_recusa (I-2, chave ${ligada ? "ligada" : "desligada"}): cancelar a Ordem passa; mover para e recusa; reenviar a Ordem passa e o card termina em c; os dois na MESMA instrução recusa`, async () => {
      await withTx(async (c) => {
        const { a } = await montar(c, { ...LOJA_CHAVE, kanbanAuto: ligada });
        await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1", [a]);
        await expect(mover(c, a, se)).rejects.toMatchObject(recusaMsg(msgMover(a)));
        expect(await statusDe(c, a)).toBe(sc);
        await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = true, ordem_criacao_enviada_at = now() WHERE id = $1", [a]);
        expect(await statusDe(c, a)).toBe(sc);
        await expect(comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = true, status_desenvolvimento = $2 WHERE id = $1", [a, se])).rejects.toMatchObject(recusaMsg(msgMover(a)));
        expect(await statusDe(c, a)).toBe(sc);
      });
    });
  }
});
async function esperaMoverSolto(c: Client, a: string): Promise<void> {
  // fixa o card em c (manual) e deixa a derivação pura apontar para e: a, b automáticas cumpridas e e passa a ser automática também
  await semJwt(c, async () => {
    await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
    await c.query(
      `UPDATE public.tenant_config SET kanban_requisitos = $2::jsonb WHERE tenant_id = $1`,
      [T, JSON.stringify({ desenho_tecnico: ["ordem_criacao_enviada"], em_negociacao: ["ordem_criacao_enviada"], aprovado: ["ordem_criacao_enviada"] })],
    );
    await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
  });
  // controle: SEM a trava (como dono) o guard grava mesmo o alvo e — é isso que a trava tem de enxergar
  await c.query("SAVEPOINT solto");
  await comoDono(c, U_COMUM, "UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [a, sb]);
  expect(await statusDe(c, a), "o guard grava o alvo da derivação pura").toBe(se);
  await c.query("ROLLBACK TO SAVEPOINT solto");
  // pedir b (automática, não é a 1ª): o guard grava o ALVO da derivação pura = e (a, b e e cumpridas; c e d manuais são puladas)
  await expect(mover(c, a, sb)).rejects.toMatchObject(recusaMsg(msgMover(a)));
  expect(await statusDe(c, a)).toBe(sc);
}

// ───────────────────────── 6) super admin e outra loja (C14, M-2) ─────────────────────────
/** Outra loja (Y) criada na txn, com o fluxo e a regra (NCM exigido a partir de c) quando `ligada`, e UM card dela em c com NCM vazio. */
async function lojaOutra(c: Client, ligada: boolean): Promise<{ loja: string; card: string }> {
  return semJwt(c, async () => {
    const loja = (await um<{ id: string }>(c, "INSERT INTO public.tenants (nome) VALUES ('ITEST obrig outra loja') RETURNING id")).id;
    if (ligada) {
      await c.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[]) ON CONFLICT (tenant_id) DO UPDATE SET campos = excluded.campos", [loja, ["ncm_preenchido"]]);
      await c.query("SELECT set_config('app.kanban_chave', 'rpc', true), set_config('app.kanban_sistema', 'teste', true)");
      await c.query(
        "UPDATE public.tenant_config SET status_kanban = $2::jsonb, obrig_colunas = $3::jsonb, obrig_exige_envio = true WHERE tenant_id = $1",
        [loja, JSON.stringify(FLUXO5.map((k) => ({ key: k, label: k.toUpperCase() }))), JSON.stringify({ proprio: { ncm_preenchido: sc }, comprado: {} })],
      );
      await c.query("SELECT set_config('app.kanban_chave', '', true), set_config('app.kanban_sistema', '', true)");
    }
    const card = (
      await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento) VALUES ($1, 'ITEST obrig card Y', 'interno', true, $2) RETURNING id", [loja, sc])
    ).id;
    return { loja, card };
  });
}
const jsonDoCard = async (c: Client, id: string): Promise<Record<string, unknown>> => (await um<{ j: Record<string, unknown> }>(c, "SELECT to_jsonb(m) AS j FROM public.modelos m WHERE id = $1", [id])).j;
/** Chama o conferente como `authenticated` (o gatilho INVOKER é quem chama) com as listas dadas. */
const conferir = async (c: Client, uid: string | null, tabela: string, ant: unknown, nov: unknown): Promise<boolean> =>
  (await como(c, uid, "SELECT public._obrig_conferir_direto($1, $2::jsonb, $3::jsonb) AS ok", [tabela, ant === null ? null : JSON.stringify(ant), nov === null ? null : JSON.stringify(nov)])).rows[0].ok;

describe.skipIf(!RODA)("obrig-trava-direta — super admin e outra loja", () => {
  it("direto_super_admin_na_propria_loja_recusa (C14): o super admin é conferido como qualquer pessoa na própria loja", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await esperaRecusa(como(c, U_SUPER, "UPDATE public.modelos SET nome = 'super' WHERE id = $1", [a]), a, ["ncm_preenchido"]);
      await como(c, U_SUPER, "UPDATE public.modelos SET ncm = $2 WHERE id = $1", [a, NCM1]);
      expect(await campo(c, a, "ncm")).toBe(NCM1);
    });
  });

  it("direto_super_admin_outra_loja_nao_alcanca (M-2 / decisão 2): a RLS das 4 tabelas não tem exceção de super admin — o UPDATE em card de outra loja afeta 0 linhas e o card não muda; pelo conferente, o super admin é julgado com a regra DAQUELA loja", async () => {
    await withTx(async (c) => {
      await montar(c);
      const y = await lojaOutra(c, true);
      const r = await como(c, U_SUPER, "UPDATE public.modelos SET nome = 'invadiu' WHERE id = $1", [y.card]);
      expect(r.rowCount).toBe(0);
      expect(await nomeDe(c, y.card)).toBe("ITEST obrig card Y");
      // o conferente (chamado direto, como o super admin) usa a loja do CARD: NCM exigido e vazio na loja Y → recusa; na loja sem regra → passa
      const antes = await jsonDoCard(c, y.card);
      await expect(conferir(c, U_SUPER, "modelos", [antes], [{ ...antes, nome: "mudou" }])).rejects.toMatchObject(recusaMsg(`obrigatorios_faltando: ${y.card}=ncm_preenchido`));
      const sem = await lojaOutra(c, false);
      const antesSem = await jsonDoCard(c, sem.card);
      expect(await conferir(c, U_SUPER, "modelos", [antesSem], [{ ...antesSem, nome: "mudou" }])).toBe(true);
    });
  });

  it("conferente_nao_vaza: usuário comum da loja X chamando o conferente com linha de card da loja Y recebe true, sem erro e sem dado; sem login recebe false", async () => {
    await withTx(async (c) => {
      await montar(c);
      const y = await lojaOutra(c, true);
      const antes = await jsonDoCard(c, y.card);
      expect(await conferir(c, U_COMUM, "modelos", [antes], [{ ...antes, nome: "mudou" }])).toBe(true);
      expect(await conferir(c, U_COMUM, "modelos", [], [{ ...antes, id: randomUUID(), status_desenvolvimento: sd }])).toBe(true);
      // os dados no JSON são só uma conta: lixo e tabela errada não devolvem nada além de true/false
      expect(await conferir(c, U_COMUM, "tabela_inventada", [antes], [antes])).toBe(false);
      expect(await conferir(c, U_COMUM, "modelos", { x: 1 }, "lixo")).toBe(true);
      expect(await conferir(c, null, "modelos", [antes], [{ ...antes, nome: "mudou" }])).toBe(false);
    });
  });

  it("direto_outra_loja_nao_alcanca: usuário comum da loja X em linha da loja Y, nas 4 tabelas: a RLS não mostra a linha (0 linhas, sem erro e sem dado)", async () => {
    await withTx(async (c) => {
      await montar(c);
      await ligaModulosComprados(c);
      const y = await lojaOutra(c, true);
      await semJwt(c, async () => {
        await c.query("INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, numero) VALUES ($1, $2, 1)", [y.loja, y.card]);
        await c.query("UPDATE public.modelos SET origem = 'revenda' WHERE id = $1", [y.card]);
        await c.query("INSERT INTO public.produtos_acabados (tenant_id, modelo_id, nome) VALUES ($1, $2, 'p Y')", [y.loja, y.card]);
      });
      expect((await comum(c, "UPDATE public.modelos SET nome = 'x' WHERE id = $1", [y.card])).rowCount).toBe(0);
      expect((await comum(c, "UPDATE public.modelo_etiquetas SET consumo = 9 WHERE modelo_id = $1", [y.card])).rowCount).toBe(0);
      expect((await comum(c, "DELETE FROM public.modelo_etiquetas WHERE modelo_id = $1", [y.card])).rowCount).toBe(0);
      expect((await comum(c, "UPDATE public.produtos_acabados SET mix_id = NULL WHERE modelo_id = $1", [y.card])).rowCount).toBe(0);
      expect(await contaInsumos(c, y.card)).toBe(1);
    });
  });
});

// ───────────────────────── 7) a origem trocada e o Voltar do Desenvolvimento ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-direta — origem trocada e voltar", () => {
  it("direto_troca_origem_julga_estado_novo (decisão 4): o Editar em massa troca a origem — o card é julgado com a origem NOVA (próprio ↔ comprado), como o _obrig_depois", async () => {
    // (1) só o PRÓPRIO tem NCM exigido: virar revenda (sem exigido para comprado) passa; o contrário recusa
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: sc }, colunasComprado: {}, fluxo: FLUXO5 });
      await semJwt(c, async () => c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]));
      const x = await criarCard(c, { autor: null, status: sc });
      await comum(c, "UPDATE public.modelos SET origem = 'revenda' WHERE id = $1", [x]);
      expect(await campo(c, x, "origem")).toBe("revenda");
    });
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: ["ncm_preenchido"], colunas: {}, colunasComprado: { ncm_preenchido: sc }, fluxo: FLUXO5 });
      await semJwt(c, async () => c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]));
      const x = await criarCard(c, { autor: null, status: sc });
      await comum(c, "UPDATE public.modelos SET nome = 'livre: o próprio não tem exigido' WHERE id = $1", [x]);
      await expect(comum(c, "UPDATE public.modelos SET origem = 'importado' WHERE id = $1", [x])).rejects.toMatchObject(recusaMsg(`obrigatorios_faltando: ${x}=ncm_preenchido`));
      expect(await campo(c, x, "origem")).toBe("interno");
    });
  });

  // ── I-1 (revisão da Task 4): trocar a origem entre próprio e comprado é julgado como ENTRADA na coluna atual, com as regras da origem nova ──
  // O teto da D9 depende da origem (as colunas exigidas do próprio e do comprado são configuradas em separado, e o comprado nunca exige Aviamento). Antes: o card ia a comprado, andava sem teto,
  // e voltava a próprio enquanto estava sem posição (Reprovado do Planejamento ou Ordem cancelada), onde nada o julgava; ao sair dali ficava adiante do teto com o obrigatório vazio.
  // Regra: toda troca entre próprio e comprado, de card não lançado e com coluna gravada, julga a coluna GRAVADA como se o card entrasse nela (limite a partir da 1ª coluna do fluxo da origem nova), com ou sem
  // Ordem e com ou sem Reprovado (o mover nunca olhou um nem outro). Por isso não há estado a guardar: quem troca a origem é julgado na hora, e quem sai do Reprovado ou religa a Ordem já tem a origem julgada.
  const trocaOrigem = (c: Client, id: string, para: string, uid: string | null = U_COMUM) => como(c, uid, "UPDATE public.modelos SET origem = $2 WHERE id = $1", [id, para]);
  const origemDe = (c: Client, id: string): Promise<string> => campo(c, id, "origem");
  /** A condição `aviamento_definido` do card, calculada pelo avaliador do kanban (o mesmo que a trava consulta). */
  const aviamentoCumprido = (c: Client, id: string): Promise<boolean> =>
    semJwt(c, async () => (await um<{ v: boolean }>(c, "SELECT (public._avaliar_condicoes_kanban_core($1, ARRAY[$2::uuid]) -> $2::text ->> 'aviamento_definido')::boolean AS v", [T, id])).v);
  /** O PRÓPRIO exige NCM e Aviamento a partir de `c`; o COMPRADO só o NCM (o Aviamento nunca é exigido do comprado). */
  const LOJA_ORIGEM: OpcoesLoja = { permitidos: ["ncm_preenchido", "aviamento_definido"], colunas: { ncm_preenchido: sc, aviamento_definido: sc }, colunasComprado: { ncm_preenchido: sc }, fluxo: FLUXO5 };

  for (const via of ["reprovado", "ordem"] as const) {
    const sair = (c: Client, id: string) =>
      via === "reprovado"
        ? comum(c, "UPDATE public.modelos SET status_planejamento = 'reprovado' WHERE id = $1", [id])
        : comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1", [id]);
    const voltar = (c: Client, id: string) =>
      via === "reprovado"
        ? comum(c, "UPDATE public.modelos SET status_planejamento = 'em_planejamento' WHERE id = $1", [id])
        : comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = true, ordem_criacao_enviada_at = now() WHERE id = $1", [id]);
    it(`fura_trocar_origem_alem_do_teto${via === "ordem" ? "_pela_ordem" : ""}_recusa (I-1, sequência de 5 passos): próprio → comprado → adiante → ${via === "reprovado" ? "Reprovado do Planejamento" : "Ordem cancelada"} → volta a próprio recusa e o card segue comprado`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_ORIGEM);
        // card próprio em c: NCM preenchido, Aviamento vazio (o teto do próprio é c e ele está nele)
        const x = await criarCard(c, { autor: null, status: sc, campos: { ncm: NCM1 } });
        await trocaOrigem(c, x, "revenda"); // 1: no comprado nada falta em c
        await mover(c, x, se); // 2: o comprado não tem teto (o NCM está preenchido)
        await sair(c, x); // 3: sem posição (nada exigido, nada julgado pelos dados)
        expect(await statusDe(c, x)).toBe(se);
        // controle: SEM a trava (gravação do servidor, sem login) o passo 4 passa e o card fica PRÓPRIO em e com o aviamento vazio: é isso que a trava tem de impedir (R8: a função DEFINER de quem está logado também é julgada)
        await c.query("SAVEPOINT ctrl_origem");
        await comoDono(c, null, "UPDATE public.modelos SET origem = 'interno' WHERE id = $1", [x]);
        expect(await origemDe(c, x)).toBe("interno");
        expect(await aviamentoCumprido(c, x), "sem a trava o card ficaria adiante do teto com o aviamento vazio").toBe(false);
        await c.query("ROLLBACK TO SAVEPOINT ctrl_origem");
        await c.query("RELEASE SAVEPOINT ctrl_origem");
        // 4: a volta a próprio é julgada como ENTRADA em e com as regras do próprio (teto c): recusa, e nada mudou
        await expect(trocaOrigem(c, x, "interno")).rejects.toMatchObject(recusaMsg(msgMover(x, ["aviamento_definido"])));
        expect(await origemDe(c, x)).toBe("revenda");
        expect(await statusDe(c, x)).toBe(se);
        // 5: sair do Reprovado / religar a Ordem não tem o que furar: o card segue comprado em e, nunca próprio com o aviamento vazio
        await voltar(c, x);
        expect(await origemDe(c, x)).toBe("revenda");
        expect(await statusDe(c, x)).toBe(se);
      });
    });
  }

  it("trocar_origem_dentro_do_teto_passa (I-1): dentro do teto da origem nova a troca passa nos dois sentidos; revenda ↔ importado não muda de classe e não é julgado; com card sem coluna gravada não há o que julgar", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_ORIGEM);
      // X em b com Ordem e tudo vazio: o teto do comprado e o do próprio são c, e b fica antes
      const x = await criarCard(c, { autor: null, status: sb });
      await trocaOrigem(c, x, "revenda");
      await trocaOrigem(c, x, "interno");
      expect(await origemDe(c, x)).toBe("interno");
      // Y em c, sem Ordem, NCM preenchido e aviamento vazio: o teto do próprio é c e o card está nele (no limite, passa)
      const y = await criarCard(c, { autor: null, status: sc, ordemEnviada: false, campos: { ncm: NCM1 } });
      await trocaOrigem(c, y, "revenda");
      await trocaOrigem(c, y, "interno");
      expect(await origemDe(c, y)).toBe("interno");
      // Z comprado em e (sem teto no comprado): revenda → importado é a mesma classe e passa; voltar a próprio (teto c, card em e) recusa
      const z = await criarCard(c, { autor: null, status: se, ordemEnviada: false, origem: "revenda", campos: { ncm: NCM1 } });
      await trocaOrigem(c, z, "importado");
      expect(await origemDe(c, z)).toBe("importado");
      await expect(trocaOrigem(c, z, "interno")).rejects.toMatchObject(recusaMsg(msgMover(z, ["aviamento_definido"])));
      // W sem coluna gravada (e sem Ordem): nada a julgar, em qualquer sentido
      const w = await criarCard(c, { autor: null, status: null, ordemEnviada: false, origem: "revenda" });
      await trocaOrigem(c, w, "interno");
      expect(await origemDe(c, w)).toBe("interno");
    });
  });

  it("trocar_origem_comprado_para_interno_na_1a_coluna_passa (I-1): o card entra na 1ª coluna do fluxo do próprio mesmo com o obrigatório vazio; na 2ª recusa", async () => {
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: ["aviamento_definido"], colunas: { aviamento_definido: sa }, colunasComprado: {}, fluxo: FLUXO5 });
      await semJwt(c, async () => c.query("UPDATE public.users SET tenant_id = $1 WHERE id = $2", [T, U_SUPER]));
      // sem Ordem, para o julgamento dos dados não entrar (sem posição) e sobrar só o da entrada na coluna
      const na1a = await criarCard(c, { autor: null, status: sa, ordemEnviada: false, origem: "revenda" });
      await trocaOrigem(c, na1a, "interno");
      expect(await origemDe(c, na1a)).toBe("interno");
      expect(await statusDe(c, na1a)).toBe(sa);
      const na2a = await criarCard(c, { autor: null, status: sb, ordemEnviada: false, origem: "importado" });
      await expect(trocaOrigem(c, na2a, "interno")).rejects.toMatchObject(recusaMsg(msgMover(na2a, ["aviamento_definido"])));
      expect(await origemDe(c, na2a)).toBe("importado");
    });
  });

  it("fura_trocar_origem_e_status_na_mesma_instrucao_recusa (I-1): origem e coluna na MESMA instrução são julgadas como entrada na coluna nova (não a partir da coluna antiga); em lote lista todos os cards", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_ORIGEM);
      // Z comprado em e (NCM preenchido): só o status para d passa (o comprado não tem teto); com a origem junto, d está além do teto c do próprio
      const z = await criarCard(c, { autor: null, status: se, ordemEnviada: false, origem: "revenda", campos: { ncm: NCM1 } });
      await mover(c, z, sd);
      await mover(c, z, se);
      await expect(comum(c, "UPDATE public.modelos SET origem = 'interno', status_desenvolvimento = $2 WHERE id = $1", [z, sd])).rejects.toMatchObject(recusaMsg(msgMover(z, ["aviamento_definido"])));
      expect(await origemDe(c, z)).toBe("revenda");
      expect(await statusDe(c, z)).toBe(se);
      await comum(c, "UPDATE public.modelos SET origem = 'interno', status_desenvolvimento = $2 WHERE id = $1", [z, sc]); // c é o teto: passa
      expect(await origemDe(c, z)).toBe("interno");
      // lote: dois comprados adiante e um antes do teto → recusa única com os 2 adiante, e ninguém troca
      const p = await criarCard(c, { autor: null, status: se, ordemEnviada: false, origem: "revenda", campos: { ncm: NCM1 } });
      const q = await criarCard(c, { autor: null, status: sd, ordemEnviada: false, origem: "importado", campos: { ncm: NCM1 } });
      const r = await criarCard(c, { autor: null, status: sb, ordemEnviada: false, origem: "revenda", campos: { ncm: NCM1 } });
      await expect(comum(c, "UPDATE public.modelos SET origem = 'interno' WHERE id IN ($1, $2, $3)", [p, q, r])).rejects.toMatchObject(
        recusaMsg(msgVarios("obrigatorios_faltando_mover", { [p]: ["aviamento_definido"], [q]: ["aviamento_definido"] })),
      );
      for (const [id, o] of [[p, "revenda"], [q, "importado"], [r, "revenda"]] as const) expect(await origemDe(c, id)).toBe(o);
    });
  });

  it("voltar_desenvolvimento_passa: voltar_modelo_desenvolvimento (a única INVOKER que grava modelos) sai pela GUC da Explosão e passa mesmo com NCM exigido vazio", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await semJwt(c, async () => {
        await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\": true, \"entrada_saida\": true}'::jsonb WHERE tenant_id = $1", [T]);
        await c.query("DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = 'producao_explosao'", [U_COMUM]);
        await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'producao_explosao', true, true)", [U_COMUM, T]);
        await c.query("UPDATE public.modelos SET enviado_cad = true WHERE id = $1", [a]);
      });
      await comum(c, "SELECT public.voltar_modelo_desenvolvimento($1)", [a]);
      expect(await campo(c, a, "enviado_cad")).toBe(false);
    });
  });
});

// ───────────────────────── 7b) R8: o card que VOLTA ao kanban (ganha posição) ou troca de regra é julgado contra o teto ─────────────────────────
// Decisão "A" do dono (25/dez): ao voltar ao kanban o card é conferido; além da coluna exigida com o obrigatório vazio a volta é recusada e a mensagem diz o campo. Vale para card antigo, já adiantado.
// Os 3 eventos (UPDATE em modelos, qualquer papel do banco): Ordem false → true; sai do Reprovado do Planejamento; origem entre próprio e comprado. Deslançar (lancado true → false: CQ, Corte, Lançamentos) NÃO é julgado (D5). Julgamento: ENTRADA na coluna atual a partir da 1ª
// coluna, só pelo teto, com as regras da origem DEPOIS da instrução. Voltar uma coluna, o motor, kanban_restaurar, kanban_mover (T6B), voltar_modelo_desenvolvimento e deslançar seguem livres (não são nenhum dos 3 eventos).
describe.skipIf(!RODA)("obrig-trava-direta — R8: o card que volta ao kanban é julgado contra o teto (gatilho de posição)", () => {
  const ligarOrdem = (c: Client, id: string, uid: string | null = U_COMUM) => como(c, uid, "UPDATE public.modelos SET ordem_criacao_enviada = true, ordem_criacao_enviada_at = now() WHERE id = $1", [id]);
  const desreprovar = (c: Client, id: string, uid: string | null = U_COMUM) => como(c, uid, "UPDATE public.modelos SET status_planejamento = 'em_planejamento' WHERE id = $1", [id]);
  const planejamentoDe = (c: Client, id: string): Promise<string> => campo(c, id, "status_planejamento");
  /** O Sheet do núcleo (salvar_card_planejamento, DEFINER) só com o cabeçalho dado. */
  const sheet = (c: Client, id: string, header: Record<string, unknown>) =>
    rpc(c, "public.salvar_card_planejamento($1::uuid, $2::jsonb, NULL::int, NULL::jsonb, NULL::jsonb, NULL::jsonb, NULL::jsonb, NULL::jsonb, NULL::jsonb, NULL::jsonb, NULL::jsonb)", [id, JSON.stringify(header)], "super");
  const desfazerLancamento = (c: Client, id: string) => rpc(c, "public.lancar_modelo($1::uuid, NULL::date, false)", [id], "super");
  /** Liga os módulos que o lancar_modelo e o Sheet pedem (como o teste do voltar_modelo_desenvolvimento). */
  const ligaCriacao = (c: Client) =>
    semJwt(c, async () => {
      await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"criacao\": true, \"entrada_saida\": true}'::jsonb WHERE tenant_id = $1", [T]);
    });
  /** Como `comoDono`, num SAVEPOINT: a recusa volta ao savepoint e a txn do teste segue. */
  async function tentaDono(c: Client, uid: string | null, sql: string, args: unknown[] = []): Promise<void> {
    await c.query("SAVEPOINT obrig_dono");
    try {
      await comoDono(c, uid, sql, args);
      await c.query("RELEASE SAVEPOINT obrig_dono");
    } catch (e) {
      await c.query("ROLLBACK TO SAVEPOINT obrig_dono");
      await c.query("RELEASE SAVEPOINT obrig_dono");
      throw e;
    }
  }
  const comoServidor = (c: Client, sql: string, args: unknown[] = []) =>
    semJwt(c, async () => {
      const r = await c.query(sql, args);
      await fechaPosicao(c); // sem login o julgamento passa (o conferente devolve false) e consome a marca
      return r;
    });
  /**
   * UMA requisição só: as instruções rodam como DONO com o login de `uid` (o caminho de uma função DEFINER de várias instruções, como `salvar_card_planejamento`) e o julgamento ADIADO da posição
   * dispara ao fim, como o COMMIT do PostgREST. A recusa desfaz TODAS as instruções (um savepoint só).
   */
  async function umaRequisicao(c: Client, uid: string | null, passos: () => Promise<void>): Promise<void> {
    await c.query("SAVEPOINT obrig_req");
    try {
      await entraComo(c, uid);
      await passos();
      await fechaPosicao(c);
      await c.query("RELEASE SAVEPOINT obrig_req");
    } catch (e) {
      await c.query("ROLLBACK TO SAVEPOINT obrig_req");
      await c.query("RELEASE SAVEPOINT obrig_req");
      throw e;
    }
  }
  const avisoAviamento = (c: Client, id: string, avi: string) =>
    c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto) VALUES ($1, $2, 1, 2, 0, 0)", [id, avi]);
  const nAviamentos = async (c: Client, id: string): Promise<number> => Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelo_aviamentos WHERE modelo_id = $1", [id])).n);
  /** Desliga o julgamento ADIADO só dentro do savepoint do chamador (controle: prova que é ele quem segura o furo). */
  const semJulgamentoFinal = (c: Client) => c.query(`ALTER TABLE public.modelos DISABLE TRIGGER ${TRG_POS_FIM}`);
  /** O PRÓPRIO exige NCM e Aviamento a partir de `c`; o COMPRADO só o NCM (o Aviamento nunca é exigido do comprado). */
  const LOJA_PROPRIO_MAIS: OpcoesLoja = { permitidos: ["ncm_preenchido", "aviamento_definido"], colunas: { ncm_preenchido: sc, aviamento_definido: sc }, colunasComprado: { ncm_preenchido: sc }, fluxo: FLUXO5 };
  /** O COMPRADO exige NCM e Fornecedor a partir de `c`; o PRÓPRIO só o NCM. */
  const LOJA_COMPRADO_MAIS: OpcoesLoja = { permitidos: ["ncm_preenchido", "fornecedor_definido"], colunas: { ncm_preenchido: sc }, colunasComprado: { ncm_preenchido: sc, fornecedor_definido: sc }, fluxo: FLUXO5 };

  it("volta_reprovado_alem_do_teto_vazio_recusa: card em Reprovado do Planejamento, além do teto e com o NCM vazio, não volta; com o NCM preenchido (editável enquanto reprovado) volta", async () => {
    await withTx(async (c) => {
      await montar(c);
      const x = await criarCard(c, { autor: null, status: se, campos: { status_planejamento: "reprovado" } });
      await expect(desreprovar(c, x)).rejects.toMatchObject(recusaMsg(msgMover(x)));
      expect(await planejamentoDe(c, x)).toBe("reprovado");
      await comum(c, "UPDATE public.modelos SET ncm = $2 WHERE id = $1", [x, NCM1]); // sem posição nada é exigido: dá para preencher
      await desreprovar(c, x);
      expect(await planejamentoDe(c, x)).toBe("em_planejamento");
      expect(await statusDe(c, x)).toBe(se);
    });
  });

  it("volta_reprovado_na_coluna_exigida_passa: na coluna exigida (c) ou antes dela (a, b) o card volta com o NCM vazio (D4); em lote, a recusa lista só os que passaram do teto", async () => {
    await withTx(async (c) => {
      await montar(c);
      for (const st of [sa, sb, sc]) {
        const x = await criarCard(c, { autor: null, status: st, campos: { status_planejamento: "reprovado" } });
        await desreprovar(c, x);
        expect(await planejamentoDe(c, x), `volta em ${st}`).toBe("em_planejamento");
      }
      const dentro = await criarCard(c, { autor: null, status: sc, campos: { status_planejamento: "reprovado" } });
      const alem1 = await criarCard(c, { autor: null, status: sd, campos: { status_planejamento: "reprovado" } });
      const alem2 = await criarCard(c, { autor: null, status: se, campos: { status_planejamento: "reprovado" } });
      await expect(comum(c, "UPDATE public.modelos SET status_planejamento = 'em_planejamento' WHERE id IN ($1, $2, $3)", [dentro, alem1, alem2])).rejects.toMatchObject(
        recusaMsg(msgVarios("obrigatorios_faltando_mover", { [alem1]: ["ncm_preenchido"], [alem2]: ["ncm_preenchido"] })),
      );
      for (const id of [dentro, alem1, alem2]) expect(await planejamentoDe(c, id)).toBe("reprovado");
    });
  });

  it("card_antigo_adiantado_desreprovar_recusa: o card antigo (já adiantado, com o obrigatório vazio) que sai do Reprovado é recusado também pelo Sheet; as saídas são preencher o campo ou voltar UMA coluna enquanto reprovado", async () => {
    await withTx(async (c) => {
      await montar(c);
      await ligaCriacao(c);
      const x = await criarCard(c, { autor: null, status: se, campos: { status_planejamento: "reprovado" } });
      await expect(sheet(c, x, { status_planejamento: "em_planejamento" })).rejects.toMatchObject(recusaMsg(msgMover(x)));
      expect(await planejamentoDe(c, x)).toBe("reprovado");
      // saída 1: voltar uma coluna (livre) até a exigida e desreprovar
      await mover(c, x, sd);
      await expect(desreprovar(c, x)).rejects.toMatchObject(recusaMsg(msgMover(x)));
      await mover(c, x, sc);
      await sheet(c, x, { status_planejamento: "em_planejamento" });
      expect(await planejamentoDe(c, x)).toBe("em_planejamento");
      expect(await statusDe(c, x)).toBe(sc);
      // saída 2: preencher o campo (enquanto reprovado, pelo Sheet) e desreprovar além do teto
      const y = await criarCard(c, { autor: null, status: se, campos: { status_planejamento: "reprovado" } });
      await sheet(c, y, { ncm: NCM1 });
      await sheet(c, y, { status_planejamento: "em_planejamento" });
      expect(await planejamentoDe(c, y)).toBe("em_planejamento");
      expect(await statusDe(c, y)).toBe(se);
    });
  });

  it("religar_ordem_alem_do_teto_vazio_recusa: religar a Ordem com o card além do teto e o NCM vazio é recusado e a Ordem segue desligada; ligar e preencher na MESMA instrução passa (estado de depois)", async () => {
    await withTx(async (c) => {
      await montar(c);
      const x = await criarCard(c, { autor: null, status: se, ordemEnviada: false });
      await expect(ligarOrdem(c, x)).rejects.toMatchObject(recusaMsg(msgMover(x)));
      expect(await campo(c, x, "ordem_criacao_enviada")).toBe(false);
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = true, ordem_criacao_enviada_at = now(), ncm = $2 WHERE id = $1", [x, NCM1]);
      expect(await campo(c, x, "ordem_criacao_enviada")).toBe(true);
      // a sequência da consequência aceita antes (cancelar, esvaziar, religar) agora é recusada no religar quando o card está além do teto
      const y = await criarCard(c, { autor: null, status: se, campos: { ncm: NCM1 } });
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1", [y]);
      await comum(c, "UPDATE public.modelos SET ncm = NULL WHERE id = $1", [y]);
      await expect(ligarOrdem(c, y)).rejects.toMatchObject(recusaMsg(msgMover(y)));
      expect(await campo(c, y, "ordem_criacao_enviada")).toBe(false);
    });
  });

  it("religar_ordem_alem_do_teto_preenchido_passa: card além do teto com o NCM preenchido religa a Ordem; antes do teto e na coluna exigida passa mesmo vazio", async () => {
    await withTx(async (c) => {
      await montar(c);
      const cheio = await criarCard(c, { autor: null, status: se, ordemEnviada: false, campos: { ncm: NCM1 } });
      await ligarOrdem(c, cheio);
      expect(await campo(c, cheio, "ordem_criacao_enviada")).toBe(true);
      for (const st of [sb, sc]) {
        const x = await criarCard(c, { autor: null, status: st, ordemEnviada: false });
        await ligarOrdem(c, x);
        expect(await campo(c, x, "ordem_criacao_enviada"), `em ${st}`).toBe(true);
      }
    });
  });

  it("deslancar_alem_do_teto_vazio_passa: lancar_modelo(false) (DEFINER) devolve ao kanban o card lançado MESMO além do teto e com o NCM vazio (D5: Lançar, CQ e Corte são livres); o D9 (mover) e o D8 (Salvar) seguem segurando o card depois", async () => {
    await withTx(async (c) => {
      await montar(c);
      await ligaCriacao(c);
      const lancado = async (st: string, campos: Record<string, unknown> = {}) => {
        const id = await criarCard(c, { autor: null, status: st, campos });
        await comoServidor(c, "UPDATE public.modelos SET lancado = true WHERE id = $1", [id]);
        return id;
      };
      // deslançar NÃO é julgado: o evento vem de CQ, Corte e Lançamentos (fn_rebaixa_lancado_cq, lancar_modelo(false)), que a D5 do dono deixa livres (decisão "A" do dono: só sair do Reprovado e religar a Ordem)
      const x = await lancado(se);
      await desfazerLancamento(c, x);
      expect(await campo(c, x, "lancado")).toBe(false);
      // o card voltou ao kanban além do teto e com o NCM vazio, mas quem o segura é o D8 (o Salvar de outro campo recusa) e o D9 (não anda para a frente); o que o deslançar não faz é recusar
      await expect(comum(c, "UPDATE public.modelos SET nome = 'mexeu' WHERE id = $1", [x])).rejects.toMatchObject(recusaMsg(`obrigatorios_faltando: ${x}=ncm_preenchido`));
      const cheio = await lancado(se, { ncm: NCM1 });
      await desfazerLancamento(c, cheio);
      expect(await campo(c, cheio, "lancado")).toBe(false);
      const naColuna = await lancado(sc);
      await desfazerLancamento(c, naColuna);
      expect(await campo(c, naColuna, "lancado")).toBe(false);
    });
  });

  it("fura_lancar_mover_direto_e_deslancar_recusa: com o deslançar livre (D5), o card LANÇADO não é isento: mover a coluna direto além do teto (e ligar a Ordem ou sair do Reprovado, os 3 eventos) recusa MESMO lançado; deslançar depois devolve o card onde ele estava, dentro do teto", async () => {
    await withTx(async (c) => {
      await montar(c);
      await ligaCriacao(c);
      const lancar = (id: string) => comoServidor(c, "UPDATE public.modelos SET lancado = true WHERE id = $1", [id]);
      // o caminho do furo: lançar → mover direto além do teto → lancar_modelo(false). O 2º passo era isento (card lançado) e o 3º deixou de ser julgado: agora o 2º recusa
      const x = await criarCard(c, { autor: null, status: sc });
      await lancar(x);
      await expect(mover(c, x, se)).rejects.toMatchObject(recusaMsg(msgMover(x)));
      expect(await statusDe(c, x)).toBe(sc);
      await desfazerLancamento(c, x);
      expect(await campo(c, x, "lancado")).toBe(false);
      expect(await statusDe(c, x), "o card deslançado volta onde estava: dentro do teto").toBe(sc);
      // voltar uma coluna e mover até o teto seguem livres no card lançado (só passar do teto recusa)
      const y = await criarCard(c, { autor: null, status: sc });
      await lancar(y);
      await mover(c, y, sb);
      expect(await statusDe(c, y)).toBe(sb);
      // os 3 eventos de posição também valem com o card lançado (legado: já além do teto e com o NCM vazio)
      const o = await criarCard(c, { autor: null, status: se, ordemEnviada: false });
      await lancar(o);
      await expect(ligarOrdem(c, o)).rejects.toMatchObject(recusaMsg(msgMover(o)));
      expect(await campo(c, o, "ordem_criacao_enviada")).toBe(false);
      const r = await criarCard(c, { autor: null, status: se, campos: { status_planejamento: "reprovado" } });
      await lancar(r);
      await expect(desreprovar(c, r)).rejects.toMatchObject(recusaMsg(msgMover(r)));
      expect(await planejamentoDe(c, r)).toBe("reprovado");
    });
  });

  for (const sentido of ["interno_para_revenda", "revenda_para_interno"] as const) {
    const [de, para] = sentido === "interno_para_revenda" ? (["interno", "revenda"] as const) : (["revenda", "interno"] as const);
    const falta = sentido === "interno_para_revenda" ? "fornecedor_definido" : "aviamento_definido";
    it(`sheet_troca_origem_${sentido}_alem_do_teto_recusa: o Sheet (salvar_card_planejamento, DEFINER) é recusado ao trocar ${de} → ${para} com o card além do teto e ${falta} vazio, com e sem Ordem; a origem não muda`, async () => {
      await withTx(async (c) => {
        await montar(c, sentido === "interno_para_revenda" ? LOJA_COMPRADO_MAIS : LOJA_PROPRIO_MAIS);
        await ligaCriacao(c);
        for (const ordem of [true, false]) {
          const x = await criarCard(c, { autor: null, status: se, ordemEnviada: ordem, origem: de, campos: { ncm: NCM1 } });
          await expect(sheet(c, x, { origem: para }), `ordem ${ordem}`).rejects.toMatchObject(recusaMsg(msgMover(x, [falta])));
          expect(await campo(c, x, "origem")).toBe(de);
        }
      });
    });
  }

  it("sheet_troca_origem_dentro_do_teto_passa: na coluna exigida ou antes dela a troca passa nos dois sentidos; além do teto com tudo preenchido também; revenda ↔ importado não é julgado", async () => {
    await withTx(async (c) => {
      await montar(c, { ...LOJA_PROPRIO_MAIS, permitidos: ["ncm_preenchido", "aviamento_definido", "fornecedor_definido"], colunasComprado: { ncm_preenchido: sc, fornecedor_definido: sc } });
      await ligaCriacao(c);
      for (const st of [sa, sb, sc]) {
        const x = await criarCard(c, { autor: null, status: st, ordemEnviada: false, campos: { ncm: NCM1 } });
        await sheet(c, x, { origem: "revenda" });
        await sheet(c, x, { origem: "interno" });
        expect(await campo(c, x, "origem"), `em ${st}`).toBe("interno");
      }
      // além do teto: revenda → importado é a mesma classe (livre); voltar a interno com o aviamento vazio recusa
      const z = await criarCard(c, { autor: null, status: se, ordemEnviada: false, origem: "revenda", campos: { ncm: NCM1 } });
      await sheet(c, z, { origem: "importado" });
      expect(await campo(c, z, "origem")).toBe("importado");
      await expect(sheet(c, z, { origem: "interno" })).rejects.toMatchObject(recusaMsg(msgMover(z, ["aviamento_definido"])));
    });
  });

  it("enviado_cad_dentro_do_teto_passa: card já enviado à Explosão (enviado_cad = true) volta dentro do teto e passa; além do teto a recusa é a do teto (nunca obrig_criar_enviado)", async () => {
    await withTx(async (c) => {
      await montar(c);
      const enviado = async (st: string) => {
        const id = await criarCard(c, { autor: null, status: st, campos: { status_planejamento: "reprovado" } });
        await comoServidor(c, "UPDATE public.modelos SET enviado_cad = true WHERE id = $1", [id]);
        return id;
      };
      const dentro = await enviado(sc);
      await desreprovar(c, dentro);
      expect(await planejamentoDe(c, dentro)).toBe("em_planejamento");
      expect(await campo(c, dentro, "enviado_cad")).toBe(true);
      const alem = await enviado(se);
      await expect(desreprovar(c, alem)).rejects.toMatchObject(recusaMsg(msgMover(alem)));
      expect(await planejamentoDe(c, alem)).toBe("reprovado");
    });
  });

  // ── 2ª revisão de segurança (TOCTOU): o julgamento é do ESTADO FINAL da requisição, não do instante do UPDATE ──
  it("fura_sair_reprovado_e_esvaziar_secao_na_mesma_chamada_recusa: o Sheet tira o card do Reprovado e ESVAZIA o aviamento exigido na mesma chamada, com o card além do teto → recusa e nada muda; o controle sem o julgamento final deixa passar (o furo era real)", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_PROPRIO_MAIS);
      await ligaCriacao(c);
      const cad = await criarCadastros(c);
      const novoReprovado = async () => {
        const id = await criarCard(c, { autor: null, status: se, campos: { status_planejamento: "reprovado", ncm: NCM1 } });
        await avisoAviamento(c, id, cad.avi1);
        return id;
      };
      const sai = (id: string) => salvarNucleo(c, id, { header: { status_planejamento: "em_planejamento" }, bom: bom({ aviamentos: [] }), como: "super" });
      // controle: SÓ sair do Reprovado, com tudo preenchido, passa
      const ok = await novoReprovado();
      await salvarNucleo(c, ok, { header: { status_planejamento: "em_planejamento" }, como: "super" });
      expect(await planejamentoDe(c, ok)).toBe("em_planejamento");
      // o furo: sair do Reprovado E esvaziar o aviamento na mesma chamada
      const x = await novoReprovado();
      expect(await nAviamentos(c, x)).toBe(1);
      await expect(sai(x)).rejects.toMatchObject(recusaMsg(msgMover(x, ["aviamento_definido"])));
      expect(await planejamentoDe(c, x)).toBe("reprovado");
      expect(await nAviamentos(c, x), "a recusa desfez o esvaziamento").toBe(1);
      // controle do controle: sem o gatilho adiado a mesma chamada passa e o card termina além do teto com o aviamento vazio
      const y = await novoReprovado();
      await c.query("SAVEPOINT sem_fim");
      await semJulgamentoFinal(c);
      await sai(y);
      expect(await planejamentoDe(c, y)).toBe("em_planejamento");
      expect(await nAviamentos(c, y), "sem o julgamento final o aviamento ficou vazio").toBe(0);
      expect(await statusDe(c, y)).toBe(se);
      await c.query("ROLLBACK TO SAVEPOINT sem_fim");
      await c.query("RELEASE SAVEPOINT sem_fim");
    });
  });

  it("fura_religar_ordem_e_esvaziar_secao_na_mesma_chamada_recusa: religar a Ordem e esvaziar o aviamento exigido na mesma requisição, com o card além do teto → recusa e a Ordem segue desligada; o controle sem o julgamento final deixa passar", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_PROPRIO_MAIS);
      const cad = await criarCadastros(c);
      const novo = async () => {
        const id = await criarCard(c, { autor: null, status: se, ordemEnviada: false, campos: { ncm: NCM1 } });
        await avisoAviamento(c, id, cad.avi1);
        return id;
      };
      const religaEEsvazia = (id: string) =>
        umaRequisicao(c, U_COMUM, async () => {
          await c.query("UPDATE public.modelos SET ordem_criacao_enviada = true, ordem_criacao_enviada_at = now() WHERE id = $1", [id]);
          await c.query("DELETE FROM public.modelo_aviamentos WHERE modelo_id = $1", [id]);
        });
      const x = await novo();
      await expect(religaEEsvazia(x)).rejects.toMatchObject(recusaMsg(msgMover(x, ["aviamento_definido"])));
      expect(await campo(c, x, "ordem_criacao_enviada")).toBe(false);
      expect(await nAviamentos(c, x), "a recusa desfez o esvaziamento").toBe(1);
      // a ordem inversa (esvaziar e religar na mesma requisição) é o mesmo estado final
      const w = await novo();
      await expect(
        umaRequisicao(c, U_COMUM, async () => {
          await c.query("DELETE FROM public.modelo_aviamentos WHERE modelo_id = $1", [w]);
          await c.query("UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1", [w]);
        }),
      ).rejects.toMatchObject(recusaMsg(msgMover(w, ["aviamento_definido"])));
      // controle: sem o gatilho adiado passa
      const y = await novo();
      await c.query("SAVEPOINT sem_fim");
      await semJulgamentoFinal(c);
      await religaEEsvazia(y);
      expect(await campo(c, y, "ordem_criacao_enviada")).toBe(true);
      expect(await nAviamentos(c, y)).toBe(0);
      await c.query("ROLLBACK TO SAVEPOINT sem_fim");
      await c.query("RELEASE SAVEPOINT sem_fim");
      // religar e PREENCHER na mesma requisição passa (o estado final é completo)
      const z = await criarCard(c, { autor: null, status: se, ordemEnviada: false });
      await umaRequisicao(c, U_COMUM, async () => {
        await c.query("UPDATE public.modelos SET ordem_criacao_enviada = true, ncm = $2 WHERE id = $1", [z, NCM1]);
        await c.query("INSERT INTO public.modelo_aviamentos (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto) VALUES ($1, $2, 1, 2, 0, 0)", [z, cad.avi1]);
      });
      expect(await campo(c, z, "ordem_criacao_enviada")).toBe(true);
    });
  });

  it("sair_reprovado_e_preencher_secao_na_mesma_chamada_passa: desreprovar e PREENCHER o aviamento exigido no mesmo Salvar passa (o estado final é completo; o julgamento no UPDATE recusava isto)", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_PROPRIO_MAIS);
      await ligaCriacao(c);
      const cad = await criarCadastros(c);
      const x = await criarCard(c, { autor: null, status: se, campos: { status_planejamento: "reprovado", ncm: NCM1 } });
      await salvarNucleo(c, x, {
        header: { status_planejamento: "em_planejamento" },
        bom: bom({ aviamentos: [{ aviamento_id: cad.avi1, numero: 1, consumo: 2, loss_percent: 0, custo_previsto: 0 }] }),
        como: "super",
      });
      expect(await planejamentoDe(c, x)).toBe("em_planejamento");
      expect(await nAviamentos(c, x)).toBe(1);
    });
  });

  it("marca_some_com_o_savepoint_e_so_uma_vez: a recusa de um SAVEPOINT desfeito não deixa marca para o julgamento seguinte; uma requisição com vários eventos recusa UMA vez, listando todos os cards", async () => {
    await withTx(async (c) => {
      await montar(c);
      const a = await criarCard(c, { autor: null, status: se, ordemEnviada: false });
      const b = await criarCard(c, { autor: null, status: se, campos: { status_planejamento: "reprovado" } });
      const ok = await criarCard(c, { autor: null, status: sb, ordemEnviada: false });
      // o evento recusado dentro de um savepoint desfeito não vaza para a requisição seguinte
      await expect(ligarOrdem(c, a)).rejects.toMatchObject(recusaMsg(msgMover(a)));
      await ligarOrdem(c, ok);
      expect(await campo(c, ok, "ordem_criacao_enviada")).toBe(true);
      expect((await um<{ m: string | null }>(c, "SELECT current_setting('app.obrig_posicao', true) AS m")).m ?? "").toBe("");
      // 2 eventos de tipos diferentes em instruções diferentes da MESMA requisição: uma recusa só, com os dois cards em ordem
      await expect(
        umaRequisicao(c, U_COMUM, async () => {
          await c.query("UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1", [a]);
          await c.query("UPDATE public.modelos SET status_planejamento = 'em_planejamento' WHERE id = $1", [b]);
        }),
      ).rejects.toMatchObject(recusaMsg(msgVarios("obrigatorios_faltando_mover", { [a]: ["ncm_preenchido"], [b]: ["ncm_preenchido"] })));
      expect(await campo(c, a, "ordem_criacao_enviada")).toBe(false);
      expect(await planejamentoDe(c, b)).toBe("reprovado");
    });
  });

  it("voltar_modelo_desenvolvimento_continua_livre: a RPC real (só desliga enviado_cad) não é nenhum dos 3 eventos: passa com o card além do teto e o NCM vazio", async () => {
    await withTx(async (c) => {
      await montar(c);
      await ligaCriacao(c);
      const x = await criarCard(c, { autor: null, status: sd });
      await comoServidor(c, "UPDATE public.modelos SET enviado_cad = true WHERE id = $1", [x]);
      await rpc(c, "public.voltar_modelo_desenvolvimento($1::uuid)", [x], "super");
      expect(await campo(c, x, "enviado_cad")).toBe(false);
      expect(await statusDe(c, x)).toBe(sd);
    });
  });

  it("commit_real_recusa_e_desfaz: no COMMIT DE VERDADE (conexão própria, sem SET CONSTRAINTS do teste) a requisição é recusada com a mensagem do campo e a transação inteira volta; fora a mudança, nada fica na cópia", async (ctx) => {
    const d = destinoDaCorrida();
    if (!d.ok) ctx.skip();
    const adm = await conecta();
    const pronto = (await adm.query("SELECT count(*) = 1 AS ok FROM pg_trigger WHERE tgname = $1 AND NOT tgisinternal AND tgenabled = 'O'", [TRG_POS_FIM])).rows[0].ok as boolean;
    if (!pronto) {
      await adm.end();
      ctx.skip();
    }
    const marca = `T4COMMIT ${Date.now().toString(36)}`;
    let id: string | null = null;
    // a Loja Teste: o estado de antes. Se por engano o COMMIT passasse (o julgamento final quebrado), o `finally` apaga o card e DEVOLVE a configuração, para o resto da suíte não herdar a regra ligada
    const COLS = "status_kanban, revenda_kanban_colunas, kanban_automatico, kanban_requisitos, obrig_colunas, obrig_exige_envio";
    const cfgAntes = (await adm.query(`SELECT ${COLS} FROM public.tenant_config WHERE tenant_id = $1`, [T])).rows[0];
    const permAntes = (await adm.query("SELECT campos FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T])).rows[0] ?? null;
    const comumExistia = (await adm.query("SELECT 1 FROM public.users WHERE id = $1", [U_COMUM])).rowCount === 1;
    try {
      await adm.query("BEGIN");
      await prepararLoja(adm, LOJA);
      id = await criarCard(adm, { autor: null, status: se, ordemEnviada: false, campos: { nome: marca } });
      await entraComo(adm, U_COMUM);
      await adm.query("SET LOCAL ROLE authenticated");
      await adm.query("UPDATE public.modelos SET ordem_criacao_enviada = true, ordem_criacao_enviada_at = now() WHERE id = $1", [id]); // a instrução passa: a conferência é do COMMIT
      await adm.query("RESET ROLE");
      await expect(adm.query("COMMIT")).rejects.toMatchObject(recusaMsg(msgMover(id)));
      // a transação inteira voltou: nem o card nem a configuração da Loja Teste ficaram
      expect((await adm.query("SELECT 1 FROM public.modelos WHERE id = $1", [id])).rowCount).toBe(0);
      expect((await adm.query(`SELECT ${COLS} FROM public.tenant_config WHERE tenant_id = $1`, [T])).rows[0]).toEqual(cfgAntes);
    } finally {
      try {
        await adm.query("ROLLBACK");
      } catch {
        /* sem transação aberta */
      }
      const ficou = id !== null && (await adm.query("SELECT 1 FROM public.modelos WHERE id = $1", [id])).rowCount === 1;
      if (ficou) {
        await adm.query("DELETE FROM public.modelos WHERE id = $1", [id]);
        await adm.query("SELECT set_config('app.kanban_chave', 'rpc', false), set_config('app.kanban_sistema', 'teste', false)");
        await adm.query(
          "UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = $3::jsonb, kanban_requisitos = $4::jsonb, obrig_colunas = $5::jsonb, obrig_exige_envio = $6, kanban_automatico = $7 WHERE tenant_id = $1",
          [T, JSON.stringify(cfgAntes.status_kanban), JSON.stringify(cfgAntes.revenda_kanban_colunas), JSON.stringify(cfgAntes.kanban_requisitos), JSON.stringify(cfgAntes.obrig_colunas), cfgAntes.obrig_exige_envio, cfgAntes.kanban_automatico],
        );
        await adm.query("SELECT set_config('app.kanban_chave', '', false), set_config('app.kanban_sistema', '', false)");
        await adm.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
        if (permAntes) await adm.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, permAntes.campos]);
        if (!comumExistia) {
          // o usuário comum de teste que o `prepararLoja` criou
          await adm.query("DELETE FROM public.user_permissions WHERE user_id = $1", [U_COMUM]);
          await adm.query("DELETE FROM public.users WHERE id = $1", [U_COMUM]);
          await adm.query("DELETE FROM auth.users WHERE id = $1", [U_COMUM]);
        }
      }
      await adm.end();
    }
  });

  it("posicao_qualquer_papel: o mesmo evento é julgado como authenticated e como dono COM login (função DEFINER); sem login (gravação do servidor) e com a marca do kanban do sistema passa", async () => {
    await withTx(async (c) => {
      await montar(c);
      const x = await criarCard(c, { autor: null, status: se, ordemEnviada: false });
      await expect(ligarOrdem(c, x, U_COMUM)).rejects.toMatchObject(recusaMsg(msgMover(x)));
      await expect(tentaDono(c, U_COMUM, "UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1", [x])).rejects.toMatchObject(recusaMsg(msgMover(x)));
      await expect(tentaDono(c, U_SUPER, "UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1", [x])).rejects.toMatchObject(recusaMsg(msgMover(x)));
      expect(await campo(c, x, "ordem_criacao_enviada")).toBe(false);
      await c.query("SAVEPOINT s1");
      await comoDono(c, null, "UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1", [x]); // sem login: servidor
      expect(await campo(c, x, "ordem_criacao_enviada")).toBe(true);
      await c.query("ROLLBACK TO SAVEPOINT s1");
      await entraComo(c, U_COMUM);
      await c.query("SELECT set_config('app.kanban_sistema', 'auto', true)");
      await c.query("UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1", [x]); // o motor e a restauração do kanban saem pela marca (e não gravam estes campos)
      await c.query("SELECT set_config('app.kanban_sistema', '', true)");
      expect(await campo(c, x, "ordem_criacao_enviada")).toBe(true);
    });
  });

  it("motor_e_restaurar_continuam_livres: o motor (_kanban_aplicar) e kanban_restaurar mexem só na coluna e não são julgados; voltar uma coluna e voltar_modelo_desenvolvimento seguem livres com o card além do teto", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c, LOJA_CHAVE);
      const x = await criarCard(c, { autor: null, status: se });
      // o motor com o card além do teto e o NCM vazio: não recusa (o teto do motor é a Task 6B)
      await comoDono(c, U_COMUM, "SELECT public._kanban_aplicar($1, ARRAY[$2::uuid], 'auto')", [T, x]);
      // desligar a chave pela restauração do sistema: a coluna volta sem julgamento
      await comoServidor(c, "SELECT set_config('app.kanban_sistema', 'restauracao', true)");
      await comoDono(c, U_COMUM, "UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [x, se]);
      await comoServidor(c, "SELECT set_config('app.kanban_sistema', '', true)");
      expect(await statusDe(c, x)).toBe(se);
      // voltar uma coluna é livre (D9), com o card além do teto
      await mover(c, x, sd);
      expect(await statusDe(c, x)).toBe(sd);
      expect(await statusDe(c, a)).toBe(sc);
    });
  });
});

// ───────────────────────── 8) Produto Acabado / Importado (M-1) ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-direta — produtos (pa:/pi:)", () => {
  for (const origem of ["revenda", "importado"] as OrigemComprada[]) {
    const tab = tabelaProduto(origem);
    it(`direto_produto_sem_permissao (M-1, ${tab}): authenticated só tem UPDATE em mix_id e modelo_id — mexer em qualquer outra coluna dá 42501 pela permissão de coluna, antes de qualquer gatilho`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_COMPRADO);
        await ligaModulosComprados(c);
        const card = await criarCardComprado(c, origem, {}, null);
        await expect(comum(c, `UPDATE public.${tab} SET composicao = composicao WHERE modelo_id = $1`, [card])).rejects.toMatchObject({ code: "42501" });
      });
    });

    it(`direto_produto_defesa (${tab}): com o acesso à coluna concedido DENTRO da txn, o mesmo UPDATE mudando o valor recusa obrigatorios_faltando (o ramo ${origem === "revenda" ? "pa" : "pi"}: está vivo para o dia em que o acesso mudar); a coluna do vínculo e o mix passam`, async () => {
      await withTx(async (c) => {
        await montar(c, LOJA_COMPRADO);
        await ligaModulosComprados(c);
        const card = await criarCardComprado(c, origem, {}, null);
        await entraComo(c, null);
        await c.query(`GRANT UPDATE (composicao) ON public.${tab} TO authenticated`);
        await esperaRecusa(comum(c, `UPDATE public.${tab} SET composicao = 'algodao' WHERE modelo_id = $1`, [card]), card, ["ncm_preenchido"]);
        expect((await um<{ v: string | null }>(c, `SELECT composicao AS v FROM public.${tab} WHERE modelo_id = $1`, [card])).v).toBeNull();
        // o mix (sem unidade) passa: direto_produto_mix_passa
        const mix = (await um<{ id: string }>(c, "INSERT INTO public.colecao_mixes (tenant_id, nome) VALUES ($1, 'ITEST obrig mix prod') RETURNING id", [T])).id;
        await comum(c, `UPDATE public.${tab} SET mix_id = $2 WHERE modelo_id = $1`, [card, mix]);
        expect((await um<{ v: string }>(c, `SELECT mix_id AS v FROM public.${tab} WHERE modelo_id = $1`, [card])).v).toBe(mix);
      });
    });
  }

  it("direto_so_vinculo: ligar um produto (SEM card) ao card comprado pelo modelo_id passa — mesmo com o Tamanho em do produto preenchido (o gatilho do vínculo o zera: não é mudança da pessoa)", async () => {
    await withTx(async (c) => {
      await montar(c, LOJA_COMPRADO);
      await ligaModulosComprados(c);
      const card = await criarCard(c, { origem: "revenda", status: sc, autor: null });
      const prod = await criarProdutoSemCard(c, "revenda");
      await entraComo(c, null);
      await c.query("UPDATE public.produtos_acabados SET tamanho_tipo = 'letra' WHERE id = $1", [prod]);
      await comVinculoDireto(c); // Deploy E (b), 999890: o vinculo so nasce pela RPC; este caso prova o GATILHO do vinculo (2a barreira), entao devolve o GRANT so dentro da txn do teste
      await comum(c, "UPDATE public.produtos_acabados SET modelo_id = $2 WHERE id = $1", [prod, card]);
      const dep = await um<{ modelo_id: string; tamanho_tipo: string | null }>(c, "SELECT modelo_id, tamanho_tipo FROM public.produtos_acabados WHERE id = $1", [prod]);
      expect(dep.modelo_id).toBe(card);
      expect(dep.tamanho_tipo, "o gatilho do vínculo zerou o Tamanho em (por isso a trava o ignora quando o modelo_id mudou)").toBeNull();
    });
  });
});

// ───────────────────────── 9) insumos pela API (modelo_etiquetas, I-1) ─────────────────────────
/** Insumo "Insumo exigido" (a unidade tab:modelo_etiquetas) a partir de c. */
const LOJA_INSUMO: OpcoesLoja = { permitidos: ["insumo_definido"], colunas: { insumo_definido: sc }, fluxo: FLUXO5 };
const LOJA_INSUMO_NCM: OpcoesLoja = { permitidos: ["insumo_definido", "ncm_preenchido"], colunas: { insumo_definido: sc, ncm_preenchido: sc }, fluxo: FLUXO5 };
/** Uma linha de insumo no card, gravada como DONO (a preparação). */
const CADASTROS = new WeakMap<Client, Cadastros>();
async function linhaInsumo(c: Client, card: string, numero = 1, consumo = 2): Promise<string> {
  let cad = CADASTROS.get(c);
  if (!cad) CADASTROS.set(c, (cad = await criarCadastros(c)));
  await entraComo(c, U_SUPER);
  return (
    await um<{ id: string }>(c, "INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, cor_id, numero, consumo) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id", [T, card, cad.etq, cad.cor, numero, consumo])
  ).id;
}
const novoInsumo = (c: Client, card: string, uid: string | null = U_COMUM, dono = false) => {
  const sql = "INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, numero, consumo) VALUES ($1, $2, 7, 3)";
  return dono ? comoDono(c, uid, sql, [T, card]) : como(c, uid, sql, [T, card]);
};
const consumoDe = async (c: Client, id: string): Promise<number> => Number((await um<{ v: string }>(c, "SELECT consumo AS v FROM public.modelo_etiquetas WHERE id = $1", [id])).v);

describe.skipIf(!RODA)("obrig-trava-direta — insumos (modelo_etiquetas)", () => {
  it("direto_insumo_recusa: UPDATE, INSERT e DELETE de insumo do card A (NCM exigido vazio) recusam, um por vez, e nada muda", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      const l = await linhaInsumo(c, a);
      await esperaRecusa(como(c, U_COMUM, "UPDATE public.modelo_etiquetas SET consumo = consumo + 1 WHERE id = $1", [l]), a, ["ncm_preenchido"]);
      expect(await consumoDe(c, l)).toBe(2);
      await esperaRecusa(novoInsumo(c, a), a, ["ncm_preenchido"]);
      expect(await contaInsumos(c, a)).toBe(1);
      await esperaRecusa(como(c, U_COMUM, "DELETE FROM public.modelo_etiquetas WHERE id = $1", [l]), a, ["ncm_preenchido"]);
      expect(await contaInsumos(c, a)).toBe(1);
      // upsert do PostgREST: INSERT … ON CONFLICT DO UPDATE dispara o gatilho de INSERT e o de UPDATE
      await esperaRecusa(como(c, U_COMUM, "INSERT INTO public.modelo_etiquetas (id, tenant_id, modelo_id, numero, consumo) VALUES ($1, $2, $3, 1, 9) ON CONFLICT (id) DO UPDATE SET consumo = excluded.consumo", [l, T, a]), a, ["ncm_preenchido"]);
      expect(await consumoDe(c, l)).toBe(2);
    });
  });

  it("direto_insumo_exigido_preenche_passa: 'Insumo' é o único exigido vazio — a 1ª linha passa; direto_insumo_sem_regra_3 (R2): com NCM também exigido vazio, a 1ª linha recusa com ncm_preenchido", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c, LOJA_INSUMO);
      await novoInsumo(c, a);
      expect(await contaInsumos(c, a)).toBe(1);
    });
    await withTx(async (c) => {
      const { a } = await montar(c, LOJA_INSUMO_NCM);
      await esperaRecusa(novoInsumo(c, a), a, ["ncm_preenchido"]);
      expect(await contaInsumos(c, a)).toBe(0);
    });
  });

  it("direto_insumo_criacao_passa (C13): card criado por quem chama (marcador válido) aceita o insumo; outra pessoa da loja recusa; marcador vencido recusa", async () => {
    await withTx(async (c) => {
      await montar(c);
      const x = await criarCard(c, { autor: U_COMUM, status: sc });
      await novoInsumo(c, x, U_COMUM); // quem criou: é passo de criação
      expect(await contaInsumos(c, x)).toBe(1);
      await esperaRecusa(novoInsumo(c, x, U_SUPER), x, ["ncm_preenchido"]); // outra pessoa da mesma loja, mesmo card
      await vencerMarcador(c, x);
      await esperaRecusa(novoInsumo(c, x, U_COMUM), x, ["ncm_preenchido"]); // a janela de 10 minutos acabou
      expect(await contaInsumos(c, x)).toBe(1);
    });
  });

  it("direto_insumo_completo_passa / direto_insumo_reprovado_passa / direto_insumo_como_dono_passa: card completo, Reprovado no Planejamento e a gravação como dono (insumos padrão, RPC) passam", async () => {
    await withTx(async (c) => {
      const { a, b } = await montar(c);
      await novoInsumo(c, b);
      expect(await contaInsumos(c, b)).toBe(1);
      const rep = await criarCard(c, { autor: null, status: sc, campos: { status_planejamento: "reprovado" } });
      await novoInsumo(c, rep);
      expect(await contaInsumos(c, rep)).toBe(1);
      await novoInsumo(c, a, U_COMUM, true);
      expect(await contaInsumos(c, a)).toBe(1);
    });
  });

  it("direto_insumo_lote_lista_todos: um DELETE em 3 cards (A e C faltando) recusa UMA vez com A e C e nada é apagado", async () => {
    await withTx(async (c) => {
      const { a, b } = await montar(c);
      const x = await criarCard(c, { autor: null, status: sc });
      for (const id of [a, b, x]) await linhaInsumo(c, id);
      await expect(como(c, U_COMUM, "DELETE FROM public.modelo_etiquetas WHERE modelo_id IN ($1, $2, $3)", [a, b, x])).rejects.toMatchObject(
        recusaMsg(msgVarios("obrigatorios_faltando", { [a]: ["ncm_preenchido"], [x]: ["ncm_preenchido"] })),
      );
      for (const id of [a, b, x]) expect(await contaInsumos(c, id)).toBe(1);
    });
  });

  it("consequencia_excluir_card_com_insumos_passa (cascata do banco): excluir o card como authenticated apaga os insumos junto — o apagamento em cascata roda como dono e o gatilho nem o vê", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await linhaInsumo(c, a);
      await como(c, U_COMUM, "DELETE FROM public.modelos WHERE id = $1", [a]);
      expect(await contaInsumos(c, a)).toBe(0);
      expect(await um<{ n: string }>(c, "SELECT count(*) AS n FROM public.modelos WHERE id = $1", [a]).then((r) => Number(r.n))).toBe(0);
    });
  });

  it("gatilho_nunca_manda_null: UPDATE, INSERT … SELECT e DELETE que não tocam linha nenhuma, nas 4 tabelas, em loja com a regra ligada — sem erro e sem recusa", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await ligaModulosComprados(c);
      await comum(c, "UPDATE public.modelos SET nome = 'x' WHERE false");
      await comum(c, "INSERT INTO public.modelos (tenant_id, nome, origem) SELECT tenant_id, nome, origem FROM public.modelos WHERE false");
      await comum(c, "UPDATE public.modelo_etiquetas SET consumo = 1 WHERE false");
      await comum(c, "INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, numero) SELECT tenant_id, modelo_id, numero FROM public.modelo_etiquetas WHERE false");
      await comum(c, "DELETE FROM public.modelo_etiquetas WHERE false");
      await comum(c, "UPDATE public.produtos_acabados SET mix_id = NULL WHERE false");
      await comum(c, "UPDATE public.produtos_importados SET mix_id = NULL WHERE false");
      // um UPDATE que casa a linha mas não muda nada (a linha "igual" é descartada): mix_id = mix_id
      await comum(c, "UPDATE public.modelos SET mix_id = mix_id WHERE id = $1", [a]);
      await comum(c, "UPDATE public.modelos SET nome = nome WHERE id = $1", [a]);
    });
  });
});

// ───────────────────────── 10) criar_card_simulacao (decisão 3): a RPC DEFINER que cria o card adiantado ─────────────────────────
/** Liga o módulo OTB e dá ao usuário comum a página `otb` (a RPC exige os dois); devolve uma coleção da loja. */
async function prepararOtb(c: Client): Promise<string> {
  return semJwt(c, async () => {
    await c.query("UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{\"otb\": true, \"criacao\": true}'::jsonb WHERE tenant_id = $1", [T]);
    await c.query("DELETE FROM public.user_permissions WHERE user_id = $1 AND pagina = 'otb'", [U_COMUM]);
    await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'otb', true, true)", [U_COMUM, T]);
    return (await um<{ id: string }>(c, "INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'ITEST obrig colecao') RETURNING id", [T])).id;
  });
}
const criarSimulacao = (c: Client, colecao: string) =>
  comum(c, "SELECT public.criar_card_simulacao($1::uuid, NULL::uuid, '1', NULL::uuid, NULL::uuid, NULL::uuid, '[]'::jsonb, '[]'::jsonb) AS id", [colecao]);

describe.skipIf(!RODA)("obrig-trava-direta — criar_card_simulacao (cria o card já numa coluna, sem Ordem)", () => {
  it("fura_criar_card_simulacao_alem_do_teto_recusa: a RPC DEFINER (que o gatilho não vê) cria o card em em_modelagem; se o teto é antes dela, recusa e nenhum card é criado", async () => {
    await withTx(async (c) => {
      await montar(c, { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: "desenho_tecnico" }, fluxo: ["desenho_tecnico", "em_modelagem", "em_pilotagem", "aprovado"] });
      const col = await prepararOtb(c);
      const antes = await contaModelos(c);
      await expect(criarSimulacao(c, col)).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/^obrigatorios_faltando_mover: [0-9a-f-]{36}=ncm_preenchido$/) });
      expect(await contaModelos(c)).toBe(antes);
    });
  });

  it("criar_card_simulacao_na_1a_coluna_passa: com em_modelagem como 1ª coluna do fluxo o card nasce dentro do limite; em loja sem a regra passa como hoje", async () => {
    await withTx(async (c) => {
      await montar(c, { permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: "em_modelagem" }, fluxo: ["em_modelagem", "em_pilotagem", "aprovado"] });
      const col = await prepararOtb(c);
      const r = await criarSimulacao(c, col);
      expect(await statusDe(c, r.rows[0].id)).toBe("em_modelagem");
    });
    await withTx(async (c) => {
      await garante(c);
      await prepararLoja(c, { permitidos: [], colunas: {}, fluxo: ["desenho_tecnico", "em_modelagem", "aprovado"] });
      const col = await prepararOtb(c);
      const r = await criarSimulacao(c, col);
      expect(await statusDe(c, r.rows[0].id)).toBe("em_modelagem");
    });
  });

  it("criar_card_simulacao: o texto vivo é o DEPOIS desta migration (md5 fixo) e o GRANT a authenticated foi mantido (aposentar = ocultar primeiro)", async () => {
    await withTx(async (c) => {
      await garante(c);
      const antes = (await um<{ m: string }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [SIG_CCS])).m;
      expect(antes).not.toBe(MD5_CCS_ANTES);
      expect(antes).toBe(OBRIG_996000_MD5.criarCardSimulacao.depois);
      expect((await um<{ x: boolean }>(c, "SELECT has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS x", [SIG_CCS])).x).toBe(true);
      expect((await um<{ x: boolean }>(c, "SELECT has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS x", [SIG_CCS])).x).toBe(false);
      expect(await md5Vivo(c, SIG_CCS)).toBe(antes);
    });
  });
});

// ───────────────────────── 11) direto_igual_ao_retrato (M-4): as duas normalizações andam juntas ─────────────────────────
interface Amostra { real: unknown; vazio?: unknown; cast: string; espacos?: boolean }
/** Por coluna de modelos: o valor "de verdade" (que muda o retrato), o valor "vazio" (que NÃO muda o que já está vazio) e o tipo. */
function amostraDe(udt: string, col: string, fk: Record<string, string>): Amostra | null {
  if (fk[col]) return { real: fk[col], cast: "uuid" };
  if (col === "origem") return { real: "revenda", cast: "text" };
  if (col === "tamanho_tipo") return { real: "letra", cast: "text" };
  if (col === "ncm") return { real: NCM1, cast: "text" }; // o gatilho do NCM exige 8 números
  switch (udt) {
    case "numeric": return { real: 5, vazio: 0, cast: "numeric" };
    case "int4": return { real: 3, vazio: 0, cast: "int" };
    case "text": case "varchar": return { real: "x", vazio: "", cast: "text", espacos: true };
    case "date": return { real: "2026-02-03", cast: "date" };
    case "jsonb": return { real: JSON.stringify([{ a: 1 }]), vazio: "[]", cast: "jsonb" };
    case "_text": return { real: ["x"], vazio: [], cast: "text[]" };
    case "_uuid": return { real: [randomUUID()], vazio: [], cast: "uuid[]" };
    case "uuid": return { real: randomUUID(), cast: "uuid" };
    default: return null;
  }
}
const chavesQueMudaram = (a: Record<string, unknown>, b: Record<string, unknown>): string[] =>
  Object.keys({ ...a, ...b }).filter((k) => JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)).sort();

describe.skipIf(!RODA)("obrig-trava-direta — direto_igual_ao_retrato (M-4, anti-drift das duas normalizações)", () => {
  it("para cada unidade col: de _obrig_unidades() (valor real, valor vazio e espaços nas pontas), recusar ⇔ o retrato (antes × depois) mudou, fora o preço de venda sozinho, o próprio NCM exigido e a origem (julgada pelo estado novo)", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      const cad = await criarCadastros(c);
      const cg = await criarCategoriaComGrupo(c, "ret");
      const novo = async (sql: string, args: unknown[]): Promise<string> => semJwt(c, async () => (await um<{ id: string }>(c, sql, args)).id);
      const fk: Record<string, string> = {
        categoria_principal_id: cad.cat1, subcategoria1_id: cg.sub1, subcategoria2_id: cg.sub2, estilista_id: cad.colab, linha_id: cad.linha,
        mes_id: await novo("INSERT INTO public.meses (tenant_id, mes, ordem) VALUES ($1, 'ITEST ret', 99) RETURNING id", [T]),
        ano_id: await novo("INSERT INTO public.anos (tenant_id, ano) VALUES ($1, 3999) RETURNING id", [T]),
        colecao_id: await novo("INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'ITEST ret colecao') RETURNING id", [T]),
      };
      const cols = (
        await c.query(
          `SELECT substring(k from 5) AS col, i.udt_name AS udt FROM jsonb_object_keys(public._obrig_unidades()) k
             JOIN information_schema.columns i ON i.table_schema = 'public' AND i.table_name = 'modelos' AND i.column_name = substring(k from 5) WHERE k LIKE 'col:%' ORDER BY 1`,
        )
      ).rows as { col: string; udt: string }[];
      expect(cols.length, "as 37 unidades col: de hoje").toBeGreaterThanOrEqual(37);
      const retrato = async (): Promise<Record<string, unknown>> => (await um<{ r: Record<string, unknown> }>(c, "SELECT public._obrig_retrato($1) AS r", [a])).r;
      const dono = (sql: string, args: unknown[]) => semJwt(c, () => c.query(sql, args));
      // colunas NOT NULL com valor padrão: o "vazio de base" é o próprio padrão
      const COM_PADRAO = new Set(["custos_adicionais", "origem", "tecidos_planejados", "versao"]);
      const base = async (col: string, v: unknown, cast: string): Promise<void> => {
        await entraComo(c, U_SUPER);
        if (v === null && COM_PADRAO.has(col)) await c.query(`UPDATE public.modelos SET "${col}" = DEFAULT WHERE id = $1`, [a]);
        else await c.query(`UPDATE public.modelos SET "${col}" = $2::${cast} WHERE id = $1`, [a, v]);
      };
      let comparados = 0;
      const pulados: string[] = [];
      const divergentes: string[] = [];
      for (const { col, udt } of cols) {
        const am = amostraDe(udt, col, fk);
        if (!am) { pulados.push(`${col}(tipo ${udt})`); continue; }
        if (col !== "origem") await dono("UPDATE public.modelos SET origem = 'interno' WHERE id = $1", [a]); // a coluna origem deixa o card comprado: o preço de venda deixa de ser gravável
        if (col !== "ncm") await dono("UPDATE public.modelos SET ncm = NULL WHERE id = $1", [a]); // o NCM exigido volta a ficar VAZIO (a coluna ncm, mais acima, o preencheu)
        // (base → novo): vazio → real; vazio → "vazio equivalente" (não muda o retrato); "x" → " x " (espaços nas pontas); real → vazio
        const casos: { rotulo: string; de: unknown; para: unknown }[] = [{ rotulo: "vazio→real", de: null, para: am.real }];
        if (am.vazio !== undefined) casos.push({ rotulo: "vazio→equivalente", de: null, para: am.vazio }, { rotulo: "real→vazio", de: am.real, para: am.vazio });
        if (am.espacos) casos.push({ rotulo: "x→ x ", de: "x", para: " x " });
        for (const cs of casos) {
          const nomeCaso = `${col} ${cs.rotulo}`;
          try {
            await c.query("SAVEPOINT ret");
            if (col === "nome" && cs.de === null) { await c.query("RELEASE SAVEPOINT ret"); continue; } // nome é NOT NULL: não existe "vazio" de base
            await base(col, cs.de, am.cast);
            const r0 = await retrato();
            let recusou = false;
            try {
              await como(c, U_SUPER, `UPDATE public.modelos SET "${col}" = $2::${am.cast} WHERE id = $1`, [a, cs.para]);
            } catch (e) {
              const er = e as { code?: string; message?: string };
              if (er.code === "P0001" && /^obrigatorios_faltando(:|_mover:)/.test(er.message ?? "")) recusou = true;
              else throw e; // a coluna tem OUTRA regra (restrição, gatilho): entra em "pulados"
            }
            if (recusou) await dono(`UPDATE public.modelos SET "${col}" = $2::${am.cast} WHERE id = $1`, [a, cs.para]);
            const mudaram = chavesQueMudaram(r0, await retrato()).filter((k) => k !== "col:preco_venda" && k !== "col:ncm" && k !== "col:origem"); // origem: o card é julgado com a origem NOVA (decisão 4; teste direto_troca_origem_julga_estado_novo) e a loja de teste não exige nada do comprado
            const esperaRecusa = mudaram.length > 0;
            comparados++;
            if (recusou !== esperaRecusa) divergentes.push(`${nomeCaso}: recusou=${recusou}, retrato mudou=${JSON.stringify(mudaram)}`);
            await c.query("RELEASE SAVEPOINT ret");
          } catch (e) {
            await c.query("ROLLBACK TO SAVEPOINT ret");
            await c.query("RELEASE SAVEPOINT ret");
            pulados.push(`${nomeCaso}: ${(e as Error).message}`);
          }
        }
      }
      expect(divergentes, "o conferente direto e o retrato precisam enxergar a MESMA mudança").toEqual([]);
      expect(comparados, "quantos pares (coluna, mudança) foram comparados").toBeGreaterThanOrEqual(100);
      // o que não pôde ser exercitado por regra própria da coluna (restrição, permissão de preço) fica pequeno e visível
      expect(pulados.length, `pulados: ${pulados.join(" | ")}`).toBeLessThanOrEqual(3);
    });
  });
});

// ───────────────────────── 12) Step 4b — "como alguém fura esta trava?" (cada tentativa vira teste) ─────────────────────────
/**
 * O card nasce com linhas filhas dos gatilhos (filas de recálculo e histórico do kanban) e a chave estrangeira (sem CASCADE) já recusa trocar o id de um card assim (23503). A fila é consumida depois:
 * o card SEM filha é o caso em que só o gatilho da 996000 segura a troca. Apaga essas 3 filhas (como o dono) para o teste exercitar o gatilho e não a chave estrangeira.
 */
async function semFilhasDoCard(c: Client, ids: string[]): Promise<void> {
  await entraComo(c, null);
  for (const t of ["custo_recalculo_fila", "kanban_recalculo_fila", "modelo_kanban_historico"]) {
    await c.query(`DELETE FROM public.${t} WHERE modelo_id = ANY($1::uuid[])`, [ids]);
  }
}

describe.skipIf(!RODA)("obrig-trava-direta — fura_* e consequencia_* (Step 4b)", () => {
  it("fura_api_direta_as_4_tabelas_e_os_verbos: INSERT, UPDATE, DELETE e upsert pelo PostgREST simulado, cada um recusado onde há obrigatório vazio (modelos, modelo_etiquetas) ou fechado pela permissão de coluna (produtos)", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c, LOJA_COMPRADO);
      await ligaModulosComprados(c);
      const l = await linhaInsumo(c, a);
      // modelos: UPDATE (dados), UPDATE (mover), INSERT adiantado, upsert; (DELETE do card não é uma gravação de dado: a exclusão tem as próprias guardas)
      await expect(comum(c, "UPDATE public.modelos SET descricao_produto = 'x' WHERE id = $1", [a])).rejects.toMatchObject({ code: "P0001" });
      await expect(mover(c, a, se)).rejects.toMatchObject({ code: "P0001" });
      await expect(inserir(c, [{ status: se }])).rejects.toMatchObject({ code: "P0001" });
      await expect(inserir(c, [{ id: a, status: sc }], U_COMUM, "ON CONFLICT (id) DO UPDATE SET nome = 'x'")).rejects.toMatchObject({ code: "P0001" });
      // modelo_etiquetas: os 3 verbos e o upsert
      await expect(novoInsumo(c, a)).rejects.toMatchObject({ code: "P0001" });
      await expect(como(c, U_COMUM, "UPDATE public.modelo_etiquetas SET consumo = 8 WHERE id = $1", [l])).rejects.toMatchObject({ code: "P0001" });
      await expect(como(c, U_COMUM, "DELETE FROM public.modelo_etiquetas WHERE id = $1", [l])).rejects.toMatchObject({ code: "P0001" });
      await expect(como(c, U_COMUM, "INSERT INTO public.modelo_etiquetas (id, tenant_id, modelo_id, numero) VALUES ($1, $2, $3, 1) ON CONFLICT (id) DO UPDATE SET numero = 9", [l, T, a])).rejects.toMatchObject({ code: "P0001" });
      // produtos: nenhuma coluna de dado é gravável (42501); só o vínculo e o mix
      const card = await criarCardComprado(c, "revenda", {}, null);
      await expect(comum(c, "UPDATE public.produtos_acabados SET nome = 'x' WHERE modelo_id = $1", [card])).rejects.toMatchObject({ code: "42501" });
      await expect(comum(c, "INSERT INTO public.produtos_acabados (tenant_id, nome) VALUES ($1, 'x')", [T])).rejects.toMatchObject({ code: "42501" }); // nem INSERT nem DELETE: só UPDATE em mix_id e modelo_id
      await expect(comum(c, "DELETE FROM public.produtos_acabados WHERE modelo_id = $1", [card])).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("fura_apagar_obrigatorio_recusa: esvaziar o NCM de um card completo na coluna exigida recusa (o exigido ficaria vazio); fura_duas_instrucoes_mesma_txn: preencher, mover e esvaziar de novo na mesma transação — a última recusa", async () => {
    await withTx(async (c) => {
      const { b } = await montar(c);
      await esperaRecusa(comum(c, "UPDATE public.modelos SET ncm = NULL WHERE id = $1", [b]), b, ["ncm_preenchido"]);
      expect(await campo(c, b, "ncm")).toBe(NCM1);
      const x = await criarCard(c, { autor: null, status: sc });
      await comum(c, "UPDATE public.modelos SET ncm = $2 WHERE id = $1", [x, NCM1]);
      await mover(c, x, se);
      await esperaRecusa(comum(c, "UPDATE public.modelos SET ncm = NULL WHERE id = $1", [x]), x, ["ncm_preenchido"]);
      expect(await statusDe(c, x)).toBe(se);
      expect(await campo(c, x, "ncm")).toBe(NCM1);
    });
  });

  it("consequencia_apagar_em_coluna_anterior_e_voltar_passa (ponto 15 — DECISÃO aceita, não é furo): voltar a b, esvaziar o NCM ali (nada é exigido em b) e subir de novo até c passa; d continua recusado", async () => {
    await withTx(async (c) => {
      const { b } = await montar(c);
      await mover(c, b, sb);
      await comum(c, "UPDATE public.modelos SET ncm = NULL WHERE id = $1", [b]);
      await mover(c, b, sc);
      expect(await statusDe(c, b)).toBe(sc);
      await expect(mover(c, b, sd)).rejects.toMatchObject(recusaMsg(msgMover(b)));
      expect(await statusDe(c, b)).toBe(sc);
    });
  });

  it("fura_update_status_ordem_e_dado_na_mesma_instrucao: com a Ordem cancelada, ligar a Ordem + mudar o nome + mover para e na MESMA instrução recusa (o mover); consequencia_cancelar_ordem_editar_reenviar_passa (ponto 15 — DECISÃO aceita): cancelar a Ordem, editar o nome e reenviar segue livre", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1", [a]);
      await expect(comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = true, nome = 'furo', status_desenvolvimento = $2 WHERE id = $1", [a, se])).rejects.toMatchObject(recusaMsg(msgMover(a)));
      expect(await statusDe(c, a)).toBe(sc);
      expect(await nomeDe(c, a)).toBe(NOME0);
      // com a Ordem ligada na linha de ANTES, a mesma instrução cai primeiro no DADO
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1", [a]);
      await esperaRecusa(comum(c, "UPDATE public.modelos SET nome = 'furo', status_desenvolvimento = $2 WHERE id = $1", [a, se]), a, ["ncm_preenchido"]);
      // a consequência aceita: sem Ordem o card não está no kanban e nada é exigido (como o Salvar do Sheet: o nome muda e a Ordem volta)
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1", [a]);
      await comum(c, "UPDATE public.modelos SET nome = 'editado sem Ordem' WHERE id = $1", [a]);
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1", [a]);
      expect(await nomeDe(c, a)).toBe("editado sem Ordem");
      expect(await statusDe(c, a)).toBe(sc);
    });
  });

  it("fura_trocar_id_recusa: trocar o id do card (sozinho, com um dado, com o status, em 2 linhas ou em cadeia) ou o id do insumo é recusado com obrigatorios_id_alterado; troca em par recusada pela chave primária; produto não tem permissão no id; loja sem a regra segue como hoje", async () => {
    await withTx(async (c) => {
      const { a, b } = await montar(c);
      await semFilhasDoCard(c, [a, b]);
      const recusaId = { code: "P0001", message: expect.stringMatching(/^obrigatorios_id_alterado:/) };
      const antes = await contaModelos(c);
      const [n1, n2, n3, n4] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      // B está em c com NCM preenchido: uma edição de dado sozinha passa; só o id trocado junto escaparia do julgamento (linha sem par)
      await comum(c, "UPDATE public.modelos SET nome = 'sem trocar id passa' WHERE id = $1", [b]);
      await expect(comum(c, "UPDATE public.modelos SET id = $2 WHERE id = $1", [b, n1])).rejects.toMatchObject(recusaId);
      await expect(comum(c, "UPDATE public.modelos SET id = $2, nome = 'furo' WHERE id = $1", [b, n1])).rejects.toMatchObject(recusaId);
      // A está em c com o NCM exigido vazio: id + dado e id + status (além do limite) também caem no id, antes do dado e do mover
      await expect(comum(c, "UPDATE public.modelos SET id = $2, nome = 'furo' WHERE id = $1", [a, n2])).rejects.toMatchObject(recusaId);
      await expect(comum(c, "UPDATE public.modelos SET id = $2, status_desenvolvimento = $3 WHERE id = $1", [a, n2, se])).rejects.toMatchObject(recusaId);
      await expect(comum(c, "UPDATE public.modelos SET id = $2, nome = 'furo', status_desenvolvimento = $3 WHERE id = $1", [a, n2, se])).rejects.toMatchObject(recusaId);
      // 2 linhas: uma que troca o id e outra que só muda o nome, na mesma instrução
      await expect(
        comum(c, "UPDATE public.modelos SET id = CASE WHEN id = $1 THEN $3::uuid ELSE id END, nome = 'furo2' WHERE id IN ($1, $2)", [b, a, n3]),
      ).rejects.toMatchObject(recusaId);
      // troca de ids entre as 2 linhas: a chave primária (sem adiamento) já recusa antes de qualquer julgamento
      await expect(
        comum(c, "UPDATE public.modelos SET id = CASE WHEN id = $1 THEN $2::uuid ELSE $1::uuid END WHERE id IN ($1, $2)", [a, b]),
      ).rejects.toMatchObject({ code: "23505" });
      // cadeia a -> b e b -> n4 (n4 novo): conforme a ordem das linhas cai na chave primária (23505) ou no id sem par; nunca passa
      const cadeia = await comum(c, "UPDATE public.modelos SET id = CASE WHEN id = $1 THEN $2::uuid ELSE $3::uuid END WHERE id IN ($1, $2)", [a, b, n4]).then(
        () => "passou",
        (e: { code?: string; message?: string }) => (e.code === "23505" ? "23505" : `${e.code} ${(e.message ?? "").split(":")[0]}`),
      );
      expect(["23505", "P0001 obrigatorios_id_alterado"]).toContain(cadeia);
      // nada mudou (as recusas voltaram ao savepoint de cada instrução)
      expect(await contaModelos(c)).toBe(antes);
      expect(await nomeDe(c, a)).toBe(NOME0);
      expect(await statusDe(c, a)).toBe(sc);
      expect(await campo(c, b, "nome")).toBe("sem trocar id passa");
      // insumo: o id da linha trocado junto com o consumo recusa (B tem o NCM preenchido: sem trocar o id, o consumo muda)
      const l = await linhaInsumo(c, b);
      await comum(c, "UPDATE public.modelo_etiquetas SET consumo = 5 WHERE id = $1", [l]);
      await expect(comum(c, "UPDATE public.modelo_etiquetas SET id = $2, consumo = 9 WHERE id = $1", [l, n1])).rejects.toMatchObject(recusaId);
      await expect(comum(c, "UPDATE public.modelo_etiquetas SET id = $2 WHERE id = $1", [l, n1])).rejects.toMatchObject(recusaId);
      expect(await consumoDe(c, l)).toBe(5);
      // produto: quem está logado não tem permissão de coluna no id (só em mix_id e modelo_id)
      for (const t of ["produtos_acabados", "produtos_importados"]) {
        await expect(comum(c, `UPDATE public.${t} SET id = id WHERE false`)).rejects.toMatchObject({ code: "42501" });
      }
      // loja sem a regra ligada: o id muda como sempre (a regra só vale onde há obrigatório)
      await prepararLoja(c, { permitidos: [], colunas: {}, fluxo: FLUXO5 });
      await comum(c, "UPDATE public.modelos SET id = $2 WHERE id = $1", [a, n2]);
      expect(await campo(c, n2, "nome")).toBe(NOME0);
    });
  });

  it("super_admin_troca_id_loja_sem_regra_nao_e_recusada_pela_trava (M-3): a recusa da troca de id vale SÓ na loja com a regra ligada, também para o super admin (C14); com a regra desligada a trava não tem efeito nenhum", async () => {
    await withTx(async (c) => {
      const { a, b } = await montar(c); // regra LIGADA
      await semFilhasDoCard(c, [a]); // sem filha a chave estrangeira não esconde o que a trava faz
      const l = await linhaInsumo(c, b); // o insumo fica no outro card: um card com insumo tem filha e a chave estrangeira recusaria a troca do id dele
      const recusaId = { code: "P0001", message: expect.stringMatching(/^obrigatorios_id_alterado:/) };
      const [n1, n2] = [randomUUID(), randomUUID()];
      // regra ligada: o super admin é recusado como qualquer pessoa (C14), no card e no insumo
      await expect(como(c, U_SUPER, "UPDATE public.modelos SET id = $2 WHERE id = $1", [a, n1])).rejects.toMatchObject(recusaId);
      await expect(como(c, U_SUPER, "UPDATE public.modelo_etiquetas SET id = $2 WHERE id = $1", [l, n1])).rejects.toMatchObject(recusaId);
      // regra DESLIGADA (lista da loja vazia = o freio rápido): nada recusa, nem o super admin; o que o banco já recusa por chave estrangeira continua recusado, e o teste só prova que a trava não age
      await prepararLoja(c, { permitidos: [], colunas: {}, fluxo: FLUXO5 });
      expect((await como(c, U_SUPER, "UPDATE public.modelo_etiquetas SET id = $2 WHERE id = $1", [l, n2])).rowCount).toBe(1);
      expect((await como(c, U_SUPER, "UPDATE public.modelos SET id = $2 WHERE id = $1", [a, n1])).rowCount).toBe(1);
      expect(await campo(c, n1, "nome")).toBe(NOME0);
      // e a regra com lista cheia mas SEM coluna escolhida também é regra desligada
      await prepararLoja(c, { permitidos: ["ncm_preenchido"], colunas: {}, fluxo: FLUXO5 });
      expect((await como(c, U_SUPER, "UPDATE public.modelos SET id = $2 WHERE id = $1", [n1, a])).rowCount).toBe(1);
      expect(await campo(c, a, "nome")).toBe(NOME0);
    });
  });

  it("consequencia_ordem_desligar_esvaziar_religar_na_coluna_exigida_passa (D4: o card NA coluna exigida entra com o campo vazio; R8 recusa o religar/desreprovar ALÉM dela): cancelar a Ordem, esvaziar o NCM exigido e religar a Ordem passa e o card fica em c com o NCM vazio; pela Ordem a sequência só vale para card ainda não enviado (ordem_com_explosao), mas pelo Reprovado do Planejamento vale também para card JÁ enviado à Explosão (M-2)", async () => {
    await withTx(async (c) => {
      const { b } = await montar(c);
      expect(await campo(c, b, "ncm")).toBe(NCM1);
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1", [b]);
      await comum(c, "UPDATE public.modelos SET ncm = NULL WHERE id = $1", [b]); // sem Ordem não há posição: nada é exigido
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = true, ordem_criacao_enviada_at = now() WHERE id = $1", [b]); // religar na coluna exigida (c) passa: D4
      expect(await campo(c, b, "ordem_criacao_enviada")).toBe(true);
      expect(await campo(c, b, "ncm")).toBeNull();
      expect(await statusDe(c, b)).toBe(sc);
      // a partir daí o card é igual ao A (coluna c, NCM exigido vazio): qualquer outra edição de dado recusa e subir mais uma coluna também
      await esperaRecusa(comum(c, "UPDATE public.modelos SET nome = 'depois de religar' WHERE id = $1", [b]), b, ["ncm_preenchido"]);
      await expect(mover(c, b, sd)).rejects.toMatchObject(recusaMsg(msgMover(b)));
      // PELA ORDEM, com o card já na Explosão a sequência nem começa: cancelar a Ordem é recusado pelo gatilho que já existe
      const x = await criarCard(c, { autor: null, status: sc, campos: { ncm: NCM1 } });
      await semJwt(c, async () => {
        await c.query("UPDATE public.modelos SET enviado_cad = true WHERE id = $1", [x]);
      });
      await expect(comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1", [x])).rejects.toMatchObject({ code: "P0001", message: expect.stringMatching(/^ordem_com_explosao:/) });
      expect(await campo(c, x, "ordem_criacao_enviada")).toBe(true);
      await esperaRecusa(comum(c, "UPDATE public.modelos SET ncm = NULL WHERE id = $1", [x]), x, ["ncm_preenchido"]);
      // PELO REPROVADO do Planejamento (M-2), a mesma sequência vale para esse mesmo card JÁ enviado à Explosão: reprovar, esvaziar o NCM e desreprovar passam (a Ordem nem é tocada) e o card
      // termina em c, enviado, com o NCM vazio. Decisão já aceita (ponto 15 cita o Reprovado do Planejamento): o que estava errado era só o texto que dava o furo como restrito a card não enviado.
      await comum(c, "UPDATE public.modelos SET status_planejamento = 'reprovado' WHERE id = $1", [x]);
      await comum(c, "UPDATE public.modelos SET ncm = NULL WHERE id = $1", [x]); // sem posição: nada é exigido
      await comum(c, "UPDATE public.modelos SET status_planejamento = 'em_planejamento' WHERE id = $1", [x]); // desreprovar na coluna exigida (c) passa: D4
      expect(await campo(c, x, "enviado_cad")).toBe(true);
      expect(await campo(c, x, "ordem_criacao_enviada")).toBe(true);
      expect(await campo(c, x, "ncm")).toBeNull();
      expect(await statusDe(c, x)).toBe(sc);
      // a partir daí é igual ao card A: editar dado e subir mais uma coluna recusam
      await esperaRecusa(comum(c, "UPDATE public.modelos SET nome = 'depois de desreprovar' WHERE id = $1", [x]), x, ["ncm_preenchido"]);
      await expect(mover(c, x, sd)).rejects.toMatchObject(recusaMsg(msgMover(x)));
    });
  });

  it("fura_insert_adiantado_variantes: card criado adiantado com Ordem, sem Ordem e com o Planejamento Reprovado recusa; lancado = true no INSERT é fechado por outra guarda (só o servidor lança)", async () => {
    await withTx(async (c) => {
      await montar(c);
      const antes = await contaModelos(c);
      for (const [rotulo, linha] of [
        ["com Ordem", { status: se, ordem: true }],
        ["sem Ordem", { status: se, ordem: false }],
      ] as const) {
        const id = randomUUID();
        await expect(inserir(c, [{ id, ...linha }]), rotulo).rejects.toMatchObject(recusaMsg(msgMover(id)));
      }
      // com o Planejamento Reprovado (a coluna do Desenvolvimento ainda conta para o limite do card novo)
      const rep = randomUUID();
      await expect(
        como(c, U_COMUM, "INSERT INTO public.modelos (id, tenant_id, nome, origem, status_desenvolvimento, status_planejamento) VALUES ($1, $2, 'x', 'interno', $3, 'reprovado')", [rep, T, se]),
      ).rejects.toMatchObject(recusaMsg(msgMover(rep)));
      // já lançado: quem pode gravar lancado = true não é o authenticated (guarda de outra frente); se a guarda deixar de existir, este teste avisa
      const lan = randomUUID();
      const r = await como(c, U_COMUM, "INSERT INTO public.modelos (id, tenant_id, nome, origem, status_desenvolvimento, lancado) VALUES ($1, $2, 'x', 'interno', $3, true)", [lan, T, se]).then(
        () => "passou",
        (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`,
      );
      expect(r, "INSERT direto com lancado = true: precisa estar fechado por OUTRA guarda (Invariante 6: Lançado só pelo servidor)").not.toBe("passou");
      expect(await contaModelos(c)).toBe(antes);
    });
  });

  it("fura_rpcs_que_gravam_modelos_tem_linha_na_tabela_7_5: toda função concedida a authenticated que grava modelos está na lista conferida contra 7.5/7.5b (função nova que grava modelos reprova até alguém decidir a trava)", async () => {
    await withTx(async (c) => {
      await garante(c);
      const r = await c.query(
        `SELECT p.proname FROM pg_proc p
          WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
            AND p.prosrc ~* '(update\\s+(public\\.)?modelos\\M|insert\\s+into\\s+(public\\.)?modelos\\M|delete\\s+from\\s+(public\\.)?modelos\\M)'
          ORDER BY 1`,
      );
      // cada nome com a linha da tabela 7.5/7.5b que decide a trava
      const CONFERIDAS: Record<string, string> = {
        salvar_card_planejamento: "7.5 núcleo do Sheet: trava (T3); trocar a origem e sair do Reprovado: gatilho de posição (R8)",
        importar_modelo_linha: "7.5 Importar em item existente: trava dura (R7)",
        importar_produto_linha: "7.5 Importar em produto existente: trava dura (R7)",
        integracao_salvar: "7.5 Integração: trava com a regra 3 (R7)",
        exportar_salvar_produtos: "7.5 Exportar dados: passa (D5)",
        otb_atribuir_card: "7.5 OTB: passa (I-3, R7)", otb_salvar_colecao: "7.5 OTB: passa (I-3, R7)", otb_excluir_colecao: "7.5 OTB: passa",
        otb_importar_colecoes: "7.5 OTB: passa",
        conjunto_adicionar: "7.5 Conjunto: passa (I-3, R7)", conjunto_remover: "7.5 Conjunto: passa (I-3, R7)",
        criar_card_simulacao: "7.5b criar card adiantado: fechado nesta task (decisão 3)",
        kanban_mover: "7.5b arrastar com a chave ligada (T6B)", kanban_restaurar: "7.5b desligar a chave: passa",
        etapas_pl_mover: "só status_etapa_pl (Etapas PL): não é coluna do Desenvolvimento", etapas_pl_restaurar: "só status_etapa_pl (Etapas PL)",
        excluir_cad: "só enviado_cad = false (voltar para o Desenvolvimento): passa", voltar_modelo_desenvolvimento: "7.5b voltar: passa (GUC da Explosão)",
        lancar_modelo: "7.5 Lançar: passa (D5); desfazer o lançamento também passa: não é evento do gatilho de posição (R8)",
        marcar_etapa_verificada: "só revisao_pendente: passa", marcar_revisao_pendente: "só revisao_pendente: passa", marcar_revisao_por_mudanca: "só revisao_pendente: passa",
        salvar_terceirizados: "só revisao_pendente (PCP): passa", salvar_config_loja: "revela a REF automática da loja (ref é isenta): passa",
      };
      const vivas = r.rows.map((x) => x.proname as string);
      const semLinha = vivas.filter((n) => !(n in CONFERIDAS));
      expect(semLinha, "função nova que grava modelos e é chamável por authenticated: decida a trava (7.5) e registre aqui").toEqual([]);
      const sumidas = Object.keys(CONFERIDAS).filter((n) => !vivas.includes(n));
      expect(sumidas, "função da lista que não grava mais modelos (ou foi removida): tire da lista").toEqual([]);
    });
  });
});

// ───────────────────────── 13) fura_duas_pessoas: 2 conexões, COMMIT de verdade ─────────────────────────
const PAGINAS_T4 = ["criacao_planejamento", "criacao_desenvolvimento"];
describe.skipIf(!RODA)("obrig-trava-direta — fura_duas_pessoas (2 conexões, COMMIT real, cópia local)", () => {
  it("duas pessoas ao mesmo tempo: a conferência é a do estado de DEPOIS de cada instrução; nas duas ordens de COMMIT nunca sobra card além do teto com o obrigatório vazio; a trava de linha do card serializa o insumo", async (ctx) => {
    const d = destinoDaCorrida();
    if (!d.ok) ctx.skip();
    const adm = await conecta();
    const pronto = (
      await adm.query(
        `SELECT to_regprocedure($1) IS NOT NULL AND pg_get_functiondef(to_regprocedure($1)) !~ 'neutro \\(freio'
                AND (SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'trg\\_zz\\_obrig\\_trava\\_direta%' AND NOT tgisinternal AND tgenabled = 'O') = 7 AS ok`,
        [SIG_CONF],
      )
    ).rows[0].ok as boolean;
    if (!pronto) {
      await adm.end();
      ctx.skip(); // a migration não está aplicada DE VERDADE na cópia: só quem aplica é o dono / o executor, fora do teste
    }
    const marca = `T4CORRIDA ${Date.now().toString(36)}`;
    const u1 = randomUUID();
    const u2 = randomUUID();
    const cards: string[] = [];
    let c1: Client | null = null;
    let c2: Client | null = null;
    // a Loja Teste: o estado de antes (devolvido no finally e CONFERIDO)
    const COLS = "status_kanban, revenda_kanban_colunas, kanban_automatico, kanban_requisitos, obrig_colunas, obrig_exige_envio, modules";
    const cfgAntes = (await adm.query(`SELECT ${COLS} FROM public.tenant_config WHERE tenant_id = $1`, [T])).rows[0];
    const permAntes = (await adm.query("SELECT campos FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T])).rows[0] ?? null;
    const guc = (on: boolean) => adm.query("SELECT set_config('app.kanban_chave', $1, false), set_config('app.kanban_sistema', $2, false)", [on ? "rpc" : "", on ? "teste" : ""]);
    const novoCard = async (status: string, ncm: string | null): Promise<string> => {
      await adm.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: u1, role: "authenticated" })]);
      try {
        const id = (
          await adm.query(
            "INSERT INTO public.modelos (tenant_id, nome, origem, ordem_criacao_enviada, status_desenvolvimento, ncm) VALUES ($1, $2, 'interno', true, $3, $4) RETURNING id",
            [T, `${marca} card`, status, ncm],
          )
        ).rows[0].id as string;
        cards.push(id);
        return id;
      } finally {
        await adm.query("SELECT set_config('request.jwt.claims', '', false)");
      }
    };
    const estado = async (id: string) => (await adm.query("SELECT status_desenvolvimento AS st, ncm FROM public.modelos WHERE id = $1", [id])).rows[0] as { st: string; ncm: string | null };
    try {
      // --- a cena (tudo COMMITADO e marcado) ---
      for (const u of [u1, u2]) {
        await adm.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [u, `${u}@t4corrida.teste`]);
        await adm.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')", [u, T, `${u}@t4corrida.teste`, `${marca} ${u.slice(0, 4)}`]);
        for (const pg of PAGINAS_T4) await adm.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [u, T, pg]);
      }
      await adm.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
      await adm.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, ["ncm_preenchido"]]);
      await guc(true);
      await adm.query(
        `UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = '[]'::jsonb, kanban_automatico = false, kanban_requisitos = '{}'::jsonb,
                obrig_colunas = $3::jsonb, obrig_exige_envio = true, modules = coalesce(modules, '{}'::jsonb) || '{"criacao": true}'::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify(FLUXO5.map((k) => ({ key: k, label: k.toUpperCase() }))), JSON.stringify({ proprio: { ncm_preenchido: sc }, comprado: {} })],
      );
      await guc(false);
      c1 = await conecta();
      c2 = await conecta();
      await c1.query("SET statement_timeout = '20s'");
      await c2.query("SET statement_timeout = '20s'");
      await entra(c1, u1);
      await entra(c2, u2);
      const pid1 = await pidDe(c1);
      const pid2 = await pidDe(c2);

      // --- ordem 1: a pessoa 1 esvazia o NCM em b (nada exigido ali) e AINDA NÃO commitou; a pessoa 2 move para e (b → e) e fica esperando a linha ---
      const x = await novoCard(sb, NCM1);
      await c1.query("BEGIN");
      expect((await dispara(c1, "UPDATE public.modelos SET ncm = NULL WHERE id = $1", [x])).ok, "esvaziar o NCM em b passa").toBe(true);
      await c2.query("BEGIN");
      const p2 = dispara(c2, "UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [x, se]);
      expect(await esperaBloqueio(adm, pid2), "a pessoa 2 espera a linha da pessoa 1").toBe(true);
      await c1.query("COMMIT");
      const r2 = await p2;
      expect(r2.ok, "o estado conferido é o de DEPOIS da 1ª pessoa: NCM vazio + mover para além do teto recusa").toBe(false);
      if (!r2.ok) expect({ code: r2.code, msg: r2.msg }).toEqual({ code: "P0001", msg: `obrigatorios_faltando_mover: ${x}=ncm_preenchido` });
      await c2.query("ROLLBACK");
      expect(await estado(x)).toEqual({ st: sb, ncm: null });

      // --- ordem 2: a pessoa 2 move para e (card completo) e ainda não commitou; a pessoa 1 tenta esvaziar o NCM e espera ---
      const y = await novoCard(sb, NCM1);
      await c2.query("BEGIN");
      expect((await dispara(c2, "UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [y, se])).ok, "mover um card completo para e passa").toBe(true);
      await c1.query("BEGIN");
      const p1 = dispara(c1, "UPDATE public.modelos SET ncm = NULL WHERE id = $1", [y]);
      expect(await esperaBloqueio(adm, pid1), "a pessoa 1 espera a linha da pessoa 2").toBe(true);
      await c2.query("COMMIT");
      const r1 = await p1;
      expect(r1.ok, "depois do COMMIT da pessoa 2 o card está em e: esvaziar o NCM ali recusa").toBe(false);
      if (!r1.ok) expect({ code: r1.code, msg: r1.msg }).toEqual({ code: "P0001", msg: `obrigatorios_faltando: ${y}=ncm_preenchido` });
      await c1.query("ROLLBACK");
      expect(await estado(y)).toEqual({ st: se, ncm: NCM1 });

      // --- insumo × mover: o insumo trava a linha do card ANTES de ler a coluna, então espera a outra pessoa terminar de mover ---
      const z = await novoCard(sb, null);
      await c1.query("BEGIN");
      expect((await dispara(c1, "UPDATE public.modelos SET status_desenvolvimento = $2 WHERE id = $1", [z, sc])).ok, "mover b → c (o limite) passa").toBe(true);
      await c2.query("BEGIN");
      const pi2 = dispara(c2, "INSERT INTO public.modelo_etiquetas (tenant_id, modelo_id, numero, consumo) VALUES ($1, $2, 1, 1)", [T, z]);
      expect(await esperaBloqueio(adm, pid2), "o insumo espera a linha do card").toBe(true);
      await c1.query("COMMIT");
      const ri = await pi2;
      expect(ri.ok, "o insumo é conferido contra a coluna que a outra pessoa deixou (c): NCM vazio recusa").toBe(false);
      if (!ri.ok) expect({ code: ri.code, msg: ri.msg }).toEqual({ code: "P0001", msg: `obrigatorios_faltando: ${z}=ncm_preenchido` });
      await c2.query("ROLLBACK");
      expect(Number((await adm.query("SELECT count(*) AS n FROM public.modelo_etiquetas WHERE modelo_id = $1", [z])).rows[0].n)).toBe(0);
    } finally {
      const falhas: string[] = [];
      for (const c of [c1, c2]) {
        if (!c) continue;
        await c.query("ROLLBACK").catch(() => {});
        await c.end().catch(() => {});
      }
      const passo = async (nome: string, sql: string, p: unknown[] = []) => adm.query(sql, p as any[]).catch((e: Error) => falhas.push(`${nome}: ${e.message}`));
      await adm.query("SELECT set_config('request.jwt.claims', '', false)").catch(() => {});
      await passo("insumos", "DELETE FROM public.modelo_etiquetas WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("cards", "DELETE FROM public.modelos WHERE id = ANY($1::uuid[])", [cards]);
      await passo("filas custo", "DELETE FROM public.custo_recalculo_fila WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("filas kanban", "DELETE FROM public.kanban_recalculo_fila WHERE modelo_id = ANY($1::uuid[])", [cards]);
      await passo("permissoes", "DELETE FROM public.user_permissions WHERE user_id = ANY($1::uuid[])", [[u1, u2]]);
      await passo("users", "DELETE FROM public.users WHERE id = ANY($1::uuid[])", [[u1, u2]]);
      await passo("auth.users", "DELETE FROM auth.users WHERE id = ANY($1::uuid[])", [[u1, u2]]);
      // a Loja Teste volta ao que era
      await guc(true).catch(() => {});
      await passo(
        "tenant_config",
        `UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = $3::jsonb, kanban_automatico = $4, kanban_requisitos = $5::jsonb, obrig_colunas = $6::jsonb, obrig_exige_envio = $7, modules = $8::jsonb WHERE tenant_id = $1`,
        [T, JSON.stringify(cfgAntes.status_kanban), JSON.stringify(cfgAntes.revenda_kanban_colunas), cfgAntes.kanban_automatico, JSON.stringify(cfgAntes.kanban_requisitos), JSON.stringify(cfgAntes.obrig_colunas), cfgAntes.obrig_exige_envio, JSON.stringify(cfgAntes.modules)],
      );
      await guc(false).catch(() => {});
      await passo("permitidos", "DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
      if (permAntes) await passo("permitidos (volta)", "INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, permAntes.campos]);
      await passo("auditoria", "DELETE FROM public.audit_log WHERE tenant_id = $1 AND (user_id = ANY($2::uuid[]) OR registro_id = ANY($3::uuid[]) OR coalesce(descricao, '') LIKE $4 OR dados::text LIKE $4)", [T, [u1, u2], [...cards, u1, u2], `%${marca}%`]);
      // conferência: a Loja Teste ficou IGUAL ao que era
      const cfgDepois = (await adm.query(`SELECT ${COLS} FROM public.tenant_config WHERE tenant_id = $1`, [T]).catch(() => ({ rows: [null] }))).rows[0];
      const permDepois = (await adm.query("SELECT campos FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]).catch(() => ({ rows: [] }))).rows[0] ?? null;
      if (JSON.stringify(cfgDepois) !== JSON.stringify(cfgAntes)) falhas.push(`a configuracao da Loja Teste NAO voltou ao que era: antes=${JSON.stringify(cfgAntes)} depois=${JSON.stringify(cfgDepois)}`);
      if (JSON.stringify(permDepois) !== JSON.stringify(permAntes)) falhas.push(`a lista do nivel 1 da Loja Teste NAO voltou ao que era: antes=${JSON.stringify(permAntes)} depois=${JSON.stringify(permDepois)}`);
      await adm.end().catch(() => {});
      if (falhas.length > 0) throw new Error(`limpeza da corrida incompleta (marca ${marca}): ${falhas.join(" | ")}`);
    }
  }, 60_000);
});

// ───────────────────────── 14) a migration e os inversos ─────────────────────────
describe.skipIf(!RODA)("obrig-trava-direta — migration, _down e _down_drop", () => {
  it("registro: os md5 do registro (obrig-trava-direta-dados.ts) batem com o cabeçalho ACCEPTED-MD5 da migration, com o texto vivo (DEPOIS) e com o texto neutro do _down; a cadeia do Backend ganha o elo da criar_card_simulacao", async () => {
    const cab = ler(MIG).split("SET client_encoding")[0];
    const { conferente, gatilho, posicao, criarCardSimulacao: ccs } = OBRIG_996000_MD5;
    for (const m of [conferente.depois, conferente.neutro, gatilho.depois, gatilho.neutro, posicao.depois, posicao.neutro, ccs.antes, ccs.depois]) expect(cab, `o cabeçalho cita ${m}`).toContain(m);
    await withTx(async (c) => {
      await garante(c);
      expect([await md5Vivo(c, conferente.sig), await md5Vivo(c, gatilho.sig), await md5Vivo(c, posicao.sig), await md5Vivo(c, ccs.sig)]).toEqual([conferente.depois, gatilho.depois, posicao.depois, ccs.depois]);
      await aplica(c, DOWN);
      expect([await md5Vivo(c, conferente.sig), await md5Vivo(c, gatilho.sig), await md5Vivo(c, posicao.sig), await md5Vivo(c, ccs.sig)]).toEqual([conferente.neutro, gatilho.neutro, posicao.neutro, ccs.antes]);
    });
    // o elo ANTES → DEPOIS entra na cadeia do pino antigo (BK_MD5.depois da B5 = ANTES desta migration); a função sem elo não ganha nada
    expect(BK_MD5[ccs.sig].depois, "o ANTES da 996000 é o DEPOIS da B5").toBe(ccs.antes);
    expect(md5BkSucessor(ccs.sig, ccs.antes)).toContain(ccs.depois);
    expect(md5BkSucessor(ccs.sig, BK_MD5[ccs.sig].antes)).toEqual([BK_MD5[ccs.sig].antes, ccs.antes, ccs.depois]);
    expect(OBRIG_996000_SUCESSORAS_BK.map((e) => e.sig)).toEqual([ccs.sig]);
    expect(md5BkSucessor("public.otb_excluir_colecao(uuid)", BK_MD5["public.otb_excluir_colecao(uuid)"].antes)).not.toContain(ccs.depois);
  });

  it("ida_idempotente: aplicar a ida de novo com tudo no lugar não muda nada (mesmos md5, 7 gatilhos da trava direta e o da posição)", async () => {
    await withTx(async (c) => {
      await garante(c);
      const antes = [await md5Vivo(c, SIG_CONF), await md5Vivo(c, SIG_TRG), await md5Vivo(c, SIG_POS), await md5Vivo(c, SIG_CCS)];
      await aplica(c, MIG);
      expect([await md5Vivo(c, SIG_CONF), await md5Vivo(c, SIG_TRG), await md5Vivo(c, SIG_POS), await md5Vivo(c, SIG_CCS)]).toEqual(antes);
      expect(await nPos(c)).toBe(1);
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_trigger WHERE tgname LIKE 'trg\\_zz\\_obrig\\_trava\\_direta%' AND NOT tgisinternal")).n)).toBe(7);
    });
  });

  it("down_freio: o _down deixa a trava SEM efeito (a gravação com NCM vazio passa), criar_card_simulacao volta ao texto de antes (md5 05334a66…) e rodar 2x é no-op; a ida volta a travar", async () => {
    await withTx(async (c) => {
      const { a } = await montar(c);
      await esperaRecusa(comum(c, "UPDATE public.modelos SET nome = 'trava viva' WHERE id = $1", [a]), a, ["ncm_preenchido"]);
      await aplica(c, DOWN);
      await aplica(c, DOWN); // idempotente
      expect(await md5Vivo(c, SIG_CCS)).toBe(MD5_CCS_ANTES);
      await comum(c, "UPDATE public.modelos SET nome = 'freio' WHERE id = $1", [a]);
      expect(await nomeDe(c, a)).toBe("freio");
      expect(await conferir(c, U_COMUM, "modelos", null, null)).toBe(false); // a sonda neutra
      // o gatilho de posição fica inerte junto: religar a Ordem além do teto passa
      const alem = await criarCard(c, { autor: null, status: se, ordemEnviada: false });
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1", [alem]);
      expect(await campo(c, alem, "ordem_criacao_enviada")).toBe(true);
      expect(await nPos(c)).toBe(1);
      expect(await nPosFim(c)).toBe(1);
      await comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = false WHERE id = $1", [alem]);
      // os 7 gatilhos FICAM (inertes): o _down_drop é quem os apaga
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_trigger WHERE tgname LIKE 'trg\\_zz\\_obrig\\_trava\\_direta%' AND NOT tgisinternal")).n)).toBe(7);
      await aplica(c, MIG); // a ida aceita o texto neutro
      await esperaRecusa(comum(c, "UPDATE public.modelos SET nome = 'trava de volta' WHERE id = $1", [a]), a, ["ncm_preenchido"]);
      await expect(comum(c, "UPDATE public.modelos SET ordem_criacao_enviada = true WHERE id = $1", [alem])).rejects.toMatchObject(recusaMsg(msgMover(alem)));
    });
  });

  it("down_drop: recusa sem o _down antes; apaga os 8 gatilhos e as 3 funções; recusa enquanto OUTRA função citar o conferente; 2x é no-op; a ida recria tudo", async () => {
    await withTx(async (c) => {
      await garante(c);
      await expect(aplicarArquivo(c, DROP)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("obrig996_down_drop") });
    });
    await withTx(async (c) => {
      await garante(c);
      await aplica(c, DOWN);
      // outra função citando o conferente: recusa (LIFO com as seguintes)
      await c.query("CREATE FUNCTION public.zz_t4_cita() RETURNS boolean LANGUAGE sql AS $$ SELECT public._obrig_conferir_direto('modelos', NULL, NULL) $$");
      await c.query("SAVEPOINT cita");
      await expect(aplicarArquivo(c, DROP)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("outra funcao ainda cita") });
      await c.query("ROLLBACK TO SAVEPOINT cita");
      await c.query("DROP FUNCTION public.zz_t4_cita()");
      await aplica(c, DROP);
      await aplica(c, DROP); // 2x
      expect(await existe(c, SIG_CONF)).toBe(false);
      expect(await existe(c, SIG_TRG)).toBe(false);
      expect(await existe(c, SIG_POS)).toBe(false);
      expect(await nPos(c)).toBe(0);
      expect(await nPosFim(c)).toBe(0);
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_trigger WHERE tgname LIKE 'trg\\_zz\\_obrig\\_trava\\_direta%' AND NOT tgisinternal")).n)).toBe(0);
      expect(await md5Vivo(c, SIG_CCS)).toBe(MD5_CCS_ANTES);
      await aplica(c, MIG);
      expect(await existe(c, SIG_CONF)).toBe(true);
      expect(await nPos(c)).toBe(1);
      expect(await nPosFim(c)).toBe(1);
      expect(Number((await um<{ n: string }>(c, "SELECT count(*) AS n FROM pg_trigger WHERE tgname LIKE 'trg\\_zz\\_obrig\\_trava\\_direta%' AND NOT tgisinternal")).n)).toBe(7);
    });
  });

  it("guarda: a ida recusa se um gatilho com o nome da trava aponta para outra função (divergente), se criar_card_simulacao tem texto inesperado e se o conferente existe com texto estranho", async () => {
    await withTx(async (c) => {
      await garante(c);
      // criar_card_simulacao com texto alterado (md5 fora dos 2 aceitos)
      await c.query("SAVEPOINT g1");
      const def = (await um<{ d: string }>(c, "SELECT pg_get_functiondef(to_regprocedure($1)) AS d", [SIG_CCS])).d;
      await c.query(def.replace("'Novo modelo'", "'Outro nome'"));
      await expect(aplicarArquivo(c, MIG)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("criar_card_simulacao com texto inesperado") });
      await c.query("ROLLBACK TO SAVEPOINT g1");
      // o conferente com texto estranho
      await c.query("SAVEPOINT g2");
      await c.query("CREATE OR REPLACE FUNCTION public._obrig_conferir_direto(_tabela text, _antigas jsonb, _novas jsonb) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$");
      await expect(aplicarArquivo(c, MIG)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("texto inesperado") });
      await c.query("ROLLBACK TO SAVEPOINT g2");
      // gatilho desabilitado = divergente
      await c.query("SAVEPOINT g3");
      await c.query("ALTER TABLE public.modelos DISABLE TRIGGER trg_zz_obrig_trava_direta");
      await expect(aplicarArquivo(c, MIG)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("existe divergente") });
      await c.query("ROLLBACK TO SAVEPOINT g3");
      // o gatilho de posição desabilitado também é divergente
      await c.query("SAVEPOINT g4");
      await c.query(`ALTER TABLE public.modelos DISABLE TRIGGER ${TRG_POS}`);
      await expect(aplicarArquivo(c, MIG)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("existe divergente") });
      await c.query("ROLLBACK TO SAVEPOINT g4");
      // o gatilho de julgamento adiado desabilitado também é divergente
      await c.query("SAVEPOINT g5");
      await c.query(`ALTER TABLE public.modelos DISABLE TRIGGER ${TRG_POS_FIM}`);
      await expect(aplicarArquivo(c, MIG)).rejects.toMatchObject({ code: "P0001", message: expect.stringContaining("existe divergente") });
      await c.query("ROLLBACK TO SAVEPOINT g5");
    });
  });

  it("ordem_lifo: o harness desfaz a 999000 (Task 10A), a 998900 (Task 9B), a 998800 (Task 8B), a 998700 (Task 6C), a 998600 (Task 6B, correção 1), a 998500 (Task 6B), a 998000 (Task 6), a 997500 (Task 5B), a 997000 (Task 5) e a 996000 ANTES da 995700 e da 995000 (OBRIG_FILA em ordem de aplicação, 999000 por último); sem elas vivas, o _down_drop da 995700 passa", async () => {
    expect(OBRIG_FILA.map((e) => e.id)).toEqual(["994000", "995000", "995500", "995700", "996000", "997000", "997500", "998000", "998500", "998600", "998700", "998800", "998900", "999000", "999500", "999600"]);
    await withTx(async (c) => {
      await garante(c);
      await dropObrigSePreciso(c);
      const e = OBRIG_FILA.find((x) => x.id === "996000")!;
      expect(await obrigViva(c, e)).toBe(false);
      expect(await obrigViva(c, OBRIG_FILA.find((x) => x.id === "997000")!)).toBe(false);
      expect(await obrigViva(c, OBRIG_FILA.find((x) => x.id === "997500")!)).toBe(false);
      expect(await obrigViva(c, OBRIG_FILA.find((x) => x.id === "998000")!)).toBe(false);
      expect(await obrigViva(c, OBRIG_FILA.find((x) => x.id === "998500")!)).toBe(false);
      expect(await obrigViva(c, OBRIG_FILA.find((x) => x.id === "998600")!)).toBe(false);
      expect(await obrigViva(c, OBRIG_FILA.find((x) => x.id === "998700")!)).toBe(false);
      expect(await obrigViva(c, OBRIG_FILA.find((x) => x.id === "998800")!)).toBe(false); // Task 8B: a Auditoria dos obrigatorios (so o texto de `_auditoria_numjson_ok`) tambem sai
      expect(await obrigViva(c, OBRIG_FILA.find((x) => x.id === "998900")!)).toBe(false); // Task 9B: o preco do comprado + o card numa transacao (2 funcoes novas) tambem sai
      expect(await obrigViva(c, OBRIG_FILA.find((x) => x.id === "999000")!)).toBe(false); // Task 10A: o preco do Produto Acabado + o produto numa transacao (2 funcoes novas) tambem sai
      expect(await obrigViva(c, OBRIG_FILA.find((x) => x.id === "999600")!)).toBe(false); // Task 14b: as 4 condicoes da Integracao saem por primeiro, por cima de tudo
      expect(await obrigViva(c, OBRIG_FILA.find((x) => x.id === "999500")!)).toBe(false); // Task 12: o ponto de partida do kanban (4 funcoes redefinidas) sai por primeiro, por cima de tudo
      expect(await existe(c, "public._obrig_antes(uuid[])")).toBe(false);
      expect(await existe(c, "public.salvar_modelo_servico_mo_inicial(uuid,jsonb)")).toBe(false);
    });
  });
});
