// Exportar dados › Tecido POR MÊS — AJUSTES (R21; o dono olhou a prévia 5190 do 61º). Migration 20261231112000_exportar_tecido_mes_ajustes (+ inverso em
// supabase/rollback/): redefine `_exportar_tecidos_core` (mesma assinatura; só catálogo) SOBRE o texto da 20261231111000 (nº do pedido), que é o ANTES dela.
// Dois defeitos achados na prévia (MALHA LUNE, Ave Rara): (A) as colunas Mês/Ano tinham 2 sentidos — na linha do artigo e da cor saía o Mês/Ano do CADASTRO do
// tecido ("Julho/2026") e nas linhas de baixo o mês do movimento — e o dono leu como "mês que repete / fora de ordem / duplicata"; (B) o desenho mandava meses
// CONTÍNUOS do primeiro ao último, o que gerava linhas 0 · 0 (Agosto sem nada, Dezembro sem nada).
//   • A: no modo por mês (v_mes) as linhas de ARTIGO (nos 2 níveis) e de COR saem com `mes` e `ano` = null. Fora do modo por mês o Mês/Ano do cadastro continua; o
//     modo SÓ por pedido (sem Mês+Ano) também não muda.
//   • B (Ruling R21): só entram os meses COM movimento (buckets não nulos do pedido ∪ entrega da variante), em ordem cronológica; nunca sai linha de mês cujas colunas
//     de valor MARCADAS (oc_recebido_m e/ou oc_a_receber_m) valem todas 0 ("Sem data" só com valor ≠ 0; "Ajuste de rolo" igual); as linhas de Nº do pedido DENTRO dos
//     meses seguem a mesma regra. A trava de datas fora de 1900–2100 (vão para "Sem data") continua. Σ Recebido dos meses (+ ajuste) = Recebido da cor; Σ pedidos do mês =
//     a linha do mês.
//   • AJUSTE 2 (a mesma migration, regerada; a 1ª versão só existiu na cópia local e já foi trocada — a guarda é o padrão ANTES OU DEPOIS): (i) a regra do 0 · 0 olha SÓ as colunas
//     marcadas (só Recebido marcado → o mês só com pedido não aparece); (ii) vale também no modo SÓ por pedido (sem Mês/Ano): nenhuma linha de pedido com todas as
//     colunas marcadas em 0; Σ das linhas de pedido = a linha da cor.
//   • DECISÃO A DO DONO (14/dez; mesma migration, regerada): o "A receber" do MÊS (e do pedido dentro do mês) = o que AINDA FALTA CHEGAR dos pedidos feitos naquele mês (o predicado do
//     `prev_receb_m` da cor): Σ A receber das linhas de mês (+ "Sem data") = A receber da cor, EXATO (sweeps das 6 lojas em export-tecido-por-mes/-por-pedido.test.ts). Por isso a prova
//     mecânica "112000 = f(111000)" abaixo vale INTEIRA só onde o A receber não aparece no mês (Recebido sozinho; e o modo só por pedido, onde o A receber já era "o que falta chegar");
//     nos modos por mês com A receber marcado ela vale para as linhas de artigo e de cor (os valores dos meses MUDARAM de propósito e são provados pelos oráculos independentes).
// PROVAS deste arquivo (o comportamento fixture-a-fixture está em export-tecido-por-mes.test.ts e export-tecido-por-pedido.test.ts, os dois atualizados):
//   1. FORA do modo por mês o resultado é IDÊNTICO ao da 111000 (6 lojas reais × combinações, inclusive o modo só por pedido);
//   2. NO modo por mês o resultado da 112000 = o da 111000 passado por uma função MECÂNICA (Mês/Ano do artigo e da cor → null; tira as linhas de mês e de pedido
//      0 · 0) — ou seja, a migration não muda MAIS nada (6 lojas reais);
//   3. o arquivo: md5 (ANTES = DEPOIS da 111000, DEPOIS = o gerado), idempotência, `_down`, guardas, LIFO, ACL, só catálogo (diferença de pg_locks).
// Roda SÓ na cópia local; a cadeia é aplicada DENTRO de cada txn pelo harness (mig-txn: sem BEGIN/COMMIT, NUNCA \i) e tudo é revertido (withTx).
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withTx, comoUsuario, um, USER_TESTE, TENANT_TESTE, ehBancoLocal, dbUrl } from "./db";
import { aplicarArquivo } from "./mig-txn";
import {
  TECMES_MIG, TECMES_DOWN, TECMES_MIG_PEDIDO, TECMES_DOWN_PEDIDO, TECAJ_MIG, TECAJ_DOWN, TECMES_SIG_CORE, TECMES_MD5_ANTES, TECMES_MD5_DEPOIS,
  TECMES_MD5_DEPOIS_PEDIDO, TECAJ_MD5_DEPOIS, TECMES_MD5_WRAPPER_PREFIXO, aplicaTecmes, aplicaTecaj, ajustesViva, tecmesViva, voltaAjustesSePreciso,
  voltaTecmesSePreciso, md5TecmesSucessor,
} from "./tecmes-helpers";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const T = TENANT_TESTE;
const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";
const LOJAS_VARREDURA = [
  ["Ark Store", "e9f844d7-bb66-4a84-b019-c7837837d51f"],
  ["Ave Rara", AVE_RARA],
  ["Controle de Estoque", "0ae51f24-381b-428a-b7a0-2a3f285371ff"],
  ["Delight (a maior loja)", "b15e377a-8d48-4a38-9609-ca92f39e9667"],
  ["French", "28926b15-0868-493e-8a51-cda36106d8ea"],
  ["Loja Teste", TENANT_TESTE],
] as const;
const AJUSTE = "Ajuste de rolo";
const zeroZero = (l: { oc_recebido_m?: unknown; oc_a_receber_m?: unknown }) => Number(l.oc_recebido_m) === 0 && Number(l.oc_a_receber_m) === 0;

