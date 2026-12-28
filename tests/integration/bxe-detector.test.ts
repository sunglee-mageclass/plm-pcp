// "Salvar a Explosão enviada refaz a baixa" — Task 1, migration 20261231700000: arquivos (cabeçalho × registro), ida/volta (`_down` byte a byte, ACL EXATA, cadeia 700000_down → 430000_down → 420000_down), guardas,
// ACL das 5 funções NOVAS e o DETECTOR (D7: `_explosao_baixa_conta` / `_explosao_baixa_divergencia` / RPC `explosao_baixa_divergencias`) contra a consulta do Passo 0.
// Tudo em BEGIN…ROLLBACK (withTx), SÓ na cópia local; a migration entra pelo `aplicaBxe` / `aplicarArquivo` (mig-txn: sem BEGIN/COMMIT, NUNCA \i). Um arquivo por vez (banco-b5.sh).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { existsSync, readFileSync } from "node:fs";
import { hasDb, ehBancoLocal, withTx, um, TENANT_TESTE as T } from "./db";
import { aplicarArquivo } from "./mig-txn";
import { aplicaAudg, audgViva, desfazAudgDepoisDe, AUDG_ARQUIVOS, ROOT, zeraTravas } from "./audg-helpers";
import { aplicaLossg, LOSSG_ARQUIVOS, LOSSG_REG, LOSSG_SUCESSORAS, voltaLossgDepoisDe, md5LossgSucessor } from "./lossg-helpers";
import {
  aplicaBxe, voltaBxeSePreciso, voltaObrigEnvioSePreciso, dropBxeSePreciso, bxeViva, BXE_ARQ, BXE_ANTES, BXE_DEPOIS, BXE_NOVAS, SIG_BXE_SALVAR, SIG_BXE_BAIXAR, SIG_BXE_MET, SIG_BXE_AVI, SIG_BXE_ETQ,
} from "./bxe-helpers";
import { OBRIG_998000_MD5, OBRIG_998700_MD5 } from "./obrig-envio-dados";
import { chama, falha, ok, preparo, usuarios, comoQuem, montaProduto, conta, enviadoDeVerdade, G_TEC, U_LEITOR, type Prod } from "./bxe-fixture";

const RODA = hasDb && ehBancoLocal();
const lerArq = (rel: string) => readFileSync(ROOT + rel, "utf8");
const CINCO = [SIG_BXE_SALVAR, SIG_BXE_BAIXAR, SIG_BXE_MET, SIG_BXE_AVI, SIG_BXE_ETQ];
const SIG_FOTO = "public._explosao_baixa_foto(uuid)";
const SIG_CONTA = "public._explosao_baixa_conta(uuid[])";
const SIG_DIVERG = "public._explosao_baixa_divergencia(uuid)";
const SIG_LISTA = "public.explosao_baixa_divergencias()";
const SIG_REG = "public._explosao_baixa_registrar(uuid,boolean,jsonb,jsonb,jsonb)";
const NOVAS = [SIG_FOTO, SIG_CONTA, SIG_DIVERG, SIG_LISTA, SIG_REG];

