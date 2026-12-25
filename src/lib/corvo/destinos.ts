/**
 * CORVO (Fase 1) — destinos possíveis de um card e o que falta para cada um (desenho §5.1; plano T1).
 *
 * PURO (zero React, zero Supabase) e SEM CONTA PRÓPRIA: nenhum requisito é recalculado aqui. O corvo só CONSOME a
 * mesma conta do quadro — `faltandoPara`/`entradaParaDerivacao` (`kanban-auto.ts`) e `destinoDropComObrig` (`obrigatorios/saida-kanban.ts`, chave LIGADA) e
 * `podeEntrarHoje` (`etapa-kanban.ts`) + `moverDiretoPermitido` (`obrigatorios/saida-kanban.ts`, chave DESLIGADA) — para que a lista dele nunca
 * discorde do "Mover para…" nem do arraste. Nenhuma régua, limite ou veredito de campo obrigatório nasce aqui (Deploy E, Task 10C): o corvo só LÊ o que
 * `destinoDropComObrig`/`moverDiretoPermitido`/`limiteDoModelo` devolvem.
 *
 * PRÉ-CONDIÇÃO: só chamar com o card NO KANBAN (Ordem de Criação enviada e não lançado — `useFichaKanban.noKanban`/`condProntas`). Fora
 * disso o quadro não deriva nada e `destinoDrop` devolve `fixar` para tudo: a lista sairia "pronto, pode arrastar" para um card que nem está
 * no quadro. O guarda mora no chamador (T2/T5), não aqui (a função é fiel ao quadro).
 *
 * Quais colunas entram na lista (`atual` = coluna efetiva do card):
 *   (a) `transicoes[atual]` (config da loja, Fase 2) existindo e não vazia → só essas, filtradas ao fluxo do modelo;
 *   (b) senão: `atual` fora do fluxo ou coluna MANUAL → todas as colunas do fluxo menos a atual (card parado em Standby/Ajuste/…);
 *       `atual` automática → as colunas À FRENTE dela no fluxo + TODAS as manuais do fluxo (onde estiverem), menos a atual.
 * Grupos: `seguir` = candidatas COM requisito (`!colunaManual`); `manuais` = as sem (o corvo só lista, nunca sugere) — "mover à mão" é
 * para saídas LATERAIS (Ajuste/Standby/Cancelado/Reprovado), então a `entrada` (1ª coluna do fluxo, o piso) NUNCA entra em `manuais`
 * (voltar ao início do fluxo não é saída lateral; decisão do dono/coordenador, 18/dez). Com requisito próprio ela segue em `seguir`.
 *
 * Chave ligada: `acao` = `destinoDropComObrig(...).acao` e `faltando` = `faltandoPara(...)` SÓ quando o quadro bloqueia por falta
 * (`bloquear_faltando`) — destino que o quadro aceita (soltar/fixar) tem `faltando: []` (nunca "faltam 0": o corvo diz "pode soltar").
 *   • [Task 10C, campo obrigatório] `bloquear_obrigatorio` (destino ALÉM do teto) FICA na lista, com `obrigFaltando` = os campos que seguram o card; `faltando` =
 *     os requisitos do kanban que também faltam (`[]` em coluna MANUAL: `faltandoPara` ali devolve os requisitos das automáticas anteriores, que o quadro não exige
 *     para fixar numa manual). Voltar para uma coluna até o limite e o Reprovado são livres (D9): nunca têm `obrigFaltando`.
 *   • [I-1] o corvo nunca oferece um destino que não leva a lugar nenhum: ação `nada` NUNCA vira destino; `bloquear_obrigatorio` numa coluna que ELA MESMA está até o
 *     limite (`moverDiretoPermitido().ok`) veio do "soltar" cortado pelo teto, não do destino — também sai (o destino de verdade, além do teto, já aparece bloqueado).
 *   • `obrigNoLimite` (R4(b)) = os campos que seguram o card ONDE ELE ESTÁ (`limiteDoModelo().faltam`), só com o card parado na coluna do limite ou depois dela — e nunca com o card EM Reprovado (a saída dele é livre).
 *   • [RF-2] `bloquear_ja_cumprida` SAI de AMBOS os grupos: o quadro não aceitaria o arraste (estendido de `seguir`
 *     aos dois grupos, aceito pelo coordenador; hoje, com a `entrada` fora de `manuais`, só `seguir` é alcançado na prática).
 *   • [RF-1] `soltar` FICA em `seguir` (com `faltando: []`): card fixado em coluna manual solta de volta para a posição derivada.
 *   • [I-2] o destino é a coluna ONDE O CARD POUSA (`pousa_em` = `destinoDrop().status`): soltar o card fixado sobre `a` ou sobre `b` o deixa
 *     em `b` (a posição derivada), então os `soltar` que pousam na mesma coluna viram UM destino só (a coluna de pouso; ★ e texto valem
 *     para ela) — o corvo nunca oferece uma coluna onde o card não vai parar. Se a coluna de pouso não está entre as candidatas (ex.:
 *     `transicoes` não a lista), o destino some: oferecer a origem mentiria e oferecer a de pouso furaria a config da loja.
 *   • `fora_do_fluxo` nunca ocorre aqui (as candidatas saem do próprio fluxo); só `bloquear_ja_cumprida` precisa ser filtrado.
 * Chave desligada: `faltando` = chaves de `podeEntrarHoje(...)` e `acao` = `bloquear_faltando` | `fixar`; além disso `moverDiretoPermitido(...)` com `ok: false`
 * dá `obrigFaltando` = `faltam` e `acao = "bloquear_obrigatorio"`.
 * `seguir` ordenado pelo TOTAL do que falta (`obrigFaltando` + os de `faltando` que não estão em `obrigFaltando`), crescente (empate: ordem do fluxo); ★ (`estrela`) só no 1º de `seguir`.
 */
