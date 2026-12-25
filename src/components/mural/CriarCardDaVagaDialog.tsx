// Mural — "Deseja criar este card?" / "Deseja criar esta repetição?" (Task 10; desenho § 5.5; plano D8–D10 e D21; mockup). Clicar numa vaga abre este Dialog (quem pode abrir: a vaga de Novidade pede a opção Vagas + a BASE, editar o Planejamento ou o Desenvolvimento; a de Repetição abre com Vagas OU Duplicar; quem decide é o `MuralVagasHost`); criar = Dialog (`docs/regras/ui-edicao.md`).
// DOIS passos no MESMO Dialog: 1) a pergunta, 2) "Card criado" / "Repetição criada" — "Ficar no Mural" (o botão em foco: o Enter não leva ninguém a outra tela) ou "Ir para o Plan. Tecido" (só com o módulo otb ligado E a
// permissão de ver o Plan. Tecido). Nunca navega sem o clique.
//  · NOVIDADE: mostra o que o card nasce tendo (coleção, subcoleção, lançamento com a data, grupo, Tecido 1, nome provisório). Com o módulo otb e a permissão de EDITAR o Plan. Tecido, lê a lista de vagas do Plan. Tecido que o
//    card pode ocupar (`mural_vagas_plano`): UMA vaga já vem marcada, várias = "criar sem usar vaga do plano" (a pessoa escolhe). O botão fica desligado até a lista chegar (senão a vaga única não valeria); lista que FALHA
//    é aviso com "Tentar de novo" (erro não é lista vazia) e dá para criar sem usar vaga do plano. Confirmar → `mural_vaga_virar_card`; "a vaga do plano já não está livre" mantém o Dialog e relê a lista.
//  · REPETIÇÃO: pede o "Card base" (só cards INTERNOS e não reprovados; o do mesmo Tecido 1 da vaga primeiro; busca por nome, REF ou subcoleção; D21: a cópia vai para a fila do tecido do card base, e o Dialog AVISA
//    quando é outro). Confirmar → `useMuralAcoes().repetir` (`duplicarCardPorId` + `mural_vaga_concluir`). Se o card nasceu e a vaga NÃO concluiu, o botão vira "Concluir a vaga" e só refaz a conclusão — nunca duplica de novo.
//    Ficha (BOM) que falhou e NCM que não fechava 8 números dão os mesmos avisos do Duplicar do Sheet.
//    DUPLICAR (23/dez): criar a repetição e "Concluir a vaga" só valem com `duplicar` (Editar do Mural + Editar do Planejamento; o servidor confere de novo, e o card nasce por um INSERT em `modelos` que exige o Planejamento). A vaga de Repetição ABRE também para quem só
//    tem a opção Vagas, mas sem o Duplicar o botão fica desligado, o aviso diz o que falta e NADA é gravado (`criarRepeticao` sai antes do duplicar). A de Novidade não depende do Duplicar: quem a abre já foi liberado pela opção Vagas (`MuralVagasHost`).
//  · A vaga é uma FOTO tirada ao abrir (o quadro relê e a vaga some depois de criada): no passo 1, a vaga sumir da leitura (outra pessoa a usou ou excluiu) fecha o Dialog com um aviso; no passo 2 o "Card criado" fica.
//  · Clique duplo cria UM card só (`emVoo`); enquanto vai, Esc e clique fora não fecham.
//  · Card criado = o cache do Plan. Tecido DESSA coleção (`plan-tecido-modelos` e `plan-tecido-arvore`) é apagado (`limparCachePlanTecido`): senão "Ir para o Plan. Tecido" abre com a lista velha, não acha o card e perde o foco (Task 10a, I1).
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import { useMuralPermissoes } from "@/hooks/useMuralPermissoes";
import { useMuralVagasPlano } from "@/hooks/useMuralVagas";
import { useTenantModules } from "@/hooks/useTenantModules";
import { textoBomNaoGravadoNaCopia } from "@/lib/criacao-card-passos";
import { mensagemErro } from "@/lib/erro-mensagem";
import { limparCachePlanTecido } from "@/lib/mural/cache-plan-tecido";
import { diaMes } from "@/lib/mural/formatar";
import { AVISO_DUPLICAR_SEM_MURAL } from "@/lib/mural/permissoes";
import type { EntradaMural, MuralCard, MuralVaga } from "@/lib/mural/tipos";
import { basesDaRepeticao, filtrarBases, lugarDaVaga, vagaDoPlanoPadrao, type LugarDaVaga } from "@/lib/mural/vagas";