const md5De = async (c: Client, sig: string): Promise<string | null> => (await um<{ m: string | null }>(c, "SELECT md5(pg_get_functiondef(to_regprocedure($1))) AS m", [sig])).m;
const aclDe = async (c: Client, sig: string): Promise<string | null> => (await um<{ a: string | null }>(c, "SELECT p.proacl::text AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [sig])).a;
const priv = async (c: Client, role: string, sig: string): Promise<boolean> => (await um<{ p: boolean }>(c, "SELECT has_function_privilege($1, to_regprocedure($2), 'EXECUTE') AS p", [role, sig])).p;
/**
 * O estado ANTES da 700000: a Auditoria (≤ 620000) e o loss (≤ 440000) vivos, a 700000 NÃO (nem as 5 funções NOVAS dela).
 * A 700000 está no ar em produção desde o 65º (Deploy B) e a cópia local a tem aplicada: sem desfazê-la AQUI o "antes" dos testes abaixo já era o DEPOIS (`salvar_explosao` 220e8dc7… em vez de d7849ee9…).
 * `dropBxeSePreciso` = a 998700/998000 e a E2 saem antes (LIFO, `voltaObrigEnvioSePreciso`), depois o `_down` e o `_down_drop` da 700000; no-op se ela não está viva.
 */
async function semBxe(c: Client) {
  await dropBxeSePreciso(c);
  if (!(await audgViva(c, "620000"))) await aplicaAudg(c, "620000");
  await aplicaLossg(c);
}
/** `aplicarArquivo` que devolve o erro em vez de lançar (a txn segue usável: o mig-txn volta ao SAVEPOINT). */
async function tenta(c: Client, rel: string): Promise<{ code: string; message: string } | null> {
  try {
    await aplicarArquivo(c, rel);
    return null;
  } catch (e: any) {
    return { code: String(e.code ?? ""), message: String(e.message ?? "") };
  } finally {
    await zeraTravas(c);
  }
}

// ======================================================================================================================================
// 1 · Arquivos (sem banco)
// ======================================================================================================================================
describe("700000 — arquivos (sem banco)", () => {
  const mig = () => lerArq(BXE_ARQ.mig);
  const down = () => lerArq(BXE_ARQ.down);

  it("existem a ida, o `_down` e o `_down_drop` (M-5), cada um com 1 BEGIN e 1 COMMIT em linha própria", () => {
    for (const rel of [BXE_ARQ.mig, BXE_ARQ.down, BXE_ARQ.drop]) {
      expect(existsSync(ROOT + rel), rel).toBe(true);
      const txt = lerArq(rel);
      expect((txt.match(/^BEGIN;$/gm) ?? []).length, `${rel} BEGIN`).toBe(1);
      expect((txt.match(/^COMMIT;$/gm) ?? []).length, `${rel} COMMIT`).toBe(1);
    }
  });

  it("registro: o cabeçalho ACCEPTED-MD5 diz o MESMO ANTES/DEPOIS de `bxe-md5.ts` (5 trocadas) e o md5 das 5 NOVAS; cada DEPOIS aparece ≥ 3× (cabeçalho + guarda + pós)", () => {
    const txt = mig();
    const cab = txt.slice(txt.indexOf("ACCEPTED-MD5"), txt.indexOf("SET client_encoding"));
    expect(Object.keys(BXE_DEPOIS).sort()).toEqual([...CINCO].sort());
    for (const sig of CINCO) {
      const esc = sig.replace(/[().,[\]]/g, "\\$&");
      const m = cab.match(new RegExp(esc + "\\n--\\s+ANTES\\s+([0-9a-f]{32})\\n--\\s+DEPOIS\\s+([0-9a-f]{32})"));
      expect(m, sig).not.toBeNull();
      expect(m![1], `${sig} ANTES`).toBe(BXE_ANTES[sig]);
      expect(m![2], `${sig} DEPOIS`).toBe(BXE_DEPOIS[sig]);
      expect(txt.split(BXE_DEPOIS[sig]).length - 1, `${sig} DEPOIS ≥ 3×`).toBeGreaterThanOrEqual(3);
      expect(down(), `${sig} ANTES no _down`).toContain(BXE_ANTES[sig]);
      expect(down(), `${sig} DEPOIS no _down`).toContain(BXE_DEPOIS[sig]);
    }
    expect(Object.keys(BXE_NOVAS).sort()).toEqual([...NOVAS].sort());
    for (const sig of NOVAS) {
      const esc = sig.replace(/[().,[\]]/g, "\\$&");
      const m = cab.match(new RegExp(esc + "\\n--\\s+NOVA\\s+DEPOIS\\s+([0-9a-f]{32})"));
      expect(m, sig).not.toBeNull();
      expect(m![1], `${sig} NOVA`).toBe(BXE_NOVAS[sig]);
      expect(txt.split(BXE_NOVAS[sig]).length - 1, `${sig} NOVA ≥ 3×`).toBeGreaterThanOrEqual(3);
    }
  });

  it("o registro em LOSSG_SUCESSORAS (lossg-helpers) traz os MESMOS md5; o ANTES de `salvar_explosao` e `baixar_estoque_tecido_corte` é o DEPOIS da 420000; fora do gancho do loss", () => {
    const s = LOSSG_SUCESSORAS.find((x) => x.id === "700000")!;
    expect(s, "700000 registrada").toBeTruthy();
    expect(s.foraDoGancho).toBe(true);
    expect(s.arq).toEqual({ mig: BXE_ARQ.mig, down: BXE_ARQ.down });
    for (const sig of CINCO) {
      expect(s.MD5[sig].antes, sig).toBe(BXE_ANTES[sig]);
      expect(s.MD5[sig].depois, sig).toBe(BXE_DEPOIS[sig]);
    }
    for (const sig of [SIG_BXE_SALVAR, SIG_BXE_BAIXAR]) expect(BXE_ANTES[sig], sig).toBe(LOSSG_REG["420000"]!.MD5[sig].depois);
    // o pino antigo (o 64º vivo, o do 420000 antes e o depois dele) aceita o DEPOIS da 700000, nunca troca o número
    expect(md5LossgSucessor(SIG_BXE_SALVAR, LOSSG_REG["420000"]!.MD5[SIG_BXE_SALVAR].antes!)).toContain(BXE_DEPOIS[SIG_BXE_SALVAR]);
    // a cadeia segue para a 998000 (Deploy E, Task 6), para a 998700 (Task 6C) e para a 999720 (Deploy E parte d / E2, que redefine `salvar_explosao` por cima da 998700):
    // ANTES da 700000 → DEPOIS da 700000 → DEPOIS da 998000 → DEPOIS da 998700 → DEPOIS da 999720 (as 3 estreitas ficam com 2 elos)
    const md5Dep720 = LOSSG_SUCESSORAS.find((x) => x.id === "999720")!.MD5[SIG_BXE_SALVAR].depois;
    expect(md5Dep720, "o DEPOIS da 999720 em salvar_explosao").toBe("5ae9379a08a446a1c13ad3a1f6c2a3c6");
    expect(md5LossgSucessor(SIG_BXE_SALVAR, BXE_ANTES[SIG_BXE_SALVAR])).toEqual([BXE_ANTES[SIG_BXE_SALVAR], BXE_DEPOIS[SIG_BXE_SALVAR], OBRIG_998000_MD5.salvar.depois, OBRIG_998700_MD5.salvar.depois, md5Dep720]);
    expect(md5LossgSucessor(SIG_BXE_MET, BXE_ANTES[SIG_BXE_MET])).toEqual([BXE_ANTES[SIG_BXE_MET], BXE_DEPOIS[SIG_BXE_MET]]);
  });

  it("RAISE das mensagens que o front traduz (explosao_*, conflito_versao, bxe*) só em ASCII; nenhum RAISE das funções NOVAS leva acento", () => {
    for (const txt of [mig(), down(), lerArq(BXE_ARQ.drop)]) {
      for (const m of txt.matchAll(/RAISE EXCEPTION '((?:explosao_|conflito_versao|bxe)[^']*)'/g)) expect(m[1], m[0]).toMatch(/^[\x20-\x7e]*$/);
    }
    const novas = mig().slice(mig().indexOf("-- 5 funcoes NOVAS"), mig().indexOf("-- 5 funcoes TROCADAS"));
    for (const m of novas.matchAll(/RAISE EXCEPTION '([^']*)'/g)) expect(m[1], m[0]).toMatch(/^[\x20-\x7e]*$/);
  });

  it("as 3 recusas novas existem na ida: explosao_muda_baixa, explosao_rev_obrigatoria, explosao_use_salvar; o bloco (I3) do 64º segue", () => {
    const txt = mig();
    for (const r of ["explosao_muda_baixa", "explosao_rev_obrigatoria", "explosao_use_salvar", "explosao_esvaziar_enviado"]) expect(txt).toContain(`'${r}`);
    expect(txt).toContain("_audit_acao");
  });

  it("as funções NOVAS não citam os 3 helpers da 420000 (o `_down` da 420000 recusa enquanto outra função os citar — comentário incluído)", () => {
    const txt = mig();
    const novas = txt.slice(txt.indexOf("-- 5 funcoes NOVAS"), txt.indexOf("-- 5 funcoes TROCADAS"));
    expect(novas).not.toMatch(/_explosao_(semente_vazia|exige_conferencia|foto)\b/);
  });
});

// ======================================================================================================================================
// 2 · Ida / volta no harness
// ======================================================================================================================================
describe.skipIf(!RODA)("700000 — ida/volta (txn revertida)", () => {
  it("a ida deixa as 5 trocadas no DEPOIS e as 5 NOVAS com o md5 do cabeçalho; ida de novo é no-op (idempotente)", async () => {
    await withTx(async (c) => {
      await semBxe(c);
      for (const sig of CINCO) expect(await md5De(c, sig), `${sig} antes`).toBe(BXE_ANTES[sig]);
      for (const sig of NOVAS) expect(await md5De(c, sig) === BXE_NOVAS[sig] || (await md5De(c, sig)) === null, `${sig} nova ausente/igual`).toBe(true);
      await aplicarArquivo(c, BXE_ARQ.mig);
      await zeraTravas(c);
      for (const sig of CINCO) expect(await md5De(c, sig), `${sig} depois`).toBe(BXE_DEPOIS[sig]);
      for (const sig of NOVAS) expect(await md5De(c, sig), `${sig} nova`).toBe(BXE_NOVAS[sig]);
      expect(await bxeViva(c)).toBe(true);
      await aplicarArquivo(c, BXE_ARQ.mig);
      await zeraTravas(c);
      for (const sig of [...CINCO, ...NOVAS]) expect(await md5De(c, sig), `${sig} 2ª ida`).toBe(BXE_DEPOIS[sig] ?? BXE_NOVAS[sig]);
      // 1 assinatura por nome
      const n = (await um<{ n: string }>(c, `select count(*)::text n from pg_proc where pronamespace = 'public'::regnamespace and proname = any($1::text[])`,
        [["salvar_explosao", "baixar_estoque_tecido_corte", "salvar_explosao_metragem", "salvar_explosao_aviamento_separar", "salvar_explosao_etiqueta_enviar", "_explosao_baixa_foto", "_explosao_baixa_conta", "_explosao_baixa_divergencia", "explosao_baixa_divergencias", "_explosao_baixa_registrar"]])).n;
      expect(Number(n)).toBe(10);
    });
  });

  it("ACL EXATA: as 5 trocadas ficam com a ACL de ANTES (duas fechadas desde a 420000 seguem fechadas); depois do `_down` também", async () => {
    await withTx(async (c) => {
      await semBxe(c);
      const antes: Record<string, string | null> = {};
      for (const sig of CINCO) antes[sig] = await aclDe(c, sig);
      expect(await priv(c, "authenticated", SIG_BXE_SALVAR)).toBe(true);
      expect(await priv(c, "authenticated", SIG_BXE_BAIXAR)).toBe(true);
      expect(await priv(c, "authenticated", SIG_BXE_MET)).toBe(true);
      expect(await priv(c, "authenticated", SIG_BXE_AVI), "fechada desde a 420000").toBe(false);
      expect(await priv(c, "authenticated", SIG_BXE_ETQ), "fechada desde a 420000").toBe(false);
      await aplicarArquivo(c, BXE_ARQ.mig);
      await zeraTravas(c);
      for (const sig of CINCO) {
        expect(await aclDe(c, sig), `${sig} depois da ida`).toBe(antes[sig]);
        expect(await priv(c, "anon", sig), `${sig} anon`).toBe(false);
        expect(await priv(c, "service_role", sig), `${sig} service_role`).toBe(true);
      }
      expect(await priv(c, "authenticated", SIG_BXE_AVI)).toBe(false);
      expect(await priv(c, "authenticated", SIG_BXE_ETQ)).toBe(false);
      await aplicarArquivo(c, BXE_ARQ.down);
      await zeraTravas(c);
      for (const sig of CINCO) expect(await aclDe(c, sig), `${sig} depois do _down`).toBe(antes[sig]);
    });
  });

  it("`_down`: devolve o texto de ANTES das 5 (md5 == o da 420000), as 5 NOVAS ficam inertes, ida e volta de novo funcionam, `_down` repetido é no-op", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      expect(await bxeViva(c)).toBe(true);
      await aplicarArquivo(c, BXE_ARQ.down);
      await zeraTravas(c);
      for (const sig of CINCO) expect(await md5De(c, sig), `${sig} depois do _down`).toBe(BXE_ANTES[sig]);
      for (const sig of NOVAS) expect(await md5De(c, sig), `${sig} fica`).toBe(BXE_NOVAS[sig]);
      await aplicarArquivo(c, BXE_ARQ.down); // no-op
      await zeraTravas(c);
      for (const sig of CINCO) expect(await md5De(c, sig)).toBe(BXE_ANTES[sig]);
      await aplicarArquivo(c, BXE_ARQ.mig); // volta a ida por cima das NOVAS que ficaram
      await zeraTravas(c);
      expect(await bxeViva(c)).toBe(true);
    });
  });

  it("a cadeia da volta: 700000_down → 430000_down → 420000_down numa txn só (as 5 NOVAS não travam o `_down` da 420000)", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await voltaBxeSePreciso(c);
      for (const sig of CINCO) expect(await md5De(c, sig)).toBe(BXE_ANTES[sig]);
      await voltaLossgDepoisDe(c, "420000"); // 440000_down e 430000_down (a 420000 só desfaz depois delas)
      await aplicarArquivo(c, LOSSG_ARQUIVOS["420000"].down);
      await zeraTravas(c);
      for (const sig of [SIG_BXE_SALVAR, SIG_BXE_BAIXAR]) expect(await md5De(c, sig), `${sig} no 64º`).toBe(LOSSG_REG["420000"]!.MD5[sig].antes);
      // e por cima do 64º a ida do loss + a 700000 sobem de novo
      await aplicaBxe(c);
      expect(await bxeViva(c)).toBe(true);
    });
  });

  it("o harness desfaz a 700000 sozinho antes do `_down` da 420000 (`voltaLossgDepoisDe` vê a sucessora); o `_down` da 420000 DIRETO sobre a 700000 viva é recusado (LIFO)", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      const e = await tenta(c, LOSSG_ARQUIVOS["420000"].down);
      expect(e, "a 420000_down recusa com a 700000 viva (outro texto de salvar_explosao)").not.toBeNull();
      expect(e!.code).toBe("P0001");
      await voltaLossgDepoisDe(c, "420000");
      expect(await md5De(c, SIG_BXE_SALVAR), "a 700000 saiu antes").toBe(BXE_ANTES[SIG_BXE_SALVAR]);
      expect(await tenta(c, LOSSG_ARQUIVOS["420000"].down)).toBeNull();
    });
  });

  it("guarda `bxe_dep_auditoria`: sem `_audit_acao` (Auditoria não viva) a ida recusa e NADA muda", async () => {
    await withTx(async (c) => {
      await semBxe(c);
      await preparo(c, () => c.query(`drop function public._audit_acao(text, text, text, uuid, uuid, text, jsonb, boolean)`));
      const e = await tenta(c, BXE_ARQ.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toMatch(/bxe_dep_auditoria/);
      for (const sig of CINCO) expect(await md5De(c, sig)).toBe(BXE_ANTES[sig]);
      for (const sig of NOVAS) expect(await md5De(c, sig)).toBeNull();
    });
  });

  it("guarda `bxe_dep_loss`: sem os helpers da 420000 a ida recusa e nada muda", async () => {
    await withTx(async (c) => {
      await semBxe(c);
      await preparo(c, () => c.query(`drop function public._explosao_foto(uuid)`));
      const e = await tenta(c, BXE_ARQ.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toMatch(/bxe_dep_loss/);
      for (const sig of CINCO) expect(await md5De(c, sig)).toBe(BXE_ANTES[sig]);
    });
  });

  it("guarda `bxe_fn`: texto inesperado em uma das 5 (outra frente mexeu) → recusa e nada muda", async () => {
    await withTx(async (c) => {
      await semBxe(c);
      const def = (await um<{ d: string }>(c, `select pg_get_functiondef(to_regprocedure($1)) d`, [SIG_BXE_MET])).d;
      expect(def).toContain("\nBEGIN\n");
      await preparo(c, () => c.query(def.replace("\nBEGIN\n", "\nBEGIN -- outra frente\n")));
      const e = await tenta(c, BXE_ARQ.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toMatch(/bxe_fn/);
      for (const sig of [SIG_BXE_SALVAR, SIG_BXE_BAIXAR]) expect(await md5De(c, sig)).toBe(BXE_ANTES[sig]);
    });
  });

  it("guarda `bxe_acl`: ACL inesperada (anon com EXECUTE) → recusa e nada muda", async () => {
    await withTx(async (c) => {
      await semBxe(c);
      await preparo(c, () => c.query(`grant execute on function public.salvar_explosao_metragem(uuid, jsonb, integer) to anon`));
      const e = await tenta(c, BXE_ARQ.mig);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toMatch(/bxe_acl/);
      expect(await md5De(c, SIG_BXE_SALVAR)).toBe(BXE_ANTES[SIG_BXE_SALVAR]);
    });
  });

  it("`_down` com texto de OUTRA frente por cima: recusa (`bxe700_down`) e nada muda", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      const def = (await um<{ d: string }>(c, `select pg_get_functiondef(to_regprocedure($1)) d`, [SIG_BXE_MET])).d;
      await preparo(c, () => c.query(def.replace("\nBEGIN\n", "\nBEGIN -- outra frente\n")));
      const e = await tenta(c, BXE_ARQ.down);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toMatch(/bxe700_down/);
      expect(await md5De(c, SIG_BXE_SALVAR)).toBe(BXE_DEPOIS[SIG_BXE_SALVAR]);
    });
  });

  it("ACL das 5 NOVAS: só `explosao_baixa_divergencias` é executável por authenticated; as outras só pelo serviço; ninguém é PUBLIC/anon", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      for (const sig of NOVAS) {
        expect(await priv(c, "anon", sig), `${sig} anon`).toBe(false);
        expect(await priv(c, "service_role", sig), `${sig} service_role`).toBe(true);
        expect(await priv(c, "authenticated", sig), `${sig} authenticated`).toBe(sig === SIG_LISTA);
        const publico = (await um<{ n: string }>(c, `select count(*)::text n from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x where p.oid = to_regprocedure($1) and x.grantee = 0`, [sig])).n;
        expect(Number(publico), `${sig} PUBLIC`).toBe(0);
      }
      // a RPC de leitura é só leitura (STABLE) e DEFINER; a de registro é DEFINER (escreve a Auditoria); as outras são INVOKER
      const v = (await c.query(`select proname, provolatile, prosecdef from pg_proc where pronamespace = 'public'::regnamespace and proname = any($1::text[]) order by proname`,
        [["_explosao_baixa_foto", "_explosao_baixa_conta", "_explosao_baixa_divergencia", "explosao_baixa_divergencias", "_explosao_baixa_registrar"]])).rows;
      const por = Object.fromEntries(v.map((r: any) => [r.proname, r]));
      for (const n of ["_explosao_baixa_foto", "_explosao_baixa_conta", "_explosao_baixa_divergencia", "explosao_baixa_divergencias"]) expect(por[n].provolatile, n).toBe("s");
      expect(por.explosao_baixa_divergencias.prosecdef).toBe(true);
      expect(por._explosao_baixa_registrar.prosecdef).toBe(true);
      // nenhuma das 5 NOVAS cita os helpers da 420000 (prosrc inteiro)
      const cita = (await um<{ n: string }>(c, `select count(*)::text n from pg_proc where oid = any(array[${NOVAS.map((s) => `to_regprocedure('${s}')`).join(",")}]) and prosrc ~ '_explosao_(semente_vazia|exige_conferencia|foto)'`)).n;
      expect(Number(cita)).toBe(0);
    });
  });
});

