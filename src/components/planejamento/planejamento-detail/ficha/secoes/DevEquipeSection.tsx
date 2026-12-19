// Seção "Desenvolvimento" do Sheet unificado do Planejamento (F3.1). CÓPIA ADAPTADA do
// cluster "Desenvolvimento" + "Cronograma & pilotos" + "Observações Técnicas" do `ModeloInfoSection` do Dev
// (src/components/desenvolvimento/modelo-detail/ModeloInfoSection.tsx), que fica INTOCADO (decisão 8).
//
// Cronograma & Pilotos DINÂMICO (dez/2026, spec 2026-12-02-cronograma-pilotos-dinamico-design.md): o bloco deixou de ser
// Modelista + Piloteiro 1/2/3 fixos. Agora:
//  • EM CIMA, fixas: Data Desenho Técnico e Data Aprovação (marcos; NÃO são de pessoa e não entram na lista);
//  • ABAIXO, a LISTA da equipe (`draft.colaboradores`, tabela filha `modelo_colaboradores`): N linhas, cada uma = TIPO → COLABORADOR
//    (filtrado pelo tipo) → DATA (só se o tipo é piloteiro — `temData`). Quantidade ilimitada, de qualquer tipo (2+ modelistas ok);
//  • o rótulo "Piloteiro 1", "Piloteiro 2"… é DERIVADO da ordem atual (`numeroPorTipo`, denso): remover do meio renumera — é exibição,
//    não slot;
//  • `data-colab-path` por linha (`colaboradores:{id}:{tipo|colaborador_id|data}`) — base do merge colaborativo por linha (Task 6).
// SEM O MODELISTA (dez/2026, seção "Modelista"): os modelistas moram em seção própria (`ModelistaSecao`) — as MESMAS linhas de `draft.colaboradores`
// (nada migra; só outra visão por tipo). Esta Equipe mostra as linhas dos OUTROS tipos e o Select de tipo não oferece "modelista"; Adicionar/Remover
// mexem na lista COMPLETA (a modelista, de outra seção, fica intacta).
// As 7 chaves legadas do Draft (modelista_id, piloteiro1-3_id, data_piloto1-3) seguem no Draft só p/ o Dev oculto compilar: esta seção NÃO as usa.
// F3.6 — a REF saiu daqui (vai para a seção "4. Códigos").
// O estado mora no orquestrador (`draft`/`setDraftTracked`); a trava (enviado à Explosão / sem permissão) é o
// <fieldset disabled> em volta, no orquestrador — MAS o Radix Select (usado pelo FieldSelect) abre no
// `pointerdown` e só respeita a prop `disabled` do próprio componente, não o atributo HTML `disabled` herdado
// do fieldset (ele não é um <select> nativo). Por isso TODO FieldSelect aqui recebe `disabled={bloqueado}`
// explícito — o fieldset sozinho não trava a seleção com o mouse (fix round 1, revisão Opus). A F3.2 reusa
// essa mesma trava no BOM: qualquer campo baseado em Radix Select/Popover dentro de um fieldset precisa do
// `disabled` explícito, não só do fieldset.
import { useMemo, type Dispatch, type SetStateAction } from "react";
import { Plus, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DateField } from "@/components/shared/DateField";
import { useFieldLabels } from "@/hooks/useFieldLabels";
import { type Draft, type Opt } from "@/components/planejamento/modelo-shared";
import { FieldSelect } from "@/components/planejamento/planejamento-detail/campos";
import { classeCopiado } from "@/components/desenvolvimento/importar/highlight";
import {
  TIPOS_COLABORADOR_FIXOS, ehLinhaModelista, equipeVisivel, novoIdLinhaColaborador, numeroPorTipo, opcoesColaboradorDoTipo, reindexarColaboradores, temData,
  trocarTipoLinha, type LinhaColaborador,
} from "@/lib/equipe/colaboradores";

const SEM_COPIADOS: Set<string> = new Set();

type ColabTipado = { id: string; nome: string; tipo: string | null };

// MESMA queryKey e MESMO shape do `ResponsavelSelect` (`["colaboradores-todos"]`, `{id, nome, tipo}`): cache compartilhado sem colisão de
// forma. Carrega TODOS e filtra por tipo no cliente (a lista de uma loja é pequena; evita 1 query por linha/tipo).
export function useColaboradoresTodos() {
  return useQuery({
    queryKey: ["colaboradores-todos"],
    queryFn: async () => {
      const { data, error } = await supabase.from("colaboradores").select("id, nome, tipo").order("nome");
      if (error) throw error;
      return (data ?? []) as ColabTipado[];
    },
  });
}

// MESMA queryKey/shape do `ResponsavelSelect` (`string[]` com os nomes dos tipos customizados da loja).
function useTiposColaboradorCustom() {
  return useQuery({
    queryKey: ["tipos-colaborador-nomes"],
    queryFn: async () => {
      const { data, error } = await supabase.from("tipos_colaborador" as any).select("nome").order("nome");
      if (error) throw error;
      return ((data ?? []) as any[]).map((t) => t.nome as string);
    },
  });
}

