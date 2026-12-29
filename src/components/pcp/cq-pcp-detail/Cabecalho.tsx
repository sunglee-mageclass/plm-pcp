// Cabeçalho SÓ LEITURA do Sheet "Medidas da Peça" (CQ do PCP, Deploy F, Tarefa 14): foto com zoom, nome, REF + versão, referência do molde, proporção e a Grade Real por
// cor × tamanho com o total. Nada aqui grava; tudo vem pronto de `CqPcpDetail` (a regra de cada texto mora em `@/lib/cq-pcp` e `@/lib/cq-pcp-ficha`).
import type { ReactNode } from "react";
import { ModeloResumoFoto } from "@/components/shared/ModeloResumoFoto";
import { VersaoBadge } from "@/components/shared/VersaoBadge";
import type { ModeloDoCq } from "@/hooks/useCqPcpLista";
import type { CqPcpItem } from "@/lib/cq-pcp";
import type { GradeRealPorCor } from "@/lib/cq-pcp-ficha";
import { ColunasFicha, LARGURA_COLUNA_TOTAL_REM, larguraDaTabelaRem } from "./ColunasFicha";

const qtd = (n: number): string => n.toLocaleString("pt-BR");

function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

export function Cabecalho({
  item, modelo, proporcao, grade, colunas, rotuloTam,
}: {
  item: CqPcpItem;
  modelo: ModeloDoCq;
  /** A proporção já legível ("P:1 · M:2", "UN" no acessório, "—" sem peso). */
  proporcao: string;
  grade: GradeRealPorCor;
  /** As colunas de tamanho da Grade Real (chaves cheias) e o rótulo de cada uma no "Tamanho em" do produto. */
  colunas: string[];
  rotuloTam: (tam: string) => string;
}) {
  const molde = (modelo.molde ?? "").trim() || "—";
  return (
    <section aria-label="Dados da peça" className="space-y-4">
      <div className="flex items-start gap-3">
        <ModeloResumoFoto fonte={modelo} nome={item.nome} className="h-20 w-20" zoom />
        <dl className="grid min-w-0 flex-1 grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          <Campo rotulo="Nome">{item.nome || "—"}</Campo>
          <Campo rotulo="REF">
            <span className="inline-flex items-center gap-2">
              <span className="font-mono text-primary">{item.ref ?? "—"}</span>
              <VersaoBadge versao={item.versao} className="text-[10px]" />
            </span>
          </Campo>
          <Campo rotulo="Referência do molde">{molde}</Campo>
          <Campo rotulo="Proporção">{proporcao}</Campo>
        </dl>
      </div>

      <div>
        <h3 className="mb-1 text-sm font-semibold">Grade Real</h3>
        {grade.linhas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sem grade real registrada.</p>
        ) : (
          // Alinhamento (pedido do dono na prévia): títulos e números CENTRALIZADOS, "Cor" à esquerda, e as MESMAS larguras de coluna da tabela de Medidas (`ColunasFicha`, layout fixo): o tamanho daqui fica em cima do tamanho de lá.
          <div className="w-fit max-w-full overflow-x-auto rounded-md border">
            <table className="table-fixed text-sm" style={{ width: `${larguraDaTabelaRem(colunas.length, LARGURA_COLUNA_TOTAL_REM)}rem` }} aria-label="Grade Real por cor e tamanho">
              <ColunasFicha tamanhos={colunas.length} finalRem={LARGURA_COLUNA_TOTAL_REM} />
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="px-3 py-1.5 text-left font-medium">Cor</th>
                  {colunas.map((t) => (
                    <th key={t} className="px-2 py-1.5 text-center font-medium">{rotuloTam(t)}</th>
                  ))}
                  <th className="px-2 py-1.5 text-center font-medium">Total</th>
                </tr>
              </thead>
              <tbody>
                {grade.linhas.map((l) => (
                  <tr key={l.numero} className="border-t">
                    <td className="px-3 py-1.5 text-left">{l.rotulo}</td>
                    {colunas.map((t) => (
                      <td key={t} className="px-2 py-1.5 text-center tabular-nums">{l.grades[t] ? qtd(l.grades[t]) : "—"}</td>
                    ))}
                    <td className="px-2 py-1.5 text-center font-medium tabular-nums">{qtd(l.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t bg-muted/30 font-medium">
                  <td className="px-3 py-1.5 text-left">Total</td>
                  {colunas.map((t) => (
                    <td key={t} className="px-2 py-1.5 text-center tabular-nums">{grade.porTamanho[t] ? qtd(grade.porTamanho[t]) : "—"}</td>
                  ))}
                  <td className="px-2 py-1.5 text-center tabular-nums" data-total-geral="">{qtd(grade.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
