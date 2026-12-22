// MURAL (Parte 2, Tarefa 11) — CORRIDA REAL (2 ou 3 conexoes, COMMIT de verdade) de `mural_salvar_referencias`. Mesmo molde do mural-vagas-corrida.test.ts: cada caso prova QUEM ESPERA QUEM e com que erro
// termina; a ordem decide pelas travas (colecao e subcolecao FOR KEY SHARE, fila do escopo `mural_referencias:`, a linha do arranjo FOR UPDATE, fila dos caminhos `mural_referencias_caminhos:`) e nada disso
// aparece num teste de uma conexao so.
//
//   a) 1a gravacao x 1a gravacao do MESMO escopo (as duas com rev_base 0): A grava (sem COMMIT); B ESPERA a fila do escopo; A da COMMIT; B recebe P0409 conflito_versao: mural_referencias;
//                                   existe 1 arranjo so, rev 1, com a foto de A; a foto de B nao existe; 1 registro na Auditoria.
//   b) 2a gravacao x 2a gravacao (as duas com rev_base 1): idem, agora sobre a linha existente; o arranjo termina em rev 2 com a ordem de A.
//   c) o MESMO caminho em 2 escopos da colecao (colecao inteira x subcolecao A): A adiciona (sem COMMIT); B passa pela fila do SEU escopo e ESPERA a fila dos caminhos; A da COMMIT;
//                                   B recebe P0001 mural_path_invalido; a foto existe 1 vez so (no escopo de A) e o escopo de B nao ganhou arranjo.
//   d) escopos diferentes NAO esperam: sem adicionar (colecao inteira x subcolecao) e adicionando em colecoes DIFERENTES; nada trava e as duas gravacoes valem (2 arranjos).
//   e) gravar x apagar a colecao, nos dois sentidos: quem apaga ESPERA o gravar (KEY SHARE) e leva o arranjo e as fotos pela cascata; e, se a colecao some primeiro, o gravar ESPERA e recebe
//                                   P0001 mural_referencia_invalida: colecao.
//   Em NENHUM caso pode haver 40P01 (deadlock).
//
// ⚠️ ESTE TESTE EXIGE A MIGRATION 20261231950000_mural_adesivos_referencias APLICADA DE VERDADE NA COPIA LOCAL (quem aplica e o coordenador, fora do teste, depois da revisao: o teste NUNCA aplica migration). Sem isso ele PULA
// SOZINHO, com o aviso `[mural-referencias-corrida] PULADO: ...` no console, e nao cria nada. So roda em 127.0.0.1:54422. Com `MURAL_TXN=1` (migration so dentro da txn de cada teste) as outras conexoes nao a enxergam e ele pula tambem.
// Os dados sao COMMITADOS na Loja Teste com a marca `MCORRIDA <codigo>` e apagados no `afterAll`, mesmo que um caso falhe (`Cena950.limpa`); a Loja Teste so e mexida se faltar o modulo Criacao, e volta ao que era.
// O ENSAIO da cena e da limpeza (as RPCs + os passos de DELETE) roda SEMPRE, dentro de uma txn revertida com a migration aplicada na txn: prova que o SQL da cena vale, sem commitar nada.
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx } from "./db";
import { conecta, entra, dispara, esperaBloqueio, pidDe, type Res } from "./lacrado-corrida-helpers";
import { aplicaMural, chama, sucesso } from "./mural-helpers";
import { T, SQL, refArgs, avaliaBanco950, Cena950, limpaNoEnsaio, sleep } from "./mural-950-corrida-helpers";

