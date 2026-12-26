/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 6B, correção 1 (desempenho): `_obrig_colunas_efetivas` com a CTE da configuração MATERIALIZED.
 * Migration `supabase/migrations/20261231998600_obrig_colunas_materialized.sql` + `_down` (nada novo é criado, então não há `_down_drop`). Tarefa: `.superpowers/sdd/2026-12-24-campos-obrigatorios/task-6B-fix1.md`.
 *
 * O que prova: (1) o texto novo é o de antes MAIS a palavra (e só ela), com o mesmo ACL e atributos; (2) a MESMA saída antes e depois em 4 configurações (sem regra; regra com campos do próprio e do comprado;
 * coluna MANUAL como teto; fluxo do comprado diferente do do próprio), olhando a função direta (comprado nulo/falso/verdadeiro × fluxo nulo/informado) E quem a lê (`_obrig_exigidos`, `_obrig_ativo`,
 * `_obrig_posicoes`, `_kanban_derivar_lote`) — no teto manual a função não muda de saída, quem muda é o motor, por isso o leitor entra na comparação; (3) o freio geral da 994000 continua soltando (elo M-5) e a ida recusa o
 * texto NEUTRO; (4) ida/volta 2×, guardas e mensagens.
 *
 * "ANTES" e "DEPOIS" são montados DENTRO da txn do teste (a volta e a ida da 998600), nunca no estado em que a cópia está. Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, um, ehBancoLocal } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { OBRIG_FILA, T, criarCard, criarCardComprado, dropObrigSePreciso, obrigViva, prepararLoja, sem999500, type OpcoesLoja } from "./obrig-helpers";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231998600_obrig_colunas_materialized.sql";
const DOWN = "supabase/rollback/20261231998600_obrig_colunas_materialized_down.sql";
const MIG994 = "supabase/migrations/20261231994000_obrig_regua_veredito.sql";
const DOWN994 = "supabase/rollback/20261231994000_obrig_regua_veredito_down.sql";
const MIG9985 = "supabase/migrations/20261231998500_obrig_saida_coluna.sql";
const RODA = hasDb && ehBancoLocal();
const SIG = "public._obrig_colunas_efetivas(uuid,boolean,text[])";
const SO_ASCII = /^[\x20-\x7E]+$/;
const ler = (rel: string): string => readFileSync(ROOT + rel, "utf8");

/** Os 3 md5 do cabeçalho ACCEPTED-MD5 de um arquivo da 998600 (ANTES, DEPOIS e NEUTRO). */
function md5sDoCabecalho(rel: string): { antes: string; depois: string; neutro: string } {
  const s = ler(rel);
  const pega = (rot: string): string => {
    const m = s.match(new RegExp(`^--\\s+${rot}\\s+([0-9a-f]{32})`, "m"));
    if (!m) throw new Error(`${rel}: sem o md5 ${rot} no cabeçalho`);
    return m[1];
  };
  return { antes: pega("ANTES"), depois: pega("DEPOIS"), neutro: pega("NEUTRO") };
}
const MD5 = md5sDoCabecalho(MIG);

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
/** Aplica o arquivo num savepoint e devolve o erro (ou null): a recusa vira dado e a txn segue limpa. */
async function tenta(c: Client, rel: string): Promise<{ code?: string; message: string } | null> {
  await c.query("SAVEPOINT tenta");
  try {
    await aplicarArquivo(c, rel);
    await c.query("RELEASE SAVEPOINT tenta");
    return null;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT tenta");
    return e as { code?: string; message: string };
  } finally {
    await zeraTravas(c);
  }
}
const md5Vivo = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
const existe = async (c: Client, sig: string): Promise<boolean> => (await um<{ ok: boolean }>(c, "SELECT to_regprocedure($1) IS NOT NULL AS ok", [sig])).ok;
const fonte = async (c: Client): Promise<string> => (await um<{ t: string }>(c, "SELECT prosrc AS t FROM pg_proc WHERE oid = to_regprocedure($1)", [SIG])).t;
/** Atributos que a redefinição NÃO pode mudar. */
const atributos = async (c: Client): Promise<Record<string, unknown>> =>
  (
    await c.query(
      `SELECT pg_get_function_arguments(oid) AS args, pg_get_function_result(oid) AS res, provolatile, prosecdef, proconfig::text AS cfg, proacl::text AS acl, proparallel, procost, prorows, proleakproof, proisstrict
         FROM pg_proc WHERE oid = to_regprocedure($1)`,
      [SIG],
    )
  ).rows[0];

