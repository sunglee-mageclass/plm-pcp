/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a, Task 10 parte I) — a PRÉVIA do "Editar em massa" (BulkEditDialog). PURO: zero React, zero Supabase.
 *
 * ⚠️ É uma PRÉVIA, não a regra: quem decide é SEMPRE o banco (`editar_cards_em_massa` → `_obrig_antes`/`_obrig_depois`, migrations 995000 e 997000). A prévia só poupa a ida ao servidor
 * e deixa o diálogo mostrar QUAIS cards ficariam com campo obrigatório vazio. Por isso ela NUNCA pode ser mais apertada que o banco (regra global das prévias): na dúvida, o card fica
 * FORA da prévia e o banco julga (card sem condições lidas, sem o valor atual das colunas, ou que troca de origem).
 *
 * A conta (a mesma de `_obrig_depois`):
 *  • `exigidos` = `exigidosNaPosicao` com a POSIÇÃO e a ORIGEM de ANTES (`posicaoParaObrig`, Task 7);
 *  • unidades mudadas = as chaves do patch cujo valor NORMALIZADO difere do que o card já tem e que o catálogo conhece como `col:<chave>` (o banco só compara a foto
 *    `_obrig_retrato`: texto aparado, `''` e `0` = vazio). Trocar a Categoria manda Subcategoria 1 e 2 a `null`: num card que já tem `null` ali, o banco não vê mudança;
 *  • `depois` = as condições salvas (`avaliar_condicoes_kanban`) sobrepostas SÓ pelas condições cuja coluna decisora mudou, com a conta do SQL (`_avaliar_condicoes_kanban_core`);
 *  • veredito = `veredito(exigidos, depois, unidades, true)` (a regra 3 vale: preencher ou corrigir um exigido grava mesmo com outro vazio).
 * Fonte das regras: `./regra`, `./catalogo`. Testes: tests/unit/obrigatorios-previa-massa.test.ts.
 */
import { fluxoDoModelo, type KanbanAutoConfig } from "../kanban-auto";
import type { PlanoEmMassa } from "../data-do-lancamento";
import { OBRIG_CALCULADAS_NO_SERVIDOR, OBRIG_UNIDADES, condicoesDaUnidade } from "./catalogo";
import type { FaltasObrigatorios, TipoFaltas } from "./erro";
import { exigidosNaPosicao, fluxoDaOrigem, obrigAtivoNaTela, veredito, type ObrigConfig } from "./regra";
import { posicaoParaObrig } from "./saida-kanban";
import { nomeColecaoEmbed, rotuloColecao } from "@/lib/colecao-rotulo";

/** Quantos cards a edição em massa aceita por operação: `editar_cards_em_massa` faz tudo ou nada e o `statement_timeout` de 8 s do banco estoura perto de 650 a 900 cards (ruling da Task 5). */
export const LIMITE_CARDS_MASSA = 300;
export const TEXTO_LIMITE_MASSA = "Selecione no máximo 300 cards por vez.";

/**
 * O card como a prévia o lê. `statusGate` = `posicaoParaObrig` do card SALVO. `atual` = as colunas do card como estão salvas (as que o patch pode tocar): sem ele não dá para dizer
 * o que o patch MUDA, e a prévia não decide por esse card (o banco decide). `cond` = `avaliar_condicoes_kanban` do card; `null` = o avaliador não o devolveu (idem).
 */
export type CardMassa = {
  id: string;
  nome: string;
  ref: string | null;
  origem: string | null;
  statusGate: string | null;
  cond: Record<string, boolean> | null;
  atual?: Record<string, unknown>;
};
/** `faltam` = as chaves dos campos obrigatórios que ficariam vazios, na ordem do catálogo. */
export type BloqueioMassa = { id: string; nome: string; ref: string | null; faltam: string[] };

// ── a conta das condições decididas por COLUNA (a mesma de `_avaliar_condicoes_kanban_core`, relida na Task 10) ─────────────────────────────────────────────────────────────────────
const txt = (v: unknown): boolean => typeof v === "string" && v.trim() !== "";
const temId = (v: unknown): boolean => v !== null && v !== undefined && v !== "";
type Linha = Record<string, unknown>;
/** Condição → as colunas de `modelos` que a decidem e a conta. Só as condições que o Editar em massa consegue mexer (as 16 colunas da lista fechada do banco). */
const DECIDE: Record<string, { colunas: readonly string[]; fn: (m: Linha) => boolean }> = {
  categoria_definida: { colunas: ["categoria_principal_id"], fn: (m) => temId(m.categoria_principal_id) },
  subcategoria1_definida: { colunas: ["subcategoria1_id"], fn: (m) => temId(m.subcategoria1_id) },
  subcategoria2_definida: { colunas: ["subcategoria2_id"], fn: (m) => temId(m.subcategoria2_id) },
  estilista_definido: { colunas: ["estilista_id"], fn: (m) => temId(m.estilista_id) },
  linha_definida: { colunas: ["linha_id"], fn: (m) => temId(m.linha_id) },
  colecao_preenchida: { colunas: ["colecao", "colecao_id"], fn: (m) => temId(m.colecao_id) || txt(rotuloColecao({ colecao: m.colecao as string | null, colecaoNome: temId(m.colecao_id) ? nomeColecaoEmbed(m) : null })) }, // = banco: btrim(colecao) <> '' OR colecao_id IS NOT NULL (o embed só vale com o id, que já cumpre)
  subcolecao_preenchida: { colunas: ["subcolecao"], fn: (m) => txt(m.subcolecao) },
  lancamento_semana_preenchido: { colunas: ["semana"], fn: (m) => txt(m.semana) },
  mes_definido: { colunas: ["mes_id"], fn: (m) => temId(m.mes_id) },
  ano_definido: { colunas: ["ano_id"], fn: (m) => temId(m.ano_id) },
  data_lancamento_preenchida: { colunas: ["data_lancamento"], fn: (m) => temId(m.data_lancamento) },
  data_lancamento_real_preenchida: { colunas: ["data_lancamento_real"], fn: (m) => temId(m.data_lancamento_real) },
};

