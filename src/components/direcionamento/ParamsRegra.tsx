// Reforma do Direcionamento — T5: editor dos parâmetros de UM tipo de regra (os campos de cada tipo do catálogo).
import { Plus, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  MODOS_ARREDONDAR,
  type ModoArredondar,
  type ParamsPercentLojas,
  type PesoDetalhado,
  type PesoSimples,
  type TipoSimples,
} from "@/lib/direcionamento/tipos";
import {
  MODO_ARREDONDAR_ROTULO,
  canonicalizarPesosDetalhados,
  colunasTamanho,
  somaPorTamanho,
} from "@/lib/direcionamento/regras-editor";
import { CondicaoBuilder } from "./CondicaoBuilder";
import { LojaSelect, NumField, ROTULO_LOJA_REMOVIDA, type CtxRegras } from "./RegrasCampos";

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-sm">{rotulo}</Label>
      {children}
    </div>
  );
}

/** "Repartir por %": um % por loja (modo simples) ou matriz loja × tamanho (modo detalhado, Σ=100% por tamanho). */
function PercentLojasEditor({
  params,
  onChange,
  ctx,
}: {
  params: ParamsPercentLojas;
  onChange: (p: ParamsPercentLojas) => void;
  ctx: CtxRegras;
}) {
  const dis = !ctx.podeEditar;
  const detalhado = params.modo === "detalhado";
  const pesosDet = detalhado ? (params.pesos as PesoDetalhado[]) : [];
  const colunas = colunasTamanho(ctx.tamanhos, pesosDet);
  const somas = detalhado ? somaPorTamanho(pesosDet, colunas, ctx.lojaExiste) : {};
  const usadas = new Set(params.pesos.map((p) => p.loja));
  const faltam = ctx.lojas.filter((l) => l.ativo && !usadas.has(l.id));

  const trocarModo = (modo: "simples" | "detalhado") => {
    if (modo === params.modo) return;
    if (modo === "detalhado") {
      const cols = colunasTamanho(ctx.tamanhos, []);
      onChange({
        modo: "detalhado",
        pesos: (params.pesos as PesoSimples[]).map((p) => ({
          loja: p.loja,
          porTamanho: Object.fromEntries(cols.map((c) => [c, p.percent ?? 0])),
        })),
      });
    } else {
      onChange({
        modo: "simples",
        pesos: (params.pesos as PesoDetalhado[]).map((p) => ({
          loja: p.loja,
          percent: Object.values(p.porTamanho)[0] ?? 0,
        })),
      });
    }
  };
  const adicionar = (loja: string) =>
    onChange(
      detalhado
        ? {
            modo: "detalhado",
            pesos: [
              ...pesosDet,
              { loja, porTamanho: Object.fromEntries(colunas.map((c) => [c, 0])) },
            ],
          }
        : { modo: "simples", pesos: [...(params.pesos as PesoSimples[]), { loja, percent: 0 }] },
    );
  const remover = (loja: string) =>
    onChange(
      detalhado
        ? { modo: "detalhado", pesos: pesosDet.filter((p) => p.loja !== loja) }
        : {
            modo: "simples",
            pesos: (params.pesos as PesoSimples[]).filter((p) => p.loja !== loja),
          },
    );
  const setSimples = (loja: string, percent: number) =>
    onChange({
      modo: "simples",
      pesos: (params.pesos as PesoSimples[]).map((p) => (p.loja === loja ? { ...p, percent } : p)),
    });
  const setCelula = (loja: string, col: string, v: number) =>
    onChange({
      modo: "detalhado",
      pesos: canonicalizarPesosDetalhados(
        pesosDet.map((p) =>
          p.loja === loja ? { ...p, porTamanho: { ...p.porTamanho, [col]: v } } : p,
        ),
        colunas,
      ),
    });
  const nomeDe = (id: string) => (ctx.lojaExiste(id) ? ctx.nomeLoja(id) : ROTULO_LOJA_REMOVIDA);

  return (
    <div className="space-y-3" data-testid="pl-editor">
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Modo do repartir por %"
      >
        <Button
          type="button"
          size="sm"
          variant={!detalhado ? "default" : "outline"}
          aria-pressed={!detalhado}
          disabled={dis}
          data-testid="pl-modo-simples"
          onClick={() => trocarModo("simples")}
        >
          Um % por loja
        </Button>
        <Button
          type="button"
          size="sm"
          variant={detalhado ? "default" : "outline"}
          aria-pressed={detalhado}
          disabled={dis}
          data-testid="pl-modo-detalhado"
          onClick={() => trocarModo("detalhado")}
        >
          % por tamanho
        </Button>
        {!ctx.podeEditar
          ? null
          : faltam.length > 0 && (
              <Select value="" onValueChange={adicionar}>
                <SelectTrigger
                  className="h-8 w-48"
                  aria-label="Adicionar loja ao repartir"
                  data-testid="pl-add-loja"
                >
                  <SelectValue placeholder="+ Adicionar loja" />
                </SelectTrigger>
                <SelectContent>
                  {faltam.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
      </div>

      {params.pesos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Adicione as lojas que dividem a sobra.</p>
      ) : !detalhado ? (
        <ul className="space-y-2">
          {(params.pesos as PesoSimples[]).map((p) => (
            <li key={p.loja} className="flex items-center gap-2" data-testid="pl-linha">
              <span className="w-40 truncate text-sm">{nomeDe(p.loja)}</span>
              {!ctx.lojaExiste(p.loja) && (
                <Badge variant="destructive">{ROTULO_LOJA_REMOVIDA}</Badge>
              )}
              <NumField
                value={p.percent}
                max={100}
                integer={false}
                disabled={dis}
                aria-label={`% de ${nomeDe(p.loja)}`}
                data-testid={`pl-peso-${p.loja}`}
                onChange={(n) => setSimples(p.loja, n)}
              />
              <span className="text-sm text-muted-foreground">%</span>
              {ctx.podeEditar && (
                <Button
                  type="button"
                  variant="ghost"
                  size="iconSm"
                  aria-label={`Remover ${nomeDe(p.loja)} do repartir`}
                  onClick={() => remover(p.loja)}
                >
                  <X />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : colunas.length === 0 ? (
        <p className="text-sm text-destructive">
          Cadastre os tamanhos da grade na Config da Loja para repartir por tamanho.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Loja</TableHead>
                {colunas.map((c) => (
                  <TableHead key={c} className="text-center">
                    {c}
                  </TableHead>
                ))}
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {pesosDet.map((p) => (
                <TableRow key={p.loja} data-testid="pl-linha">
                  <TableCell className="whitespace-nowrap">
                    {nomeDe(p.loja)}
                    {!ctx.lojaExiste(p.loja) && (
                      <Badge variant="destructive" className="ml-2">
                        {ROTULO_LOJA_REMOVIDA}
                      </Badge>
                    )}
                  </TableCell>
                  {colunas.map((c) => (
                    <TableCell key={c} className="text-center">
                      <NumField
                        value={p.porTamanho[c] ?? 0}
                        max={100}
                        integer={false}
                        disabled={dis}
                        className="w-20"
                        aria-label={`% de ${nomeDe(p.loja)} no tamanho ${c}`}
                        data-testid={`pl-peso-${p.loja}-${c}`}
                        onChange={(n) => setCelula(p.loja, c, n)}
                      />
                    </TableCell>
                  ))}
                  <TableCell>
                    {ctx.podeEditar && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="iconSm"
                        aria-label={`Remover ${nomeDe(p.loja)} do repartir`}
                        onClick={() => remover(p.loja)}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="font-medium">Soma (precisa fechar 100%)</TableCell>
                {colunas.map((c) => (
                  <TableCell
                    key={c}
                    className={
                      somas[c] === 100
                        ? "text-center font-medium text-success"
                        : "text-center font-medium text-destructive"
                    }
                    data-testid={`pl-soma-${c}`}
                  >
                    {somas[c]}%
                  </TableCell>
                ))}
                <TableCell />
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {detalhado
          ? "Cada tamanho reparte a sobra entre as lojas pelos % da coluna; a soma de cada tamanho tem de fechar 100%."
          : "Os % são pesos relativos: a sobra é dividida na proporção entre as lojas."}
      </p>
    </div>
  );
}

/** Campos de UM tipo do catálogo. `params` é o objeto do tipo (ver o mapa em `tipos.ts`). */
export function ParamsRegra({
  tipo,
  params,
  onChange,
  ctx,
}: {
  tipo: TipoSimples;
  params: any;
  onChange: (p: any) => void;
  ctx: CtxRegras;
}) {
  const dis = !ctx.podeEditar;
  const set = (patch: Record<string, unknown>) => onChange({ ...params, ...patch });
  switch (tipo) {
    case "minimo":
      return (
        <Campo rotulo="Peças guardadas por cor">
          <NumField
            value={params.min}
            disabled={dis}
            data-testid="param-min"
            aria-label="Peças guardadas por cor"
            onChange={(n) => set({ min: n })}
          />
        </Campo>
      );
    case "proporcao":
    case "grademin":
      return (
        <Campo
          rotulo={tipo === "proporcao" ? "Quantas grades inteiras" : "Mínimo de grades completas"}
        >
          <NumField
            value={params.qtd}
            disabled={dis}
            data-testid="param-qtd"
            aria-label="Quantidade de grades"
            onChange={(n) => set({ qtd: n })}
          />
        </Campo>
      );
    case "umportam":
      return (
        <div className="flex flex-wrap items-end gap-4">
          <Campo rotulo="Peças por tamanho (para cada loja)">
            <NumField
              value={params.qtd}
              disabled={dis}
              data-testid="param-qtd"
              aria-label="Peças por tamanho"
              onChange={(n) => set({ qtd: n })}
            />
          </Campo>
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={params.soSeTodas !== false}
              disabled={dis}
              aria-label="Só se todas receberem"
              onCheckedChange={(v) => set({ soSeTodas: v })}
            />
            Só se todas as lojas do grupo receberem
          </label>
        </div>
      );
    case "cresce":
      return (
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={params.teto !== undefined}
              disabled={dis}
              aria-label="Limitar por um teto"
              onCheckedChange={(v) => set({ teto: v ? 16 : undefined })}
            />
            Parar em um teto
          </label>
          {params.teto !== undefined && (
            <Campo rotulo="Teto de peças por cor">
              <NumField
                value={params.teto}
                disabled={dis}
                data-testid="param-teto"
                aria-label="Teto de peças por cor"
                onChange={(n) => set({ teto: n })}
              />
            </Campo>
          )}
        </div>
      );
    case "percent":
      return (
        <Campo rotulo="% do recebido">
          <NumField
            value={params.percent}
            max={100}
            integer={false}
            disabled={dis}
            data-testid="param-percent"
            aria-label="Percentual do recebido"
            onChange={(n) => set({ percent: n })}
          />
        </Campo>
      );
    case "espelhar":
      return (
        <Campo rotulo="Espelhar qual loja">
          <LojaSelect
            value={params.ref}
            ctx={ctx}
            data-testid="param-ref"
            aria-label="Loja espelhada"
            onChange={(id) => set({ ref: id })}
          />
        </Campo>
      );
    case "percent_lojas":
      return <PercentLojasEditor params={params} ctx={ctx} onChange={onChange} />;
    case "maxtotal":
    case "maxtam":
      return (
        <Campo
          rotulo={
            tipo === "maxtotal" ? "No máximo (peças por cor)" : "No máximo (peças por tamanho)"
          }
        >
          <NumField
            value={params.teto}
            max={99999}
            disabled={dis}
            data-testid="param-teto"
            aria-label="Teto"
            onChange={(n) => set({ teto: n })}
          />
        </Campo>
      );
    case "maxmais":
      return (
        <div className="flex flex-wrap items-end gap-4">
          <Campo rotulo="Nunca passar de qual loja">
            <LojaSelect
              value={params.ref}
              ctx={ctx}
              data-testid="param-ref"
              aria-label="Loja de referência"
              onChange={(id) => set({ ref: id })}
            />
          </Campo>
          <Campo rotulo="Mais (margem em peças)">
            <NumField
              value={params.margem}
              max={99999}
              disabled={dis}
              data-testid="param-margem"
              aria-label="Margem em peças"
              onChange={(n) => set({ margem: n })}
            />
          </Campo>
        </div>
      );
    case "minenviar":
      return (
        <Campo rotulo="Só envia a partir de (peças por cor)">
          <NumField
            value={params.min}
            max={99999}
            disabled={dis}
            data-testid="param-min"
            aria-label="Mínimo para enviar"
            onChange={(n) => set({ min: n })}
          />
        </Campo>
      );
    case "condicao":
      return (
        <CondicaoBuilder
          condicoes={params.condicoes ?? []}
          ctx={ctx}
          onChange={(c) => set({ condicoes: c })}
        />
      );
    case "substtam": {
      const trocas = (params.trocas ?? []) as Array<[number, number]>;
      const posicoes = Array.from({ length: Math.max(ctx.tamanhos.length, 2) }, (_, k) => k);
      const alt = (i: number, k: 0 | 1, v: number) =>
        set({ trocas: trocas.map((t, j) => (j === i ? (k === 0 ? [v, t[1]] : [t[0], v]) : t)) });
      return (
        <div className="space-y-2" data-testid="subst-editor">
          <p className="text-xs text-muted-foreground">
            Nº do tamanho na grade do produto (1º = menor tamanho que o produto tem)
          </p>
          {trocas.map(([de, para], i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Se faltar</span>
              <Select value={String(de)} onValueChange={(v) => alt(i, 0, Number(v))} disabled={dis}>
                <SelectTrigger className="w-24" aria-label="Nº do tamanho que falta">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {posicoes.map((k) => (
                    <SelectItem key={k} value={String(k)}>
                      {k + 1}º
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-sm text-muted-foreground">completa com</span>
              <Select
                value={String(para)}
                onValueChange={(v) => alt(i, 1, Number(v))}
                disabled={dis}
              >
                <SelectTrigger className="w-24" aria-label="Nº do tamanho que completa">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {posicoes.map((k) => (
                    <SelectItem key={k} value={String(k)}>
                      {k + 1}º
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {ctx.podeEditar && (
                <Button
                  type="button"
                  variant="ghost"
                  size="iconSm"
                  aria-label={`Remover troca ${i + 1}`}
                  onClick={() => set({ trocas: trocas.filter((_, j) => j !== i) })}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
          ))}
          {ctx.podeEditar && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="subst-adicionar"
              onClick={() => set({ trocas: [...trocas, [0, Math.min(1, posicoes.length - 1)]] })}
            >
              <Plus /> Adicionar troca
            </Button>
          )}
        </div>
      );
    }
    case "arredonda":
      return (
        <div className="flex flex-wrap items-end gap-4">
          <Campo rotulo="Múltiplo de">
            <NumField
              value={params.multiplo}
              min={1}
              disabled={dis}
              data-testid="param-multiplo"
              aria-label="Múltiplo"
              onChange={(n) => set({ multiplo: n })}
            />
          </Campo>
          <Campo rotulo="Arredondar">
            <Select
              value={params.modo ?? "perto"}
              onValueChange={(v) => set({ modo: v as ModoArredondar })}
              disabled={dis}
            >
              <SelectTrigger className="w-52" aria-label="Modo de arredondar">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODOS_ARREDONDAR.map((m) => (
                  <SelectItem key={m} value={m}>
                    {MODO_ARREDONDAR_ROTULO[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
        </div>
      );
    case "central":
      return (
        <p className="text-sm text-muted-foreground">
          Sem parâmetros: os tamanhos do meio da grade têm preferência.
        </p>
      );
  }
}
