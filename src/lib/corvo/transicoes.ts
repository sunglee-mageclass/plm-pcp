/**
 * CORVO (Fase 2) — "Depois desta coluna, pode ir para…": a lista que a loja configura por coluna do kanban (desenho §5.1/§5.6).
 *
 * PURA (zero React, zero Supabase, nenhum requisito recalculado): lê o valor cru de `tenant_config.kanban_transicoes` /
 * `revenda_kanban_transicoes` (`{ coluna: [colunas] }`), escolhe o mapa do FLUXO do card e filtra pelo que existe hoje no fluxo.
 * O resultado alimenta o parâmetro `transicoes` de `destinosDoCorvo` (`destinos.ts`), que só ORIENTA: nenhuma trava de arraste nem do
 * "Mover para…" (D10). Loja sem configuração = regra padrão da Fase 1.
 *
 * Regras que o resto da frente assume:
 *  - O servidor só confere FORMA e limites (≤ 60 colunas, ≤ 60 destinos, texto ≤ 80); `authenticated` ainda pode gravar a coluna crua,
 *    então TODO leitor passa por aqui: `lerTransicoesCru` (tolerante) e `normalizarTransicoes` (filtra pelo fluxo de hoje). [RF-3]
 *  - Lista que fica vazia depois do filtro = SEM configuração (regra padrão). Sem isso `candidatasDoFluxo` devolveria zero destinos e o
 *    corvo ficaria mudo (coluna de destino renomeada/removida, ou fora do fluxo de revenda). [RF-1]
 *  - O editor mexe SÓ no destino tocado, na lista da origem tocada: não reordena os outros, não tira coluna que já não existe (órfã), repetido nem a
 *    própria origem — o que a pessoa não clicou não muda. Lista vazia some a chave. `igual` (`src/lib/colab/merge.ts`) compara lista por posição e trata
 *    `{a: []}` como diferente de `{}`, então marcar+desmarcar tem de voltar ao mapa de antes (valor ORIGINAL) para a página não ficar com "alterações não
 *    salvas": marcar um destino novo e desmarcá-lo devolve o mapa EXATO, seja qual for a lista; desmarcar e remarcar o mesmo devolve o exato quando a
 *    lista está na ordem do board ou quando o chamador passa o mapa salvo (`original`) — sem ele a posição do tocado vai para o lugar do board.
 *    Marcar o que já está marcado (ou desmarcar o que não está) devolve o MESMO objeto. [RF-4]
 *  - A chave `__proto__` é uma chave comum (vem do banco, que aceita qualquer texto): toda gravação em mapa passa por `gravar` (defineProperty); um
 *    `mapa[chave] = lista` com `__proto__` trocaria o protótipo do mapa pela lista.
 *  - Comprado (`ehOrigemComprada`: revenda e importado) lê SÓ `revenda_kanban_transicoes`; o interno lê SÓ `kanban_transicoes`
 *    (paridade com `reqsDoModelo`: o comprado tem requisitos e fluxo próprios).
 */
import { ehOrigemComprada } from "@/lib/origem";

/** Colunas de origem e destinos por coluna (≡ SQL da `salvar_config_loja`). */
export const TRANSICOES_MAX = 60;
/** Tamanho máximo de cada key de coluna (≡ SQL). */
export const TRANSICOES_MAX_TEXTO = 80;

export type Transicoes = Record<string, string[]>;

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Grava `chave` como propriedade COMUM do mapa. `mapa["__proto__"] = lista` NÃO cria propriedade: troca o protótipo do mapa pela lista (o mapa passaria a "ser" uma lista). */
function gravar(mapa: Transicoes, chave: string, lista: string[]): void {
  Object.defineProperty(mapa, chave, { value: lista, enumerable: true, writable: true, configurable: true });
}

/** Parse tolerante do valor cru de UMA coluna: não-objeto → `{}`; valor não-lista, destino não-texto/vazio, origem vazia e lista que fica vazia são descartados. Não normaliza o resto (ordem, repetidos, órfãos ficam como vieram). */
export function lerTransicoesCru(raw: unknown): Transicoes {
  if (!ehObjeto(raw)) return {};
  const out: Transicoes = {};
  for (const [origem, lista] of Object.entries(raw)) {
    if (origem.trim() === "" || !Array.isArray(lista)) continue;
    const textos = lista.filter((d): d is string => typeof d === "string" && d.trim() !== "");
    if (textos.length > 0) gravar(out, origem, textos);
  }
  return out;
}

