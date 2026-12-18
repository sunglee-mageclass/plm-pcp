/**
 * CORVO (Fase 1, T4) — a janela "Posso ajudar?" (desenho §5.2/§5.3/§5.4; D4, D5, D9, D13).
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
 */
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, Star } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { cn } from "@/lib/utils";
import {
  TEXTO_ESCOLHER, TEXTO_PERGUNTA, TEXTO_PERGUNTA_SUB, TEXTO_SILENCIAR, TEXTO_TROCAR_DESTINO, TEXTO_VOLTAR_FALAR, fraseItem,
  type BlocoFala, type FalaCorvo, type ItemFala,
} from "@/lib/corvo/fala";
import type { DestinoCorvo, DestinosCorvo } from "@/lib/corvo/destinos";
import { CorvoSvg } from "./CorvoSvg";

export const TEXTO_AGORA_NAO = "Agora não";
export const TEXTO_SIM = "Sim";
export const TEXTO_FECHAR = "Fechar";
export const TEXTO_SEGUIR_PARA = "Seguir para";
export const TEXTO_MOVER_A_MAO = "Mover à mão";
export const TEXTO_TITULO_LISTA = "O que falta neste card";
export const TEXTO_TITULO_PRONTO = "Tudo certo";
export const TEXTO_LISTA_SUB = "Clique num item e eu te levo até ele.";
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
  /** Clique num item que mora no Sheet: a janela já se FECHA antes de chamar (o voo começa com a tela livre). */
  onIrAte: (item: ItemFala) => void;
  /** O modelo do card: os links "abrir <tela>" levam a ele. */
  modeloId: string;
};

const rotuloFalta = (n: number) => (n === 1 ? "falta 1" : `faltam ${n}`);