/**
 * Tipos oferecidos no Select de tipo da Equipe: os fixos + os custom da loja + qualquer tipo que as linhas já tragam (tipo antigo apagado do cadastro não some),
 * sem repetir e SEM "modelista" (que tem seção própria). Puro.
 */
export function tiposDaEquipe(tiposCustom: readonly string[], linhas: readonly Pick<LinhaColaborador, "tipo">[]): string[] {
  const vistos = new Set<string>();
  const out: string[] = [];
  const add = (tipo: string) => {
    const t = (tipo ?? "").trim();
    if (!t || vistos.has(t) || ehLinhaModelista({ tipo: t })) return;
    vistos.add(t);
    out.push(t);
  };
  TIPOS_COLABORADOR_FIXOS.forEach(add);
  tiposCustom.forEach(add);
  linhas.forEach((l) => add(l.tipo));
  return out;
}

function CampoData({ label, value, onChange, path, corvoAlvo }: { label: string; value: string; onChange: (v: string) => void; path: string; corvoAlvo?: string }) {
  return (
    <div className="grid gap-1" data-corvo-alvo={corvoAlvo}>
      <Label>{label}</Label>
      <DateField value={value ?? ""} onChange={(e) => onChange(e.target.value)} data-colab-path={path} />
    </div>
  );
}

