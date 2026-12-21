import { useId, useState } from "react";
import { ListChecks, ArrowDownToLine, ArrowRight } from "lucide-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/ui/accordion";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { MODULOS, CONDICOES } from "@/lib/kanban-condicoes";
import type { ModuleKey } from "@/hooks/useTenantModules";
import { motivoCondicaoNaoSeAplica, seloCondicaoNaoSeAplica } from "@/lib/modulos-texto";
import { CondicaoInfo } from "@/components/shared/CondicaoInfo";

/** Catálogo de condições exibido no diálogo, agrupado por `modulo` (cada grupo = 1 item do accordion). Ausente = o do Dev
 *  (`MODULOS`/`CONDICOES` de kanban-condicoes). Etapas PL passa o seu (`CONDICOES_PL`, 1 grupo). */
export type CatalogoRequisitos = {
  modulos: { key: string; label: string }[];
  condicoes: { key: string; label: string; modulo: string; descricao?: string; aviso?: string }[];
};
const CATALOGO_DEV: CatalogoRequisitos = { modulos: MODULOS, condicoes: CONDICOES };

/** Corvo (Fase 2): "Depois desta coluna, pode ir para:" — as colunas para onde o corvo sugere levar um card que está nesta. Só ORIENTA o corvo
 *  (nenhuma trava de arraste nem do "Mover para…"; quem trava são os requisitos de entrada). Quem usa liga o bloco passando `podeIrPara`. */
export type PodeIrParaProps = {
  /** Colunas do fluxo, na ordem do board, SEM a própria. */
  opcoes: { key: string; label: string }[];
  /** Keys marcadas (já filtradas às opções). */
  marcadas: string[];
  onChange: (key: string, ligado: boolean) => void;
};
const PODE_IR_PARA_TITULO = "Depois desta coluna, pode ir para:";
const PODE_IR_PARA_AJUDA =
  "Nenhuma marcada = o corvo sugere as colunas à frente e as de mover à mão (Ajuste, Stand By, Cancelado…). " +
  "Se esta coluna não tem requisito, ele sugere todas as outras, até as de trás (menos a primeira coluna do quadro, quando ela não tem requisito). " +
  "Para limitar, marque só as colunas que valem: ele sugere só as marcadas (marque também as saídas à mão que valem aqui). " +
  "Isto só orienta o corvo; não trava o arraste.";

