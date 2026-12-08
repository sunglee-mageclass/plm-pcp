// Reforma do Direcionamento — T5: construtor de CONDIÇÕES ("só quando…"). Os campos/operadores vêm de `tipos.ts` via `regras-editor`
// (nunca digitados aqui). Texto e sim/não só aceitam `=`; `eh_repeticao` grava boolean de verdade.
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { CampoCondicao, Condicao, Conector, Operador } from "@/lib/direcionamento/tipos";
import {
  CAMPO_META,
  GRUPOS_CAMPOS,
  OP_ROTULO,
  TIPOS_PRODUTO,
  condicaoNova,
  fraseCondicoes,
  margemAplica,
  operadoresDoCampo,
  trocarCampoCondicao,
  trocarOperador,
} from "@/lib/direcionamento/regras-editor";
import { CONECTORES } from "@/lib/direcionamento/tipos";
import { NumField, SimNao, type CtxRegras } from "./RegrasCampos";

function CondicaoLinha({
  c,
  i,
  onChange,
  onRemove,
  ctx,
}: {
  c: Condicao;
  i: number;
  onChange: (c: Condicao) => void;
  onRemove: () => void;
  ctx: CtxRegras;
}) {
  const nat = CAMPO_META[c.campo].natureza;
  const dis = !ctx.podeEditar;
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 p-2"
      data-testid="cond-linha"
      data-campo={c.campo}
    >
      <Select
        value={c.campo}
        onValueChange={(v) => onChange(trocarCampoCondicao(c, v as CampoCondicao))}
        disabled={dis}
      >
        <SelectTrigger
          className="w-52"
          aria-label={`Campo da condição ${i + 1}`}
          data-testid="cond-campo"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {GRUPOS_CAMPOS.map((g) => (
            <SelectGroup key={g.id}>
              <SelectLabel>{g.rotulo}</SelectLabel>
              {g.campos.map((k) => (
                <SelectItem key={k} value={k}>
                  {CAMPO_META[k].rotulo}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>

      {c.campo === "peca_tamanho" && (
        <span className="text-xs text-muted-foreground" data-testid="cond-tamanho-rotulo">
          Nº do tamanho na grade do produto (1º = menor tamanho que o produto tem)
        </span>
      )}
      {c.campo === "peca_tamanho" && (
        <Select
          value={String(c.tamanho ?? 0)}
          onValueChange={(v) => onChange({ ...c, tamanho: Number(v) })}
          disabled={dis}
        >
          <SelectTrigger
            className="w-24"
            aria-label="Nº do tamanho na grade do produto"
            data-testid="cond-tamanho"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Array.from({ length: Math.max(ctx.tamanhos.length, 1) }, (_, k) => (
              <SelectItem key={k} value={String(k)}>
                {k + 1}º
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {nat === "booleano" && (
        <>
          <span className="text-sm text-muted-foreground">é</span>
          <SimNao
            value={c.valor === true}
            onChange={(v) =>
              onChange({
                campo: c.campo,
                op: "=",
                valor: v,
                ...(c.conect ? { conect: c.conect } : {}),
              })
            }
            disabled={dis}
            testidPrefix="cond-bool"
          />
        </>
      )}

      {nat === "texto" && (
        <>
          <span className="text-sm text-muted-foreground">é igual a</span>
          {c.campo === "tipo_produto" ? (
            <Select
              value={String(c.valor)}
              onValueChange={(v) => onChange({ ...c, op: "=", valor: v })}
              disabled={dis}
            >
              <SelectTrigger
                className="w-40"
                aria-label="Tipo do produto"
                data-testid="cond-valor-texto"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIPOS_PRODUTO.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.rotulo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              className="w-48"
              value={String(c.valor ?? "")}
              disabled={dis}
              placeholder={CAMPO_META[c.campo].rotulo}
              aria-label={CAMPO_META[c.campo].rotulo}
              data-testid="cond-valor-texto"
              onChange={(e) => onChange({ ...c, op: "=", valor: e.target.value })}
            />
          )}
        </>
      )}

      {nat === "numero" && (
        <>
          <Select
            value={c.op}
            onValueChange={(v) => onChange(trocarOperador(c, v as Operador))}
            disabled={dis}
          >
            <SelectTrigger className="w-36" aria-label="Operador" data-testid="cond-operador">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {operadoresDoCampo(c.campo).map((o) => (
                <SelectItem key={o} value={o}>
                  {OP_ROTULO[o]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <NumField
            value={typeof c.valor === "number" ? c.valor : 0}
            max={99999}
            integer={c.campo !== "faixa_preco"}
            disabled={dis}
            aria-label="Valor"
            data-testid="cond-valor"
            onChange={(n) => onChange({ ...c, valor: n })}
          />
          {c.op === "entre" && (
            <>
              <span className="text-sm text-muted-foreground">e</span>
              <NumField
                value={c.valor2 ?? 0}
                max={99999}
                integer={c.campo !== "faixa_preco"}
                disabled={dis}
                aria-label="Segundo valor"
                data-testid="cond-valor2"
                onChange={(n) => onChange({ ...c, valor2: n })}
              />
            </>
          )}
          {margemAplica(c) && (
            <label className="flex items-center gap-1 text-sm text-muted-foreground">
              folga ±
              <NumField
                value={c.margem ?? 0}
                max={99999}
                integer={c.campo !== "faixa_preco"}
                disabled={dis}
                aria-label="Folga (margem)"
                data-testid="cond-margem"
                className="w-20"
                onChange={(n) => onChange({ ...c, margem: n })}
              />
            </label>
          )}
        </>
      )}

      {ctx.podeEditar && (
        <Button
          type="button"
          variant="ghost"
          size="iconSm"
          className="ml-auto"
          aria-label={`Remover condição ${i + 1}`}
          onClick={onRemove}
        >
          <Trash2 />
        </Button>
      )}
    </div>
  );
}

/** Lista de condições ligadas por E / OU (esquerda → direita, sem precedência — igual ao motor) + a frase ao vivo. */
export function CondicaoBuilder({
  condicoes,
  onChange,
  ctx,
}: {
  condicoes: Condicao[];
  onChange: (c: Condicao[]) => void;
  ctx: CtxRegras;
}) {
  const set = (i: number, c: Condicao) => onChange(condicoes.map((x, j) => (j === i ? c : x)));
  return (
    <div className="space-y-2" data-testid="cond-builder">
      {condicoes.map((c, i) => (
        <div key={i} className="space-y-2">
          {i > 0 && (
            <div
              className="flex items-center gap-1"
              role="group"
              aria-label={`Ligar a condição ${i + 1}`}
            >
              {CONECTORES.map((k: Conector) => (
                <Button
                  key={k}
                  type="button"
                  size="sm"
                  variant={(c.conect ?? "E") === k ? "default" : "outline"}
                  aria-pressed={(c.conect ?? "E") === k}
                  disabled={!ctx.podeEditar}
                  data-testid={`cond-conect-${i}-${k}`}
                  onClick={() => set(i, { ...c, conect: k })}
                >
                  {k}
                </Button>
              ))}
            </div>
          )}
          <CondicaoLinha
            c={c}
            i={i}
            ctx={ctx}
            onChange={(n) => set(i, n)}
            onRemove={() => onChange(condicoes.filter((_, j) => j !== i))}
          />
        </div>
      ))}
      {ctx.podeEditar && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="cond-adicionar"
          onClick={() =>
            onChange([
              ...condicoes,
              condicoes.length > 0 ? { ...condicaoNova(), conect: "E" } : condicaoNova(),
            ])
          }
        >
          <Plus /> Adicionar condição
        </Button>
      )}
      <p className="text-xs text-muted-foreground" data-testid="cond-frase">
        {condicoes.length > 0
          ? `Só quando ${fraseCondicoes(condicoes, ctx.tamanhos)}.`
          : "Sem condições: vale sempre."}
      </p>
    </div>
  );
}
