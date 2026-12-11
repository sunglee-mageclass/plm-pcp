import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { FichaTecnica } from "@/components/producao/FichaTecnica";
import { FichaCorteDoc } from "@/components/producao/cad/CadFichaCorte";
import { useFichaData } from "@/components/producao/cad/useFichaData";
import { printWithImages } from "@/lib/print";

/**
 * Monta a ficha (Técnica ou de Corte) OCULTA no documento (CSS: `.print-area`
 * fica `display:none` na tela e só aparece no @media print) e imprime quando
 * os dados carregam, pela MESMA rotina do detalhe de PCP › Serviços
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
  // Em ref: NÃO pode entrar nas deps do efeito — um re-render do pai durante a espera das imagens re-roda o efeito e (com `lastPrinted`
  // já gravado) a impressão se perderia calada.
  const refazerRef = useRef(d.refazerLeitura);
  refazerRef.current = d.refazerLeitura;
  // Impressão em curso (esperando as fotos): abandonada quando chega um NOVO pedido (token), o modelo muda ou o componente desmonta — o
  // documento mudou/saiu do DOM e imprimir daria folha errada/em branco. Mudança de `ready`/erro NÃO a cancela (só o token/modelo).
  const emCurso = useRef<{ cancelado: boolean } | null>(null);
  useEffect(() => () => { if (emCurso.current) emCurso.current.cancelado = true; }, [token, modeloId]);

  useEffect(() => {
    if (!token || token === lastPrinted.current) return; // só em um novo pedido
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
    if (!ready) return; // espera os dados; quando `ready` virar true, o efeito re-roda
    lastPrinted.current = token;
    const run = { cancelado: false };
    emCurso.current = run;
    void printWithImages(400, 4000, () => run.cancelado);
  }, [token, ready, leituraErro]);

  return kind === "corte" ? <FichaCorteDoc modeloId={modeloId} /> : <FichaTecnica modeloId={modeloId} />;
}
