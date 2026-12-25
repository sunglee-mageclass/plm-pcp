/**
 * CORVO (Fase 1, T4) — a janela "Precisa de ajuda?" (desenho §5.2/§5.3/§5.4; D4, D5, D9, D13).
 *
 * Tudo chega por PROPS (a T5 liga ao Sheet) e a janela NUNCA abre sozinha (só por `aberta`). Passos:
 *   1. `TEXTO_PERGUNTA` ("Precisa de ajuda?") + `Agora não` / `Sim`;
 *   2. a lista do que falta (blocos da `FalaCorvo`: ordem / Explosão / destino / lançar) — OU, quando o card tem 2+ destinos e nenhum foi
 *      escolhido (`fala.precisaEscolher`) ou a pessoa pediu "trocar destino", a pergunta "Para qual coluna você quer levar o card?".
 * A opção Silenciar (D13) fica no rodapé dos 2 passos; silenciado vira "Voltar a falar".
 *
 * DESTINOS SÃO DADOS, NÃO PREMISSA (Fase 2: a Config da Loja passa a dizer, por coluna, "depois desta pode ir para…"): a janela só desenha o que
 * veio em `destinos.seguir`/`destinos.manuais` — ★ de quem tem `estrela` (não do 1º da lista), cabeçalho de grupo só se o grupo tem gente, "pronto"
 * (nunca "falta 0") para o destino que o quadro já aceita, "trocar destino" contado sobre o que foi passado, e um estado vazio honesto quando
 * não há nada a mostrar nem coluna liberada. Nenhum texto promete "todas as colunas".
 *
 * QUEM SÓ VÊ O CARD CLICA TUDO (C-056): o `DialogContent` embrulha o conteúdo num `fieldset disabled={useReadOnly()}` e o Sheet põe esse escopo em
 * `true` para o leitor — todo botão da janela morreria. Silenciar é preferência de tela (não grava dado de negócio), então a janela se reabilita
 * com `ReadOnlyScope value={false}`.
 *
 * LISTA LONGA (revisão do visual, item 7): `DialogContent fixedFooter` — cabeçalho e rodapé (Silenciar, Fechar) ficam parados e SÓ o corpo (`DialogBody`)
 * rola. Por isso o conteúdo é um `div.contents`: cabeçalho, corpo e rodapé têm de ser filhos diretos da grade do `DialogContent`.
 *
 * FOCO (itens 2 e 4): ao abrir, o foco vai para a AÇÃO PRINCIPAL ("Sim"; `onOpenAutoFocus`), nunca para "Silenciar" (um Enter sem querer silenciaria o
 * corvo) — e a cada troca de passo (1º item / 1º destino / "Fechar"), porque o botão em foco some junto. Ao fechar o foco volta ao botão do corvo, a não
 * ser que o voo já o tenha levado ao campo-alvo (`foco.ts`; sem isso o Radix o deixa no BODY: esta janela não tem `DialogTrigger`).
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, Star } from "lucide-react";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { cn } from "@/lib/utils";
import {
  TEXTO_CONFERINDO, TEXTO_ESCOLHER, TEXTO_NAO_CONSEGUI_CONFERIR, TEXTO_PERGUNTA, TEXTO_PERGUNTA_SUB, TEXTO_SEM_ACESSO_EXPLOSAO, TEXTO_SILENCIAR,
  TEXTO_TROCAR_DESTINO, TEXTO_VOLTAR_FALAR, fraseItem,
  type BlocoFala, type FalaCorvo, type ItemFala,
} from "@/lib/corvo/fala";
import { totalDoDestino, type DestinoCorvo, type DestinosCorvo } from "@/lib/corvo/destinos";
import { CorvoSvg } from "./CorvoSvg";
import { focarBotaoDoCorvo, focarSemRolar } from "./foco";

export const TEXTO_AGORA_NAO = "Agora não";
export const TEXTO_SIM = "Sim";
export const TEXTO_FECHAR = "Fechar";
export const TEXTO_SEGUIR_PARA = "Seguir para";
export const TEXTO_MOVER_A_MAO = "Mover à mão";
export const TEXTO_TITULO_LISTA = "O que falta neste card";
export const TEXTO_TITULO_PRONTO = "Tudo certo";
/** Sem "clique" nem "toque": a mesma frase vale no computador e no celular (o balão do desenho §5.2 já diz "Toque em mim", literal do dono). */
export const TEXTO_LISTA_SUB = "Escolha um item e eu te levo até ele.";
export const TEXTO_ESCOLHER_SUB = "Escolha a coluna e eu mostro o que falta para chegar lá.";
export const TEXTO_VAZIO = "Não há nada pendente neste card agora.";
export const TEXTO_SEM_DESTINO = "Nenhuma coluna está liberada como destino a partir daqui.";
export const TEXTO_NOTA_SILENCIADO = "Silenciado: o corvo não fala sozinho em nenhum card, mas continua aqui com o contador.";

