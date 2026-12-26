import { ClipboardCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TEXTO_BOTAO_INICIO, TEXTO_COLUNA_INCLUIDA, type EstadoInicioColuna } from "@/lib/obrigatorios/config-tela";

// Campos obrigatórios: "Exigir campos obrigatórios a partir daqui" — o PONTO DE PARTIDA de cada kanban, POR LINHA nas listas "Status do Kanban" (cards fabricados) e "Fluxo de Revenda" (comprados), no
// mesmo desenho dos marcadores "Explosão" e "REF". Escolha ÚNICA por kanban (ligar outra coluna troca a anterior: `definirInicioObrig`); as colunas seguintes mostram "incluída". Reprovado e coluna que não
// está no fluxo não têm o botão (`estadoInicioDaColuna` = "sem_botao"). Só mexe no rascunho da página (grava no Salvar da página, junto do resto de `obrig_colunas`): a regra mora em
// `src/lib/obrigatorios/config-tela.ts`; aqui só se desenha.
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
      <Button
        type="button"
        variant={ligado ? "default" : "outline"}
        size="sm"
        className="h-8 shrink-0 max-md:h-11 max-md:w-11 max-md:p-0"
        aria-pressed={ligado}
        aria-label={`${TEXTO_BOTAO_INICIO} em "${label}" (${ligado ? "ligado" : "desligado"})`}
        title={TEXTO_BOTAO_INICIO}
        disabled={disabled}
        data-colab-path="cfg:obrig_colunas"
        onClick={() => onToggle(!ligado)}
      >
        <ClipboardCheck className="h-4 w-4 sm:mr-1" />
        <span className="max-sm:sr-only">Obrigatórios</span>
      </Button>
    </>
  );
}
