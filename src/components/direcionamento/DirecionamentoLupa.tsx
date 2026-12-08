import { useMemo, useState } from "react";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { VersaoBadge } from "@/components/shared/VersaoBadge";
import { RevisaoErroBadge } from "@/components/producao/RevisaoErro";
import { ModeloResumoFoto } from "@/components/shared/ModeloResumoFoto";
import { DesconfirmarBotao, DirStatusSelo } from "@/components/direcionamento/DirecionamentoStatus";
import { filtrarProdutos, type DirProduto } from "@/lib/direcionamento-indice";

/** Teto de produtos listados (a busca refina para achar um específico). */
export const LIMITE_RESULTADOS_LUPA = 30;

/**
 * Índice do Direcionamento (tela ÚNICA, sem abas): barra de busca por nome/REF (sem acento, `semAcento`),
 * mesmo padrão do `OcRoloCombobox` (Command + CommandInput), só que INLINE (sem Popover: é a tela, não um campo).
 * A filtragem é nossa (`filtrarProdutos`, `shouldFilter={false}`) para valer nome + REF juntos e ser testável.
 * `produtos` chega JÁ com os filtros do FilterButton aplicados e é listado logo ao abrir (até o teto); a busca só REFINA.
 * Escolher um resultado abre o detalhe.
 */
export function DirecionamentoLupa({
  produtos, isLoading, refLabel, readOnly, desconfirmando, onAbrir, onDesconfirmar,
}: {
  produtos: DirProduto[];
  isLoading: boolean;
  refLabel: string;
  readOnly: boolean;
  desconfirmando: boolean;
  onAbrir: (modeloId: string) => void;
  onDesconfirmar: (p: DirProduto) => void;
}) {
  const [busca, setBusca] = useState("");
  // Sem texto = os produtos do filtro atual (como no mockup); digitar só REFINA (`filtrarProdutos` com busca vazia devolve tudo).
  const achados = useMemo(() => filtrarProdutos(produtos, busca), [produtos, busca]);
  const visiveis = achados.slice(0, LIMITE_RESULTADOS_LUPA);

  return (
    <Command shouldFilter={false} className="rounded-lg border bg-card" label="Buscar produto">
      <CommandInput
        value={busca}
        onValueChange={setBusca}
        placeholder={`Buscar produto por nome ou ${refLabel}…`}
        autoFocus
      />
      <CommandList className="max-h-[60vh]">
        {isLoading ? (
          <div className="py-6 text-center text-sm text-muted-foreground">Carregando…</div>
        ) : (
          <>
            {achados.length === 0 && <CommandEmpty>Nenhum produto encontrado.</CommandEmpty>}
            {visiveis.map((p) => (
              <CommandItem
                key={p.modelo_id}
                value={p.modelo_id}
                data-testid="dir-resultado"
                data-modelo={p.modelo_id}
                onSelect={() => onAbrir(p.modelo_id)}
                className="gap-3 py-2"
              >
                <ModeloResumoFoto
                  fontes={[(p.fotos_modelo as string[] | null)?.[0], p.desenho_tecnico_url as string | null, p.croqui_url as string | null]}
                  nome={p.nome}
                  className="h-12 w-12"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{p.nome ?? "—"}</span>
                  <span className="flex items-center gap-2 truncate text-xs text-muted-foreground">
                    <span className="font-mono text-primary">{p.ref ?? "—"}</span>
                    <VersaoBadge versao={p.versao} className="text-[10px]" />
                    <RevisaoErroBadge revisao={p.revisao_pendente as any} etapa="direcionamento" />
                    {p.colecao && <span className="truncate">· {p.colecao}</span>}
                  </span>
                </span>
                <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                  <DirStatusSelo status={p.dir_status} />
                  <DesconfirmarBotao produto={p} readOnly={readOnly} pendente={desconfirmando} onDesconfirmar={onDesconfirmar} />
                </span>
              </CommandItem>
            ))}
            {achados.length > visiveis.length && (
              <div className="border-t py-2 text-center text-xs text-muted-foreground">
                Mostrando {visiveis.length} de {achados.length} — refine a busca.
              </div>
            )}
          </>
        )}
      </CommandList>
    </Command>
  );
}
