// NOTA: O banco não armazena hex de cor hoje — `color` é opcional e pode ser undefined.
// Quando ausente, usa fallback neutro via var(--muted).
import { cn } from "@/lib/utils";

interface VarianteSwatchProps {
  color?: string;
  label?: string;
  className?: string;
}

export function VarianteSwatch({ color, label, className }: VarianteSwatchProps) {
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      <div
        className="h-3 w-3 rounded-sm border"
        style={{ backgroundColor: color ?? "var(--muted)" }}
      />
      {label && (
        <span className="text-xs text-muted-foreground">{label}</span>
      )}
    </span>
  );
}
