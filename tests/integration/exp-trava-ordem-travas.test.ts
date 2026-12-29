// Deploy F (71o, migration 20261231999930) — ORDEM DAS TRAVAS do `salvar_cq` (M5 da revisao da Tarefa 2).
// A ordem unica dos servicos e: loja do corte -> card -> chave do CAD -> linha do CQ -> blocos -> card `FOR SHARE`. O `salvar_cq` pega a linha do card
// (`FOR SHARE OF m`) DEPOIS do `_core` (que trava os blocos): trazer o `FOR SHARE` para ANTES do `_core` inverte a ordem blocos -> modelos e abre o
// ciclo com excluir M.O. / Salvar dos servicos (deadlock). O teste de corrida olha so o estado no fim da chamada e passaria com a posicao antiga;
// este fixa a posicao pelo TEXTO da funcao viva (so leitura: `pg_get_functiondef`, nada grava).
import { describe, it, expect } from "vitest";
import { hasDb, withTx, um } from "./db";

describe.skipIf(!hasDb)("exp trava — ordem das travas do salvar_cq (FOR SHARE do card DEPOIS do _core)", () => {
  it("o FOR SHARE de modelos vem DEPOIS do _salvar_cq_core e ANTES da leitura da origem/enviado_cad (E3)", async () => {
    await withTx(async (c) => {
      const r = await um<{ def: string }>(
        c,
        `select pg_get_functiondef('public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)'::regprocedure) as def`,
      );
      // sem comentarios: a ordem que vale e a do codigo, nao a de uma frase
      const def = r.def.replace(/--[^\n]*/g, "");
      const iCore = def.indexOf("_salvar_cq_core(");
      const iShare = def.indexOf("FOR SHARE OF m");
      const iE3 = def.indexOf("_exp_recebimento_confirmado(");
      expect(iCore, "chamada do _core nao achada no salvar_cq").toBeGreaterThan(-1);
      expect(iShare, "FOR SHARE OF m nao achado no salvar_cq").toBeGreaterThan(-1);
      expect(iE3, "leitura da trava (E3) nao achada no salvar_cq").toBeGreaterThan(-1);
      expect(iShare, "o FOR SHARE do card tem de vir DEPOIS do _core (ordem blocos -> modelos)").toBeGreaterThan(iCore);
      expect(iE3, "a leitura da origem/enviado_cad (E3) tem de vir DEPOIS do FOR SHARE").toBeGreaterThan(iShare);
      // 1 so FOR SHARE do card: um segundo, antes do _core, derrubaria a ordem sem mudar a posicao do primeiro
      expect(def.match(/FOR SHARE OF m/g)?.length, "so um FOR SHARE OF m").toBe(1);
      // e a chave do CAD e a linha do CQ vem ANTES do _core (a fila do Confirmar com o Salvar dos servicos)
      const iAdv = def.indexOf("pg_advisory_xact_lock(hashtext(_cad_id::text))");
      const iCq = def.indexOf("FROM public.controle_qualidade q WHERE q.cad_id = _cad_id FOR UPDATE");
      expect(iAdv, "chave do CAD nao achada").toBeGreaterThan(-1);
      expect(iCq, "FOR UPDATE da linha do CQ nao achado").toBeGreaterThan(-1);
      expect(iAdv).toBeLessThan(iCq);
      expect(iCq).toBeLessThan(iCore);
    });
  });

  it("aplicar_simulacao_modelo (correcao final B): as chaves vem na ordem unica (card, depois cada CAD), a trava vem DEPOIS delas e ANTES do _core que grava o tecido e a grade", async () => {
    await withTx(async (c) => {
      const r = await um<{ def: string }>(c, `select pg_get_functiondef('public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)'::regprocedure) as def`);
      const def = r.def.replace(/--[^\n]*/g, "");
      const iCard = def.indexOf("pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text))");
      const iCad = def.indexOf("pg_advisory_xact_lock(hashtext(c.id::text))");
      const iTrava = def.indexOf("_exp_trava_exigir(c.id)");
      const iCore = def.indexOf("_aplicar_sim_no_modelo_core(");
      expect(iCard, "chave do card nao achada").toBeGreaterThan(-1);
      expect(iCad, "chave do CAD nao achada").toBeGreaterThan(iCard);
      expect(iTrava, "a trava tem de vir DEPOIS das 2 chaves (quem chega depois reavalia com o estado ja gravado)").toBeGreaterThan(iCad);
      expect(iCore, "o _core que grava vem por ultimo").toBeGreaterThan(iTrava);
      expect(def.match(/_exp_trava_exigir\(/g)?.length, "uma so chamada da trava").toBe(1);
    });
  });
});
