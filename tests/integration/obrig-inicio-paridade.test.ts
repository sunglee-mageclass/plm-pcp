/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 13: PARIDADE do ponto de partida `inicio` entre o banco (`_obrig_colunas_efetivas` + `_obrig_exigidos`, migration 999500) e o espelho em TypeScript
 * (`colunasEfetivas` + `exigidosNaPosicao`). A MESMA lista `inicio` da fixture `tests/fixtures/obrigatorios-casos.json` roda dos 2 lados: aqui no SQL, e em tests/unit/obrigatorios-regra.test.ts no TS. Os dois
 * têm de dar o `efetivas` e o `esperado` da fixture, e então dar IGUAL entre si (a prova de que a régua da tela é a do banco).
 *
 * Tudo em BEGIN…ROLLBACK (`withTx`), SÓ na cópia local. A 999500 já está no ar da cópia local; se não estiver, a ida dela é aplicada DENTRO da txn do teste.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hasDb, withTx, um, ehBancoLocal, TENANT_TESTE as T, USER_TESTE as U } from "./db";
import { aplicarArquivo, exigeBancoLocal } from "./mig-txn";
import { OBRIG_FILA, obrigViva } from "./obrig-helpers";
import { colunasEfetivas, exigidosNaPosicao, lerObrigConfig, obrigAtivoNaTela, veredito, type Fluxo } from "@/lib/obrigatorios/regra";
import { casosRefSku, fluxoDoCaso, linhaDoCaso } from "../fixtures/ref-sku-casos";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG = "supabase/migrations/20261231999500_obrig_inicio_kanban.sql";
const RODA = hasDb && ehBancoLocal();
interface CasoInicio { nome: string; fluxo: string[]; status: string; permitidos: string[]; obrigColunas: unknown; comprado: boolean; efetivas: Record<string, string>; esperado: string[] }
const casos = (): CasoInicio[] => JSON.parse(readFileSync(ROOT + "tests/fixtures/obrigatorios-casos.json", "utf8")).inicio;

async function garante999500(c: Client): Promise<void> {
  exigeBancoLocal();
  const e = OBRIG_FILA.find((x) => x.id === "999500")!;
  if (!(await obrigViva(c, e))) await aplicarArquivo(c, MIG);
}
/** Monta a Loja Teste como o caso pede: fluxo do board, lista do nível 1 e o `obrig_colunas` CRU (com o `inicio` do caso). */
async function montaLoja(c: Client, o: CasoInicio): Promise<void> {
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U, role: "authenticated" })]);
  await c.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
  await c.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, o.permitidos]);
  await c.query(
    "UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = '[]'::jsonb, obrig_colunas = $3::jsonb WHERE tenant_id = $1",
    [T, JSON.stringify(o.fluxo.map((k) => ({ key: k, label: k.toUpperCase() }))), JSON.stringify(o.obrigColunas)],
  );
}

