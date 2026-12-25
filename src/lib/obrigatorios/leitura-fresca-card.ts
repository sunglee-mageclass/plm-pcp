/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, Task 10, PARTE II, correção) — a LEITURA FRESCA do card no Salvar do Produto Acabado e do Produto Importado. UM módulo para os DOIS Sheets.
 *
 * Por quê: o mapa de condições da tela (`pa-kanban-cond`/`pi-kanban-cond`) e a posição do card (o embed carregado) ficam VELHOS por caminhos que não são o Salvar da própria tela (o Salvar
 * anterior, a edição de outra pessoa, o merge de um P0409). Julgar por eles recusaria o que o banco aceitaria, e a regra global das prévias é: a prévia NUNCA recusa o que o banco aceitaria.
 * Então o mapa só diz SE há algo exigido (o portão); a conta decisiva usa a condição E a posição do card lidas AGORA, e leitura que falha = a prévia não decide e o banco julga.
 *
 *  • `lerFrescoDosCards`: UMA chamada de `avaliar_condicoes_kanban` com TODOS os ids + UM SELECT em `modelos` (as 5 colunas da posição) filtrado por ids e pela loja. Falhou qualquer uma,
 *    ou a loja é desconhecida = `null` (não decide). Card que não volta nas duas leituras fica FORA do resultado (não decide por ele).
 *  • `criarLeitorFresco`: junta os pedidos feitos no mesmo instante (o Salvar em lote chama `salvarUmProduto` de todos os produtos de uma vez) numa só ida ao servidor.
 *  • `exigidosDoProduto`: o que o card exige na posição de antes — com a posição fresca quando ela vem, senão a do embed (só para o portão).
 *  • `portaoDaPrevia` / `previaComLeituraFresca`: a ordem da conta, igual nos dois Sheets (portão pelo mapa → alguma unidade mudou → leitura fresca → conta decisiva).
 *
 * ⚠️ É uma PRÉVIA: quem decide é SEMPRE o banco. O cliente entra por parâmetro (o app passa `supabase as unknown as ClienteFresco`; o teste, um falso).
 */
import { exigidosDoCard, type ContextoObrig } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import type { KanbanAutoConfig } from "@/lib/kanban-auto";
import { modeloKanbanDoEmbed } from "@/lib/kanban-card-selo";
import type { ObrigConfig } from "./regra";

type Resp<T> = PromiseLike<{ data: T | null; error: unknown }>;
export type ClienteFresco = {
  from: (tabela: string) => { select: (colunas: string) => { in: (coluna: string, valores: readonly string[]) => { eq: (coluna: string, valor: string) => Resp<unknown[]> } } };
  rpc: (nome: string, args: Record<string, unknown>) => Resp<unknown>;
};

/** As colunas de `modelos` que decidem a posição do card (a mesma conta de `_obrig_posicoes`). `id` entra para indexar o resultado (o filtro é da consulta, a conferência é do código). */
export const COLUNAS_POSICAO_FRESCA = "id, status_desenvolvimento, status_planejamento, ordem_criacao_enviada, origem, lancado";

export type PosicaoFrescaCard = {
  origem: string | null;
  status_desenvolvimento: string | null;
  status_planejamento: string | null;
  ordem_criacao_enviada: boolean;
  lancado: boolean;
};
/** O card AGORA: as condições (`avaliar_condicoes_kanban`) e a posição (`modelos`). */
export type CardFresco = { cond: Record<string, boolean>; posicao: PosicaoFrescaCard };
export type FrescoPorCard = Record<string, CardFresco>;

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const textoOuNulo = (v: unknown): string | null => (typeof v === "string" ? v : null);

/**
 * Lê as condições e a posição dos cards AGORA, em UMA chamada para todos os ids. `null` = não dá para decidir (loja desconhecida, erro de leitura, resposta ilegível): o banco julga.
 * Nunca `?? {}`/`?? []`: uma leitura que falhou não vira "card sem condição".
 */
