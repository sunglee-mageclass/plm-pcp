// Lacrado — CORRIDA REAL (2 conexões) entre "Fechar" e "Excluir produto comprado" (510000, item D: gatilho BEFORE DELETE em produtos_acabados/produtos_importados).
// Companheiro de `lacrado-corrida.test.ts` (que cobre o card). Mesmo material (`lacrado-corrida-helpers.ts`): dados COMMITADOS na Loja Teste com a marca `LCORRIDA`, apagados no `afterAll`.
//
//   1) A exclui o produto (sem COMMIT: segura o produto e o card); B fecha o card e ESPERA (espera de LINHA, nunca de tabela); A dá ROLLBACK; B fecha. Sem deadlock.
//      1b) Sem o item D (banco antigo) o Fechar JÁ esperava a exclusão: o `trg_zz_integracao_trava` toma FOR SHARE no card ao excluir o produto. O gatilho novo (KEY SHARE, mais fraco, mesmo alvo,
//          vem ANTES na ordem) NÃO cria espera nem ordem de travas nova no cruzamento com o Fechar.
//   2) B fecha (sem COMMIT: segura o FOR UPDATE do card); A tenta excluir o produto e ESPERA; B dá COMMIT; A recebe 42501 `lacrado_card_excluir` (DETAIL = quem lacrou, HINT = o produto)
//      e o produto continua lá. É o furo do teste de navegador do 64º, agora na corrida. O gatilho antigo só esperava e deixava excluir.
//   3) Reaberto, a mesma exclusão passa.
//   4) Residual MEDIDO: salvar do card que renomeia (card -> produto, pelo gatilho do espelho) x exclusão do produto (produto -> card). O ciclo (e o 40P01, desfeito pelo Postgres em ~1 s, nada pendura)
//      já existe SEM o item D, por causa do FOR SHARE do `trg_zz_integracao_trava`: o item D não o cria — o teste documenta o comportamento.
//   Nos casos 1 a 3 NÃO pode haver 40P01.
//
// ⚠️ POR QUE A EXCLUSÃO NUNCA DÁ COMMIT AQUI: o item D ainda não está aplicado de verdade na cópia (quem aplica é o dono, fora do teste — o teste NUNCA aplica migration de vez). Então a conexão A abre
// a SUA transação, aplica a 510000 nela (só acrescenta o que falta: a função e os 2 gatilhos; DDL em transação não aparece para as outras conexões) e termina SEMPRE em ROLLBACK. A conexão B
// só fecha o lacrado (não precisa do gatilho). Se o item D já estiver aplicado de verdade, A não aplica nada, o caso 1b (que pede o estado antigo) pula e o caso 4 passa a medir COM o item D.
// Sem a frente aplicada na cópia, ou fora de 127.0.0.1:54422, o teste PULA sozinho (aviso `[lacrado-corrida-excluir] PULADO: ...`).
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import type { Client } from "pg";
import { existsSync } from "node:fs";
import { avaliaBancoAplicado, conecta, entra, sai, dispara, esperaBloqueio, pidDe, Cena, SQL, revDe, lacradoDe, nomeDoCard, type Res } from "./lacrado-corrida-helpers";
import { LACRADO_ARQ, lacradoExcluirProdutoViva } from "./lacrado-helpers";
import { aplicarArquivo } from "./mig-txn";

const ARQ_510 = LACRADO_ARQ["510000"].mig;
const banco = await avaliaBancoAplicado();
const arquivoNoDisco = existsSync(new URL(`../../${ARQ_510}`, import.meta.url));
const pula = !banco.ok ? banco.motivo : !arquivoNoDisco ? `a migration ${ARQ_510} nao esta no disco` : "";
if (pula) console.warn(`[lacrado-corrida-excluir] PULADO: ${pula}`);
const descreve = describe.skipIf(pula !== "");

const EXCLUIR_PA = `SELECT public.excluir_produto_acabado($1::uuid) AS r`;

function erroDe(r: Res): Extract<Res, { ok: false }> {
  if (r.ok) throw new Error("esperava erro, mas passou");
  return r;
}
function sucessoDe(r: Res): any {
  if (!r.ok) throw new Error(`esperava sucesso, deu ${r.code}: ${r.msg} | ${r.detail} | ${r.hint}`);
  return r.rows[0]?.r;
}
function semDeadlock(...rs: Res[]): void {
  for (const r of rs) if (!r.ok) expect(r.code, `deadlock: ${r.msg}`).not.toBe("40P01");
}
/** Em que `pid` está esperando: tipos das travas pedidas e ainda não dadas. Espera de LINHA = `transactionid` (e `tuple`); espera de TABELA = `relation`. */
async function esperaDe(obs: Client, pid: number): Promise<string[]> {
  const r = await obs.query(`SELECT locktype FROM pg_locks WHERE pid = $1 AND NOT granted ORDER BY 1`, [pid]);
  return r.rows.map((x) => x.locktype as string);
}
const produtoExiste = async (c: Client, id: string): Promise<boolean> => (await c.query(`SELECT 1 FROM public.produtos_acabados WHERE id = $1`, [id])).rowCount === 1;

