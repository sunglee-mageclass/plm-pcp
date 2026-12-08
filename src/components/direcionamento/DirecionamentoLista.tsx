import { Compass } from "lucide-react";
import { SkeletonTableRow } from "@/components/shared/Skeletons";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { SortTh, type SortDir } from "@/components/shared/sort";
import { VersaoBadge } from "@/components/shared/VersaoBadge";
import { RevisaoErroBadge } from "@/components/producao/RevisaoErro";
import { ModeloFotoHoverRow, ModeloResumoLinhaMobile } from "@/components/shared/ModeloFotoHover";
import { DesconfirmarBotao, DirStatusSelo } from "@/components/direcionamento/DirecionamentoStatus";
import type { DirProduto } from "@/lib/direcionamento-indice";

type SortState = { sortKey: string | null; sortDir: SortDir; toggle: (k: string) => void };

/**
 * Aba **Lista** do índice do Direcionamento — a tabela de sempre (visão de conjunto), agora com o selo
 * "Confirmado" + botão "Desconfirmar" por linha. As linhas chegam JÁ filtradas e ordenadas (o pai dono do `useSort`).
 * A ordenação por Status (confirmados × pendentes) é a do cabeçalho "Status" (`dir_status`).
 */
export function DirecionamentoLista({
  rows, isLoading, sortState, refLabel, readOnly, desconfirmando, onAbrir, onDesconfirmar,
}: {
  rows: DirProduto[];
  isLoading: boolean;
  sortState: SortState;
  refLabel: string;
  readOnly: boolean;
  desconfirmando: boolean;
  onAbrir: (modeloId: string) => void;
  onDesconfirmar: (p: DirProduto) => void;
}) {
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-sm card-table card-table-foto">
        <thead className="bg-muted/50 text-left">
          <tr>
            <SortTh label={refLabel} sortKey="ref" sortState={sortState} className="px-4 py-2" />
            <SortTh label="Nome" sortKey="nome" sortState={sortState} className="px-4 py-2" />
            <SortTh label="Categoria" sortKey="categoria_nome" sortState={sortState} className="px-4 py-2" />
            <SortTh label="Coleção" sortKey="colecao" sortState={sortState} className="px-4 py-2" />
            <SortTh label="Status" sortKey="dir_status" sortState={sortState} className="px-4 py-2" />
          </tr>
        </thead>
        <tbody>
          {isLoading && <SkeletonTableRow cols={5} />}
          {!isLoading && rows.length === 0 && (
            <tr><td colSpan={5} className="p-0"><EmptyState icon={Compass} title="Nenhum modelo disponível" description="Modelos prontos para direcionamento aparecerão aqui." className="border-0 rounded-none" /></td></tr>
          )}
          {rows.map((r) => {
            const fontes = [(r.fotos_modelo as string[] | null)?.[0], r.desenho_tecnico_url as string | null, r.croqui_url as string | null];
            const botao = (
              <DesconfirmarBotao produto={r} readOnly={readOnly} pendente={desconfirmando} onDesconfirmar={onDesconfirmar} />
            );
            return (
              <ModeloFotoHoverRow key={r.modelo_id} fontes={fontes} nome={r.nome}>
                <tr
                  data-testid="dir-linha"
                  data-modelo={r.modelo_id}
                  className="border-t hover:bg-muted/30 cursor-pointer"
                  onClick={() => onAbrir(r.modelo_id)}
                >
                  <ModeloResumoLinhaMobile
                    fontes={fontes}
                    refModelo={r.ref}
                    versao={r.versao}
                    nome={r.nome}
                    categoria={r.categoria_nome as string | null}
                    extra={<span className="inline-flex flex-wrap items-center gap-1"><DirStatusSelo status={r.dir_status} />{botao}</span>}
                  />
                  <td className="px-4 py-2">
                    <span className="inline-flex items-center gap-2">
                      <span className="font-mono text-primary">{r.ref ?? "—"}</span>
                      <VersaoBadge versao={r.versao} className="text-[10px]" />
                      <RevisaoErroBadge revisao={r.revisao_pendente as any} etapa="direcionamento" />
                    </span>
                  </td>
                  <td className="px-4 py-2" data-label="Nome">{r.nome ?? "—"}</td>
                  <td className="px-4 py-2 text-muted-foreground" data-label="Categoria">{(r.categoria_nome as string | null) ?? "—"}</td>
                  <td className="px-4 py-2 text-muted-foreground" data-label="Coleção">{r.colecao ?? "—"}</td>
                  <td className="px-4 py-2" data-label="Status">
                    <span className="inline-flex flex-wrap items-center gap-1">
                      <DirStatusSelo status={r.dir_status} />
                      {botao}
                    </span>
                  </td>
                </tr>
              </ModeloFotoHoverRow>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
