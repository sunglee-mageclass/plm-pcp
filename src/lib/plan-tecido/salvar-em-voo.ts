// Salvar do Plan. Tecido — as 2 "perdas em silêncio" que a revisão final da E1 (I2, T9-M2/M3 do 1º ledger) pediu para fechar ANTES da prévia. PURO (sem React, sem rede), testado em
// `tests/unit/plan-tecido-salvar-em-voo.test.ts`; quem monta é o `PlanTecidoSheet`.
//
// (a) EDIÇÃO FEITA DURANTE O SALVAR (T9-M2). O `onSuccess` do Salvar zerava `dirty` e os slots tocados SEMPRE: o que a pessoa digitou enquanto a RPC corria ficava na tela sem "não salvo", era
//     apagado na re-semeadura e o botão Salvar ficava desligado. Agora o `mutationFn` abre um "SalvarEmVoo" (o contador de edições + os slots mexidos/removidos DEPOIS do instante em que o
//     payload foi montado); o `patch` (o ÚNICO funil de edição local) registra nele; o `onSuccess` pergunta o `desfechoDoSalvar`: nada mexido = limpo (como sempre); algo mexido = `dirty` fica
//     ligado e SÓ os slots mexidos em voo seguem "tocados" (o merge colaborativo por slot os protege da re-semeadura).
//
// (b) AÇÃO QUE CHAMA `ensureSaved` (T9-M3: Criar vaga vazia, Replicar, assistente de pedido, SlotOcHint). Quando o Salvar prévio PARA numa pergunta (o diálogo da sobra, ou o "tirar todas as cores"),
//     o `ensureSaved` devolvia `false` e a ação MORRIA calada — a pessoa confirmava, via "salvo", e o Replicar/pedido nunca acontecia. Agora `garantirSalvoComPortao` ESPERA o desfecho da pergunta
//     (promessa do "portão"): Confirmar salva de novo (`salvarAposConfirmar`) e, se salvou, devolve `true` (a ação segue); Cancelar devolve `false` (a ação não acontece). O pedido de "Criar
//     card(s)" tem o diálogo PRÓPRIO (origem "criar", `conduzirCriarCards`) e NÃO espera aqui.

// ───────────────────────────────────────────── (a) edição durante o Salvar ─────────────────────────────────────────────

/** O Salvar no ar: `seq` = o contador de edições no instante em que o payload foi montado; `tocados`/`removidos` = o que a pessoa mexeu DEPOIS disso (ids de slot). */
export type SalvarEmVoo = { seq: number; tocados: Set<string>; removidos: Set<string> };

export function novoSalvarEmVoo(seq: number): SalvarEmVoo {
  return { seq, tocados: new Set(), removidos: new Set() };
}

/** O `patch` avisa o Salvar em voo (se há) de cada slot mexido / removido / de volta (id que volta deixa de contar como removido). `voo` null = nenhum Salvar no ar. */
export function registrarEdicaoEmVoo(voo: SalvarEmVoo | null, e: { tocou?: string; removeu?: string; voltou?: string }): void {
  if (!voo) return;
  if (e.tocou) voo.tocados.add(e.tocou);
  if (e.removeu) voo.removidos.add(e.removeu);
  if (e.voltou) voo.removidos.delete(e.voltou);
}

/**
 * O que o `onSuccess` faz com `dirty` e com os slots tocados. `seqAgora` = o contador de edições AGORA (o do `patch`, síncrono — nada espera render).
 * limpo = ninguém editou desde o payload: `dirty` cai e os tocados/removidos zeram (o que acabou de ser gravado já É a base). Senão `dirty` FICA e só o que foi mexido em voo segue tocado/removido.
 */
export function desfechoDoSalvar(voo: SalvarEmVoo, seqAgora: number): { limpo: boolean; tocados: Set<string>; removidos: Set<string> } {
  const limpo = voo.seq === seqAgora;
  return limpo ? { limpo, tocados: new Set(), removidos: new Set() } : { limpo, tocados: new Set(voo.tocados), removidos: new Set(voo.removidos) };
}

// ───────────────────────────────────────────── (b) o portão da pergunta ─────────────────────────────────────────────

/** Quem espera o desfecho de uma pergunta (Confirmar → true | Cancelar/falha → false). Vários esperando = todos recebem o mesmo desfecho. */
export type PortaoDoDialogo = { esperar: () => Promise<boolean>; resolver: (ok: boolean) => void; pendente: () => boolean };

export function criarPortaoDoDialogo(): PortaoDoDialogo {
  const fila: Array<(ok: boolean) => void> = [];
  return {
    esperar: () => new Promise<boolean>((r) => { fila.push(r); }),
    resolver: (ok) => { for (const r of fila.splice(0)) r(ok); },
    pendente: () => fila.length > 0,
  };
}

/**
 * `ensureSaved`: garante o plano salvo antes de uma ação de servidor. Limpo = `true`. Salvou = `true`. O Salvar PAROU numa pergunta que o Confirmar/Cancelar resolvem (`perguntaDoSalvar`: o diálogo da sobra de origem
 * "salvar" ou o "tirar todas as cores") = ESPERA o desfecho no portão. Falhou por outro motivo (ou a pergunta é a do "Criar card(s)") = `false`, como sempre.
 */
export async function garantirSalvoComPortao(d: {
  sujo: () => boolean;
  salvar: () => Promise<unknown>;
  perguntaDoSalvar: () => boolean;
  portao: PortaoDoDialogo;
}): Promise<boolean> {
  if (!d.sujo()) return true;
  try {
    await d.salvar();
    return true;
  } catch {
    return d.perguntaDoSalvar() ? d.portao.esperar() : false;
  }
}

/**
 * O Confirmar da pergunta: salva de novo. Sem ninguém esperando no portão, é o "salva e segue" de sempre (o `onError` do Salvar trata a falha). Com `ensureSaved` esperando: salvou = desfecho `true`;
 * falhou e abriu OUTRA pergunta (mais uma vaga com sobra) = continua esperando (o Confirmar/Cancelar dela resolve); falhou por outro motivo = `false`.
 */
export async function salvarAposConfirmar(d: { salvar: () => Promise<unknown>; perguntaDoSalvar: () => boolean; portao: PortaoDoDialogo }): Promise<void> {
  if (!d.portao.pendente()) {
    try { await d.salvar(); } catch { /* o `onError` do Salvar já tratou (toast / nova pergunta) */ }
    return;
  }
  try {
    await d.salvar();
    d.portao.resolver(true);
  } catch {
    if (!d.perguntaDoSalvar()) d.portao.resolver(false);
  }
}
