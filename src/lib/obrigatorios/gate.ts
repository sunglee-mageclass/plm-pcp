/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, Task 10B) — 3 peças pequenas que as telas usam ao ligar o limite (D9) ao kanban. PURO.
 *
 *  • `OBRIG_VAZIA` / `obrigDecidivel` — o padrão ÚNICO das telas: decidir com a config SÓ quando `pronto && !erro`; carregando ou com erro a tela não bloqueia nada e usa a
 *    config VAZIA, que dá o mesmo que a derivação de hoje (o banco decide). Prova: `obrigatorios-saida-kanban.test.ts` (`sem_config_igual_a_hoje`).
 *  • `gateDaDerivacao` — o gate por posição (REF, Enviar à Explosão) ≡ `_kanban_status_gate`: o alvo da derivação, também no card FIXADO. Recebe a derivação JÁ COM O TETO
 *    (`derivarComObrig`; o banco herda o teto, 7.5b). NÃO é `posicaoParaObrig`: ela devolve a coluna GRAVADA no card fixado (régua dos obrigatórios, 998500) e deixaria a tela
 *    mais apertada que o banco no gate (G5 de `GATE_CASOS`). Mora aqui, fora de `kanban-auto.ts`, para a busca do anti-drift (`sem_chamador_sem_teto`) ter UM lugar de chamada.
 */
import { statusParaGate, type Derivacao } from "../kanban-auto";
import { lerObrigConfig, type ObrigConfig } from "./regra";

/** A config "nada exigido": com ela `derivarComObrig`/`destinoDropComObrig`/`moverDiretoPermitido` devolvem o mesmo que o kanban de hoje. */
export const OBRIG_VAZIA: ObrigConfig = lerObrigConfig(null, null);

/** `useObrigConfig()` → a config com que a tela PODE decidir (`pronto && !erro`); senão a vazia. */
export function obrigDecidivel(e: { cfg: ObrigConfig; pronto: boolean; erro: boolean }): ObrigConfig {
  return e.pronto && !e.erro ? e.cfg : OBRIG_VAZIA;
}

/** ≡ `_kanban_status_gate`. `derivacao` vem de `derivarComObrig` (com o teto). Mesma conta e mesmos argumentos de `statusParaGate` (kanban-auto.ts). */
export function gateDaDerivacao(
  ligado: boolean,
  derivacao: Derivacao | null | undefined,
  statusAtual: string | null | undefined,
  statusPlanejamento?: string | null,
): string | null {
  return statusParaGate(ligado, derivacao, statusAtual, statusPlanejamento);
}
