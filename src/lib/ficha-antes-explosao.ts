// Ficha Técnica do Sheet do Planejamento ANTES de "Enviar à Explosão" (Parte 2) — regras puras (sem React/Supabase).
//   - O item "Ficha Técnica" do menu ⋯ vale para todo card SALVO (não só o enviado). O `PrintFicha` só monta no 1º clique p/ card ainda não
//     enviado (abrir o Sheet não dispara as leituras da ficha) e, uma vez montado, NÃO desmonta (o pedido já foi consumido, não reimprime).
//   - Antes da Explosão a ficha usa o que está SALVO: com alteração não salva (o `dirty` do UnsavedIndicator, mais o pré-preenchimento do "Tecido
//     Planejado" pendente de gravação — ele não acende o `dirty`, mas o próximo Salvar o grava) o clique avisa e não imprime.
//     Depois da Explosão nada muda (lê o CAD, igual a PCP › Serviços), então o aviso vale só antes dela.
//   - Sem linha em `cad`, os tecidos vêm do BOM (`modelo_tecidos` + `modelo_tecido_variantes`) no MESMO formato das linhas de `cad_tecidos`
//     que a ficha já lê (as colunas de corte ficam em 0 e a tela as mostra como "—": só existem depois da Explosão).
//   - "Qtd a Enviar" é decisão da Explosão: card interno ainda não enviado sai com ela VAZIA (em branco na ficha impressa, para preencher à mão;
//     nem 0, nem a planejada) mesmo com CAD criado pelo Salvar (`aEnviarDoCadEhZero` — nome histórico: antes de loss-geral T16 saía 0).

/** Aviso do clique em "Ficha Técnica" com alteração não salva (toast curto, PT). */
export const TEXTO_FICHA_USA_O_SALVO = "Salve o card antes de imprimir — a ficha usa o que está salvo.";

/** O item do menu existe só p/ card já salvo (card novo, sem id, continua sem o item). */
export function fichaDisponivel(i: { isEdit: boolean; modeloId: string | null | undefined }): boolean {
  return !!i.isEdit && !!i.modeloId;
}

/**
 * O `PrintFicha` fica montado (oculto) quando o card é enviado — como sempre foi — ou depois do 1º clique (`token > 0`). Depois do 1º clique a
 * montagem é monotônica (o token só cresce): nada desmonta/remonta e reimprime quando o CAD nasce com o Sheet aberto. `enviado_cad` PODE voltar a
 * false (`voltar_modelo_desenvolvimento`, `excluir_cad`), mas isso só desmonta o documento com `token = 0` — antes de qualquer impressão, sem efeito.
 */
export function deveMontarFichaOculta(i: { isEdit: boolean; modeloId: string | null | undefined; enviadoCad: boolean; token: number }): boolean {
  return fichaDisponivel(i) && (i.enviadoCad || i.token > 0);
}

/** O que o clique faz: imprimir, ou pedir para salvar antes (só antes da Explosão — depois dela a ficha lê o CAD e nada muda). `dirty` = tudo o que o
 *  Salvar ainda vai gravar: o `dirty` do Sheet OU o pré-preenchimento do Tecido Planejado pendente (quem chama soma os dois). */
export function acaoDoCliqueFicha(i: { enviadoCad: boolean; dirty: boolean }): "imprimir" | "salvar-antes" {
  return !i.enviadoCad && i.dirty ? "salvar-antes" : "imprimir";
}

const num = (v: unknown): number => Number(v ?? 0) || 0;