// ======================================================================================================================================
// 2b · RODADA 1 · M-5: o `_down_drop` da 700000 (apaga as 5 NOVAS) e a remoção total da Auditoria
// ======================================================================================================================================
describe.skipIf(!RODA)("700000 · rodada 1 — `_down_drop` (M-5): apaga as 5 funções NOVAS depois do `_down`", () => {
  const existem = async (c: Client) => {
    const r: boolean[] = [];
    for (const s of NOVAS) r.push((await md5De(c, s)) !== null); // uma consulta por vez no mesmo cliente
    return r;
  };

  it("recusa com a 700000 VIVA (`bxe700x_viva`) e nada some; depois do `_down` apaga as 5 NOVAS e SÓ elas; repetido é no-op; a ida volta a subir", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      const e = await tenta(c, BXE_ARQ.drop);
      expect(e?.code).toBe("P0001");
      expect(e?.message).toMatch(/^bxe700x_viva:/);
      expect(await existem(c), "nada foi apagado").toEqual([true, true, true, true, true]);
      for (const sig of CINCO) expect(await md5De(c, sig), `${sig} segue no DEPOIS`).toBe(BXE_DEPOIS[sig]);

      await voltaBxeSePreciso(c);
      expect(await existem(c), "o `_down` deixa as 5 NOVAS (inertes)").toEqual([true, true, true, true, true]);
      expect(await tenta(c, BXE_ARQ.drop)).toBeNull();
      expect(await existem(c), "o `_down_drop` apaga as 5").toEqual([false, false, false, false, false]);
      for (const sig of CINCO) expect(await md5De(c, sig), `${sig} fica no ANTES (o drop não mexe nas 5 trocadas)`).toBe(BXE_ANTES[sig]);
      expect(await tenta(c, BXE_ARQ.drop), "2ª vez = no-op").toBeNull();

      await aplicarArquivo(c, BXE_ARQ.mig); // a ida sobe de novo, do zero
      await zeraTravas(c);
      expect(await bxeViva(c)).toBe(true);
    });
  });

  it("recusa quem CITA as novas (`bxe700x_em_uso`, varre o texto — comentário inclusive) e texto de outra frente numa delas (`bxe700x_texto`); nada muda em nenhum dos 2 casos", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await voltaBxeSePreciso(c);
      await preparo(c, () => c.query(`create function public.zz_bxe_cita() returns int language sql as $$ select 1 /* usa _explosao_baixa_conta( */ $$`));
      const e1 = await tenta(c, BXE_ARQ.drop);
      expect(e1?.code).toBe("P0001");
      expect(e1?.message).toMatch(/^bxe700x_em_uso: 1 funcao/);
      expect(await existem(c)).toEqual([true, true, true, true, true]);
      await preparo(c, () => c.query(`drop function public.zz_bxe_cita()`));

      const def = (await um<{ d: string }>(c, `select pg_get_functiondef(to_regprocedure($1)) d`, [SIG_FOTO])).d;
      await preparo(c, () => c.query(def.replace("\nAS $function$\n", "\nAS $function$\n  -- outra frente\n")));
      expect(await md5De(c, SIG_FOTO)).not.toBe(BXE_NOVAS[SIG_FOTO]);
      const e2 = await tenta(c, BXE_ARQ.drop);
      expect(e2?.code).toBe("P0001");
      expect(e2?.message).toMatch(/^bxe700x_texto:/);
      expect(await existem(c)).toEqual([true, true, true, true, true]);
    });
  });

  it("a remoção TOTAL da Auditoria: com as 5 NOVAS vivas (mesmo depois do `_down`) o `_down_drop` da 610000 recusa (`audg610x_em_uso`); depois do `_down_drop` da 700000 NÃO recusa por causa da baixa", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await voltaBxeSePreciso(c); // 700000_down
      // com o gancho AUDG_TXN os blocos seguintes (passagem do passado, leitura...) citam as funções da 610000 e travariam este teste por outro motivo: saem primeiro (só estas 2 linhas mudam com o gancho)
      await desfazAudgDepoisDe(c, "620000");
      const a650 = AUDG_ARQUIVOS["650000"];
      if (existsSync(ROOT + a650.down) && (await md5De(c, "public.auditoria_listar(jsonb,jsonb,integer)")) !== null) {
        await aplicarArquivo(c, a650.down);
        await zeraTravas(c);
      }
      await aplicarArquivo(c, AUDG_ARQUIVOS["620000"].down); // 620000_down
      await zeraTravas(c);
      await c.query("SELECT set_config('app.confirmo_apagar_auditoria_base', 'sim', false)");
      try {
        const e = await tenta(c, AUDG_ARQUIVOS["610000"].drop!);
        expect(e?.code).toBe("P0001");
        expect(e?.message, "só a `_explosao_baixa_registrar` (inerte) cita `_audit_acao`").toMatch(/^audg610x_em_uso: 1 funcao/);
        expect(await tenta(c, BXE_ARQ.drop)).toBeNull(); // 700000_down_drop
        expect(await tenta(c, AUDG_ARQUIVOS["610000"].drop!), "610000_down_drop deixa de recusar por causa da baixa").toBeNull();
        expect(await md5De(c, "public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)"), "a base da Auditoria saiu").toBeNull();
      } finally {
        await c.query("SELECT set_config('app.confirmo_apagar_auditoria_base', '', false)");
      }
    });
  });
});

