import { useId } from "react";
import { NumberInput } from "@/components/shared/NumberInput";
import { Button } from "@/components/ui/button";
import { MatrizGradeResponsiva } from "@/components/shared/MatrizGradeResponsiva";
import { TEXTO_SEM_PROPORCAO, TEXTO_VERIFIQUE_PROPORCAO } from "@/lib/grade-comprado";
import type { CelulaGrade, GradeDetalhe, VarianteDraft } from "./shared";

const CELULA_VAZIA: CelulaGrade = { pedida: 0, recebida: 0, defeito: 0 };

/** Item AVULSO (sem produto) sem proporção: não há produto onde "definir a proporção"; a grade se preenche cor a cor. */
export const TEXTO_ITEM_SEM_PRODUTO = "Item sem produto: preencha a grade cor a cor.";

/**
 * E2 — a conferência da PEDIDA por cor (só `campo="pedida"`): a cor fora da proporção do item fica marcada, com a linha sugerida e o botão "Usar sugestão"; o TOTAL da cor vira
 * campo editável e refaz a pedida dela pela proporção. Quem decide é o chamador (`conferirProporcaoDoItem`, `aplicarTotalDaCor`): aqui só se desenha.
 */
export type ConferenciaGrade = {
  /** A conferência da cor (`ordem`); `undefined` = não confere esta cor (item recebido, não tocado, sem produto…). */
  porOrdem: (ordem: number) => { ok: boolean; esperado: Record<string, number> } | undefined;
  onUsarSugestao: (ordem: number) => void;
  onTotal: (ordem: number, total: number) => void;
  /** O item não tem proporção utilizável (`itemSemProporcao`): o "Total por cor" fica desabilitado e o texto aparece (ligado ao campo por `aria-describedby`), em vez de um campo que não faz nada.
   *  Com produto: `TEXTO_SEM_PROPORCAO`. Sem produto (`semProduto`): `TEXTO_ITEM_SEM_PRODUTO`. Grade TRAVADA (`disabled`: lacre, OC recebida, só leitura): não há campo nem texto de proporção; vale o texto da trava do item. */
  semProporcao?: boolean;
  /** O item é AVULSO (sem produto): troca o texto de `semProporcao`. */
  semProduto?: boolean;
};

// Grade cor×tamanho editável (§N) — variantes em linha (via `MatrizGradeResponsiva`,
// mobile-friendly), tamanhos em coluna, célula = um dos 3 campos de `CelulaGrade`
// (pedida na seção 2; recebida/defeito na seção 4 de Recebimento). Auto-preenchida por
// `redistribuirPedida`/`redistribuirVariantesPorPeso` (maior resto); sempre editável.
export function GradeDestrinchada({
  variantes,
  tamanhos,
  grade,
  campo,
  onChange,
  labelFor,
  disabled = false,
  emptyLabel = "Nenhuma variante — adicione ao menos uma na tabela acima.",
  pathPrefix = "",
  conferencia,
}: {
  variantes: VarianteDraft[];
  tamanhos: string[];
  grade: GradeDetalhe;
  campo: keyof CelulaGrade;
  onChange: (next: GradeDetalhe) => void;
  labelFor: (ordem: number) => string;
  disabled?: boolean;
  emptyLabel?: string;
  /** Prefixo do `data-colab-path` das células. Com VÁRIOS produtos na tela (R13) cada item passa `item:<id>:` — senão as células de itens
   *  diferentes teriam o MESMO caminho de presença. */
  pathPrefix?: string;
  /** Só vale com `campo="pedida"`; ausente = a grade de sempre. */
  conferencia?: ConferenciaGrade;
}) {
  const cel = (ordem: number, tam: string): CelulaGrade => grade[String(ordem)]?.[tam] ?? CELULA_VAZIA;

  const set = (ordem: number, tam: string, v: number) => {
    const key = String(ordem);
    const linha = { ...(grade[key] ?? {}) };
    linha[tam] = { ...(linha[tam] ?? CELULA_VAZIA), [campo]: v };
    onChange({ ...grade, [key]: linha });
  };

  const mrVariantes = variantes.map((v) => ({ num: v.ordem, label: labelFor(v.ordem) }));

  const conf = campo === "pedida" ? conferencia : undefined;
  const fora = (ordem: number) => conf?.porOrdem(ordem)?.ok === false;
  const algumaFora = !!conf && variantes.some((v) => fora(v.ordem));
  const somaDaCor = (ordem: number) => tamanhos.reduce((s, t) => s + (Number(cel(ordem, t)[campo]) || 0), 0);

  // Sem proporção: o texto fica visível acima da grade e ligado ao "Total por cor" por `aria-describedby` (o `title` de um campo desabilitado nem sempre aparece, e leitor de tela não lê).
  // Grade travada (`disabled`) não tem o campo: aí vale o texto da trava, que o item já mostra (lacre / "Produto recebido…").
  const semProporcao = conf?.semProporcao === true && !disabled;
  const textoSemProporcao = conf?.semProduto ? TEXTO_ITEM_SEM_PRODUTO : TEXTO_SEM_PROPORCAO;
  const idAviso = useId();
  return (
    <>
    {semProporcao && <p id={idAviso} data-testid="aviso-sem-proporcao" className="mb-1 text-xs text-muted-foreground">{textoSemProporcao}</p>}
    <MatrizGradeResponsiva
      tamanhos={tamanhos}
      variantes={mrVariantes}
      emptyLabel={emptyLabel}
      total={(num) =>
        conf && !disabled ? (
          <NumberInput
            integer
            aria-label={`Total da cor ${num}`}
            data-testid={`total-cor-${num}`}
            disabled={semProporcao}
            title={semProporcao ? textoSemProporcao : undefined}
            aria-describedby={semProporcao ? idAviso : undefined}
            className="h-8 max-md:h-11 w-full border-0 text-center font-semibold"
            value={somaDaCor(num)}
            onChange={(e) => conf.onTotal(num, Math.max(0, Math.trunc(Number(e.target.value)) || 0))}
          />
        ) : somaDaCor(num)
      }
      cellClass={(num) => (fora(num) ? "bg-[var(--tone-warning-bg)]" : "")}
      extraHeader={algumaFora ? "Proporção" : undefined}
      renderExtra={(num) => {
        const c = conf?.porOrdem(num);
        if (!c || c.ok) return null;
        const linha = Object.entries(c.esperado).map(([t, q]) => `${t.includes("|") ? t.split("|")[1] : t} ${q}`).join(" · ");
        return (
          <div data-testid={`proporcao-cor-${num}`} className="space-y-1 text-xs">
            <p className="font-medium text-[var(--tone-warning-fg)]">{TEXTO_VERIFIQUE_PROPORCAO}</p>
            {linha ? (
              <>
                <p className="text-muted-foreground">Sugestão: {linha}</p>
                <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => conf?.onUsarSugestao(num)}>Usar sugestão</Button>
              </>
            ) : (
              <p className="text-muted-foreground">{TEXTO_SEM_PROPORCAO}</p>
            )}
          </div>
        );
      }}
      renderCell={(num, t) => (
        <NumberInput
          integer
          disabled={disabled}
          className="h-8 max-md:h-11 w-full border-0 text-center"
          data-colab-path={`${pathPrefix}grade:${campo}:${num}:${t}`}
          value={cel(num, t)[campo]}
          onChange={(e) => set(num, t, Math.max(0, Math.trunc(Number(e.target.value)) || 0))}
        />
      )}
    />
    </>
  );
}
