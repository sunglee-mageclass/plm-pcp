// Resultado do Importar fotos por cor: o que a gravação fez (contagens em StatusBadge e uma linha por foto) e o botão que
// baixa o relatório em XLSX. É só apresentação: `plano` (o plano que foi confirmado) e `resultados` vêm prontos da tela.
// Todo texto vem de `textos.ts`, a fonte única.
import { useMemo, type JSX } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StatusBadge, type StatusTone } from "@/components/shared/StatusBadge";
import { mensagemErro } from "@/lib/erro-mensagem";
import { montarRelatorioFotos, nomeArquivoRelatorioFotos } from "@/lib/import/fotos-cor/relatorio";
import {
  TEXTO_BAIXAR_RELATORIO,
  TEXTO_FALHA_RELATORIO,
  TEXTO_FOTO_ERRO,
  TEXTO_FOTO_GRAVADA,
  TEXTO_FOTO_JA_TINHA,
  TEXTO_FOTO_NAO_IMPORTADA,
  TEXTO_RESULTADO_TITULO,
  textoComErro,
  textoForaDoResultado,
  textoGravadas,
  textoJaTinhamFoto,
  textoMotivo,
  textoRefCorSku,
} from "@/lib/import/fotos-cor/textos";
import type { PlanoFotos, ResultadoFoto } from "@/lib/import/fotos-cor/tipos";
import { baixarAbasXlsx } from "@/lib/import/template";

export type ResultadoFotosPorCorProps = {
  /** O plano que foi confirmado (a lista dos que ficaram de fora vem dele). */
  plano: PlanoFotos;
  resultados: ResultadoFoto[];
  /** Fuso horário da loja (opcional; padrão `STORE_TIMEZONE`). */
  fuso?: string;
};

type Status = ResultadoFoto["status"];

const TOM: Record<Status, StatusTone> = { gravada: "success", ja_tinha: "neutral", erro: "danger" };
const ROTULO: Record<Status, string> = {
  gravada: TEXTO_FOTO_GRAVADA,
  ja_tinha: TEXTO_FOTO_JA_TINHA,
  erro: TEXTO_FOTO_ERRO,
};
/** Quem merece atenção vem primeiro: erro, depois "já tinha foto", depois as gravadas (a ordem do lote vale dentro de cada uma). */
const RANQUE: Record<Status, number> = { erro: 0, ja_tinha: 1, gravada: 2 };

/** O que explicar abaixo da foto: o erro dela, ou o porquê de não ter gravado ("já tem foto"); a gravada não precisa. */
function detalheDe(r: ResultadoFoto): string | null {
  if (r.status === "erro") return r.mensagem ?? null;
  if (r.status === "ja_tinha") return textoMotivo({ codigo: "ja_tinha_foto", item: r.item });
  return null;
}

export function ResultadoFotosPorCor({
  plano,
  resultados,
  fuso,
}: ResultadoFotosPorCorProps): JSX.Element {
  const contagem = useMemo(() => {
    const c = { gravada: 0, ja_tinha: 0, erro: 0 };
    for (const r of resultados) c[r.status]++;
    return c;
  }, [resultados]);
  const ordenados = useMemo(
    () => [...resultados].sort((a, b) => RANQUE[a.status] - RANQUE[b.status]),
    [resultados],
  );
  const { deFora } = plano;

  const baixar = () => {
    try {
      baixarAbasXlsx(montarRelatorioFotos(plano, resultados), nomeArquivoRelatorioFotos(new Date(), fuso));
    } catch (e) {
      toast.error(mensagemErro(e, TEXTO_FALHA_RELATORIO));
    }
  };

  return (
    <div className="space-y-6" data-resultado-fotos>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{TEXTO_RESULTADO_TITULO}</h3>
        <Button variant="outline" size="sm" onClick={baixar}>
          <Download className="mr-2 h-4 w-4" /> {TEXTO_BAIXAR_RELATORIO}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2" data-contagem>
        <StatusBadge tone="success">{textoGravadas(contagem.gravada)}</StatusBadge>
        {contagem.ja_tinha > 0 && (
          <StatusBadge tone="neutral">{textoJaTinhamFoto(contagem.ja_tinha)}</StatusBadge>
        )}
        {contagem.erro > 0 && (
          <StatusBadge tone="danger">{textoComErro(contagem.erro)}</StatusBadge>
        )}
        {deFora.length > 0 && (
          <StatusBadge tone="warning">{textoForaDoResultado(deFora.length)}</StatusBadge>
        )}
      </div>

      {ordenados.length > 0 && (
        <ul className="space-y-2" data-secao="resultados">
          {ordenados.map((r) => {
            const detalhe = detalheDe(r);
            return (
              <li
                key={r.arquivoId}
                data-resultado={r.arquivoId}
                data-status={r.status}
                className="flex items-start gap-3 rounded-md border p-2 text-sm"
              >
                <StatusBadge tone={TOM[r.status]} className="shrink-0">
                  {ROTULO[r.status]}
                </StatusBadge>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{r.item.nome}</p>
                  <p className="text-xs text-muted-foreground">{textoRefCorSku(r.item)}</p>
                  <p className="truncate text-xs text-muted-foreground">{r.nome}</p>
                  {detalhe && <p className="text-xs text-muted-foreground">{detalhe}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {deFora.length > 0 && (
        <section className="space-y-2" data-secao="de-fora">
          <h3 className="text-sm font-semibold">{textoForaDoResultado(deFora.length)}</h3>
          <ul className="space-y-2">
            {deFora.map((f) => (
              <li
                key={f.arquivoId}
                data-fora={f.arquivoId}
                className="flex items-start gap-3 rounded-md border p-2 text-sm"
              >
                <StatusBadge tone="warning" className="shrink-0">
                  {TEXTO_FOTO_NAO_IMPORTADA}
                </StatusBadge>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{f.nome}</p>
                  <p className="text-xs text-muted-foreground">{textoMotivo(f.motivo)}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