type Linha = Record<string, any>;
type Ret = { colunas: string[]; total: number; niveis: Record<string, Linha[]> };

/** O `_core` direto (como o servidor o chama): qualquer loja, sem JWT. */
async function core(c: Client, tenant: string, campos: string[], niveis: string[], limite: number | null = null): Promise<Ret> {
  return (await um<{ j: Ret }>(c, "select public._exportar_tecidos_core($1::uuid, null, $2::text[], $3::text[], $4) as j", [tenant, campos, niveis, limite])).j;
}
const md5Core = async (c: Client) => (await um<{ m: string }>(c, `select md5(pg_get_functiondef('${TECMES_SIG_CORE}'::regprocedure)) as m`)).m;
const aclCore = async (c: Client) => (await um<{ a: string }>(c, `select proacl::text as a from pg_proc where oid = '${TECMES_SIG_CORE}'::regprocedure`)).a;

/** Os arquivos da migration fazem SET LOCAL de travas (valem para a txn inteira): devolve ao normal do teste. */
async function zeraTravas(c: Client): Promise<void> {
  await c.query("SET LOCAL transaction_timeout = 0");
  await c.query("SET LOCAL lock_timeout = '3s'");
  await c.query("SET LOCAL check_function_bodies = on");
}

/** Aplica um arquivo dentro de um SAVEPOINT e devolve a mensagem do erro ("PASSOU" se não houve); desfaz o savepoint. */
async function tenta(c: Client, arquivo: string): Promise<string> {
  await c.query("SAVEPOINT tj_g");
  try {
    await aplicarArquivo(c, arquivo);
    return "PASSOU";
  } catch (e) {
    return String((e as Error).message);
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT tj_g");
    await c.query("RELEASE SAVEPOINT tj_g");
    await zeraTravas(c);
  }
}

/** Leva o core ao texto EXATO da 111000 (44a6bb16…): a cadeia até a 111000 e, se a 112000 estiver viva, o `112000_down`. */
async function ate111(c: Client): Promise<void> {
  await aplicaTecmes(c);
  await voltaAjustesSePreciso(c);
}

const ADULTERADO = `CREATE OR REPLACE FUNCTION public._exportar_tecidos_core(_tenant uuid, _categoria text, _campos text[], _niveis text[], _limite integer)
  RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT '{}'::jsonb $$`;