/**
 * "Qtd a Enviar" é decisão da Explosão (decisão do dono, 11/12): o critério é o ESTADO do card, não a existência da linha em `cad`. Interno AINDA NÃO
 * enviado (`modelos.enviado_cad` false/null) COM linha em `cad` (criada pelo Salvar do Sheet depois da Ordem de Criação) sai com a enviar VAZIA
 * (`esvaziarAEnviar*`; em branco na ficha — 18/dez, T16: vazio ≠ 0, ninguém conferiu) — a planejada e as colunas de corte seguem as do CAD.
 * (O nome ficou: "EhZero" é de quando a coluna saía 0.) `enviado_cad = true`: nada muda (Serviços byte a byte). Estado desconhecido (`undefined`:
 * leitura do card ainda não chegou): não mexe. Comprado fica de fora: o CAD dele nasce do recebimento da OC (a enviar real) e PCP › Serviços lista
 * revenda sem `enviado_cad`. Sem linha em `cad` as linhas do BOM já saem com a enviar vazia (`ficha-comprado.ts`).
 * Card DEVOLVIDO ao Desenvolvimento depois de cortado: `voltar_modelo_desenvolvimento` só faz `enviado_cad = false`; o CAD fica, com
 * `enviado_corte = true` e o "a enviar" que já baixou o estoque (e PCP › Serviços abre esse card por URL/lista em cache). `enviado_corte = true` = o
 * CAD já saiu da Explosão: nada muda, como no card enviado.
 */
export function aEnviarDoCadEhZero(i: {
  ehComprado: boolean;
  semCad: boolean;
  enviadoCad: boolean | null | undefined;
  /** `cad.enviado_corte` (a leitura `ft-cad` que já existia). */
  enviadoCorte?: boolean | null;
}): boolean {
  return !i.ehComprado && !i.semCad && (i.enviadoCad === false || i.enviadoCad === null) && i.enviadoCorte !== true;
}

/** Aviamentos do CAD com "Quantidade a Enviar" (`quantidade_separar`) VAZIA (null — a ficha imprime em branco); a "Quantidade Planejada" (`quantidade_enviar`) e o resto da linha ficam. Não muta. */
export function esvaziarAEnviarAviamentos<T extends object>(linhas: readonly T[]): (T & { quantidade_separar: null })[] {
  return linhas.map((l) => ({ ...l, quantidade_separar: null }));
}

/** Insumos do CAD com "a enviar" VAZIO: `quantidade_enviar` null e `enviar_por_tamanho` sem NENHUMA chave (qualquer mapa gravado some; sem chave a ficha imprime em
 *  branco o tamanho); `quantidade_planejada` e o resto ficam. Um objeto de tamanhos novo por linha. Não muta. */
export function esvaziarAEnviarEtiquetas<T extends object>(
  linhas: readonly T[],
): (T & { quantidade_enviar: null; enviar_por_tamanho: Record<string, number> })[] {
  return linhas.map((l) => ({ ...l, quantidade_enviar: null, enviar_por_tamanho: {} }));
}

type VarianteBomRow = {
  variante_tecido_id?: string | null;
  ordem?: number | null;
  multiplicador?: unknown;
  complementa_variante_ids?: string[] | null;
  variantes_tecido?: unknown;
  [k: string]: unknown;
};
type TecidoBomRow = {
  consumo?: unknown;
  loss_percent?: unknown;
  custo_previsto?: unknown;
  modelo_tecido_variantes?: VarianteBomRow[] | null;
  [k: string]: unknown;
};

/**
 * `modelo_tecidos` (com o embed de `modelo_tecido_variantes`) → linhas no formato de `cad_tecidos` (com `cad_tecido_variantes`): o consumo
 * do BOM vira o "Cons." (`consumo_cad`) e as colunas de corte (folha, qtd de folhas, metragens) ficam 0. Preserva id/numero/tipo/artigo e os
 * embeds (`artigos`, `variantes_tecido`) — o mapeamento da ficha é o mesmo das linhas do CAD. Não muta a entrada.
 */
export function tecidosDoBomComoCad(bom: readonly TecidoBomRow[] | null | undefined): Record<string, unknown>[] {
  return (bom ?? []).map((t) => {
    const { modelo_tecido_variantes, consumo, loss_percent, custo_previsto, ...resto } = t;
    return {
      ...resto,
      consumo_cad: num(consumo),
      loss_percent_cad: num(loss_percent),
      custo_cad: num(custo_previsto),
      tamanho_folha: 0,
      cad_tecido_variantes: (modelo_tecido_variantes ?? []).map((v) => ({
        ...v,
        quantidade_folhas: 0,
        metragem_planejada: 0,
        metragem_enviada: 0,
      })),
    };
  });
}
