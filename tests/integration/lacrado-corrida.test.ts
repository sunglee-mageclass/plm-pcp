// Lacrado — CORRIDA REAL (2 conexões, COMMIT de verdade) entre Fechar e quem grava a grade, a pedida da OC ou exclui o card. Roteiro: docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md
// (D6 e Task 2/2B, corrida (a), (b), (c) e (d); a exclusão veio na rodada de correção do banco). Cada caso prova quem ESPERA quem e com que erro termina: o Postgres decide a ordem pela
// trava de linha (`FOR UPDATE` do `fechar_lacrado` × `FOR KEY SHARE` dos gatilhos × o UPDATE do rev), e nada disso aparece num teste de uma conexão só.
//
//   a) Salvar do card × Fechar:   A grava a grade pelo `salvar_card_planejamento` (o rev sobe); B fecha com o rev que tinha e ESPERA; A dá COMMIT; B recebe P0409 e o card segue aberto;
//                                  B relê o rev, fecha, e a grade lacrada é a do Salvar de A.
//   b) Fechar × Salvar da grade:   B fecha (sem COMMIT ainda); A grava a grade de um card de revenda por `salvar_grade_revenda` (sem `_rev_base`: o único contato com o card é o
//                                  `FOR KEY SHARE` do gatilho) e ESPERA; B dá COMMIT; A recebe 42501 `lacrado_grade_travada` e a grade fica como estava.
//   c) Salvar da grade × Fechar:   o inverso de (b): A grava primeiro (já com o KEY SHARE e o rev subido); B fecha e ESPERA; A dá COMMIT; B recebe P0409.
//   d) Fechar × pedida da OC:      B fecha o card de um produto; A muda a pedida dele na OC (`salvar_oc_p_acabado_itens`) e ESPERA; B dá COMMIT; A recebe 42501 `lacrado_pedido_travado`.
//                                  Inverso: A muda a pedida de outro produto da mesma OC (card aberto); B fecha e ESPERA; A dá COMMIT; B fecha SEM P0409 (a pedida não sobe o rev do
//                                  card, D6) e a pedida lacrada é a de A.
//   e) Excluir × Fechar:          A apaga um card aberto (sem COMMIT); B fecha e ESPERA; A dá COMMIT; B recebe P0002 `nao_encontrado: modelo`. Inverso: B fecha (sem COMMIT); A tenta
//                                  apagar e ESPERA; B dá COMMIT; A recebe 42501 `lacrado_card_excluir` (o OLD do gatilho já vem relido: lacrado) e o card continua lá.
//   Em NENHUM caso pode haver 40P01 (deadlock).
//
// ⚠️ ESTE TESTE EXIGE A FRENTE APLICADA DE VERDADE NA CÓPIA LOCAL (469000, 470000, 480000 e 510000; quem aplica é o dono, fora do teste — o teste NUNCA aplica migration). Sem isso ele PULA
// SOZINHO, com o aviso `[lacrado-corrida] PULADO: ...` no console, e não cria nada. Só roda em 127.0.0.1:54422 (qualquer outro host/porta é recusado). Com `LACRADO_TXN=1` (migration só dentro
// da txn de cada teste) as outras conexões não a enxergam e ele pula também. Os dados são COMMITADOS na Loja Teste com a marca `LCORRIDA <código>` e apagados no `afterAll`, mesmo que um caso
// falhe (ver `Cena.limpa` em lacrado-corrida-helpers.ts); a Loja Teste só é mexida se faltar módulo ou tamanho de grade, e volta ao que era.
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import type { Client } from "pg";
import {
  avaliaBancoAplicado, conecta, entra, dispara, esperaBloqueio, pidDe, Cena, SQL, J, bomDe, cadDe, revDe, lacradoDe, existeCard, gradeCard, cabecalhoPa,
  type Res, type GradeIn,
} from "./lacrado-corrida-helpers";
import { itensEstado } from "./oc-itens-helpers";

