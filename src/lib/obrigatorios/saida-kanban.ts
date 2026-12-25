/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a) — o LIMITE (D9) ligado ao kanban automático. PURO: recebe o card, a config do kanban, a config dos obrigatórios
 * e o mapa de condições, e devolve o que o banco devolveria.
 *
 * ⚠️ ESPELHO de: `_kanban_derivar_lote` (derivação já recortada no limite) → `derivarComObrig`; `_obrig_posicoes` → `posicaoParaObrig`; a posição do envio de
 * `_obrig_faltas_envio` (a mais adiantada entre `_obrig_posicoes` e `_kanban_status_gate`) → `posicaoEnvioParaObrig`; `kanban_mover` (migrations 998500) → `destinoDropComObrig`;
 * o gatilho de gravação direta (996000/998500: limite pelo status de ANTES, `_obrig_destino_ok`) → `moverDiretoPermitido`. O anti-drift contra o banco vivo é
 * tests/integration/obrig-anti-drift.test.ts. Ao mudar um lado, mude o outro.
 *
 * Sem obrigatório ativo as funções devolvem o mesmo que `derivarModelo` / `destinoDrop` / `statusParaGate` de `kanban-auto.ts`.
 *
 * ⚠️ DE PROPÓSITO a tela é MAIS PERMISSIVA que o banco no card SEM Ordem de Criação e no já LANÇADO: aqui o limite é "sem limite" (o card não aparece no quadro e nenhuma tela
 * muda o status dele); o banco (kanban_mover e o gatilho da gravação direta) julga esses cards também e recusa além do limite. Quem decide é sempre o banco.
 */
import {
  destinoDrop, entradaParaDerivacao, normKey, statusDerivado, statusParaGate,
  type Derivacao, type DestinoDrop, type KanbanAutoConfig, type ModeloKanban,
} from "../kanban-auto";
import { colunasEfetivas, fluxoDaOrigem, type ObrigConfig } from "./regra";
import { caparDerivacao, destinoOk, limiteObrig, type LimiteObrig } from "./saida";

/** O card como o kanban o vê + o status do Planejamento (Reprovado no Planejamento também tira o card de qualquer posição). */
export type ModeloObrig = ModeloKanban & { status_planejamento?: string | null };

const semLimite = (): LimiteObrig => ({ limite: null, faltam: [] });

/** O fluxo do card (chaves das colunas, na ordem). */
function fluxoDo(modelo: ModeloObrig, cfg: KanbanAutoConfig, cond: Record<string, boolean>): string[] {
  return entradaParaDerivacao(modelo, cfg, cond).fluxo;
}

/**
 * O limite do card: a coluna mais adiantada a que ele pode ir e os campos que faltam até lá. `{ limite: null, faltam: [] }` sem obrigatório ativo no fluxo do card,
 * e para o card sem Ordem de Criação ou já lançado (ver o aviso do cabeçalho). `modelo.status_desenvolvimento` é o status de ANTES (o gravado).
 */
export function limiteDoModelo(modelo: ModeloObrig, cfg: KanbanAutoConfig, obrig: ObrigConfig, cond: Record<string, boolean>): LimiteObrig {
  const entrada = entradaParaDerivacao(modelo, cfg, cond);
  if (!entrada.derivavel) return semLimite();
  const colunas = colunasEfetivas(obrig, fluxoDaOrigem(modelo.origem), entrada.fluxo);
  if (Object.keys(colunas).length === 0) return semLimite();
  return limiteObrig(entrada.fluxo, colunas, entrada.cond, modelo.status_desenvolvimento);
}

/** ≡ a derivação de `_kanban_derivar_lote` com a regra ligada: `caparDerivacao(derivarModelo(...), fluxo, limite, reqs)`, com os MESMOS `reqs` de `entradaParaDerivacao` (R6). */
export function derivarComObrig(modelo: ModeloObrig, cfg: KanbanAutoConfig, obrig: ObrigConfig, cond: Record<string, boolean>): Derivacao {
  const entrada = entradaParaDerivacao(modelo, cfg, cond);
  return caparDerivacao(statusDerivado(entrada), entrada.fluxo, limiteDoModelo(modelo, cfg, obrig, cond), entrada.reqs);
}

/**
 * ≡ `_obrig_posicoes`: a POSIÇÃO DE ANTES do card, a que a régua dos obrigatórios usa nas gravações (Sheet, Editar em massa, Importar, Integração). Em ordem:
 * sem Ordem de Criação = null; Reprovado (Desenvolvimento OU Planejamento) = null; chave do kanban automático desligada = o status gravado; card FIXADO a mão numa
 * coluna manual = o status gravado (a mesma coluna que a gravação direta e o gatilho usam); senão a posição derivada JÁ COM O TETO (`alvo` de `derivarComObrig`).
 * ⚠️ Nunca troque por `statusParaGate` sem o teto. Nos botões de ENVIO use `posicaoEnvioParaObrig`.
 */
