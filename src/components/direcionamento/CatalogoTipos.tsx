// Reforma do Direcionamento — T5: catálogo AGRUPADO de tipos de regra (Quantidade / Limites / Condição / Ajustes de tamanho) + "criar um jeito novo".
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TipoSimples } from "@/lib/direcionamento/tipos";
import { GRUPOS_CATALOGO, TIPO_META } from "@/lib/direcionamento/regras-editor";

export function CatalogoTipos({
  onAdicionar,
  onNovoJeito,
  disabled,
  motivo,
}: {
  onAdicionar: (t: TipoSimples) => void;
  onNovoJeito: () => void;
  disabled: boolean;
  /** por que está travado (leitor, não-admin, limite de regras) — aparece como `title`. */
  motivo?: string;
}) {
  return (
    <div className="space-y-4" data-testid="catalogo">
      {GRUPOS_CATALOGO.map((g) => (
        <section key={g.id} className="space-y-2">
          <div>
            <h4 className="text-sm font-semibold">{g.rotulo}</h4>
            <p className="text-xs text-muted-foreground">{g.descricao}</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {g.tipos.map((t) => (
              <Button
                key={t}
                type="button"
                variant="outline"
                disabled={disabled}
                title={disabled ? motivo : TIPO_META[t].descricao}
                data-testid={`catalogo-tipo-${t}`}
                className="h-auto justify-start whitespace-normal py-2 text-left"
                onClick={() => onAdicionar(t)}
              >
                <span className="flex flex-col items-start">
                  <span className="font-medium">{TIPO_META[t].rotulo}</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {TIPO_META[t].descricao}
                  </span>
                </span>
              </Button>
            ))}
          </div>
        </section>
      ))}
      <Button
        type="button"
        variant="secondary"
        disabled={disabled}
        title={disabled ? motivo : "Monte uma regra por blocos"}
        data-testid="catalogo-novo-jeito"
        onClick={onNovoJeito}
      >
        <Sparkles /> Criar um jeito novo
      </Button>
    </div>
  );
}
