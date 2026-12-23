// Mural — a JANELA de aparência de UMA faixa ou de UM painel (Task 12C; desenho § 5.9; D35–D44): cor do fundo, cor do título, fonte e tamanho do título. Abre pelo pincel ao lado do título e fica FORA da janela com zoom do quadro (`MuralQuadro` a monta).
//  · NÃO É MODAL (D39): sem película, o quadro por trás segue à mão (arrastar, zoom, tela cheia) e clicar fora NÃO fecha; ela fica presa à direita (embaixo, no celular). Só Voltar, o ×, o Esc e o Salvar a fecham.
//  · PRÉVIA AO VIVO (D44): cada escolha vai ao quadro na hora por `onPrevia` (o `<style>` do quadro troca de texto; nenhuma peça se redesenha). NADA grava antes do Salvar (D23). Fechar sem salvar tira a prévia (o `MuralQuadro` a limpa).
//  · CORES EM PAR (D35): `escolherCor` (escolher uma põe a outra no par certo; "Padrão" zera as duas). Fonte Outfit e tamanho M são o padrão: a tela grava NULO, nunca a chave (assim "o rascunho é o padrão" é o que a pessoa vê marcado).
//  · CONTRASTE (D42): só AVISA (nunca impede de salvar), com o limiar certo para o tamanho e o peso da letra (`contrasteBaixo`).
//  · SALVAR: `salvarAparencia` (os 4 campos nulos = "Voltar ao padrão" gravado, que apaga a linha) e ESPERA a releitura do quadro antes de fechar. Manda o `rev` da base em que o RASCUNHO COMEÇOU (`Montagem.rev`), nunca o de agora: se outra pessoa salvou
//    o mesmo alvo no meio, o servidor recusa (P0409) e ninguém apaga a gravação de ninguém sem aviso (Debugger C-033). Conflito: a janela fica aberta com o rascunho e a prévia, avisa (`mensagemErro`), e só ENTÃO o `rev` avança para o do servidor
//    (`aceitaNova`): o Salvar seguinte grava por cima, de propósito. O rascunho que volta a ser igual ao gravado adota o `rev` de agora (nada a avisar). Sem mesclar campo a campo: quem salva de novo grava o rascunho inteiro.
//    Voltar, o ×, o Esc com mudança perguntam "Descartar alterações?" (`useUnsavedGuard`; `blockNav` pega o menu, as abas e o Voltar do navegador, e `onSuja` leva o aviso à página, que guarda o filtro de coleção, que também remonta o quadro).
//  · Com a janela aberta e SEM mudança, uma aparência nova vinda do servidor (outra pessoa salvou) refaz o rascunho; COM mudança o rascunho fica (o conflito aparece no Salvar).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useMuralAcoes } from "@/hooks/useMuralAcoes";
import {
  APARENCIA_PADRAO, FONTES_TITULO, aparenciaMudou, aparenciaVazia, contrasteBaixo, escolherCor, normalizarCor, tintaPara, valoresDaAparencia,
} from "@/lib/mural/aparencia";
import { PALETA_FUNDO, PALETA_TITULO, type CorDaPaleta } from "@/lib/mural/aparencia-paleta";
import type { AlvoAparencia, FonteTitulo, MuralAparencia, TamanhoTitulo, ValoresAparencia } from "@/lib/mural/tipos";
import { mensagemErro } from "@/lib/erro-mensagem";
import { cn } from "@/lib/utils";

export type MuralAparenciaDialogProps = {
  alvo: AlvoAparencia;
  colecaoId: string;
  /** Nulo = a faixa, ou o painel "Sem subcoleção". */
  subcolecaoId: string | null;
  /** O nome que o título da janela diz ("Aparência — <titulo>"). */
  titulo: string;
  /** A aparência gravada do alvo, de agora (a leitura do quadro); `null` = sem linha ainda. */
  salva: MuralAparencia | null;
  /** A prévia: os valores do rascunho enquanto há mudança não salva; `null` = nenhuma (vale a gravada). */
  onPrevia: (valores: ValoresAparencia | null) => void;
  onFechar: () => void;
  /**
   * Avisa a página quando o rascunho passa a ter (ou deixa de ter) mudança não salva. Trocar o FILTRO de coleção remonta o quadro e leva esta janela junto, sem passar por aqui: quem chama guarda o filtro enquanto for `true`. Ao
   * desmontar, avisa `false`.
   */
  onSuja?: (suja: boolean) => void;
};