/** Põe a função no texto de ANTES (o da 994000) NESTA txn. */
async function estadoAntes(c: Client): Promise<void> {
  await sem999500(c); // a 999500 (Task 12) redefine esta função por cima: parte do texto de antes dela
  if ((await md5Vivo(c, SIG)) === MD5.depois) await aplica(c, DOWN);
  expect(await md5Vivo(c, SIG), "estado ANTES montado").toBe(MD5.antes);
}
/** Põe a função no texto de DEPOIS (a 998600) NESTA txn. */
async function estadoDepois(c: Client): Promise<void> {
  await sem999500(c);
  if ((await md5Vivo(c, SIG)) === MD5.antes) await aplica(c, MIG);
  expect(await md5Vivo(c, SIG), "estado DEPOIS montado").toBe(MD5.depois);
}

// ───────────────────────── 1) o texto, o registro e a fila ─────────────────────────
describe.skipIf(!RODA)("obrig-colunas-mat — o texto e o registro", () => {
  it("registro: ANTES = o DEPOIS da 994000, NEUTRO = o NEUTRO da 994000; o DEPOIS é o que a ida deixa; a volta devolve o ANTES; os 3 pinos (994000 _down, 998500, esta) citam o DEPOIS", async () => {
    const cab994 = ler(MIG994).match(/^--\s+public\._obrig_colunas_efetivas\(uuid,boolean,text\[\]\)\s+DEPOIS\s+([0-9a-f]{32})\s+NEUTRO\s+([0-9a-f]{32})\s*$/m);
    expect(cab994, "linha da _obrig_colunas_efetivas no cabeçalho da 994000").not.toBeNull();
    expect(MD5.antes, "ANTES = DEPOIS da 994000").toBe(cab994![1]);
    expect(MD5.neutro, "NEUTRO = NEUTRO da 994000").toBe(cab994![2]);
    expect(md5sDoCabecalho(DOWN), "o _down tem os mesmos 3").toEqual(MD5);
    expect(new Set([MD5.antes, MD5.depois, MD5.neutro]).size, "3 md5 diferentes").toBe(3);
    // M-5: o _down da 994000 (o freio geral) e a guarda da 998500 aceitam o texto novo
    expect(ler(DOWN994), "o _down da 994000 aceita o DEPOIS da 998600").toContain(MD5.depois);
    expect(ler(MIG9985), "a guarda da 998500 aceita o DEPOIS da 998600").toContain(MD5.depois);
    // a ida e a volta, medidas no banco
    await withTx(async (c) => {
      await estadoAntes(c);
      await aplica(c, MIG);
      expect(await md5Vivo(c, SIG)).toBe(MD5.depois);
      await aplica(c, DOWN);
      expect(await md5Vivo(c, SIG)).toBe(MD5.antes);
    });
  });

  it("so_a_palavra: o texto novo é o de antes com `AS MATERIALIZED (` no lugar de `AS (`, uma vez; mesmos argumentos, retorno, volatilidade, DEFINER, search_path, ACL, custo; sem EXECUTE para o navegador", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const srcAntes = await fonte(c);
      const attrAntes = await atributos(c);
      expect(srcAntes).not.toContain("MATERIALIZED");
      await aplica(c, MIG);
      const srcDepois = await fonte(c);
      expect(srcDepois.match(/MATERIALIZED/g)).toHaveLength(1);
      expect(srcDepois.replace("cfg AS MATERIALIZED (", "cfg AS (")).toBe(srcAntes);
      expect(await atributos(c)).toEqual(attrAntes);
      for (const papel of ["anon", "authenticated"]) {
        expect((await um<{ v: boolean }>(c, "SELECT has_function_privilege($1, to_regprocedure($2), 'EXECUTE') AS v", [papel, SIG])).v, papel).toBe(false);
      }
      // PUBLIC (grantee 0) também não tem EXECUTE
      expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure($1) AND a.privilege_type = 'EXECUTE' AND a.grantee = 0", [SIG])).n).toBe(0);
    });
  });

  it("OBRIG_FILA: a 998600 vem antes da 998700 (Task 6C), da 998800 (Task 8B), da 998900 (Task 9B), da 999000 (Task 10A), da 999500 e da 999600, que ficam por cima, tem só `down`, e está viva exatamente no texto de DEPOIS (sem `down` e sem a 998600, o harness a trata como não viva)", async () => {
    const e = OBRIG_FILA[OBRIG_FILA.length - 7];
    expect(e.id).toBe("998600");
    expect(OBRIG_FILA[OBRIG_FILA.length - 6].id).toBe("998700");
    expect(OBRIG_FILA[OBRIG_FILA.length - 5].id).toBe("998800");
    expect(OBRIG_FILA[OBRIG_FILA.length - 4].id).toBe("998900"); // Task 9B
    expect(OBRIG_FILA[OBRIG_FILA.length - 3].id).toBe("999000"); // Task 10A
    expect(OBRIG_FILA[OBRIG_FILA.length - 2].id).toBe("999500"); // Task 12
    expect(OBRIG_FILA[OBRIG_FILA.length - 1].id).toBe("999600"); // Task 14b
    expect(e.down).toBe(DOWN);
    expect(e.drop).toBeUndefined();
    await withTx(async (c) => {
      await estadoAntes(c);
      expect(await obrigViva(c, e)).toBe(false);
      await aplica(c, MIG);
      expect(await obrigViva(c, e)).toBe(true);
    });
  });

  it("a fila inteira se desfaz em LIFO COM a 998600 viva (ela sai primeiro): nenhuma função da 994000 sobra", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      await dropObrigSePreciso(c);
      expect(await existe(c, SIG)).toBe(false);
      expect(await existe(c, "public._obrig_exigidos(uuid,boolean,text)")).toBe(false);
    });
  });
});

