// Mural — a PRESENÇA AO VIVO (Task 13): a seta e o nome de quem está no mesmo quadro. Tudo PURO neste arquivo: sem DOM, sem React, sem Supabase (o canal é do hook `useCursoresAoVivo`; o desenho, do `CursoresAoVivo`).
// A posição que viaja é uma ÂNCORA (`@/lib/mural/ancora`: o painel/faixa + o deslocamento), não pixel: cada pessoa tem a sua janela, o seu zoom e o seu arrasto, e o quadro se reorganiza (peça nova, vaga, foto que carrega),
// então só "perto de qual bloco" é o mesmo para todos.
//  · O emissor é um LIMITE de envios (não uma espera): o 1º ponto sai na hora, depois no máximo 1 a cada 125 ms, e o envio atrasado leva sempre a ÚLTIMA posição. O timer é agendado UMA vez por janela (não reinicia a cada chamada),
//    senão o mouse sempre mexendo nunca enviaria nada.
//  · Quem para de mexer some em 5 s (`CURSOR_PARADO_MS`; no hook, quem poda é `podarPosicoes`): a seta parada de uma aba esquecida não fica no quadro para sempre.
//  · O que chega pela rede nunca é confiável: `lerAncora` só aceita uma âncora bem formada, `chavePresencaValida` só aceita a chave `userId::abaId` no formato que o próprio hook gera, e o mapa de posições de quem recebe
//    tem expiração (`podarPosicoes`, com ou sem nome) e teto duro de entradas (`guardarPosicao`: atualiza no lugar, a ordem é a de 1ª aparição; acima do teto sai a de menor `visto`): uma chave que nunca aparece na presença não enche a memória nem fica para sempre.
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

/** Passou de `CURSOR_PARADO_MS` sem posição nova? Exatamente 5 s ainda não passou. */
const parado = (visto: number, agora: number): boolean => agora - visto > CURSOR_PARADO_MS;

/** Tira os cursores que passaram de `CURSOR_PARADO_MS` sem posição nova (exatamente 5 s ainda fica). Ninguém saiu = devolve a MESMA lista (quem a guarda em estado não redesenha à toa). Não altera a lista de entrada. O hook NÃO a chama (poda o mapa de posições por `podarPosicoes`); fica como helper puro de lista, com teste. */
export function limparCursoresParados(lista: CursorRemoto[], agora: number): CursorRemoto[] {
  const vivos = lista.filter((c) => !parado(c.visto, agora));
  return vivos.length === lista.length ? lista : vivos;
}

/** No máximo tantas posições guardadas por quem recebe (a loja inteira cabe folgada; o que passar disso é lixo ou ataque). */
export const MAX_POSICOES = 100;

/** Poda o mapa de posições de quem recebe: tira TODA entrada parada há mais de `CURSOR_PARADO_MS`, tenha ela nome na presença ou não (uma chave que nunca aparece na presença não fica para sempre). Devolve quantas saíram. */
export function podarPosicoes(posicoes: Map<string, { visto: number }>, agora: number): number {
  let saiu = 0;
  for (const [chave, p] of [...posicoes]) if (parado(p.visto, agora)) { posicoes.delete(chave); saiu++; }
  return saiu;
}

/**
 * Guarda (ou atualiza) a posição de uma chave com TETO DURO. A ordem do `Map` é a de 1ª APARIÇÃO e NÃO muda quando alguém se mexe: uma chave já conhecida é atualizada NO LUGAR (sem `delete`), e a lista de setas
 * (montada nessa ordem) não é reordenada — o React não reinsere o nó, então a seta desliza em vez de pular. Chave nova entra no fim. Passou de `max` entradas: sai a de MENOR `visto` (a que está há mais tempo sem posição nova;
 * empate = a que entrou primeiro no mapa) — nunca a que acabou de chegar, mesmo que o relógio tenha andado para trás. Mil chaves distintas deixam só as `max` mais recentes.
 */
export function guardarPosicao<T extends { visto: number }>(posicoes: Map<string, T>, chave: string, valor: T, max: number = MAX_POSICOES): void {
  const jaExistia = posicoes.has(chave);
  posicoes.set(chave, valor);   // `Map.set` de chave existente mantém o lugar; chave nova vai para o fim
  if (jaExistia) return;        // não cresceu: nada a podar
  while (posicoes.size > max) {
    let menor: string | undefined;
    for (const [k, p] of posicoes) {
      if (k === chave) continue;
      if (menor === undefined || p.visto < posicoes.get(menor)!.visto) menor = k;
    }
    if (menor === undefined) break;
    posicoes.delete(menor);
  }
}

/** O formato da chave de presença que o PRÓPRIO hook gera: `userId::abaId` (uuid::uuid, ou `epoch-número` na reserva); cada metade só com letras, números, `_` e `-`, de 1 a 64 caracteres. */
const CHAVE_PRESENCA = /^[\w-]{1,64}::[\w-]{1,64}$/;

/** A chave que chegou pela rede (presença ou broadcast) tem o formato esperado? Qualquer outra coisa (outro tipo, sem `::`, gigante, com símbolos) é ignorada: ela vira chave de `Map`, `key` do React e atributo do DOM. */
export const chavePresencaValida = (x: unknown): x is string => typeof x === "string" && CHAVE_PRESENCA.test(x);

/** O nome que esta aba anuncia aos outros: nunca o e-mail da pessoa (a reserva do nome é o e-mail quando a consulta volta sem linha) nem texto com "@"; nesse caso, "Alguém". Nome vazio também vira "Alguém". */
export function nomeParaPublicar(nome: string, email?: string | null): string {
  const n = nome.trim();
  if (n === "" || n.includes("@")) return "Alguém";
  if (email && n.toLowerCase() === email.trim().toLowerCase()) return "Alguém";
  return nome;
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