/** A janela presa à direita em tela larga e embaixo no celular (até 60% da altura); estreita, sem a película do modal. Sobrepõe o centro do `DialogContent` do projeto (que não se altera). */
const POSICAO = "left-auto right-4 top-auto bottom-4 translate-x-0 translate-y-0 max-w-sm max-h-[60dvh] sm:top-4 sm:bottom-auto sm:max-h-[calc(100dvh-2rem)]";

const TAMANHOS: ReadonlyArray<{ chave: TamanhoTitulo; rotulo: string }> = [
  { chave: "P", rotulo: "Pequeno" }, { chave: "M", rotulo: "Médio" }, { chave: "G", rotulo: "Grande" }, { chave: "GG", rotulo: "Muito grande" },
];

/** Um número para o aviso de contraste: 1 casa decimal, em português, SEM arredondar para cima (4,478 é "4,4", nunca "4,5": o aviso não pode dizer "4,5 de 4,5"). */
const umaCasa = (n: number): string => (Math.floor(n * 10 + 1e-9) / 10).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * O estado da janela: o rascunho; a base (a aparência gravada que o servidor tem, ou tinha da última vez que a janela soube) e a versão dela (`baseRev`); a chave da base (para saber quando o servidor trouxe outra); e o `rev` DO RASCUNHO, a versão
 * em que ele começou, que é o que o Salvar manda (0 = o alvo não tinha linha). `rev` só avança com o rascunho limpo (então é igual a `baseRev`) ou depois do aviso de conflito (`aceitaNova`: o próximo `rev` do servidor que a janela vir vale).
 */
type Montagem = { chave: string; base: ValoresAparencia; baseRev: number; rev: number; rascunho: ValoresAparencia; aceitaNova: boolean };
type Servidor = { base: ValoresAparencia; rev: number; chave: string };
const chaveDaBase = (rev: number, v: ValoresAparencia): string => JSON.stringify([rev, v.corFundo, v.corTitulo, v.fonteTitulo, v.tamanhoTitulo]);
const montagemDe = (s: Servidor): Montagem => ({ chave: s.chave, base: s.base, baseRev: s.rev, rev: s.rev, rascunho: s.base, aceitaNova: false });

/** Junta o que o servidor tem agora com a montagem da janela (pura; devolve a MESMA montagem quando nada muda). Sem mudança no rascunho, tudo é refeito; com mudança, o rascunho e o `rev` dele ficam (o Salvar será recusado, de propósito). */
function reconciliar(a: Montagem, s: Servidor): Montagem {
  const mudouServidor = a.chave !== s.chave;
  if (!aparenciaMudou(a.base, a.rascunho)) return mudouServidor || a.aceitaNova ? montagemDe(s) : a;
  let r: Montagem = mudouServidor ? { ...a, chave: s.chave, base: s.base, baseRev: s.rev } : a;
  // o servidor passou a ter exatamente o que o rascunho tem: nada mais a decidir
  if (!aparenciaMudou(r.base, r.rascunho)) return { ...r, rev: r.baseRev, aceitaNova: false };
  // o aviso de conflito já foi mostrado e a janela já viu a versão nova: o próximo Salvar vale
  if (r.aceitaNova && s.rev !== r.rev) r = { ...r, rev: s.rev, aceitaNova: false };
  return r;
}