export async function lerFrescoDosCards(cliente: ClienteFresco, tenantId: string | null | undefined, ids: readonly string[]): Promise<FrescoPorCard | null> {
  const unicos = [...new Set(ids.filter((i): i is string => typeof i === "string" && i !== ""))];
  if (unicos.length === 0) return {};
  if (!tenantId) return null;
  try {
    const [conds, linhas] = await Promise.all([
      cliente.rpc("avaliar_condicoes_kanban", { _ids: unicos }),
      cliente.from("modelos").select(COLUNAS_POSICAO_FRESCA).in("id", unicos).eq("tenant_id", tenantId),
    ]);
    if (conds.error || linhas.error || !ehObjeto(conds.data) || !Array.isArray(linhas.data)) return null;
    const out: FrescoPorCard = {};
    for (const l of linhas.data) {
      if (!ehObjeto(l) || typeof l.id !== "string" || !unicos.includes(l.id)) continue;
      const c = Object.hasOwn(conds.data, l.id) ? conds.data[l.id] : null;
      if (!ehObjeto(c)) continue;
      out[l.id] = {
        cond: c as Record<string, boolean>,
        posicao: {
          origem: textoOuNulo(l.origem),
          status_desenvolvimento: textoOuNulo(l.status_desenvolvimento),
          status_planejamento: textoOuNulo(l.status_planejamento),
          ordem_criacao_enviada: l.ordem_criacao_enviada === true,
          lancado: l.lancado === true,
        },
      };
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * O leitor de UM card que junta os pedidos do mesmo instante: o Salvar em lote chama a prévia de todos os produtos de uma vez, e todos saem numa só ida ao servidor.
 * `tenantId` é lido na hora da ida (o closure do render que abriu o assistente pode estar velho). Resolve `null` quando a leitura falhou ou o card não voltou (não decide).
 */
export function criarLeitorFresco(cliente: ClienteFresco, tenantId: () => string | null | undefined): (modeloId: string) => Promise<CardFresco | null> {
  let fila: { ids: Set<string>; resultado: Promise<FrescoPorCard | null> } | null = null;
  return (modeloId) => {
    if (!fila) {
      const ids = new Set<string>();
      const resultado = new Promise<FrescoPorCard | null>((resolve) => {
        setTimeout(() => {
          fila = null;
          resolve(lerFrescoDosCards(cliente, tenantId(), [...ids]));
        }, 0);
      });
      fila = { ids, resultado };
    }
    fila.ids.add(modeloId);
    return fila.resultado.then((r) => (r && Object.hasOwn(r, modeloId) ? r[modeloId] : null));
  };
}

// ── o que o card exige ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** O que a tela sabe da loja para julgar o produto (leituras que podem estar carregando ou ter falhado). */
export type ConfigObrigProduto = {
  /** `useObrigConfig().pronto` e `.erro`: carregando ou com erro `cfg` vem VAZIO, e "nada exigido" não é "a loja não exige nada". */
  pronto: boolean;
  erro: boolean;
  cfg: ObrigConfig;
  kanbanCfg: KanbanAutoConfig;
  /** A config do kanban da loja (`tenant_config`) já foi lida. */
  kanbanCfgPronta: boolean;
};

/** O card do produto como a tela o carregou (o embed pode estar velho: só o portão o usa; a conta decisiva usa a posição fresca). */
export type CardDoProduto = {
  modelo_id?: string | null;
  modeloOrigem?: string | null;
  modeloStatusDev?: string | null;
  modeloStatusPlan?: string | null;
  modeloOrdemEnviada?: boolean | null;
  modeloLancado?: boolean | null;
};

/**
 * Os campos que o card do produto SALVO exige na posição de antes (`posicaoParaObrig`). `cond` = as condições do card (`avaliar_condicoes_kanban`); `null`/`undefined` = não chegaram.
 * `posicao` = a posição lida AGORA (a da conta decisiva); sem ela, a do embed (o portão). `null` = não dá para decidir (sem card, sem origem, config ou condições não prontas): a tela NÃO bloqueia
 * e o banco decide. `status_planejamento` entra SEMPRE (m5 da Task 7: Reprovado no Planejamento também tira o card de qualquer posição).
 */
export function exigidosDoProduto(c: ConfigObrigProduto, d: CardDoProduto, cond: Record<string, boolean> | null | undefined, posicao?: PosicaoFrescaCard | null): string[] | null {
  const p: PosicaoFrescaCard = posicao ?? {
    origem: d.modeloOrigem ?? null, status_desenvolvimento: d.modeloStatusDev ?? null, status_planejamento: d.modeloStatusPlan ?? null,
    ordem_criacao_enviada: d.modeloOrdemEnviada === true, lancado: d.modeloLancado === true,
  };
  if (!d.modelo_id || !p.origem || !c.kanbanCfgPronta) return null;
  return exigidosDoCard({
    pronto: c.pronto, erro: c.erro, cfg: c.cfg, kanbanCfg: c.kanbanCfg,
    modelo: { ...modeloKanbanDoEmbed(p), status_planejamento: p.status_planejamento },
    cond: cond ?? {},
    condProntas: !!cond,
  }, "salvar");
}

// ── a ordem da conta (igual nos dois Sheets) ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * O portão da prévia (síncrono, barato): só vale ler o card se o mapa da tela diz que há algo exigido E este Salvar mudou alguma unidade de dado (sem unidade mudada o veredito passa, sem olhar
 * a condição). Quem não passa no portão não faz nenhuma ida ao servidor.
 */
export function portaoDaPrevia(doMapa: string[] | null | undefined, unidades: readonly string[]): boolean {
  return !!doMapa && doMapa.length > 0 && unidades.length > 0;
}

export type ResultadoPrevia = { faltam: string[]; exigidos: string[]; cond: Record<string, boolean> };

/**
 * A conta decisiva, DEPOIS do portão: lê o card AGORA (`lerFresco`), recalcula o que ele exige com a condição e a posição frescas e confere o rascunho (`conta`).
 * `null` = pode enviar OU não dá para decidir (leitura falhou, card fora da leitura, nada exigido agora): o banco decide. `faltam`/`exigidos`/`cond` voltam para o aviso ao vivo se refazer com eles.
 */
export async function previaComLeituraFresca(i: {
  lerFresco: () => Promise<CardFresco | null>;
  exigidosCom: (f: CardFresco) => string[] | null;
  conta: (exigidos: string[], cond: Record<string, boolean>) => string[];
}): Promise<ResultadoPrevia | null> {
  const f = await i.lerFresco();
  if (!f) return null;
  const exigidos = i.exigidosCom(f);
  if (!exigidos || exigidos.length === 0) return null;
  const faltam = i.conta(exigidos, f.cond);
  return faltam.length > 0 ? { faltam, exigidos, cond: f.cond } : null;
}

/**
 * O Sheet do CARD (Planejamento): a mesma releitura, na hora de RECUSAR. A prévia do Sheet decide primeiro com o card que a tela tem (`ctx`: condições em cache, que só se refazem por UPDATE em `modelos`, foco da janela ou
 * ao abrir de novo — mudar o Fornecedor no Produto Acabado, por exemplo, não grava em `modelos`). SÓ quando essa conta recusa, esta função lê o card AGORA (`lerFrescoDosCards`, UMA ida), recalcula o que ele exige
 * com a condição E a posição frescas e refaz a conta (`conta`). `null` = pode salvar OU não dá para decidir (sem loja, leitura falhou, card fora da leitura, nada exigido agora): o banco julga (regra 12).
 * Quem chama só entra aqui no caminho de recusa, então o Salvar que já passa na conta da tela não faz ida nenhuma.
 */
export function previaDoCardComLeituraFresca(i: {
  cliente: ClienteFresco;
  ctx: ContextoObrig;
  modeloId: string;
  conta: (exigidos: string[], cond: Record<string, boolean>) => string[];
}): Promise<ResultadoPrevia | null> {
  return previaComLeituraFresca({
    lerFresco: async () => {
      const r = await lerFrescoDosCards(i.cliente, i.ctx.tenantId, [i.modeloId]);
      return r && Object.hasOwn(r, i.modeloId) ? r[i.modeloId] : null;
    },
    exigidosCom: (f) => exigidosDoCard({ ...i.ctx, modelo: { ...modeloKanbanDoEmbed(f.posicao), status_planejamento: f.posicao.status_planejamento }, cond: f.cond, condProntas: true }),
    conta: i.conta,
  });
}