/** Forma canônica: só origens e destinos que estão em `keys`, sem a própria origem, sem repetição, destinos na ORDEM de `keys`, sem lista vazia. */
export function normalizarTransicoes(mapa: Transicoes, keys: readonly string[]): Transicoes {
  const ordem = [...new Set(keys)];
  const out: Transicoes = {};
  for (const origem of ordem) {
    const lista = Object.hasOwn(mapa, origem) ? mapa[origem] : undefined;
    if (!Array.isArray(lista)) continue;
    const queridos = new Set(lista);
    const destinos = ordem.filter((k) => k !== origem && queridos.has(k));
    if (destinos.length > 0) gravar(out, origem, destinos);
  }
  return out;
}

/** O mapa que vale para o card: comprado (`ehOrigemComprada`) lê `revenda_kanban_transicoes`, senão `kanban_transicoes`; já normalizado por `fluxoKeys`. `tc` = a linha crua de `tenant_config` (`select("*")`). */
export function transicoesDoModelo(tc: unknown, origem: string | null | undefined, fluxoKeys: readonly string[]): Transicoes {
  if (!ehObjeto(tc)) return {};
  const campo = ehOrigemComprada(origem) ? "revenda_kanban_transicoes" : "kanban_transicoes";
  return normalizarTransicoes(lerTransicoesCru(tc[campo]), fluxoKeys);
}

/**
 * Editor: marca/desmarca `destino` em `origem` — SÓ ele. Os outros destinos da lista ficam onde estão (ordem, órfãs, repetidos); as outras origens também.
 * Origem ou destino fora de `keys`, ou o destino igual à origem, não marca nada (desmarcar um órfão que está na lista vale). Já no estado pedido: devolve
 * o MESMO objeto. Destino novo entra depois do último destino que vem antes dele no board (sem nenhum, antes do 1º que vem depois; sem nenhum dos dois, no
 * fim) — numa lista na ordem do board isso é o lugar certo. `original` (opcional) = o mapa salvo: se a lista da origem fica com o MESMO conjunto de destinos
 * que no salvo, ela volta a ser a lista salva (mesma ordem, mesmas órfãs) — é o que faz desmarcar e remarcar um destino não deixar "alterações não salvas".
 */
export function alternarDestino(mapa: Transicoes, origem: string, destino: string, ligado: boolean, keys: readonly string[], original?: Transicoes): Transicoes {
  const ordem = [...new Set(keys)];
  if (destino === origem || !ordem.includes(origem)) return mapa;
  if (ligado && !ordem.includes(destino)) return mapa;
  const atual = Object.hasOwn(mapa, origem) && Array.isArray(mapa[origem]) ? mapa[origem] : [];
  if (atual.includes(destino) === ligado) return mapa; // já está como a pessoa pediu: nada muda (nem a ordem)
  let lista = ligado ? comDestino(atual, destino, ordem) : atual.filter((d) => d !== destino);
  const salvo = original && Object.hasOwn(original, origem) && Array.isArray(original[origem]) ? original[origem] : null;
  if (salvo && salvo.length > 0 && mesmoConjunto(lista, salvo)) lista = [...salvo];
  const out: Transicoes = { ...mapa }; // a cópia cria cada propriedade (inclusive `__proto__`) como propriedade, nunca como protótipo
  if (lista.length > 0) gravar(out, origem, lista); else delete out[origem];
  return out;
}

/** `lista` com `destino` no lugar do board: depois do último que vem antes dele; sem nenhum, antes do 1º que vem depois; sem nenhum dos dois, no fim. Não mexe nos outros. */
function comDestino(lista: readonly string[], destino: string, ordem: readonly string[]): string[] {
  const pos = ordem.indexOf(destino);
  const lugar = (d: string) => ordem.indexOf(d); // -1 = coluna que já não existe: não tem lugar no board, não serve de referência
  let depoisDe = -1;
  lista.forEach((d, i) => { if (lugar(d) >= 0 && lugar(d) < pos) depoisDe = i; });
  let indice = depoisDe + 1;
  if (depoisDe === -1) {
    const antesDe = lista.findIndex((d) => lugar(d) > pos);
    indice = antesDe === -1 ? lista.length : antesDe;
  }
  return [...lista.slice(0, indice), destino, ...lista.slice(indice)];
}

const mesmoConjunto = (a: readonly string[], b: readonly string[]) => {
  const A = new Set(a), B = new Set(b);
  return A.size === B.size && [...A].every((x) => B.has(x));
};

/** Editor: coluna removida do board sai como origem e de todas as listas (lista que só tinha ela some). NÃO filtra o resto (não apaga órfão alheio). */
export function removerColunaDasTransicoes(mapa: Transicoes, key: string): Transicoes {
  const out: Transicoes = {};
  for (const [origem, lista] of Object.entries(mapa)) {
    if (origem === key) continue;
    if (Array.isArray(lista) && lista.includes(key)) {
      const resto = lista.filter((d) => d !== key);
      if (resto.length > 0) gravar(out, origem, resto);
    } else {
      gravar(out, origem, lista);
    }
  }
  return out;
}
