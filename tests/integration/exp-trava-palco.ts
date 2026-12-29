/**
 * Recebimento confirmado trava as etapas anteriores (Deploy F / 71o, migration 20261231999930): ferramenta LEVE de PALCO para as suites antigas que confirmam o CQ de um produto INTERNO pelo `salvar_cq`.
 *
 * Desde a 999930 a PASSAGEM para confirmado so vale (E3, `exp_pre_nao_finalizado:`) com o card enviado ao corte (`modelos.enviado_cad`), o corte enviado (`cad.enviado_corte`) e todos os servicos ate a costura
 * finalizados (`data_entregue`, enviada > 0 e recebida OU defeito > 0; a recebida e o defeito que o proprio Salvar grava contam). Os palcos antigos montavam um CQ confirmado sem isso (classe C do relatorio da Tarefa 2):
 * em vez de afrouxar a conferencia, o palco passa a cumprir as condicoes. Quem quer justamente "confirmado sem o pre finalizado" monta o estado por INSERT direto (como o caso Elara de `exp-trava.test.ts`).
 *
 * So dados de palco, como dono do banco (sem JWT), dentro da transacao do teste. Modulo leve de proposito (so `pg` e `db`): qualquer suite pode importa-lo sem puxar o palco da frente.
 */
import type { Client } from "pg";
import { semJwt } from "./db";

/**
 * Deixa o CAD pronto para o `salvar_cq` CONFIRMAR um produto interno: o card enviado ao corte, o corte enviado e a data de entrega nos servicos ate a costura ativos que ainda nao a tem.
 * NAO inventa quantidade: o servico precisa ja ter enviada > 0 (na linha ou na grade por tamanho destrinchada) e recebida/defeito (ou o Salvar do CQ os grava).
 * Chame DEPOIS de criar os servicos e ANTES do Confirmar. Idempotente.
 */
export async function liberaConfirmarCq(c: Client, cadId: string): Promise<void> {
  await semJwt(c, async () => {
    await c.query("UPDATE public.modelos SET enviado_cad = true WHERE id = (SELECT modelo_id FROM public.cad WHERE id = $1) AND enviado_cad IS NOT TRUE", [cadId]);
    await c.query("UPDATE public.cad SET enviado_corte = true WHERE id = $1 AND enviado_corte IS NOT TRUE", [cadId]);
    await c.query(
      `UPDATE public.producao_terceirizados pt SET data_entregue = DATE '2026-12-01'
        WHERE pt.cad_id = $1 AND pt.ativo IS DISTINCT FROM false AND pt.data_entregue IS NULL
          AND coalesce((SELECT ct.etapa FROM public.categorias_terceirizado ct WHERE ct.id = pt.categoria_terceirizado_id), 'ate_costura') = 'ate_costura'`,
      [cadId],
    );
  });
}