const banco = await avaliaBancoAplicado();
if (!banco.ok) console.warn(`[lacrado-corrida] PULADO: ${banco.motivo}`);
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
/** Uma célula (variante, tamanho, quantidade) da grade do card, a primeira com peça. */
function primeiraCelula(g: Record<number, { t: number | null; g: Record<string, number> }>): { v: number; tam: string; n: number } {
  for (const v of Object.keys(g).map(Number).sort((a, b) => a - b)) {
    const e = Object.entries(g[v].g)[0];
    if (e) return { v, tam: e[0], n: e[1] };
  }
  throw new Error("card sem nenhuma celula com peca");
}
/** Soma 1 à pedida da primeira célula do item e acerta o qtd_total (o Salvar da OC confere soma = total). */
function maisUmaPeca(it: Record<string, any>): Record<string, any> {
  const g = structuredClone(it.grade_detalhe) as Record<string, Record<string, { pedida: number }>>;
  const ordem = Object.keys(g)[0];
  const tam = Object.keys(g[ordem])[0];
  g[ordem][tam] = { ...g[ordem][tam], pedida: Number(g[ordem][tam].pedida) + 1 };
  return { ...it, grade_detalhe: g, qtd_total: Number(it.qtd_total) + 1 };
}

descreve(`Lacrado - corrida REAL (2 conexoes, COMMIT de verdade; frente aplicada na copia)${banco.ok ? "" : ` - PULADO: ${banco.motivo}`}`, () => {
  const cena = new Cena();
  let dono: Client; // SEM JWT (como o psql): prepara, le o resultado e observa quem esta esperando
  let A: Client; // o editor (usuario comum `ed`, papel authenticated)
  let B: Client; // quem fecha o lacrado (usuario comum `lacra`, papel authenticated)

  beforeAll(async () => {
    dono = await conecta();
    await cena.prepara(dono);
    A = await conecta();
    B = await conecta();
    for (const c of [A, B]) await c.query("SET lock_timeout = '20s'"); // rede de seguranca: um caso que travar nao pendura a rodada
    await entra(A, cena.u.ed);
    await entra(B, cena.u.lacra);
  }, 60000);

  afterEach(async () => {
    for (const c of [A, B]) await c?.query("ROLLBACK").catch(() => {});
  });

  afterAll(async () => {
    for (const c of [A, B]) await c?.query("ROLLBACK").catch(() => {});
    try {
      if (dono) await cena.limpa(dono);
    } finally {
      for (const c of [A, B, dono]) await c?.end().catch(() => {});
    }
  }, 120000);

  it("a) Salvar do card x Fechar: o Salvar commita, o Fechar com o rev antigo recebe P0409 e o card segue aberto; com o rev novo fecha e a grade lacrada e a do Salvar", async () => {
    const k = await cena.criaCardInterno(dono, "corrida a");
    const rev0 = await revDe(dono, k.m);
    const nova: GradeIn[] = [
      { variante_numero: 2, grades: { "40|M": 5 }, grade_total: 5 },
      { variante_numero: 3, grades: { "38|P": 6 }, grade_total: 6 },
    ];
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.salvarCard, [k.m, J(bomDe(k.fx, k.cores, nova)), J(cadDe(k.fx, k.cores, nova))])); // A grava e segura as travas (sem COMMIT)
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.fechar, [k.m, rev0]);
    expect(await esperaBloqueio(dono, pidB), "o Fechar tem de ESPERAR o Salvar do card").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    const e = erroDe(rB);
    expect({ code: e.code, msg: e.msg }).toEqual({ code: "P0409", msg: "conflito_versao: modelo" });
    await B.query("ROLLBACK");
    expect(await lacradoDe(dono, k.m)).toBe(false);
    // B relê o rev e fecha: a grade lacrada e a que o Salvar de A gravou
    const rev1 = await revDe(dono, k.m);
    expect(rev1).toBeGreaterThan(rev0);
    await B.query("BEGIN");
    sucessoDe(await dispara(B, SQL.fechar, [k.m, rev1]));
    await B.query("COMMIT");
    expect(await lacradoDe(dono, k.m)).toBe(true);
    const g = await gradeCard(dono, k.m);
    expect(g[2]).toEqual({ t: 5, g: { "40|M": 5 } });
    expect(g[3]).toEqual({ t: 6, g: { "38|P": 6 } });
  }, 60000);

  it("b) Fechar x Salvar da grade (revenda, sem _rev_base): o Fechar commita primeiro, o Salvar espera o FOR KEY SHARE e recebe lacrado_grade_travada; a grade nao muda", async () => {
    const p = await cena.criaProdutoPa(dono, "corrida b");
    const rev = await revDe(dono, p.modelo);
    const g0 = await gradeCard(dono, p.modelo);
    const { v, tam, n } = primeiraCelula(g0);
    const nova = { ...g0[v].g, [tam]: n + 1 };
    await B.query("BEGIN");
    sucessoDe(await dispara(B, SQL.fechar, [p.modelo, rev])); // B fecha e segura o FOR UPDATE do card (sem COMMIT)
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.gradeRevenda, [p.modelo, J([{ variante_numero: v, grades: nova }])]);
    expect(await esperaBloqueio(dono, pidA), "o Salvar da grade tem de ESPERAR o Fechar").toBe(true);
    await B.query("COMMIT");
    const rA = await pA;
    semDeadlock(rA);
    const e = erroDe(rA);
    expect({ code: e.code, msg: e.msg, detail: e.detail }).toEqual({ code: "42501", msg: "lacrado_grade_travada", detail: cena.nomeLacra });
    await A.query("ROLLBACK");
    expect(await lacradoDe(dono, p.modelo)).toBe(true);
    expect(await gradeCard(dono, p.modelo)).toEqual(g0);
  }, 60000);

  it("c) Salvar da grade x Fechar (o inverso de b): o Salvar commita primeiro (o rev sobe), o Fechar espera e recebe P0409; o card segue aberto com a grade do Salvar", async () => {
    const p = await cena.criaProdutoPa(dono, "corrida c");
    const rev = await revDe(dono, p.modelo);
    const g0 = await gradeCard(dono, p.modelo);
    const { v, tam, n } = primeiraCelula(g0);
    const nova = { ...g0[v].g, [tam]: n + 1 };
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.gradeRevenda, [p.modelo, J([{ variante_numero: v, grades: nova }])])); // A grava (KEY SHARE do gatilho + rev) e segura (sem COMMIT)
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.fechar, [p.modelo, rev]);
    expect(await esperaBloqueio(dono, pidB), "o Fechar tem de ESPERAR o Salvar da grade").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    const e = erroDe(rB);
    expect({ code: e.code, msg: e.msg }).toEqual({ code: "P0409", msg: "conflito_versao: modelo" });
    await B.query("ROLLBACK");
    expect(await lacradoDe(dono, p.modelo)).toBe(false);
    expect((await gradeCard(dono, p.modelo))[v].g).toEqual(nova);
  }, 60000);

  it("d) Fechar x pedida da OC: o Fechar commita primeiro e o Salvar da OC recebe lacrado_pedido_travado; no inverso o Fechar espera o Salvar, recebe P0409 (a pedida agora sobe o rev do card) e fecha na repeticao, com a pedida do Salvar", async () => {
    const p0 = await cena.criaProdutoPa(dono, "corrida d0");
    const p1 = await cena.criaProdutoPa(dono, "corrida d1");
    const oc = await cena.fazPedidoPa(dono, [p0, p1]);
    const cab = await cabecalhoPa(dono, oc);
    const itemDe = (est: Array<Record<string, any>>, p: { id: string }) => est.find((x) => x.produto_acabado_id === p.id)!;

    // 1) B fecha o card do produto 0 (sem COMMIT); A muda a pedida dele na OC e ESPERA
    const est0 = await itensEstado(dono, "pa", oc);
    const alvo0 = itemDe(est0, p0);
    const rev0 = await revDe(dono, p0.modelo);
    await B.query("BEGIN");
    sucessoDe(await dispara(B, SQL.fechar, [p0.modelo, rev0]));
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.salvarOcPa, [oc, J(cab), J(est0.map((it) => (it.id === alvo0.id ? maisUmaPeca(it) : it))), null]);
    expect(await esperaBloqueio(dono, pidA), "o Salvar da OC tem de ESPERAR o Fechar").toBe(true);
    await B.query("COMMIT");
    const rA = await pA;
    semDeadlock(rA);
    const e = erroDe(rA);
    expect({ code: e.code, msg: e.msg, detail: e.detail, hint: e.hint }).toEqual({ code: "42501", msg: "lacrado_pedido_travado", detail: cena.nomeLacra, hint: p0.nome });
    await A.query("ROLLBACK");
    const dep0 = itemDe(await itensEstado(dono, "pa", oc), p0);
    expect({ g: dep0.grade_detalhe, q: Number(dep0.qtd_total) }).toEqual({ g: alvo0.grade_detalhe, q: Number(alvo0.qtd_total) });

    // 2) o inverso, no produto 1 (card aberto): A muda a pedida e segura (sem COMMIT); B fecha e ESPERA; A dá COMMIT; B fecha sem P0409
    const est1 = await itensEstado(dono, "pa", oc);
    const alvo1 = itemDe(est1, p1);
    const novo1 = maisUmaPeca(alvo1);
    const rev1 = await revDe(dono, p1.modelo);
    await A.query("BEGIN");
    sucessoDe(await dispara(A, SQL.salvarOcPa, [oc, J(cab), J(est1.map((it) => (it.id === alvo1.id ? novo1 : it))), null]));
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.fechar, [p1.modelo, rev1]);
    expect(await esperaBloqueio(dono, pidB), "o Fechar tem de ESPERAR o Salvar da OC").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    // [e2 grade 999740] a pedida agora SOBE o rev do card (a OC grava a grade no produto e no card): o Fechar que leu o rev antes recebe P0409 e fecha na repeticao, com o rev novo
    const eB = erroDe(rB);
    expect({ code: eB.code, msg: eB.msg }).toEqual({ code: "P0409", msg: "conflito_versao: modelo" });
    await B.query("ROLLBACK");
    sucessoDe(await dispara(B, SQL.fechar, [p1.modelo, await revDe(dono, p1.modelo)]));
    expect(await lacradoDe(dono, p1.modelo)).toBe(true);
    const dep1 = itemDe(await itensEstado(dono, "pa", oc), p1);
    expect({ g: dep1.grade_detalhe, q: Number(dep1.qtd_total) }).toEqual({ g: novo1.grade_detalhe, q: Number(novo1.qtd_total) });
  }, 60000);

  it("e) Excluir x Fechar: o card aberto some e o Fechar recebe P0002; no inverso o Fechar commita primeiro e o Excluir recebe lacrado_card_excluir (o card fica)", async () => {
    // 1) A apaga o card aberto (sem COMMIT); B fecha e ESPERA; A dá COMMIT; B não acha mais o card
    const k = await cena.criaCardInterno(dono, "corrida e1", { semCad: true });
    const rev = await revDe(dono, k.m);
    await A.query("BEGIN");
    expect(sucessoDe(await dispara(A, SQL.apagarCard, [k.m]))).toBe(k.m);
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.fechar, [k.m, rev]);
    expect(await esperaBloqueio(dono, pidB), "o Fechar tem de ESPERAR o Excluir").toBe(true);
    await A.query("COMMIT");
    const rB = await pB;
    semDeadlock(rB);
    const eB = erroDe(rB);
    expect({ code: eB.code, msg: eB.msg }).toEqual({ code: "P0002", msg: "nao_encontrado: modelo" });
    await B.query("ROLLBACK");
    expect(await existeCard(dono, k.m)).toBe(false);

    // 2) B fecha (sem COMMIT); A tenta apagar e ESPERA; B dá COMMIT; o gatilho vê o card lacrado e recusa
    const k2 = await cena.criaCardInterno(dono, "corrida e2", { semCad: true });
    const rev2 = await revDe(dono, k2.m);
    await B.query("BEGIN");
    sucessoDe(await dispara(B, SQL.fechar, [k2.m, rev2]));
    const pidA = await pidDe(A);
    await A.query("BEGIN");
    const pA = dispara(A, SQL.apagarCard, [k2.m]);
    expect(await esperaBloqueio(dono, pidA), "o Excluir tem de ESPERAR o Fechar").toBe(true);
    await B.query("COMMIT");
    const rA = await pA;
    semDeadlock(rA);
    const eA = erroDe(rA);
    expect({ code: eA.code, msg: eA.msg, detail: eA.detail, hint: eA.hint }).toEqual({ code: "42501", msg: "lacrado_card_excluir", detail: cena.nomeLacra, hint: k2.nome });
    await A.query("ROLLBACK");
    expect(await existeCard(dono, k2.m)).toBe(true);
    expect(await lacradoDe(dono, k2.m)).toBe(true);
  }, 60000);
});