function Destino({ d, atual, onEscolher }: { d: DestinoCorvo; atual: boolean; onEscolher: () => void }) {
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
        {/* o que o quadro já aceita (`faltando: []`) é "pronto" — nunca "falta 0" */}
        <small className="shrink-0 text-xs text-muted-foreground">{d.faltando.length > 0 ? rotuloFalta(d.faltando.length) : "pronto"}</small>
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
            <span
              aria-hidden="true"
              className={cn("mt-0.5 size-[18px] rounded-full border-2", i.situacao === "pode" ? "border-warning" : "border-dashed border-muted-foreground")}
            />
            <div className="grid min-w-0 gap-0.5">
              {navega ? (
                <button type="button" onClick={() => onIr(i)} className="text-left font-semibold text-primary underline underline-offset-2 max-md:min-h-11">
                  {i.label}
                </button>
              ) : (
                <span className="font-semibold">{i.label}</span>
              )}
              <small className="text-xs text-muted-foreground">{fraseItem(i)}</small>
              {outra && (
                // rota dinâmica (`/pcp/servicos/<id>`…): o `to` do roteador é tipado por rota literal; a rota vem da T1 (`alvos.ts`), conferida lá
                <Link to={outra.rota(modeloId) as any} onClick={onFechar} className="w-fit text-xs font-semibold text-primary underline underline-offset-2">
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

/** O conteúdo mora DENTRO do `DialogContent`: ao fechar o Radix o desmonta e, ao reabrir, o estado nasce de novo (passo 1). */
function Conteudo({ p }: { p: Omit<CorvoJanelaProps, "aberta"> }) {
  const { fala, destinos, destinoEscolhido, silenciado } = p;
  const [passo, setPasso] = useState<1 | 2>(1);
  const [trocando, setTrocando] = useState(false);

  const seguir = destinos?.seguir ?? [];
  const manuais = destinos?.manuais ?? [];
  const possiveis = seguir.length + manuais.length;
  const visao: Visao = passo === 1 ? "pergunta" : fala.precisaEscolher || trocando ? "escolher" : "lista";

  const ir = (item: ItemFala) => {
    p.onFechar();
    p.onIrAte(item);
  };
  const escolher = (key: string) => {
    p.onEscolherDestino(key);
    setTrocando(false);
  };

  const unico: BlocoFala | null = fala.blocos.length === 1 ? fala.blocos[0] : null;
  const semNada = fala.blocos.length === 0 && !fala.pronto;
  let titulo: string;
  let apoio: string;
  if (visao === "pergunta") { titulo = TEXTO_PERGUNTA; apoio = TEXTO_PERGUNTA_SUB; }
  else if (visao === "escolher") { titulo = TEXTO_ESCOLHER; apoio = TEXTO_ESCOLHER_SUB; }
  else if (unico) { titulo = unico.titulo; apoio = unico.subtitulo; }
  else if (fala.blocos.length === 0 && fala.pronto) { titulo = TEXTO_TITULO_PRONTO; apoio = TEXTO_LISTA_SUB; }
  else { titulo = TEXTO_TITULO_LISTA; apoio = TEXTO_LISTA_SUB; }

  return (
    <div data-testid="corvo-janela" data-passo={visao === "pergunta" ? "1" : visao === "escolher" ? "escolher" : "2"} className="grid gap-4">
      <DialogHeader>
        <div className="flex items-center gap-3 text-left">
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
        <div className="grid gap-3">
          {seguir.length > 0 && (
            <div className="grid gap-1.5">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">{TEXTO_SEGUIR_PARA}</p>
              <ul className="grid gap-1.5">
                {seguir.map((d) => <Destino key={d.key} d={d} atual={destinoEscolhido === d.key} onEscolher={() => escolher(d.key)} />)}
              </ul>
            </div>
          )}
          {manuais.length > 0 && (
            <div className="grid gap-1.5">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">{TEXTO_MOVER_A_MAO}</p>
              <ul className="grid gap-1.5">
                {manuais.map((d) => <Destino key={d.key} d={d} atual={destinoEscolhido === d.key} onEscolher={() => escolher(d.key)} />)}
              </ul>
            </div>
          )}
          {possiveis === 0 && <p data-testid="corvo-sem-destino" className="text-sm text-muted-foreground">{TEXTO_SEM_DESTINO}</p>}
        </div>
      )}

      {visao === "lista" && (
        <div className="grid gap-3">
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
          {semNada && <p data-testid="corvo-vazio" className="text-sm text-muted-foreground">{TEXTO_VAZIO}</p>}
          {/* a lista que a loja liberou pode estar vazia (Fase 2) mesmo com outras pendências: diz sem prometer coluna */}
          {destinos !== null && possiveis === 0 && <p data-testid="corvo-sem-destino" className="text-sm text-muted-foreground">{TEXTO_SEM_DESTINO}</p>}
          {destinoEscolhido !== null && possiveis >= 2 && (
            <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => setTrocando(true)}>
              {TEXTO_TROCAR_DESTINO}
            </Button>
          )}
        </div>
      )}

      {silenciado && <p data-testid="corvo-nota-silencio" className="text-xs text-muted-foreground">{TEXTO_NOTA_SILENCIADO}</p>}

      <DialogFooter className="items-center">
        <Button type="button" variant="ghost" size="sm" onClick={() => p.onSilenciar(!silenciado)}>
          {silenciado ? TEXTO_VOLTAR_FALAR : TEXTO_SILENCIAR}
        </Button>
        <div className="ml-auto flex items-center gap-2">
          {visao === "pergunta" ? (
            <>
              <Button type="button" variant="outline" onClick={p.onFechar}>{TEXTO_AGORA_NAO}</Button>
              <Button type="button" onClick={() => setPasso(2)}>{TEXTO_SIM}</Button>
            </>
          ) : (
            <Button type="button" variant="outline" onClick={p.onFechar}>{TEXTO_FECHAR}</Button>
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
        <DialogContent className="max-w-md">
          <Conteudo p={p} />
        </DialogContent>
      </Dialog>
    </ReadOnlyScope>
  );
}