// ───────────────────────────────────────────── ENSAIO (sempre roda; txn revertida) ─────────────────────────────────────────────
describe.skipIf(!(hasDb && ehBancoLocal()))("Mural referencias - corrida: ensaio da cena e da limpeza (txn revertida, nada commitado)", () => {
  it("a cena vale para a RPC (adicionar, reordenar, esconder, remover) e a limpeza apaga TUDO da marca", async () => {
    await withTx(async (c) => {
      await aplicaMural(c, "950000");
      const cena = new Cena950();
      await cena.prepara(c);
      const k = await cena.criaEscopo(c);
      const p1 = cena.caminho(k.colecao, "um");
      const p2 = cena.caminho(k.colecao, "dois");
      const a1 = sucesso<any>(await chama(c, cena.u.ed, SQL.referencias, refArgs(k.colecao, null, { add: [p1, p2], rev: 0 })));
      expect(a1.rev).toBe(1);
      expect(a1.adicionados.map((x: any) => x.path)).toEqual([p1, p2]);
      const a2 = sucesso<any>(await chama(c, cena.u.ed2, SQL.referencias, refArgs(k.colecao, null, { ordem: [p2, p1], rev: 1 })));
      expect(a2.rev).toBe(2);
      const a3 = sucesso<any>(await chama(c, cena.u.ed, SQL.referencias, refArgs(k.colecao, k.subA, { esc: [`${T}/mural/${k.colecao}/legado.jpg`], rev: 0 })));
      expect(a3.rev).toBe(1);
      const a4 = sucesso<any>(await chama(c, cena.u.ed, SQL.referencias, refArgs(k.colecao, null, { rem: [a1.adicionados[0].id], rev: 2 })));
      expect(a4.removidos).toEqual([p1]);
      // a limpeza (um savepoint por passo: o erro de um nao aborta a txn) deixa NADA da marca
      await limpaNoEnsaio(c, cena);
    });
  });
});

// ───────────────────────────────────────────── CORRIDA REAL (so com a migration aplicada na copia) ─────────────────────────────────────────────
const banco = await avaliaBanco950();
if (!banco.ok) console.warn(`[mural-referencias-corrida] PULADO: ${banco.motivo}`);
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