// ───────────────────────── 2) a EQUIVALÊNCIA: antes × depois em 4 configurações ─────────────────────────
const FLUXO5 = ["desenho_tecnico", "em_negociacao", "em_modelagem", "em_pilotagem", "aprovado"] as const;
const [sa, sb, sc, sd, se] = FLUXO5;
const REQ = "ordem_criacao_enviada";
const OBR = "ncm_preenchido";
/** requisito de entrada nas colunas que são AUTOMÁTICAS (as outras são manuais) */
const autos = (...cols: string[]): Record<string, string[]> => Object.fromEntries(cols.map((k) => [k, [REQ]]));

interface Config {
  nome: string;
  loja: OpcoesLoja;
  /** cards a criar: [rótulo, origem, status, ncm] */
  cards: Array<[string, "interno" | "revenda", string, string | null]>;
  /** fluxos explícitos a passar para a função (além do nulo) */
  fluxos: Array<string[]>;
}
const CONFIGS: Config[] = [
  {
    nome: "A sem regra: lista do super admin vazia, nada exigido",
    loja: { permitidos: [], colunas: {}, fluxo: FLUXO5, kanbanAuto: true, requisitos: autos(...FLUXO5) },
    cards: [["a1", "interno", sa, null], ["a2", "revenda", sc, null]],
    fluxos: [[sa, sc], []],
  },
  {
    nome: "B regra com campos do próprio E do comprado (coluna com maiúscula e espaço, fora do fluxo, fora da lista, não se aplica ao comprado)",
    loja: {
      permitidos: [OBR, "categoria_definida", "aviamento_definido", "molde_preenchido", "fornecedor_definido", "preco_venda_preenchido"],
      colunas: { [OBR]: " EM_MODELAGEM ", categoria_definida: "zzz_fora_do_fluxo", aviamento_definido: sd, molde_preenchido: sa, peso_preenchido: sb },
      colunasComprado: { [OBR]: sc, fornecedor_definido: sb, aviamento_definido: sd, preco_venda_preenchido: sd },
      fluxo: FLUXO5,
      fluxoComprado: [sa, sb, sc, se],
      kanbanAuto: true,
      requisitos: autos(...FLUXO5),
    },
    cards: [["b1", "interno", sa, null], ["b2", "interno", sc, "61044300"], ["b3", "revenda", sb, null], ["b4", "revenda", se, "61044300"]],
    fluxos: [[sc, se], [sa, sb], ["x", "y"], []],
  },
  {
    nome: "C coluna MANUAL como teto: o NCM é exigido numa coluna manual (d); o motor para na última automática antes dela",
    loja: { permitidos: [OBR], colunas: { [OBR]: sd }, fluxo: FLUXO5, kanbanAuto: true, requisitos: autos(sa, sb, sc, se) },
    cards: [["c1", "interno", sa, null], ["c2", "interno", sa, "61044300"]],
    fluxos: [[sa, sd, se]],
  },
  {
    nome: "D fluxo do comprado MENOR que o do próprio, a mesma chave em colunas diferentes nos 2 níveis",
    loja: {
      permitidos: [OBR, "fornecedor_definido"],
      colunas: { [OBR]: se },
      colunasComprado: { [OBR]: sb, fornecedor_definido: sa },
      fluxo: FLUXO5,
      fluxoComprado: [sa, sb, se],
      kanbanAuto: true,
      requisitos: autos(...FLUXO5),
    },
    cards: [["d1", "interno", sc, null], ["d2", "revenda", sa, null]],
    fluxos: [[sa, sb], [se]],
  },
];