/** Um grupo de cor: "Padrão", as cores da paleta (bolinhas) e "Outra cor" (o seletor do navegador e o campo `#rrggbb`). */
function CampoDeCor({ rotulo, paleta, valor, seletorNeutro, onEscolher }: {
  rotulo: "Cor de fundo" | "Cor do título"; paleta: readonly CorDaPaleta[]; valor: string | null; seletorNeutro: string; onEscolher: (hex: string | null) => void;
}) {
  // o que a pessoa está DIGITANDO no campo de texto (nulo = o campo mostra a cor do rascunho); texto que não é cor não entra no rascunho e fica à vista com o aviso
  const [texto, setTexto] = useState<string | null>(null);
  const invalido = texto !== null && texto.trim() !== "" && normalizarCor(texto) === null;
  // a cor mudou por outro caminho (bolinha, "Padrão", o par da outra cor): o campo volta a mostrar a do rascunho
  useEffect(() => { setTexto((antes) => (antes !== null && normalizarCor(antes) === valor ? antes : null)); }, [valor]);
  return (
    <div role="group" aria-label={rotulo} className="space-y-2">
      <p className="text-sm font-medium">{rotulo}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button type="button" variant="outline" size="sm" aria-pressed={valor === null} onClick={() => onEscolher(null)} className={cn("h-7 px-2 text-xs", valor === null && "border-primary bg-accent text-accent-foreground")}>Padrão</Button>
        {paleta.map((c) => {
          const marcada = valor === c.hex;
          return (
            <button
              key={c.chave}
              type="button"
              aria-pressed={marcada}
              aria-label={c.nome}
              title={c.nome}
              onClick={() => onEscolher(c.hex)}
              style={{ backgroundColor: c.hex, color: tintaPara(c.hex) }}
              className={cn(
                "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 any-pointer-coarse:size-9",
                marcada && "ring-2 ring-primary ring-offset-2",
              )}
            >
              {marcada && <Check size={14} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Outra cor
          <input
            type="color"
            aria-label={`${rotulo}: outra cor`}
            value={valor ?? seletorNeutro}
            onChange={(e) => onEscolher(e.target.value)}
            className="h-7 w-9 cursor-pointer rounded border border-input bg-transparent p-0.5"
          />
        </label>
        <input
          type="text"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          maxLength={9}
          aria-label={`${rotulo}: código da cor`}
          aria-invalid={invalido}
          placeholder="#rrggbb"
          value={texto ?? valor ?? ""}
          onChange={(e) => {
            setTexto(e.target.value);
            const cor = normalizarCor(e.target.value);
            if (cor !== null) onEscolher(cor);
          }}
          onBlur={() => setTexto(null)}
          className={cn("h-7 w-24 rounded-md border border-input bg-background px-2 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", invalido && "border-destructive")}
        />
      </div>
      {invalido && <p className="text-xs text-destructive">Use o formato #rrggbb</p>}
    </div>
  );
}

/** Um grupo de opções de marcar uma só (`role="radiogroup"`): as setas mudam a opção, como no padrão do teclado. */
function Opcoes<T extends string>({ rotulo, itens, marcada, onEscolher }: {
  rotulo: string; itens: ReadonlyArray<{ chave: T; texto: string; nome?: string; fonte?: string }>; marcada: T; onEscolher: (chave: T) => void;
}) {
  const grupo = useRef<HTMLDivElement>(null);
  function aoTeclar(e: React.KeyboardEvent<HTMLDivElement>) {
    const passo = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (passo === 0) return;
    e.preventDefault();
    const i = itens.findIndex((x) => x.chave === marcada);
    const proximo = itens[(i + passo + itens.length) % itens.length];
    onEscolher(proximo.chave);
    requestAnimationFrame(() => grupo.current?.querySelector<HTMLElement>(`[data-opcao="${proximo.chave}"]`)?.focus());
  }
  return (
    <div role="radiogroup" aria-label={rotulo} ref={grupo} onKeyDown={aoTeclar} className="flex flex-wrap gap-1.5">
      {itens.map((o) => {
        const ativa = o.chave === marcada;
        return (
          <button
            key={o.chave}
            type="button"
            role="radio"
            aria-checked={ativa}
            aria-label={o.nome}
            data-opcao={o.chave}
            tabIndex={ativa ? 0 : -1}
            onClick={() => onEscolher(o.chave)}
            style={o.fonte ? { fontFamily: o.fonte } : undefined}
            className={cn(
              "inline-flex min-h-8 cursor-pointer items-center rounded-md border border-input bg-background px-2.5 text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring any-pointer-coarse:min-h-11",
              ativa && "border-primary bg-accent text-accent-foreground",
            )}
          >
            {o.texto}
          </button>
        );
      })}
    </div>
  );
}

export function MuralAparenciaDialog({ alvo, colecaoId, subcolecaoId, titulo, salva, onPrevia, onFechar, onSuja }: MuralAparenciaDialogProps) {
  const { salvarAparencia } = useMuralAcoes();
  const salvando = salvarAparencia.isPending;
  const emVoo = useRef(false);

  // a aparência gravada de AGORA (a leitura do quadro) e uma chave dela: a leitura devolve objetos novos sem que nada tenha mudado
  const servidor = useMemo<Servidor>(() => {
    const base = valoresDaAparencia(salva);
    const rev = salva?.rev ?? 0;
    return { base, rev, chave: chaveDaBase(rev, base) };
  }, [salva]);
  const [m, setM] = useState<Montagem>(() => montagemDe(servidor));
  const dirty = aparenciaMudou(m.base, m.rascunho);

  // o servidor trouxe outra aparência com a janela aberta (ou o aviso de conflito acabou de sair): SEM mudança no rascunho ele é refeito; COM mudança fica, com o `rev` de quando começou (o Salvar é recusado e a pessoa decide)
  useEffect(() => { setM((a) => reconciliar(a, servidor)); }, [servidor, m.aceitaNova]);

  // a prévia no quadro: o rascunho enquanto difere do gravado (inclui o "Voltar ao padrão" ainda não salvo); igual ao gravado = nenhuma prévia
  useEffect(() => { onPrevia(dirty ? m.rascunho : null); }, [dirty, m.rascunho, onPrevia]);

  // a página guarda o FILTRO de coleção enquanto há mudança (trocar o filtro remonta o quadro, e esta janela some sem passar pelo guarda daqui); ao sair, a página volta a "sem mudança"
  useEffect(() => { onSuja?.(dirty); }, [dirty, onSuja]);
  useEffect(() => () => onSuja?.(false), [onSuja]);
  // `blockNav`: a janela NÃO é modal, então o menu, as abas (Quadro/Aprovações), o Voltar do navegador e "Abrir no Planejamento" seguem à mão com o rascunho aberto: todos passam por "Descartar alterações?"
  const { requestClose, confirm } = useUnsavedGuard({ dirty, onClose: onFechar, blockNav: true });

  // voltar ao que estava gravado (rascunho limpo) adota o `rev` de agora e esquece um conflito que esperava aviso
  const mudar = useCallback((f: (v: ValoresAparencia) => ValoresAparencia) => setM((a) => {
    const rascunho = f(a.rascunho);
    return aparenciaMudou(a.base, rascunho) ? { ...a, rascunho } : { ...a, rascunho, rev: a.baseRev, aceitaNova: false };
  }), []);
  const escolherFundo = useCallback((hex: string | null) => mudar((v) => escolherCor(v, "corFundo", hex)), [mudar]);
  const escolherTitulo = useCallback((hex: string | null) => mudar((v) => escolherCor(v, "corTitulo", hex)), [mudar]);

  async function salvar() {
    if (salvando || emVoo.current || !dirty) return;
    emVoo.current = true;
    try {
      // o `rev` da base em que o rascunho COMEÇOU (nunca o de agora): outra pessoa que salvou no meio faz o servidor recusar
      await salvarAparencia.mutateAsync({ alvo, colecaoId, subcolecaoId, valores: m.rascunho, revBase: m.rev });
      toast.success(aparenciaVazia(m.rascunho) ? "Aparência voltou ao padrão." : "Aparência salva.");
      onFechar();
    } catch (e) {
      // o conflito (P0409) e os outros erros: a janela, o rascunho e a prévia ficam; o texto de cada um vem de `mensagemErro`
      toast.error(mensagemErro(e, "Não foi possível salvar a aparência."), { id: "mural-aparencia-erro" });
      // depois do aviso, a próxima versão do servidor que a janela vir vale para o Salvar seguinte (por cima, se a pessoa quiser); o efeito acima a adota quando a releitura já chegou
      if ((e as { code?: unknown } | null)?.code === "P0409") setM((a) => ({ ...a, aceitaNova: true }));
    } finally {
      emVoo.current = false;
    }
  }

  const baixo = contrasteBaixo(alvo, m.rascunho);
  const fontes = useMemo(() => FONTES_TITULO.map((f) => ({ chave: f.chave, texto: f.nome, fonte: f.familia })), []);
  const tamanhos = useMemo(() => TAMANHOS.map((t) => ({ chave: t.chave, texto: t.chave, nome: t.rotulo })), []);

  return (
    <Dialog open modal={false} onOpenChange={(aberto) => { if (!aberto && !salvando) requestClose(); }}>
      <DialogContent
        fixedFooter
        className={POSICAO}
        data-mural-aparencia-dialog
        // sem película e sem fechar por clique fora: o quadro por trás segue à mão (arrastar, zoom, tela cheia); o Esc passa pelo guarda de "Descartar alterações?"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          // o Esc que largou um gesto do quadro (peça, adesivo, alça: `useVistaQuadro` o marca com `preventDefault` na captura da janela) é do gesto: a janela e o rascunho ficam. Ler ANTES do nosso `preventDefault`
          if (e.defaultPrevented) return;
          e.preventDefault();
          if (!salvando) requestClose();
        }}
      >
        <DialogHeader>
          <div className="flex items-center gap-2 pr-8">
            <DialogTitle className="min-w-0 truncate">Aparência — {titulo}</DialogTitle>
            <UnsavedIndicator show={dirty} className="ml-auto shrink-0" />
          </div>
          <DialogDescription>Escolha as cores e a letra do título. O quadro mostra o resultado na hora, e nada é gravado até você salvar.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5 pr-1">
          <CampoDeCor rotulo="Cor de fundo" paleta={PALETA_FUNDO} valor={m.rascunho.corFundo} seletorNeutro={PALETA_FUNDO[0].hex} onEscolher={escolherFundo} />
          <CampoDeCor rotulo="Cor do título" paleta={PALETA_TITULO} valor={m.rascunho.corTitulo} seletorNeutro={PALETA_TITULO[0].hex} onEscolher={escolherTitulo} />
          {baixo && (
            <div role="status" className="flex flex-col items-start gap-1.5">
              <StatusBadge tone="warning">Contraste baixo</StatusBadge>
              <p className="text-xs">O título pode ficar difícil de ler sobre este fundo (contraste {umaCasa(baixo.razao)}:1; o recomendado é {umaCasa(baixo.limiar)}:1).</p>
            </div>
          )}
          <div className="space-y-2">
            <p className="text-sm font-medium">Fonte do título</p>
            <Opcoes<FonteTitulo> rotulo="Fonte do título" itens={fontes} marcada={m.rascunho.fonteTitulo ?? "outfit"} onEscolher={(f) => mudar((v) => ({ ...v, fonteTitulo: f === "outfit" ? null : f }))} />
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Tamanho do título</p>
            <Opcoes<TamanhoTitulo> rotulo="Tamanho do título" itens={tamanhos} marcada={m.rascunho.tamanhoTitulo ?? "M"} onEscolher={(t) => mudar((v) => ({ ...v, tamanhoTitulo: t === "M" ? null : t }))} />
          </div>
        </DialogBody>
        <UnsavedChangesGuard confirm={confirm} message="As cores e a letra escolhidas para este título não foram salvas." />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={requestClose} disabled={salvando}><ArrowLeft className="mr-1 h-4 w-4" />Voltar</Button>
          <Button type="button" variant="outline" onClick={() => mudar(() => APARENCIA_PADRAO)} disabled={salvando || aparenciaVazia(m.rascunho)}>Voltar ao padrão</Button>
          <Button type="button" className="ml-auto" onClick={() => void salvar()} disabled={salvando || !dirty} aria-busy={salvando}>{salvando ? "Salvando…" : "Salvar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
