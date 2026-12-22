// MURAL (Parte 2, Tarefa 11) — CORRIDA REAL (2 ou 3 conexoes, COMMIT de verdade) de `mural_salvar_aparencia` e `mural_limpar_aparencia`. Mesmo molde do mural-vagas-corrida.test.ts: cada caso prova QUEM ESPERA QUEM
// e com que erro termina; a ordem decide pelas travas (colecao e subcolecao FOR KEY SHARE, fila do alvo `mural_aparencia:`, a linha do alvo FOR UPDATE) e nada disso aparece num teste de uma conexao so.
//
//   a) 1a gravacao x 1a gravacao do MESMO alvo (as duas com rev_base 0): A grava (sem COMMIT); B ESPERA a fila do alvo; A da COMMIT; B recebe P0409 conflito_versao: mural_aparencia;
//                                   existe 1 linha so, rev 1, com as cores de A; 1 registro na Auditoria.
//   b) 2a gravacao x 2a gravacao (as duas com rev_base 1): idem, sobre a linha existente; termina em rev 2 com o que A gravou.
//   c) gravar x voltar ao padrao (limpar), mesmo alvo: A limpa (sem COMMIT); B grava com o rev que viu e ESPERA; A da COMMIT; B recebe P0409 (a linha sumiu: rev_base 1 contra "sem linha" = conflito); nao sobra linha.
//   d) alvos e escopos diferentes NAO esperam: faixa x painel da subcolecao, e o painel da subcolecao A x o da B; nada trava e as gravacoes valem.
//   e) gravar x apagar a SUBCOLECAO: se ela some primeiro, o gravar ESPERA e recebe P0001 mural_aparencia_invalida: subcolecao; e, se o gravar vem primeiro, quem apaga a colecao ESPERA e a cascata leva a linha.
//   Em NENHUM caso pode haver 40P01 (deadlock).
//
// ⚠️ ESTE TESTE EXIGE A MIGRATION 20261231950000_mural_adesivos_referencias APLICADA DE VERDADE NA COPIA LOCAL (quem aplica e o coordenador, fora do teste, depois da revisao: o teste NUNCA aplica migration). Sem isso ele PULA
// SOZINHO, com o aviso `[mural-aparencia-corrida] PULADO: ...` no console, e nao cria nada. So roda em 127.0.0.1:54422. Com `MURAL_TXN=1` (migration so dentro da txn de cada teste) as outras conexoes nao a enxergam e ele pula tambem.
// Os dados sao COMMITADOS na Loja Teste com a marca `MCORRIDA <codigo>` e apagados no `afterAll`, mesmo que um caso falhe (`Cena950.limpa`); a Loja Teste so e mexida se faltar o modulo Criacao, e volta ao que era.
// O ENSAIO da cena e da limpeza (as RPCs + os passos de DELETE) roda SEMPRE, dentro de uma txn revertida com a migration aplicada na txn: prova que o SQL da cena vale, sem commitar nada.
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx } from "./db";
import { conecta, entra, dispara, esperaBloqueio, pidDe, type Res } from "./lacrado-corrida-helpers";
import { aplicaMural, chama, sucesso } from "./mural-helpers";
import { T, SQL, aparArgs, avaliaBanco950, Cena950, limpaNoEnsaio, sleep } from "./mural-950-corrida-helpers";

const AZUL = { fundo: "#112233", titulo: "#ffffff" };
const ROSA = { fundo: "#aa3366", titulo: "#fff0f5" };

// ───────────────────────────────────────────── ENSAIO (sempre roda; txn revertida) ─────────────────────────────────────────────
describe.skipIf(!(hasDb && ehBancoLocal()))("Mural aparencia - corrida: ensaio da cena e da limpeza (txn revertida, nada commitado)", () => {
  it("a cena vale para as RPCs (gravar faixa e painel, regravar, voltar ao padrao) e a limpeza apaga TUDO da marca", async () => {
    await withTx(async (c) => {
      await aplicaMural(c, "950000");
      const cena = new Cena950();
      await cena.prepara(c);
      const k = await cena.criaEscopo(c);
      expect(sucesso<any>(await chama(c, cena.u.ed, SQL.aparencia, aparArgs(k.colecao, null, "faixa", { ...AZUL, fonte: "outfit", tamanho: "G", rev: 0 }))).rev).toBe(1);
      expect(sucesso<any>(await chama(c, cena.u.ed2, SQL.aparencia, aparArgs(k.colecao, k.subA, "painel", { ...ROSA, rev: 0 }))).rev).toBe(1);
      expect(sucesso<any>(await chama(c, cena.u.ed, SQL.aparencia, aparArgs(k.colecao, null, "faixa", { ...ROSA, rev: 1 }))).rev).toBe(2);
      expect(sucesso<any>(await chama(c, cena.u.ed, SQL.limpar, [k.colecao, k.subA, "painel", 1])).removida).toBe(true);
      // a limpeza (um savepoint por passo: o erro de um nao aborta a txn) deixa NADA da marca
      await limpaNoEnsaio(c, cena);
    });
  });
});