export type CorvoJanelaProps = {
  aberta: boolean;
  onFechar: () => void;
  fala: FalaCorvo;
  /** Os destinos que o `destinosDoCorvo` devolveu (`null` fora do quadro). A janela desenha SÓ o que veio. */
  destinos: DestinosCorvo | null;
  /** O destino em jogo (lembrado/único), `null` = ainda não escolheu. Pode nem estar mais na lista (config mudou): não quebra. */
  destinoEscolhido: string | null;
  onEscolherDestino: (key: string | null) => void;
  silenciado: boolean;
  onSilenciar: (v: boolean) => void;
  /** Escolha de um item que mora no Sheet: a janela já se FECHA antes de chamar (o voo começa com a tela livre). */
  onIrAte: (item: ItemFala) => void;
  /** O modelo do card: os links "abrir <tela>" levam a ele. */
  modeloId: string;
};

function avisoDaConferencia(c: NonNullable<FalaCorvo["conferencia"]>): string | null {
  if (c === "conferindo") return TEXTO_CONFERINDO;
  if (c === "falhou") return TEXTO_NAO_CONSEGUI_CONFERIR;
  if (c === "parcial") return TEXTO_SEM_ACESSO_EXPLOSAO;
  return null;
}

const rotuloFalta = (n: number) => (n === 1 ? "falta 1" : `faltam ${n}`);

/**
 * `semPronto` = o corvo ainda não sabe (a conferência está `conferindo` ou `falhou`: a config dos obrigatórios carrega ou deu erro, e a lista foi montada com a config vazia):
 * "pronto" seria um palpite, então a linha não diz "pronto" (o "falta N" é só o que já se sabe e segue).
 */
