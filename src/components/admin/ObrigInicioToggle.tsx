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
// Sem `data-colab-path` no botão: ele se repete por linha (2 listas), e o anel de presença/conflito de `obrig_colunas` pertence ao card "Campos obrigatórios". Sem o atributo, o foco no botão cai no bloco da
// lista que o contém (`cfg:status_kanban` / `cfg:revenda_kanban_colunas`), como os irmãos mapeados em `BLOCO_DO_FOCO`; e `elementoDoPath("cfg:obrig_colunas")` continua achando só o card.
export function ObrigInicioToggle({
  label,
  estado,
  disabled = false,
  onToggle,
}: {
  /** O rótulo da coluna (para o leitor de tela). */
  label: string;
  estado: EstadoInicioColuna;
  disabled?: boolean;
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
        onClick={() => onToggle(!ligado)}
      >
        <ClipboardCheck className="h-4 w-4 md:mr-1" />
        <span className="max-md:sr-only">{TEXTO_BOTAO_INICIO}</span>
      </Button>
    </>
  );
}
