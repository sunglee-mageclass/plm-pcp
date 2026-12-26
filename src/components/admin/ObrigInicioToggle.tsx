import { ClipboardCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TEXTO_BOTAO_INICIO, TEXTO_COLUNA_INCLUIDA, TEXTO_INICIO_LIGADO, type EstadoInicioColuna } from "@/lib/obrigatorios/config-tela";

// Campos obrigatórios: "Exigir campos obrigatórios a partir daqui" — o PONTO DE PARTIDA de cada kanban, POR LINHA nas listas "Status do Kanban" (cards fabricados) e "Fluxo de Revenda" (comprados), no
// mesmo desenho dos marcadores "Explosão" e "REF". Escolha ÚNICA por kanban (ligar outra coluna troca a anterior: `definirInicioObrig`). Reprovado e coluna que não está no fluxo não têm o botão
// (`estadoInicioDaColuna` = "sem_botao"). Só mexe no rascunho da página (grava no Salvar da página, junto do resto de `obrig_colunas`): a regra mora em `src/lib/obrigatorios/config-tela.ts`; aqui só se desenha.
//
// O QUE A PESSOA VÊ (decisão do dono: "não está intuitivo"): a partir de 768px o botão traz escrito o texto inteiro ("Exigir campos obrigatórios a partir daqui"); abaixo disso fica só o ícone (44px) e o texto
// vai em `sr-only` (o mesmo corte `md` dos botões irmãos "REF" e "Explosão": entre 640 e 767px o texto não vaza da caixa de 44px). O ESTADO nunca depende só da cor do preenchimento: a coluna de partida mostra
// "Ligado — a partir daqui" e as colunas seguintes mostram "incluída", em qualquer largura.
//
// Anel de presença: o botão NÃO usa `cfg:obrig_colunas` (o caminho do card "Campos obrigatórios"; repetido por linha ele faria `elementoDoPath` achar o 1º botão da lista, não o card). Cada lista passa o
// SEU caminho (`colabPath`: `cfg:obrig_inicio_proprio` / `cfg:obrig_inicio_comprado`), mapeado em `BLOCO_DO_FOCO` (configuracoes.tsx) para o bloco da lista, como os irmãos REF e Explosão: o foco da colega no
// botão acende o bloco `cfg:status_kanban` / `cfg:revenda_kanban_colunas`. Sem `data-colab-path` o botão nem anunciaria o foco (`pathDoElemento` só deixa botão participar com marcação explícita).
export function ObrigInicioToggle({
  label,
  estado,
  disabled = false,
  colabPath,
  onToggle,
}: {
  /** O rótulo da coluna (para o leitor de tela). */
  label: string;
  estado: EstadoInicioColuna;
  disabled?: boolean;
  /** O caminho de presença do botão (um por lista; ver o comentário acima). Nunca `cfg:obrig_colunas`. */
  colabPath?: string;
  /** `true` = ligar o ponto de partida nesta coluna; `false` = desligar (omite a chave `inicio` do fluxo). */
  onToggle: (ligar: boolean) => void;
}) {
  if (estado === "sem_botao") return null;
  const ligado = estado === "ligado";
  return (
    <>
      {estado === "incluida" && <span className="shrink-0 text-xs text-muted-foreground">{TEXTO_COLUNA_INCLUIDA}</span>}
      {ligado && <span className="shrink-0 text-xs font-medium text-primary">{TEXTO_INICIO_LIGADO}</span>}
      <Button
        type="button"
        variant={ligado ? "default" : "outline"}
        size="sm"
        className="h-8 shrink-0 max-md:h-11 max-md:w-11 max-md:p-0"
        aria-pressed={ligado}
        aria-label={`${TEXTO_BOTAO_INICIO} em "${label}"`}
        title={TEXTO_BOTAO_INICIO}
        disabled={disabled}
        data-colab-path={colabPath}
        onClick={() => onToggle(!ligado)}
      >
        <ClipboardCheck className="h-4 w-4 md:mr-1" />
        <span className="max-md:sr-only">{TEXTO_BOTAO_INICIO}</span>
      </Button>
    </>
  );
}
