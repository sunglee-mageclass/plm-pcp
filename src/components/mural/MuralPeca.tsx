// Mural — a PEÇA (um card do Planejamento no quadro). Desenho § 5.3: foto pela hierarquia (fonte no canto inferior direito), tag de origem INT/PA/PI no canto superior
// esquerdo, REF em destaque amarelo, "Lanç. dd/mm" (a data REAL vence a prevista e leva o selo "real"), "Lacre dd/mm" ou "sem lacre", selo ↻ vN nas repetições e o CONTORNO do pedido de troca
// de lançamento (pedido do dono, 22/dez): pendente = AMARELO ESCURO (`border-mural-pedido`: o âmbar da REF é fraco como contorno; Task 16E), recusado = VERMELHO (`border-destructive`), aprovado = VERDE (`border-success`), nenhum = `border-border`.
// Recusado/aprovado ficam até quem pediu confirmar o resultado (Task 16C); o pedido pendente vence o resultado antigo (na cor; o painel mostra os dois). Peça LACRADA: borda ESQUERDA mais grossa e verde (`border-l-4 border-l-success`,
// somada ao contorno de cima); a peça aberta no painel lateral pinta TODAS as bordas de azul (`primary`), a esquerda grossa da lacrada também. Só tokens (nada de cor solta): ui-edicao.md.
// O estado nunca é SÓ cor (ui-padroes R3; vermelho × verde é o par pior para daltonismo): a dica da peça (`title`) diz "Troca pedida", "Troca recusada", "Troca aprovada" e "Lacrada", e o leitor de tela também (`aria-label`).
// Logo abaixo da REF vão as 2 linhas de etapa ("Dev: …" e "PL: …", Task 16E; `LinhasDeEtapa`), que somem abaixo de 35% de zoom.
// Fluxo normal (flex): a peça nunca é posicionada na mão no quadro. Só os selos (tag, ↻ vN) sobrepõem a PRÓPRIA peça.
import { MuralFoto } from "@/components/mural/MuralFoto";
import { LinhasDeEtapa } from "@/components/mural/MuralEtapasPeca";
import { MURAL_TAG, TONE_BG, TONE_FG } from "@/lib/chart-colors";
import { diaMes, diaMesLocal } from "@/lib/mural/formatar";
import type { MuralCard } from "@/lib/mural/tipos";
import type { Pega, ResultadoTroca } from "@/lib/mural/troca";
import { cn } from "@/lib/utils";

export type MuralPecaProps = {
  card: MuralCard;
  /** Mostra "Lanç." e "Lacre" (interruptor "Mostrar datas nas peças" do cabeçalho). */
  mostrarDatas: boolean;
  /** Existe pedido de troca de lançamento pendente para esta peça (Parte 3): contorno amarelo. Vence `resultado`. */
  pendente?: boolean;
  /** O resultado da última troca ainda NÃO confirmado por quem pediu (Task 16C): `aprovado` = contorno verde, `recusado` = vermelho. */
  resultado?: ResultadoTroca;
  /**
   * Esta peça pode ser ARRASTADA para pedir a troca de lançamento (Task 15B)? Só quem tem a opção Mover recebe `livre`/`lancada`/`pendente`; quem não a tem, no `MuralPage`, recebe `sem_permissao` (o arrasto avisa
   * e não move nada). Escreve `data-mural-pega` no botão, a marca que o `useVistaQuadro` lê ("isto não é fundo do quadro"). Sem a prop, sem o atributo: arrastar sobre a peça move o quadro, como sempre.
   */
  pega?: Pega;
  onAbrir?: (card: MuralCard) => void;
};

/** "Lacre dd/mm" · "Lacrado" (lacre antigo, sem data) · "sem lacre". `lacrado_em` só existe com `lacrado` (CHECK do banco). */
function textoDoLacre(card: MuralCard): string {
  const dia = diaMesLocal(card.lacradoEm);
  if (dia) return `Lacre ${dia}`;
  return card.lacrado ? "Lacrado" : "sem lacre";
}

/** O contorno da peça LACRADA: a borda ESQUERDA mais grossa e verde, somada ao contorno de cima. A legenda do quadro desenha a mesma amostra (`MuralLegenda`). */
export const CONTORNO_LACRADA = "border-l-4 border-l-success";

