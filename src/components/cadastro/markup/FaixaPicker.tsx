import { useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";

const brl0 = (v: number) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 });

/**
 * Dropdown com LUPA para escolher UM ponto de preço entre as faixas (preço mín / máx por combinação).
 * Opções = as faixas; regra máx ≥ mín aplicada filtrando as opções (`limite`). Reusa o
 * Command/CommandInput do shadcn (busca por dígitos). `onPick(null)` = limpar.
 */
export function FaixaPicker({
  valor,
  faixas,
  onPick,
  rotulo,
  limite,
  disabled,
}: {
  valor: number | null;
  faixas: readonly number[];
  onPick: (v: number | null) => void;
  rotulo: string;
  /** { min } = só opções >= min (picker de MÁX); { max } = só opções <= max (picker de MÍN) */
  limite?: { min?: number | null; max?: number | null };
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const opts = faixas.filter((v) => {
    if (limite?.min != null && v < limite.min) return false;
    if (limite?.max != null && v > limite.max) return false;
    return true;
  });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs tabular-nums",
            "hover:border-primary disabled:cursor-not-allowed disabled:opacity-50",
          )}
        >
          {valor != null ? (
            <span className="font-bold text-primary">{brl0(valor)}</span>
          ) : (
            <span className="text-muted-foreground">{rotulo}</span>
          )}
          <ChevronsUpDown className="h-3 w-3 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[200px] p-0"
        onClick={(e) => e.stopPropagation()}
      >
        <Command filter={(value, search) => (search === "" || value.includes(search.replace(/\D/g, "")) ? 1 : 0)}>
          <CommandInput placeholder="buscar preço…" />
          <CommandList>
            <CommandEmpty>Nenhuma faixa.</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value="limpar"
                className="italic text-muted-foreground"
                onSelect={() => { onPick(null); setOpen(false); }}
              >
                — limpar —
              </CommandItem>
              {opts.map((v) => (
                <CommandItem
                  key={v}
                  value={String(v)}
                  className="tabular-nums"
                  onSelect={() => { onPick(v); setOpen(false); }}
                >
                  <span className={cn(v === valor && "font-bold text-primary")}>{brl0(v)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