/** Tudo o que a função e os seus leitores devolvem para a configuração montada, em JSON (a comparação é por igualdade). */
async function retrato(c: Client, cfg: Config, ids: string[]): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  // a função direta: comprado nulo/falso/verdadeiro × fluxo nulo/informado
  for (const comprado of [null, false, true]) {
    for (const fl of [null, ...cfg.fluxos]) {
      out[`ef comprado=${comprado} fluxo=${JSON.stringify(fl)}`] = (await um<{ j: unknown }>(c, "SELECT public._obrig_colunas_efetivas($1::uuid, $2::boolean, $3::text[]) AS j", [T, comprado, fl])).j;
    }
  }
  // quem a lê
  out.ativo = (await um<{ j: unknown }>(c, "SELECT public._obrig_ativo($1::uuid) AS j", [T])).j;
  for (const comprado of [false, true]) {
    for (const st of ["", ...FLUXO5, "reprovado", "fora_do_fluxo"]) {
      out[`exigidos comprado=${comprado} status=${st}`] = (await um<{ j: unknown }>(c, "SELECT public._obrig_exigidos($1::uuid, $2::boolean, $3::text) AS j", [T, comprado, st])).j;
    }
  }
  const ordem = [...ids].sort();
  out.derivar = (await c.query("SELECT to_jsonb(d) AS j FROM public._kanban_derivar_lote($1::uuid, $2::uuid[]) d ORDER BY d.modelo_id", [T, ordem])).rows.map((r) => r.j);
  out.posicoes = (await c.query("SELECT to_jsonb(p) AS j FROM public._obrig_posicoes($1::uuid, $2::uuid[]) p ORDER BY 1", [T, ordem])).rows.map((r) => r.j);
  return out;
}