export type CriarCardDaVagaDialogProps = {
  /** A vaga clicada (a foto de quando abriu). */
  vaga: MuralVaga;
  /** O que alimentou o quadro (de hoje): nomes, tecidos e os cards que servem de base. */
  entrada: EntradaMural;
  /** A vaga ainda está na leitura de hoje? (Falso no passo 1 = outra pessoa a usou ou excluiu: o Dialog fecha.) */
  existe: boolean;
  onFechar: () => void;
};

/** Quantas opções do "Card base" a lista desenha (a busca estreita o resto). */
const MAX_BASES = 100;

const AVISO_BOM_EDITA = "A nova versão foi criada, mas os tecidos NÃO foram para a Ficha (BOM). Abra a nova versão e salve de novo para gravá-los.";
const AVISO_BOM_NAO_EDITA = "A nova versão foi criada, mas os tecidos NÃO foram para a Ficha (BOM). Peça a quem edita o Desenvolvimento para salvar a nova versão.";

function LugarDaVagaLinhas({ lugar, vaga }: { lugar: LugarDaVaga; vaga: MuralVaga }) {
  const data = diaMes(lugar.data);
  const nome = vaga.nomeProvisorio?.trim() || null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt className="text-muted-foreground">Coleção</dt><dd>{lugar.colecaoNome}</dd>
      <dt className="text-muted-foreground">Subcoleção</dt><dd>{lugar.subcolecaoNome}</dd>
      <dt className="text-muted-foreground">Lançamento</dt><dd>{lugar.lancamentoTitulo}{data ? ` (${data})` : ""}</dd>
      <dt className="text-muted-foreground">Grupo</dt><dd>{lugar.grupoNome}</dd>
      <dt className="text-muted-foreground">Tecido 1</dt><dd>{lugar.tecidoNome}</dd>
      {nome && (<><dt className="text-muted-foreground">Nome provisório</dt><dd className="break-words">{nome}</dd></>)}
    </dl>
  );
}

function OpcaoDeBase({ card, escolhido, onEscolher }: { card: MuralCard; escolhido: boolean; onEscolher: (id: string) => void }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={escolhido}
      data-mural-base={card.id}
      onClick={() => onEscolher(card.id)}
      className="flex w-full items-baseline gap-2 rounded px-2 py-1 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-selected:bg-accent aria-selected:text-accent-foreground"
    >
      <span className="shrink-0 rounded-sm bg-warning px-1 text-[11px] font-bold text-warning-foreground">{card.ref ?? "sem REF"}</span>
      <span className="min-w-0 flex-1 truncate" title={card.nome}>{card.nome}</span>
      <span className="shrink-0 text-[11px] text-muted-foreground">v{card.versao} · {card.subcolecao ?? "Sem subcoleção"}</span>
    </button>
  );
}

