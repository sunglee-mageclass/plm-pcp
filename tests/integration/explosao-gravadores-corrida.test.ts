// Frente LOSS GERAL — 430000, correção I1 da revisão do Opus: "travar a linha do CAD antes da foto".
//
// ⚠️ ESTE TESTE NÃO RODA SOZINHO E NUNCA FOI EXECUTADO (escrito, não executado): ele precisa de 2 conexões DE VERDADE, e a 2ª só enxerga o texto novo das funções e o CAD de fixture
// se a migration 20261231430000 estiver APLICADA DE VEZ na cópia local e a fixture estiver COMMITADA. O harness dos outros testes (BEGIN … ROLLBACK numa conexão só) não consegue isso, e a regra
// desta frente é "nada aplicado de vez na cópia" antes de o dono liberar. Por isso:
//   • só roda com LOSSG_430_APLICADA=1 (quem aplicou a 430000 na cópia, de propósito, liga a variável) E com o texto vivo do Salvar do Sheet = o DEPOIS (md5 conferido abaixo);
//   • sem a variável, fica SKIPADO (a leitura do texto — a trava antes da foto, sem outra trava no meio, nenhuma advisory nova — está provada em explosao-gravadores.test.ts, teste "I1").
// Como rodar (depois de aplicar a 430000 na cópia): LOSSG_430_APLICADA=1 /…/fila/banco.sh tests/integration/explosao-gravadores-corrida.test.ts
// O que prova: a conexão A segura a linha do CAD (FOR UPDATE); a B chama o Salvar do Sheet com a chave ligada NA TRANSAÇÃO DELA (CREATE OR REPLACE da chave só nessa txn, revertida); a B tem de ESPERAR na
// trava (antes da foto). A grava a conferência nova (77) e commita; a B segue, fotografa o 77 e o devolve. SEM a trava, a B fotografaria o valor velho (5), o DELETE esperaria e o INSERT devolveria o 5:
// a conferência de A sumiria sem Auditoria — exatamente o furo I1.
// A fixture é COMMITADA (modelo + CAD + 1 linha de insumo da Loja Teste) e APAGADA no `finally`; o que a B faz é revertido (ROLLBACK).
import { describe, it, expect } from "vitest";
import { Client } from "pg";
import { hasDb, ehBancoLocal, decidirBanco, TENANT_TESTE, USER_TESTE, comoUsuario } from "./db";
import { LOSSG_REG, comChaveLigada } from "./lossg-helpers";

const LIGADO = process.env.LOSSG_430_APLICADA === "1" && hasDb && ehBancoLocal();
const T = TENANT_TESTE;
const SIG_SHEET = "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)";

function novaConexao(): Client {
  const d = decidirBanco(process.env);
  if (!d.roda) throw new Error(`conexão recusada: ${d.motivo}`);
  return new Client({ connectionString: d.url });
}
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!LIGADO)("430000 — I1: a linha do CAD é travada ANTES da foto (2 conexões; precisa da 430000 aplicada na cópia)", () => {
  it("com o CAD travado por outra conexão, o Salvar do Sheet ESPERA antes de fotografar e devolve a conferência que a outra gravou (77), não a velha (5)", async () => {
    const a = novaConexao();
    const b = novaConexao();
    await a.connect();
    await b.connect();
    let modelo: string | null = null;
    let cad: string | null = null;
    try {
      const vivo = (await a.query(`select md5(pg_get_functiondef(to_regprocedure($1))) m`, [SIG_SHEET])).rows[0].m;
      expect(vivo, "o Salvar do Sheet vivo tem de ser o DEPOIS da 430000 (aplique a migration na cópia antes)").toBe(LOSSG_REG["430000"]!.MD5[SIG_SHEET].depois);

      // fixture COMMITADA (A em autocommit)
      const etq = (await a.query(`select id from public.etiquetas where tenant_id = $1 order by id limit 1`, [T])).rows[0].id as string;
      modelo = (await a.query(`insert into public.modelos (tenant_id, nome, status_desenvolvimento, ordem_criacao_enviada) values ($1, 'ITEST-CORRIDA I1', 'aprovado', true) returning id`, [T])).rows[0].id;
      cad = (await a.query(`insert into public.cad (tenant_id, modelo_id) values ($1, $2) returning id`, [T, modelo])).rows[0].id;
      await a.query(`insert into public.cad_etiquetas (cad_id, etiqueta_id, consumo, quantidade_planejada, quantidade_enviar) values ($1, $2, 1, 5, 5)`, [cad, etq]);

      // A segura a linha do CAD
      await a.query("BEGIN");
      await a.query(`select id from public.cad where id = $1 for update`, [cad]);

      // B: txn própria, usuário da loja, chave ligada SÓ nela; chama o Salvar do Sheet sem esperar
      await b.query("BEGIN");
      await comoUsuario(b);
      let terminou = false;
      let erroB: unknown = null;
      let lido: string | null = null;
      const pb = comChaveLigada(b, async () => {
        const p = b
          .query(`select public._salvar_cad_completo_core($1::uuid, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, $2::jsonb, '{}'::jsonb, null, null)`,
            [modelo, JSON.stringify([{ etiqueta_id: etq, cor_id: null, consumo: 1, quantidade_planejada: 5 }])])
          .then(() => { terminou = true; });
        await espera(700);
        expect(terminou, "a B tem de estar PRESA na trava do CAD (antes da foto) enquanto A segura a linha").toBe(false);
        // A grava a conferência nova e commita: a B só então segue
        await a.query(`update public.cad_etiquetas set quantidade_enviar = 77 where cad_id = $1`, [cad]);
        await a.query("COMMIT");
        await p;
        lido = (await b.query(`select quantidade_enviar::text q from public.cad_etiquetas where cad_id = $1`, [cad])).rows[0]?.q ?? null;
      }).catch((e) => { erroB = e; });
      await pb;
      expect(erroB, String(erroB)).toBeNull();
      expect(Number(lido), "a conferência que A gravou (77) sobreviveu ao Salvar do Sheet; a foto foi tirada DEPOIS da trava").toBe(77);
    } finally {
      try { await b.query("ROLLBACK"); } catch { /* sem txn */ }
      try { await a.query("ROLLBACK"); } catch { /* sem txn */ }
      if (cad) {
        await a.query(`delete from public.cad_etiquetas where cad_id = $1`, [cad]);
        await a.query(`delete from public.cad where id = $1`, [cad]);
      }
      if (modelo) {
        await a.query(`delete from public.audit_log where registro_id = $1`, [modelo]);
        await a.query(`delete from public.modelos where id = $1`, [modelo]);
      }
      await a.end();
      await b.end();
    }
  }, 30000);
});

// Sem a variável o arquivo existe só para documentar o que falta provar; este it garante que o vitest não acuse arquivo sem teste.
describe("430000 — I1: prova com 2 conexões", () => {
  it("fica para DEPOIS da aplicação na cópia (LOSSG_430_APLICADA=1); a prova por leitura do texto está em explosao-gravadores.test.ts", () => {
    expect(typeof LIGADO).toBe("boolean");
  });
});