// ======================================================================================================================================
// 3 · O DETECTOR (D7): a conta por cor contra a consulta do Passo 0
// ======================================================================================================================================
/** A consulta 1 do Passo 0 (.superpowers/sdd/2026-12-18-deploy-b/t0-baixa-consulta-passo0.sql), sem os joins de loja/produto: o ORÁCULO do detector (copiada aqui para o teste não depender de pasta fora do git).
 *  Limite do "diferente" = 1 centavo, o mesmo da tela (`lerBaixaDivergencias`): |round(diferença, 2)| >= 0,01 — a diferença é arredondada UMA vez, sobre a conta crua (nunca `> 0,001` nem `<> 0`). */
const ORACULO = `
WITH env AS (
  SELECT c.id AS cad_id, ctv.variante_tecido_id, sum(ctv.metragem_enviada) AS enviada
    FROM public.cad c JOIN public.cad_tecidos ct ON ct.cad_id = c.id JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
   WHERE c.enviado_corte AND ctv.variante_tecido_id IS NOT NULL AND COALESCE(ctv.metragem_enviada, 0) > 0
   GROUP BY c.id, ctv.variante_tecido_id
), bx AS (
  SELECT b.cad_id, b.variante_tecido_id, sum(b.quantidade) AS baixada
    FROM public.estoque_tecido_baixas b JOIN public.cad c ON c.id = b.cad_id AND c.enviado_corte GROUP BY b.cad_id, b.variante_tecido_id
), fl AS (
  SELECT c.id AS cad_id, ctv.variante_tecido_id, sum((d ->> 'deficit')::numeric) AS falta
    FROM public.cad c
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.deficit_corte) = 'array' THEN c.deficit_corte ELSE '[]'::jsonb END) AS d
    JOIN public.cad_tecidos ct ON ct.cad_id = c.id AND ct.tipo = d ->> 'tipo' AND ct.numero = (d ->> 'numero')::int
    JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id AND ctv.ordem = (d ->> 'ordem')::int
   WHERE c.enviado_corte AND jsonb_typeof(d) = 'object'
     AND COALESCE(d ->> 'deficit', '') ~ '^\\s*[0-9]+(\\.[0-9]+)?\\s*$'
     AND COALESCE(d ->> 'numero', '') ~ '^[0-9]+$' AND COALESCE(d ->> 'ordem', '') ~ '^[0-9]+$'
     AND ctv.variante_tecido_id IS NOT NULL
   GROUP BY c.id, ctv.variante_tecido_id
), conta AS (
  SELECT coalesce(e.cad_id, b.cad_id, f.cad_id) AS cad_id,
         coalesce(e.variante_tecido_id, b.variante_tecido_id, f.variante_tecido_id) AS variante_tecido_id,
         coalesce(e.enviada, 0) AS enviada, coalesce(b.baixada, 0) AS baixada, coalesce(f.falta, 0) AS falta
    FROM env e
    FULL JOIN bx b ON b.cad_id = e.cad_id AND b.variante_tecido_id = e.variante_tecido_id
    FULL JOIN fl f ON f.cad_id = coalesce(e.cad_id, b.cad_id) AND f.variante_tecido_id = coalesce(e.variante_tecido_id, b.variante_tecido_id)
)
SELECT c.tenant_id, c.id AS cad_id, c.modelo_id, k.variante_tecido_id, coalesce(nullif(concat_ws(' - ', nullif(btrim(vt.nome_variante), ''), cr.nome, ap.nome), ''), 'Sem cor') AS variante,
       k.enviada::float8 AS enviada, k.baixada::float8 AS baixada, k.falta::float8 AS falta, round(k.enviada - (k.baixada + k.falta), 2)::float8 AS diferenca
  FROM conta k JOIN public.cad c ON c.id = k.cad_id LEFT JOIN public.variantes_tecido vt ON vt.id = k.variante_tecido_id
  LEFT JOIN public.cores cr ON cr.id = vt.cor_id LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id
 WHERE abs(round(k.enviada - (k.baixada + k.falta), 2)) >= 0.01
 ORDER BY c.id, variante, k.variante_tecido_id`;

