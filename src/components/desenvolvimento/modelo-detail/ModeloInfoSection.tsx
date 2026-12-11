import { useState, useEffect } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateField } from "@/components/shared/DateField";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, FieldSelectOpt } from "./shared";
import { STATUS_DESENV_OPTS, type Opt } from "./types";
import { useFieldLabels } from "@/hooks/useFieldLabels";
import { useLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import { opcoesLancamento } from "@/lib/lancamentos-opcoes";
import { rotuloOrigem } from "@/lib/origem";
import { FieldPresence } from "@/components/shared/FieldPresence";
import type { CorPresenca } from "@/lib/colab/presenca-cor";
import { classeCopiado } from "@/components/desenvolvimento/importar/highlight";

type StatusOpt = { value: string; label: string };
type SubOpt = { id: string; nome: string; categoria_id: string | null };

type Draft = Record<string, any>;

export function ModeloInfoSection({
  draft,
  setDraft,
  linhas,
  estilistas,
  modelistas,
  piloteiros,
  categorias,
  grupos,
  meses,
  anos,
  sub1Opts,
  sub2Opts,
  refVisivel,
  isReprovado,
  statusOptions,
  podeEntrarStatus,
  otbOn,
  colecoes,
  subcolecoes,
  origem,
  isRevenda = false,
  campoVisivel = () => true,
  camposCopiados = new Set(),
  onCampoEditado,
  colab,
  readOnly = false,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  linhas: Opt[];
  estilistas: Opt[];
  modelistas: Opt[];
  piloteiros: Opt[];
  categorias: { id: string; nome: string; grupo_id: string | null }[];
  grupos: Opt[];
  meses: Opt[];
  anos: Opt[];
  sub1Opts: SubOpt[];
  sub2Opts: SubOpt[];
  /** O campo REF só aparece a partir da etapa configurada em `tenant_config.ref_exibir_status`
   *  (ausente ⇒ 'aprovado' — histórico). Mesma régua do trigger que revela `ref_auto → ref`. */
  refVisivel: boolean;
  isReprovado: boolean;
  statusOptions?: StatusOpt[];
  podeEntrarStatus?: (statusKey: string) => { ok: boolean; faltando: { label: string }[] };
  otbOn?: boolean;
  colecoes?: { id: string; nome: string; mes_id: string | null; ano_id: string | null }[];
  subcolecoes?: string[];
  /** `modelos.origem` — definido pelo fluxo que criou o modelo (Planejamento/Revenda),
   *  NÃO editável aqui. Só EXIBIR (read-only). */
  origem?: string | null;
  /** Modelo comprado? (`modelos.origem` ∈ {revenda, importado}). A visibilidade real dos campos
   *  vem de `campoVisivel` (config de comprado); este flag fica só p/ compatibilidade. */
  isRevenda?: boolean;
  /** Campo `key` visível? Fluxo INTERNO sempre true (nada esconde). Revenda consulta a config
   *  da loja (default: os 9 campos de Info Básicas OFF). Montada no Panel via `revendaCampoVisivel`. */
  campoVisivel?: (key: string) => boolean;
  camposCopiados?: Set<string>;
  onCampoEditado?: (k: string) => void;
  // Colab (spec 2026-08-03; presença nome+cor set/2026): `colab.pc(path)` devolve {nome,solid,text}
  // de quem está no campo (ou null). Conflito é resolvido no ColabBanner (genérico), não aqui.
  colab?: { pc: (path: string) => CorPresenca | null };
  /** F5a QA B-1 (Sheet do Dev só leitura): esconde "Adicionar Piloto 2/3" — o fieldset do pai já
   * bloqueia o clique; isto some com a afordância que parecia clicável. `false` (padrão) =
   * comportamento de hoje. */
  readOnly?: boolean;
}) {
  const fl = useFieldLabels();
  const { lista: lancamentos, pronto: lancPronto } = useLancamentoOpcoes(); // Lançamento configurável: grava o NÚMERO, mostra o NOME
  const pcOf = (path: string): CorPresenca | null => colab?.pc(path) ?? null;
  // Grupo é um FILTRO da Categoria (não é salvo no modelo) — deriva da categoria atual.
  const [grupoId, setGrupoId] = useState<string | null>(null);
  useEffect(() => {
    if (!draft.categoria_principal_id) return;
    const cat = categorias.find((c) => c.id === draft.categoria_principal_id);
    if (cat?.grupo_id) setGrupoId(cat.grupo_id);
  }, [draft.categoria_principal_id, categorias]);
  const [visiblePilotos, setVisiblePilotos] = useState<Set<number>>(() => {
    const has2 = !!(draft.piloteiro2_id || draft.data_piloto2);
    const has3 = !!(draft.piloteiro3_id || draft.data_piloto3);
    const s = new Set<number>([1]);
    if (has2 || has3) s.add(2);
    if (has3) s.add(3);
    return s;
  });

  const addPiloto = (n: 2 | 3) => {
    setVisiblePilotos((prev) => new Set(prev).add(n));
  };

  const removePiloto = (n: 2 | 3) => {
    const clear: Draft = { [`piloteiro${n}_id`]: null, [`data_piloto${n}`]: "" };
    if (n === 2) {
      clear.piloteiro3_id = null;
      clear.data_piloto3 = "";
    }
    setDraft({ ...draft, ...clear });
    setVisiblePilotos((prev) => {
      const next = new Set(prev);
      next.delete(n);
      if (n === 2) next.delete(3);
      return next;
    });
  };

  return (
    <div className="space-y-3">
      {/* DISTRIBUIÇÃO §K (decisão do dono, ago/2026): identidade/classificação que vem do
          Planejamento fica num cluster, o que o Dev define/co-define no outro. TODOS os campos
          seguem INPUTS EDITÁVEIS (nada de resumo/⧉ aqui) — o reflexo é bidirecional porque as
          duas telas editam a MESMA ficha `modelos`. */}
      <div className="rounded-md border border-dashed p-3 space-y-3">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Identidade &amp; classificação
          <span className="ml-1.5 font-normal normal-case tracking-normal">— compartilhada com o Planejamento (reflete nos dois sentidos)</span>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Nome">
            <FieldPresence campo={pcOf("nome")}>
              <Input
                value={draft.nome}
                onChange={(e) => setDraft({ ...draft, nome: e.target.value })}
                data-colab-path="nome"
              />
            </FieldPresence>
          </Field>
          <FieldSelectOpt label={fl("estilista")} value={draft.estilista_id} onChange={(v) => setDraft({ ...draft, estilista_id: v })} options={estilistas} />
        </div>
        {isReprovado && (
          <Field label="Motivo do Cancelamento" full>
            <Textarea rows={2} value={draft.motivo_cancelamento} onChange={(e) => setDraft({ ...draft, motivo_cancelamento: e.target.value })} />
          </Field>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Grupo FILTRA a Categoria (não é salvo). Categoria vem do Planejamento, editável aqui. */}
          <FieldSelectOpt
            label="Grupo"
            value={grupoId}
            onChange={(v) => {
              setGrupoId(v);
              const cat = categorias.find((c) => c.id === draft.categoria_principal_id);
              // Se a categoria atual não pertence ao novo grupo, limpa categoria + subcategorias.
              if (cat && cat.grupo_id !== v) setDraft({ ...draft, categoria_principal_id: null, subcategoria1_id: null, subcategoria2_id: null });
            }}
            options={grupos}
          />
          <FieldSelectOpt
            label="Categoria"
            value={draft.categoria_principal_id}
            onChange={(v) =>
              // Trocar a categoria invalida as subcategorias (que pertencem a ela).
              setDraft({ ...draft, categoria_principal_id: v, subcategoria1_id: null, subcategoria2_id: null })
            }
            options={grupoId ? categorias.filter((c) => c.grupo_id === grupoId) : categorias}
          />
          {/* Origem — só-leitura, definida pelo fluxo que criou o modelo (Planejamento/Revenda/Importado). */}
          <Field label="Origem">
            <Input
              readOnly
              className="bg-muted/50 cursor-default"
              value={rotuloOrigem(origem)}
            />
          </Field>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {otbOn && (
            <FieldSelectOpt
              label="Coleção"
              value={draft.colecao_id}
              onChange={(v) => {
                const col = (colecoes ?? []).find((c) => c.id === v);
                setDraft({ ...draft, colecao_id: v, colecao: col?.nome ?? draft.colecao,
                  mes_id: draft.mes_id ?? col?.mes_id ?? null, ano_id: draft.ano_id ?? col?.ano_id ?? null });
              }}
              options={(colecoes ?? []).map((c) => ({ id: c.id, nome: c.nome }))}
            />
          )}
          {otbOn ? (
            <FieldSelectOpt
              label="Subcoleção"
              value={draft.subcolecao || null}
              onChange={(v) => setDraft({ ...draft, subcolecao: v })}
              options={Array.from(new Set([...(subcolecoes ?? []), ...(draft.subcolecao ? [draft.subcolecao] : [])])).map((s) => ({ id: s, nome: s }))}
            />
          ) : (
            <Field label="Subcoleção">
              <Input value={draft.subcolecao ?? ""} onChange={(e) => setDraft({ ...draft, subcolecao: e.target.value })} />
            </Field>
          )}
          <FieldSelectOpt label={fl("linha")} value={draft.linha_id} onChange={(v) => setDraft({ ...draft, linha_id: v })} options={linhas} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <FieldSelectOpt label="Lançamento" value={draft.semana || null} onChange={(v) => setDraft({ ...draft, semana: v })} options={lancPronto ? opcoesLancamento(lancamentos, draft.semana) : opcoesLancamento([], draft.semana) /* M2: sem a lista da loja só o valor gravado */} />
          <FieldSelectOpt label="Mês" value={draft.mes_id || null} onChange={(v) => setDraft({ ...draft, mes_id: v })} options={meses} />
          <FieldSelectOpt label="Ano" value={draft.ano_id || null} onChange={(v) => setDraft({ ...draft, ano_id: v })} options={anos} />
        </div>
      </div>
      {/* Cluster do Desenvolvimento — o que a etapa DEFINE/CO-DEFINE (invariante 11): REF gerada
          e editável aqui, Modelista, Subcategoria 1/2 (só definidas no Dev). Campos, não resumo. */}
      <div className="rounded-md border border-dashed p-3 space-y-3">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Desenvolvimento
          <span className="ml-1.5 font-normal normal-case tracking-normal">— definido/co-definido nesta etapa</span>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          {/* Status foi promovido a uma barra persistente ACIMA do accordion (ModeloDetailPanel).
              REF: aparece a partir da etapa configurada (Config da Loja › Status do Kanban). */}
          {refVisivel && (
            <Field label={fl("ref")}>
              <Input value={draft.ref} onChange={(e) => setDraft({ ...draft, ref: e.target.value })} />
            </Field>
          )}
          {campoVisivel("modelista_id") && (
            <FieldSelectOpt label={fl("modelista")} value={draft.modelista_id} onChange={(v) => setDraft({ ...draft, modelista_id: v })} options={modelistas} />
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <FieldSelectOpt
            label="Subcategoria 1"
            value={draft.subcategoria1_id}
            onChange={(v) => setDraft({ ...draft, subcategoria1_id: v })}
            options={sub1Opts.filter((s) => s.categoria_id === draft.categoria_principal_id)}
          />
          <FieldSelectOpt
            label="Subcategoria 2"
            value={draft.subcategoria2_id}
            onChange={(v) => setDraft({ ...draft, subcategoria2_id: v })}
            options={sub2Opts.filter((s) => s.categoria_id === draft.categoria_principal_id)}
          />
        </div>
      </div>
      {/* Cronograma & pilotos — cluster agrupado (mockup) p/ separar de identidade/classificação. */}
      <div className="rounded-md border border-dashed p-3">
        <div className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Cronograma &amp; pilotos</div>
        <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2 grid sm:grid-cols-2 gap-3">
          {campoVisivel("piloteiro1_id") && (
            <FieldSelectOpt label={`${fl("piloteiro")} 1`} value={draft.piloteiro1_id} onChange={(v) => setDraft({ ...draft, piloteiro1_id: v })} options={piloteiros} />
          )}
          {campoVisivel("data_piloto1") && (
          <Field label="Data Piloto 1">
            <FieldPresence campo={pcOf("data_piloto1")}>
              <DateField
                value={draft.data_piloto1 ?? ""}
                onChange={(e) => setDraft({ ...draft, data_piloto1: e.target.value })}
                data-colab-path="data_piloto1"
              />
            </FieldPresence>
          </Field>
          )}
        </div>
        {visiblePilotos.has(2) && (
          <>
            <div className="sm:col-span-2 flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Piloto 2</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => removePiloto(2)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="sm:col-span-2 grid sm:grid-cols-2 gap-3">
              {campoVisivel("piloteiro2_id") && (
                <FieldSelectOpt label={`${fl("piloteiro")} 2`} value={draft.piloteiro2_id} onChange={(v) => setDraft({ ...draft, piloteiro2_id: v })} options={piloteiros} />
              )}
              {campoVisivel("data_piloto2") && (
              <Field label="Data Piloto 2">
                <FieldPresence campo={pcOf("data_piloto2")}>
                  <DateField
                    value={draft.data_piloto2 ?? ""}
                    onChange={(e) => setDraft({ ...draft, data_piloto2: e.target.value })}
                    data-colab-path="data_piloto2"
                  />
                </FieldPresence>
              </Field>
              )}
            </div>
          </>
        )}
        {visiblePilotos.has(3) && (
          <>
            <div className="sm:col-span-2 flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Piloto 3</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => removePiloto(3)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="sm:col-span-2 grid sm:grid-cols-2 gap-3">
              {campoVisivel("piloteiro3_id") && (
                <FieldSelectOpt label={`${fl("piloteiro")} 3`} value={draft.piloteiro3_id} onChange={(v) => setDraft({ ...draft, piloteiro3_id: v })} options={piloteiros} />
              )}
              {campoVisivel("data_piloto3") && (
              <Field label="Data Piloto 3">
                <FieldPresence campo={pcOf("data_piloto3")}>
                  <DateField
                    value={draft.data_piloto3 ?? ""}
                    onChange={(e) => setDraft({ ...draft, data_piloto3: e.target.value })}
                    data-colab-path="data_piloto3"
                  />
                </FieldPresence>
              </Field>
              )}
            </div>
          </>
        )}
        {!readOnly && (!visiblePilotos.has(2) || !visiblePilotos.has(3)) && (
          <div className="sm:col-span-2 flex gap-2">
            {!visiblePilotos.has(2) && (
              <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => addPiloto(2)}>
                <Plus className="h-4 w-4 mr-1" /> Adicionar Piloto 2
              </Button>
            )}
            {visiblePilotos.has(2) && !visiblePilotos.has(3) && (
              <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => addPiloto(3)}>
                <Plus className="h-4 w-4 mr-1" /> Adicionar Piloto 3
              </Button>
            )}
          </div>
        )}
        {campoVisivel("data_desenho_tecnico") && (
        <Field label="Data Desenho Técnico">
          <FieldPresence campo={pcOf("data_desenho_tecnico")}>
            <DateField
              value={draft.data_desenho_tecnico ?? ""}
              onChange={(e) => setDraft({ ...draft, data_desenho_tecnico: e.target.value })}
              data-colab-path="data_desenho_tecnico"
            />
          </FieldPresence>
        </Field>
        )}
        {campoVisivel("data_aprovacao") && (
        <Field label="Data Aprovação">
          <FieldPresence campo={pcOf("data_aprovacao")}>
            <DateField
              value={draft.data_aprovacao ?? ""}
              onChange={(e) => setDraft({ ...draft, data_aprovacao: e.target.value })}
              data-colab-path="data_aprovacao"
            />
          </FieldPresence>
        </Field>
        )}
        </div>
      </div>
      <Field label="Observações Técnicas" full>
        <Textarea
          rows={3}
          className={classeCopiado(camposCopiados, "obs_tecnicas")}
          value={draft.observacoes_tecnicas}
          onChange={(e) => { setDraft({ ...draft, observacoes_tecnicas: e.target.value }); onCampoEditado?.("obs_tecnicas"); }}
        />
      </Field>
    </div>
  );
}