export function posicaoParaObrig(modelo: ModeloObrig, cfg: KanbanAutoConfig, obrig: ObrigConfig, cond: Record<string, boolean>): string | null {
  const gravado = modelo.status_desenvolvimento ?? null;
  if (modelo.ordem_criacao_enviada !== true) return null;
  if (normKey(modelo.status_desenvolvimento) === "reprovado" || normKey(modelo.status_planejamento) === "reprovado") return null;
  if (!cfg.kanban_automatico) return gravado;
  const d = derivarComObrig(modelo, cfg, obrig, cond);
  if (d.derivavel && d.alvo !== null) return d.fixado ? gravado : d.alvo;
  return gravado;
}

/**
 * A posição do ENVIO à Explosão/PCP (≡ a de `_obrig_faltas_envio`, migration 998500): a MAIS ADIANTADA, no fluxo do card, entre `posicaoParaObrig` e a posição do gate do kanban
 * (`statusParaGate` sobre a derivação COM o teto) — o portão do envio usa o gate, então o card fixado ANTES da coluna que exige o campo não passa com ele vazio.
 * `null` = Reprovado = nada exigido. O card SEM Ordem de Criação (fora do kanban) é julgado pela coluna GRAVADA, como o banco o faz (ruling do coordenador: a prévia do envio
 * julga como o banco); Reprovado no Planejamento segue sem posição.
 */
export function posicaoEnvioParaObrig(modelo: ModeloObrig, cfg: KanbanAutoConfig, obrig: ObrigConfig, cond: Record<string, boolean>): string | null {
  const pos = posicaoParaObrig(modelo, cfg, obrig, cond);
  let escolhida: string | null;
  if (pos === null) {
    escolhida = modelo.ordem_criacao_enviada !== true && normKey(modelo.status_planejamento) !== "reprovado" ? (modelo.status_desenvolvimento ?? null) : null;
  } else {
    const gate = statusParaGate(cfg.kanban_automatico, derivarComObrig(modelo, cfg, obrig, cond), modelo.status_desenvolvimento, modelo.status_planejamento);
    const fluxo = fluxoDo(modelo, cfg, cond);
    // 1-based, 0 = fora do fluxo (≡ `coalesce(array_position(...), 0)`)
    const ordem = (c: string | null): number => fluxo.indexOf(normKey(c)) + 1;
    escolhida = ordem(gate) > ordem(pos) ? gate : pos;
  }
  const n = normKey(escolhida);
  return n === "" || n === "reprovado" ? null : escolhida;
}

/**
 * ≡ `kanban_mover` (migration 998500), na mesma ORDEM:
 *  1. destino além do limite → `bloquear_obrigatorio` com os campos que faltam, SEM consultar `destinoDrop` e SEM comparar o destino com a posição atual (é o que segura o card que
 *     sai do Reprovado para além do teto, I-A); o `status` devolvido é o ATUAL;
 *  2. senão `destinoDrop` sobre a derivação SEM teto (a conta pura do banco);
 *  3. se for `soltar`, o status é o `alvo` COM o teto (`derivarComObrig`); se esse alvo é a própria coluna do card (fixado NO teto ou DEPOIS dele) e ainda falta campo, a resposta é
 *     `bloquear_obrigatorio` (nunca um `nada` calado quando é o obrigatório que segura o card); sem falta, vira `nada`.
 */
export function destinoDropComObrig(modelo: ModeloObrig, cfg: KanbanAutoConfig, obrig: ObrigConfig, cond: Record<string, boolean>, para: string): DestinoDrop {
  const entrada = entradaParaDerivacao(modelo, cfg, cond);
  const atual = modelo.status_desenvolvimento ?? null;
  const lim = limiteDoModelo(modelo, cfg, obrig, cond);
  if (!destinoOk(entrada.fluxo, lim.limite, para)) return { acao: "bloquear_obrigatorio", status: atual, faltando: lim.faltam };
  const d = destinoDrop(entrada, para);
  if (d.acao !== "soltar") return d;
  const alvo = derivarComObrig(modelo, cfg, obrig, cond).alvo;
  if (normKey(alvo) === normKey(atual)) {
    return lim.faltam.length > 0 ? { acao: "bloquear_obrigatorio", status: atual, faltando: lim.faltam } : { acao: "nada", status: atual, faltando: [] };
  }
  return { acao: "soltar", status: alvo, faltando: [] };
}

/**
 * Mover um card SEM o motor (chave do kanban automático desligada: a pessoa escolhe a coluna e a tela grava direto): cabe até o limite? ≡ o gatilho da gravação direta
 * (limite pelo status de ANTES + `_obrig_destino_ok`). `faltam` = os campos que seguram o card.
 */
export function moverDiretoPermitido(modelo: ModeloObrig, cfg: KanbanAutoConfig, obrig: ObrigConfig, cond: Record<string, boolean>, para: string): { ok: true } | { ok: false; faltam: string[] } {
  const lim = limiteDoModelo(modelo, cfg, obrig, cond);
  return destinoOk(fluxoDo(modelo, cfg, cond), lim.limite, para) ? { ok: true } : { ok: false, faltam: lim.faltam };
}

