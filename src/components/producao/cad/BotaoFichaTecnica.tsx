import { useEffect, useRef } from "react";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFichaData } from "@/components/producao/cad/useFichaData";

/**
 * Botão "Ficha Técnica" do PCP › Serviços (imprime a `FichaTecnica` montada na própria tela, sem passar pelo `PrintFicha`).
 * Espera a MESMA prontidão do `PrintFicha` (Sheet/lista) — `useFichaData(modeloId)`, que compartilha o cache da ficha já montada: só
 * habilita com TODA leitura da ficha pronta (modelo → origem, CAD, grade, aviamentos/insumos/observações, tamanhos vinculados e, p/ comprado,
 * produto espelho + BOM) E nenhuma em andamento (`isReady && !atualizando`: a releitura do dado velho também espera). Antes só esperava os
 * tamanhos vinculados e imprimia calado, com "Variante N" e sem Insumos, se a origem/o BOM ainda
 * não tinha chegado ou tinha falhado. Enquanto carrega o botão fica desabilitado; se a leitura falhar aparece o erro com "Tentar de novo"
 * (nunca imprime sozinho ao recuperar: só no clique). Com `disabled` do chamador (a tela está sem CAD, carregando ou com erro do CAD e já
 * mostra o aviso DELA) o aviso do botão não aparece: um 2º "Tentar de novo" no topo só duplicaria — e quando a tela se recupera
 * (`disabled` volta a false) com a leitura da ficha ainda em erro, o botão a relê sozinho (só RELÊ: nunca imprime sozinho).
 */
export function BotaoFichaTecnica({ onImprimir, modeloId, disabled }: { onImprimir: () => void; modeloId: string; disabled?: boolean }) {
  const { isReady, atualizando, leituraErro, tentandoDeNovo, refazerLeitura } = useFichaData(modeloId);
  // `isReady` vale "toda leitura tem dado" — INCLUSIVE o dado velho do cache durante a releitura: sem `!atualizando` o botão liberava a impressão com dado
  // velho (o `PrintFicha` já espera `isReady && !atualizando`). Releitura que falha mantendo o último dado não trava (isFetching volta a false).
  const pronto = isReady && !atualizando;
  // A tela e a ficha leem o MESMO dado (ex.: `cad`) por queries diferentes: se as duas falharam, o "Tentar de novo" da tela só refaz a
  // dela. Ao ela se recuperar, o botão relê a ficha uma vez (sem isso o aviso do botão surgiria logo depois da recuperação).
  const bloqueadoComErro = useRef(false);
  useEffect(() => {
    if (!leituraErro) { bloqueadoComErro.current = false; return; }
    if (disabled) { bloqueadoComErro.current = true; return; }
    if (bloqueadoComErro.current) { bloqueadoComErro.current = false; refazerLeitura(); }
  }, [disabled, leituraErro, refazerLeitura]);
  return (
    <>
      {leituraErro && !disabled && (
        <span role="alert" className="hidden md:inline-flex items-center gap-2 text-xs text-destructive">
          Não foi possível carregar os dados.
          <Button type="button" variant="outline" size="sm" disabled={tentandoDeNovo} onClick={refazerLeitura}>
            {tentandoDeNovo ? "Tentando…" : "Tentar de novo"}
          </Button>
        </span>
      )}
      <Button
        variant="outline"
        className="hidden md:inline-flex"
        onClick={onImprimir}
        disabled={disabled || !pronto}
        title={!pronto && !leituraErro ? "Carregando os dados da ficha…" : undefined}
      >
        <FileText className="h-4 w-4 mr-2" /> Ficha Técnica
      </Button>
    </>
  );
}