import {
  boardDaLoja, colunaManual, entradaParaDerivacao, faltandoPara, fluxoDoModelo, normKey, reqsDoModelo,
  type AcaoDrop, type KanbanAutoConfig,
} from "@/lib/kanban-auto";
import { labelDaColuna } from "@/lib/kanban-auto-ui";
import { OBRIG_VAZIA } from "@/lib/obrigatorios/gate";
import type { ObrigConfig } from "@/lib/obrigatorios/regra";
import { destinoDropComObrig, limiteDoModelo, moverDiretoPermitido, type ModeloObrig } from "@/lib/obrigatorios/saida-kanban";
import { podeEntrarHoje } from "@/components/planejamento/planejamento-detail/ficha/etapa-kanban";

/**
 * `faltando` só vem PREENCHIDO quando o quadro BLOQUEIA o destino por falta (`acao === "bloquear_faltando"`); destino que o quadro aceita
 * (`soltar` | `fixar` | `nada`) tem `faltando: []`. Motivo: para `seguir` é idêntico a `faltandoPara(entrada, key)`, mas numa coluna MANUAL
 * (stand_by, reprovado) `faltandoPara` ainda devolve os requisitos das automáticas anteriores com `acao: "fixar"` — a lista diria "falta x,y"
 * para uma coluna que o quadro deixa fixar sem requisito, e a fala da T2 ("Pronto! Pode arrastar o card para X", que exige contador 0)
 * nunca apareceria. Decisão do coordenador, 18/dez.
 */
