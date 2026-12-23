// Mural — a JANELA de aparência de UMA faixa ou de UM painel (Task 12C; desenho § 5.9; D35–D45): cor do fundo, cor do título, fonte e tamanho do título. Abre pelo pincel ao lado do título e fica FORA da janela com zoom do quadro (`MuralQuadro` a monta).
//  · NÃO É MODAL (D39): sem película, o quadro por trás segue à mão (arrastar, zoom, tela cheia) e clicar fora NÃO fecha; ela fica presa à direita (embaixo, no celular). Só Voltar, o ×, o Esc e o Salvar a fecham.
//  · PRÉVIA AO VIVO (D44): cada escolha vai ao quadro na hora por `onPrevia` (o `<style>` do quadro troca de texto; nenhuma peça se redesenha). NADA grava antes do Salvar (D23). Fechar sem salvar tira a prévia (o `MuralQuadro` a limpa).
//  · CORES EM PAR (D35): `escolherCor` (escolher uma põe a outra no par certo; "Padrão" zera as duas). Fonte Outfit e tamanho M são o padrão: a tela grava NULO, nunca a chave (assim "o rascunho é o padrão" é o que a pessoa vê marcado).
//  · CONTRASTE (D42): só AVISA (nunca impede de salvar), com o limiar certo para o tamanho e o peso da letra (`contrasteBaixo`).
//  · SALVAR: `salvarAparencia` (os 4 campos nulos = "Voltar ao padrão" gravado, que apaga a linha). Manda o `rev` da aparência que a tela tem AGORA (lido da linha atual, nunca o de quando a janela abriu) e ESPERA a releitura do quadro antes de fechar.
//    Conflito de versão (P0409): a janela fica aberta com o rascunho e a prévia, avisa, e o próximo Salvar já usa o `rev` novo. Voltar, o ×, o Esc com mudança perguntam "Descartar alterações?" (`useUnsavedGuard`).
//  · Com a janela aberta e SEM mudança, uma aparência nova vinda do servidor (outra pessoa salvou) refaz o rascunho; COM mudança o rascunho fica (o conflito aparece no Salvar).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Check } from "lucide-react";
import { toast } from "sonner";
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
};

/** A janela presa à direita em tela larga e embaixo no celular (até 60% da altura); estreita, sem a película do modal. Sobrepõe o centro do `DialogContent` do projeto (que não se altera). */
const POSICAO = "left-auto right-4 top-auto bottom-4 translate-x-0 translate-y-0 max-w-sm max-h-[60dvh] sm:top-4 sm:bottom-auto sm:max-h-[calc(100dvh-2rem)]";

const TAMANHOS: ReadonlyArray<{ chave: TamanhoTitulo; rotulo: string }> = [
  { chave: "P", rotulo: "Pequeno" }, { chave: "M", rotulo: "Médio" }, { chave: "G", rotulo: "Grande" }, { chave: "GG", rotulo: "Muito grande" },
];

/** Um número para o aviso de contraste: 1 casa decimal, em português, SEM arredondar para cima (4,478 é "4,4", nunca "4,5": o aviso não pode dizer "4,5 de 4,5"). */
const umaCasa = (n: number): string => (Math.floor(n * 10 + 1e-9) / 10).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** O estado da janela: o rascunho, a base (a aparência gravada que o rascunho tinha por base) e a chave dela (para saber quando o servidor trouxe outra). */
type Montagem = { chave: string; base: ValoresAparencia; rascunho: ValoresAparencia };
const chaveDaBase = (rev: number, v: ValoresAparencia): string => JSON.stringify([rev, v.corFundo, v.corTitulo, v.fonteTitulo, v.tamanhoTitulo]);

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

export function MuralAparenciaDialog({ alvo, colecaoId, subcolecaoId, titulo, salva, onPrevia, onFechar }: MuralAparenciaDialogProps) {
  const { salvarAparencia } = useMuralAcoes();
  const salvando = salvarAparencia.isPending;
  const emVoo = useRef(false);

  // a aparência gravada de AGORA (a leitura do quadro) e uma chave dela: a leitura devolve objetos novos sem que nada tenha mudado
  const servidor = useMemo(() => {
    const base = valoresDaAparencia(salva);
    return { base, chave: chaveDaBase(salva?.rev ?? 0, base) };
  }, [salva]);
  const [m, setM] = useState<Montagem>(() => ({ chave: servidor.chave, base: servidor.base, rascunho: servidor.base }));
  const dirty = aparenciaMudou(m.base, m.rascunho);

  // o servidor trouxe outra aparência com a janela aberta: SEM mudança no rascunho ele é refeito; COM mudança fica (o Salvar usa o `rev` de agora e o servidor decide)
  useEffect(() => {
    setM((a) => (a.chave === servidor.chave ? a : { chave: servidor.chave, base: servidor.base, rascunho: aparenciaMudou(a.base, a.rascunho) ? a.rascunho : servidor.base }));
  }, [servidor]);

  // a prévia no quadro: o rascunho enquanto difere do gravado (inclui o "Voltar ao padrão" ainda não salvo); igual ao gravado = nenhuma prévia
  useEffect(() => { onPrevia(dirty ? m.rascunho : null); }, [dirty, m.rascunho, onPrevia]);

  // o `rev` de AGORA, para quem roda depois de um `await` (o Salvar): o desenho em que ele começou já ficou para trás
  const salvaRef = useRef(salva);
  salvaRef.current = salva;
  const { requestClose, confirm } = useUnsavedGuard({ dirty, onClose: onFechar });

  const mudar = useCallback((f: (v: ValoresAparencia) => ValoresAparencia) => setM((a) => ({ ...a, rascunho: f(a.rascunho) })), []);
  const escolherFundo = useCallback((hex: string | null) => mudar((v) => escolherCor(v, "corFundo", hex)), [mudar]);
  const escolherTitulo = useCallback((hex: string | null) => mudar((v) => escolherCor(v, "corTitulo", hex)), [mudar]);

  async function salvar() {
    if (salvando || emVoo.current || !dirty) return;
    emVoo.current = true;
    try {
      await salvarAparencia.mutateAsync({ alvo, colecaoId, subcolecaoId, valores: m.rascunho, revBase: salvaRef.current?.rev ?? 0 });
      toast.success(aparenciaVazia(m.rascunho) ? "Aparência voltou ao padrão." : "Aparência salva.");
      onFechar();
    } catch (e) {
      // o conflito (P0409) e os outros erros: a janela, o rascunho e a prévia ficam; o texto de cada um vem de `mensagemErro`
      toast.error(mensagemErro(e, "Não foi possível salvar a aparência."), { id: "mural-aparencia-erro" });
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
        onEscapeKeyDown={(e) => { e.preventDefault(); if (!salvando) requestClose(); }}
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
            <div role="status" className="flex items-start gap-2 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-xs">
              <AlertTriangle size={16} aria-hidden="true" className="mt-px shrink-0" />
              <p>O título pode ficar difícil de ler sobre este fundo (contraste {umaCasa(baixo.razao)}:1; o recomendado é {umaCasa(baixo.limiar)}:1).</p>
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
