import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { VersaoBadge } from "@/components/shared/VersaoBadge";
import { RevisaoErroBadge } from "@/components/producao/RevisaoErro";
import { ModeloResumoFoto } from "@/components/shared/ModeloResumoFoto";
import { DesconfirmarBotao, DirStatusSelo } from "@/components/direcionamento/DirecionamentoStatus";
import { filtrarProdutos, type DirProduto } from "@/lib/direcionamento-indice";

/** Produtos por PÁGINA (a busca refina ANTES de paginar; a paginação alcança todos). */
export const LIMITE_RESULTADOS_LUPA = 30;

/**
 * Índice do Direcionamento (tela ÚNICA, sem abas): barra de busca por nome/REF (sem acento, `semAcento`),
 * mesmo padrão do `OcRoloCombobox` (Command + CommandInput), só que INLINE (sem Popover: é a tela, não um campo).
 * A filtragem é nossa (`filtrarProdutos`, `shouldFilter={false}`) para valer nome + REF juntos e ser testável.
 * `produtos` chega JÁ com os filtros do FilterButton aplicados e é listado logo ao abrir, paginado de 30 em 30; a busca só REFINA.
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
  const isMobile = useIsMobile();

  // Paginação (0-based). Volta à 1ª ao mudar a BUSCA (handler) ou o CONJUNTO filtrado (assinatura dos ids — não a identidade do array:
  // o refetch após desconfirmar recria `produtos` e não deve jogar a pessoa de volta à página 1).
  const [pagina, setPagina] = useState(0);
  const assinatura = useMemo(() => produtos.map((p) => p.modelo_id).join(","), [produtos]);
  const [assinaturaVista, setAssinaturaVista] = useState(assinatura);
  if (assinaturaVista !== assinatura) { setAssinaturaVista(assinatura); setPagina(0); }
  const totalPaginas = Math.max(1, Math.ceil(achados.length / LIMITE_RESULTADOS_LUPA));
  const paginaAtual = Math.min(pagina, totalPaginas - 1); // rede: página que deixou de existir (ex.: desconfirmou o último do filtro)
  const visiveis = achados.slice(paginaAtual * LIMITE_RESULTADOS_LUPA, (paginaAtual + 1) * LIMITE_RESULTADOS_LUPA);
  const listaRef = useRef<HTMLDivElement>(null);
  useEffect(() => { listaRef.current?.scrollTo?.({ top: 0 }); }, [paginaAtual]);

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
    <Command shouldFilter={false} className="bg-card" label="Buscar produto">
      <CommandInput
        value={busca}
        onValueChange={(v) => { setBusca(v); setPagina(0); }}
        placeholder={`Buscar produto por nome ou ${refLabel}…`}
        // Celular: autoFocus sobe o teclado ao abrir a tela e cobre a lista.
        autoFocus={!isMobile}
      />
      <CommandList ref={listaRef} className="max-h-[60vh]">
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
          </>
        )}
      </CommandList>
    </Command>
    {!isLoading && totalPaginas > 1 && (
      // Fora do <Command>: o Enter num botão daqui não pode disparar o onSelect do item selecionado do cmdk.
      <div className="flex items-center justify-between gap-2 border-t px-3 py-2" data-testid="dir-paginacao">
        <Button type="button" variant="ghost" size="sm" disabled={paginaAtual === 0} onClick={() => setPagina(paginaAtual - 1)}>
          <ChevronLeft /> Anterior
        </Button>
        <span className="text-xs text-muted-foreground">
          Página {paginaAtual + 1} de {totalPaginas} · {achados.length} produtos
        </span>
        <Button type="button" variant="ghost" size="sm" disabled={paginaAtual >= totalPaginas - 1} onClick={() => setPagina(paginaAtual + 1)}>
          Próxima <ChevronRight />
        </Button>
      </div>
    )}
    </div>
  );
}
