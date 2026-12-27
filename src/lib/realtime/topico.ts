// Tópico dos canais de Realtime — ÚNICO lugar que monta o nome (Deploy E, parte (b) segurança, Tarefa 10).
// A policy de `realtime.messages` (migration 999805) libera o canal PRIVADO só por este formato:
//   `t:<loja>:<canal>`   quem é da loja ATIVA do tópico (e o super admin em qualquer loja);
//   `t:global:<canal>`   só o super admin (ex.: a Identidade, que vale para todas as lojas).
// O 3º pedaço (o canal) é obrigatório; sem o prefixo `t`, com `T` maiúsculo ou sem loja, ninguém entra (fail-closed).
// Quem usa passa o canal LÓGICO (`colab:modelo:<id>`, `colab-cursor:mural:<loja>`…); NINGUÉM monta `t:...` à mão (teste anti-drift
// `tests/unit/realtime-canais-drift.test.ts`). O NOME exibido de quem está na presença nunca viaja no canal: vem do banco (`useNomesColab`).

const NIL = "00000000-0000-0000-0000-000000000000";

/** Máximo de caracteres do nome exibido de quem está na presença (o banco já corta em 80; aqui é o cinto e suspensório). */
export const MAX_NOME_COLAB = 80;

/** Tópico/canal impossível de montar (loja vazia ou nula, canal vazio ou já com prefixo `t:`). */
export class TopicoInvalidoError extends Error {
  constructor(motivo: string) {
    super(`topico_invalido: ${motivo}`);
    this.name = "TopicoInvalidoError";
  }
}

function conferirCanal(canal: string): void {
  if (typeof canal !== "string" || canal.trim() === "") throw new TopicoInvalidoError("canal vazio");
  // `t:` no começo do canal lógico seria um tópico montado à mão (ou um canal tentando passar por outra loja).
  if (canal.startsWith("t:")) throw new TopicoInvalidoError("o canal nao comeca com t:");
}

/** `t:<loja>:<canal>`. Lança se a loja for vazia, a sentinela nil (loja inativa/sem loja) ou tiver `:`; ou se o canal for vazio ou começar com `t:`. */
export function topicoDaLoja(tenantId: string, canal: string): string {
  if (typeof tenantId !== "string" || tenantId.trim() === "" || tenantId === NIL) throw new TopicoInvalidoError("loja vazia ou nula");
  if (tenantId.includes(":")) throw new TopicoInvalidoError("loja com :");
  conferirCanal(canal);
  return `t:${tenantId}:${canal}`;
}

/** `t:global:<canal>` — só o super admin entra (policy). Lança se o canal for vazio ou começar com `t:`. */
export function topicoGlobal(canal: string): string {
  conferirCanal(canal);
  return `t:global:${canal}`;
}

export type EscopoCanal = "loja" | "global";

/**
 * O tópico de um canal lógico, ou `null` quando ainda não dá para abrir (canal desligado, ou escopo "loja" sem a loja resolvida / com a sentinela nil):
 * quem usa só abre o canal quando vem texto. Escopo "global" não precisa de loja (só o super admin entra, pela policy).
 * Canal inválido (vazio ou `t:`) também vira `null`: nunca se abre um canal com nome montado errado.
 */
export function resolverTopico(o: { canal: string | null | undefined; escopo?: EscopoCanal; tenantId: string }): string | null {
  if (!o.canal) return null;
  try {
    return o.escopo === "global" ? topicoGlobal(o.canal) : topicoDaLoja(o.tenantId, o.canal);
  } catch (e) {
    if (e instanceof TopicoInvalidoError) return null;
    throw e;
  }
}

/** Opções do canal de PRESENÇA: sempre PRIVADO (a policy de `realtime.messages` decide quem entra), 1 chave por aba, sem eco do broadcast. */
export function opcoesCanalPresenca(presenceKey: string): { config: { private: true; presence: { key: string }; broadcast: { self: false } } } {
  return { config: { private: true, presence: { key: presenceKey }, broadcast: { self: false } } };
}

/**
 * Canal de DADOS (`postgres_changes`): PÚBLICO de propósito (`false`). A prova P5b (Tarefa 11, `tests/integration/seg-b-realtime-e2e.test.ts`) mostrou que o canal privado funcionaria,
 * mas a segurança dos dados já vem da RLS da tabela, que filtra por loja cada evento do `postgres_changes` (P5a), EXCETO o DELETE: o Realtime não passa o DELETE pela RLS e entrega só a tabela, a hora e o id a quem escuta o mesmo filtro, até de outra loja (canal privado não resolve: quem está de fora assina o próprio tópico); privado não acrescenta proteção e custa 3 coisas: a volta da `999805` passaria a
 * ter ordem obrigatória (o site novo sem as policies perderia o aviso), apareceu perda intermitente do evento (medida só com canal de dados privado e outro negado no mesmo socket) e a recusa
 * da policy da presença derrubaria também o aviso de mudança alheia. A PRESENÇA continua privada. Os 3 canais de dados mudam juntos por esta constante.
 */
export const CANAL_DADOS_PRIVADO: boolean = false;

/** Opções do canal de dados (`useColabRegistro`, `useRealtimeInvalidation`, `useIntegracaoAoVivo`): só a constante acima decide se é privado. */
export function opcoesCanalDados(): { config: { private: boolean } } {
  return { config: { private: CANAL_DADOS_PRIVADO } };
}

/** O nome que se mostra de quem está na presença: o que veio do banco, cortado em `MAX_NOME_COLAB`; vazio, ausente ou com "@" (e-mail gravado como nome) = "Alguém". */
export function nomeExibido(nome: unknown): string {
  if (typeof nome !== "string") return "Alguém";
  const n = nome.trim();
  if (n === "" || n.includes("@")) return "Alguém";
  return Array.from(n).slice(0, MAX_NOME_COLAB).join("");
}