describe.skipIf(!ehBancoLocal())("exportar_tecidos — ajustes do por mês, R21 (20261231112000)", () => {
  // -------------------------------------------------------------------------------------------------------------------------
  // O ARQUIVO: md5, ACL, idempotência, _down, guardas, LIFO, só catálogo
  // -------------------------------------------------------------------------------------------------------------------------
  it("md5: o ANTES da 112000 = o DEPOIS da 111000; a ida leva ao DEPOIS gerado, o `_down` devolve o texto da 111000 e a ACL é a mesma; idempotente; LIFO completo até a9b86fc2", async () => {
    await withTx(async (c) => {
      try {
        expect(TECAJ_MD5_DEPOIS, "o helper tem de conhecer o md5 DEPOIS da 112000 (preencher com o do gerador)").toMatch(/^[0-9a-f]{32}$/);
        expect(TECAJ_MD5_DEPOIS).not.toBe(TECMES_MD5_DEPOIS_PEDIDO);
        // o cabeçalho ACCEPTED-MD5 do arquivo diz o mesmo que o helper
        const arq = readFileSync(ROOT + TECAJ_MIG, "utf8");
        expect(arq).toContain(`ANTES  ${TECMES_MD5_DEPOIS_PEDIDO}`);
        expect(arq).toContain(`DEPOIS ${TECAJ_MD5_DEPOIS}`);
        // a guarda da ida e a do _down são o padrão "ANTES (= DEPOIS da 111000) OU DEPOIS" — só esses 2 md5, nada de versão intermediária
        const guarda = new RegExp(`NOT IN \\('${TECMES_MD5_DEPOIS_PEDIDO}', '${TECAJ_MD5_DEPOIS}'\\)`);
        expect(arq).toMatch(guarda);
        expect(readFileSync(ROOT + TECAJ_DOWN, "utf8")).toMatch(guarda);
        expect(arq).not.toContain("effe579e");
        await ate111(c);
        expect(await md5Core(c), "ANTES da 112000 = DEPOIS da 111000").toBe(TECMES_MD5_DEPOIS_PEDIDO);
        const aclAntes = await aclCore(c);
        await aplicarArquivo(c, TECAJ_MIG);
        expect(await md5Core(c), "DEPOIS da 112000").toBe(TECAJ_MD5_DEPOIS);
        expect(await ajustesViva(c)).toBe(true);
        expect(await aclCore(c), "ACL preservada na ida").toBe(aclAntes);
        await aplicarArquivo(c, TECAJ_MIG); // idempotente
        expect(await md5Core(c)).toBe(TECAJ_MD5_DEPOIS);
        await aplicarArquivo(c, TECAJ_DOWN);
        expect(await md5Core(c), "_down da 112000 devolve o DEPOIS da 111000 (44a6bb16…)").toBe(TECMES_MD5_DEPOIS_PEDIDO);
        expect(await aclCore(c), "ACL preservada na volta").toBe(aclAntes);
        await aplicarArquivo(c, TECAJ_DOWN); // idempotente (no-op)
        expect(await md5Core(c)).toBe(TECMES_MD5_DEPOIS_PEDIDO);
        await aplicarArquivo(c, TECAJ_MIG);
        expect(await md5Core(c), "ida de novo = mesmo texto").toBe(TECAJ_MD5_DEPOIS);
        // LIFO completo: 112000_down → 111000_down → 110000_down → a9b86fc2
        await aplicarArquivo(c, TECAJ_DOWN);
        await aplicarArquivo(c, TECMES_DOWN_PEDIDO);
        expect(await md5Core(c)).toBe(TECMES_MD5_DEPOIS);
        await aplicarArquivo(c, TECMES_DOWN);
        expect(await md5Core(c), "tudo desfeito = a9b86fc2").toBe(TECMES_MD5_ANTES);
        // e a volta pelo helper (LIFO automático) a partir do topo
        await aplicaTecaj(c);
        expect(await md5Core(c)).toBe(TECAJ_MD5_DEPOIS);
        await voltaTecmesSePreciso(c);
        expect(await md5Core(c), "voltaTecmesSePreciso passa pela 112000_down").toBe(TECMES_MD5_ANTES);
      } finally {
        await zeraTravas(c);
      }
    });
  });

  it("LIFO e guardas: com a 112000 viva o `111000_down`, o `110000_down` e as idas da 111000/110000 RECUSAM (nada muda); a ida/`_down` da 112000 recusam texto adulterado; a ida recusa o core de antes", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      // pino do md5 da 112000 = md5…Sucessor: com ENTRADA_TXN=1 a 260000 (Entrada da OC) fica POR CIMA dela e `aplicaTecaj` não a desfaz
      expect(md5TecmesSucessor(TECMES_SIG_CORE, TECAJ_MD5_DEPOIS)).toContain(await md5Core(c));
      expect(await tenta(c, TECMES_DOWN_PEDIDO), "111000_down com a 112000 viva").toMatch(/tecped_down: .*texto inesperado/);
      expect(await tenta(c, TECMES_DOWN), "110000_down com a 112000 viva").toMatch(/tecmes_down: .*texto inesperado/);
      expect(await tenta(c, TECMES_MIG_PEDIDO), "111000 (ida) com a 112000 viva").toMatch(/tecped_dep: .*texto inesperado/);
      expect(await tenta(c, TECMES_MIG), "110000 (ida) com a 112000 viva").toMatch(/tecmes_dep: .*texto inesperado/);
      expect(md5TecmesSucessor(TECMES_SIG_CORE, TECAJ_MD5_DEPOIS), "nada mudou").toContain(await md5Core(c));
      // texto adulterado: a ida e o _down da 112000 recusam
      for (const [arquivo, re] of [[TECAJ_MIG, /tecaj_dep: .*texto inesperado/], [TECAJ_DOWN, /tecaj_down: .*texto inesperado/]] as const) {
        await c.query("SAVEPOINT tj_ext");
        try {
          await c.query(ADULTERADO);
          expect(await tenta(c, arquivo), arquivo).toMatch(re);
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT tj_ext");
          await c.query("RELEASE SAVEPOINT tj_ext");
        }
      }
      // a 112000 NÃO roda sobre o DEPOIS da 110000 nem sobre o core de antes (a9b86fc2)
      await voltaAjustesSePreciso(c);
      await aplicarArquivo(c, TECMES_DOWN_PEDIDO);
      await zeraTravas(c);
      expect(await md5Core(c)).toBe(TECMES_MD5_DEPOIS);
      expect(await tenta(c, TECAJ_MIG), "112000 (ida) sobre o DEPOIS da 110000").toMatch(/tecaj_dep: .*texto inesperado/);
      await aplicarArquivo(c, TECMES_DOWN);
      await zeraTravas(c);
      expect(await md5Core(c)).toBe(TECMES_MD5_ANTES);
      expect(await tenta(c, TECAJ_MIG), "112000 (ida) sobre a9b86fc2").toMatch(/tecaj_dep: .*texto inesperado/);
    });
  });

  it("a ida recusa a dependência `_estoque_tecido_core` sem as colunas de CQ (herdada da 110000)", async () => {
    await withTx(async (c) => {
      await ate111(c);
      await c.query(`DROP FUNCTION public._estoque_tecido_core(uuid)`);
      await c.query(`CREATE FUNCTION public._estoque_tecido_core(_tenant uuid) RETURNS TABLE(variante_tecido_id uuid, artigo_id uuid) LANGUAGE sql AS $$ SELECT NULL::uuid, NULL::uuid WHERE false $$`);
      expect(await tenta(c, TECAJ_MIG)).toMatch(/tecaj_dep: .*_estoque_tecido_core/);
    });
  });

  it("ACL do _core: só service_role (REVOKE dos 3), DEFINER STABLE search_path=public, 1 só assinatura; md5 no DEPOIS; wrapper exportar_tecidos intocado (d7f4b182…); authenticated não chama o core", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      const r = await um<{ anon: boolean; auth: boolean; pub: boolean; svc: boolean; acl: string; sd: boolean; vol: string; cfg: string; m: string; n: string }>(c,
        `select has_function_privilege('anon', '${TECMES_SIG_CORE}', 'EXECUTE') as anon,
                has_function_privilege('authenticated', '${TECMES_SIG_CORE}', 'EXECUTE') as auth,
                exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                         where p.oid = '${TECMES_SIG_CORE}'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE') as pub,
                has_function_privilege('service_role', '${TECMES_SIG_CORE}', 'EXECUTE') as svc,
                (select p.proacl::text from pg_proc p where p.oid = '${TECMES_SIG_CORE}'::regprocedure) as acl,
                (select p.prosecdef from pg_proc p where p.oid = '${TECMES_SIG_CORE}'::regprocedure) as sd,
                (select p.provolatile::text from pg_proc p where p.oid = '${TECMES_SIG_CORE}'::regprocedure) as vol,
                (select p.proconfig::text from pg_proc p where p.oid = '${TECMES_SIG_CORE}'::regprocedure) as cfg,
                md5(pg_get_functiondef('${TECMES_SIG_CORE}'::regprocedure)) as m,
                (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = '_exportar_tecidos_core')::text as n`);
      expect({ anon: r.anon, auth: r.auth, pub: r.pub, svc: r.svc }).toEqual({ anon: false, auth: false, pub: false, svc: true });
      expect(r.acl).toBe("{postgres=X/postgres,service_role=X/postgres}");
      expect(r.sd).toBe(true);
      expect(r.vol).toBe("s");
      expect(r.cfg).toBe("{search_path=public}");
      expect(r.n, "uma só assinatura do core").toBe("1");
      expect(md5TecmesSucessor(TECMES_SIG_CORE, TECAJ_MD5_DEPOIS), "md5 no DEPOIS (da 112000, ou o da 260000 por cima dela sob ENTRADA_TXN=1)").toContain(r.m);
      const w = await um<{ d: string; m: string }>(c,
        `select pg_get_functiondef('public.exportar_tecidos(text,text[],text[],integer)'::regprocedure) as d,
                md5(pg_get_functiondef('public.exportar_tecidos(text,text[],text[],integer)'::regprocedure)) as m`);
      expect(w.m.startsWith(TECMES_MD5_WRAPPER_PREFIXO), `wrapper md5 ${w.m}`).toBe(true);
      expect(w.d).toContain("public._exportar_tecidos_core(v_tenant, _categoria, _campos, _niveis, _limite)");
      await comoUsuario(c, USER_TESTE);
      await c.query("SAVEPOINT tj_acl");
      let msg = "PASSOU";
      try {
        await c.query("SET LOCAL ROLE authenticated");
        await c.query(`select public._exportar_tecidos_core($1::uuid, null, array['nome'], array['1'], null)`, [T]);
      } catch (e) {
        msg = String((e as Error).message);
      } finally {
        await c.query("ROLLBACK TO SAVEPOINT tj_acl");
        await c.query("RELEASE SAVEPOINT tj_acl");
      }
      expect(msg).toMatch(/permission denied/);
    });
  });

  it("trava: só catálogo — a ida e o _down da 112000 não tomam nenhuma trava de relação de public (diferença de pg_locks)", async () => {
    await withTx(async (c) => {
      await c.query("SET LOCAL statement_timeout = '180s'");
      await ate111(c); // a medição é da ida e do _down DA 112000, de verdade
      const pid = (await um<{ p: number }>(c, "SELECT pg_backend_pid() AS p")).p;
      type Trava = { rel: string | null; nsp: string | null; mode: string };
      const b = new Client({ connectionString: dbUrl()!, ssl: false });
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
        try {
          await aplicarArquivo(c, TECAJ_MIG); // a ida DE VERDADE (DEPOIS da 111000 -> DEPOIS da 112000)
          await aplicarArquivo(c, TECAJ_DOWN); // e a volta DE VERDADE
          await aplicarArquivo(c, TECAJ_MIG);
          await aplicarArquivo(c, TECAJ_DOWN);
        } finally {
          await zeraTravas(c);
        }
        novas = (await travas()).filter((t) => !antes.has(chave(t)));
        expect(await md5Core(c), "a medição terminou no texto da 111000").toBe(TECMES_MD5_DEPOIS_PEDIDO);
        // CONTROLE POSITIVO: a medição enxerga uma trava de tabela de verdade (senão "nenhuma trava nova" seria vácuo)
        await c.query("SAVEPOINT tj_ctl");
        try {
          await c.query("LOCK TABLE public.artigos IN ACCESS SHARE MODE");
          expect([...(await travas()).map(chave)], "o controle positivo tem de aparecer em pg_locks").toContain("public.artigos|AccessShareLock");
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT tj_ctl");
          await c.query("RELEASE SAVEPOINT tj_ctl");
        }
      } finally {
        await b.end();
      }
      expect(novas.filter((t) => t.nsp !== "pg_catalog" && t.nsp !== "pg_toast")).toEqual([]);
      expect(novas.filter((t) => t.mode === "AccessExclusiveLock" && t.nsp !== "pg_catalog")).toEqual([]);
    }, 120_000);
  });

  // -------------------------------------------------------------------------------------------------------------------------
  // 6 lojas reais: (1) fora do modo por mês = IDÊNTICO ao da 111000; (2) no modo por mês = a 111000 passada por uma função MECÂNICA
  // -------------------------------------------------------------------------------------------------------------------------
  const CAD = ["nome", "unidade", "composicao", "rendimento", "ncm", "preco", "preco_por_metro", "largura", "fornecedor", "mes", "ano", "categorias",
    "subcategoria_tecido", "tipo", "cor_base", "cor_apelido", "codigo_variante"];
  const MOV = ["oc_pedido_m", "oc_recebido_m", "oc_a_receber_m", "est_fisico_m", "est_previsto_m", "est_reservado_m", "cq_ok_m", "cq_pendente_m", "cq_alerta_m",
    "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega"];
  const SEM_MES_ANO = CAD.filter((k) => k !== "mes" && k !== "ano");
  type Combo = { rotulo: string; campos: string[]; niveis: string[] };
  /** NÃO satisfazem nenhum gatilho (nem por mês nem por pedido): a 112000 não pode mudar NADA. */
  const IGUAIS: Combo[] = [
    { rotulo: "n1 cadastro+12 mov (mes/ano marcados, só o nível 1)", campos: [...CAD, ...MOV], niveis: ["1"] },
    { rotulo: "n2 cadastro+12 mov SEM mes/ano", campos: [...SEM_MES_ANO, ...MOV], niveis: ["2"] },
    { rotulo: "n1+n2 cadastro (mes/ano, sem recebido/a receber)", campos: CAD, niveis: ["1", "2"] },
    { rotulo: "n2 mes+ano+oc_pedido_m (sem recebido/a receber)", campos: ["nome", "codigo_variante", "mes", "ano", "oc_pedido_m", "oc_qtd"], niveis: ["2"] },
    { rotulo: "n2 mes (sem ano)+recebido+a receber", campos: ["nome", "codigo_variante", "mes", "oc_recebido_m", "oc_a_receber_m"], niveis: ["2"] },
    { rotulo: "n2 ano (sem mes)+recebido", campos: ["nome", "codigo_variante", "ano", "oc_recebido_m"], niveis: ["2"] },
    { rotulo: "n2 Nº do pedido SEM recebido/a receber", campos: ["nome", "codigo_variante", "oc_numero_pedido", "oc_pedido_m"], niveis: ["2"] },
  ];
  /**
   * Modo POR MÊS (nível 2 + mes + ano + recebido|a receber). SEM A receber marcado: a 112000 = a 111000 passada por `derivaAjustes(…, true)` INTEIRA. COM A receber marcado os valores
   * das linhas de mês/pedido MUDARAM de propósito (decisão A: "falta chegar", não "pedida"): aí a prova é só sobre as linhas de artigo e de cor (= as da 111000 com Mês/Ano nulos);
   * os valores dos meses são provados pelos oráculos independentes (export-tecido-por-mes/-por-pedido.test.ts).
   */
  const MODO_MES: Combo[] = [
    { rotulo: "n2 modo por mês enxuto", campos: ["nome", "mes", "ano", "oc_recebido_m", "oc_a_receber_m", "cor_base"], niveis: ["2"] },
    { rotulo: "n2 cadastro+12 mov (modo por mês)", campos: [...CAD, ...MOV], niveis: ["2"] },
    { rotulo: "n1+n2 cadastro+12 mov (modo por mês)", campos: [...CAD, ...MOV], niveis: ["1", "2"] },
    { rotulo: "n2 por mês + Nº do pedido (linhas de pedido dentro dos meses)", campos: ["nome", "codigo_variante", "mes", "ano", "oc_numero_pedido", "oc_recebido_m", "oc_a_receber_m"], niveis: ["2"] },
    { rotulo: "n2 por mês só Recebido", campos: ["nome", "codigo_variante", "mes", "ano", "oc_recebido_m"], niveis: ["2"] },
    { rotulo: "n2 por mês só A receber", campos: ["nome", "codigo_variante", "mes", "ano", "oc_a_receber_m"], niveis: ["2"] },
    { rotulo: "n2 por mês + Nº do pedido só Recebido", campos: ["nome", "codigo_variante", "mes", "ano", "oc_numero_pedido", "oc_recebido_m"], niveis: ["2"] },
  ];
  /** Modo SÓ POR PEDIDO (nível 2 + Nº do pedido + recebido|a receber, sem mes+ano juntos): só as linhas de pedido sob a cor mudam (ajuste 2); artigo/cor mantêm o cadastro. */
  const SO_PEDIDO: Combo[] = [
    { rotulo: "só por pedido (Nº do pedido + recebido + a receber, sem mes/ano)", campos: ["nome", "codigo_variante", "oc_numero_pedido", "oc_recebido_m", "oc_a_receber_m"], niveis: ["2"] },
    { rotulo: "só por pedido só Recebido", campos: ["nome", "codigo_variante", "oc_numero_pedido", "oc_recebido_m"], niveis: ["2"] },
    { rotulo: "só por pedido só A receber", campos: ["nome", "codigo_variante", "oc_numero_pedido", "oc_a_receber_m"], niveis: ["2"] },
    { rotulo: "só por pedido com mes marcado mas SEM ano", campos: ["nome", "codigo_variante", "mes", "oc_numero_pedido", "oc_recebido_m", "oc_a_receber_m"], niveis: ["2"] },
  ];
  /**
   * A regra da 112000 como FUNÇÃO sobre a saída da 111000 (só colunas de valor MARCADAS contam): some a linha de pedido — e, no modo por mês, a de mês — cujas colunas marcadas
   * valem TODAS 0 (meses-lacuna, "Sem data" zerado, OCs zeradas, mês só com o que não foi marcado); no modo por mês o Mês/Ano do artigo e da cor vira null. Nada mais muda: a
   * ordem, as demais colunas, "Ajuste de rolo" (Recebido ≠ 0), o total e a meta ficam como estão.
   */
  function derivaAjustes(r: Ret, campos: string[], modoMes: boolean): Ret {
    const marcadas = ["oc_recebido_m", "oc_a_receber_m"].filter((k) => campos.includes(k));
    const zeradas = (l: Linha) => marcadas.every((k) => Number(l[k]) === 0);
    const niveis: Record<string, Linha[]> = {};
    for (const [n, linhas] of Object.entries(r.niveis)) {
      niveis[n] = linhas
        .filter((l) => !((l._linha === "pedido" || (modoMes && l._linha === "mes")) && zeradas(l)))
        .map((l) => (modoMes && (l._linha === "artigo" || l._linha === "variante") ? { ...l, mes: null, ano: null } : l));
    }
    return { colunas: r.colunas, total: r.total, niveis };
  }

  it("6 lojas reais: FORA dos 2 modos a 112000 = a 111000, linha a linha; no modo por mês e no só-por-pedido = a 111000 passada por derivaAjustes (só Mês/Ano do artigo/cor e as linhas com as colunas MARCADAS em 0)", async () => {
    const mudou: string[] = [];
    for (const [rotulo, tenant] of LOJAS_VARREDURA) {
      await withTx(async (c) => {
        await aplicaTecaj(c);
        expect(md5TecmesSucessor(TECMES_SIG_CORE, TECAJ_MD5_DEPOIS), "a 112000 (ou a 260000 por cima dela) tem de estar viva (senão a prova seria vácua)").toContain(await md5Core(c));
        const roda = async (cs: Combo[]) => {
          const out: Ret[] = [];
          for (const cb of cs) out.push(await core(c, tenant, cb.campos, cb.niveis));
          return out;
        };
        const iguaisDepois = await roda(IGUAIS);
        const modoDepois = await roda(MODO_MES);
        const pedDepois = await roda(SO_PEDIDO);
        await c.query("SAVEPOINT tj_antes");
        let iguaisAntes: Ret[];
        let modoAntes: Ret[];
        let pedAntes: Ret[];
        try {
          await voltaAjustesSePreciso(c); // SÓ o inverso da 112000: o core volta ao DEPOIS da 111000
          expect(await md5Core(c)).toBe(TECMES_MD5_DEPOIS_PEDIDO);
          iguaisAntes = await roda(IGUAIS);
          modoAntes = await roda(MODO_MES);
          pedAntes = await roda(SO_PEDIDO);
        } finally {
          await c.query("ROLLBACK TO SAVEPOINT tj_antes"); // devolve o DEPOIS da 112000
          await c.query("RELEASE SAVEPOINT tj_antes");
          await zeraTravas(c);
        }
        expect(md5TecmesSucessor(TECMES_SIG_CORE, TECAJ_MD5_DEPOIS), "depois do ROLLBACK TO SAVEPOINT o core volta à 112000 (ou à 260000 por cima dela, sob ENTRADA_TXN=1)").toContain(await md5Core(c));
        const nArtigos = Number((await um<{ n: string }>(c, `select count(*)::text as n from public.artigos where tenant_id = $1`, [tenant])).n);
        IGUAIS.forEach((cb, i) => {
          expect(iguaisDepois[i], `${rotulo} — ${cb.rotulo}: idêntico ao da 111000`).toEqual(iguaisAntes[i]);
          if (nArtigos > 0) for (const nivel of cb.niveis) expect((iguaisDepois[i].niveis[nivel] ?? []).length, `${rotulo} — ${cb.rotulo}: nível ${nivel} tem linhas`).toBeGreaterThan(0);
        });
        const fixas = (r: Ret) => Object.fromEntries(Object.entries(r.niveis).map(([n, ls]) => [n, ls.filter((l) => l._linha === "artigo" || l._linha === "variante")]));
        MODO_MES.forEach((cb, i) => {
          const esperado = derivaAjustes(modoAntes[i], cb.campos, true);
          if (cb.campos.includes("oc_a_receber_m")) {
            // com A receber marcado os meses MUDARAM de propósito (decisão A); as linhas de artigo e de cor seguem = as da 111000 (só Mês/Ano nulos) e a quantidade de linhas por nível é o mesmo conjunto
            expect(fixas(modoDepois[i]), `${rotulo} — ${cb.rotulo}: linhas de artigo/cor = as da 111000 (Mês/Ano nulos)`).toEqual(fixas(esperado));
            expect(modoDepois[i].total).toBe(esperado.total);
          } else {
            expect(modoDepois[i], `${rotulo} — ${cb.rotulo}: 112000 = derivaAjustes(111000)`).toEqual(esperado);
          }
          if (nArtigos > 0) for (const nivel of cb.niveis) expect((modoDepois[i].niveis[nivel] ?? []).length, `${rotulo} — ${cb.rotulo}: nível ${nivel} tem linhas`).toBeGreaterThan(0);
          if (JSON.stringify(modoDepois[i]) !== JSON.stringify(modoAntes[i])) mudou.push(`${rotulo} — ${cb.rotulo}`);
        });
        SO_PEDIDO.forEach((cb, i) => {
          expect(pedDepois[i], `${rotulo} — ${cb.rotulo}: 112000 = derivaAjustes(111000) só nas linhas de pedido`).toEqual(derivaAjustes(pedAntes[i], cb.campos, false));
          if (nArtigos > 0) expect((pedDepois[i].niveis["2"] ?? []).length, `${rotulo} — ${cb.rotulo}: tem linhas`).toBeGreaterThan(0);
          if (JSON.stringify(pedDepois[i]) !== JSON.stringify(pedAntes[i])) mudou.push(`${rotulo} — ${cb.rotulo}`);
        });
      });
    }
    // a prova não é vácua: a 112000 muda MESMO a saída (em alguma loja e combinação): artigo/cor sem Mês/Ano e/ou linhas zeradas que sumiram
    console.info(`112000 mudou a saída em ${mudou.length} de ${LOJAS_VARREDURA.length * (MODO_MES.length + SO_PEDIDO.length)} combinações loja×colunas`);
    expect(mudou.length, "a 112000 não mudou nada nas lojas reais: a comparação seria vácua").toBeGreaterThan(0);
    expect(mudou.some((m) => m.includes("só por pedido")), "o modo só por pedido também tem de mudar em alguma loja (ajuste 2)").toBe(true);
  }, 900_000);

  it("reprodução do dono (Ave Rara · MALHA LUNE): a linha da cor sai sem Mês/Ano e os meses são só os COM movimento, em ordem, sem 0 · 0", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      const campos = ["nome", "mes", "ano", "cor_base", "cor_apelido", "oc_recebido_m", "oc_a_receber_m", "est_fisico_m"];
      const r = await core(c, AVE_RARA, campos, ["2"]);
      const n2 = r.niveis["2"] ?? [];
      const i0 = n2.findIndex((l) => l._linha === "artigo" && String(l.nome).includes("MALHA LUNE"));
      if (i0 < 0) {
        console.info("MALHA LUNE não existe nesta cópia: reprodução não aplicável");
        return;
      }
      let i1 = i0 + 1;
      while (i1 < n2.length && n2[i1]._linha !== "artigo") i1++;
      const bloco = n2.slice(i0, i1);
      expect(bloco.length).toBeGreaterThan(1);
      for (const l of bloco.filter((x) => x._linha === "artigo" || x._linha === "variante")) expect([l.mes, l.ano], `${String(l.cor_base)}`).toEqual([null, null]);
      for (const l of bloco.filter((x) => x._linha === "mes" && x.mes !== AJUSTE)) expect(zeroZero(l), `${String(l.mes)}/${String(l.ano)} 0 · 0`).toBe(false);
    });
  });

  it("decisão A, dado real (Ave Rara · 00002161 TULE FLEX): o mês NÃO mostra como 'a receber' o pedido que já chegou — AMARELO (junho: recebido 844,8, A receber 0 = cor) e AZUL/MARINHO", async () => {
    await withTx(async (c) => {
      await aplicaTecaj(c);
      const campos = ["nome", "mes", "ano", "cor_base", "cor_apelido", "oc_recebido_m", "oc_a_receber_m"];
      const n2 = (await core(c, AVE_RARA, campos, ["2"])).niveis["2"] ?? [];
      const i0 = n2.findIndex((l) => l._linha === "artigo" && String(l.nome).includes("TULE FLEX"));
      if (i0 < 0) {
        console.info("TULE FLEX não existe nesta cópia: reprodução não aplicável");
        return;
      }
      let i1 = i0 + 1;
      while (i1 < n2.length && n2[i1]._linha !== "artigo") i1++;
      const bloco = n2.slice(i0, i1);
      let checadas = 0;
      let atual: Linha | null = null;
      let somaAr = 0;
      const fecha = () => {
        if (!atual) return;
        expect(somaAr, `${String(atual.cor_base)}/${String(atual.cor_apelido)}: Σ A receber dos meses = A receber da cor`).toBeCloseTo(Number(atual.oc_a_receber_m), 6);
        checadas++;
      };
      for (const l of bloco) {
        if (l._linha === "variante") { fecha(); atual = l; somaAr = 0; } else if (l._linha === "mes") somaAr += Number(l.oc_a_receber_m);
      }
      fecha();
      expect(checadas, "as cores do TULE FLEX foram conferidas").toBeGreaterThan(0);
      // AMARELO/AMARELO: junho tem Recebido 844,8 e A receber 0 (o pedido de 2956,8 já chegou: o antigo mostrava 2956,8 no mês contra 0 na cor)
      const idx = bloco.findIndex((l) => l._linha === "variante" && l.cor_base === "AMARELO" && l.cor_apelido === "AMARELO");
      if (idx >= 0) {
        const meses: Linha[] = [];
        for (let k = idx + 1; k < bloco.length && bloco[k]._linha === "mes"; k++) meses.push(bloco[k]);
        expect(Number(bloco[idx].oc_a_receber_m)).toBe(0);
        expect(meses.map((m) => [m.mes, m.ano, Number(m.oc_recebido_m), Number(m.oc_a_receber_m)])).toEqual([["Junho", "2026", 844.8, 0]]);
      }
    });
  });
});