/** O contorno, o texto de leitor de tela e o rótulo da dica (`title`) de cada estado da troca; a peça mostra UM só: pendente › recusado/aprovado (a cor do pedido novo vale mais que a do resultado antigo). A legenda reusa os contornos. */
export const TROCA_DA_PECA = {
  pendente: { contorno: "border-mural-pedido", aria: ", com pedido de troca pendente", rotulo: "Troca pedida" },
  recusado: { contorno: "border-destructive", aria: ", troca recusada", rotulo: "Troca recusada" },
  aprovado: { contorno: "border-success", aria: ", troca aprovada", rotulo: "Troca aprovada" },
} as const;

export function MuralPeca({ card, mostrarDatas, pendente = false, resultado, pega, onAbrir }: MuralPecaProps) {
  const tag = MURAL_TAG[card.origem];
  const real = diaMes(card.dataLancamentoReal);
  const lancamento = real ?? diaMes(card.dataLancamento);
  const repeticao = Number.isFinite(card.versao) && card.versao >= 2;
  const nome = card.ref ? `${card.nome} (REF ${card.ref})` : card.nome;
  const troca = pendente ? TROCA_DA_PECA.pendente : resultado ? TROCA_DA_PECA[resultado] : null;
  // o estado em palavras (R3): a dica traz o estado da troca e o lacre; o aria-label já dizia a troca e ganha o lacre
  const estados = [troca?.rotulo, card.lacrado ? "Lacrada" : null].filter(Boolean).join(" · ");

  return (
    <button
      type="button"
      data-mural-peca={card.id}
      data-mural-pega={pega}
      title={estados ? `${nome} · ${estados}` : nome}
      aria-label={`${nome}, ${tag.sigla}${troca?.aria ?? ""}${card.lacrado ? ", lacrada" : ""}`}
      onClick={() => onAbrir?.(card)}
      className={cn(
        "relative flex w-20 shrink-0 flex-col gap-0.5 rounded-md border-2 bg-card p-0.5 text-left shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        // peça aberta no painel lateral: a marca (`data-selecionada`) é posta pelo quadro direto no DOM (não por prop: abrir o painel não pode redesenhar as peças)
        "data-[selecionada=true]:border-primary",
        // peça na mão (arrasto): a sombra segue o ponteiro e a de origem fica apagada; a marca é posta direto no DOM pelo hook (nada é redesenhado)
        "data-[mural-arrastando=true]:opacity-40",
        troca?.contorno ?? "border-border",
        // peça lacrada: a borda ESQUERDA fica mais grossa e verde (depois do contorno: o `cn` descarta a cor da esquerda se uma cor de contorno viesse depois dela)
        card.lacrado && CONTORNO_LACRADA,
      )}
    >
      <span className="relative block aspect-[3/4] w-full overflow-hidden rounded">
        <MuralFoto fonte={card.fontesFoto} alt={nome} mostrarFonte rotulo={card.ref?.trim() || card.nome} />
        <span
          data-mural-tag={tag.sigla}
          style={{ backgroundColor: tag.cor }}
          className="absolute left-0.5 top-0.5 rounded-sm px-1 text-[11px] font-bold leading-tight text-white"
        >
          {tag.sigla}
        </span>
      </span>
      <span className="block truncate rounded-sm bg-warning px-1 text-center text-[11px] font-bold leading-tight text-warning-foreground">{card.ref ?? "sem REF"}</span>
      {/* a etapa do kanban (Dev) e das Etapas PL, logo abaixo da REF e fora de `mostrarDatas` (não é data); quem lê as etapas e o zoom é o filho, não a peça (ver `MuralEtapasPeca`) */}
      <LinhasDeEtapa card={card} />
      {mostrarDatas && (
        <span className="flex flex-col items-center text-[11px] leading-tight">
          <span className="flex flex-wrap items-center justify-center gap-x-1">
            <span className="font-medium text-foreground">{lancamento ? `Lanç. ${lancamento}` : "Lanç. —"}</span>
            {real && (
              <span title="Data real do lançamento" style={{ backgroundColor: TONE_BG.success, color: TONE_FG.success }} className="rounded-sm px-1 font-semibold">
                real
              </span>
            )}
          </span>
          <span className="text-muted-foreground">{textoDoLacre(card)}</span>
        </span>
      )}
      {repeticao && (
        <span className="absolute -right-1.5 -top-1.5 rounded-full bg-primary px-1.5 text-[11px] font-bold leading-tight text-primary-foreground">{`↻ v${card.versao}`}</span>
      )}
    </button>
  );
}
