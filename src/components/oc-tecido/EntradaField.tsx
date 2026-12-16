import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { InfoHover } from "@/components/shared/InfoHover";
import { useReadOnly } from "@/components/RequirePermission";
import { cn } from "@/lib/utils";
import {
  aplicarSugestao,
  chipsEntrada,
  podarDado,
  sugestoes,
  tirarDado,
  type EntradaDado,
  type GrupoEntrada,
  type Sugestao,
} from "@/lib/entrada-sugestoes";
import { useOpcoesEntradaOc } from "./useOpcoesEntradaOc";

/**
 * OC Tecido › campo "Entrada" no Sheet: texto livre de UMA linha que SUGERE coleção, subcoleção (só da coleção escolhida), mês e ano enquanto se
 * digita. Só o que a pessoa ESCOLHE na lista vira dado (chips embaixo; × tira só o dado); apagar a palavra do texto tira o dado. A lógica é toda
 * pura em `src/lib/entrada-sugestoes.ts` — aqui só a tela. Desenho: docs/superpowers/specs/2026-12-16-oc-tecido-campo-entrada-design.md §3.4–3.5.
 *
 * - `value`/`onChange`: a Entrada é UMA chave-objeto do rascunho; toda mudança entrega um objeto NOVO (é o que a tela usa para pôr `entrada` em
 *   `touched` — o merge colaborativo trata a Entrada como um campo só). `podarDado` roda SÓ quando a PESSOA muda o texto: nunca ao montar nem quando
 *   as opções chegam/mudam (um mês renomeado na loja não some em silêncio).
 * - Lista num Popover ancorado no campo, aberto só depois de digitar (não rouba o foco; mousedown na lista também não). Dentro de Sheet/Dialog usa o
 *   conserto de rolagem do `MoverEtapaMenu` (o `react-remove-scroll` do Sheet come o wheel/touch do popover).
 * - Somente leitura (`useReadOnly()`): campo desabilitado, sem lista, chips sem ×.
 * - Opções com erro: o campo segue como texto livre (o Salvar nunca trava por isso) + "Sugestões indisponíveis." + "Tentar de novo".
 * - `colabPath`/`inputClassName` (opcionais): `data-colab-path` do campo (presença/conflito) e a classe do anel âmbar de conflito, como os outros campos do
 *   cabeçalho; o aviso "manter meu · usar o novo" fica por conta de quem usa (`OcTecidoForm`).
 */

export const TEXTO_INFO_ENTRADA =
  "Digite livremente. Ao escrever o começo de um mês, coleção, subcoleção ou ano, o sistema sugere; o que você escolher na lista vira dado (aparece embaixo) e serve de filtro na lista de OCs; no Exportar › Tecido, aparece nas colunas de Entrada.";
export const PLACEHOLDER_ENTRADA = "Ex.: entrada de Novembro, coleção Resort 27, R1";
/** Quantas sugestões a lista mostra (Ruling E8: 12; o padrão da lógica pura é 8). */
export const LIMITE_SUGESTOES_ENTRADA = 12;

const ROTULO_GRUPO: Record<GrupoEntrada, string> = { colecao: "Coleção", subcolecao: "Subcoleção", mes: "Mês", ano: "Ano" };