const FN_TODAS = `
SELECT (e.v ->> 'cad_id')::uuid AS cad_id, (e.v ->> 'variante_tecido_id')::uuid AS variante_tecido_id, e.v ->> 'variante' AS variante,
       (e.v ->> 'enviada')::float8 AS enviada, (e.v ->> 'baixada')::float8 AS baixada, (e.v ->> 'falta')::float8 AS falta, (e.v ->> 'diferenca')::float8 AS diferenca
  FROM jsonb_array_elements(public._explosao_baixa_conta((SELECT array_agg(k.id) FROM public.cad k WHERE k.enviado_corte))) AS e(v)
 WHERE abs((e.v ->> 'diferenca')::numeric) >= 0.01
 ORDER BY 1, 3, 2`;

const arredonda = (x: number) => Math.round(x * 10000) / 10000;
const chaveLinha = (r: any) => `${r.cad_id}|${r.variante_tecido_id}`;
const norm = (r: any) => ({ k: chaveLinha(r), variante: r.variante, enviada: arredonda(r.enviada), baixada: arredonda(r.baixada), falta: arredonda(r.falta), diferenca: arredonda(r.diferenca) });

describe.skipIf(!RODA)("700000 — o detector contra a consulta do Passo 0 (dados da cópia local, só leitura)", () => {
  it("`_explosao_baixa_conta` dá o MESMO resultado da consulta do Passo 0: as mesmas cores divergentes, com enviada/baixada/falta/diferença iguais", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      const o = (await c.query(ORACULO)).rows.map(norm).sort((a, b) => a.k.localeCompare(b.k));
      const f = (await c.query(FN_TODAS)).rows.map(norm).sort((a, b) => a.k.localeCompare(b.k));
      expect(f).toEqual(o);
      const produtos = new Set(o.map((x) => x.k.split("|")[0])).size;
      const liquido = arredonda(o.reduce((s, x) => s + x.diferenca, 0));
      console.log(`[bxe] Passo 0 × função: ${produtos} produto(s), ${o.length} cor(es), ${liquido} m líquidos (todas as lojas da cópia)`);
    });
  });

  it("a RPC `explosao_baixa_divergencias()` (Loja Teste) = a consulta do Passo 0 filtrada pela loja: mesmos produtos, mesmas cores, mesmo líquido", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await usuarios(c);
      const lista = ok(await chama(c, `select public.explosao_baixa_divergencias() r`))[0].r as any[];
      const o = (await c.query(ORACULO)).rows.filter((r: any) => r.tenant_id === T);
      const porCad = new Map<string, any[]>();
      for (const r of o) porCad.set(r.cad_id, [...(porCad.get(r.cad_id) ?? []), r]);
      expect(lista.map((x) => x.cad_id).sort()).toEqual([...porCad.keys()].sort());
      for (const p of lista) {
        expect(Object.keys(p).sort()).toEqual(["cad_id", "cores", "modelo_id"]);
        const esperado = porCad.get(p.cad_id)!.map((r) => ({ variante: r.variante, enviada: arredonda(r.enviada), baixada: arredonda(r.baixada), falta: arredonda(r.falta), diferenca: arredonda(r.diferenca) }));
        const tem = p.cores.map((x: any) => ({ variante: x.variante, enviada: arredonda(Number(x.enviada)), baixada: arredonda(Number(x.baixada)), falta: arredonda(Number(x.falta)), diferenca: arredonda(Number(x.diferenca)) }));
        const ord = (a: any, b: any) => (a.variante + a.diferenca).localeCompare(b.variante + b.diferenca);
        expect(tem.sort(ord)).toEqual(esperado.sort(ord));
        for (const x of p.cores) expect(Object.keys(x).sort()).toEqual(["baixada", "diferenca", "enviada", "falta", "variante", "variante_tecido_id"]);
      }
      const nCores = lista.reduce((s, p) => s + p.cores.length, 0);
      const liquido = arredonda(lista.flatMap((p) => p.cores).reduce((s, x) => s + Number(x.diferenca), 0));
      expect(nCores).toBe(o.length);
      console.log(`[bxe] RPC (Loja Teste): ${lista.length} produto(s), ${nCores} cor(es), ${liquido} m líquidos`);
    });
  });
});