function Destino({ d, atual, onEscolher, semPronto }: { d: DestinoCorvo; atual: boolean; onEscolher: () => void; semPronto: boolean }) {
  const total = totalDoDestino(d);
  return (
    <li>
      <button
        type="button"
        data-testid="corvo-destino"
        data-key={d.key}
        aria-current={atual ? "true" : undefined}
        onClick={onEscolher}
        className={cn(
          "flex w-full items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2.5 text-left text-sm hover:bg-accent max-md:min-h-11",
          atual && "ring-2 ring-primary",
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5 font-medium">
          {d.estrela && (
            <span data-testid="corvo-estrela" title="O que falta menos" className="inline-flex shrink-0 text-warning">
              <Star className="h-4 w-4 fill-current" aria-hidden="true" />
              <span className="sr-only">(o mais perto)</span>
            </span>
          )}
          <span className="truncate">{d.label}</span>
        </span>
        {/* o que o quadro já aceita (nada falta: nem requisito, nem campo obrigatório) é "pronto" — nunca "falta 0"; destino além do teto conta o campo obrigatório; sem saber (`semPronto`), nem "pronto" */}
        {(total > 0 || !semPronto) && <small className="shrink-0 text-xs text-muted-foreground">{total > 0 ? rotuloFalta(total) : "pronto"}</small>}
      </button>
    </li>
  );
}

function ListaDeItens({ itens, modeloId, onIr, onFechar }: { itens: ItemFala[]; modeloId: string; onIr: (i: ItemFala) => void; onFechar: () => void }) {
  return (
    <ul className="grid gap-2">
      {itens.map((i) => {
        const outra = i.alvo.tipo === "outra_tela" ? i.alvo : null;
        const navega = i.alvo.tipo === "campo" || i.alvo.tipo === "secao" || i.alvo.tipo === "botao";
        return (
          <li
            key={i.key}
            data-testid="corvo-item"
            data-key={i.key}
            data-situacao={i.situacao}
            className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-2 rounded-lg bg-muted px-2.5 py-2 text-sm"
          >
            {/* célula do tamanho da 1ª linha do texto (20 px; 44 px quando o rótulo é um botão no celular): a bolinha fica centrada nela, alinhada ao texto */}
            <span aria-hidden="true" className={cn("grid h-5 place-items-center", navega && "max-md:h-11")}>
              <span className={cn("size-[18px] rounded-full border-2", i.situacao === "pode" ? "border-warning" : "border-dashed border-muted-foreground")} />
            </span>
            <div className="grid min-w-0 gap-0.5">
              {navega ? (
                <button type="button" onClick={() => onIr(i)} className="text-left font-semibold text-primary underline underline-offset-2 max-md:flex max-md:min-h-11 max-md:items-center">
                  {i.label}
                </button>
              ) : (
                <span className="font-semibold">{i.label}</span>
              )}
              <small className="text-xs text-muted-foreground">{fraseItem(i)}</small>
              {outra && (
                // rota dinâmica (`/pcp/servicos/<id>`…): o `to` do roteador é tipado por rota literal; a rota vem da T1 (`alvos.ts`), conferida lá
                <Link to={outra.rota(modeloId) as any} onClick={onFechar} className="inline-flex w-fit items-center text-xs font-semibold text-primary underline underline-offset-2 max-md:min-h-11">
                  abrir {outra.tela}
                </Link>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function BlocoDaLista({ bloco, comTitulo, modeloId, onIr, onFechar }: { bloco: BlocoFala; comTitulo: boolean; modeloId: string; onIr: (i: ItemFala) => void; onFechar: () => void }) {
  return (
    <section className="grid gap-2" data-testid="corvo-bloco" data-bloco={bloco.id}>
      {comTitulo && (
        <div className="grid gap-0.5">
          <h3 className="font-display text-sm font-semibold">{bloco.titulo}</h3>
          <p className="text-xs text-muted-foreground">{bloco.subtitulo}</p>
        </div>
      )}
      <ListaDeItens itens={bloco.itens} modeloId={modeloId} onIr={onIr} onFechar={onFechar} />
    </section>
  );
}

type Visao = "pergunta" | "lista" | "escolher";

/**
 * O corpo da lista rola (`overflow-y-auto`), e `overflow` corta o que passa da caixa: o `ring-2` do destino atual e o anel de foco dos botões (2 px + 2 px de
 * afastamento) ficariam cortados na borda. `p-1 -m-1`: 4 px de folga por dentro, devolvidos por fora (a caixa e o espaçamento da janela não mudam).
 */
const CORPO = "grid content-start gap-3 p-1 -m-1";

/** Onde o foco para em cada passo: a ação principal. Pergunta → "Sim"; lista → o 1º item que leva a algum lugar (campo ou link "abrir <tela>"); escolher → o 1º destino; sem nada disso → "Fechar". */
const SELETOR_PERGUNTA = "[data-corvo-principal]";
const PRINCIPAL_DO_PASSO: Record<Visao, string> = {
  pergunta: SELETOR_PERGUNTA,
  lista: '[data-testid="corvo-item"] button, [data-testid="corvo-item"] a[href]',
  escolher: '[data-testid="corvo-destino"]',
};

/** O conteúdo mora DENTRO do `DialogContent`: ao fechar o Radix o desmonta e, ao reabrir, o estado nasce de novo (passo 1). */
function Conteudo({ p }: { p: Omit<CorvoJanelaProps, "aberta"> }) {
  const { fala, destinos, destinoEscolhido, silenciado } = p;
  const [passo, setPasso] = useState<1 | 2>(1);
  const [trocando, setTrocando] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);

  const seguir = destinos?.seguir ?? [];
  const manuais = destinos?.manuais ?? [];
  const possiveis = seguir.length + manuais.length;
  const visao: Visao = passo === 1 ? "pergunta" : fala.precisaEscolher || trocando ? "escolher" : "lista";

  // Foco na ação principal a cada TROCA de passo, porque o botão que estava em foco ("Sim", o destino, "trocar destino") sai da tela junto com o passo.
  // A 1ª vez (abrir) NÃO é daqui: um efeito de filho roda ANTES de o Radix registrar o foco desta janela, e o foco do Sheet que está embaixo (preso) o
  // puxaria de volta — quem leva o foco ao "Sim" é o `onOpenAutoFocus` do `DialogContent`, que o Radix chama já com o Sheet em pausa.
  const visaoAnterior = useRef(visao);
  useEffect(() => {
    if (visaoAnterior.current === visao) return;
    visaoAnterior.current = visao;
    const r = raiz.current;
    if (!r) return;
    focarSemRolar(r.querySelector<HTMLElement>(PRINCIPAL_DO_PASSO[visao]) ?? r.querySelector<HTMLElement>("[data-corvo-fechar]"));
  }, [visao]);

  const ir = (item: ItemFala) => {
    p.onFechar();
    p.onIrAte(item);
  };
  const escolher = (key: string) => {
    p.onEscolherDestino(key);
    setTrocando(false);
  };

  const unico: BlocoFala | null = fala.blocos.length === 1 ? fala.blocos[0] : null;
  // Quando o corvo ainda não sabe tudo (conferindo, deu erro, ou a pessoa não vê o Desenvolvimento) a lista vazia NÃO quer dizer "nada pendente": diz o porquê.
  const aviso = avisoDaConferencia(fala.conferencia ?? "ok");
  const semNada = fala.blocos.length === 0 && !fala.pronto && aviso === null;
  // a escolha de coluna também depende de a conferência estar completa: conferindo ou com erro, nenhuma linha diz "pronto" e o mesmo aviso da lista aparece
  const semSaber = fala.conferencia === "conferindo" || fala.conferencia === "falhou";
  let titulo: string;
  let apoio: string;
  if (visao === "pergunta") { titulo = TEXTO_PERGUNTA; apoio = TEXTO_PERGUNTA_SUB; }
  else if (visao === "escolher") { titulo = TEXTO_ESCOLHER; apoio = TEXTO_ESCOLHER_SUB; }
  else if (unico) { titulo = unico.titulo; apoio = unico.subtitulo; }
  else if (fala.blocos.length === 0 && fala.pronto) { titulo = TEXTO_TITULO_PRONTO; apoio = TEXTO_LISTA_SUB; }
  else { titulo = TEXTO_TITULO_LISTA; apoio = TEXTO_LISTA_SUB; }

  return (
    // `contents`: cabeçalho, corpo e rodapé viram filhos diretos da grade do `DialogContent fixedFooter` (só o corpo rola)
    <div ref={raiz} data-testid="corvo-janela" data-passo={visao === "pergunta" ? "1" : visao === "escolher" ? "escolher" : "2"} className="contents">
      {/* sem corpo (passo 1) o rodapé cairia na linha do meio (1fr) e sobraria uma 3ª linha vazia + o espaçamento: o cabeçalho ocupa as duas primeiras */}
      <DialogHeader className={visao === "pergunta" ? "row-span-2" : undefined}>
        {/* `pr-8`: o X do diálogo fica a 16 px da borda (16 px de largura) e um título de 2 linhas passava por baixo dele em 360 px */}
        <div className="flex items-center gap-3 pr-8 text-left">
          <div className="grid size-11 shrink-0 place-items-center rounded-full bg-muted">
            <CorvoSvg className="size-9" apagado={silenciado} />
          </div>
          <div className="grid min-w-0 gap-1">
            <DialogTitle>{titulo}</DialogTitle>
            <DialogDescription>{apoio}</DialogDescription>
          </div>
        </div>
      </DialogHeader>

      {visao === "escolher" && (
        <DialogBody className={CORPO}>
          {semSaber && aviso !== null && <p role="status" data-testid="corvo-conferencia" className="text-sm text-muted-foreground">{aviso}</p>}
          {seguir.length > 0 && (
            <div className="grid gap-1.5">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">{TEXTO_SEGUIR_PARA}</p>
              <ul className="grid gap-1.5">
                {seguir.map((d) => <Destino key={d.key} d={d} atual={destinoEscolhido === d.key} onEscolher={() => escolher(d.key)} semPronto={semSaber} />)}
              </ul>
            </div>
          )}
          {manuais.length > 0 && (
            <div className="grid gap-1.5">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">{TEXTO_MOVER_A_MAO}</p>
              <ul className="grid gap-1.5">
                {manuais.map((d) => <Destino key={d.key} d={d} atual={destinoEscolhido === d.key} onEscolher={() => escolher(d.key)} semPronto={semSaber} />)}
              </ul>
            </div>
          )}
          {possiveis === 0 && <p data-testid="corvo-sem-destino" className="text-sm text-muted-foreground">{TEXTO_SEM_DESTINO}</p>}
        </DialogBody>
      )}

      {visao === "lista" && (
        <DialogBody className={CORPO}>
          {fala.blocos.map((b) => (
            <BlocoDaLista key={b.id} bloco={b} comTitulo={unico === null} modeloId={p.modeloId} onIr={ir} onFechar={p.onFechar} />
          ))}
          {fala.pronto && (
            <p
              role="status"
              data-testid="corvo-pronto"
              className="flex items-start gap-2 rounded-lg bg-[var(--tone-success-bg)] px-3 py-2 text-sm text-[var(--tone-success-fg)]"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{fala.pronto}</span>
            </p>
          )}
          {aviso !== null && <p role="status" data-testid="corvo-conferencia" className="text-sm text-muted-foreground">{aviso}</p>}
          {semNada && <p data-testid="corvo-vazio" className="text-sm text-muted-foreground">{TEXTO_VAZIO}</p>}
          {/* a lista que a loja liberou pode estar vazia (Fase 2) mesmo com outras pendências: diz sem prometer coluna */}
          {destinos !== null && possiveis === 0 && <p data-testid="corvo-sem-destino" className="text-sm text-muted-foreground">{TEXTO_SEM_DESTINO}</p>}
          {destinoEscolhido !== null && possiveis >= 2 && (
            <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => setTrocando(true)}>
              {TEXTO_TROCAR_DESTINO}
            </Button>
          )}
        </DialogBody>
      )}

      <DialogFooter className="items-center">
        {/* a nota fica no rodapé (parado): quem acabou de clicar em Silenciar vê a confirmação sem rolar a lista */}
        {silenciado && <p data-testid="corvo-nota-silencio" className="basis-full text-xs text-muted-foreground">{TEXTO_NOTA_SILENCIADO}</p>}
        <Button type="button" variant="ghost" size="sm" onClick={() => p.onSilenciar(!silenciado)}>
          {silenciado ? TEXTO_VOLTAR_FALAR : TEXTO_SILENCIAR}
        </Button>
        <div className="ml-auto flex items-center gap-2">
          {visao === "pergunta" ? (
            <>
              <Button type="button" variant="outline" onClick={p.onFechar}>{TEXTO_AGORA_NAO}</Button>
              <Button type="button" data-corvo-principal onClick={() => setPasso(2)}>{TEXTO_SIM}</Button>
            </>
          ) : (
            <Button type="button" variant="outline" data-corvo-fechar onClick={p.onFechar}>{TEXTO_FECHAR}</Button>
          )}
        </div>
      </DialogFooter>
    </div>
  );
}

export function CorvoJanela({ aberta, ...p }: CorvoJanelaProps) {
  return (
    // C-056: o leitor (somente leitura) também usa o corvo — sem isso o `DialogContent` desabilitaria todos os botões
    <ReadOnlyScope value={false}>
      <Dialog open={aberta} onOpenChange={(o) => { if (!o) p.onFechar(); }}>
        <DialogContent
          className="max-w-md"
          fixedFooter
          // o `[role=dialog]` INTEIRO é "a janela do corvo" para o código (`foco.ts`): o X do diálogo mora nele, fora do `div.contents` do conteúdo (T5, N2+N3)
          data-corvo-janela=""
          // foco inicial = a ação principal ("Sim"); sem isto o Radix o põe no 1º botão do DOM, o "Silenciar". Feito AQUI (e não num efeito) para valer por
          // cima de um Sheet aberto: nesta hora o Radix já pôs o foco do Sheet em pausa. A troca de passo depois é do efeito de `Conteudo`.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            const caixa = e.currentTarget as HTMLElement | null;
            focarSemRolar(caixa?.querySelector<HTMLElement>(SELETOR_PERGUNTA) ?? caixa);
          }}
          // sem `DialogTrigger` o Radix não tem para onde devolver o foco e ele cai no BODY. Se o voo já levou o foco ao campo-alvo, deixa lá;
          // senão (Esc, "Agora não", "Fechar", fora da janela, campo desabilitado para o leitor) volta ao botão do corvo.
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const a = document.activeElement;
            if (a && a !== document.body) return;
            focarBotaoDoCorvo();
          }}
        >
          <Conteudo p={p} />
        </DialogContent>
      </Dialog>
    </ReadOnlyScope>
  );
}