// ───────────────────────────────────────────── CORRIDA REAL (so com a migration aplicada na copia) ─────────────────────────────────────────────
const banco = await avaliaBanco950();
if (!banco.ok) console.warn(`[mural-aparencia-corrida] PULADO: ${banco.motivo}`);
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

descreve(`Mural aparencia - corrida REAL (2 conexoes + 1 de apoio, COMMIT de verdade; migration aplicada na copia)${banco.ok ? "" : ` - PULADO: ${banco.motivo}`}`, () => {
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

  const linhas = async (colecao: string): Promise<any[]> =>
    (await dono.query(`SELECT id, subcolecao_id, alvo, cor_fundo, cor_titulo, fonte_titulo, tamanho_titulo, rev FROM public.mural_aparencia WHERE colecao_id = $1 ORDER BY alvo, subcolecao_id NULLS FIRST`, [colecao])).rows;
  const auditorias = async (id: string): Promise<number> =>
    (await dono.query(`SELECT count(*)::int AS n FROM public.audit_log WHERE tenant_id = $1 AND registro_id = $2 AND descricao = 'Aparencia do Mural alterada'`, [T, id])).rows[0].n;
  /** Espera a resposta SEM travar o teste: uma gravacao que devia passar direto e ficou esperando e falha com mensagem clara. */
  const semEsperar = async (p: Promise<Res>): Promise<Res> => {
    const r = await Promise.race([p, sleep(6000).then(() => "TRAVOU" as const)]);
    if (r === "TRAVOU") throw new Error("a gravacao ficou esperando uma que nao devia esperar");
    return r;
  };

  it("a) 1a gravacao x 1a gravacao do MESMO alvo: a 2a ESPERA a fila e recebe P0409; 1 linha so (rev 1), com as cores de A", async () => {
    const k = await cena.criaEscopo(dono);
    await A.query("BEGIN");
    const rA = sucessoDe(await dispara(A, SQL.aparencia, aparArgs(k.colecao, null, "faixa", { ...AZUL, fonte: "playfair", rev: 0 }))); // A grava e segura a fila (sem COMMIT)
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.aparencia, aparArgs(k.colecao, null, "faixa", { ...ROSA, fonte: "bebas", rev: 0 }));
    expect(await esperaBloqueio(dono, pidB), "a 2a gravacao do mesmo alvo tem de ESPERAR a 1a").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }).toEqual({ code: "P0409", msg: "conflito_versao: mural_aparencia" });
    await B.query("ROLLBACK");
    expect(rA.rev).toBe(1);
    const ls = await linhas(k.colecao);
    expect(ls).toHaveLength(1);
    expect(ls[0]).toMatchObject({ alvo: "faixa", subcolecao_id: null, cor_fundo: AZUL.fundo, cor_titulo: AZUL.titulo, fonte_titulo: "playfair", rev: 1 });
    expect(await auditorias(ls[0].id)).toBe(1);
  });

  it("b) 2a gravacao x 2a gravacao (as duas com rev_base 1): a 2a ESPERA e recebe P0409; termina em rev 2 com o que A gravou", async () => {
    const k = await cena.criaEscopo(dono);
    expect(sucessoDe(await dispara(A, SQL.aparencia, aparArgs(k.colecao, k.subA, "painel", { ...AZUL, rev: 0 }))).rev).toBe(1); // autocommit
    await A.query("BEGIN");
    const rA = sucessoDe(await dispara(A, SQL.aparencia, aparArgs(k.colecao, k.subA, "painel", { ...ROSA, tamanho: "GG", rev: 1 })));
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.aparencia, aparArgs(k.colecao, k.subA, "painel", { ...AZUL, tamanho: "P", rev: 1 }));
    expect(await esperaBloqueio(dono, pidB), "a 2a gravacao tem de ESPERAR a 1a").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }).toEqual({ code: "P0409", msg: "conflito_versao: mural_aparencia" });
    await B.query("ROLLBACK");
    expect(rA.rev).toBe(2);
    const ls = await linhas(k.colecao);
    expect(ls).toHaveLength(1);
    expect(ls[0]).toMatchObject({ alvo: "painel", subcolecao_id: k.subA, cor_fundo: ROSA.fundo, tamanho_titulo: "GG", rev: 2 });
  });

  it("c) gravar x voltar ao padrao: o gravar ESPERA o limpar e recebe P0409 (a linha sumiu); nao sobra linha", async () => {
    const k = await cena.criaEscopo(dono);
    expect(sucessoDe(await dispara(A, SQL.aparencia, aparArgs(k.colecao, null, "faixa", { ...AZUL, rev: 0 }))).rev).toBe(1); // autocommit
    await A.query("BEGIN");
    expect(sucessoDe(await dispara(A, SQL.limpar, [k.colecao, null, "faixa", 1])).removida).toBe(true); // A limpa e segura a fila (sem COMMIT)
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.aparencia, aparArgs(k.colecao, null, "faixa", { ...ROSA, rev: 1 })); // B ainda ve a linha em rev 1
    expect(await esperaBloqueio(dono, pidB), "o gravar tem de ESPERAR o limpar").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }).toEqual({ code: "P0409", msg: "conflito_versao: mural_aparencia" });
    await B.query("ROLLBACK");
    expect(await linhas(k.colecao)).toHaveLength(0);
  });

  it("d) alvos e escopos diferentes NAO esperam: faixa x painel da subcolecao, e o painel da A x o da B; as gravacoes valem", async () => {
    const k = await cena.criaEscopo(dono);
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.aparencia, aparArgs(k.colecao, null, "faixa", { ...AZUL, rev: 0 })));
    await B.query("BEGIN");
    const rB = await semEsperar(dispara(B, SQL.aparencia, aparArgs(k.colecao, k.subA, "painel", { ...ROSA, rev: 0 })));
    semDeadlock(rB);
    expect(sucessoDe(rB).rev).toBe(1);
    await B.query("COMMIT");
    await A.query("COMMIT");
    // o painel da subcolecao A (em outra txn) x o da subcolecao B: linhas e filas proprias
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.aparencia, aparArgs(k.colecao, k.subA, "painel", { ...AZUL, rev: 1 })));
    await B.query("BEGIN");
    const rB2 = await semEsperar(dispara(B, SQL.aparencia, aparArgs(k.colecao, k.subB, "painel", { ...ROSA, rev: 0 })));
    semDeadlock(rB2);
    expect(sucessoDe(rB2).rev).toBe(1);
    await B.query("COMMIT");
    await A.query("COMMIT");
    const ls = await linhas(k.colecao);
    expect(ls.map((l) => `${l.alvo}:${l.subcolecao_id === null ? "-" : l.subcolecao_id === k.subA ? "A" : "B"}:${l.rev}`).sort()).toEqual(["faixa:-:1", "painel:A:2", "painel:B:1"]);
  });

  it("e) gravar x apagar: a subcolecao some primeiro = o gravar ESPERA e recebe mural_aparencia_invalida: subcolecao; o gravar vem primeiro = quem apaga a colecao ESPERA e a cascata leva a linha", async () => {
    // (1) a subcolecao e apagada (sem COMMIT); B grava o painel dela e ESPERA; quando o apagar da COMMIT a subcolecao nao existe mais
    const k = await cena.criaEscopo(dono);
    await apoio.query("BEGIN");
    expect((await apoio.query(`DELETE FROM public.colecao_subcolecoes WHERE id = $1 RETURNING id`, [k.subA])).rowCount).toBe(1);
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.aparencia, aparArgs(k.colecao, k.subA, "painel", { ...ROSA, rev: 0 }));
    expect(await esperaBloqueio(dono, pidB), "gravar na subcolecao que esta sendo apagada tem de ESPERAR").toBe(true);
    await apoio.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    expect({ code: erroDe(rB).code, msg: erroDe(rB).msg }).toEqual({ code: "P0001", msg: "mural_aparencia_invalida: subcolecao" });
    await B.query("ROLLBACK");
    expect(await linhas(k.colecao)).toHaveLength(0);
    // (2) A grava o painel da outra subcolecao (sem COMMIT, segura a colecao FOR KEY SHARE); quem apaga a colecao ESPERA; A da COMMIT; a cascata leva a linha
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.aparencia, aparArgs(k.colecao, k.subB, "painel", { ...AZUL, rev: 0 })));
    const pidApoio = await pidDe(apoio);
    await apoio.query("BEGIN");
    const pApoio = dispara(apoio, `DELETE FROM public.colecoes WHERE id = $1 RETURNING id`, [k.colecao]);
    expect(await esperaBloqueio(dono, pidApoio), "apagar a colecao tem de ESPERAR o gravar").toBe(true);
    await A.query("COMMIT");
    const rApoio = await pApoio;
    semDeadlock(rApoio);
    expect(rApoio.ok).toBe(true);
    await apoio.query("COMMIT");
    expect(await linhas(k.colecao)).toHaveLength(0);
  });
});