descreve(`Mural referencias - corrida REAL (2 conexoes + 1 de apoio, COMMIT de verdade; migration aplicada na copia)${banco.ok ? "" : ` - PULADO: ${banco.motivo}`}`, () => {
  const cena = new Cena950();
  let dono: Client; // SEM JWT (como o psql): prepara, le o resultado e observa quem esta esperando
  let apoio: Client; // SEM JWT: apaga colecao/subcolecao (o que a tela de Poder de Venda faz) e fica esperando
  let A: Client; // o editor `ed` (usuario comum, papel authenticated)
  let B: Client; // o editor `ed2`

  beforeAll(async () => {
    dono = await conecta();
    await cena.prepara(dono);
    apoio = await conecta();
    A = await conecta();
    B = await conecta();
    for (const c of [A, B, apoio]) await c.query("SET lock_timeout = '20s'"); // rede de seguranca: um caso que travar nao pendura a rodada
    await entra(A, cena.u.ed);
    await entra(B, cena.u.ed2);
  }, 60000);

  afterEach(async () => {
    for (const c of [A, B, apoio]) await c?.query("ROLLBACK").catch(() => {});
  });

  afterAll(async () => {
    for (const c of [A, B, apoio]) await c?.query("ROLLBACK").catch(() => {});
    try {
      if (dono) await cena.limpa(dono);
    } finally {
      for (const c of [A, B, apoio, dono]) await c?.end().catch(() => {});
    }
  }, 120000);

  const arranjos = async (colecao: string): Promise<any[]> =>
    (await dono.query(`SELECT id, subcolecao_id, ordem, escondidas, rev FROM public.mural_referencias_arranjo WHERE colecao_id = $1 ORDER BY subcolecao_id NULLS FIRST`, [colecao])).rows;
  const fotos = async (colecao: string): Promise<any[]> => (await dono.query(`SELECT id, path, subcolecao_id FROM public.mural_referencias WHERE colecao_id = $1 ORDER BY path`, [colecao])).rows;
  const auditorias = async (arranjoId: string): Promise<number> =>
    (await dono.query(`SELECT count(*)::int AS n FROM public.audit_log WHERE tenant_id = $1 AND registro_id = $2 AND descricao = 'Fotos de referencia do Mural reorganizadas'`, [T, arranjoId])).rows[0].n;

  it("a) 1a gravacao x 1a gravacao do MESMO escopo: a 2a ESPERA a fila e recebe P0409; 1 arranjo so (rev 1), com a foto de A", async () => {
    const k = await cena.criaEscopo(dono);
    const pa = cena.caminho(k.colecao, "de-a");
    const pb = cena.caminho(k.colecao, "de-b");
    await A.query("BEGIN");
    const rA = sucessoDe(await dispara(A, SQL.referencias, refArgs(k.colecao, null, { add: [pa], rev: 0 }))); // A grava e segura a fila (sem COMMIT)
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.referencias, refArgs(k.colecao, null, { add: [pb], rev: 0 }));
    expect(await esperaBloqueio(dono, pidB), "a 2a gravacao do mesmo escopo tem de ESPERAR a 1a").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }).toEqual({ code: "P0409", msg: "conflito_versao: mural_referencias" });
    await B.query("ROLLBACK");
    expect(rA.rev).toBe(1);
    const arr = await arranjos(k.colecao);
    expect(arr).toHaveLength(1);
    expect(arr[0]).toMatchObject({ subcolecao_id: null, rev: 1, ordem: [pa] });
    expect((await fotos(k.colecao)).map((f) => f.path)).toEqual([pa]);
    expect(await auditorias(arr[0].id)).toBe(1);
  });

  it("b) 2a gravacao x 2a gravacao (as duas com rev_base 1): a 2a ESPERA e recebe P0409; o arranjo termina em rev 2 com a ordem de A", async () => {
    const k = await cena.criaEscopo(dono);
    const p1 = cena.caminho(k.colecao, "um");
    const p2 = cena.caminho(k.colecao, "dois");
    const ini = sucessoDe(await dispara(A, SQL.referencias, refArgs(k.colecao, null, { add: [p1, p2], rev: 0 }))); // autocommit: rev 1
    expect(ini.rev).toBe(1);
    await A.query("BEGIN");
    const rA = sucessoDe(await dispara(A, SQL.referencias, refArgs(k.colecao, null, { ordem: [p2, p1], rev: 1 })));
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.referencias, refArgs(k.colecao, null, { ordem: [p1], esc: [p2], rev: 1 }));
    expect(await esperaBloqueio(dono, pidB), "a 2a gravacao tem de ESPERAR a 1a").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }).toEqual({ code: "P0409", msg: "conflito_versao: mural_referencias" });
    await B.query("ROLLBACK");
    expect(rA.rev).toBe(2);
    const arr = await arranjos(k.colecao);
    expect(arr).toHaveLength(1);
    expect(arr[0]).toMatchObject({ rev: 2, ordem: [p2, p1], escondidas: [] });
  });

  it("c) o MESMO caminho em 2 escopos da colecao: o 2o ESPERA a fila dos caminhos e recebe mural_path_invalido; a foto existe 1 vez so", async () => {
    const k = await cena.criaEscopo(dono);
    const p = cena.caminho(k.colecao, "repetida");
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.referencias, refArgs(k.colecao, null, { add: [p], rev: 0 }))); // colecao inteira
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.referencias, refArgs(k.colecao, k.subA, { add: [p], rev: 0 })); // subcolecao A: a fila do escopo e OUTRA, a dos caminhos e a mesma
    expect(await esperaBloqueio(dono, pidB), "adicionar o mesmo caminho em outro escopo da colecao tem de ESPERAR").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }).toEqual({ code: "P0001", msg: "mural_path_invalido" });
    await B.query("ROLLBACK");
    const f = await fotos(k.colecao);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ path: p, subcolecao_id: null });
    const arr = await arranjos(k.colecao);
    expect(arr.map((x) => x.subcolecao_id)).toEqual([null]); // o escopo de B nao ganhou arranjo
  });

  it("d) escopos diferentes NAO esperam: sem adicionar (colecao x subcolecao) e adicionando em colecoes diferentes; as duas gravacoes valem", async () => {
    const k = await cena.criaEscopo(dono);
    const k2 = await cena.criaEscopo(dono);
    const espera = async (p: Promise<Res>): Promise<Res> => {
      const r = await Promise.race([p, sleep(6000).then(() => "TRAVOU" as const)]);
      if (r === "TRAVOU") throw new Error("a gravacao ficou esperando uma que nao devia esperar");
      return r;
    };
    // sem adicionar: a colecao inteira e a subcolecao A tem filas e linhas proprias
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.referencias, refArgs(k.colecao, null, { esc: [`${T}/mural/${k.colecao}/legado-1.jpg`], rev: 0 })));
    await B.query("BEGIN");
    const rB = await espera(dispara(B, SQL.referencias, refArgs(k.colecao, k.subA, { esc: [`${T}/mural/${k.colecao}/legado-2.jpg`], rev: 0 })));
    semDeadlock(rB);
    expect(sucessoDe(rB).rev).toBe(1);
    await B.query("COMMIT");
    await A.query("COMMIT");
    expect((await arranjos(k.colecao)).map((x) => x.subcolecao_id)).toEqual([null, k.subA]);
    // adicionando em colecoes DIFERENTES: a fila dos caminhos e por colecao
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.referencias, refArgs(k.colecao, k.subB, { add: [cena.caminho(k.colecao, "x")], rev: 0 })));
    await B.query("BEGIN");
    const rB2 = await espera(dispara(B, SQL.referencias, refArgs(k2.colecao, null, { add: [cena.caminho(k2.colecao, "y")], rev: 0 })));
    semDeadlock(rB2);
    expect(sucessoDe(rB2).rev).toBe(1);
    await B.query("COMMIT");
    await A.query("COMMIT");
    expect((await fotos(k.colecao)).map((f) => f.path)).toEqual([cena.caminho(k.colecao, "x")]);
    expect((await fotos(k2.colecao)).map((f) => f.path)).toEqual([cena.caminho(k2.colecao, "y")]);
  });

  it("e) gravar x apagar a colecao: quem apaga ESPERA o gravar e leva o arranjo e as fotos; se a colecao some primeiro, o gravar ESPERA e recebe mural_referencia_invalida: colecao", async () => {
    // (1) A grava (sem COMMIT, segura a colecao FOR KEY SHARE); quem apaga a colecao ESPERA; A da COMMIT; a cascata leva tudo
    const k = await cena.criaEscopo(dono);
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.referencias, refArgs(k.colecao, null, { add: [cena.caminho(k.colecao, "f")], rev: 0 })));
    const pidApoio = await pidDe(apoio);
    await apoio.query("BEGIN");
    const pApoio = dispara(apoio, `DELETE FROM public.colecoes WHERE id = $1 RETURNING id`, [k.colecao]);
    expect(await esperaBloqueio(dono, pidApoio), "apagar a colecao tem de ESPERAR o gravar").toBe(true);
    await A.query("COMMIT");
    const rApoio = await pApoio;
    semDeadlock(rApoio);
    expect(rApoio.ok).toBe(true);
    await apoio.query("COMMIT");
    expect(await arranjos(k.colecao)).toHaveLength(0);
    expect(await fotos(k.colecao)).toHaveLength(0);
    // (2) a colecao e apagada (sem COMMIT); B grava e ESPERA; quando o apagar da COMMIT a colecao nao existe mais
    const k2 = await cena.criaEscopo(dono);
    await apoio.query("BEGIN");
    expect((await apoio.query(`DELETE FROM public.colecoes WHERE id = $1 RETURNING id`, [k2.colecao])).rowCount).toBe(1);
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.referencias, refArgs(k2.colecao, null, { add: [cena.caminho(k2.colecao, "g")], rev: 0 }));
    expect(await esperaBloqueio(dono, pidB), "gravar numa colecao que esta sendo apagada tem de ESPERAR").toBe(true);
    await apoio.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }).toEqual({ code: "P0001", msg: "mural_referencia_invalida: colecao" });
    await B.query("ROLLBACK");
    expect(await arranjos(k2.colecao)).toHaveLength(0);
    expect(await fotos(k2.colecao)).toHaveLength(0);
  });
});
