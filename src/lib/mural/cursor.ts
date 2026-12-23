// Mural — a PRESENÇA AO VIVO (Task 13): a seta e o nome de quem está no mesmo quadro. Tudo PURO neste arquivo: sem DOM, sem React, sem Supabase (o canal é do hook `useCursoresAoVivo`; o desenho, do `CursoresAoVivo`).
// A posição que viaja é uma ÂNCORA (`@/lib/mural/ancora`: o painel/faixa + o deslocamento), não pixel: cada pessoa tem a sua janela, o seu zoom e o seu arrasto, e o quadro se reorganiza (peça nova, vaga, foto que carrega),
// então só "perto de qual bloco" é o mesmo para todos.
//  · O emissor é um LIMITE de envios (não uma espera): o 1º ponto sai na hora, depois no máximo 1 a cada 125 ms, e o envio atrasado leva sempre a ÚLTIMA posição. O timer é agendado UMA vez por janela (não reinicia a cada chamada),
//    senão o mouse sempre mexendo nunca enviaria nada.
//  · Quem para de mexer some em 5 s (`limparCursoresParados`): a seta parada de uma aba esquecida não fica no quadro para sempre.
//  · O que chega pela rede nunca é confiável: `lerAncora` só aceita uma âncora bem formada.
import type { Ancora } from "./ancora";
import { CHART_CATEGORICAL } from "@/lib/chart-colors";

/** Intervalo mínimo entre dois envios: 8 por segundo. */
export const INTERVALO_CURSOR_MS = 125;
/** Depois de tanto tempo sem receber posição nova, a seta de quem parou some. */
export const CURSOR_PARADO_MS = 5000;

/** Um cursor de OUTRA aba. `chave` = a chave de presença (`userId::abaId`; 2 abas da mesma pessoa = 2 setas), `visto` = a hora (`Date.now()`) em que ESTA aba recebeu a última posição — nunca a hora do remetente. */
export type CursorRemoto = { chave: string; userId: string; nome: string; ancora: Ancora; visto: number };

/**
 * Envia a posição com limite de ritmo. `enviar` é chamado com o 1º ponto na hora e depois no máximo 1 vez a cada `INTERVALO_CURSOR_MS`, sempre com a posição mais recente (as do meio se perdem, o último ponto nunca).
 * `cancelar` descarta o que estava pendente (sem enviar) e para o timer: o emissor continua usável depois. `agora` é o relógio (padrão `Date.now()`; os testes injetam o deles).
 */
export function criarEmissorCursor(enviar: (a: Ancora) => void, agora: () => number = () => Date.now()): { mover(a: Ancora): void; cancelar(): void } {
  let ultimoEnvio = Number.NEGATIVE_INFINITY;
  let pendente: Ancora | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const despachar = (a: Ancora) => { ultimoEnvio = agora(); enviar(a); };
  const descarregar = () => {
    timer = null;
    const a = pendente;
    pendente = null;
    if (a) despachar(a);
  };

  return {
    mover(a) {
      const t = agora();
      if (timer === null && t - ultimoEnvio >= INTERVALO_CURSOR_MS) { pendente = null; despachar(a); return; }
      pendente = a;
      // um timer só por janela: as chamadas seguintes só trocam o ponto pendente
      if (timer === null) timer = setTimeout(descarregar, Math.max(0, INTERVALO_CURSOR_MS - (t - ultimoEnvio)));
    },
    cancelar() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pendente = null;
    },
  };
}

/** Tira os cursores que passaram de `CURSOR_PARADO_MS` sem posição nova (exatamente 5 s ainda fica). Ninguém saiu = devolve a MESMA lista (quem a guarda em estado não redesenha à toa). Não altera a lista de entrada. */
export function limparCursoresParados(lista: CursorRemoto[], agora: number): CursorRemoto[] {
  const vivos = lista.filter((c) => agora - c.visto <= CURSOR_PARADO_MS);
  return vivos.length === lista.length ? lista : vivos;
}

/** Tamanho máximo aceito para a chave de uma âncora vinda da rede (`faixa:`/`sub:` + id é bem menor). */
const MAX_CHAVE_ANCORA = 200;

/** A âncora que chegou pela rede, ou `null` se não for uma âncora bem formada (chave texto não vazia e curta, `dx`/`dy` números finitos). Devolve só os 3 campos. */
export function lerAncora(x: unknown): Ancora | null {
  if (typeof x !== "object" || x === null) return null;
  const { chave, dx, dy } = x as Record<string, unknown>;
  if (typeof chave !== "string" || chave === "" || chave.length > MAX_CHAVE_ANCORA) return null;
  if (typeof dx !== "number" || typeof dy !== "number" || !Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  return { chave, dx, dy };
}

/** O userId de uma chave de presença `userId::abaId` (sem `::`, a própria chave). */
export const userIdDaChave = (chave: string): string => chave.split("::")[0];

/** Hash estável (FNV-1a 32 bits) de um texto: a mesma pessoa tem a mesma cor em qualquer sessão e aparelho. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** A cor da seta de uma pessoa: uma das categóricas do tema (`CHART_CATEGORICAL`, o índice vem do userId — a mesma pessoa em 2 abas tem a mesma cor). */
export function corDoCursor(userId: string): string {
  return CHART_CATEGORICAL[hash(userId) % CHART_CATEGORICAL.length];
}