export type DestinoCorvo = {
  /** A coluna de destino = a coluna onde o card POUSA (`=== pousa_em`; ver [I-2] no cabeçalho). */
  key: string;
  label: string;
  faltando: string[];
  acao: AcaoDrop;
  /** Coluna onde o card fica depois da ação: `destinoDropComObrig().status` no `soltar` (a posição derivada, já com o teto); nos demais, a própria `key`. */
  pousa_em: string;
  estrela: boolean;
  /** Campos obrigatórios (Task 10C): as chaves dos obrigatórios vazios que impedem ESTE destino; `[]` = nenhum (voltar e Reprovado são livres, D9). */
  obrigFaltando: string[];
};
/**
 * O que falta para chegar ao destino, CONTADO UMA VEZ por chave: os obrigatórios + os requisitos do kanban que não são os mesmos campos. É o que ordena `seguir` e o que a janela
 * mostra ("falta 1" / "faltam N" / "pronto"): destino além do teto tem `faltando: []` e só `obrigFaltando`, e NUNCA pode aparecer como "pronto".
 */
export function totalDoDestino(d: Pick<DestinoCorvo, "faltando" | "obrigFaltando">): number {
  return d.obrigFaltando.length + d.faltando.filter((k) => !d.obrigFaltando.includes(k)).length;
}

export type DestinosCorvo = {
  seguir: DestinoCorvo[];
  manuais: DestinoCorvo[];
  atual: string | null;
  /** Campos obrigatórios (Task 10C, R4(b)): as chaves dos obrigatórios vazios que seguram o card ONDE ELE ESTÁ; `[]` = nenhum (ou o card ainda está antes do limite). */
  obrigNoLimite: string[];
};

/** Keys do fluxo que o card pode alcançar a partir de `atual`, NA ORDEM do fluxo (regra (a)/(b) do cabeçalho). */
function candidatasDoFluxo(
  fluxo: string[],
  reqs: Record<string, string[]>,
  atual: string | null,
  transicoes: Record<string, string[]> | undefined,
): string[] {
  // `Object.hasOwn`: uma coluna chamada `constructor`/`hasOwnProperty` não pode herdar do protótipo (`Object` tem `length` 1 e `new Set(Object)` estoura)
  const listadas = atual != null && transicoes && Object.hasOwn(transicoes, atual) ? transicoes[atual] : undefined;
  if (listadas && listadas.length > 0) {
    const permitidas = new Set(listadas);
    return fluxo.filter((k) => k !== atual && permitidas.has(k));
  }
  const idxAtual = atual != null ? fluxo.indexOf(atual) : -1;
  if (idxAtual < 0 || colunaManual(atual as string, reqs)) return fluxo.filter((k) => k !== atual);
  return fluxo.filter((k, i) => k !== atual && (i > idxAtual || colunaManual(k, reqs)));
}

