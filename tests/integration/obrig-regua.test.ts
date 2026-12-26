/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 2 (banco): a régua, o veredito e o limite da saída de coluna (D9), em 10 funções puras (ou só de leitura).
 * Migration `supabase/migrations/20261231994000_obrig_regua_veredito.sql` + inversos `_down` / `_down_drop` em `supabase/rollback/`.
 * Plano: `docs/superpowers/plans/2026-12-24-campos-obrigatorios.md` (Task 2 e seções 7.2, 7.3, 7.4, 7.7); desenho: `docs/superpowers/specs/2026-12-24-campos-obrigatorios-design.md`.
 *
 * A FIXTURE `tests/fixtures/obrigatorios-casos.json` é a MESMA do espelho em TypeScript (Task 7): três listas (`regua`, `veredito`, `saida`), sem nada que dependa do banco. Este arquivo a roda
 * contra as funções do banco; a Task 7 a roda contra a biblioteca da tela. O formato de cada lista está descrito no próprio JSON (`_doc`).
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local. Os testes de ida/volta aplicam o arquivo DENTRO da txn (`aplicarArquivo`: sem BEGIN/COMMIT, nunca `\i`).
 * O arquivo é lido sob demanda, dentro de cada `it`: sem ele só os testes de arquivo falham, os de banco falham por falta da função.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, um, ehBancoLocal, TENANT_TESTE as T, USER_TESTE as U } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { OBRIG_FILA, dropObrigSePreciso, sem999500 } from "./obrig-helpers";
import { lossgSucessoras } from "./lossg-helpers";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231994000_obrig_regua_veredito.sql";
const DOWN = "supabase/rollback/20261231994000_obrig_regua_veredito_down.sql";
const DROP = "supabase/rollback/20261231994000_obrig_regua_veredito_down_drop.sql";
const MIG_MAT = "supabase/migrations/20261231998600_obrig_colunas_materialized.sql";
const DOWN_MAT = "supabase/rollback/20261231998600_obrig_colunas_materialized_down.sql";
const FIXTURE = "tests/fixtures/obrigatorios-casos.json";
const RODA = hasDb && ehBancoLocal();
const SO_ASCII = /^[\x20-\x7E]+$/;

/** As 10 funções da 994000: nome, assinatura, volatilidade (`i` IMMUTABLE, `s` STABLE), SECURITY DEFINER, e se o `_down` as troca por uma neutra. */
const FUNCOES = [
  { nome: "_obrig_unidades", sig: "public._obrig_unidades()", vol: "i", definer: false, neutra: false },
  { nome: "_obrig_na_comprado", sig: "public._obrig_na_comprado()", vol: "i", definer: false, neutra: false },
  { nome: "_obrig_cfg", sig: "public._obrig_cfg(uuid)", vol: "s", definer: true, neutra: false },
  { nome: "_obrig_ativo", sig: "public._obrig_ativo(uuid)", vol: "s", definer: true, neutra: true },
  { nome: "_obrig_colunas_efetivas", sig: "public._obrig_colunas_efetivas(uuid,boolean,text[])", vol: "s", definer: true, neutra: true },
  { nome: "_obrig_exigidos", sig: "public._obrig_exigidos(uuid,boolean,text)", vol: "s", definer: true, neutra: true },
  { nome: "_obrig_veredito", sig: "public._obrig_veredito(text[],jsonb,text[],boolean)", vol: "i", definer: false, neutra: true },
  { nome: "_obrig_limite_puro", sig: "public._obrig_limite_puro(text[],jsonb,jsonb,text)", vol: "i", definer: false, neutra: true },
  { nome: "_obrig_destino_ok", sig: "public._obrig_destino_ok(text[],text,text)", vol: "i", definer: false, neutra: false },
  { nome: "_obrig_capar_derivacao", sig: "public._obrig_capar_derivacao(jsonb,text[],jsonb,jsonb)", vol: "i", definer: false, neutra: false },
] as const;

// ───────────────────────── a fixture ─────────────────────────
interface CasoRegua { nome: string; fluxo: string[]; status: string | null; permitidos: string[]; colunas: Record<string, string>; comprado?: boolean; esperado: string[] }
interface CasoVeredito { nome: string; desde?: string; exigidos: string[]; depois: Record<string, boolean>; unidades: string[]; regra3: boolean; esperado: string[] }
interface CasoSaida {
  nome: string; fluxo: string[]; colunas: Record<string, string>; cond: Record<string, boolean>; status: string; limite: string | null; faltam: string[];
  manuais?: string[]; para?: string; destinoOk?: boolean; destinos?: Record<string, boolean>;
  derivacao?: { alvo: string; resultado?: string; fixado?: boolean }; capado?: Record<string, unknown>;
}
const fixture = (): { regua: CasoRegua[]; veredito: CasoVeredito[]; saida: CasoSaida[] } => JSON.parse(readFileSync(ROOT + FIXTURE, "utf8"));
const ler = (rel: string): string => readFileSync(ROOT + rel, "utf8");

// ───────────────────────── infraestrutura de banco ─────────────────────────
const md5Vivo = async (c: Client, sig: string): Promise<string | null> =>
  (await c.query("SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).rows[0]?.m ?? null;
const existe = async (c: Client, sig: string): Promise<boolean> => (await um<{ ok: boolean }>(c, "SELECT to_regprocedure($1) IS NOT NULL AS ok", [sig])).ok;
/** Entra como o autor da Loja Teste (a chave do autor obrigatório pode estar ligada na cópia: a escrita de preparação precisa de autor). */
const entra = (c: Client) => c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U, role: "authenticated" })]);
/** `SET LOCAL` das migrations vale para a txn INTEIRA do teste: devolve ao normal da suíte. */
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
/**
 * Os 2 estados em que as funções da 994000 podem estar no ar. "994000" = o texto EXATO desta migration; "998600" = o mesmo com `_obrig_colunas_efetivas` MATERIALIZED (Task 6B, correção 1: só a CTE
 * muda; o resultado tem de ser o mesmo). Os blocos de COMPORTAMENTO (régua, veredito, saída, unidades/comprados/lixo) rodam nos DOIS; os blocos de ida/volta da 994000 (o último) só no exato.
 */
