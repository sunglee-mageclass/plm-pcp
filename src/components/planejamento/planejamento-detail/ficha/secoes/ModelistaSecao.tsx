// Seção "Modelista" do Sheet unificado do Planejamento (dez/2026; desenho docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md):
// logo DEPOIS de "Desenvolvimento". Tem a lista dos modelistas (Adicionar/Remover; 2+ são permitidos, como sempre foi) e o campo novo MOLDE
// (texto livre, UM por produto — `modelos.molde`).
//
// NÃO tem armazenamento próprio: é outra VISÃO das MESMAS linhas de `draft.colaboradores` (tabela filha `modelo_colaboradores`) com `tipo = 'modelista'`.
// O bloco Equipe (`DevEquipeSection`) mostra as linhas dos OUTROS tipos; as duas seções mexem na MESMA lista — o Salvar manda o estado COMPLETO
// (`_colaboradores`) e o merge colaborativo por linha (`colaboradores:{id}`) segue intacto. Os modelistas já cadastrados aparecem aqui sozinhos
// (nenhum dado migra) e o requisito de kanban "Modelista definido" não muda.
//
// Trava: a MESMA da Equipe/Desenvolvimento (`bloqueado` = `devBloqueado`: card enviado à Explosão sem "Editar", ou sem permissão de editar o
// Desenvolvimento) — o `<fieldset disabled>` fica no orquestrador; o Radix Select só respeita o `disabled` do próprio componente (ver o comentário de
// topo do DevEquipeSection), por isso o FieldSelect recebe `disabled={bloqueado}` explícito (e, por segurança, os botões e o Molde também).
// Presença/conflito: `data-colab-path` na linha (`colaboradores:{id}`) e no Colaborador (`colaboradores:{id}:colaborador_id`); no Molde, `molde`.
import { useId, useMemo, type Dispatch, type SetStateAction } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useFieldLabels } from "@/hooks/useFieldLabels";
import { type Draft } from "@/components/planejamento/modelo-shared";
import { FieldSelect } from "@/components/planejamento/planejamento-detail/campos";
import { useColaboradoresTodos } from "@/components/planejamento/planejamento-detail/ficha/secoes/DevEquipeSection";
import {
  TIPO_MODELISTA, ehLinhaModelista, novoIdLinhaColaborador, numeroPorTipo, opcoesColaboradorDoTipo, reindexarColaboradores,
  type LinhaColaborador,
} from "@/lib/equipe/colaboradores";

export function ModelistaSecao({ draft, setDraftTracked, bloqueado, linhasEmConflito }: {
  draft: Draft;
  setDraftTracked: Dispatch<SetStateAction<Draft>>;
  /** = `devBloqueado` do orquestrador (a mesma trava da Equipe). Repassado ao FieldSelect (Radix ignora o fieldset) e aos botões/Molde. */
  bloqueado: boolean;
  /** Merge colaborativo por linha: ids das linhas em conflito (borda âmbar; a escolha "manter meu · usar o novo" fica no banner do topo). */
  linhasEmConflito?: ReadonlySet<string>;
}) {
  const fl = useFieldLabels();
  const { data: todosColabs = [] } = useColaboradoresTodos();
  const idMolde = useId();

  // Só as modelistas aparecem aqui; a lista COMPLETA (com as dos outros tipos) é o que o Salvar grava.
  const modelistas = useMemo(() => (draft.colaboradores ?? []).filter(ehLinhaModelista), [draft.colaboradores]);
  // O rótulo do tipo segue o da loja ("Campos editáveis"); "Modelista 1", "Modelista 2"… é a numeração densa por tipo (exibição, não slot).
  const rotuloTipo = fl("modelista");
  const rotulos = useMemo(() => numeroPorTipo(modelistas, () => rotuloTipo), [modelistas, rotuloTipo]);

  const mudarLinhas = (fn: (ls: LinhaColaborador[]) => LinhaColaborador[]) =>
    setDraftTracked((d) => ({ ...d, colaboradores: reindexarColaboradores(fn(d.colaboradores ?? [])) }));
  const mudarLinha = (id: string, patch: Partial<LinhaColaborador>) =>
    mudarLinhas((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  // A linha nova vai no FIM da lista inteira (a `ordem` é a posição na lista toda, não só entre as modelistas).
  const adicionar = () =>
    mudarLinhas((ls) => [...ls, { id: novoIdLinhaColaborador(), tipo: TIPO_MODELISTA, colaborador_id: null, data: null, ordem: ls.length }]);
  const remover = (id: string) => mudarLinhas((ls) => ls.filter((l) => l.id !== id));

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        {modelistas.length === 0 && (
          <p className="text-xs text-muted-foreground">Nenhum modelista ainda. Use “Adicionar modelista” para incluir.</p>
        )}
        {modelistas.map((l) => {
          const rotulo = rotulos[l.id] ?? rotuloTipo;
          return (
            <div
              key={l.id}
              className={`space-y-2 rounded-md border border-dashed p-2 ${linhasEmConflito?.has(l.id) ? "border-amber-400 bg-amber-50/60 dark:bg-amber-950/20" : ""}`}
              data-colab-path={`colaboradores:${l.id}`}
              data-conflito={linhasEmConflito?.has(l.id) ? "true" : undefined}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">{rotulo}</span>
                <Button type="button" variant="ghost" size="iconSm" aria-label={`Remover ${rotulo}`} disabled={bloqueado} onClick={() => remover(l.id)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div data-colab-path={`colaboradores:${l.id}:colaborador_id`}>
                  <FieldSelect
                    label="Colaborador"
                    value={l.colaborador_id}
                    onChange={(v) => mudarLinha(l.id, { colaborador_id: v })}
                    onLimpar={() => mudarLinha(l.id, { colaborador_id: null })}
                    options={opcoesColaboradorDoTipo(todosColabs, TIPO_MODELISTA, l.colaborador_id)}
                    disabled={bloqueado}
                  />
                </div>
              </div>
            </div>
          );
        })}
        <div className="flex gap-2" data-corvo-alvo="modelista_definido">
          <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" disabled={bloqueado} onClick={adicionar}>
            <Plus className="h-4 w-4 mr-1" /> Adicionar modelista
          </Button>
        </div>
      </div>

      {/* Molde: texto livre (talvez vire atributo cadastrado no futuro). O Salvar apara e grava NULL quando vazio. */}
      <div className="grid grid-cols-1 gap-3 border-t border-dashed pt-3 sm:grid-cols-2">
        <div className="grid gap-1">
          <Label htmlFor={idMolde}>Molde</Label>
          <Input
            id={idMolde}
            value={draft.molde ?? ""}
            disabled={bloqueado}
            onChange={(e) => setDraftTracked((d) => ({ ...d, molde: e.target.value }))}
            data-colab-path="molde"
            data-corvo-alvo="molde_preenchido"
          />
        </div>
      </div>
    </div>
  );
}
