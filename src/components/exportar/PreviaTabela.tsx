// Tabela da PRÉVIA do Exportar dados — reordenável (arrastar o cabeçalho), 1ª linha congelada, colunas congeláveis à escolha,
// linha separadora entre colunas e largura ajustável por coluna. Tudo salvo POR USUÁRIO (as prefs chegam do pai via `useUserPref`).
//
// - `ordem` é a MESMA pref que `ordenarColunas` usa (Task 4): reordenar aqui muda também a ordem do arquivo baixado.
// - `largura`: lista de "<chave>:<px>"; `congeladas`: lista de chaves (a ordem da pref não importa — o offset segue a ordem das colunas).
// - Sem @tanstack/react-table: sticky por CSS (padrão do `TabelaAnalise`), drag com dnd-kit (horizontal), resize por pointer manual.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GripVertical, Pin, PinOff } from "lucide-react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { aoColarNcm, filtrarNcm, ncmMudouInvalido, MSG_NCM_INVALIDO, PLACEHOLDER_NCM } from "@/lib/ncm";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { DateField } from "@/components/shared/DateField";
import { valueToMasked } from "@/lib/money-mask";
import {
  EDITAVEL_BY_KEY,
  ehColunaGradePlan,
  ehColunaGradeReal,
  ehEditavel,
  motivoGradeTravada,
  lacradoDaLinha,
} from "@/lib/exportar/colunas-editaveis";
import { ehValorShooting, type ValorShootingSujo } from "@/lib/exportar/shooting-valor";
import { chaveGradeSuja, rotuloDaColunaExport, tamanhoDaColunaGrade } from "@/lib/exportar/grade-nivel";
import { CelulaTaxonomia, ehCampoTaxonomia, CHAVE_ESCRITA_TAXONOMIA } from "./TaxonomiaDropdowns";

export const LARGURA_PADRAO = 160;
export const LARGURA_MIN = 60;
export const LARGURA_MAX = 600;

const limitar = (n: number) => Math.min(LARGURA_MAX, Math.max(LARGURA_MIN, Math.round(n)));

// ---------------------------------------------------------------------------------------------------------------------
// Funções PURAS (testadas em tests/unit/exportar-previa-tabela.test.tsx)
// ---------------------------------------------------------------------------------------------------------------------

/** Pref de largura ("<chave>:<px>") → mapa chave→px. Entrada inválida (sem ":", px não numérico) é ignorada; a última vence. */
export function larguraMap(pref: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const item of pref) {
    const i = item.lastIndexOf(":");
    if (i <= 0) continue;
    const px = Number(item.slice(i + 1));
    if (!Number.isFinite(px) || px <= 0) continue;
    m.set(item.slice(0, i), limitar(px));
  }
  return m;
}

/** Mapa chave→px → pref de largura ("<chave>:<px>"). */
export function larguraSerialize(map: Map<string, number>): string[] {
  return Array.from(map.entries()).map(([k, px]) => `${k}:${Math.round(px)}`);
}

/** Liga/desliga a chave em `congeladas` (não muta; ao ligar, vai para o fim). */
export function alternarCongelada(congeladas: string[], key: string): string[] {
  return congeladas.includes(key) ? congeladas.filter((k) => k !== key) : [...congeladas, key];
}

/**
 * `left` (px) de cada coluna congelada = soma das larguras das congeladas ANTERIORES (na ordem recebida).
 * Quem chama passa `congeladas` já na ordem das colunas da tabela.
 */
export function offsetsCongeladas(
  congeladas: string[],
  larguraByKey: Map<string, number>,
  defaultW: number,
): Map<string, number> {
  const out = new Map<string, number>();
  let acc = 0;
  for (const k of congeladas) {
    out.set(k, acc);
    acc += larguraByKey.get(k) ?? defaultW;
  }
  return out;
}