describe.skipIf(!RODA)("700000 — o detector com dados montados (a conta por cor)", () => {
  const cadDe = (p: Prod) => p.cad;
  const divergencia = async (c: Client, p: Prod) => (await um<{ d: any }>(c, `select public._explosao_baixa_divergencia($1::uuid) d`, [cadDe(p)])).d;
  const g = (extra: Partial<typeof G_TEC> = {}) => ({ ...G_TEC, ...extra });

  it("produto que fecha (baixa = enviada): nenhuma cor divergente; a conta traz as 2 cores com diferença 0", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await usuarios(c);
      const p = await enviadoDeVerdade(c, g());
      const cores = await conta(c, p.cad);
      expect(cores).toHaveLength(2);
      for (const x of cores) expect(Number(x.diferenca)).toBe(0);
      expect(await divergencia(c, p)).toEqual({ cad_id: p.cad, modelo_id: p.modelo, cores: [] });
    });
  });

  it("falta (estoque curto) fecha a conta: baixa 60 + falta 40 = enviada 100; a falta é juntada por (tipo, numero, ordem), NÃO pelo nome em `variante` do déficit", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await usuarios(c);
      const p = await enviadoDeVerdade(c, g({ tecido: [{ chave: "v1", metragem: 100, folhas: 10 }] }), { estoque: { v1: 60 } });
      const d = (await um<{ d: any }>(c, `select deficit_corte d from public.cad where id = $1`, [p.cad])).d;
      expect(Number(d[0].deficit), "o déficit da cor está gravado").toBe(40);
      expect((await divergencia(c, p)).cores).toEqual([]);
      // trocar o nome em `variante` por outro texto (ou pelo uuid) não muda a conta
      for (const txt of ["qualquer coisa", p.v.v1.variante]) {
        await preparo(c, () => c.query(`update public.cad set deficit_corte = jsonb_set(deficit_corte, '{0,variante}', to_jsonb($2::text)) where id = $1`, [p.cad, txt]));
        const x = (await conta(c, p.cad))[0];
        expect(Number(x.falta)).toBe(40);
        expect(Number(x.diferenca)).toBe(0);
      }
    });
  });

  it("metragem mexida por fora (a Sheet antiga): a cor aparece com a diferença; o limite é 1 centavo (0,004 não lista; 0,005 lista, para os dois lados)", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await usuarios(c);
      const p = await enviadoDeVerdade(c, g());
      await preparo(c, () => c.query(`update public.cad_tecido_variantes set metragem_enviada = 120 where id = $1`, [p.v.v1.ctv]));
      const d = await divergencia(c, p);
      expect(d.cores).toHaveLength(1);
      expect(d.cores[0]).toEqual({ variante_tecido_id: p.v.v1.variante, variante: p.v.v1.nome, enviada: 120, baixada: 100, falta: 0, diferenca: 20 });
      // volta a metragem e mexe no livro (o ledger não tem escala fixa: dá para chegar em meio centavo)
      await preparo(c, () => c.query(`update public.cad_tecido_variantes set metragem_enviada = 100 where id = $1`, [p.v.v1.ctv]));
      const livro = (delta: number) => preparo(c, () => c.query(`update public.estoque_tecido_baixas set quantidade = quantidade + $3::numeric where cad_id = $1 and variante_tecido_id = $2`, [p.cad, p.v.v1.variante, delta]));
      const dif = async () => Number((await conta(c, p.cad)).find((x) => x.variante_tecido_id === p.v.v1.variante).diferenca);
      await livro(-0.004); // enviada 100, baixada 99,996: diferença crua 0,004 → 0,00
      expect((await divergencia(c, p)).cores, "0,004 está abaixo de 1 centavo").toEqual([]);
      expect(await dif()).toBe(0);
      await livro(-0.001); // baixada 99,995: diferença crua 0,005 → sobe para 0,01
      const d2 = await divergencia(c, p);
      expect(d2.cores, "0,005 já é 1 centavo (meio centavo sobe)").toHaveLength(1);
      expect(d2.cores[0].diferenca).toBe(0.01);
      await livro(0.01); // baixada 100,005: diferença crua −0,005 → −0,01 (afasta do zero, como a tela)
      const d3 = await divergencia(c, p);
      expect(d3.cores).toHaveLength(1);
      expect(d3.cores[0].diferenca).toBe(-0.01);
      await livro(-0.001); // baixada 100,004: −0,004 → 0,00: some
      expect((await divergencia(c, p)).cores).toEqual([]);
    });
  });

  it("a falta entra na conta com o MESMO limite: `deficit` de 0,004 não lista, de 0,005 lista", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await usuarios(c);
      const p = await enviadoDeVerdade(c, g({ tecido: [{ chave: "v1", metragem: 100, folhas: 10 }] }), { estoque: { v1: 60 } });
      // estoque 60: baixa 60 + falta 40 = 100. Tirar 39,996 da falta deixa a diferença crua em 0,004 (some); 39,995 deixa 0,005 (lista)
      const falta = (v: string) => preparo(c, () => c.query(`update public.cad set deficit_corte = jsonb_set(deficit_corte, '{0,deficit}', to_jsonb($2::numeric)) where id = $1`, [p.cad, v]));
      await falta("39.996");
      expect((await divergencia(c, p)).cores).toEqual([]);
      await falta("39.995");
      const d = await divergencia(c, p);
      expect(d.cores).toHaveLength(1);
      expect(d.cores[0].diferenca).toBe(0.01);
    });
  });

  it("cor que só existe no livro (saiu do CAD): entra com enviada 0 e a diferença negativa", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await usuarios(c);
      const p = await enviadoDeVerdade(c, g());
      await preparo(c, () => c.query(`delete from public.cad_tecido_variantes where id = $1`, [p.v.v2.ctv]));
      const d = await divergencia(c, p);
      expect(d.cores).toEqual([{ variante_tecido_id: p.v.v2.variante, variante: p.v.v2.nome, enviada: 0, baixada: 50, falta: 0, diferenca: -50 }]);
    });
  });

  it("produto NÃO enviado: sem cores na conta e na divergência; produto que não existe: null", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await usuarios(c);
      const p = await montaProduto(c, g(), { enviado: false });
      expect(await conta(c, p.cad)).toEqual([]);
      expect(await divergencia(c, p)).toEqual({ cad_id: p.cad, modelo_id: p.modelo, cores: [] });
      expect((await um<{ d: any }>(c, `select public._explosao_baixa_divergencia('00000000-0000-4000-8000-00000000f00d'::uuid) d`)).d).toBeNull();
    });
  });

  it("a RPC da loja lista só produtos DA LOJA do usuário e só os que divergem (um produto de outra loja divergente NÃO aparece)", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await usuarios(c);
      const bom = await enviadoDeVerdade(c, g());
      const ruim = await enviadoDeVerdade(c, g());
      await preparo(c, () => c.query(`update public.cad_tecido_variantes set metragem_enviada = 130 where id = $1`, [ruim.v.v1.ctv]));
      // um produto divergente de OUTRA loja
      const outro = await preparo(c, async () => {
        const t = (await um<{ id: string }>(c, `select id from public.tenants where id <> $1 order by id limit 1`, [T])).id;
        const m = (await um<{ id: string }>(c, `insert into public.modelos (tenant_id, nome) values ($1, 'ITEST-BXE outra loja') returning id`, [t])).id;
        const k = (await um<{ id: string }>(c, `insert into public.cad (tenant_id, modelo_id, enviado_corte, status_corte) values ($1, $2, true, 'enviado') returning id`, [t, m])).id;
        const a = (await um<{ id: string }>(c, `insert into public.artigos (tenant_id, nome, unidade_medida) values ($1, 'BXE outra', 'metro') returning id`, [t])).id;
        const v = (await um<{ id: string }>(c, `insert into public.variantes_tecido (tenant_id, artigo_id, nome_variante) values ($1, $2, 'BXE-outra') returning id`, [t, a])).id;
        const ct = (await um<{ id: string }>(c, `insert into public.cad_tecidos (cad_id, artigo_id, numero, tipo) values ($1, $2, 1, 'tecido') returning id`, [k, a])).id;
        await c.query(`insert into public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, metragem_enviada) values ($1, $2, 1, 500)`, [ct, v]);
        return k;
      });
      const lista = ok(await chama(c, `select public.explosao_baixa_divergencias() r`))[0].r as any[];
      const ids = lista.map((x) => x.cad_id);
      expect(ids).toContain(ruim.cad);
      expect(ids).not.toContain(bom.cad);
      expect(ids).not.toContain(outro);
      const meu = lista.find((x) => x.cad_id === ruim.cad);
      expect(meu.cores).toEqual([{ variante_tecido_id: ruim.v.v1.variante, variante: ruim.v.v1.nome, enviada: 130, baixada: 100, falta: 0, diferenca: 30 }]);
      expect(ids, "ordenada por produto").toEqual([...ids].sort());
    });
  });

  it("portões da RPC de leitura: sem login 42501; módulo Criação ou Entrada e Saída desligado 42501; sem VER a Explosão 42501; só VER (não editar) lê", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await usuarios(c);
      await comoQuem(c, null);
      expect(falha(await chama(c, `select public.explosao_baixa_divergencias() r`)).code).toBe("42501");
      await comoQuem(c, U_LEITOR);
      ok(await chama(c, `select public.explosao_baixa_divergencias() r`)); // só ver já basta (leitura)
      await preparo(c, () => c.query(`update public.user_permissions set pode_ver = false where user_id = $1`, [U_LEITOR]));
      expect(falha(await chama(c, `select public.explosao_baixa_divergencias() r`)).code).toBe("42501");
      await preparo(c, () => c.query(`update public.user_permissions set pode_ver = true where user_id = $1`, [U_LEITOR]));
      await preparo(c, () => c.query(`update public.tenant_config set modules = modules || jsonb_build_object('entrada_saida', false) where tenant_id = $1`, [T]));
      expect(falha(await chama(c, `select public.explosao_baixa_divergencias() r`)).code).toBe("42501");
      await preparo(c, () => c.query(`update public.tenant_config set modules = modules || jsonb_build_object('entrada_saida', true, 'criacao', false) where tenant_id = $1`, [T]));
      expect(falha(await chama(c, `select public.explosao_baixa_divergencias() r`)).code).toBe("42501");
    });
  });

  it("as auxiliares NÃO são chamáveis pelo usuário (`authenticated`): permissão negada", async () => {
    await withTx(async (c) => {
      await aplicaBxe(c);
      await usuarios(c);
      const p = await enviadoDeVerdade(c, g());
      for (const sql of [
        `select public._explosao_baixa_foto($1::uuid)`,
        `select public._explosao_baixa_conta(array[$1::uuid])`,
        `select public._explosao_baixa_divergencia($1::uuid)`,
        `select public._explosao_baixa_registrar($1::uuid, false, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb)`,
      ]) {
        const f = falha(await chama(c, sql, [p.cad]));
        expect(f.code, sql).toBe("42501");
      }
    });
  });
});
