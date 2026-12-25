/**
 * "Mover para…" do selo da etapa no header do Sheet unificado (F3.1) com a chave LIGADA — funções PURAS.
 * Consome a F1 (`kanban-auto.ts`: tabela única de arraste) e a F2 (`kanban-auto-ui.ts`: textos). Com a chave
 * DESLIGADA vale `opcoesMoverHoje` (etapa-kanban.ts, regras do board de hoje).
 */
import { boardDaLoja, type Derivacao, type KanbanAutoConfig, type ModeloKanban } from "@/lib/kanban-auto";
import { labelDaColuna, notaMoverPara, rotulosDaFalta } from "@/lib/kanban-auto-ui";
import { OBRIG_VAZIA } from "@/lib/obrigatorios/gate";
import type { LimiteObrig } from "@/lib/obrigatorios/saida";
import type { ObrigConfig } from "@/lib/obrigatorios/regra";
import { destinoDropComObrig, moverDiretoPermitido, type ModeloObrig } from "@/lib/obrigatorios/saida-kanban";
import { modoDoDestino, podeEntrarHoje, type OpcaoMover } from "./etapa-kanban";

export function opcoesMoverAuto(o: {
  modelo: ModeloKanban;
  statusEfetivo: string | null;
  cfg: KanbanAutoConfig;
  cond: Record<string, boolean>;
  /** Campos obrigatórios (D9): a tabela de arraste COM o limite (`destinoDropComObrig`). Ausente = sem limite (o banco decide). */
  obrig?: ObrigConfig;
}): OpcaoMover[] {
  const obrig = o.obrig ?? OBRIG_VAZIA;
  return boardDaLoja(o.cfg)
    .filter((c) => c.key !== o.statusEfetivo)
    .map((c) => {
      const n = notaMoverPara(destinoDropComObrig(o.modelo as ModeloObrig, o.cfg, obrig, o.cond, c.key));
      return {
        key: c.key, label: c.label, nota: n.texto, bloqueada: n.bloqueada,
        ...(n.desabilitada ? { desabilitada: true } : {}),
        modo: modoDoDestino(c.key, o.modelo.origem, o.cfg),
      };
    });
}

/**
 * Mockup: "→ Próxima: Prova de Roupa I — falta: Data de Piloto I preenchida". Só p/ card automático.
 * Campos obrigatórios (Deploy E, revisão final, texto): com o `lim` do card (`limiteDoModelo`) o campo que SEGURA o card sai com o nome curto ("NCM", não "NCM preenchido" do catálogo do kanban),
 * o MESMO do selo do quadro, da faixa e do toast (`rotulosDaFalta`). Sem `lim`, ou falta de requisito, vale o rótulo do catálogo do kanban.
 */
export function proximaEtapa(d: Derivacao | null, cfg: KanbanAutoConfig, lim?: LimiteObrig | null): { coluna: string; falta: string } | null {
  if (!d || !d.derivavel || d.fixado || !d.primeiraFalha || d.faltando.length === 0) return null;
  return { coluna: labelDaColuna(d.primeiraFalha, boardDaLoja(cfg)), falta: rotulosDaFalta(d, lim).join(", ") };
}

/**
 * M5(b), fix round 1 — decisão PURA do `useMoverEtapa` (extraída p/ testar sem hook/Supabase).
 *  • Chave ligada: chama a RPC `kanban_mover` — `plano.tipo === "rpc"`, nenhum UPDATE local.
 *  • Bloqueado (chave desligada, `podeEntrarHoje` reprova): `plano.tipo === "bloqueado"` — nada é gravado.
 *  • Liberado (chave desligada): `plano.tipo === "update"` com o payload EXATO
 *    `{ status_desenvolvimento: para }` — nunca mais campos (nunca toca `motivo_cancelamento`).
 */
export type PlanoMover =
  | { tipo: "rpc"; modeloId: string; para: string }
  | { tipo: "bloqueado"; faltando: { label: string }[] }
  /** Campos obrigatórios (D9), chave desligada: o destino passa do limite do card — nada é gravado; `faltando` = as chaves dos campos vazios. */
  | { tipo: "bloqueado_obrig"; faltando: string[] }
  | { tipo: "update"; modeloId: string; payload: { status_desenvolvimento: string } };

export function planoMoverEtapa(o: {
  modeloId: string;
  para: string;
  origem: string | null;
  cfg: KanbanAutoConfig;
  cond: Record<string, boolean>;
  /** Os dois juntos ligam a trava dos obrigatórios na chave desligada (≡ o gatilho da gravação direta). Ausentes = como antes. */
  modelo?: ModeloObrig;
  obrig?: ObrigConfig;
}): PlanoMover {
  if (o.cfg.kanban_automatico) return { tipo: "rpc", modeloId: o.modeloId, para: o.para };
  if (o.modelo && o.obrig) {
    const dir = moverDiretoPermitido(o.modelo, o.cfg, o.obrig, o.cond, o.para);
    if (!dir.ok) return { tipo: "bloqueado_obrig", faltando: dir.faltam };
  }
  const chk = podeEntrarHoje({ origem: o.origem, para: o.para, cfg: o.cfg, cond: o.cond });
  if (!chk.ok) return { tipo: "bloqueado", faltando: chk.faltando };
  return { tipo: "update", modeloId: o.modeloId, payload: { status_desenvolvimento: o.para } };
}