describe.skipIf(!RODA)("obrig-inicio-paridade — fixture `inicio`: banco (999500) e espelho TS dão o mesmo", () => {
  it("a fixture tem os casos e cada um dá o `efetivas` e o `esperado` NO BANCO e NO TS, iguais entre si", async () => {
    const lista = casos();
    expect(lista.length).toBeGreaterThanOrEqual(18);
    await withTx(async (c) => {
      await garante999500(c);
      for (const caso of lista) {
        await c.query("SAVEPOINT caso");
        await montaLoja(c, caso);
        const fluxo: Fluxo = caso.comprado ? "comprado" : "proprio";
        const efBanco = (await um<{ j: Record<string, string> }>(c, "SELECT public._obrig_colunas_efetivas($1::uuid, $2::boolean, NULL) AS j", [T, caso.comprado])).j;
        const exBanco = (await um<{ r: string[] }>(c, "SELECT public._obrig_exigidos($1::uuid, $2::boolean, $3::text) AS r", [T, caso.comprado, caso.status])).r;
        const cfg = lerObrigConfig({ obrig_colunas: caso.obrigColunas }, caso.permitidos);
        const efTs = colunasEfetivas(cfg, fluxo, caso.fluxo);
        const exTs = exigidosNaPosicao(cfg, fluxo, caso.fluxo, caso.status);
        expect(efBanco, `${caso.nome}: banco = fixture`).toEqual(caso.efetivas);
        expect(exBanco, `${caso.nome}: banco = fixture (exigidos)`).toEqual(caso.esperado);
        expect(efTs, `${caso.nome}: TS = banco`).toEqual(efBanco);
        expect(exTs, `${caso.nome}: TS = banco (exigidos)`).toEqual(exBanco);
        const atBanco = (await um<{ a: boolean }>(c, "SELECT public._obrig_ativo($1::uuid) AS a", [T])).a;
        expect(obrigAtivoNaTela(cfg), `${caso.nome}: TS = banco (_obrig_ativo)`).toBe(atBanco);
        if (Object.keys(caso.efetivas).length > 0) expect(atBanco, `${caso.nome}: efetivas não vazias => ativo (invariante da 999500)`).toBe(true);
        await c.query("ROLLBACK TO SAVEPOINT caso");
      }
    });
  });

  it("`_obrig_cfg` devolve o `inicio` que `lerObrigConfig` lê (inclusive o lixo cru ignorado dos dois lados)", async () => {
    await withTx(async (c) => {
      await garante999500(c);
      for (const caso of casos()) {
        await c.query("SAVEPOINT caso");
        await montaLoja(c, caso);
        const banco = (await um<{ j: { inicio: unknown } }>(c, "SELECT public._obrig_cfg($1::uuid) AS j", [T])).j.inicio;
        expect(lerObrigConfig({ obrig_colunas: caso.obrigColunas }, caso.permitidos).inicio, caso.nome).toEqual(banco);
        await c.query("ROLLBACK TO SAVEPOINT caso");
      }
    });
  });

  it("999600 — REF / SKU só vale a partir da coluna da REF: a fixture `ref_sku` dá o mesmo NO BANCO e NO TS (Regra 12: `colunasEfetivas` ≡ `_obrig_colunas_efetivas`)", async () => {
    const lista = casosRefSku();
    expect(lista.length).toBeGreaterThanOrEqual(15);
    await withTx(async (c) => {
      exigeBancoLocal();
      const e = OBRIG_FILA.find((x) => x.id === "999600")!;
      if (!(await obrigViva(c, e))) throw new Error("a 999600 precisa estar viva na cópia local para este teste (aplique a fila do Deploy E)");
      await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U, role: "authenticated" })]);
      for (const caso of lista) {
        await c.query("SAVEPOINT caso");
        await c.query("DELETE FROM public.tenant_config_obrig_permitidos WHERE tenant_id = $1", [T]);
        await c.query("INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos) VALUES ($1, $2::text[])", [T, caso.permitidos]);
        await c.query(
          "UPDATE public.tenant_config SET status_kanban = $2::jsonb, revenda_kanban_colunas = $3::jsonb, ref_exibir_status = $4, obrig_colunas = $5::jsonb WHERE tenant_id = $1",
          [T, JSON.stringify(caso.quadro.map((k) => ({ key: k, label: k.toUpperCase() }))), JSON.stringify(caso.revenda), caso.refExibirStatus, JSON.stringify(caso.obrigColunas)],
        );
        const fluxo: Fluxo = caso.comprado ? "comprado" : "proprio";
        const efBanco = (await um<{ j: Record<string, string> }>(c, "SELECT public._obrig_colunas_efetivas($1::uuid, $2::boolean, NULL) AS j", [T, caso.comprado])).j;
        // o fluxo que o banco monta sozinho (`_kanban_fluxo`) é o mesmo que o TS recebe
        const efTs = colunasEfetivas(lerObrigConfig(linhaDoCaso(caso), caso.permitidos), fluxo, fluxoDoCaso(caso));
        expect(efBanco, `${caso.nome}: banco = fixture`).toEqual(caso.efetivas);
        expect(efTs, `${caso.nome}: TS = banco`).toEqual(efBanco);
        await c.query("ROLLBACK TO SAVEPOINT caso");
      }
    });
  });

  it("999600 — `_obrig_veredito` (as 2 derivadas fora do Salvar): os casos `desde: 999600` da fixture dão o mesmo NO BANCO e NO TS", async () => {
    const lista = (JSON.parse(readFileSync(ROOT + "tests/fixtures/obrigatorios-casos.json", "utf8")).veredito as { nome: string; desde?: string; exigidos: string[]; depois: Record<string, boolean>; unidades: string[]; regra3: boolean; esperado: string[] }[]).filter((c) => c.desde === "999600");
    expect(lista.length).toBeGreaterThanOrEqual(6);
    await withTx(async (c) => {
      exigeBancoLocal();
      if (!(await obrigViva(c, OBRIG_FILA.find((x) => x.id === "999600")!))) throw new Error("a 999600 precisa estar viva na cópia local para este teste");
      for (const caso of lista) {
        const banco = (await um<{ r: string[] }>(c, "SELECT public._obrig_veredito($1::text[], $2::jsonb, $3::text[], $4::boolean) AS r", [caso.exigidos, JSON.stringify(caso.depois), caso.unidades, caso.regra3])).r;
        expect(banco, `${caso.nome}: banco = fixture`).toEqual(caso.esperado);
        expect(veredito(caso.exigidos, caso.depois, caso.unidades, caso.regra3), `${caso.nome}: TS = banco`).toEqual(banco);
      }
    });
  });
});
