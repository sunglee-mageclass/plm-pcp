// Medidas do relatório: checkboxes agrupados. Medida que o usuário não pode ver (custo/preço) aparece DESABILITADA com o motivo
// (a tela só avisa; quem mascara de verdade é o servidor). Agrupamento por prefixo da chave/gate — o catálogo não tem "grupo" de medida.
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { MEDIDAS, type Medida, type MedidaKey } from "@/lib/relatorio/catalogo";
import { motivoMedidaBloqueada } from "@/lib/relatorio/gates";
import { useAuth } from "@/hooks/useAuth";

type Grupo = { titulo: string; itens: Medida[] };

function agrupar(): Grupo[] {
  const g = (titulo: string, f: (m: Medida) => boolean): Grupo => ({ titulo, itens: MEDIDAS.filter(f) });
  const leadtime = (m: Medida) => m.key.startsWith("leadtime_");
  const preco = (m: Medida) => m.gate.startsWith("preco_");
  const custo = (m: Medida) => m.gate === "custo";
  const pct = (m: Medida) => m.key.startsWith("pct_");
  return [
    g("Volume", (m) => !leadtime(m) && !preco(m) && !custo(m) && !pct(m)),
    g("Custo", custo),
    g("Preço", preco),
    g("Lead time", leadtime),
    g("Percentuais", pct),
  ].filter((x) => x.itens.length > 0);
}
const GRUPOS = agrupar();

export function MedidasEditor({
  value, onChange, incluirReprovados,
}: { value: MedidaKey[]; onChange: (v: MedidaKey[]) => void; incluirReprovados: boolean }) {
  const { canView } = useAuth();
  const alternar = (k: MedidaKey) => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k]);

  return (
    <div className="space-y-4">
      {GRUPOS.map((g) => (
        <fieldset key={g.titulo} className="space-y-1">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.titulo}</legend>
          <div className="grid gap-x-4 gap-y-0.5 sm:grid-cols-2 xl:grid-cols-3">
            {g.itens.map((m) => {
              const motivo = motivoMedidaBloqueada(m, canView, incluirReprovados);
              const marcada = value.includes(m.key);
              // Já marcada e bloqueada (ex.: relatório salvo): deixa DESMARCAR, mas não marcar de novo.
              const desabilitada = motivo != null && !marcada;
              return (
                <label
                  key={m.key}
                  title={motivo ?? undefined}
                  className={cn(
                    "flex items-start gap-2 rounded px-1 py-1.5 text-sm max-md:min-h-11",
                    desabilitada ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-muted",
                  )}
                >
                  <Checkbox checked={marcada} disabled={desabilitada} onCheckedChange={() => alternar(m.key)} className="mt-0.5" />
                  <span className="min-w-0">
                    <span className="block">{m.rotulo}</span>
                    {motivo && (
                      <span className={cn("block text-xs", marcada ? "text-warning" : "text-muted-foreground")}>
                        {motivo}{marcada ? " — virá sem valor" : ""}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
