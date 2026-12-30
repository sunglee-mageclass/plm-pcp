import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/shared/NumberInput";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Plus, Trash2 } from "lucide-react";
import { fmtNum } from "@/lib/format";
import { classeCopiado } from "@/components/desenvolvimento/importar/highlight";

export type CustoAdicional = { descricao: string; valor: number };

// Régua ÚNICA da coluna de valores + calha reservada da lixeira em TODAS as linhas — assim os
// valores (texto e input) terminam no MESMO eixo à direita, mesmo nas linhas com lixeira (laudo).
const VAL = "w-28 shrink-0 text-right tabular-nums";
const GUT = "w-9 max-md:w-11 shrink-0";

function LinhaFixa({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex items-center gap-2 ${strong ? "font-semibold text-base" : ""}`}>
      <span className="flex-1 min-w-0 truncate">{label}</span>
      {/* pr-3 = padding interno do input → o "0,00" do texto alinha com o "0,00" digitado. */}
      <span className={`${VAL} pr-3`}>R$ {fmtNum(value)}</span>
      <span className={GUT} aria-hidden />
    </div>
  );
}

export function ModeloCustosSection({
  totals,
  custosAdicionais,
  onChangeCustos,
  camposCopiados = new Set(),
  onCampoEditado,
  readOnly = false,
}: {
  totals: { tecido: number; forro: number; entretela: number; aviamento: number; etiqueta: number; peca: number };
  custosAdicionais: CustoAdicional[];
  onChangeCustos: (v: CustoAdicional[]) => void;
  camposCopiados?: Set<string>;
  onCampoEditado?: (k: string) => void;
  /** F5a QA B-1 (Sheet do Dev só leitura): esconde "Adicionar custo" e a lixeira de cada linha
   * (o fieldset do pai já bloqueia o clique; isto some com a afordância que parecia clicável). */
  readOnly?: boolean;
}) {
  const patch = (i: number, p: Partial<CustoAdicional>) => {
    onChangeCustos(custosAdicionais.map((c, idx) => (idx === i ? { ...c, ...p } : c)));
    onCampoEditado?.("custos_adicionais");
  };
  const add = () => { onChangeCustos([...custosAdicionais, { descricao: "", valor: 0 }]); onCampoEditado?.("custos_adicionais"); };
  const remove = (i: number) => { onChangeCustos(custosAdicionais.filter((_, idx) => idx !== i)); onCampoEditado?.("custos_adicionais"); };

  return (
    <Card className="p-4 space-y-1.5 text-sm">
      <LinhaFixa label="Tecido" value={totals.tecido} />
      <LinhaFixa label="Forro" value={totals.forro} />
      <LinhaFixa label="Entretela" value={totals.entretela} />
      <LinhaFixa label="Aviamento" value={totals.aviamento} />
      <LinhaFixa label="Etiquetas" value={totals.etiqueta} />

      {/* Mão de obra por serviço: editor completo (`MaoObraEditor`) em card PRÓPRIO, logo
          abaixo desta — entra no "Custo de 1 Peça" abaixo (Σ modelo_servico_mo.valor, já
          embutida em `totals.peca` pelo componente-pai) sem repetir a linha aqui. */}

      {/* Custos adicionais (descrição + valor por peça) — entram no Custo de 1 Peça E no custo real.
          Valor na régua VAL + lixeira na calha GUT: alinha com as linhas fixas. */}
      <div className={classeCopiado(camposCopiados, "custos_adicionais")}>
        {custosAdicionais.map((c, i) => (
          <div key={i} className="flex items-center gap-2 mb-1">
            <Input
              className="flex-1 min-w-0"
              placeholder="Descrição do custo"
              value={c.descricao}
              onChange={(e) => patch(i, { descricao: e.target.value })}
              data-colab-path={`custo-descricao:${c.descricao}`}
            />
            <NumberInput
              className={VAL}
              placeholder="ex. 0,00"
              value={c.valor || ""}
              onChange={(e) => patch(i, { valor: Number(e.target.value) || 0 })}
              data-colab-path={`custo-valor:${c.descricao}`}
            />
            {!readOnly && (
              <Button variant="ghost" size="icon" className="h-9 w-9 max-md:h-11 max-md:w-11 shrink-0 text-muted-foreground" onClick={() => remove(i)} aria-label="Remover custo" title="Remover">
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        ))}
      </div>

      {/* "Adicionar custo": link leve (mockup) em vez de botão outline full-width. */}
      {!readOnly && (
        <button type="button" onClick={add} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
          <Plus className="h-3.5 w-3.5" /> Adicionar custo
        </button>
      )}

      <Separator className="my-2" />
      <LinhaFixa label="Custo de 1 Peça" value={totals.peca} strong />
    </Card>
  );
}
