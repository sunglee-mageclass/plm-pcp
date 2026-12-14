import { useMemo, useState, type SyntheticEvent } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { filtrarProdutos } from "@/lib/direcionamento-indice";

/**
 * A lupa vive DENTRO de Sheets (Radix Dialog): o `react-remove-scroll` do Sheet come wheel/touch do popover (que é portado para o
 * `body`) e a lista aparece com barra mas NÃO rola (bug Radix, issue 1159 de primitives; mesmo conserto do `MoverEtapaMenu`/`FilterButton`).
 * `overscroll-contain touch-pan-y` cuidam do CSS; este handler PARA a propagação do wheel/touch ANTES de o remove-scroll capturar
 * (não cancela o scroll nativo do próprio container).
 */
const pararScroll = (e: SyntheticEvent) => e.stopPropagation();

/** Um produto que a lupa sabe achar. `sub` é o NOME da subcoleção (texto); `detalhe` é livre (ex.: coleção, linha). */
export type ItemLupa = {
  id: string;
  nome: string | null;
  ref: string | null;
  sub: string | null;
  detalhe?: string | null;
  /** Mostra o selo "Reprovado" (o produto continua achável: a lupa localiza, não esconde). */
  reprovado?: boolean;
  /** Vaga do Plan. Tecido sem card (sem REF; casa só pelo nome). */
  vaga?: boolean;
};

/**
 * Lupa de produto — "ache esse produto" nas telas de planejamento (Plan. Tecido, Produto Acabado, Produto Importado).
 * Botão com a lupa → Popover com Command (mesmo padrão do `OcRoloCombobox`/`DirecionamentoLupa`). A busca é nossa
 * (`filtrarProdutos`, `shouldFilter={false}`): nome + REF juntos, sem acento, cada palavra digitada precisa aparecer.
 *
 * A lupa só LOCALIZA e AVISA (`onEscolher`): não filtra nem esconde nada na tela — quem usa decide o que fazer com o produto
 * escolhido (trocar a subcoleção, soltar filtros de exibição, rolar até o card e destacá-lo). Termo vazio lista os primeiros
 * `maxResultados`; digitar refina. Ao fechar (escolhendo ou não), o termo volta a vazio.
 */
export function LupaProduto({
  itens,
  onEscolher,
  placeholder = "Localizar por nome ou REF…",
  rotulo = "Localizar produto",
  maxResultados = 30,
}: {
  itens: ItemLupa[];
  onEscolher: (item: ItemLupa) => void;
  placeholder?: string;
  rotulo?: string;
  maxResultados?: number;
}) {
  const [aberto, setAberto] = useState(false);
  const [termo, setTermo] = useState("");

  const achados = useMemo(() => filtrarProdutos(itens, termo), [itens, termo]);
  const visiveis = useMemo(() => achados.slice(0, maxResultados), [achados, maxResultados]);

  const mudarAberto = (o: boolean) => {
    setAberto(o);
    if (!o) setTermo(""); // reabrir começa limpo
  };
  const escolher = (item: ItemLupa) => {
    mudarAberto(false);
    onEscolher(item);
  };

  return (
    <Popover open={aberto} onOpenChange={mudarAberto}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" aria-label={rotulo} aria-expanded={aberto} className="gap-1.5 max-md:min-w-11">
          <Search />
          {/* No celular só o ícone aparece (toque de 44px); o rótulo fica para leitor de tela. */}
          <span className="max-md:sr-only">{rotulo}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(92vw,28rem)] p-0">
        <Command shouldFilter={false} label={rotulo}>
          <CommandInput value={termo} onValueChange={setTermo} placeholder={placeholder} />
          <CommandList
            className="max-h-[min(60vh,var(--radix-popover-content-available-height,60vh))] overscroll-contain touch-pan-y"
            onWheel={pararScroll}
            onTouchMove={pararScroll}
          >
            <CommandEmpty>Nenhum produto com esse nome ou REF.</CommandEmpty>
            {visiveis.map((it) => (
              <CommandItem
                key={it.id}
                value={it.id}
                data-id={it.id}
                data-testid="lupa-produto-resultado"
                onSelect={() => escolher(it)}
                className="gap-2 py-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{it.nome || "—"}</span>
                  <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="shrink-0 font-mono text-primary">{it.ref || "—"}</span>
                    {it.sub && <span className="truncate">· {it.sub}</span>}
                    {it.detalhe && <span className="truncate">· {it.detalhe}</span>}
                  </span>
                </span>
                {it.reprovado && <StatusBadge tone="danger">Reprovado</StatusBadge>}
                {it.vaga && <StatusBadge tone="neutral">Vaga</StatusBadge>}
              </CommandItem>
            ))}
          </CommandList>
          {achados.length > visiveis.length && (
            <div className="border-t px-3 py-1.5 text-xs text-muted-foreground">
              Mostrando {visiveis.length} de {achados.length} — digite mais para refinar.
            </div>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  );
}
