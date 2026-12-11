// Ficha Técnica do Sheet do Planejamento ANTES de "Enviar à Explosão" (Parte 2) — regras puras (sem React/Supabase).
//   - O item "Ficha Técnica" do menu ⋯ vale para todo card SALVO (não só o enviado). O `PrintFicha` só monta no 1º clique p/ card ainda não
//     enviado (abrir o Sheet não dispara as leituras da ficha) e, uma vez montado, NÃO desmonta (o pedido já foi consumido, não reimprime).
//   - Antes da Explosão a ficha usa o que está SALVO: com alteração não salva (o `dirty` do UnsavedIndicator) o clique avisa e não imprime.
//     Depois da Explosão nada muda (lê o CAD, igual a PCP › Serviços), então o aviso vale só antes dela.
//   - Sem linha em `cad`, os tecidos vêm do BOM (`modelo_tecidos` + `modelo_tecido_variantes`) no MESMO formato das linhas de `cad_tecidos`
//     que a ficha já lê (as colunas de corte ficam em 0 e a tela as mostra como "—": só existem depois da Explosão).

/** Aviso do clique em "Ficha Técnica" com alteração não salva (toast curto, PT). */
export const TEXTO_FICHA_USA_O_SALVO = "Salve o card antes de imprimir — a ficha usa o que está salvo.";

/** O item do menu existe só p/ card já salvo (card novo, sem id, continua sem o item). */
export function fichaDisponivel(i: { isEdit: boolean; modeloId: string | null | undefined }): boolean {
  return !!i.isEdit && !!i.modeloId;
}

/**
 * O `PrintFicha` fica montado (oculto) quando o card é enviado — como sempre foi — ou depois do 1º clique (`token > 0`). Monotônico: o token
 * só cresce e `enviado_cad` não volta, então a montagem nunca oscila (nada desmonta/remonta e reimprime quando o CAD nasce com o Sheet aberto).
 */
export function deveMontarFichaOculta(i: { isEdit: boolean; modeloId: string | null | undefined; enviadoCad: boolean; token: number }): boolean {
  return fichaDisponivel(i) && (i.enviadoCad || i.token > 0);
}

/** O que o clique faz: imprimir, ou pedir para salvar antes (só antes da Explosão — depois dela a ficha lê o CAD e nada muda). */
export function acaoDoCliqueFicha(i: { enviadoCad: boolean; dirty: boolean }): "imprimir" | "salvar-antes" {
  return !i.enviadoCad && i.dirty ? "salvar-antes" : "imprimir";
}

const num = (v: unknown): number => Number(v ?? 0) || 0;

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