/** O valor como a foto do banco o guarda (`_obrig_retrato`): texto aparado, `''` e número `0` = vazio (`null`). */
function canon(v: unknown): string | number | boolean | null {
  if (v === undefined || v === null) return null;
  if (typeof v === "string") {
    const t = v.trim();
    return t === "" ? null : t;
  }
  if (typeof v === "number") return v === 0 ? null : v;
  if (typeof v === "boolean") return v;
  return JSON.stringify(v);
}
const temPropria = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Os cards que ficariam com campo obrigatório vazio se o patch de cada um fosse gravado (`[]` = nenhum). `patchPorCard(id)` já traz a data do grupo daquele card; as colunas
 * que o patch toca sobrepõem as condições salvas. `ordem(origem)` = as chaves das colunas do fluxo daquela origem. Nunca lança.
 */
export function previaMassa(i: {
  cards: readonly CardMassa[];
  patchPorCard: (id: string) => Record<string, unknown>;
  cfg: ObrigConfig;
  ordem: (origem: string | null) => string[];
}): BloqueioMassa[] {
  const out: BloqueioMassa[] = [];
  for (const c of i.cards ?? []) {
    if (!c || !c.cond || !c.atual) continue; // sem condições ou sem o valor atual: o banco decide
    const patch = i.patchPorCard(c.id) ?? {};
    const atual = c.atual;
    // troca de origem: o banco julga a posição e a foto NOVAS no COMMIT (R8) — a prévia não decide
    if (temPropria(patch, "origem") && canon(patch.origem ?? "interno") !== canon(atual.origem ?? c.origem ?? "interno")) continue;
    const exigidos = exigidosNaPosicao(i.cfg, fluxoDaOrigem(c.origem), i.ordem(c.origem), c.statusGate);
    if (exigidos.length === 0) continue;
    const mudadas = Object.keys(patch).filter((k) => canon(patch[k]) !== canon(atual[k]));
    const unidades = mudadas.filter((k) => temPropria(OBRIG_UNIDADES, `col:${k}`)).map((k) => `col:${k}`);
    const merged: Linha = { ...atual, ...patch };
    const depois: Record<string, boolean> = { ...c.cond };
    for (const [cond, d] of Object.entries(DECIDE)) {
      if (d.colunas.some((col) => mudadas.includes(col))) depois[cond] = d.fn(merged);
    }
    // as 4 da Integração (999600) o servidor calcula: unidade delas mexida no patch = a prévia não sabe o resultado e conta como cumprida (o banco decide); REF / SKU e Preço de custo ainda saem no `veredito`
    for (const c of OBRIG_CALCULADAS_NO_SERVIDOR) if (unidades.some((u) => condicoesDaUnidade(u).includes(c))) depois[c] = true;
    const faltam = veredito(exigidos, depois, unidades, true);
    if (faltam.length > 0) out.push({ id: c.id, nome: c.nome, ref: c.ref, faltam });
  }
  return out;
}

/** A linha de `modelos` que o diálogo lê (o que a prévia precisa do card + as colunas que o patch pode tocar). */
export type LinhaMassa = {
  id: string;
  nome: string | null;
  ref: string | null;
  origem: string | null;
  status_desenvolvimento: string | null;
  status_planejamento: string | null;
  ordem_criacao_enviada: boolean | null;
  lancado: boolean | null;
} & Record<string, unknown>;

/** As colunas de `modelos` que o diálogo lê para a prévia: o card (nome, REF, posição) e as 16 que a lista fechada de `editar_cards_em_massa` aceita no patch. */
export const COLUNAS_LEITURA_MASSA =
  "id, nome, ref, origem, status_desenvolvimento, status_planejamento, ordem_criacao_enviada, lancado, "
  + "colecao_id, colecao, colecoes(nome), subcolecao, categoria_principal_id, subcategoria1_id, subcategoria2_id, estilista_id, linha_id, semana, mes_id, ano_id, versao, data_lancamento, data_lancamento_real";