type Estado = "994000" | "998600";
const ESTADOS: readonly Estado[] = ["994000", "998600"];
/** A `_obrig_colunas_efetivas` está no texto da 998600 (MATERIALIZED) NESTA txn? */
const materializada = async (c: Client): Promise<boolean> =>
  (await um<{ v: boolean }>(c, "SELECT coalesce((SELECT position('MATERIALIZED' in prosrc) > 0 FROM pg_proc WHERE oid = to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])')), false) AS v")).v;
/**
 * Garante a 994000 viva NESTA txn no estado pedido (padrão: o exato). A ida da 994000 RECUSA o texto da 998600 por cima (LIFO), então o exato primeiro desfaz a 998600 (a suíte dona confere o texto EXATO dela);
 * o estado "998600" parte do exato e põe a 998600 de volta. Dentro da txn do teste: nada disso toca o que a cópia local tem no ar.
 */
async function garante(c: Client, estado: Estado = "994000"): Promise<void> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  await sem999500(c); // a 999500 (Task 12) redefine 3 destas funções por cima da 998600: parte do texto de antes dela
  if (await materializada(c)) await aplica(c, DOWN_MAT);
  await aplica(c, MIG);
  if (estado === "998600") await aplica(c, MIG_MAT);
  expect(await materializada(c), `estado ${estado}`).toBe(estado === "998600");
}
const catalogo = async (c: Client): Promise<string[]> => (await um<{ a: string[] }>(c, "SELECT public._obrig_catalogo() AS a")).a;

/** Monta a Loja Teste como o caso pede: fluxo do board (objetos {key, label}), lista do nível 1 e coluna escolhida no nível do produto (próprio ou comprado). */
async function montaLoja(c: Client, o: { fluxo: string[]; permitidos: string[]; colunas: Record<string, unknown>; comprado?: boolean; obrigColunas?: unknown }): Promise<void> {
  await entra(c);
  await c.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
  await c.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, o.permitidos]);
  const nivel = o.comprado ? "comprado" : "proprio";
  const obrig = o.obrigColunas ?? { proprio: {}, comprado: {}, [nivel]: o.colunas };
  await c.query(
    "UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = '[]'::jsonb, obrig_colunas = $3::jsonb WHERE tenant_id = $1",
    [T, JSON.stringify(o.fluxo.map((k) => ({ key: k, label: k.toUpperCase() }))), JSON.stringify(obrig)],
  );
}
/** Prova que a montagem TOMOU (um `[]` esperado passa sozinho se a montagem falhar em silêncio): fluxo lido de volta e config normalizada. */
async function conferePreparo(c: Client, o: { fluxo: string[]; permitidos: string[]; colunas: Record<string, string>; comprado?: boolean }, rotulo: string): Promise<void> {
  const fl = (
    await um<{ f: string[] }>(
      c,
      "SELECT public._kanban_fluxo(jsonb_build_object('status_kanban', tc.status_kanban, 'revenda_kanban_colunas', tc.revenda_kanban_colunas), $2::boolean) AS f FROM public.tenant_config tc WHERE tc.tenant_id = $1",
      [T, !!o.comprado],
    )
  ).f;
  expect(fl, `${rotulo}: fluxo lido de volta`).toEqual(o.fluxo);
  const cat = await catalogo(c);
  const cfg = (await um<{ j: any }>(c, "SELECT public._obrig_cfg($1) AS j", [T])).j;
  expect(cfg.permitidos, `${rotulo}: permitidos lidos de volta`).toEqual(cat.filter((k) => o.permitidos.includes(k)));
  expect(Object.keys(cfg.colunas[o.comprado ? "comprado" : "proprio"]).sort(), `${rotulo}: colunas lidas de volta`).toEqual(Object.keys(o.colunas).filter((k) => cat.includes(k)).sort());
  expect(Object.keys(cfg.colunas[o.comprado ? "proprio" : "comprado"]), `${rotulo}: o outro nível fica vazio`).toEqual([]);
}