/** O bloco em si (componente à parte: o `useId` só existe quando o bloco é usado — sem a prop o diálogo fica byte a byte como era). */
function PodeIrParaBloco({ opcoes, marcadas, onChange }: PodeIrParaProps) {
  const tituloId = useId();
  const marcadasSet = new Set(marcadas);
  return (
    <div role="group" aria-labelledby={tituloId} data-testid="pode-ir-para" className="space-y-2 border-t pt-3">
      <div id={tituloId} className="text-sm font-medium">{PODE_IR_PARA_TITULO}</div>
      <p className="text-xs text-muted-foreground">{PODE_IR_PARA_AJUDA}</p>
      {opcoes.length === 0 ? (
        <p className="text-xs text-muted-foreground">Não há outra coluna neste fluxo.</p>
      ) : (
        <div className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
          {opcoes.map((o) => (
            <label key={o.key} className="flex min-h-[44px] cursor-pointer items-center gap-2 md:min-h-0">
              <Checkbox checked={marcadasSet.has(o.key)} onCheckedChange={(v) => onChange(o.key, v === true)} />
              <span className="text-sm leading-tight">{o.label || o.key}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Botão "Requisitos" por status do kanban → dialog com as condições agrupadas por
 * módulo (checkboxes). O que estiver marcado é REQUISITO DE ENTRADA (todos em E) para
 * um card poder entrar naquele status. Edita `tenant_config.kanban_requisitos[key]`.
 *
 * CASCATA (set/2026): além dos requisitos PRÓPRIOS desta etapa, mostra os HERDADOS das etapas
 * anteriores (na ordem do board) — marcados, com selo "herdado de {etapa}". Desmarcar um herdado
 * NÃO o remove da etapa de origem; registra uma EXCEÇÃO local (com alerta de que fura a
 * progressão). Um requisito próprio marcado que também é herdado conta como próprio.
 */
export function RequisitosStatusButton({
  label,
  requisitos,
  onChange,
  condsIndisponiveis,
  condsModuloOff,
  herdados,
  excecoes,
  onExcecoesChange,
  nomeEtapa,
  bloqueadoMotivo,
  colabPath,
  catalogo = CATALOGO_DEV,
  rotuloIndisponivel = "não se aplica",
  motivoIndisponivel,
  podeIrPara,
  requisitosIndisponiveis,
}: {
  label: string;
  requisitos: string[];
  onChange: (next: string[]) => void;
  // Opcional: keys de condições "não se aplica" para este contexto (ex.: REVENDA_COND_NA no fluxo
  // de Revenda/Comprados) — ficam esmaecidas, com selo "não se aplica" e NÃO togglam. Ausente (uso
  // normal do kanban_requisitos) = todas selecionáveis, comportamento intocado.
  condsIndisponiveis?: string[];
  // [modularidade F4, P-254 A] condições que NÃO SE APLICAM à loja por módulo desligado (`condicoesForaDoModulo(modules)`),
  // `chave → módulos que faltam`. Valem em QUALQUER fluxo (interno e revenda). Não dá para ADICIONAR (esmaecida, com o motivo);
  // uma já gravada continua marcada, com selo âmbar (fica gravada e volta a valer ao religar o módulo) e pode ser removida.
  // O servidor já trata a condição como cumprida (mapa da RPC) — aqui é só apresentação. Ausente = nenhuma.
  condsModuloOff?: Map<string, ModuleKey[]>;
  // CASCATA: requisitos herdados das etapas anteriores {key, origem: statusKey da etapa fonte}.
  // Ausente = sem cascata (revenda ou 1ª etapa) → comportamento clássico.
  herdados?: { key: string; origem: string }[];
  // Exceções desta etapa (herdados desligados aqui). Ausente = nenhuma.
  excecoes?: string[];
  onExcecoesChange?: (next: string[]) => void;
  // Resolve o statusKey de origem → nome legível da etapa (p/ o selo "herdado de X").
  nomeEtapa?: (statusKey: string) => string;
  // Kanban automático (F2): coluna em que requisito NÃO vale (Reprovado é sempre manual) → botão travado + motivo.
  bloqueadoMotivo?: string;
  // Config da Loja colaborativa (T4): `data-colab-path` do diálogo — o foco lá dentro anuncia este
  // caminho na presença (o diálogo é portal; a tela que o usa mapeia o caminho p/ o bloco que o contém).
  // Ausente = comportamento de sempre.
  colabPath?: string;
  // Catálogo de condições (ausente = Dev). Etapas PL: um grupo só, `CONDICOES_PL`.
  catalogo?: CatalogoRequisitos;
  // Selo das condições de `condsIndisponiveis` (default "não se aplica", o uso do Fluxo de Revenda/Comprados) e o `title` delas.
  rotuloIndisponivel?: string;
  motivoIndisponivel?: string;
  // Corvo (Fase 2): liga o bloco "Depois desta coluna, pode ir para:" no fim do diálogo. Ausente = o componente é o de sempre
  // (Etapas PL e o editor de requisitos da Explosão não passam). Com ela, `bloqueadoMotivo` deixa de desabilitar o botão: o diálogo abre
  // só com o motivo no lugar da lista de requisitos (Reprovado é sempre manual, mas pode ter "pode ir para").
  podeIrPara?: PodeIrParaProps;
  // Só vale junto de `podeIrPara`: o diálogo abre com ESTE texto no lugar da lista de requisitos e o botão se chama "Pode ir para"
  // (ex.: Fluxo de Revenda com nenhuma coluna marcada — ainda não há requisitos a definir). Vence `bloqueadoMotivo` se vierem os dois.
  requisitosIndisponiveis?: string;
}) {
  const [open, setOpen] = useState(false);
  const [confirmarExcecao, setConfirmarExcecao] = useState<{ key: string; label: string } | null>(null);
  if (bloqueadoMotivo && !podeIrPara) {
    return (
      <span title={bloqueadoMotivo} className="inline-flex" data-testid="requisitos-bloqueado">
        <Button type="button" variant="outline" size="sm" disabled className="h-8 shrink-0 max-md:h-11 max-md:w-11 max-md:p-0" aria-label={`Requisitos — ${bloqueadoMotivo}`}>
          <ListChecks className="h-4 w-4 sm:mr-1" />
          <span className="max-sm:sr-only">Requisitos</span>
        </Button>
      </span>
    );
  }
  const set = new Set(requisitos);
  const naSet = new Set(condsIndisponiveis ?? []);
  const modOff = condsModuloOff ?? new Map<string, ModuleKey[]>();
  const herdMap = new Map((herdados ?? []).map((h) => [h.key, h.origem]));
  const excSet = new Set(excecoes ?? []);

  const toggle = (key: string, v: boolean) => {
    if (naSet.has(key)) return; // condição n/a — não togglável
    if (v && modOff.has(key)) return; // módulo desligado: não dá para ADICIONAR (remover uma já gravada pode)
    const n = new Set(requisitos);
    if (v) n.add(key); else n.delete(key);
    onChange(Array.from(n));
  };

  // Herdado: marcado se não estiver na exceção. Desmarcar → confirma exceção (alerta).
  const toggleHerdado = (key: string, v: boolean, cLabel: string) => {
    if (!onExcecoesChange) return;
    if (v) {
      // re-marcar um herdado = remover da exceção
      onExcecoesChange((excecoes ?? []).filter((k) => k !== key));
    } else {
      // desmarcar herdado = pedir confirmação (fura a cascata)
      setConfirmarExcecao({ key, label: cLabel });
    }
  };
  const confirmarDesligarHerdado = () => {
    if (confirmarExcecao && onExcecoesChange) {
      onExcecoesChange([...new Set([...(excecoes ?? []), confirmarExcecao.key])]);
    }
    setConfirmarExcecao(null);
  };

  // total selecionado por módulo (próprios + herdados ativos) — p/ o contador do accordion.
  const contaSel = (keys: string[]) =>
    keys.filter((k) => !naSet.has(k) && !modOff.has(k) && ((set.has(k)) || (herdMap.has(k) && !excSet.has(k)))).length;

  // contador do botão: só o que se aplica à loja/fluxo (condição indisponível ou de módulo desligado não conta)
  const nAplicaveis = requisitos.filter((k) => !naSet.has(k) && !modOff.has(k)).length;

  // Corvo (Fase 2): "só pode ir para" = sem lista de requisitos (Reprovado travado ou revenda sem colunas marcadas); só com `podeIrPara`.
  const textoSemRequisitos = podeIrPara ? (requisitosIndisponiveis || bloqueadoMotivo) : undefined;
  // o `(M)` de `Pode ir para (M)` conta só as marcadas que são opção de verdade (marcada órfã não aparece no bloco nem vale para o corvo)
  const nIrPara = podeIrPara ? podeIrPara.opcoes.filter((o) => podeIrPara.marcadas.includes(o.key)).length : 0;
  // Os dois números dizem o que contam: `Requisitos (N)` = condições para o card ENTRAR nesta coluna; `Pode ir para (M)` = colunas liberadas DEPOIS dela
  // (o `→ M` de antes não dizia o que o M contava). Sem `podeIrPara` o rótulo é o de sempre.
  const rotuloBotao = textoSemRequisitos
    ? `Pode ir para${nIrPara ? ` (${nIrPara})` : ""}`
    : `Requisitos${nAplicaveis ? ` (${nAplicaveis})` : ""}${nIrPara ? ` · Pode ir para (${nIrPara})` : ""}`;
  // Dica do botão: os mesmos números por extenso (só com `podeIrPara` e M > 0 — sem a prop o botão não ganha dica).
  const dicaBotao = nIrPara
    ? [
      !textoSemRequisitos && nAplicaveis ? `${nAplicaveis} requisito${nAplicaveis > 1 ? "s" : ""} para entrar nesta coluna` : "",
      `Depois desta coluna o card pode ir para ${nIrPara} coluna${nIrPara > 1 ? "s" : ""} marcada${nIrPara > 1 ? "s" : ""}`,
    ].filter(Boolean).join(". ")
    : undefined;

  return (
    <>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button" variant="outline" size="sm" className="h-8 shrink-0 max-md:h-11 max-md:w-11 max-md:p-0"
          title={dicaBotao}
        >
          {textoSemRequisitos ? <ArrowRight className="h-4 w-4 sm:mr-1" /> : <ListChecks className="h-4 w-4 sm:mr-1" />}
          <span className="max-sm:sr-only">{rotuloBotao}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto" data-colab-path={colabPath}>
        {/* `pr-8`: o X do diálogo fica a 16 px da borda (16 px de largura); no celular um título de 2 linhas passava por baixo dele */}
        <DialogHeader className="pr-8">
          <DialogTitle>
            {textoSemRequisitos ? `Para onde o card pode ir depois de “${label}”` : `Requisitos para entrar em “${label}”`}
          </DialogTitle>
        </DialogHeader>
        {/* Corvo (Fase 2): sem lista de requisitos (Reprovado travado / revenda sem colunas marcadas) o texto do motivo vem no lugar */}
        {textoSemRequisitos ? (
          <p data-testid="requisitos-indisponiveis" className="text-xs text-muted-foreground -mt-1">{textoSemRequisitos}</p>
        ) : (
          <>
            <p className="text-xs text-muted-foreground -mt-1">
              Um card só entra neste status quando <strong>todas</strong> as condições marcadas
              estiverem satisfeitas.
              {herdMap.size > 0 && (
                <> Os itens <span className="font-medium text-foreground">herdados</span> vêm das etapas
                anteriores (cascata)
                {onExcecoesChange
                  ? " — desmarcá-los aqui abre uma exceção."
                  : excSet.size > 0
                    ? ". Os marcados como “exceção” (configurada antes) não são exigidos aqui; os demais valem aqui também."
                    : " e valem aqui também."}</>
              )}
            </p>
            {/* Grupo único (Etapas PL) abre já expandido; o catálogo do Dev (7 grupos) segue fechado como sempre. */}
            <Accordion type="multiple" className="space-y-1" defaultValue={catalogo.modulos.length === 1 ? [catalogo.modulos[0].key] : undefined}>
              {catalogo.modulos.map((m) => {
                const conds = catalogo.condicoes.filter((c) => c.modulo === m.key);
                if (conds.length === 0) return null;
                const nSel = contaSel(conds.map((c) => c.key));
                return (
                  <AccordionItem key={m.key} value={m.key} className="rounded-md border px-3">
                    <AccordionTrigger className="py-2 text-sm hover:no-underline">
                      <span className="flex-1 text-left font-medium">{m.label}</span>
                      {nSel > 0 && <span className="mr-2 text-xs font-semibold text-primary">{nSel}</span>}
                    </AccordionTrigger>
                    <AccordionContent className="space-y-2 pb-3">
                      {conds.map((c) => {
                        const na = naSet.has(c.key);
                        // módulo desligado (o "n/a revenda" tem precedência: já esmaece e não toggla)
                        const faltamMod = na ? undefined : modOff.get(c.key);
                        const gravadaPropria = set.has(c.key);
                        // fora de módulo e NÃO gravada como PRÓPRIA aqui (inclui o herdado: abrir exceção p/ o que não se aplica não faz sentido) → travada
                        const semModulo = !!faltamMod && !gravadaPropria;
                        const origem = herdMap.get(c.key);
                        const ehHerdado = origem != null && !set.has(c.key); // herdado e não próprio
                        // Leves L3 kanban #3 (P-210 A): sem `onExcecoesChange` (exceções ocultas) o herdado fica travado.
                        const herdadoTravado = ehHerdado && !onExcecoesChange;
                        const herdadoAtivo = ehHerdado && !excSet.has(c.key);
                        const marcado = na ? false : (set.has(c.key) || herdadoAtivo);
                        return (
                          <label
                            key={c.key}
                            title={faltamMod ? motivoCondicaoNaoSeAplica(faltamMod) : na ? motivoIndisponivel : undefined}
                            className={
                              "flex items-start gap-2" +
                              (na || semModulo ? " cursor-not-allowed opacity-50" : herdadoTravado ? " cursor-not-allowed" : " cursor-pointer")
                            }
                          >
                            <Checkbox
                              checked={marcado}
                              disabled={na || herdadoTravado || semModulo}
                              onCheckedChange={(v) => (ehHerdado ? toggleHerdado(c.key, !!v, c.label) : toggle(c.key, !!v))}
                              className="mt-0.5"
                            />
                            <span className="inline-flex flex-wrap items-center gap-x-1 gap-y-0.5 text-sm leading-tight">
                              {c.label}
                              {/* "i" explicativo (hover no desktop) — substitui a parede de texto: a
                                  descrição e o aviso de armadilha vêm sob demanda, não empilhados. */}
                              <CondicaoInfo descricao={c.descricao} aviso={c.aviso} />
                              {na && (
                                <span className="rounded bg-muted px-1.5 py-0.5 align-middle text-[10px] font-medium text-muted-foreground">
                                  {rotuloIndisponivel}
                                </span>
                              )}
                              {faltamMod && (
                                <span
                                  data-testid="cond-nao-se-aplica"
                                  className={
                                    "rounded px-1.5 py-0.5 align-middle text-[10px] font-medium " +
                                    (gravadaPropria || (ehHerdado && !excSet.has(c.key))
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-muted text-muted-foreground")
                                  }
                                >
                                  {seloCondicaoNaoSeAplica(faltamMod)}
                                </span>
                              )}
                              {ehHerdado && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5 align-middle text-[10px] font-medium text-muted-foreground">
                                  <ArrowDownToLine className="h-3 w-3" />
                                  herdado{nomeEtapa ? ` de ${nomeEtapa(origem!)}` : ""}
                                </span>
                              )}
                              {ehHerdado && excSet.has(c.key) && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[10px] font-medium text-amber-800">
                                  exceção — não exigido aqui
                                </span>
                              )}
                            </span>
                          </label>
                        );
                      })}
                    </AccordionContent>
                  </AccordionItem>
                );
              })}
            </Accordion>
          </>
        )}
        {podeIrPara && <PodeIrParaBloco {...podeIrPara} />}
        <div className="flex justify-end">
          <Button type="button" onClick={() => setOpen(false)}>Fechar</Button>
        </div>
      </DialogContent>
    </Dialog>

    <AlertDialog open={confirmarExcecao != null} onOpenChange={(o) => { if (!o) setConfirmarExcecao(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Abrir exceção na cascata?</AlertDialogTitle>
          <AlertDialogDescription>
            “{confirmarExcecao?.label}” é herdado de uma etapa anterior. Ao desmarcá-lo aqui, um card
            poderá entrar em “{label}” <strong>sem</strong> cumprir esse requisito — furando a
            progressão do fluxo. A etapa de origem continua exigindo. Confirmar a exceção?
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={confirmarDesligarHerdado}>Abrir exceção</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