describe.skipIf(!RODA)("obrig-colunas-mat — equivalência: a MESMA saída antes e depois, em 4 configurações", () => {
  for (const cfg of CONFIGS) {
    it(`equivalencia ${cfg.nome}`, async () => {
      await withTx(async (c) => {
        await estadoDepois(c); // o ponto de partida; a volta é aplicada abaixo (e desfeita pelo savepoint)
        await c.query("SAVEPOINT cena");
        await prepararLoja(c, cfg.loja);
        const ids: string[] = [];
        await c.query("SELECT set_config('app.kanban_sistema', 'teste', true)");
        for (const [rot, origem, status, ncm] of cfg.cards) {
          const campos = { nome: `ITEST mat ${rot}`, ...(ncm ? { ncm } : {}) };
          ids.push(origem === "revenda" ? await criarCardComprado(c, "revenda", { ...campos, status_desenvolvimento: status }) : await criarCard(c, { origem, status, campos }));
        }
        await c.query("SELECT set_config('app.kanban_sistema', '', true)");

        const depois = await retrato(c, cfg, ids);
        await estadoAntes(c);
        const antes = await retrato(c, cfg, ids);
        // igualdade chave a chave (mensagem diz qual chamada diverge)
        expect(Object.keys(depois).sort()).toEqual(Object.keys(antes).sort());
        for (const k of Object.keys(antes)) expect(depois[k], `${cfg.nome}: ${k}`).toEqual(antes[k]);
        await estadoDepois(c); // a ida de novo depois de medir o antes: o retrato não muda
        expect(await retrato(c, cfg, ids), `${cfg.nome}: ida de novo`).toEqual(depois);

        // a comparação NÃO é vazia: cada configuração tem o que mostrar
        const ef = (comprado: boolean | null, fl: string[] | null = null) => depois[`ef comprado=${comprado} fluxo=${JSON.stringify(fl)}`] as Record<string, string>;
        const der = depois.derivar as Array<Record<string, any>>;
        expect(der.length, "os cards entraram no motor").toBe(cfg.cards.length);
        if (cfg.nome.startsWith("A ")) {
          for (const k of Object.keys(depois).filter((x) => x.startsWith("ef "))) expect(depois[k], k).toEqual({});
          expect(depois.ativo).toBe(false);
        }
        if (cfg.nome.startsWith("B ")) {
          expect(ef(false)).toEqual({ [OBR]: sc, aviamento_definido: sd, molde_preenchido: sa });
          expect(ef(true)).toEqual({ [OBR]: sc, fornecedor_definido: sb }); // aviamento não vale no comprado; preco_venda em coluna fora do fluxo do comprado
          expect(ef(null)).toEqual(ef(false)); // comprado nulo conta como falso
          expect(ef(false, [sc, se])).toEqual({ [OBR]: sc });
          expect(ef(true, ["x", "y"])).toEqual({});
          expect(depois.ativo).toBe(true);
          // na coluna d (em_pilotagem) valem as 3 do próprio (NCM em c, aviamento em d, molde em a)
          expect((depois[`exigidos comprado=false status=${sd}`] as string[]).slice().sort()).toEqual([OBR, "aviamento_definido", "molde_preenchido"].sort());
          expect((depois[`exigidos comprado=true status=${sc}`] as string[]).slice().sort(), "comprado em c (d não está no fluxo dele): NCM em c e fornecedor em b").toEqual([OBR, "fornecedor_definido"].sort());
        }
        if (cfg.nome.startsWith("C ")) {
          expect(ef(false)).toEqual({ [OBR]: sd });
          expect(ef(true)).toEqual({}); // o comprado não tem a escolha do nível dele
          // o teto manual: o card sem NCM para na última automática antes da coluna manual (c); o completo vai até o fim (e)
          const alvoDe = (rot: string) => (depois.derivar as Array<Record<string, any>>).find((r) => r.modelo_id === ids[cfg.cards.findIndex((x) => x[0] === rot)])!.alvo;
          expect(alvoDe("c1"), "sem NCM: para antes da coluna manual").toBe(sc);
          expect(alvoDe("c2"), "com NCM: vai até o fim").toBe(se);
        }
        if (cfg.nome.startsWith("D ")) {
          expect(ef(false)).toEqual({ [OBR]: se });
          expect(ef(true)).toEqual({ [OBR]: sb, fornecedor_definido: sa });
        }
        await c.query("ROLLBACK TO SAVEPOINT cena");
      });
    });
  }
});