// ───────────────────────── 1) régua ─────────────────────────
// Os 4 blocos de comportamento rodam nos 2 estados: a 994000 exata e a 994000 com a 998600 (MATERIALIZED por cima). Mesma fixture, mesmos números.
for (const est of ESTADOS) {
  describe.skipIf(!RODA)(`obrig-regua [${est}] — _obrig_exigidos (fixture \`regua\`)`, () => {
    it("todos os casos da fixture: o que é exigido na coluna do card, na ordem do catálogo", async () => {
      const casos = fixture().regua;
      expect(casos.length).toBeGreaterThanOrEqual(11);
      await withTx(async (c) => {
        await garante(c, est);
        for (const caso of casos) {
          await c.query("SAVEPOINT caso");
          await montaLoja(c, caso);
          await conferePreparo(c, caso, caso.nome);
          const r = (await um<{ r: string[] }>(c, "SELECT public._obrig_exigidos($1::uuid, $2::boolean, $3::text) AS r", [T, caso.comprado ?? false, caso.status])).r;
          expect(r, caso.nome).toEqual(caso.esperado);
          await c.query("ROLLBACK TO SAVEPOINT caso");
        }
      });
    });

    it("os casos que esperam [] têm um par que NÃO espera: o preparo não é vazio por engano", () => {
      const casos = fixture().regua;
      const exigem = new Set(casos.filter((x) => x.esperado.length > 0).map((x) => x.nome));
      // cada caso que dá "nada" por uma regra de status/coluna/lista tem o seu controle que exige
      for (const nome of ["na_coluna", "depois_da_coluna", "duas_chaves_colunas_diferentes", "comprado_controle_proprio_exige", "comprado_campo_que_se_aplica_exige"]) expect(exigem.has(nome), nome).toBe(true);
      expect(casos.filter((x) => x.esperado.length === 0).length).toBeGreaterThanOrEqual(8);
    });

    it("colunas_efetivas: normaliza a coluna (lower+btrim), tira o que está fora do fluxo e da lista, e no comprado tira o que não se aplica; o fluxo informado vale sobre o da config", async () => {
      await withTx(async (c) => {
        await garante(c, est);
        const fluxo = ["a", "b", "c", "d", "e"];
        const colunas = { ncm_preenchido: " C ", categoria_definida: "Z", peso_preenchido: "b", aviamento_definido: "d", molde_preenchido: "a" };
        const permitidos = ["ncm_preenchido", "categoria_definida", "aviamento_definido", "molde_preenchido"]; // peso fora da lista; categoria em coluna que não existe
        await montaLoja(c, { fluxo, permitidos, colunas });
        const ef = (comprado: boolean, fl: string[] | null = null) =>
          um<{ j: Record<string, string> }>(c, "SELECT public._obrig_colunas_efetivas($1::uuid, $2::boolean, $3::text[]) AS j", [T, comprado, fl]).then((x) => x.j);
        expect(await ef(false)).toEqual({ ncm_preenchido: "c", aviamento_definido: "d", molde_preenchido: "a" });
        // comprado: lê o nível "comprado" (vazio aqui) — o próprio nível não vaza para o comprado
        expect(await ef(true)).toEqual({});
        await montaLoja(c, { fluxo, permitidos, colunas, comprado: true });
        expect(await ef(true)).toEqual({ ncm_preenchido: "c" }); // aviamento e molde NÃO se aplicam ao comprado
        expect(await ef(false)).toEqual({});
        // o fluxo informado (a derivação da config proposta) vale sobre o da config gravada
        expect(await ef(true, ["x", "c"])).toEqual({ ncm_preenchido: "c" });
        expect(await ef(true, ["x", "y"])).toEqual({});
        expect(await ef(true, [])).toEqual({});
      });
    });
  });

  // ───────────────────────── 2) veredito ─────────────────────────
  describe.skipIf(!RODA)(`obrig-regua [${est}] — _obrig_veredito (fixture \`veredito\`)`, () => {
    it("todos os casos da fixture: [] passa; senão os exigidos vazios, na ordem do catálogo", async () => {
      const casos = fixture().veredito.filter((c) => c.desde === undefined); // os casos `desde: 999600` (derivadas, cores) valem só para a 999600: rodam em obrig-inicio-paridade.test.ts
      expect(casos.length).toBeGreaterThanOrEqual(17);
      await withTx(async (c) => {
        await garante(c, est);
        const erros: string[] = [];
        for (const caso of casos) {
          const r = (await um<{ r: string[] }>(c, "SELECT public._obrig_veredito($1::text[], $2::jsonb, $3::text[], $4::boolean) AS r", [caso.exigidos, JSON.stringify(caso.depois), caso.unidades, caso.regra3])).r;
          if (JSON.stringify(r) !== JSON.stringify(caso.esperado)) erros.push(`${caso.nome}: veio ${JSON.stringify(r)}, esperado ${JSON.stringify(caso.esperado)}`);
        }
        expect(erros).toEqual([]);
      });
    });

    it("entradas nulas ou de lixo não quebram: sem exigidos, sem unidades ou sem mapa", async () => {
      await withTx(async (c) => {
        await garante(c, est);
        const v = (a: unknown[]) => um<{ r: string[] }>(c, "SELECT public._obrig_veredito($1::text[], $2::jsonb, $3::text[], $4::boolean) AS r", a).then((x) => x.r);
        expect(await v([null, null, null, null])).toEqual([]);
        expect(await v([["ncm_preenchido"], null, ["col:nome"], true])).toEqual(["ncm_preenchido"]); // mapa nulo = tudo vazio
        expect(await v([["ncm_preenchido"], JSON.stringify([1]), ["col:nome"], true])).toEqual(["ncm_preenchido"]); // mapa que não é objeto
        expect(await v([["ncm_preenchido"], JSON.stringify({ ncm_preenchido: false }), null, true])).toEqual([]); // unidades nulas = nada mudou
        expect(await v([["ncm_preenchido", "ncm_preenchido"], JSON.stringify({}), ["col:nome"], true])).toEqual(["ncm_preenchido"]); // sem repetição
        expect(await v([["ncm_preenchido"], JSON.stringify({ ncm_preenchido: true }), ["col:nome"], null])).toEqual([]); // tudo preenchido passa com a regra nula também
        expect(await v([["categoria_definida", "ncm_preenchido"], JSON.stringify({ ncm_preenchido: false, categoria_definida: false }), ["col:ncm"], null])).toEqual(["categoria_definida", "ncm_preenchido"]); // regra 3 nula = trava dura (o lado seguro)
      });
    });
  });

  // ───────────────────────── 3) limite e saída ─────────────────────────
  /** `_reqs` do kanban como o teste os monta: um requisito qualquer em cada coluna que NÃO é manual (manuais ausente = nenhuma; o Reprovado é sempre manual). */
  const reqsDe = (caso: { fluxo: string[]; manuais?: string[] }): Record<string, string[]> =>
    Object.fromEntries(caso.fluxo.filter((k) => !(caso.manuais ?? []).includes(k) && k !== "reprovado").map((k) => [k, ["x"]]));

  describe.skipIf(!RODA)(`obrig-regua [${est}] — _obrig_limite_puro, _obrig_destino_ok, _obrig_capar_derivacao (fixture \`saida\`)`, () => {
    it("todos os casos da fixture: limite, o que falta, os destinos e a derivação recortada", async () => {
      const casos = fixture().saida;
      expect(casos.length).toBeGreaterThanOrEqual(31);
      await withTx(async (c) => {
        await garante(c, est);
        const erros: string[] = [];
        let capados = 0;
        let destinos = 0;
        for (const caso of casos) {
          const lim = (
            await um<{ r: { limite: string | null; faltam: string[] } }>(c, "SELECT public._obrig_limite_puro($1::text[], $2::jsonb, $3::jsonb, $4::text) AS r", [caso.fluxo, JSON.stringify(caso.colunas), JSON.stringify(caso.cond), caso.status])
          ).r;
          if (lim.limite !== caso.limite) erros.push(`${caso.nome}: limite ${JSON.stringify(lim.limite)}, esperado ${JSON.stringify(caso.limite)}`);
          if (JSON.stringify(lim.faltam) !== JSON.stringify(caso.faltam)) erros.push(`${caso.nome}: faltam ${JSON.stringify(lim.faltam)}, esperado ${JSON.stringify(caso.faltam)}`);
          const pares: [string, boolean][] = [...(caso.para !== undefined ? [[caso.para, caso.destinoOk!] as [string, boolean]] : []), ...Object.entries(caso.destinos ?? {})];
          for (const [para, ok] of pares) {
            destinos++;
            const r = (await um<{ r: boolean }>(c, "SELECT public._obrig_destino_ok($1::text[], $2::text, $3::text) AS r", [caso.fluxo, lim.limite, para])).r;
            if (r !== ok) erros.push(`${caso.nome}: destino ${para} deu ${r}, esperado ${ok}`);
          }
          if (caso.derivacao) {
            capados++;
            const d = { derivavel: true, entrada: caso.fluxo[0], resultado: caso.derivacao.alvo, fixado: false, primeiraFalha: null, faltando: [], ...caso.derivacao };
            const esperado = { ...d, ...(caso.capado ?? {}) };
            const r = (
              await um<{ r: unknown }>(c, "SELECT public._obrig_capar_derivacao($1::jsonb, $2::text[], $3::jsonb, $4::jsonb) AS r", [JSON.stringify(d), caso.fluxo, JSON.stringify(lim), JSON.stringify(reqsDe(caso))])
            ).r;
            if (JSON.stringify(Object.entries(r as object).sort()) !== JSON.stringify(Object.entries(esperado).sort())) erros.push(`${caso.nome}: derivação ${JSON.stringify(r)}, esperado ${JSON.stringify(esperado)}`);
          }
        }
        expect(erros).toEqual([]);
        expect(capados).toBeGreaterThanOrEqual(13); // piso = a contagem real da fixture (13 casos com derivação; era 9)
        expect(destinos).toBeGreaterThanOrEqual(25);
      });
    });

    it("a R6 só muda onde o MOTOR para: o limite e o destino continuam apontando a coluna manual", () => {
      for (const nome of ["capar_teto_manual_para_antes", "capar_teto_manual_ja_na_ultima_automatica", "capar_teto_manual_sem_automatica_antes"]) {
        const caso = fixture().saida.find((x) => x.nome === nome)!;
        expect(caso.limite, nome).toBe("c");
        expect(caso.para, nome).toBe("c");
        expect(caso.destinoOk, nome).toBe(true);
        expect(caso.manuais, nome).toContain("c");
      }
    });

    it("limite_confere_com_a_definicao_do_plano: 400 casos sorteados (semente fixa) contra a conta literal de 7.7", async () => {
      await withTx(async (c) => {
        await garante(c, est);
        let x = 20261224;
        const rnd = (n: number) => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) % n);
        const CH = ["categoria_definida", "ncm_preenchido", "peso_preenchido", "estilista_definido"];
        const erros: string[] = [];
        for (let i = 0; i < 400; i++) {
          const n = 3 + rnd(5);
          const fluxo = Array.from({ length: n }, (_, k) => `c${k + 1}`);
          if (rnd(3) === 0) fluxo.splice(1 + rnd(n - 1), 0, "reprovado");
          const colunas: Record<string, string> = {};
          const cond: Record<string, boolean> = {};
          for (const k of CH) {
            if (rnd(3) === 0) continue; // chave não exigida
            colunas[k] = rnd(8) === 0 ? "fora" : fluxo[rnd(fluxo.length)];
            cond[k] = rnd(2) === 0;
          }
          const status = [...fluxo, "", "zzz"][rnd(fluxo.length + 2)];
          // a conta LITERAL do plano
          const pos = (col: string) => fluxo.indexOf(col) + 1 || null;
          const vazias = Object.keys(colunas).filter((k) => cond[k] !== true);
          let teto: number | null = null;
          for (let p = 1; p <= fluxo.length && teto === null; p++) if (vazias.some((k) => pos(colunas[k]) !== null && pos(colunas[k])! <= p)) teto = p;
          const atual = status === "" || status === "reprovado" ? 1 : pos(status) ?? 1;
          const lim = teto === null ? null : fluxo[Math.max(teto, atual) - 1];
          const faltam = teto === null ? [] : CH.filter((k) => vazias.includes(k) && pos(colunas[k]) !== null && pos(colunas[k])! <= Math.max(teto!, atual));
          const r = (await um<{ r: { limite: string | null; faltam: string[] } }>(c, "SELECT public._obrig_limite_puro($1::text[], $2::jsonb, $3::jsonb, $4::text) AS r", [fluxo, JSON.stringify(colunas), JSON.stringify(cond), status])).r;
          // as chaves do catálogo na ordem do catálogo: categoria < estilista < ncm < peso
          const ordem = ["categoria_definida", "estilista_definido", "ncm_preenchido", "peso_preenchido"];
          const faltamOrd = [...faltam].sort((a, b) => ordem.indexOf(a) - ordem.indexOf(b));
          if (r.limite !== lim || JSON.stringify(r.faltam) !== JSON.stringify(faltamOrd)) erros.push(JSON.stringify({ fluxo, colunas, cond, status, veio: r, esperado: { lim, faltamOrd } }));
        }
        expect(erros.slice(0, 3)).toEqual([]);
      });
    });
  });

  // ───────────────────────── 4) inventário, comprados, config com lixo, ACL ─────────────────────────
  describe.skipIf(!RODA)(`obrig-regua [${est}] — unidades, comprados, config com lixo e EXECUTE`, () => {
    it("unidades_cobrem_catalogo: toda chave do catálogo aparece em alguma unidade; nenhuma unidade aponta para fora do catálogo; as unidades de 'outra mudança' têm []", async () => {
      await withTx(async (c) => {
        await garante(c, est);
        const cat = await catalogo(c);
        const un = (await um<{ j: Record<string, string[]> }>(c, "SELECT public._obrig_unidades() AS j")).j;
        const usadas = new Set(Object.values(un).flat());
        expect(cat.filter((k) => !usadas.has(k))).toEqual([]);
        expect([...usadas].filter((k) => !cat.includes(k))).toEqual([]);
        // a tabela 7.4 invertida: alguns pontos que o plano nomeia
        expect(Object.keys(un)).toHaveLength(108);
        expect(un["col:ncm"]).toEqual(["ncm_preenchido"]);
        expect(un["col:data_lancamento"]).toEqual(["colecao_preenchida", "subcolecao_preenchida", "lancamento_semana_preenchido", "data_lancamento_preenchida"]);
        expect(un["col:semana"]).toEqual(["lancamento_semana_preenchido"]);
        expect(un["col:largura_cm"]).toEqual(["dimensoes_preenchidas"]);
        expect(un["tab:modelo_colaboradores"]).toEqual(["modelista_definido", "piloteiro_definido"]);
        expect(un["tab:modelo_aviamentos"]).toEqual(["aviamento_definido"]);
        expect(un["tab:modelo_etiquetas"]).toEqual(["insumo_definido"]);
        expect(un["tab:modelo_grades"]).toEqual(["grade_preenchida", "grade_todas_variantes"]);
        expect(un["tab:modelo_tecidos"]).toEqual(["fornecedor_definido", "tecido_planejado", "grade_todas_variantes", "tecido_com_variante"]);
        expect(un["pa:categoria_id"]).toEqual(["categoria_definida"]);
        expect(un["pi:linha_id"]).toEqual(["linha_definida"]);
        expect(un["pa:foto_url"]).toEqual(["anexo_modelo"]);
        for (const u of ["col:nome", "col:origem", "col:versao", "tab:produto_acabado_variantes", "tab:produto_importado_variantes", "pa:nome", "pi:nome", "pi:categoria_id", "pi:peso_kg", "pa:semana", "pi:data_pedido"]) expect(un[u], u).toEqual([]);
        // as isentas (a pessoa digita, mas nunca são julgadas) NÃO são unidade
        for (const u of ["col:ref", "col:markup_editado", "col:custo_simulado", "col:status_planejamento", "col:lacrado", "col:proporcoes", "col:motivo_cancelamento", "col:modelo_base_id"]) expect(un[u], u).toBeUndefined();
      });
    });

    it("comprado_24: o catálogo menos _obrig_na_comprado() são 24 chaves; a lista contém as 7 do kanban e só pode AUMENTAR", async () => {
      await withTx(async (c) => {
        await garante(c, est);
        const cat = await catalogo(c);
        const na = (await um<{ a: string[] }>(c, "SELECT public._obrig_na_comprado() AS a")).a;
        const kanban = (await um<{ a: string[] }>(c, "SELECT public._kanban_cond_na_comprado() AS a")).a;
        expect(kanban).toHaveLength(7);
        for (const k of kanban) expect(na, k).toContain(k);
        expect(new Set(na).size).toBe(na.length);
        expect(na).toHaveLength(18);
        expect(cat.filter((k) => !na.includes(k))).toHaveLength(24);
        // as 11 além das 7 do kanban (plano 7.4, "Comprados")
        for (const k of ["aviamento_definido", "insumo_definido", "servico_mo_preenchido", "modelista_definido", "piloteiro_definido", "data_desenho_tecnico", "data_aprovacao", "anexo_croqui", "desenho_tecnico_anexado", "fotos_referencia_anexadas", "ficha_medida_anexada"]) expect(na, k).toContain(k);
        // as 24 que valem para PA/PI
        expect(cat.filter((k) => !na.includes(k))).toEqual([
          "categoria_definida", "subcategoria1_definida", "subcategoria2_definida", "estilista_definido", "linha_definida", "colecao_preenchida", "subcolecao_preenchida", "lancamento_semana_preenchido",
          "mes_definido", "ano_definido", "ncm_preenchido", "titulo_pagina_preenchido", "keywords_preenchidas", "descricao_produto_preenchida", "peso_preenchido", "dimensoes_preenchidas",
          "fornecedor_definido", "preco_venda_preenchido", "preco_atacado_preenchido", "preco_anterior_preenchido", "data_lancamento_preenchida", "data_lancamento_real_preenchida", "grade_preenchida", "anexo_modelo",
        ]);
      });
    });

    it("cfg_lixo_nao_quebra: obrig_colunas com qualquer lixo = 'não exigir', nunca erro (o admin da loja grava tenant_config direto, sem validação)", async () => {
      await withTx(async (c) => {
        await garante(c, est);
        const fluxo = ["a", "b", "c", "d", "e"];
        const lixos: [string, unknown][] = [
          ["nivel_lista", { proprio: [] }],
          ["valor_numero", { proprio: { ncm_preenchido: 5 } }],
          ["chave_solta", { x: 1 }],
          ["valor_vazio", { proprio: { ncm_preenchido: "" } }],
          ["valor_so_espaco", { proprio: { ncm_preenchido: "   " } }],
          ["valor_nulo", { proprio: { ncm_preenchido: null } }],
          ["valor_lista", { proprio: { ncm_preenchido: ["c"] } }],
          ["valor_objeto", { proprio: { ncm_preenchido: { c: 1 } } }],
          ["valor_booleano", { proprio: { ncm_preenchido: true } }],
          ["chave_fora_do_catalogo", { proprio: { campo_que_nao_existe: "c" } }],
          ["niveis_de_tipo_errado", { proprio: "texto", comprado: 7 }],
          ["nivel_nulo", { proprio: null, comprado: null }],
          ["vazio", {}],
        ];
        const esperadoCfg = { permitidos: ["ncm_preenchido"], colunas: { proprio: {}, comprado: {} }, exige_envio: true };
        for (const [nome, lixo] of lixos) {
          await c.query("SAVEPOINT lixo");
          await montaLoja(c, { fluxo, permitidos: ["ncm_preenchido"], colunas: {}, obrigColunas: lixo });
          const cfg = (await um<{ j: unknown }>(c, "SELECT public._obrig_cfg($1) AS j", [T])).j;
          expect(cfg, nome).toEqual(esperadoCfg);
          expect((await um<{ r: boolean }>(c, "SELECT public._obrig_ativo($1) AS r", [T])).r, nome).toBe(false);
          for (const comprado of [false, true]) {
            expect((await um<{ r: unknown }>(c, "SELECT public._obrig_colunas_efetivas($1, $2) AS r", [T, comprado])).r, `${nome} efetivas ${comprado}`).toEqual({});
            expect((await um<{ r: string[] }>(c, "SELECT public._obrig_exigidos($1, $2, 'e') AS r", [T, comprado])).r, `${nome} exigidos ${comprado}`).toEqual([]);
          }
          await c.query("ROLLBACK TO SAVEPOINT lixo");
        }
        // o par válido ao lado do lixo vale; o lixo some
        await montaLoja(c, { fluxo, permitidos: ["ncm_preenchido", "categoria_definida"], colunas: {}, obrigColunas: { proprio: { ncm_preenchido: " C ", categoria_definida: 5, campo_que_nao_existe: "c" }, comprado: [] } });
        expect((await um<{ j: any }>(c, "SELECT public._obrig_cfg($1) AS j", [T])).j.colunas).toEqual({ proprio: { ncm_preenchido: " C " }, comprado: {} });
        expect((await um<{ r: boolean }>(c, "SELECT public._obrig_ativo($1) AS r", [T])).r).toBe(true);
        expect((await um<{ r: string[] }>(c, "SELECT public._obrig_exigidos($1, false, 'e') AS r", [T])).r).toEqual(["ncm_preenchido"]);
        // loja sem linha de lista, sem linha de config e sem loja: vazio, sem erro
        for (const t of [null, "00000000-0000-4000-8000-0000000000ff"]) {
          const cfg = (await um<{ j: any }>(c, "SELECT public._obrig_cfg($1::uuid) AS j", [t])).j;
          expect(cfg, String(t)).toEqual({ permitidos: [], colunas: { proprio: {}, comprado: {} }, exige_envio: true });
          expect((await um<{ r: boolean }>(c, "SELECT public._obrig_ativo($1::uuid) AS r", [t])).r, String(t)).toBe(false);
          expect((await um<{ r: string[] }>(c, "SELECT public._obrig_exigidos($1::uuid, false, 'a') AS r", [t])).r, String(t)).toEqual([]);
        }
      });
    });

    it("ativo: só com chave liberada E coluna escolhida (em qualquer dos 2 níveis); lista vazia ou coluna sem chave = false", async () => {
      await withTx(async (c) => {
        await garante(c, est);
        const fluxo = ["a", "b", "c"];
        const ativo = async () => (await um<{ r: boolean }>(c, "SELECT public._obrig_ativo($1) AS r", [T])).r;
        await montaLoja(c, { fluxo, permitidos: [], colunas: { ncm_preenchido: "a" } });
        expect(await ativo()).toBe(false); // coluna escolhida, mas a loja não pode exigir
        await montaLoja(c, { fluxo, permitidos: ["ncm_preenchido"], colunas: {} });
        expect(await ativo()).toBe(false); // liberada, sem coluna
        await montaLoja(c, { fluxo, permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: "a" } });
        expect(await ativo()).toBe(true);
        await montaLoja(c, { fluxo, permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: "a" }, comprado: true });
        expect(await ativo()).toBe(true); // só no nível do comprado também conta
        await montaLoja(c, { fluxo, permitidos: ["categoria_definida"], colunas: { ncm_preenchido: "a" } });
        expect(await ativo()).toBe(false); // coluna escolhida para outra chave
      });
    });

    it("execute_revogado: as 10 funções sem EXECUTE para PUBLIC, anon e authenticated; volatilidade, SECURITY DEFINER e search_path como o plano manda", async () => {
      await withTx(async (c) => {
        await garante(c, est);
        expect(FUNCOES).toHaveLength(10);
        for (const f of FUNCOES) {
          const r = await um<{ anon: boolean; auth: boolean; publico: boolean; vol: string; definer: boolean; cfg: string[] | null; n: number }>(
            c,
            `SELECT has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
                  EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE x.grantee = 0 AND x.privilege_type = 'EXECUTE') AS publico,
                  p.provolatile AS vol, p.prosecdef AS definer, p.proconfig AS cfg,
                  (SELECT count(*)::int FROM pg_proc q WHERE q.pronamespace = 'public'::regnamespace AND q.proname = $2) AS n
             FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
            [f.sig, f.nome],
          );
          expect(r, f.sig).toBeTruthy();
          expect(r.n, `${f.nome}: uma só assinatura`).toBe(1);
          expect([r.anon, r.auth, r.publico], `${f.sig}: EXECUTE (anon, authenticated, PUBLIC)`).toEqual([false, false, false]);
          expect(r.vol, `${f.sig}: volatilidade`).toBe(f.vol);
          expect(r.definer, `${f.sig}: SECURITY DEFINER`).toBe(f.definer);
          expect(r.cfg, `${f.sig}: search_path`).toEqual(["search_path=public"]);
        }
      });
    });

    it("os corpos das 10 não citam o que não usam (os _down_drop varrem o texto): nada do kanban além do que chamam, e nenhum nome de migration", async () => {
      await withTx(async (c) => {
        await garante(c, est);
        for (const f of FUNCOES) {
          const src = (await um<{ s: string }>(c, "SELECT prosrc AS s FROM pg_proc WHERE oid = to_regprocedure($1)", [f.sig])).s;
          for (const proibido of ["_kanban_cond_na_comprado", "kanban_transicoes", "kanban_requisitos", "_kanban_derivar_puro", "loss_padrao", "modelo_peca_teste"]) expect(src, `${f.nome} cita ${proibido}`).not.toContain(proibido);
          expect(src, `${f.nome}: só ASCII no corpo`).toMatch(/^[\x09\x0A\x0D\x20-\x7E]*$/);
        }
      });
    });
  });

}

// ───────────────────────── 5) a migration e os inversos (SÓ o texto exato da 994000: `garante(c)` desfaz a 998600) ─────────────────────────
interface Md5Cab { sig: string; depois: string; neutro: string | null }
const cabecalho = (): Md5Cab[] =>
  [...ler(MIG).matchAll(/^--\s+(public\._obrig_[a-z_]+\([^)]*\))\s+DEPOIS\s+([0-9a-f]{32})(?:\s+NEUTRO\s+([0-9a-f]{32}))?\s*$/gm)].map((m) => ({ sig: m[1], depois: m[2], neutro: m[3] ?? null }));

describe.skipIf(!RODA)("obrig-regua — migration, _down e _down_drop (cópia local, txn revertida)", () => {
  it("registro: o cabeçalho ACCEPTED-MD5 lista as 10 funções e bate com o texto que a ida deixa; as 5 neutras também têm o md5 do _down", async () => {
    const cab = cabecalho();
    expect(cab.map((x) => x.sig).sort()).toEqual(FUNCOES.map((f) => f.sig).sort());
    expect(cab.filter((x) => x.neutro).map((x) => x.sig).sort()).toEqual(FUNCOES.filter((f) => f.neutra).map((f) => f.sig).sort());
    await withTx(async (c) => {
      await garante(c);
      for (const x of cab) expect(await md5Vivo(c, x.sig), x.sig).toBe(x.depois);
      await aplica(c, DOWN);
      for (const x of cab.filter((y) => y.neutro)) expect(await md5Vivo(c, x.sig), `neutra ${x.sig}`).toBe(x.neutro);
      for (const x of cab.filter((y) => !y.neutro)) expect(await md5Vivo(c, x.sig), `${x.sig} fica como está`).toBe(x.depois);
    });
  });

  it("ida 2× é idempotente (mesmo texto, mesmo ACL); a ida sobre o _down volta ao texto DEPOIS", async () => {
    await withTx(async (c) => {
      await garante(c);
      const aclAntes = (await c.query("SELECT proname, proacl::text AS acl FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE '\\_obrig\\_%' ORDER BY proname, oid")).rows;
      await aplica(c, MIG);
      const md5s = async () => Object.fromEntries(await Promise.all(FUNCOES.map(async (f) => [f.sig, await md5Vivo(c, f.sig)])));
      const dep = await md5s();
      expect((await c.query("SELECT proname, proacl::text AS acl FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE '\\_obrig\\_%' ORDER BY proname, oid")).rows).toEqual(aclAntes);
      await aplica(c, DOWN);
      expect(await md5s()).not.toEqual(dep);
      await aplica(c, MIG);
      expect(await md5s()).toEqual(dep);
    });
  });

  it("_down: as 5 que decidem ficam NEUTRAS (freio geral) e as outras 5 seguem puras; idempotente; sem a ida aplicada não cria nada; ACL e atributos ficam", async () => {
    await withTx(async (c) => {
      await garante(c);
      // uma loja que, com a ida, exigiria e travaria
      const fluxo = ["a", "b", "c", "d", "e"];
      await montaLoja(c, { fluxo, permitidos: ["ncm_preenchido"], colunas: { ncm_preenchido: "c" } });
      expect((await um<{ r: string[] }>(c, "SELECT public._obrig_exigidos($1, false, 'd') AS r", [T])).r).toEqual(["ncm_preenchido"]);
      expect((await um<{ r: boolean }>(c, "SELECT public._obrig_ativo($1) AS r", [T])).r).toBe(true);
      const attrs = async () => (await c.query("SELECT proname, provolatile, prosecdef, proconfig::text AS cfg, proacl::text AS acl, pg_get_function_arguments(oid) AS args FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE '\\_obrig\\_%' ORDER BY proname")).rows;
      const antes = await attrs();
      await aplica(c, DOWN);
      await aplica(c, DOWN); // 2×
      expect(await attrs()).toEqual(antes);
      const r = async (sql: string, p: unknown[] = []) => (await um<{ r: unknown }>(c, sql, p)).r;
      expect(await r("SELECT public._obrig_ativo($1) AS r", [T])).toBe(false);
      expect(await r("SELECT public._obrig_exigidos($1, false, 'd') AS r", [T])).toEqual([]);
      expect(await r("SELECT public._obrig_colunas_efetivas($1, false) AS r", [T])).toEqual({});
      expect(await r("SELECT public._obrig_veredito(ARRAY['ncm_preenchido'], '{}'::jsonb, ARRAY['col:nome'], true) AS r")).toEqual([]);
      expect(await r("SELECT public._obrig_limite_puro(ARRAY['a','b','c'], '{\"ncm_preenchido\":\"b\"}'::jsonb, '{}'::jsonb, 'a') AS r")).toEqual({ limite: null, faltam: [] });
      // com o limite neutro, as outras duas não travam nada
      expect(await r("SELECT public._obrig_destino_ok(ARRAY['a','b','c'], NULL, 'c') AS r")).toBe(true);
      const d = { derivavel: true, entrada: "a", alvo: "c", resultado: "c", fixado: false, primeiraFalha: null, faltando: [] };
      expect(await r("SELECT public._obrig_capar_derivacao($1::jsonb, ARRAY['a','b','c'], '{\"limite\":null,\"faltam\":[]}'::jsonb, '{}'::jsonb) AS r", [JSON.stringify(d)])).toEqual(d);
      // as puras de leitura continuam inteiras
      expect(Object.keys((await r("SELECT public._obrig_unidades() AS r")) as object)).toHaveLength(108);
      expect(((await r("SELECT public._obrig_cfg($1) AS r", [T])) as any).permitidos).toEqual(["ncm_preenchido"]);
      // sem a ida aplicada o _down não cria nada
      await dropObrigSePreciso(c);
      for (const f of FUNCOES) expect(await existe(c, f.sig), `${f.sig} apagada`).toBe(false);
      await aplica(c, DOWN);
      for (const f of FUNCOES) expect(await existe(c, f.sig), `${f.sig} continua apagada depois do _down`).toBe(false);
    });
  });

  it("_down recusa texto estranho (obrig994_down) e não muda nada", async () => {
    await withTx(async (c) => {
      await garante(c);
      await c.query("CREATE OR REPLACE FUNCTION public._obrig_ativo(_tenant uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $f$ SELECT true $f$");
      const m = await md5Vivo(c, "public._obrig_ativo(uuid)");
      await c.query("SAVEPOINT g");
      let erro: any = null;
      try {
        await aplicarArquivo(c, DOWN);
      } catch (e) {
        erro = e;
      }
      await c.query("ROLLBACK TO SAVEPOINT g");
      await zeraTravas(c);
      expect(erro?.code).toBe("P0001");
      expect(String(erro?.message)).toContain("obrig994_down");
      expect(await md5Vivo(c, "public._obrig_ativo(uuid)")).toBe(m);
    });
  });

  it("guardas da ida: texto estranho numa das 10 (obrig994_fn), sobrecarga estranha (obrig994_fn) e 993000 ausente (obrig994_dep) → P0001 e nada muda", async () => {
    await withTx(async (c) => {
      await garante(c);
      // as migrations POSTERIORES da fila (a 995000 cita as funções da 994000 no texto do Salvar) saem primeiro: o _down_drop da 994000 recusa enquanto alguém as cita (LIFO)
      await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id !== "994000"));
      const tentaIda = async () => {
        await c.query("SAVEPOINT g");
        let erro: any = null;
        try {
          await aplicarArquivo(c, MIG);
        } catch (e) {
          erro = e;
        }
        await c.query("ROLLBACK TO SAVEPOINT g");
        await zeraTravas(c);
        return erro as { code?: string; message: string } | null;
      };
      // 1) texto estranho
      await c.query("CREATE OR REPLACE FUNCTION public._obrig_destino_ok(_fluxo text[], _limite text, _para text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $f$ SELECT false $f$");
      const m = await md5Vivo(c, "public._obrig_destino_ok(text[],text,text)");
      let e = await tentaIda();
      expect(e?.code).toBe("P0001");
      expect(String(e?.message)).toContain("obrig994_fn");
      expect(await md5Vivo(c, "public._obrig_destino_ok(text[],text,text)")).toBe(m);
      await aplicarArquivo(c, DROP); // limpa e recomeça
      await zeraTravas(c);
      await garante(c);
      // 2) sobrecarga estranha
      await c.query("CREATE FUNCTION public._obrig_cfg(_tenant uuid, _x text) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{}'::jsonb $f$");
      e = await tentaIda();
      expect(e?.code).toBe("P0001");
      expect(String(e?.message)).toContain("obrig994_fn");
      await c.query("DROP FUNCTION public._obrig_cfg(uuid, text)");
      // 3) a 993000 ausente (catálogo sem esse nome)
      await c.query("ALTER FUNCTION public._obrig_catalogo() RENAME TO _obrig_catalogo_sumiu");
      e = await tentaIda();
      expect(e?.code).toBe("P0001");
      expect(String(e?.message)).toContain("obrig994_dep");
    });
  });

  it("_down_drop: recusa enquanto OUTRA função citar o NOME de uma das 10 seguido de '('; citar só o catálogo ou o prefixo não recusa; 2× = no-op; a ida volta do zero", async () => {
    await withTx(async (c) => {
      await garante(c);
      // as migrations POSTERIORES da fila (a 995000 cita as funções da 994000 no texto do Salvar) saem primeiro: o _down_drop da 994000 recusa enquanto alguém as cita (LIFO)
      await dropObrigSePreciso(c, OBRIG_FILA.filter((e) => e.id !== "994000"));
      const tentaDrop = async () => {
        await c.query("SAVEPOINT d");
        try {
          await aplicarArquivo(c, DROP);
          await c.query("RELEASE SAVEPOINT d");
          return null;
        } catch (e: any) {
          await c.query("ROLLBACK TO SAVEPOINT d");
          return e as { code?: string; message: string };
        } finally {
          await zeraTravas(c);
        }
      };
      // 1) outra função cita uma das 10 (chamada com abre-parênteses): recusa e nada some
      for (const f of FUNCOES) {
        await c.query(`CREATE OR REPLACE FUNCTION public._obrig_teste_cita() RETURNS text LANGUAGE plpgsql AS $f$ BEGIN PERFORM public.${f.nome} (); RETURN 'x'; END $f$`);
        const e = await tentaDrop();
        expect(e?.code, f.nome).toBe("P0001");
        expect(e?.message, f.nome).toContain("obrig994_down_drop");
        expect(e?.message, f.nome).toContain("_obrig_teste_cita");
        for (const g of FUNCOES) expect(await existe(c, g.sig), `${f.nome}: ${g.sig} fica`).toBe(true);
      }
      // 2) citar só o catálogo (da 993000) ou o nome SEM '(' não recusa: a lista é explícita, não o prefixo
      await c.query(`CREATE OR REPLACE FUNCTION public._obrig_teste_cita() RETURNS text LANGUAGE plpgsql AS $f$ BEGIN PERFORM public._obrig_catalogo(); RETURN '_obrig_exigidos_nao_e_chamada'; END $f$`);
      expect(await tentaDrop()).toBeNull();
      for (const f of FUNCOES) expect(await existe(c, f.sig), `${f.sig} apagada`).toBe(false);
      expect(await existe(c, "public._obrig_catalogo()")).toBe(true); // a 993000 não é desta migration
      // 3) 2× = no-op
      expect(await tentaDrop()).toBeNull();
      // 4) a ida volta do zero
      await c.query("DROP FUNCTION public._obrig_teste_cita()");
      await garante(c);
      for (const x of cabecalho()) expect(await md5Vivo(c, x.sig), x.sig).toBe(x.depois);
    });
  });

  it("mensagens de RAISE só ASCII, código P0001, nos 3 arquivos; os 3 têm BEGIN/COMMIT e nenhum \\i", () => {
    for (const rel of [MIG, DOWN, DROP]) {
      const s = ler(rel);
      for (const m of s.matchAll(/RAISE EXCEPTION\s+'((?:[^']|'')*)'/g)) {
        expect(m[1], `${rel}: ${m[1]}`).toMatch(SO_ASCII);
        expect(m[1], rel).toMatch(/^obrig994/);
      }
      expect(s, rel).toMatch(/ERRCODE = 'P0001'/);
      expect(s, rel).not.toMatch(/^\s*\\i\b/m);
      expect((s.match(/^BEGIN;$/gm) ?? []).length, rel).toBe(1);
      expect((s.match(/^COMMIT;$/gm) ?? []).length, rel).toBe(1);
      expect(s, `${rel}: P0409 é do Sheet (conflito/retry)`).not.toContain("P0409");
    }
  });
  it("housekeeping: com a 994000 VIVA o _down_drop da 993000 recusa (cita _obrig_catalogo), e dropLossgSePreciso (loss-geral-400000, corvo-transicoes) desfaz a fila ANTES dele", async () => {
    await withTx(async (c) => {
      await garante(c);
      const drop993 = "supabase/rollback/20261231993000_obrig_config_down_drop.sql";
      await aplicarArquivo(c, "supabase/rollback/20261231993000_obrig_config_down.sql"); // o _down da 993000 sai primeiro (é o que a volta do loss faz)
      await c.query("SAVEPOINT hk");
      await c.query("SELECT set_config('app.confirmo_apagar_obrig_config', 'sim', true)");
      await expect(aplicarArquivo(c, drop993)).rejects.toThrow(/ainda citam o catalogo/); // sem desfazer a fila, o harness do loss iria parar aqui
      await c.query("ROLLBACK TO SAVEPOINT hk");
      await dropObrigSePreciso(c);
      await c.query("SELECT set_config('app.confirmo_apagar_obrig_config', 'sim', true)");
      await aplicarArquivo(c, drop993); // com a fila desfeita, a 993000 sai normalmente
      const vivas = await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE '\\_obrig\\_%'");
      expect(vivas.n, "nenhuma função _obrig_* sobrou").toBe(0);
    });
    // e o harness do loss chama a fila ANTES de tudo (a ordem LIFO: 994000 antes da 993000, que o laço do drop aplica)
    const src = readFileSync(ROOT + "tests/integration/lossg-helpers.ts", "utf8");
    const corpo = src.slice(src.indexOf("export async function dropLossgSePreciso"));
    expect(corpo.indexOf("dropObrigSePreciso(c)"), "dropLossgSePreciso chama dropObrigSePreciso").toBeGreaterThan(0);
    expect(corpo.indexOf("dropObrigSePreciso(c)")).toBeLessThan(corpo.indexOf("voltaLossgSePreciso(c)"));
    expect(corpo.indexOf("dropObrigSePreciso(c)")).toBeLessThan(corpo.indexOf("ordemDropLossg("));
    expect(lossgSucessoras().some((x) => x.id === "993000"), "993000 segue registrada").toBe(true);
  });
});