export function DevEquipeSection({ draft, setDraftTracked, campoVisivel, bloqueado, camposCopiados, onCampoEditado, linhasEmConflito }: {
  draft: Draft;
  setDraftTracked: Dispatch<SetStateAction<Draft>>;
  /** Interno: sempre true. Comprado: config "Fluxo de Revenda" (revendaCampoVisivel). */
  campoVisivel: (key: string) => boolean;
  /** = `devBloqueado` do orquestrador. Repassado a TODO FieldSelect (Radix Select ignora o fieldset —
   *  ver comentário de topo). DateField/Input/Textarea seguem travando só pelo fieldset (confirmado). */
  bloqueado: boolean;
  /** F3.3 — destaque do "Importar dados" (realce amarelo que some ao editar — ModeloInfoSection.tsx:361-363). */
  camposCopiados?: Set<string>;
  onCampoEditado?: (chave: string) => void;
  /** Merge colaborativo por linha (Task 6): ids das linhas da equipe em conflito (borda âmbar; a escolha "manter meu · usar o novo" fica no banner do topo). */
  linhasEmConflito?: ReadonlySet<string>;
}) {
  const fl = useFieldLabels();
  const { data: todosColabs = [] } = useColaboradoresTodos();
  const { data: tiposCustom = [] } = useTiposColaboradorCustom();
  const set = (patch: Partial<Draft>) => setDraftTracked((d) => ({ ...d, ...patch }));

  // A lista COMPLETA (as modelistas incluídas) é o que o Salvar grava; aqui só se MOSTRAM as dos outros tipos.
  const linhas = useMemo(() => (draft.colaboradores ?? []).filter((l) => !ehLinhaModelista(l)), [draft.colaboradores]);
  const mudarLinhas = (fn: (ls: LinhaColaborador[]) => LinhaColaborador[]) =>
    setDraftTracked((d) => ({ ...d, colaboradores: reindexarColaboradores(fn(d.colaboradores ?? [])) }));
  const mudarLinha = (id: string, patch: Partial<LinhaColaborador>) =>
    mudarLinhas((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  // Rótulo do tipo na tela: os 3 fixos seguem o rótulo customizado da loja ("Campos editáveis"); os custom, o próprio nome.
  const rotuloDoTipo = (tipo: string) => ((TIPOS_COLABORADOR_FIXOS as readonly string[]).includes(tipo) ? fl(tipo as "estilista" | "modelista" | "piloteiro") : tipo);
  const rotulos = useMemo(() => numeroPorTipo(linhas, rotuloDoTipo), [linhas, fl]); // eslint-disable-line react-hooks/exhaustive-deps

  // Opções do Select de tipo: fixos (sem modelista — seção própria) + custom da loja + qualquer tipo que a linha já traga (tipo antigo apagado do cadastro não some).
  const opcoesTipo: Opt[] = useMemo(
    () => tiposDaEquipe(tiposCustom, linhas).map((t) => ({ id: t, nome: rotuloDoTipo(t) })),
    [tiposCustom, linhas, fl], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Colaboradores do TIPO da linha (+ a pessoa já escolhida, mesmo se o cadastro dela mudou de tipo/foi removido — senão o Select ficaria em branco). */
  const opcoesColaborador = (l: LinhaColaborador): Opt[] => opcoesColaboradorDoTipo(todosColabs, l.tipo, l.colaborador_id);

  const adicionar = () =>
    mudarLinhas((ls) => [...ls, { id: novoIdLinhaColaborador(), tipo: "", colaborador_id: null, data: null, ordem: ls.length }]);
  const remover = (id: string) => mudarLinhas((ls) => ls.filter((l) => l.id !== id));
  // A pessoa é do tipo ANTERIOR (a lista de colaboradores é filtrada pelo tipo) → limpa; a data só existe em piloteiro.
  const mudarTipo = (l: LinhaColaborador, tipo: string) => mudarLinha(l.id, trocarTipoLinha(l, tipo));

  const verMarcos = campoVisivel("data_desenho_tecnico") || campoVisivel("data_aprovacao");
  const verEquipe = equipeVisivel(campoVisivel);
  const verCronograma = verMarcos || verEquipe;

  return (
    <div className="space-y-3">
      {/* F3.6 (spec 2026-09-25 §5.1) — a REF saiu desta seção: mora na "4. Códigos" (CodigosSecao), com a mesma regra
          de exibição (etapa configurada) e a mesma trava do input de hoje. */}
      {verCronograma && (
        <div className="rounded-md border border-dashed p-3 space-y-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Cronograma &amp; pilotos</div>

          {/* Datas de MARCO (fixas, em cima): não são de pessoa e não entram na lista. */}
          {verMarcos && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {campoVisivel("data_desenho_tecnico") && (
                <CampoData label="Data Desenho Técnico" value={draft.data_desenho_tecnico} onChange={(v) => set({ data_desenho_tecnico: v })} path="data_desenho_tecnico" corvoAlvo="data_desenho_tecnico" />
              )}
              {campoVisivel("data_aprovacao") && (
                <CampoData label="Data Aprovação" value={draft.data_aprovacao} onChange={(v) => set({ data_aprovacao: v })} path="data_aprovacao" corvoAlvo="data_aprovacao" />
              )}
            </div>
          )}

          {/* Equipe: lista dinâmica (tipo → colaborador → data só de piloteiro). */}
          {verEquipe && (
            <div className={`space-y-2 ${verMarcos ? "border-t border-dashed pt-2" : ""}`}>
              <div className="text-xs font-medium text-muted-foreground">Equipe</div>
              {linhas.length === 0 && (
                <p className="text-xs text-muted-foreground">Ninguém na equipe ainda. Use “Adicionar” para incluir piloteiro ou outro tipo.</p>
              )}
              {linhas.map((l) => {
                const rotulo = rotulos[l.id] ?? "Nova linha";
                const comData = temData(l.tipo);
                return (
                  <div
                    key={l.id}
                    className={`space-y-2 rounded-md border border-dashed p-2 ${linhasEmConflito?.has(l.id) ? "border-amber-400 bg-amber-50/60 dark:bg-amber-950/20" : ""}`}
                    data-colab-path={`colaboradores:${l.id}`}
                    data-conflito={linhasEmConflito?.has(l.id) ? "true" : undefined}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">{rotulo}</span>
                      <Button type="button" variant="ghost" size="iconSm" aria-label={`Remover ${rotulo}`} onClick={() => remover(l.id)}>
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                    <div className={`grid grid-cols-1 gap-3 ${comData ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
                      <div data-colab-path={`colaboradores:${l.id}:tipo`}>
                        <FieldSelect label="Tipo" value={l.tipo || null} onChange={(v) => mudarTipo(l, v)} options={opcoesTipo} disabled={bloqueado} />
                      </div>
                      <div data-colab-path={`colaboradores:${l.id}:colaborador_id`}>
                        <FieldSelect
                          label="Colaborador"
                          value={l.colaborador_id}
                          onChange={(v) => mudarLinha(l.id, { colaborador_id: v })}
                          onLimpar={() => mudarLinha(l.id, { colaborador_id: null })}
                          options={opcoesColaborador(l)}
                          disabled={bloqueado || !l.tipo}
                        />
                      </div>
                      {comData && (
                        <CampoData label="Data" value={l.data ?? ""} onChange={(v) => mudarLinha(l.id, { data: v || null })} path={`colaboradores:${l.id}:data`} />
                      )}
                    </div>
                  </div>
                );
              })}
              <div className="flex gap-2" data-corvo-alvo="piloteiro_definido">
                <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={adicionar}>
                  <Plus className="h-4 w-4 mr-1" /> Adicionar à equipe
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid gap-1">
        <Label>Observações Técnicas</Label>
        <Textarea
          rows={3}
          value={draft.observacoes_tecnicas}
          className={classeCopiado(camposCopiados ?? SEM_COPIADOS, "obs_tecnicas")}
          onChange={(e) => { set({ observacoes_tecnicas: e.target.value }); onCampoEditado?.("obs_tecnicas"); }}
          data-colab-path="observacoes_tecnicas"
        />
      </div>
    </div>
  );
}
