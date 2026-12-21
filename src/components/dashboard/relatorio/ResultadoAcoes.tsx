// Imprimir + Baixar do resultado gerado. Opera SEMPRE sobre `resultado` (dados + a config usada na geração), nunca sobre a config
// ao vivo do construtor. Padrão de impressão do projeto (ver financeiro.tsx): o <RelatorioPrint> fica montado no DOM (só aparece
// na impressão, via PrintArea) e o botão apenas chama `printWithImages()`. Sem resultado, os botões ficam desabilitados.
import { useMemo } from "react";
import { Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { cn } from "@/lib/utils";
import { printWithImages } from "@/lib/print";
import { mensagemErro } from "@/lib/erro-mensagem";
import { RelatorioPrint, type RelColuna, type RelKpi, type RelSecao } from "@/components/shared/RelatorioPrint";
import { PBar } from "@/components/shared/PrintBarChart";
import { MEDIDA_BY_KEY } from "@/lib/relatorio/catalogo";
import { formatarMedida } from "@/lib/relatorio/formatar";
import { avisosRelatorio, baixarRelatorio, resumoFiltros, serieImpressao, tabelaImpressao } from "@/lib/relatorio/exportar";
import type { ResultadoGerado } from "@/lib/relatorio/resultado";

/** Linhas por seção impressa: `.print-section` não quebra página por dentro, então a tabela longa é fatiada. */
const LINHAS_POR_SECAO = 38;

export function ResultadoAcoes({ resultado, nome, isMobile }: { resultado: ResultadoGerado | null; /** Nome do relatório salvo (Task 11). */ nome?: string; isMobile: boolean }) {
  const fuso = useStoreTimezone();
  const titulo = nome?.trim() || "Relatório";

  const impressao = useMemo(() => {
    if (!resultado || isMobile) return null; // impressão é só desktop: no mobile nem monta a tabela
    const { dados, config } = resultado;
    const tab = tabelaImpressao(resultado);
    const total = dados.linhas.find((l) => l.chaves.length === 0);

    const kpis: RelKpi[] = total
      ? config.medidas.map((k) => ({ label: MEDIDA_BY_KEY[k]?.rotulo ?? k, valor: formatarMedida(k, total.m[k]) }))
      : [];

    const colunas: RelColuna[] = tab.colunas;
    const linhas = tab.linhas.map(({ cel, negrito }) =>
      Object.fromEntries(Object.entries(cel).map(([k, v]) => [k, negrito ? <strong>{v}</strong> : v])));

    const secoes: RelSecao[] = [];
    const serie = serieImpressao(resultado);
    if (serie) {
      const n = serie.dados.length;
      const horizontal = serie.horizontal || n > 8;
      secoes.push({
        titulo: MEDIDA_BY_KEY[serie.medida]?.rotulo ?? serie.medida,
        grafico: (
          <PBar
            data={serie.dados} xKey="nome" barKey="valor" horizontal={horizontal}
            fmtL={(v) => formatarMedida(serie.medida, typeof v === "number" ? v : Number(v))}
            height={horizontal ? Math.max(190, n * 22 + 30) : 190}
          />
        ),
      });
    }
    for (let i = 0; i < Math.max(linhas.length, 1); i += LINHAS_POR_SECAO) {
      secoes.push({ titulo: i === 0 ? "Resultado" : "Resultado (continuação)", colunas, linhas: linhas.slice(i, i + LINHAS_POR_SECAO) });
    }
    return { kpis, secoes, subtitulo: [resumoFiltros(config), ...avisosRelatorio(resultado).map((a) => `Aviso: ${a}`)].join(" · ") };
  }, [resultado, isMobile]);

  const baixar = () => {
    if (!resultado) return;
    try { baixarRelatorio(resultado, nome, fuso); } catch (e) { toast.error(mensagemErro(e, "Não foi possível baixar o relatório.")); }
  };

  return (
    <>
      {impressao && (
        <RelatorioPrint
          titulo={titulo}
          subtitulo={impressao.subtitulo}
          dataStr={new Date().toLocaleDateString("pt-BR")}
          kpis={impressao.kpis}
          secoes={impressao.secoes}
        />
      )}
      <Button type="button" variant="outline" disabled={!resultado} onClick={baixar} className={cn(isMobile && "min-h-11 w-full")}>
        <Download /> Baixar
      </Button>
      <Button type="button" variant="outline" disabled={!resultado} onClick={() => printWithImages()} className="hidden md:inline-flex">
        <Printer /> Imprimir
      </Button>
    </>
  );
}
