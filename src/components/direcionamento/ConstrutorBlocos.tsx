// Reforma do Direcionamento — T5: "criar um jeito novo" por BLOCOS = 1 QUANTIDADE + 0-N LIMITES + 0-N CONDIÇÕES, com a frase gerada ao vivo.
// Serializa como `{tipo:'blocos', quantidade, limites, condicoes}` (ver `serializarRegra`). Editar um composto existente usa o MESMO construtor.
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TIPOS_LIMITE,
  TIPOS_QUANTIDADE,
  type RegraBlocos,
  type RegraLimite,
  type RegraQuantidade,
} from "@/lib/direcionamento/tipos";
import {
  TIPO_META,
  blocoNovo,
  errosRegra,
  fraseRegra,
  limiteNovo,
  quantidadeNova,
} from "@/lib/direcionamento/regras-editor";
import { CondicaoBuilder } from "./CondicaoBuilder";
import { ParamsRegra } from "./ParamsRegra";
import { LojasPicker, type CtxRegras } from "./RegrasCampos";

function Bloco({
  numero,
  titulo,
  children,
}: {
  numero: number;
  titulo: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-lg border p-3">
      <h4 className="flex items-center gap-2 text-sm font-semibold">
        <span className="grid h-5 w-5 place-items-center rounded-full bg-primary text-xs text-primary-foreground">
          {numero}
        </span>
        {titulo}
      </h4>
      {children}
    </section>
  );
}

export function ConstrutorBlocos({
  value,
  onChange,
  ctx,
}: {
  value: RegraBlocos;
  onChange: (b: RegraBlocos) => void;
  ctx: CtxRegras;
}) {
  const q = value.quantidade;
  const setLimite = (i: number, l: RegraLimite) =>
    onChange({ ...value, limites: value.limites.map((x, j) => (j === i ? l : x)) });
  const frase = fraseRegra(value, { nomeLoja: ctx.nomeLoja, tamanhos: ctx.tamanhos });
  return (
    <div className="space-y-3" data-testid="construtor-blocos">
      <Bloco numero={1} titulo="Quantidade — quem recebe e quanto">
        <Select
          value={q.tipo}
          onValueChange={(t) =>
            onChange({ ...value, quantidade: quantidadeNova(t as RegraQuantidade["tipo"]) })
          }
          disabled={!ctx.podeEditar}
        >
          <SelectTrigger
            className="w-72"
            aria-label="Tipo de quantidade"
            data-testid="blocos-quantidade-tipo"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIPOS_QUANTIDADE.map((t) => (
              <SelectItem key={t} value={t}>
                {TIPO_META[t].rotulo}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {q.tipo !== "percent_lojas" && (
          <LojasPicker
            rotulo="Para quais lojas"
            value={value.lojas}
            ctx={ctx}
            onChange={(lojas) => onChange({ ...value, lojas })}
          />
        )}
        <ParamsRegra
          tipo={q.tipo}
          params={q.params}
          ctx={ctx}
          onChange={(params) =>
            onChange({ ...value, quantidade: { ...q, params } as RegraQuantidade })
          }
        />
      </Bloco>

      <Bloco numero={2} titulo="Limites (opcional)">
        {value.limites.map((l, i) => (
          <div
            key={i}
            className="space-y-2 rounded-md border bg-muted/30 p-2"
            data-testid="blocos-limite"
          >
            <div className="flex items-center gap-2">
              <Select
                value={l.tipo}
                onValueChange={(t) => setLimite(i, limiteNovo(t as RegraLimite["tipo"]))}
                disabled={!ctx.podeEditar}
              >
                <SelectTrigger className="w-64" aria-label={`Tipo do limite ${i + 1}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIPOS_LIMITE.map((t) => (
                    <SelectItem key={t} value={t}>
                      {TIPO_META[t].rotulo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {ctx.podeEditar && (
                <Button
                  type="button"
                  variant="ghost"
                  size="iconSm"
                  className="ml-auto"
                  aria-label={`Remover limite ${i + 1}`}
                  onClick={() =>
                    onChange({ ...value, limites: value.limites.filter((_, j) => j !== i) })
                  }
                >
                  <Trash2 />
                </Button>
              )}
            </div>
            <ParamsRegra
              tipo={l.tipo}
              params={l.params}
              ctx={ctx}
              onChange={(params) => setLimite(i, { ...l, params } as RegraLimite)}
            />
          </div>
        ))}
        {ctx.podeEditar && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="blocos-limite-adicionar"
            onClick={() =>
              onChange({ ...value, limites: [...value.limites, limiteNovo("maxtotal")] })
            }
          >
            <Plus /> Adicionar limite
          </Button>
        )}
      </Bloco>

      <Bloco numero={3} titulo="Condições (opcional) — só quando…">
        <CondicaoBuilder
          condicoes={value.condicoes}
          ctx={ctx}
          onChange={(condicoes) => onChange({ ...value, condicoes })}
        />
      </Bloco>

      <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Como fica
        </p>
        <p className="mt-1 text-sm" data-testid="frase-blocos">
          {frase}
        </p>
      </div>
    </div>
  );
}

/** "Criar um jeito novo": diálogo (item NOVO = Dialog) com o construtor; "Adicionar à lista" só libera com a composição válida. */
export function NovoJeitoDialog({
  open,
  onOpenChange,
  ctx,
  onAdicionar,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  ctx: CtxRegras;
  onAdicionar: (b: RegraBlocos) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        {open && (
          <NovoJeitoCorpo
            ctx={ctx}
            onFechar={() => onOpenChange(false)}
            onAdicionar={onAdicionar}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

// Montado só com o diálogo aberto: cada abertura nasce limpa.
function NovoJeitoCorpo({
  ctx,
  onFechar,
  onAdicionar,
}: {
  ctx: CtxRegras;
  onFechar: () => void;
  onAdicionar: (b: RegraBlocos) => void;
}) {
  const [bloco, setBloco] = useState<RegraBlocos>(() => blocoNovo());
  const erros = errosRegra(bloco, { lojaExiste: ctx.lojaExiste, tamanhos: ctx.tamanhos });
  return (
    <>
      <DialogHeader>
        <DialogTitle>Criar um jeito novo</DialogTitle>
        <DialogDescription>
          Monte a regra por blocos: uma quantidade, limites e condições. A frase mostra como ela vai
          funcionar.
        </DialogDescription>
      </DialogHeader>
      <ConstrutorBlocos value={bloco} onChange={setBloco} ctx={ctx} />
      {erros.length > 0 && (
        <p className="text-sm text-destructive" data-testid="blocos-erros">
          {erros[0]}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onFechar}>
          Cancelar
        </Button>
        <Button
          type="button"
          data-testid="blocos-adicionar"
          disabled={!ctx.podeEditar || erros.length > 0}
          onClick={() => {
            onAdicionar(bloco);
            onFechar();
          }}
        >
          Adicionar à lista
        </Button>
      </DialogFooter>
    </>
  );
}