export function destinosDoCorvo(o: {
  modelo: ModeloObrig;
  cfg: KanbanAutoConfig;
  cond: Record<string, boolean>;
  statusEfetivo: string | null;
  /** `kanban_transicoes` da loja (a Fase 2 liga o fio; a Fase 1 passa `{}`/`undefined`). */
  transicoes?: Record<string, string[]>;
  /** Campos obrigatórios (Task 10C): a config da loja JÁ pronta e sem erro (quem chama decide isso). Ausente ou sem campo ativo = o resultado de antes. */
  obrig?: ObrigConfig;
}): DestinosCorvo {
  const { modelo, cfg, cond } = o;
  const obrig = o.obrig ?? OBRIG_VAZIA;
  const atual = o.statusEfetivo ?? null;
  const fluxo = fluxoDoModelo(modelo.origem, cfg).map((c) => c.key);
  const { reqs } = reqsDoModelo(modelo.origem, cfg);
  const board = boardDaLoja(cfg);
  const entrada = cfg.kanban_automatico ? entradaParaDerivacao(modelo, cfg, cond) : null;

  const candidatas = candidatasDoFluxo(fluxo, reqs, atual, o.transicoes);
  const permitidas = new Set(candidatas);
  // um destino por COLUNA DE POUSO: o Map colapsa os `soltar` que pousam na mesma coluna (sobre `a` ou sobre `b` ⇒ ambos em `b` ⇒ um destino só)
  const porPouso = new Map<string, { d: DestinoCorvo; manual: boolean }>();
  for (const key of candidatas) {
    let acao: AcaoDrop;
    let faltando: string[];
    let obrigFaltando: string[] = [];
    let pousaEm = key;
    if (entrada) {
      const drop = destinoDropComObrig(modelo, cfg, obrig, cond, key);
      acao = drop.acao;
      // o quadro recusa (o card já passou da coluna) ou não faz nada (o card já está onde pousaria): o corvo não oferece o que o arraste não aceitaria [RF-2] / [I-1 (i)]
      if (acao === "bloquear_ja_cumprida" || acao === "nada") continue;
      if (acao === "bloquear_obrigatorio") {
        // [I-1 (ii)] coluna que ELA MESMA está até o limite: o bloqueio veio do "soltar" cortado pelo teto, não do destino (o destino de verdade, além do teto, já aparece bloqueado)
        if (moverDiretoPermitido(modelo, cfg, obrig, cond, key).ok) continue;
        obrigFaltando = drop.faltando;
        faltando = colunaManual(key, reqs) ? [] : faltandoPara(entrada, key);
      } else {
        if (acao === "soltar" && drop.status) pousaEm = drop.status;
        faltando = acao === "bloquear_faltando" ? faltandoPara(entrada, key) : [];
      }
    } else {
      faltando = podeEntrarHoje({ origem: modelo.origem, para: key, cfg, cond }).faltando.map((c) => c.key);
      acao = faltando.length > 0 ? "bloquear_faltando" : "fixar";
      const mover = moverDiretoPermitido(modelo, cfg, obrig, cond, key);
      if (!mover.ok) {
        obrigFaltando = mover.faltam;
        acao = "bloquear_obrigatorio";
      }
    }
    if (!permitidas.has(pousaEm)) continue; // pousaria numa coluna que a lista não permite (ex.: fora de `transicoes`)
    const manual = colunaManual(pousaEm, reqs);
    if (manual && pousaEm === fluxo[0]) continue; // a entrada (piso) nunca é "mover à mão"
    porPouso.set(pousaEm, { d: { key: pousaEm, label: labelDaColuna(pousaEm, board), faltando, acao, pousa_em: pousaEm, estrela: false, obrigFaltando }, manual });
  }

  // na ordem do fluxo (a coluna de pouso, não a de origem); o sort é estável: empate no total mantém essa ordem
  const avaliadas = fluxo.filter((k) => porPouso.has(k)).map((k) => porPouso.get(k)!);
  const seguir = avaliadas.filter((x) => !x.manual).map((x) => x.d).sort((a, b) => totalDoDestino(a) - totalDoDestino(b));
  if (seguir.length > 0) seguir[0].estrela = true;
  const manuais = avaliadas.filter((x) => x.manual).map((x) => x.d);

  // R4(b): os campos que seguram o card ONDE ELE ESTÁ — só com o card parado na coluna do limite ou depois dela (antes dela, o que falta é caminho, não trava).
  // Card EM Reprovado: nunca. A saída dele é livre até o limite (D9, I-A) e `limiteDoModelo` o conta como a 1ª coluna; o índice real do Reprovado no fluxo cairia "depois do limite"
  // na comparação abaixo e o corvo avisaria "Para sair desta etapa" de um campo que não o segura.
  const lim = limiteDoModelo(modelo, cfg, obrig, cond);
  let obrigNoLimite: string[] = [];
  const emReprovado = atual !== null && normKey(atual) === "reprovado";
  if (!emReprovado && lim.limite !== null && lim.faltam.length > 0) {
    const iAtual = atual !== null ? fluxo.indexOf(normKey(atual)) : -1;
    const iLimite = fluxo.indexOf(normKey(lim.limite));
    if (iAtual >= 0 && iLimite >= 0 && iAtual >= iLimite) obrigNoLimite = [...lim.faltam];
  }
  return { seguir, manuais, atual, obrigNoLimite };
}