/**
 * As linhas lidas + o mapa do avaliador → os cards da prévia, com a posição de ANTES de cada um (`posicaoParaObrig`). Card que o avaliador não devolveu fica FORA (o banco o julga:
 * lá "fora da resposta = condições todas falsas", e a prévia não aperta mais que ele).
 */
export function cardsParaMassa(i: {
  linhas: readonly LinhaMassa[];
  condPorId: Record<string, Record<string, boolean>>;
  kanbanCfg: KanbanAutoConfig;
  obrigCfg: ObrigConfig;
}): CardMassa[] {
  const out: CardMassa[] = [];
  for (const l of i.linhas) {
    const cond = temPropria(i.condPorId ?? {}, l.id) ? i.condPorId[l.id] : null;
    if (!cond) continue;
    const statusGate = posicaoParaObrig(
      { origem: l.origem, status_desenvolvimento: l.status_desenvolvimento, status_planejamento: l.status_planejamento, ordem_criacao_enviada: l.ordem_criacao_enviada, lancado: l.lancado },
      i.kanbanCfg, i.obrigCfg, cond,
    );
    out.push({ id: l.id, nome: l.nome ?? "", ref: l.ref ?? null, origem: l.origem ?? null, statusGate, cond, atual: l });
  }
  return out;
}

/** O fluxo (as chaves das colunas) da origem de um card — o `ordem` de `previaMassa`. */
export const ordemDoFluxo = (cfg: KanbanAutoConfig) => (origem: string | null): string[] => fluxoDoModelo(origem, cfg).map((c) => c.key);

/** Os grupos como a RPC os recebe: SÓ `{ ids, patch }` (outra chave = `massa_grupo_invalido`), com a data do grupo dentro do patch quando o grupo a tem. */
export function gruposParaServidor(plano: PlanoEmMassa, patch: Record<string, unknown>): { ids: string[]; patch: Record<string, unknown> }[] {
  return plano.grupos.map((g) => ({ ids: g.ids, patch: "data_lancamento" in g ? { ...patch, data_lancamento: g.data_lancamento ?? null } : patch }));
}

/** O patch de cada card = o do grupo em que ele está (`gruposParaServidor`). Card fora de todo grupo = patch vazio. */
export function patchDoCard(grupos: readonly { ids: string[]; patch: Record<string, unknown> }[]): (id: string) => Record<string, unknown> {
  const porId = new Map<string, Record<string, unknown>>();
  for (const g of grupos) for (const id of g.ids) porId.set(id, g.patch);
  return (id) => porId.get(id) ?? {};
}

export const NOME_CARD_DESCONHECIDO = "Card sem nome";

/** A recusa do banco (`faltasDoErro`) → a lista do diálogo, com o nome e a REF dos cards (os que a seleção conhece), em ordem de nome. Id que a seleção não conhece aparece como "Card sem nome". */
export function bloqueiosDaRecusa(f: FaltasObrigatorios, nomes: ReadonlyMap<string, { nome: string | null; ref: string | null }>): BloqueioMassa[] {
  return ordenarBloqueios(Object.keys(f.porCard).map((id): BloqueioMassa => {
    const n = nomes.get(id);
    return { id, nome: n?.nome?.trim() ? n.nome : NOME_CARD_DESCONHECIDO, ref: n?.ref ?? null, faltam: f.porCard[id] };
  }));
}

/** A lista na ordem em que a tela a mostra: por nome (pt-BR) e, no empate, pelo id. Devolve uma cópia. */
export function ordenarBloqueios(lista: readonly BloqueioMassa[]): BloqueioMassa[] {
  return [...lista].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * A config da loja pode exigir alguma coisa? (algum campo permitido E alguma coluna própria ou ponto de partida do kanban, em qualquer fluxo: `obrigAtivoNaTela` ≡ `_obrig_ativo`). Sem isso nada é exigido e a tela nem lê os cards para a prévia.
 * ⚠️ Só vale com a config PRONTA (`useObrigConfig`: `pronto && !erro`); carregando ou com erro `cfg` vem vazia e isto devolveria `false`, que NÃO é "a loja não exige".
 */
export function cfgPodeExigir(cfg: ObrigConfig): boolean {
  return obrigAtivoNaTela(cfg);
}

/** O título da lista. `mover` = a recusa do julgamento de POSIÇÃO que o banco faz no fim (troca de origem ou saída do Reprovado), que não é a do gravar. `total` já inclui os cards que o banco não listou. */
export function tituloBloqueioMassa(tipo: TipoFaltas, total: number): string {
  if (tipo === "mover") return `${total} card(s) não podem mudar de etapa com esta alteração: há campo obrigatório vazio. Nada foi alterado.`;
  return `${total} card(s) ficariam com campo obrigatório vazio. Nada foi alterado.`;
}