// ───────────────────────── 3) ida/volta, guardas, freio ─────────────────────────
describe.skipIf(!RODA)("obrig-colunas-mat — ida, volta, guardas e o freio geral da 994000 (cópia local, txn revertida)", () => {
  it("ida 2× e volta 2× são idempotentes (mesmo texto, mesmo ACL); a volta sobre o ANTES não faz nada", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      const attr = await atributos(c);
      await aplica(c, DOWN); // volta sobre o ANTES
      expect(await md5Vivo(c, SIG)).toBe(MD5.antes);
      await aplica(c, MIG);
      await aplica(c, MIG);
      expect(await md5Vivo(c, SIG)).toBe(MD5.depois);
      expect(await atributos(c)).toEqual(attr);
      await aplica(c, DOWN);
      await aplica(c, DOWN);
      expect(await md5Vivo(c, SIG)).toBe(MD5.antes);
      expect(await atributos(c)).toEqual(attr);
    });
  });

  it("guarda da ida: texto estranho (obrig9986_fn), sobrecarga estranha (obrig9986_fn) e função ausente (obrig9986_dep) → P0001 e nada muda; a volta recusa texto estranho (obrig9986_down) e ignora função ausente", async () => {
    await withTx(async (c) => {
      await estadoAntes(c);
      await c.query("SAVEPOINT base");
      // 1) texto estranho
      await c.query("CREATE OR REPLACE FUNCTION public._obrig_colunas_efetivas(_tenant uuid, _comprado boolean, _fluxo text[] DEFAULT NULL::text[]) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $f$ SELECT '{\"x\": 1}'::jsonb $f$");
      const estranho = await md5Vivo(c, SIG);
      let e = await tenta(c, MIG);
      expect(e?.code).toBe("P0001");
      expect(String(e?.message)).toContain("obrig9986_fn");
      expect(await md5Vivo(c, SIG)).toBe(estranho);
      e = await tenta(c, DOWN);
      expect(e?.code).toBe("P0001");
      expect(String(e?.message)).toContain("obrig9986_down");
      expect(await md5Vivo(c, SIG)).toBe(estranho);
      // 2) sobrecarga estranha (cada caso parte do ANTES limpo: o savepoint desfaz o texto estranho)
      await c.query("ROLLBACK TO SAVEPOINT base");
      await c.query("CREATE FUNCTION public._obrig_colunas_efetivas(_tenant uuid) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{}'::jsonb $f$");
      e = await tenta(c, MIG);
      expect(e?.code).toBe("P0001");
      expect(String(e?.message)).toContain("obrig9986_fn");
      await c.query("ROLLBACK TO SAVEPOINT base");
      // 3) função ausente (a 994000 não está aplicada)
      await c.query("DROP FUNCTION public._obrig_colunas_efetivas(uuid, boolean, text[])");
      e = await tenta(c, MIG);
      expect(e?.code).toBe("P0001");
      expect(String(e?.message)).toContain("obrig9986_dep");
      expect(await existe(c, SIG), "a ida não cria a função").toBe(false);
      expect(await tenta(c, DOWN), "a volta ignora função ausente").toBeNull();
      expect(await existe(c, SIG)).toBe(false);
    });
  });

  it("freio geral (M-5): o _down da 994000 passa SOBRE o texto novo e deixa as 5 neutras; a volta da 998600 vira no-op; a ida da 998600 RECUSA o NEUTRO (não solta o freio em silêncio); a ida da 994000 só passa depois da volta da 998600", async () => {
    await withTx(async (c) => {
      await estadoDepois(c);
      // a ida da 994000 por cima do texto novo recusa (LIFO): desfazer a 998600 antes
      let e = await tenta(c, MIG994);
      expect(e?.code).toBe("P0001");
      expect(String(e?.message)).toContain("obrig994_fn");
      expect(await md5Vivo(c, SIG)).toBe(MD5.depois);
      // o freio: o _down da 994000 aceita o texto novo
      await aplica(c, DOWN994);
      expect(await md5Vivo(c, SIG)).toBe(MD5.neutro);
      expect((await um<{ r: unknown }>(c, "SELECT public._obrig_colunas_efetivas($1, false) AS r", [T])).r).toEqual({});
      expect((await um<{ r: unknown }>(c, "SELECT public._obrig_ativo($1) AS r", [T])).r).toBe(false);
      // a volta da 998600 sobre o NEUTRO não toca na função (o freio continua ligado)
      expect(await tenta(c, DOWN)).toBeNull();
      expect(await md5Vivo(c, SIG)).toBe(MD5.neutro);
      // a ida da 998600 recusa o NEUTRO e nada muda
      e = await tenta(c, MIG);
      expect(e?.code).toBe("P0001");
      expect(String(e?.message)).toContain("obrig9986_fn");
      expect(await md5Vivo(c, SIG)).toBe(MD5.neutro);
      // soltar o freio = a ida da 994000 (volta ao ANTES) e depois a 998600
      await aplica(c, MIG994);
      expect(await md5Vivo(c, SIG)).toBe(MD5.antes);
      await aplica(c, MIG);
      expect(await md5Vivo(c, SIG)).toBe(MD5.depois);
    });
  });

  it("a 998500 funciona antes e depois da 998600: a guarda dela aceita os 2 textos (ida 2× da 998500 sobre cada um)", async () => {
    await withTx(async (c) => {
      for (const estado of [estadoAntes, estadoDepois]) {
        await estado(c);
        const m = await md5Vivo(c, SIG);
        // a ida da 998500 sobre a 998500 já viva é no-op: só passa se a guarda aceita o texto da função da 994000 que está no ar
        const e = await tenta(c, MIG9985);
        expect(e, `998500 sobre o texto ${m}`).toBeNull();
        expect(await md5Vivo(c, SIG), "a 998500 não mexe na função").toBe(m);
      }
    });
  });

  it("mensagens de RAISE só ASCII, P0001, prefixo obrig9986; os 2 arquivos têm 1 BEGIN e 1 COMMIT e nenhum \\i; nada de P0409", () => {
    for (const rel of [MIG, DOWN]) {
      const s = ler(rel);
      const raises = [...s.matchAll(/RAISE EXCEPTION\s+'((?:[^']|'')*)'/g)];
      expect(raises.length, rel).toBeGreaterThan(0);
      for (const m of raises) {
        expect(m[1], `${rel}: ${m[1]}`).toMatch(SO_ASCII);
        expect(m[1], rel).toMatch(/^obrig9986/);
      }
      expect(s, rel).toMatch(/ERRCODE = 'P0001'/);
      expect(s, rel).not.toMatch(/^\s*\\i\b/m);
      expect((s.match(/^BEGIN;$/gm) ?? []).length, rel).toBe(1);
      expect((s.match(/^COMMIT;$/gm) ?? []).length, rel).toBe(1);
      expect(s, `${rel}: P0409 é do Sheet (conflito/retry)`).not.toContain("P0409");
    }
  });
});