export function EntradaField({
  value,
  onChange,
  colabPath,
  inputClassName,
}: {
  value: EntradaDado;
  onChange: (v: EntradaDado) => void;
  colabPath?: string;
  inputClassName?: string;
}) {
  const readOnly = useReadOnly();
  const { opcoes, erro, tentando, tentarDeNovo } = useOpcoesEntradaOc();
  const inputId = useId();
  const listaId = `${inputId}-lista`;
  const inputRef = useRef<HTMLInputElement>(null);
  const ancoraRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<number | null>(null);
  const [cursor, setCursor] = useState(value.texto.length);
  // A lista só abre depois que a PESSOA digitou (nunca ao montar, nem ao focar um texto que termina numa palavra que casa).
  const [interagiu, setInteragiu] = useState(false);
  const [fechadoPorEsc, setFechadoPorEsc] = useState(false);
  const [ativo, setAtivo] = useState(0);

  const lista = useMemo(
    () => sugestoes(value.texto, cursor, opcoes, value, LIMITE_SUGESTOES_ENTRADA),
    [value, cursor, opcoes],
  );
  const aberta = interagiu && !fechadoPorEsc && !readOnly && lista.length > 0;
  const idx = Math.min(ativo, Math.max(0, lista.length - 1));
  const chips = chipsEntrada(value, opcoes);

  // Depois de escolher, o cursor vai para logo depois do texto escrito (o valor do <input> é trocado pelo React e o cursor iria para o fim).
  useLayoutEffect(() => {
    const pos = caretRef.current;
    if (pos == null) return;
    caretRef.current = null;
    const el = inputRef.current;
    if (el && document.activeElement === el) el.setSelectionRange(pos, pos);
  }, [value.texto]);

  // A opção ativa (↑/↓) fica à vista quando a lista rola.
  useLayoutEffect(() => {
    if (!aberta) return;
    (document.getElementById(`${listaId}-${idx}`) as HTMLElement | null)?.scrollIntoView?.({ block: "nearest" });
  }, [aberta, idx, listaId]);

  const sincronizarCursor = () => {
    const el = inputRef.current;
    if (!el) return;
    const pos = el.selectionStart ?? el.value.length;
    setCursor((c) => (c === pos ? c : pos));
  };

  const aoMudar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const texto = e.target.value;
    setCursor(e.target.selectionStart ?? texto.length);
    setAtivo(0);
    setInteragiu(true);
    setFechadoPorEsc(false);
    // `podarDado` SÓ aqui (o texto mudou pela pessoa): apagar a palavra tira o dado que veio dela.
    onChange(podarDado({ ...value, texto }, opcoes));
  };

  const escolher = (s: Sugestao) => {
    const r = aplicarSugestao(value.texto, cursor, s, value);
    caretRef.current = r.cursor;
    setCursor(r.cursor);
    setAtivo(0);
    setInteragiu(false); // fecha e só reabre quando a pessoa digitar de novo
    onChange(r.dado);
  };

  const aoTeclar = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return; // IME (acentuação composta) não escolhe nada
    // Enter NUNCA faz nada além de escolher: com a lista fechada não chama onChange e não deixa o Enter "enviar" nada acima do campo.
    if (e.key === "Enter") {
      e.preventDefault();
      if (aberta) escolher(lista[idx]);
      return;
    }
    if (!aberta) {
      if (e.key === "ArrowDown" && !readOnly && lista.length > 0) {
        e.preventDefault(); // reabre a lista que o Esc fechou
        setInteragiu(true);
        setFechadoPorEsc(false);
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setAtivo((idx + 1) % lista.length);
        break;
      case "ArrowUp":
        e.preventDefault();
        setAtivo((idx - 1 + lista.length) % lista.length);
        break;
      case "Tab":
        if (e.shiftKey) break; // Shift+Tab segue para o campo de trás
        e.preventDefault();
        escolher(lista[idx]);
        break;
      case "Escape":
        e.preventDefault();
        e.stopPropagation(); // fecha só a lista (não o Sheet)
        setFechadoPorEsc(true);
        break;
    }
  };

  // O `react-remove-scroll` do Sheet/Dialog intercepta wheel/touch e a lista não rola (bug Radix primitives#1159): parar a propagação devolve a rolagem a ela.
  const pararScroll = (e: React.WheelEvent | React.TouchEvent) => e.stopPropagation();

  return (
    <div className="grid gap-1">
      <div className="flex items-center gap-1.5">
        <Label htmlFor={inputId}>Entrada</Label>
        <InfoHover ariaLabel="Sobre a Entrada">{TEXTO_INFO_ENTRADA}</InfoHover>
      </div>
      <Popover
        open={aberta}
        onOpenChange={(o) => {
          if (!o) setFechadoPorEsc(true);
        }}
      >
        <PopoverAnchor asChild>
          <div ref={ancoraRef}>
            <Input
              ref={inputRef}
              id={inputId}
              data-testid="entrada-input"
              data-colab-path={colabPath}
              value={value.texto}
              disabled={readOnly}
              placeholder={PLACEHOLDER_ENTRADA}
              autoComplete="off"
              role="combobox"
              aria-expanded={aberta}
              aria-controls={aberta ? listaId : undefined}
              aria-autocomplete="list"
              aria-activedescendant={aberta ? `${listaId}-${idx}` : undefined}
              className={inputClassName}
              onChange={aoMudar}
              onKeyDown={aoTeclar}
              onKeyUp={sincronizarCursor}
              onClick={sincronizarCursor}
              onSelect={sincronizarCursor}
              onBlur={() => setInteragiu(false)}
            />
          </div>
        </PopoverAnchor>
        <PopoverContent
          id={listaId}
          role="listbox"
          aria-label="Sugestões para a Entrada"
          data-testid="entrada-lista"
          align="start"
          side="bottom"
          avoidCollisions
          collisionPadding={12}
          // abre SEM roubar o foco: quem digita segue digitando
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          // clique no próprio campo não é "fora" (senão a lista fecharia a cada clique no input)
          onInteractOutside={(e) => {
            if (ancoraRef.current?.contains(e.target as Node)) e.preventDefault();
          }}
          // mousedown numa opção/na barra de rolagem não tira o foco do campo (o clique escolhe, o campo segue em foco)
          onMouseDown={(e) => e.preventDefault()}
          onWheel={pararScroll}
          onTouchMove={pararScroll}
          className="max-h-[min(60vh,var(--radix-popover-content-available-height,60vh))] w-[var(--radix-popover-trigger-width)] min-w-56 max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain touch-pan-y p-1"
        >
          {lista.map((s, i) => (
            <Fragment key={`${s.grupo}:${s.rotulo}:${i}`}>
              {(i === 0 || lista[i - 1].grupo !== s.grupo) && (
                <div
                  role="presentation"
                  data-testid={`entrada-grupo-${s.grupo}`}
                  className="px-2 pb-0.5 pt-1.5 text-xs font-semibold text-muted-foreground"
                >
                  {ROTULO_GRUPO[s.grupo]}
                </div>
              )}
              <div
                role="option"
                id={`${listaId}-${i}`}
                aria-selected={i === idx}
                data-testid="entrada-opcao"
                onMouseEnter={() => setAtivo(i)}
                onClick={() => escolher(s)}
                className={cn("cursor-pointer rounded-sm px-2 py-1.5 text-sm hover:bg-muted max-sm:flex max-sm:min-h-11 max-sm:items-center", i === idx && "bg-muted")}
              >
                {s.rotulo}
              </div>
            </Fragment>
          ))}
        </PopoverContent>
      </Popover>

      {erro && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="entrada-aviso-opcoes">
          <span>Sugestões indisponíveis.</span>
          <button
            type="button"
            onClick={tentarDeNovo}
            disabled={tentando}
            className="underline underline-offset-2 hover:text-foreground disabled:no-underline disabled:opacity-60"
          >
            {tentando ? "Tentando…" : "Tentar de novo"}
          </button>
        </p>
      )}

      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid="entrada-chips">
          {chips.map((c) => (
            <span
              key={c.grupo}
              data-testid={`entrada-chip-${c.grupo}`}
              className="inline-flex items-center gap-1 rounded-full border bg-muted px-2 py-0.5 text-xs"
            >
              {c.rotulo}
              {!readOnly && (
                <button
                  type="button"
                  aria-label={`Tirar ${ROTULO_GRUPO[c.grupo]} da Entrada`}
                  onClick={() => onChange(tirarDado(value, c.grupo))}
                  className="inline-flex rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-3 w-3" aria-hidden />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
