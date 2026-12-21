// Imprimir + Baixar do DOCUMENTO inteiro (todos os blocos, na ordem). Versão "documento" do ResultadoAcoes: o <RelatorioPrint> fica
// montado no DOM (só aparece na impressão, via PrintArea) e o botão apenas chama `printWithImages()`. As seções vêm de
// `secoesDoDocumento` (negrito já montado lá via createElement — NÃO usar markdown aqui). Baixar = CSV só quando `podeCsv`
// (1 bloco, sem subtotais); senão XLSX multi-aba (1+ aba por bloco).
import { useMemo, type ReactNode } from "react";
import * as XLSX from "xlsx";
import { Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { cn } from "@/lib/utils";
import { printWithImages } from "@/lib/print";
import { mensagemErro } from "@/lib/erro-mensagem";
import { RelatorioPrint } from "@/components/shared/RelatorioPrint";
import { PBar } from "@/components/shared/PrintBarChart";
import { formatarMedida } from "@/lib/relatorio/formatar";
import { matrizParaCsv, nomeArquivoRelatorio, serieImpressao } from "@/lib/relatorio/exportar";
import { abasDoDocumento, podeCsv, secoesDoDocumento, type ResultadosPorBloco } from "@/lib/relatorio/compor";
import type { DocumentoRelatorio } from "@/lib/relatorio/documento";
import type { ResultadoGerado } from "@/lib/relatorio/resultado";

/** Gráfico de barras do bloco para a impressão — idêntico ao do ResultadoAcoes. */
function renderGrafico(r: ResultadoGerado): ReactNode {
  const serie = serieImpressao(r);
  if (!serie) return null;
  const n = serie.dados.length;
  const horizontal = serie.horizontal || n > 8;
  return (
    <PBar
      data={serie.dados} xKey="nome" barKey="valor" horizontal={horizontal}
      fmtL={(v) => formatarMedida(serie.medida, typeof v === "number" ? v : Number(v))}
      height={horizontal ? Math.max(190, n * 22 + 30) : 190}
    />
  );
}

export function DocumentoAcoes({ documento, resultados, isMobile }: { documento: DocumentoRelatorio; resultados: ResultadosPorBloco; isMobile: boolean }) {
  const fuso = useStoreTimezone();
  // Impressão é só desktop: no mobile nem monta as seções.
  const secoes = useMemo(
    () => (isMobile ? [] : secoesDoDocumento(documento, resultados, renderGrafico)),
    [documento, resultados, isMobile],
  );
  const temDados = resultados.size > 0 && documento.blocos.some((b) => resultados.has(b.id));

  const baixar = () => {
    try {
      const abas = abasDoDocumento(documento, resultados);
      if (abas.length === 0) return;
      const base = nomeArquivoRelatorio(documento.titulo, undefined, fuso);
      if (podeCsv(documento, resultados)) {
        const url = URL.createObjectURL(new Blob([matrizParaCsv(abas[0].matriz)], { type: "text/csv;charset=utf-8" }));
        const a = document.createElement("a");
        a.href = url; a.download = `${base}.csv`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
      const wb = XLSX.utils.book_new();
      abas.forEach((a) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(a.matriz), a.nome));
      XLSX.writeFile(wb, `${base}.xlsx`);
    } catch (e) {
      toast.error(mensagemErro(e, "Falha ao baixar"));
    }
  };

  return (
    <>
      {secoes.length > 0 && (
        <RelatorioPrint
          titulo={documento.titulo || "Relatório"}
          dataStr={new Date().toLocaleDateString("pt-BR")}
          secoes={secoes}
        />
      )}
      <Button type="button" variant="outline" disabled={!temDados} onClick={baixar} className={cn(isMobile && "min-h-11 w-full")}>
        <Download /> Baixar
      </Button>
      <Button type="button" variant="outline" disabled={secoes.length === 0} onClick={() => printWithImages()} className="hidden md:inline-flex">
        <Printer /> Imprimir
      </Button>
    </>
  );
}
