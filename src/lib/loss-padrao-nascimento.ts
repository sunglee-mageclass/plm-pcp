// loss-geral T9 — regras PURAS de "o % Loss padrão que ainda pode não ter chegado" (quem lê o padrão é `useLossPadrao`; quem usa são o "+ Novo",
// o "Criar vários cards" e o Salvar do card novo). Sem React, sem banco: dá para testar com relógio falso.

/** Teto da espera pelo padrão onde a linha nasce sem a pessoa ver (Salvar, lote): passou disso = tratado como erro de leitura (segue como hoje). */
export const TETO_LEITURA_PADRAO_MS = 3000;

/**
 * Espera `trabalho` por no máximo `ms`. Terminou antes → o valor dele; passou do teto OU o trabalho falhou → `seEstourar`. NUNCA rejeita
 * (quem espera o padrão no Salvar não pode ficar preso nem derrubar o Salvar por causa de uma leitura que não vem).
 */
export function comTeto<T>(trabalho: Promise<T>, ms: number, seEstourar: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const relogio = setTimeout(() => resolve(seEstourar), ms);
    trabalho.then(
      (valor) => {
        clearTimeout(relogio);
        resolve(valor);
      },
      () => {
        clearTimeout(relogio);
        resolve(seEstourar);
      },
    );
  });
}

/** A resposta do padrão com que a semente do "+ Novo" plantou os insumos do rascunho (`pronto` só depois de plantada). */
export type SementeLoss = { pronto: boolean; valor: number | undefined };

/**
 * Padrão que o SALVAR do card novo usa nos tecidos iniciais. Com a semente já plantada vale a MESMA resposta dos insumos do rascunho (padrão 5 →
 * tecidos 5; leitura que falhou → tecidos 0, como os insumos): nunca metade do card com o padrão e metade com 0, mesmo que a leitura tenha
 * funcionado só agora. Sem semente (não deveria ocorrer no Dialog, que trava o Salvar até ela) espera a leitura (`garantir`, com teto; erro = `undefined`).
 */
export async function lossParaOSalvar(
  semente: SementeLoss | undefined,
  garantir: (() => Promise<number | undefined>) | undefined,
): Promise<number | undefined> {
  if (semente?.pronto) return semente.valor;
  return garantir ? await garantir() : undefined;
}