descreve(`Lacrado - corrida REAL Fechar x Excluir produto comprado (510000, item D)${pula ? ` - PULADO: ${pula}` : ""}`, () => {
  const cena = new Cena();
  let dono: Client; // SEM JWT: prepara, le o resultado e observa quem espera
  let A: Client; // o editor (`ed`): exclui o produto
  let B: Client; // quem fecha o lacrado (`lacra`)
  let C: Client; // SEM JWT (dono do banco): so o caso 4, o salvar do card que renomeia
  let dAplicado = false; // o item D ja esta aplicado DE VERDADE na copia (A nao precisa aplicar)

  /** Abre a transação de A. Sem o item D de verdade, aplica a 510000 NESTA transação (só acrescenta a função e os 2 gatilhos) — e só então vira o usuário `ed`. */
  async function abreA(comGatilho = true): Promise<void> {
    await A.query("BEGIN");
    if (comGatilho && !dAplicado) {
      await sai(A); // dono do banco, só para o DDL (volta ao `ed` no ROLLBACK: SET e set_config dentro da transação se desfazem)
      await A.query("SET LOCAL lock_timeout = '3s'");
      await aplicarArquivo(A, ARQ_510);
      expect(await lacradoExcluirProdutoViva(A), "o item D tem de estar vivo na transacao de A").toBe(true);
      await A.query("SET LOCAL lock_timeout = '20s'");
    } else if (!comGatilho) {
      expect(await lacradoExcluirProdutoViva(A), "a contraprova roda SEM o item D").toBe(false);
    }
    await entra(A, cena.u.ed);
  }

  beforeAll(async () => {
    dono = await conecta();
    dAplicado = await lacradoExcluirProdutoViva(dono);
    await cena.prepara(dono);
    A = await conecta();
    B = await conecta();
    C = await conecta();
    for (const c of [A, B, C]) await c.query("SET lock_timeout = '20s'"); // rede de seguranca: um caso que travar nao pendura a rodada
    await entra(A, cena.u.ed);
    await entra(B, cena.u.lacra);
  }, 60000);

  afterEach(async () => {
    for (const c of [A, B, C]) await c?.query("ROLLBACK").catch(() => {});
  });

  afterAll(async () => {
    for (const c of [A, B, C]) await c?.query("ROLLBACK").catch(() => {}); // A termina SEMPRE em ROLLBACK: o DDL da 510000 nunca vai para o banco
    try {
      if (dono) await cena.limpa(dono);
    } finally {
      for (const c of [A, B, C, dono]) await c?.end().catch(() => {});
    }
  }, 120000);

  it("1) Excluir x Fechar (com o item D): o Fechar ESPERA a exclusao do produto (por linha, nunca por tabela), fecha quando ela e desfeita e nao ha deadlock", async () => {
    const p = await cena.criaProdutoPa(dono, "corrida x1");
    const rev = await revDe(dono, p.modelo);
    await abreA();
    sucessoDe(await dispara(A, EXCLUIR_PA, [p.id])); // A apaga o produto (card aberto) e segura as travas (sem COMMIT)
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.fechar, [p.modelo, rev]);
    expect(await esperaBloqueio(dono, pidB), "o Fechar tem de ESPERAR a exclusao do produto (KEY SHARE do gatilho)").toBe(true);
    const espera = await esperaDe(dono, pidB);
    expect(espera, "a espera tem de ser de LINHA (transactionid), nunca de tabela").toContain("transactionid");
    expect(espera).not.toContain("relation");
    await A.query("ROLLBACK"); // nunca COMMIT: o DDL do item D so existe nesta transacao
    const rB = await pB;
    semDeadlock(rB);
    sucessoDe(rB); // sem P0409: a exclusao desfeita nao subiu o rev
    await B.query("COMMIT");
    expect(await lacradoDe(dono, p.modelo)).toBe(true);
    expect(await produtoExiste(dono, p.id)).toBe(true);
  }, 60000);

  it("1b) contraprova: SEM o item D o Fechar JA esperava a exclusao (FOR SHARE do gatilho da Integracao) — o gatilho novo nao cria espera nova", async (ctx) => {
    if (dAplicado) return ctx.skip("510000 com o item D aplicada de vez: nao ha estado antigo para comparar"); // aqui dentro: dAplicado so e lido no beforeAll
    const p = await cena.criaProdutoPa(dono, "corrida x1b");
    const rev = await revDe(dono, p.modelo);
    await abreA(false); // estado antigo: sem a funcao e sem os 2 gatilhos do item D
    sucessoDe(await dispara(A, EXCLUIR_PA, [p.id]));
    const pidB = await pidDe(B);
    await B.query("BEGIN");
    const pB = dispara(B, SQL.fechar, [p.modelo, rev]);
    expect(await esperaBloqueio(dono, pidB), "o Fechar ja esperava a exclusao antes do item D").toBe(true);
    expect(await esperaDe(dono, pidB)).not.toContain("relation");
    await A.query("ROLLBACK");
    const rB = await pB;
    semDeadlock(rB);
    sucessoDe(rB);
    await B.query("COMMIT");
    expect(await lacradoDe(dono, p.modelo)).toBe(true);
  }, 60000);

  it("2) Fechar x Excluir: o Fechar commita primeiro e o Excluir recebe lacrado_card_excluir (o produto fica); sem deadlock", async () => {
    const p = await cena.criaProdutoPa(dono, "corrida x2");
    const rev = await revDe(dono, p.modelo);
    await B.query("BEGIN");
    sucessoDe(await dispara(B, SQL.fechar, [p.modelo, rev])); // B fecha e segura o FOR UPDATE do card (sem COMMIT)
    await abreA(); // o DDL de A nao espera B (B nao tem trava em produtos_*)
    const pidA = await pidDe(A);
    const pA = dispara(A, EXCLUIR_PA, [p.id]);
    expect(await esperaBloqueio(dono, pidA), "o Excluir tem de ESPERAR o Fechar").toBe(true);
    const espera = await esperaDe(dono, pidA);
    expect(espera).toContain("transactionid");
    expect(espera).not.toContain("relation");
    await B.query("COMMIT");
    const rA = await pA;
    semDeadlock(rA);
    const e = erroDe(rA);
    expect({ code: e.code, msg: e.msg, detail: e.detail, hint: e.hint }).toEqual({ code: "42501", msg: "lacrado_card_excluir", detail: cena.nomeLacra, hint: p.nome });
    await A.query("ROLLBACK");
    expect(await produtoExiste(dono, p.id)).toBe(true);
    expect(await lacradoDe(dono, p.modelo)).toBe(true);
  }, 60000);

  it("3) depois de reaberto, a mesma exclusao passa (a trava e o lacre, nao o produto)", async () => {
    const p = await cena.criaProdutoPa(dono, "corrida x3");
    const rev = await revDe(dono, p.modelo);
    await B.query("BEGIN");
    sucessoDe(await dispara(B, SQL.fechar, [p.modelo, rev]));
    await B.query("COMMIT");
    const reab = await dispara(B, SQL.reabrir, [p.modelo]);
    sucessoDe(reab);
    expect(await lacradoDe(dono, p.modelo)).toBe(false);
    await abreA();
    sucessoDe(await dispara(A, EXCLUIR_PA, [p.id])); // passa: o card esta aberto
    await A.query("ROLLBACK"); // nunca COMMIT
    expect(await produtoExiste(dono, p.id)).toBe(true);
  }, 60000);

  it("4) residual MEDIDO: salvar do card que renomeia (card -> produto) x excluir o produto (produto -> card): o Postgres desfaz o ciclo com 40P01 em um dos dois, nada pendura — e ja era assim sem o item D", async () => {
    const p = await cena.criaProdutoPa(dono, "corrida x4");
    const nome0 = await nomeDoCard(dono, p.modelo);
    await C.query("BEGIN");
    await C.query(`SELECT rev FROM public.modelos WHERE id = $1 FOR UPDATE`, [p.modelo]); // o passo 2 do salvar_card_planejamento: FOR UPDATE no card
    await abreA(dAplicado); // sem o item D de verdade: A fica no estado ANTIGO (o ciclo ja existe assim)
    const pidA = await pidDe(A);
    const pA = dispara(A, EXCLUIR_PA, [p.id]); // A trava o produto e espera o card
    expect(await esperaBloqueio(dono, pidA), "A espera o card (travado pelo salvar)").toBe(true);
    const pC = dispara(C, `UPDATE public.modelos SET nome = nome || ' (renomeado)' WHERE id = $1`, [p.modelo]); // o gatilho do espelho tenta atualizar o produto (travado por A)
    const [rA, rC] = await Promise.all([pA, pC]);
    const mortos = [rA, rC].filter((r) => !r.ok && r.code === "40P01");
    expect(mortos.length, `exatamente um dos dois e desfeito pelo Postgres (A: ${rA.ok ? "ok" : rA.code}, C: ${rC.ok ? "ok" : rC.code})`).toBe(1);
    expect([rA, rC].filter((r) => r.ok).length).toBe(1); // o outro termina
    await A.query("ROLLBACK");
    await C.query("ROLLBACK");
    expect(await produtoExiste(dono, p.id)).toBe(true);
    expect(await nomeDoCard(dono, p.modelo)).toBe(nome0);
  }, 60000);
});