function texto(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

/** Keywords: o texto digitado equivale ao que já está salvo? (herdado/vazio + só espaços = continua herdando) → a célula não está "suja". */
export function keywordsVoltouAoOriginal(digitado: string, proprio: unknown, efetivo?: unknown): boolean {
  const original = texto(proprio);
  if (digitado === original || (original.trim() === "" && digitado.trim() === "")) return true;
  // Produto que HERDA: digitar exatamente o padrão da loja (o placeholder) não grava o padrão como próprio — espelha `keywordsAoDigitar` do Sheet.
  return original.trim() === "" && efetivo !== undefined && digitado.trim() === texto(efetivo).trim();
}

/** Coluna monetária do catálogo (entrada "money"): preço de venda/atacado/anterior. */
function ehColunaMoeda(key: string): boolean {
  return EDITAVEL_BY_KEY.get(key)?.entrada === "money";
}

/** ISO `yyyy-MM-dd` (ou timestamp ISO) → "dd/mm/aaaa"; valor que não é ISO volta como veio. */
export function isoParaBr(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : v;
}

/**
 * Chave de `sujas` do shooting POR COR (foto Sim/Não + data): carrega o CQ e a variante. Uma chave por cor; o VALOR é um objeto
 * `{foto?: boolean, data?: string|null}` (o toggle de status seta `.foto`, o DateField seta `.data`) — `salvar-shooting.ts` agrupa por
 * modelo e manda `shooting_definir({ordem:{foto,data}})`. Toda chave `shooting__*` vai ao canal de shooting, nunca ao escalar.
 */
export const PREFIXO_SHOOTING_SUJA = "shooting__";
export function chaveShootingSuja(cqId: unknown, varianteOrdem: unknown): string {
  return `${PREFIXO_SHOOTING_SUJA}${String(cqId)}__${String(varianteOrdem)}`;
}

/**
 * Texto da célula só-leitura. Na Visão Geral (`moedaVirgula`), coluna monetária vira "1.234,56" pt-BR
 * (o sistema usa vírgula). No Exportar dados é `texto` cru (ponto; o arquivo vai para o Excel).
 */
function exibirCelula(key: string, valor: unknown, moedaVirgula: boolean): string {
  // Data (entrada "data", ex. shooting_data): o servidor manda ISO yyyy-MM-dd; só-leitura/Export mostram dd/mm/aaaa.
  if (EDITAVEL_BY_KEY.get(key)?.entrada === "data" && typeof valor === "string") return isoParaBr(valor);
  if (moedaVirgula && ehColunaMoeda(key) && valor !== null && valor !== undefined && valor !== "") {
    return valueToMasked(valor as number | string, 2, true);
  }
  return texto(valor);
}

// ---------------------------------------------------------------------------------------------------------------------
// Edição inline (Exportar dados › Produto editável). Só vale nas linhas do nível 1, que trazem as chaves reservadas
// `_modelo_id`/`_origem`/`_integracao_estado` (não são colunas visíveis; lidas direto do objeto da linha). `_keywords_proprio` também vem
// nas linhas de COR do nível 2 (via `v_meta`, para mostrarem o efetivo), mas SÓ o nível 1 edita as keywords do produto.
// ---------------------------------------------------------------------------------------------------------------------

/** Por que uma coluna que SERIA editável está travada nesta linha/usuário; `null` = não está travada. Ordem: Integração, comprado, permissão. */
export function motivoTravado(
  key: string,
  origem: string,
  integracaoEstado: string,
  podeEditarPrecoVarejo: boolean,
  podeEditarPrecoAtacado: boolean,
  lacrado = false,
): string | null {
  // Grade (colunas dinâmicas, fora do EDITAVEL_BY_KEY): real nunca é escrita; planejada só revenda, não travada e não lacrada.
  if (ehColunaGradeReal(key)) return null;
  if (ehColunaGradePlan(key)) {
    return ehEditavel(key, origem, integracaoEstado, podeEditarPrecoVarejo, podeEditarPrecoAtacado, lacrado)
      ? null
      : motivoGradeTravada(key, origem, integracaoEstado, lacrado);
  }
  if (!(EDITAVEL_BY_KEY.get(key)?.editavel ?? false)) return null;
  if (ehEditavel(key, origem, integracaoEstado, podeEditarPrecoVarejo, podeEditarPrecoAtacado)) return null;
  if (integracaoEstado === "integravel" || integracaoEstado === "integrado") return "Produto na Integração (bloqueado)";
  if (key === "preco_venda" && (origem === "revenda" || origem === "importado")) return "Preço de compra (derivado)";
  return "Sem permissão para editar preço";
}

export type EstadoCelula =
  | { tipo: "leitura" }
  | { tipo: "editavel"; entrada: "texto" | "money" | "dropdown" | "data" | "simnao" | "grade" }
  | { tipo: "travada"; motivo: string };

/**
 * Estado de uma célula: `leitura` (só-leitura por natureza, texto normal), `editavel` (input) ou `travada` (esmaecida + motivo).
 * Taxonomia (entrada "dropdown", Task 5) é editável por Select (`CelulaTaxonomia`); travada se a linha está travada.
 */
export function estadoCelula(
  key: string,
  origem: string,
  integracaoEstado: string,
  podeEditarPrecoVarejo: boolean,
  podeEditarPrecoAtacado: boolean,
  lacrado = false,
): EstadoCelula {
  if (ehColunaGradeReal(key)) return { tipo: "leitura" };
  if (ehColunaGradePlan(key)) {
    return ehEditavel(key, origem, integracaoEstado, podeEditarPrecoVarejo, podeEditarPrecoAtacado, lacrado)
      ? { tipo: "editavel", entrada: "grade" }
      : { tipo: "travada", motivo: motivoGradeTravada(key, origem, integracaoEstado, lacrado) ?? "Edição de grade indisponível" };
  }
  const col = EDITAVEL_BY_KEY.get(key);
  if (!col?.editavel) return { tipo: "leitura" };
  const motivo = motivoTravado(key, origem, integracaoEstado, podeEditarPrecoVarejo, podeEditarPrecoAtacado);
  if (motivo) return { tipo: "travada", motivo };
  return { tipo: "editavel", entrada: col.entrada };
}

// ---------------------------------------------------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------------------------------------------------

interface Props {
  colunas: string[];
  linhas: Record<string, unknown>[];
  rotulos: Map<string, string>;
  setOrdem: (v: string[]) => void;
  largura: string[];
  setLargura: (v: string[]) => void;
  congeladas: string[];
  setCongeladas: (v: string[]) => void;
  /** Edição inline (só o tipo Produto). Omitido/false = tabela só-leitura, como antes (tecido/aviamento/insumo). */
  editavel?: boolean;
  onEditarCelula?: (modeloId: string, key: string, valor: unknown) => void;
  /** Linhas tocadas: `_modelo_id` → {campo: valor editado}. O valor editado substitui o da linha na exibição. */
  sujas?: Map<string, Record<string, unknown>>;
  podeEditarPrecoVarejo?: boolean;
  podeEditarPrecoAtacado?: boolean;
  /** Classe de altura máxima do container (rolagem interna). Default `max-h-96` (confere rápido). Visão Geral usa `max-h-[70vh]` p/ caber a página de 50. */
  alturaMaxClasse?: string;
  /** Exibe colunas monetárias (entrada "money" no catálogo) com VÍRGULA pt-BR (Visão Geral, que grava no sistema). Exportar dados = false (ponto, p/ Excel). */
  moedaVirgula?: boolean;
  /** Linhas a DESTACAR (fundo neutro do tema `bg-accent` + negrito; hoje as linhas de total do tecido por mês). Cor só por TOKEN de tema. Nas colunas congeladas o fundo vai na CÉLULA
   *  também (a célula sticky tem fundo próprio e cobriria o da linha). Omitido = nenhuma linha destacada, a tabela de sempre. */
  destaqueLinha?: (linha: Record<string, unknown>) => boolean;
}

/** Rótulo do cabeçalho: coluna dinâmica de grade (`gplan__40|M`) vira "M (plan)"/"M (real)"; as demais vêm do mapa. O ARQUIVO usa o mesmo helper. */
const rotuloDaColuna = rotuloDaColunaExport;

const SOMBRA_ULTIMA = "shadow-[6px_0_8px_-6px_color-mix(in_oklab,var(--foreground)_15%,transparent)]";

export function PreviaTabela({
  colunas,
  linhas,
  rotulos,
  setOrdem,
  largura,
  setLargura,
  congeladas,
  setCongeladas,
  editavel = false,
  onEditarCelula,
  sujas,
  podeEditarPrecoVarejo = false,
  podeEditarPrecoAtacado = false,
  alturaMaxClasse = "max-h-96",
  moedaVirgula = false,
  destaqueLinha,
}: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const larguraSalva = useMemo(() => larguraMap(largura), [largura]);
  // Largura em arraste (só a coluna sendo redimensionada); no soltar vai para a pref.
  const [arraste, setArraste] = useState<{ key: string; px: number } | null>(null);
  const larguraDe = useCallback(
    (k: string) => (arraste?.key === k ? arraste.px : (larguraSalva.get(k) ?? LARGURA_PADRAO)),
    [arraste, larguraSalva],
  );
  const larguraByKey = useMemo(() => new Map(colunas.map((k) => [k, larguraDe(k)])), [colunas, larguraDe]);

  // Congeladas na ordem da tabela (e só as que estão visíveis).
  const congeladasOrdenadas = useMemo(() => colunas.filter((k) => congeladas.includes(k)), [colunas, congeladas]);
  const offsets = useMemo(() => offsetsCongeladas(congeladasOrdenadas, larguraByKey, LARGURA_PADRAO), [congeladasOrdenadas, larguraByKey]);
  const ultimaCongelada = congeladasOrdenadas[congeladasOrdenadas.length - 1];

  const larguraTotal = colunas.reduce((s, k) => s + larguraDe(k), 0);
  // Linhas destacadas (ex.: totais do tecido por mês), memoizadas por linhas/predicado — a célula sticky precisa saber, porque o fundo próprio dela cobre o da linha.
  const destacadas = useMemo(() => linhas.map((l) => destaqueLinha?.(l) ?? false), [linhas, destaqueLinha]);

  const aoSoltar = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const de = colunas.indexOf(String(active.id));
    const para = colunas.indexOf(String(over.id));
    if (de < 0 || para < 0) return;
    setOrdem(arrayMove(colunas, de, para));
  };

  const gravarLargura = (key: string, px: number) => {
    const m = new Map(larguraSalva);
    m.set(key, limitar(px));
    setLargura(larguraSerialize(m));
  };

  return (
    <div className={cn("overflow-auto rounded-md border", alturaMaxClasse)}>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={aoSoltar}>
        <table
          className="border-separate border-spacing-0 text-sm"
          style={{ tableLayout: "fixed", width: larguraTotal }}
        >
          <thead>
            <tr>
              <SortableContext items={colunas} strategy={horizontalListSortingStrategy}>
                {colunas.map((k) => (
                  <CabecalhoColuna
                    key={k}
                    id={k}
                    rotulo={rotuloDaColuna(rotulos, k)}
                    largura={larguraDe(k)}
                    congelada={congeladasOrdenadas.includes(k)}
                    left={offsets.get(k)}
                    ultimaCongelada={k === ultimaCongelada}
                    onAlternar={() => setCongeladas(alternarCongelada(congeladas, k))}
                    onArrastarLargura={(px) => setArraste({ key: k, px })}
                    onSoltarLargura={(px) => {
                      setArraste(null);
                      gravarLargura(k, px);
                    }}
                  />
                ))}
              </SortableContext>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l, i) => (
              <tr key={i} data-destaque={destacadas[i] ? "true" : undefined} className={destacadas[i] ? "bg-accent font-semibold" : undefined}>
                {colunas.map((k) => {
                  const congelada = offsets.has(k);
                  const w = larguraDe(k);
                  // Edição inline: só com `editavel` e linha de produto (tem `_modelo_id`); senão o render é o de sempre.
                  const modeloId = editavel && l._modelo_id != null ? String(l._modelo_id) : null;
                  // Grade planejada só é editável na linha de COR (tem `_variante_ordem`); linha sem variante (ex. nível 1) = texto (B1).
                  const estadoBase: EstadoCelula =
                    modeloId === null || (ehColunaGradePlan(k) && l._variante_ordem == null) || (k === "keywords" && l._variante_ordem != null)
                      ? { tipo: "leitura" }
                      : estadoCelula(k, String(l._origem ?? ""), String(l._integracao_estado ?? ""), podeEditarPrecoVarejo, podeEditarPrecoAtacado, lacradoDaLinha(l));
                  // Grade: a coluna é `gplan__<tam>`, mas em `sujas` a chave carrega a variante (`gplan__<variante_ordem>__<tam>`).
                  const tamGrade = estadoBase.tipo === "editavel" && estadoBase.entrada === "grade" ? tamanhoDaColunaGrade(k) : null;
                  const chaveGrade = tamGrade !== null ? chaveGradeSuja(l._variante_ordem, tamGrade) : null;
                  // Shooting POR COR (status Sim/Não e data): só editável na linha de COR que tem CQ (`_cq_id`) e variante; sem CQ não há onde gravar (RF5).
                  const ehShooting = k === "shooting_status" || k === "shooting_data";
                  const chaveShooting =
                    ehShooting && l._cq_id != null && l._variante_ordem != null ? chaveShootingSuja(l._cq_id, l._variante_ordem) : null;
                  const estado: EstadoCelula =
                    ehShooting && estadoBase.tipo === "editavel" && chaveShooting === null ? { tipo: "leitura" } : estadoBase;
                  let valor: unknown = modeloId !== null ? (sujas?.get(modeloId)?.[chaveGrade ?? k] ?? l[k]) : l[k];
                  // Valor sujo da cor (`{foto?, data?}`): cada coluna só enxerga o seu campo; o outro campo da MESMA chave é preservado ao editar.
                  const sujaShooting: ValorShootingSujo | null =
                    chaveShooting !== null && modeloId !== null && ehValorShooting(sujas?.get(modeloId)?.[chaveShooting])
                      ? (sujas!.get(modeloId)![chaveShooting] as ValorShootingSujo)
                      : null;
                  if (sujaShooting !== null) {
                    if (k === "shooting_status" && typeof sujaShooting.foto === "boolean") valor = sujaShooting.foto ? "Sim" : "Não";
                    if (k === "shooting_data" && sujaShooting.data !== undefined) valor = sujaShooting.data ?? "";
                  }
                  const sujaKeywords = k === "keywords" && modeloId !== null ? sujas?.get(modeloId)?.keywords : undefined;
                  // NCM: só o que a pessoa EDITOU e mudou de verdade acusa "8 números" (o valor antigo da linha, intocado, não).
                  const sujaNcm = k === "ncm" && modeloId !== null ? sujas?.get(modeloId)?.ncm : undefined;
                  const ncmInvalido = typeof sujaNcm === "string" && ncmMudouInvalido(sujaNcm, l.ncm == null ? null : String(l.ncm));
                  const rotulo = rotuloDaColuna(rotulos, k);
                  return (
                    <td
                      key={k}
                      title={estado.tipo === "travada" ? estado.motivo : exibirCelula(k, valor, moedaVirgula)}
                      style={{ width: w, minWidth: w, maxWidth: w, ...(congelada ? { left: offsets.get(k) } : null) }}
                      className={cn(
                        "truncate whitespace-nowrap border-b border-r px-2.5 py-2",
                        congelada && (destacadas[i] ? "sticky z-[4] bg-accent" : "sticky z-[4] bg-card"),
                        congelada && k === ultimaCongelada && SOMBRA_ULTIMA,
                        estado.tipo === "travada" && "text-muted-foreground opacity-60",
                        estado.tipo === "editavel" && "px-1 py-1",
                      )}
                    >
                      {estado.tipo === "editavel" && modeloId !== null ? (
                        estado.entrada === "dropdown" && ehCampoTaxonomia(k) ? (
                          <CelulaTaxonomia
                            campo={k}
                            modeloId={modeloId}
                            rotulo={rotulo}
                            nomeAtual={texto(valor)}
                            idEscolhido={(sujas?.get(modeloId)?.[CHAVE_ESCRITA_TAXONOMIA[k]] as string | undefined) ?? null}
                            categoriaNome={l.categoria != null ? String(l.categoria) : null}
                            categoriaIdEscolhida={(sujas?.get(modeloId)?.[CHAVE_ESCRITA_TAXONOMIA.categoria] as string | undefined) ?? null}
                            textoColecao={texto(valor)}
                            onEditar={(id, chave, v) => onEditarCelula?.(id, chave, v)}
                          />
                        ) : estado.entrada === "grade" && chaveGrade !== null ? (
                          <Input
                            type="text"
                            inputMode="numeric"
                            value={texto(valor)}
                            aria-label={`${rotulo} (editar)`}
                            className="h-7 px-1.5 text-sm"
                            onChange={(e) => onEditarCelula?.(modeloId, chaveGrade, e.target.value.replace(/\D/g, ""))}
                          />
                        ) : estado.entrada === "data" && chaveShooting !== null ? (
                          <DateField
                            value={typeof valor === "string" ? valor.slice(0, 10) : ""}
                            aria-label={`${rotulo} (editar)`}
                            inputClassName="h-7 px-1.5 text-sm"
                            onChange={(e) => onEditarCelula?.(modeloId, chaveShooting, { ...sujaShooting, data: e.target.value === "" ? null : e.target.value })}
                          />
                        ) : estado.entrada === "simnao" && chaveShooting !== null ? (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={valor === "Sim"}
                            aria-label={`${rotulo} (alternar)`}
                            className={cn(
                              "h-7 w-full rounded-md border px-1.5 text-left text-sm",
                              valor === "Sim" ? "border-primary/40 bg-primary/10 text-primary" : "text-muted-foreground",
                            )}
                            onClick={() => onEditarCelula?.(modeloId, chaveShooting, { ...sujaShooting, foto: valor !== "Sim" })}
                          >
                            {valor === "Sim" ? "Sim" : "Não"}
                          </button>
                        ) : k === "keywords" ? (
                          // Keywords por produto: edita o PRÓPRIO do produto (`_keywords_proprio`); herdado (null) = vazio + o efetivo (padrão da loja)
                          // como placeholder. Só nível 1 (linhas de cor/SKU caem em leitura acima e mostram o efetivo). Voltar ao valor original = `undefined`
                          // (a tela tira a chave de `sujas`, o produto deixa de estar "alterado").
                          <Input
                            type="text"
                            value={typeof sujaKeywords === "string" ? sujaKeywords : texto(l._keywords_proprio)}
                            placeholder={l._keywords_proprio == null ? texto(l.keywords) : ""}
                            aria-label={`${rotulo} (editar)`}
                            className="h-7 px-1.5 text-sm"
                            onChange={(e) => onEditarCelula?.(modeloId, k, keywordsVoltouAoOriginal(e.target.value, l._keywords_proprio, l.keywords) ? undefined : e.target.value)}
                          />
                        ) : k === "ncm" ? (
                          // NCM: SÓ números, no máximo 8 (digitar/colar); o valor ANTIGO da linha aparece como veio, sem reescrever.
                          <Input
                            type="text"
                            inputMode="numeric"
                            value={texto(valor)}
                            placeholder={PLACEHOLDER_NCM}
                            aria-label={`${rotulo} (editar)`}
                            aria-invalid={ncmInvalido || undefined}
                            title={ncmInvalido ? MSG_NCM_INVALIDO : undefined}
                            className={cn("h-7 px-1.5 text-sm", ncmInvalido && "border-destructive")}
                            onChange={(e) => onEditarCelula?.(modeloId, k, filtrarNcm(e.target.value))}
                            onPaste={(e) => aoColarNcm(e, (v) => onEditarCelula?.(modeloId, k, v))} // colar um NCM de 8 números SUBSTITUI o campo
                          />
                        ) : estado.entrada === "money" ? (
                          <MoneyInput
                            value={valor as number | string | null | undefined}
                            fixedDecimals
                            aria-label={`${rotulo} (editar)`}
                            className="h-7 px-1.5 text-sm"
                            onChange={(e) => onEditarCelula?.(modeloId, k, e.target.value)}
                          />
                        ) : (
                          <Input
                            type="text"
                            value={texto(valor)}
                            aria-label={`${rotulo} (editar)`}
                            className="h-7 px-1.5 text-sm"
                            onChange={(e) => onEditarCelula?.(modeloId, k, e.target.value)}
                          />
                        )
                      ) : (
                        exibirCelula(k, valor, moedaVirgula)
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </DndContext>
    </div>
  );
}

interface CabecalhoProps {
  id: string;
  rotulo: string;
  largura: number;
  congelada: boolean;
  left: number | undefined;
  ultimaCongelada: boolean;
  onAlternar: () => void;
  onArrastarLargura: (px: number) => void;
  onSoltarLargura: (px: number) => void;
}

function CabecalhoColuna({ id, rotulo, largura, congelada, left, ultimaCongelada, onAlternar, onArrastarLargura, onSoltarLargura }: CabecalhoProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });

  // Resize por pointer: a largura de partida vem do th (largura atual); durante o arraste só estado local; no soltar → pref.
  const limpar = useRef<(() => void) | null>(null);
  useEffect(() => () => limpar.current?.(), []);
  const iniciarResize = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const w0 = largura;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    const onMove = (ev: PointerEvent) => onArrastarLargura(limitar(w0 + ev.clientX - x0));
    const parar = () => {
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      limpar.current = null;
    };
    const onUp = (ev: PointerEvent) => {
      parar();
      onSoltarLargura(limitar(w0 + ev.clientX - x0));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    limpar.current = parar;
  };

  return (
    <th
      ref={setNodeRef}
      scope="col"
      data-congelada={congelada ? "true" : undefined}
      style={{
        width: largura,
        minWidth: largura,
        maxWidth: largura,
        transform: CSS.Translate.toString(transform),
        transition,
        ...(congelada ? { left } : null),
      }}
      className={cn(
        "sticky top-0 border-b border-r bg-muted px-2 py-2 text-left font-medium",
        congelada ? "z-[5]" : "z-[3]",
        congelada && ultimaCongelada && SOMBRA_ULTIMA,
        isDragging && "z-[6] opacity-80",
      )}
    >
      <div className="flex items-center gap-1 pr-2">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Arrastar a coluna ${rotulo} para reordenar`}
          className="shrink-0 cursor-grab touch-none text-muted-foreground hover:text-foreground active:cursor-grabbing"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        <span className="min-w-0 flex-1 truncate whitespace-nowrap" title={rotulo}>{rotulo}</span>
        <button
          type="button"
          onClick={onAlternar}
          aria-pressed={congelada}
          aria-label={congelada ? `Descongelar a coluna ${rotulo}` : `Congelar a coluna ${rotulo}`}
          title={congelada ? "Descongelar coluna" : "Congelar coluna"}
          className={cn("shrink-0 hover:text-foreground", congelada ? "text-primary" : "text-muted-foreground")}
        >
          {congelada ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
        </button>
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={`Ajustar a largura da coluna ${rotulo}`}
        onPointerDown={iniciarResize}
        className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize touch-none hover:bg-primary/40"
      />
    </th>
  );
}