function Conteudo({ vaga, entrada, existe, onFechar }: CriarCardDaVagaDialogProps) {
  const repeticao = vaga.grupo === "repeticao";
  const { virarCard, repetir } = useMuralAcoes();
  const { isModuleEnabled } = useTenantModules();
  const { canView, canEdit } = useAuth();
  const { duplicar: podeDuplicar, aviso: { duplicar: avisoDuplicar } } = useMuralPermissoes();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const otb = isModuleEnabled("otb");
  const usaPlano = !repeticao && otb && canEdit("criacao_plan_tecido");
  const podeIrAoPlano = otb && canView("criacao_plan_tecido");
  const plano = useMuralVagasPlano(vaga.colecaoId, vaga.artigoId, usaPlano);

  const [etapa, setEtapa] = useState<"pergunta" | "criado">("pergunta");
  const [cardId, setCardId] = useState<string | null>(null);
  /** Escolha da pessoa na lista do plano: `undefined` = ainda não mexeu (vale o padrão); `null` = "criar sem usar vaga do plano". */
  const [slot, setSlot] = useState<string | null | undefined>(undefined);
  const [base, setBase] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  /** Repetição: o card JÁ nasceu mas a vaga não concluiu; o botão só refaz a conclusão. */
  const [jaCriado, setJaCriado] = useState<{ id: string; bomFalhou: boolean; bomCampos: string[] | null } | null>(null);
  const emVoo = useRef(false);
  const criouRef = useRef(false);
  const botaoFicar = useRef<HTMLButtonElement>(null);
  const ocupado = virarCard.isPending || repetir.isPending;
  const lugar = lugarDaVaga(vaga, entrada);

  // passo 1: a vaga sumiu da leitura (outra pessoa a usou/excluiu) e nada está em andamento = fecha e avisa. Depois de criar (passo 2) o Dialog fica.
  useEffect(() => {
    if (existe || etapa !== "pergunta" || ocupado || criouRef.current || jaCriado) return;
    toast.info("Esta vaga já foi usada ou excluída por outra pessoa. O Mural foi atualizado.");
    onFechar();
  }, [existe, etapa, ocupado, jaCriado, onFechar]);

  // passo 2: o foco vai para "Ficar no Mural" (o Enter não navega)
  useEffect(() => { if (etapa === "criado") botaoFicar.current?.focus(); }, [etapa]);

  // ── vaga do Plan. Tecido (Novidade) ──
  const lista = plano.lista;
  const aguardaPlano = usaPlano && !plano.erro && (lista === null || plano.carregando);
  const listaPronta = usaPlano && !plano.erro && lista !== null && !plano.carregando;
  const slotEscolhido: string | null = !listaPronta || lista === null ? null
    : slot !== undefined && (slot === null || lista.some((s) => s.slot_id === slot)) ? slot
    : vagaDoPlanoPadrao(lista);

  // ── Card base (Repetição) ──
  const bases = useMemo(() => (repeticao ? basesDaRepeticao(entrada.cards, vaga) : { mesmoTecido: [], outros: [] }), [repeticao, entrada.cards, vaga]);
  const mesmo = useMemo(() => filtrarBases(bases.mesmoTecido, busca), [bases.mesmoTecido, busca]);
  const outros = useMemo(() => filtrarBases(bases.outros, busca), [bases.outros, busca]);
  const baseCard = useMemo(() => (base ? [...bases.mesmoTecido, ...bases.outros].find((c) => c.id === base) ?? null : null), [base, bases]);
  const nomeTecidoDaBase = baseCard?.artigoTecido1 ? (Object.prototype.hasOwnProperty.call(entrada.artigos, baseCard.artigoTecido1) ? (entrada.artigos[baseCard.artigoTecido1] ?? "").trim() || "Tecido sem nome" : "Tecido sem nome") : null;
  const tecidoDiferente = !!baseCard && baseCard.artigoTecido1 !== vaga.artigoId;
  const excedeu = mesmo.length + outros.length > MAX_BASES;
  const mesmoVisivel = mesmo.slice(0, MAX_BASES);
  const outrosVisiveis = outros.slice(0, Math.max(0, MAX_BASES - mesmoVisivel.length));

  async function criarNovidade() {
    if (ocupado || emVoo.current || aguardaPlano) return;
    emVoo.current = true;
    try {
      const id = await virarCard.mutateAsync({ vagaId: vaga.id, slotPlanoId: slotEscolhido });
      criouRef.current = true;
      limparCachePlanTecido(qc, vaga.colecaoId);
      setCardId(id);
      setEtapa("criado");
    } catch (e: any) {
      toast.error(mensagemErro(e, "Não foi possível criar o card."));
      // a vaga do plano que já não está livre: a lista é relida (a ação invalida `mural-vagas-plano`) e a escolha volta ao padrão
      if (typeof e?.message === "string" && e.message.includes("mural_plano_vaga_indisponivel")) setSlot(undefined);
    } finally {
      emVoo.current = false;
    }
  }

  async function criarRepeticao() {
    if (!podeDuplicar || ocupado || emVoo.current) return;   // sem o Duplicar nada é gravado (nem o card, nem a vaga)
    const baseId = jaCriado ? base : baseCard?.id ?? null;
    if (!baseId) return;
    emVoo.current = true;
    try {
      const r = await repetir.mutateAsync({ vaga, baseId, dataLancamento: lugar.data, modeloCriadoId: jaCriado?.id ?? null, bomFalhou: jaCriado?.bomFalhou, bomCampos: jaCriado?.bomCampos ?? null });
      criouRef.current = true;
      limparCachePlanTecido(qc, vaga.colecaoId);
      // Task 9, B2: se a falha do BOM foi a recusa por obrigatório da porta de criação, o aviso LISTA os campos que faltam
      if (r.bomFalhou) toast.error(r.bomCampos ? textoBomNaoGravadoNaCopia(r.bomCampos, canEdit("criacao_desenvolvimento")) : canEdit("criacao_desenvolvimento") ? AVISO_BOM_EDITA : AVISO_BOM_NAO_EDITA);
      if (r.avisoNcm) toast.warning(r.avisoNcm);
      setCardId(r.cardId);
      setEtapa("criado");
    } catch (e: any) {
      const criado = typeof e?.cardCriadoId === "string" ? e.cardCriadoId : null;
      if (criado) {
        // o card JÁ existe (a ficha foi gravada ou não): só a vaga não concluiu. Dizer isto com todas as letras, e o botão só conclui.
        limparCachePlanTecido(qc, vaga.colecaoId);
        setJaCriado({ id: criado, bomFalhou: !!e.bomFalhou, bomCampos: Array.isArray(e.bomCampos) ? e.bomCampos : null });
        toast.error(`O card foi criado, mas a vaga não foi concluída. ${mensagemErro(e, "Não foi possível concluir a vaga.")} Use “Concluir a vaga” para tentar de novo (não crie outro card).`);
      } else {
        toast.error(mensagemErro(e, "Não foi possível criar a repetição."));
      }
    } finally {
      emVoo.current = false;
    }
  }

  function irParaOPlano() {
    if (!cardId) return;
    navigate({ to: "/criacao/plan-tecido", search: { colecao: vaga.colecaoId, focoModelo: cardId } });
    onFechar();
  }

  return (
    // enquanto o card vai, Esc e clique fora não fecham (o pedido já está a caminho)
    <Dialog open onOpenChange={(aberto) => { if (!aberto && !ocupado) onFechar(); }}>
      <DialogContent data-mural-vaga-dialog>
        {etapa === "criado" ? (
          <>
            <DialogHeader>
              <DialogTitle>{repeticao ? "Repetição criada" : "Card criado"}</DialogTitle>
              <DialogDescription>
                {repeticao ? "A repetição já está no lugar da vaga" : "O card novo já está no lugar da vaga"}, em {lugar.subcolecaoNome} · {lugar.lancamentoTitulo}.
                {podeIrAoPlano ? " Deseja ir para o Plan. Tecido agora para completar o card (tecido, cores e metragem)?" : ""}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button ref={botaoFicar} type="button" variant="outline" onClick={onFechar}>Ficar no Mural</Button>
              {podeIrAoPlano && <Button type="button" onClick={irParaOPlano}>Ir para o Plan. Tecido</Button>}
            </DialogFooter>
          </>
        ) : repeticao ? (
          <>
            <DialogHeader>
              <DialogTitle>Deseja criar esta repetição?</DialogTitle>
              <DialogDescription>A repetição é uma cópia de um card que já existe (o card base), no lugar desta vaga.</DialogDescription>
            </DialogHeader>
            <LugarDaVagaLinhas lugar={lugar} vaga={vaga} />
            {jaCriado ? (
              <p role="status" className="rounded border bg-muted/50 px-2 py-1.5 text-sm">O card da repetição já foi criado. Falta só concluir a vaga.</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="mural-vaga-busca-base">Card base</Label>
                <Input id="mural-vaga-busca-base" type="search" aria-label="Buscar card base" placeholder="Buscar por nome, REF ou subcoleção" value={busca} onChange={(e) => setBusca(e.target.value)} disabled={ocupado} />
                <div role="listbox" aria-label="Card base" className="flex max-h-48 flex-col gap-0.5 overflow-y-auto rounded border p-1">
                  {mesmoVisivel.length > 0 && (
                    <div role="group" aria-label={`Mesmo tecido (${lugar.tecidoNome})`} className="flex flex-col gap-0.5">
                      <p className="px-2 text-[11px] font-medium text-muted-foreground">Mesmo tecido: {lugar.tecidoNome}</p>
                      {mesmoVisivel.map((c) => <OpcaoDeBase key={c.id} card={c} escolhido={base === c.id} onEscolher={setBase} />)}
                    </div>
                  )}
                  {outrosVisiveis.length > 0 && (
                    <div role="group" aria-label="Outros tecidos" className="flex flex-col gap-0.5">
                      <p className="px-2 text-[11px] font-medium text-muted-foreground">Outros tecidos</p>
                      {outrosVisiveis.map((c) => <OpcaoDeBase key={c.id} card={c} escolhido={base === c.id} onEscolher={setBase} />)}
                    </div>
                  )}
                  {mesmo.length + outros.length === 0 && (
                    <p className="px-2 py-1 text-sm text-muted-foreground">{bases.mesmoTecido.length + bases.outros.length === 0 ? "Não há card que sirva de base nas coleções do quadro." : "Nenhum card encontrado."}</p>
                  )}
                </div>
                {excedeu && <p className="text-[11px] text-muted-foreground">Mostrando os {MAX_BASES} primeiros. Use a busca para achar o card.</p>}
                {tecidoDiferente && (
                  <p role="alert" className="rounded border border-warning bg-warning/10 px-2 py-1.5 text-sm">
                    {nomeTecidoDaBase
                      ? `Este card usa outro tecido (${nomeTecidoDaBase}). A repetição vai para a fila desse tecido, não para a fila ${lugar.tecidoNome} desta vaga.`
                      : `Este card não tem Tecido 1. A repetição vai para a fila “Sem tecido”, não para a fila ${lugar.tecidoNome} desta vaga.`}
                  </p>
                )}
              </div>
            )}
            {!podeDuplicar && (
              <p id="mural-vaga-sem-duplicar" role="status" data-mural-sem-duplicar className="rounded border border-warning bg-warning/10 px-2 py-1.5 text-sm">{avisoDuplicar ?? AVISO_DUPLICAR_SEM_MURAL}</p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onFechar} disabled={ocupado}>Cancelar</Button>
              {jaCriado ? (
                <Button type="button" className="ml-auto" onClick={() => void criarRepeticao()} disabled={ocupado || !podeDuplicar} aria-busy={ocupado} aria-describedby={podeDuplicar ? undefined : "mural-vaga-sem-duplicar"}>Concluir a vaga</Button>
              ) : (
                <Button type="button" className="ml-auto" onClick={() => void criarRepeticao()} disabled={ocupado || !podeDuplicar || !baseCard} aria-busy={ocupado} aria-describedby={podeDuplicar ? undefined : "mural-vaga-sem-duplicar"}>Sim, criar a repetição</Button>
              )}
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Deseja criar este card?</DialogTitle>
              <DialogDescription>O card nasce com o que a vaga já tem:</DialogDescription>
            </DialogHeader>
            <LugarDaVagaLinhas lugar={lugar} vaga={vaga} />
            {usaPlano && (
              <div className="flex flex-col gap-1.5 text-sm">
                {aguardaPlano && <p role="status" className="text-muted-foreground">Verificando as vagas do Plan. Tecido…</p>}
                {plano.erro && (
                  <p role="alert" className="flex flex-wrap items-baseline gap-x-2 text-destructive">
                    Não foi possível ver as vagas do Plan. Tecido. Você ainda pode criar o card sem usar vaga do plano.
                    <Button type="button" variant="outline" size="sm" onClick={plano.tentarDeNovo}>Tentar de novo</Button>
                  </p>
                )}
                {listaPronta && lista !== null && lista.length > 0 && (
                  <div role="radiogroup" aria-label="Vaga do Plan. Tecido" className="flex flex-col gap-1">
                    <p className="font-medium">O Plan. Tecido tem {lista.length === 1 ? "uma vaga livre" : `${lista.length} vagas livres`} para este tecido. O card pode ocupar:</p>
                    {lista.map((s) => (
                      <label key={s.slot_id} className="flex items-baseline gap-2">
                        <input type="radio" name="mural-vaga-plano" value={s.slot_id} checked={slotEscolhido === s.slot_id} onChange={() => setSlot(s.slot_id)} disabled={ocupado} />
                        <span>{s.nome || `Vaga ${s.posicao ?? ""}`.trim()}{s.subcolecao_nome ? ` · ${s.subcolecao_nome}` : ""}</span>
                      </label>
                    ))}
                    <label className="flex items-baseline gap-2">
                      <input type="radio" name="mural-vaga-plano" value="" checked={slotEscolhido === null} onChange={() => setSlot(null)} disabled={ocupado} />
                      <span>Criar sem usar vaga do plano</span>
                    </label>
                  </div>
                )}
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onFechar} disabled={ocupado}>Cancelar</Button>
              <Button type="button" className="ml-auto" onClick={() => void criarNovidade()} disabled={ocupado || aguardaPlano} aria-busy={ocupado}>Sim, criar o card</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** `key` = a vaga: cada abertura recomeça a pergunta (a escolha de uma não vaza para a outra). */
export function CriarCardDaVagaDialog(props: CriarCardDaVagaDialogProps) {
  return <Conteudo key={props.vaga.id} {...props} />;
}
