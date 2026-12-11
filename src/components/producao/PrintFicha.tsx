import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { FichaTecnica } from "@/components/producao/FichaTecnica";
import { FichaCorteDoc } from "@/components/producao/cad/CadFichaCorte";
import { useFichaData } from "@/components/producao/cad/useFichaData";
import { printWithImages } from "@/lib/print";

/**
 * Monta a ficha (Técnica ou de Corte) OCULTA no documento (CSS: `.print-area`
 * fica `display:none` na tela e só aparece no @media print) e imprime quando
 * os dados estão prontos E nenhuma leitura da ficha está em andamento (a ficha
 * montada no 1º clique cai sobre o cache velho da sessão: imprimiria o dado
 * antigo ou parcial), pela MESMA rotina do detalhe de PCP › Serviços
 * (`printWithImages`: piso de 400 ms + fotos da própria `.print-area` + teto de 4 s
 * + 1 único window.print, escondendo as OUTRAS `.print-area` do DOM).
 *
 * NÃO desmonta entre impressões: o disparo é por `token` (incrementa a cada
 * clique no ícone). Manter montado evita a corrida de remontagem que fazia a 2ª
 * impressão NÃO reabrir, e deixa as imagens já carregadas para a reimpressão.
 * Trocar o `modeloId` recarrega os dados da ficha do outro modelo.
 */
export function PrintFicha({
  modeloId,
  kind,
  token,
}: {
  modeloId: string;
  kind: "tecnica" | "corte";
  token: number;
}) {
  const d = useFichaData(modeloId);
  const lastPrinted = useRef(0);
  const ready = d.isReady;
  const leituraErro = d.leituraErro;
  const atualizando = d.atualizando;
  // Em ref: NÃO pode entrar nas deps do efeito — um re-render do pai durante a espera das imagens re-roda o efeito e (com `lastPrinted`
  // já gravado) a impressão se perderia calada.
  const refazerRef = useRef(d.refazerLeitura);
  refazerRef.current = d.refazerLeitura;
  // Impressão em curso (esperando o piso/as fotos): abandonada quando chega um NOVO pedido (token), o modelo muda ou o componente desmonta — o
  // documento mudou/saiu do DOM e imprimir daria folha errada/em branco. TAMBÉM quando uma leitura da ficha volta a carregar antes de o
  // `window.print()` sair (releitura do dado velho, CAD que nasce, Enviar à Explosão invalidando `ft-*`): o documento ainda vai mudar — o MESMO
  // pedido é rearmado e imprime UMA vez quando a ficha estiver pronta de novo. `impresso` = o `window.print()` já foi chamado: releitura depois
  // disso (foco que volta da caixa de impressão) nunca reimprime. `anterior` = o `lastPrinted` de antes, p/ rearmar.
  const emCurso = useRef<{ cancelado: boolean; impresso: boolean; anterior: number } | null>(null);
  useEffect(() => () => { if (emCurso.current) emCurso.current.cancelado = true; }, [token, modeloId]);

  useEffect(() => {
    const run = emCurso.current;
    const emEspera = !!run && !run.impresso && !run.cancelado;
    // Impressão em espera e uma leitura voltou a carregar (sem erro): abandona e rearma o mesmo pedido (cai no "espera os dados" abaixo).
    if (emEspera && (atualizando || !ready) && !leituraErro) {
      run.cancelado = true;
      lastPrinted.current = run.anterior;
    }
    if (!token || token === lastPrinted.current) {
      // Perdeu dado por ERRO com a impressão em espera: o documento sairia incompleto — abandona (o aviso abaixo só vale p/ pedido novo; aqui já
      // há um pedido consumido, então avisa e desiste do mesmo jeito, sem rearmar).
      if (emEspera && !ready && leituraErro) {
        run.cancelado = true;
        toast.error("Não foi possível carregar os dados da ficha.", {
          action: { label: "Tentar de novo", onClick: () => refazerRef.current() },
        });
      }
      return; // só em um novo pedido
    }
    // P-57 (urg R1 + ficha do comprado): alguma leitura da ficha falhou — sem ela a ficha sairia com dado faltando (insumo vinculado com a
    // quantidade da grade inteira, "sem insumos", grade em "Variante N"…). Avisa (com "Tentar de novo") e DESISTE deste pedido: se a leitura
    // se recuperar depois, NÃO imprime sozinho — a impressão só sai num clique do usuário com o dado pronto.
    if (!ready && leituraErro) {
      lastPrinted.current = token;
      toast.error("Não foi possível carregar os dados da ficha.", {
        action: { label: "Tentar de novo", onClick: () => refazerRef.current() },
      });
      return;
    }
    // Espera os dados E nenhuma releitura em andamento: `ready` sozinho vale o dado VELHO do cache durante a releitura (a ficha montada no 1º
    // clique cai sobre o cache da sessão anterior). Quando `ready`/`atualizando` mudarem, o efeito re-roda.
    if (!ready || atualizando) return;
    const anterior = lastPrinted.current;
    lastPrinted.current = token;
    const novo = { cancelado: false, impresso: false, anterior };
    emCurso.current = novo;
    void printWithImages(400, 4000, () => novo.cancelado, () => { novo.impresso = true; });
  }, [token, ready, leituraErro, atualizando]);

  return kind === "corte" ? <FichaCorteDoc modeloId={modeloId} /> : <FichaTecnica modeloId={modeloId} />;
}
