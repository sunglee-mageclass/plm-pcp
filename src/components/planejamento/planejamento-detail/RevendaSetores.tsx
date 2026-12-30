// Blocos de PRODUTO COMPRADO do detalhe do Planejamento: preço da revenda (markups + preços fixos), seção "Produto
// Acabado"/"Produto Importado" (vínculo) e seção "Grade" cor×tamanho. Extraídos na F3.0 de `PlanejamentoDetail.tsx` SEM
// mudança de comportamento; F3.4: a grade passa a valer p/ revenda E importado (`useGradeComprado`, decisão F3 #4) e o
// importado ganha a seção do produto. Componentes de nível de MÓDULO de propósito — declarados dentro do orquestrador,
// eles remontariam a cada render e o input perderia o foco.
import { useMemo, useRef } from "react";
import { ExternalLink, PackagePlus, RotateCcw } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/shared/NumberInput";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { brl } from "@/lib/format";
import { varianteLabel } from "@/lib/variante";
import { type PrecoInfo } from "@/lib/preco";
import { type Draft } from "@/components/planejamento/modelo-shared";
import { Secao, CampoRO } from "@/components/planejamento/planejamento-detail/campos";
import { precoAnteriorExibido, precoAnteriorOuNull } from "@/components/planejamento/planejamento-detail/helpers";
import { InfoHover } from "@/components/shared/InfoHover";
import {
  DICA_PRECO_ANTERIOR_EDITADO, dicaPrecoAnterior, hoverPrecoAnteriorTravado, precoAnteriorAutomatico, seloPrecoAnterior,
  type VersaoAnteriorInfo,
} from "@/lib/versao-anterior";
import { FalhaVersaoAnterior } from "@/components/shared/FalhaVersaoAnterior";
import { type RevendaPlanejamento } from "@/components/planejamento/planejamento-detail/useRevendaPlanejamento";
import { type GradeComprado } from "@/components/planejamento/planejamento-detail/useGradeComprado";
import { tamanhosVisiveis } from "@/lib/tamanho-exibicao";
import {
  linhaNaProporcao, TEXTO_GRADE_REAL_EXISTE, TEXTO_OC_DIFERE_CUSTO_FECHADO, TEXTO_SEM_PROPORCAO, textoAvisoGradePelaOc,
} from "@/lib/grade-comprado";
import {
  DONO_LIVRE, TEXTO_NAO_CARREGOU_GRADE, textoLinha,
} from "@/components/planejamento/planejamento-detail/grade-comprado-ui";
import type { TamanhoTipo } from "@/lib/tamanho";
import type { ReactNode } from "react";
import { mostraVerNoProdutoAcabado, type ContextoDetalhe } from "./contexto";

/** Task 10 — painel de REFERÊNCIA (só leitura) do bloco de preço do comprado: lista rótulo → valor, em caixa suave distinta dos campos
 *  editáveis (sem `Label` + caixa de input). Usa só tokens (`bg-muted/30`, `border`, `text-muted-foreground`) e a escala de fonte Q5. */
export const TITULO_REFERENCIA_PRECO = "Referência de cálculo";
export function ReferenciaPrecoPainel({ itens }: { itens: { rotulo: string; valor: string }[] }) {
  return (
    <section aria-label={TITULO_REFERENCIA_PRECO} className="rounded-md border bg-muted/30 p-3 sm:col-span-2">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{TITULO_REFERENCIA_PRECO}</p>
      <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
        {itens.map((i) => (
          <div key={i.rotulo} className="flex items-baseline justify-between gap-3 text-sm">
            <dt className="min-w-0 text-muted-foreground">{i.rotulo}</dt>
            <dd className="shrink-0 font-medium tabular-nums">{i.valor}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Seção "Preço" do card REVENDA (ramo `isRevenda` do orquestrador). */
export function PrecoRevendaBloco({ rv, custoReal, piRevenda, draft, blocoMaoObra, obsMaoObra, podeEditarPreco, podeEditarPrecoComprado, podeEditarAtacado: podeEditarAtacadoPerm, veVarejo = true, veAtacado = true, planBloqueado, precoAnterior, onPrecoAnterior, travaVarejo: travaVarejoIntegracao = false, travaPrecoAnterior = false, varejoFechado = false, atacadoFechado = false, versaoAnterior = null, versaoAnteriorCarregando = false, versaoAnteriorErro = false, onTentarVersaoAnterior }: {
  rv: RevendaPlanejamento; custoReal: boolean; piRevenda: PrecoInfo; draft: Draft;
  /** F3.6 (Parte A, opção A do dono) — a MO do comprado entra NO bloco de preço (não é mais seção própria). */
  blocoMaoObra?: ReactNode; obsMaoObra?: ReactNode;
  /** F3.6 (Parte B, ruling 11) — Preço anterior: NULL = automático (P-146/P-158: o da versão anterior; v1 = o varejo gravado); editar =
   *  `criacao_planejamento:preco_venda`; grava no Salvar da página (não pela RPC de preço fixo). */
  podeEditarPreco: boolean; precoAnterior: number | null; onPrecoAnterior: (v: number | null) => void;
  /** P-53 A (fix 1, I-1b/c) — markup atacado/varejo (`salvar_markups_produto_acabado`) e preço fixo
   *  atacado/varejo (`salvar_precos_fixo_produto_acabado`) entram no Salvar único do Sheet (não mais onBlur).
   *  São campos SÓ do Planejamento (nenhum Sheet do Dev antigo os tinha). Sem `podeEditarPlanejamento`, os
   *  4 inputs travam (o slot de M.O., abaixo, fica de fora — é compartilhado, trava própria no orquestrador). */
  planBloqueado: boolean;
  /** EDITAR o VAREJO do comprado (Markup varejo + Preço varejo) = SÓ `criacao_planejamento:preco_venda` (19/nov, uniformizado com o ProdutoCard; o OU antigo
   *  com a página do produto saiu). Soma-se à trava da Integração (`travaVarejo`). */
  podeEditarPrecoComprado: boolean;
  /** Permissão de preço (19/nov): EDITAR o ATACADO é chave PRÓPRIA (`criacao_planejamento:preco_atacado`, `podeEditarPrecoAtacado`), separada do
   *  varejo/`podeEditarPrecoComprado` — gata Markup atacado + Preço atacado. A trava da Integração NÃO muda (atacado livre, inv. 14). */
  podeEditarAtacado: boolean;
  /** Permissão de preço (19/nov): VER varejo e VER atacado são chaves PRÓPRIAS e independentes — sem uma delas, SÓ aquela parte mostra "—"
   *  (nunca o bloco inteiro some). Default true = retrocompatível. */
  veVarejo?: boolean; veAtacado?: boolean;
  /** Integração (F4, D34/R8) — "Preço de venda" marcado trava o VAREJO (Preço varejo + Markup varejo); "Preço anterior"
   *  marcado trava o anterior. Preço atacado e Markup atacado ficam LIVRES (não vão na API). O banco recusa; aqui só desabilita. */
  travaVarejo?: boolean; travaPrecoAnterior?: boolean;
  /** Fechamento de preço (dez/2026, Task 4) — preço varejo / atacado FECHADO: os controles do canal viram só leitura (o banco recusa `preco_fechado`; o Salvar
   *  da revenda nem envia o canal). Varejo soma-se à trava da Integração (`travaVarejo`); atacado soma-se à permissão (`podeEditarAtacado`). */
  varejoFechado?: boolean; atacadoFechado?: boolean;
  /** P-146/P-158 + M4 — mesma regra de PrecoTabela.tsx: v2+ = o VAREJO gravado da versão anterior (vazio = "aguardando
   *  preço da vN"); v1/órfã = o próprio varejo GRAVADO (`draft.preco_venda`, o que o retrato manda). */
  versaoAnterior?: VersaoAnteriorInfo; versaoAnteriorCarregando?: boolean;
  /** I1 (revisão front): falhou SEM dado em cache → mostra a falha + "Tentar de novo" (nunca "…" eterno). */
  versaoAnteriorErro?: boolean; onTentarVersaoAnterior?: () => void;
}) {
  // Canal FECHADO = só leitura (efeito idêntico a uma trava): o varejo some da edição como na trava da Integração; o atacado, como sem a permissão.
  const travaVarejo = travaVarejoIntegracao || varejoFechado;
  const podeEditarAtacado = podeEditarAtacadoPerm && !atacadoFechado;
  const autoAnterior = precoAnteriorAutomatico(versaoAnterior, draft.preco_venda);
  const seloAnterior = seloPrecoAnterior(precoAnterior, autoAnterior);
  const carregandoAnterior = versaoAnteriorCarregando && precoAnterior === null;
  const falhaAnterior = versaoAnteriorErro && precoAnterior === null; // sem o automático: "—" + falha com "Tentar de novo"
  const exibidoAnterior = precoAnteriorExibido(precoAnterior, autoAnterior.valor ?? 0);
  const {
    produtoRevenda, produtoRevendaLoading,
    markupAtacadoInput, setMarkupAtacadoInput, markupVarejoInput, setMarkupVarejoInput,
    precoAtacadoDraft, setPrecoAtacadoDraft, precoVarejoDraft, setPrecoVarejoDraft,
  } = rv;
  return (
              <div className="grid sm:grid-cols-2 gap-3">
                {/* Cadeia íntegra da revenda (base = custo previsto + M.O.; ver `piRevenda`):
                    Custo → Preço (custo × markup da linha) → Preço sugerido (derivado). */}
                {/* Task 10 — os 4 valores abaixo são REFERÊNCIA derivada (não o preço que vale — esse é o dos campos editáveis): painel de
                    leitura (rótulo → valor), não `CampoRO`, que parecia um input editável travado. */}
                <ReferenciaPrecoPainel
                  itens={[
                    { rotulo: custoReal ? "Custo (real)" : "Custo (previsto)", valor: piRevenda.custo > 0 ? brl(piRevenda.custo) : "—" },
                    { rotulo: "Markup (linha)", valor: piRevenda.markupAplicado > 0 ? piRevenda.markupAplicado.toLocaleString("pt-BR") : "—" },
                    { rotulo: "Preço", valor: piRevenda.preco > 0 ? brl(piRevenda.preco) : "—" },
                    { rotulo: "Preço sugerido", valor: piRevenda.sugerido > 0 ? brl(piRevenda.sugerido) : "—" },
                  ]}
                />
                {produtoRevenda ? (
                  <>
                    {/* F3.6 (ruling 11, R17; M2 — revisão Opus fix1): Preço anterior em linha própria, ACIMA dos markups (pedido do dono, Task 10b),
                        logo depois do painel de referência e ANTES do par markup/preço de cada canal (não separa mais cada markup do seu preço); acompanha o VAREJO. */}
                    {!veVarejo ? (
                      // Permissão de preço (19/nov): o Preço anterior é do VAREJO — sem VER varejo mostra "—" (sem input, sem selo/dica que revelam o valor).
                      <div className="sm:col-span-2 sm:max-w-xs"><CampoRO label="Preço anterior" value="—" /></div>
                    ) : podeEditarPreco && !travaPrecoAnterior ? (
                      <div className="grid gap-1 sm:col-span-2">
                        <div className="flex items-center gap-1.5">
                          <Label htmlFor="preco-anterior-revenda">Preço anterior</Label>
                          {!carregandoAnterior && !falhaAnterior && (
                            <StatusBadge tone={seloAnterior.tom} className="rounded-full px-2 py-0.5 normal-case tracking-normal">
                              {seloAnterior.texto}
                            </StatusBadge>
                          )}
                        </div>
                        <div className="flex items-center gap-1 sm:max-w-xs">
                          {/* M3 (fix1) — 44px no celular, como a lixeira de PrecoTabela.tsx. */}
                          <Button type="button" variant="ghost" size="iconSm" className="text-muted-foreground max-sm:h-11 max-sm:w-11" disabled={precoAnterior === null}
                            aria-label="Preço anterior: voltar ao automático" title="Voltar ao automático" onClick={() => onPrecoAnterior(null)}>
                            <RotateCcw className="h-4 w-4" />
                          </Button>
                          <MoneyInput
                            id="preco-anterior-revenda"
                            fixedDecimals
                            aria-label="Preço anterior"
                            className="min-w-0 flex-1"
                            // M1 (fix1) — 0/negativo volta ao automático NA TELA (não só no payload); evita "editado · 0,00".
                            value={carregandoAnterior || falhaAnterior ? "" : exibidoAnterior ?? ""}
                            placeholder={carregandoAnterior ? "…" : (falhaAnterior || autoAnterior.aguardando) && precoAnterior === null ? "—" : "ex. 0,00"}
                            data-colab-path="preco_anterior"
                            data-corvo-alvo="preco_anterior_preenchido"
                            onChange={(e) => onPrecoAnterior(precoAnteriorOuNull(e.target.value))}
                          />
                        </div>
                        <p className="text-xs text-muted-foreground">{precoAnterior !== null ? DICA_PRECO_ANTERIOR_EDITADO : carregandoAnterior ? "…" : falhaAnterior && onTentarVersaoAnterior ? <FalhaVersaoAnterior onTentar={onTentarVersaoAnterior} /> : dicaPrecoAnterior(autoAnterior)}</p>
                      </div>
                    ) : (
                      <div className="sm:col-span-2 sm:max-w-xs">
                        <div className="flex items-center gap-1.5">
                          <CampoRO label="Preço anterior" value={carregandoAnterior ? "…" : falhaAnterior ? "—" : exibidoAnterior != null ? brl(exibidoAnterior) : "—"} />
                          {falhaAnterior && onTentarVersaoAnterior && <FalhaVersaoAnterior onTentar={onTentarVersaoAnterior} />}
                          {!carregandoAnterior && !falhaAnterior && (
                            <StatusBadge tone={seloAnterior.tom} className="rounded-full px-2 py-0.5 normal-case tracking-normal">
                              {seloAnterior.texto}
                            </StatusBadge>
                          )}
                          {/* Ruling da revisão (Task 21): travado + automático — mesmo aviso de PrecoTabela.tsx. */}
                          {travaPrecoAnterior && precoAnterior === null && !carregandoAnterior && !falhaAnterior && (
                            <InfoHover ariaLabel="Preço anterior travado pela Integração">
                              <p>{hoverPrecoAnteriorTravado(autoAnterior)}</p>
                            </InfoHover>
                          )}
                        </div>
                      </div>
                    )}
                    {!veAtacado ? <CampoRO label="Markup atacado" value="—" /> : (
                    <div className="grid gap-1">
                      <Label>Markup atacado</Label>
                      <div className="relative">
                        {/* value = markup EFETIVO (gravado OU derivado do preço — re-semeado no topo). Só RASCUNHO: o Salvar do Sheet grava
                            (`payloadRevendaParaSalvar`; editar markup limpa o preço fixo do canal no servidor → preço deriva). */}
                        <NumberInput
                          blankZero
                          placeholder="ex. 2,50"
                          className="pr-6"
                          value={markupAtacadoInput ?? 0}
                          // Task 3 (Salvar por card): só rascunho — o Salvar do Sheet grava (payloadRevendaParaSalvar). Trava SÓ do Planejamento.
                          // Permissão de preço (19/nov): EDITAR atacado = chave PRÓPRIA (`podeEditarAtacado`), não mais o OU do comprado.
                          disabled={planBloqueado || !podeEditarAtacado}
                          onChange={(e) => setMarkupAtacadoInput(Number(e.target.value) > 0 ? Number(e.target.value) : null)}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">×</span>
                      </div>
                    </div>
                    )}
                    {!veVarejo ? <CampoRO label="Markup varejo" value="—" /> : (
                    <div className="grid gap-1">
                      <Label>Markup varejo</Label>
                      <div className="relative">
                        <NumberInput
                          blankZero
                          placeholder="ex. 2,50"
                          className="pr-6"
                          value={markupVarejoInput ?? 0}
                          // P-53 A (fix 1, I-1b): mesma trava do markup atacado acima + Integração (D34/R8).
                          disabled={planBloqueado || !podeEditarPrecoComprado || travaVarejo}
                          onChange={(e) => setMarkupVarejoInput(Number(e.target.value) > 0 ? Number(e.target.value) : null)}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">×</span>
                      </div>
                    </div>
                    )}
                    {/* Preços EDITÁVEIS = preço FIXO (set/2026, sem derivar do markup): o que se EXIBE
                        em repouso é o preço REAL do modelo (`draft.preco_atacado`/`preco_venda`, já
                        fixo-ou-derivado pelo servidor) — NÃO mais o derivado do markup, que mostraria
                        valor errado quando há preço fixo. onChange só guarda o texto num rascunho local;
                        o Salvar do Sheet manda o número EXATO à RPC `salvar_precos_fixo_...`, tocando
                        SÓ o canal que mudou. Vazio/≤0 = null = DESTRAVA (volta a derivar do markup). */}
                    {!veAtacado ? <CampoRO label="Preço atacado" value="—" /> : (
                    <div className="grid gap-1">
                      <Label>Preço atacado</Label>
                      <MoneyInput
                        fixedDecimals
                        value={precoAtacadoDraft}
                        placeholder="ex. 0,00"
                        // Task 3 (Salvar por card): só rascunho — o Salvar do Sheet grava (preço fixo).
                        // Permissão de preço (19/nov): EDITAR atacado = chave PRÓPRIA (`podeEditarAtacado`), não mais o OU do comprado.
                        disabled={planBloqueado || !podeEditarAtacado}
                        data-corvo-alvo="preco_atacado_preenchido"
                        onChange={(e) => setPrecoAtacadoDraft(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
                      />
                    </div>
                    )}
                    {!veVarejo ? <CampoRO label="Preço varejo" value="—" /> : (
                    <div className="grid gap-1">
                      <Label>Preço varejo</Label>
                      <MoneyInput
                        fixedDecimals
                        value={precoVarejoDraft}
                        placeholder="ex. 0,00"
                        // P-53 A (fix 1, I-1c): mesma trava do preço atacado acima + Integração (D34/R8).
                        disabled={planBloqueado || !podeEditarPrecoComprado || travaVarejo}
                        onChange={(e) => setPrecoVarejoDraft(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
                      />
                    </div>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground sm:col-span-2">
                    {produtoRevendaLoading ? "Carregando…" : "Crie o produto acabado (abaixo) para definir os markups de preço."}
                  </p>
                )}
                {/* F3.6 (R17) — M.O. no fim do bloco de preço da revenda (a revenda não tem parte "Custos" depois dos preços). */}
                {blocoMaoObra && (
                  <div className="space-y-2 border-t pt-3 sm:col-span-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Mão de obra</p>
                    {blocoMaoObra}
                    {obsMaoObra}
                  </div>
                )}
              </div>
  );
}

/** Seção "Produto Acabado" do card revenda: vínculo (atalho ⧉) ou "Criar produto acabado". */
export function ProdutoAcabadoSecao({ rv, contexto, modeloId, navigate, numero, podeAcoesPlanejamento }: {
  rv: RevendaPlanejamento; contexto: ContextoDetalhe; modeloId: string | null;
  navigate: ReturnType<typeof useNavigate>; numero?: number;
  /** P-53 A (fix 1, I-1d) — criar o espelho Produto Acabado é ação de ciclo do Planejamento (mesma família de
   *  Excluir/Duplicar/Lançar); sem a permissão, o botão nem aparece (como as demais ações escondidas). */
  podeAcoesPlanejamento: boolean;
}) {
  const { produtoRevenda, produtoRevendaLoading, criarProdutoAcabado } = rv;
  return (
            <Secao id="produto_acabado" titulo="Produto Acabado" numero={numero} defaultOpen={false}>
              {produtoRevendaLoading ? (
                <p className="text-sm text-muted-foreground">Carregando…</p>
              ) : produtoRevenda ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm text-muted-foreground">Este modelo está vinculado a um produto de revenda.</p>
                  {mostraVerNoProdutoAcabado(contexto) && (
                    <Button
                      type="button" variant="outline" size="sm" className="ml-auto gap-1.5"
                      onClick={() => navigate({ to: "/criacao/produto-acabado", search: produtoRevenda.colecao_id ? ({ colecao: produtoRevenda.colecao_id } as any) : ({} as any) })}
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Ver no Produto Acabado
                    </Button>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm text-muted-foreground">Nenhum produto de revenda vinculado ainda.</p>
                  {podeAcoesPlanejamento && (
                    <Button
                      type="button" variant="outline" size="sm" className="ml-auto gap-1.5"
                      onClick={() => criarProdutoAcabado.mutate()}
                      disabled={criarProdutoAcabado.isPending || !modeloId}
                    >
                      <PackagePlus className="h-3.5 w-3.5" /> Criar produto acabado
                    </Button>
                  )}
                </div>
              )}
            </Secao>
  );
}

/** F3.4 — Seção "Produto Importado" do card importado (espelho da "Produto Acabado"): vínculo + atalho ⧉. Sem botão de criar —
 *  o Salvar cria o produto sozinho (plano F3.4 D1). MESMA chave de seção `produto_acabado` (numeração/abertura). */
export function ProdutoImportadoSecao({ gc, numero, navigate }: {
  gc: GradeComprado; numero?: number; navigate: ReturnType<typeof useNavigate>;
}) {
  return (
            <Secao id="produto_acabado" titulo="Produto Importado" numero={numero} defaultOpen={false}>
              {/* Fix minors (item 3) — ganha o MESMO ramo de erro do `GradeRevendaSecao` (Fix round T7, M1): sem ele,
                  a query de `gc.produto` falhando caía direto no ramo "sem produto ainda" (`!gc.produto`) — texto
                  errado (convida a "salvar para criar" quando na verdade é a CONSULTA que falhou, não "não existe
                  ainda"; um Salvar nesse estado tentaria criar um 2º produto por cima de um que pode já existir). */}
              {gc.produtoLoading ? (
                <p className="text-sm text-muted-foreground">Carregando…</p>
              ) : gc.produtoError ? (
                <p className="text-sm text-destructive">Não foi possível carregar o produto vinculado. Recarregue o card e tente de novo.</p>
              ) : gc.produto ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm text-muted-foreground">Este modelo está vinculado a um produto importado.</p>
                  <Button
                    type="button" variant="outline" size="sm" className="ml-auto gap-1.5"
                    onClick={() => navigate({ to: "/criacao/produto-importado", search: gc.produto?.colecao_id ? ({ colecao: gc.produto.colecao_id } as any) : ({} as any) })}
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Ver no Produto Importado
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Nenhum produto importado vinculado ainda. Ao salvar (com Grupo e Categoria preenchidos), o sistema cria o produto no Produto Importado — câmbio, variantes e etapas você completa lá.
                </p>
              )}
            </Secao>
  );
}

/** Seção "Grade" cor×tamanho do card COMPRADO (revenda e importado — F3.4, decisão F3 #4: a fonte ÚNICA da grade do
 *  comprado). Edita o rascunho de `useGradeComprado`; o Salvar grava (revenda: `salvar_grade_revenda`; importado: junto
 *  com o BOM — plano F3.4 §3). `motivoSomenteLeitura`: texto do porquê de não editar (ou null = editável). */
export function GradeRevendaSecao({ gc, numero, selo, motivoSomenteLeitura = null, motivoSemProduto = null, tamanhoTipo, avisoGradeLacrada = null }: {
  gc: GradeComprado; numero?: number; selo?: ReactNode; motivoSomenteLeitura?: string | null;
  /** Lacrado (dez/2026, Task 6) — o card está FECHADO: a grade cor × tamanho do comprado fica travada (campos desabilitados E o handler barra) e este texto aparece no lugar do motivo. Separado do
   *  `motivoSomenteLeitura` de propósito: aquele também alimenta o texto do "sem produto vinculado". `null`/omitido = comportamento de sempre. */
  avisoGradeLacrada?: string | null;
  /** Fix minors (M1) — motivo do "sem produto vinculado" QUANDO ele realmente impede criar o produto por aqui (ex.:
   *  ficha travada no importado). `null`/omitido = mantém o texto genérico "salve para criar" — cobre o caso comum
   *  (card recém-criado, sem OC ainda) E a troca de Origem pendente (é O PRÓPRIO Salvar do Planejamento que cria o
   *  produto ali, sem depender do Dev — mostrar "editar a grade" seria enganoso, ver `PlanejamentoDetail.tsx`). */
  motivoSemProduto?: string | null;
  /** P-120 A (plano `2026-09-29-tamanho-em`, Tarefa 7; fix M-3 da revisão) — "Tamanho em" do rascunho
   *  (`draft.tamanho_tipo`): o cabeçalho da grade mostra o LADO escolhido (`tamanhosVisiveis`) em vez da chave
   *  cheia ("34|PPP"), e um par `36|PP` + um solto `PP` deixam de repetir "PP" 2× (M-3: antes só trocava o
   *  RÓTULO, sem filtrar — `tamanhosRevenda` continua sendo a lista completa de `useGradeComprado`; aqui é só
   *  QUAIS colunas renderizam. A CHAVE que `setCelulaGradeRevenda`/`gradeRevenda` usa nunca muda (ressalva #3:
   *  filtro de exibição nunca reduz o que é gravado). */
  tamanhoTipo?: TamanhoTipo | null;
}) {
  const {
    origem, produto, produtoLoading, produtoError, gradeRevenda, variantesRevenda, tamanhosRevenda,
    setCelulaGradeRevenda, totalLinhaRevenda, totalColunaRevenda, totalGeralRevenda,
  } = gc;
  const tela = origem === "importado" ? "Produto Importado" : "Produto Acabado";
  // E2 — QUEM MANDA NA GRADE: com OC encomendada, item recebido (ou CQ confirmado) ou leitura que falhou/ainda carregando, a grade é SÓ LEITURA (o motivo da OC vale
  // mais que o do custo fechado: "reabra o custo" não adianta quando a OC é que manda). `gc.dono` ausente (chamador antigo) = livre.
  const dono = gc.dono ?? DONO_LIVRE;
  const motivoDono = dono.estado === "oc" ? textoAvisoGradePelaOc(dono.ocNumero)
    : dono.estado === "real" ? TEXTO_GRADE_REAL_EXISTE
      : dono.estado === "erro" ? TEXTO_NAO_CARREGOU_GRADE
        : dono.estado === "carregando" ? "Carregando…" : null;
  const motivoEfetivo = motivoDono ?? motivoSomenteLeitura;
  const travada = !!motivoEfetivo || !!avisoGradeLacrada;
  // Fix M-3 — mesma receita do `ModeloGradeSection` (M-1): `comValor` ACUMULATIVO (nunca encolhe durante a
  // sessão) evita que uma célula esmaecida desmonte no meio da digitação (Backspace até 0). Sem `tamanhoTipo`,
  // `colunasRevenda` cai de volta em `tamanhosRevenda` cheio (byte a byte o de antes desta fix).
  const comValorAcumuladoRef = useRef<Set<string>>(new Set());
  const comValorRevenda = useMemo(() => {
    const s = comValorAcumuladoRef.current;
    for (const t of tamanhosRevenda) {
      for (const v of variantesRevenda) if (Number(gradeRevenda[v.ordem]?.[t]) > 0) { s.add(t); break; }
    }
    return new Set(s);
  }, [tamanhosRevenda, variantesRevenda, gradeRevenda]);
  const colunasRevenda = tamanhoTipo
    ? tamanhosVisiveis(tamanhosRevenda, tamanhoTipo, comValorRevenda)
    : tamanhosRevenda.map((t) => ({ chave: t, rotulo: t, esmaecido: false }));
  return (
            <Secao id="grade_revenda" titulo="Grade" numero={numero} selo={selo} defaultOpen={false}>
              {/* Fix round T7 (M1) — esta seção NÃO tinha o ramo `produtoLoading`/erro (só `ProdutoImportadoSecao`
                  tinha, ~:171); acrescentado no MESMO padrão: "Carregando…" enquanto a query de `useGradeComprado`
                  não resolveu, e um texto PT distinto em caso de FALHA (a query lançou) — "sem produto" (não
                  carregando, sem erro, `produto===null`) é um estado válido (card ainda sem OC), diferente de "a
                  busca falhou" (precisa recarregar, não criar). */}
              {produtoLoading ? (
                <p className="text-sm text-muted-foreground">Carregando…</p>
              ) : produtoError ? (
                <p className="text-sm text-destructive">Não foi possível carregar o produto vinculado. Recarregue o card e tente de novo.</p>
              ) : !produto ? (
                // Fix round T7 (M3a) — `gc.origem` é a origem SALVA (o produto lido é dela); com o RASCUNHO trocado
                // pra outra origem (Select ainda não salvo), `{tela}` ficaria errado ("Produto Acabado" quando o
                // usuário está prestes a virar Importado, por ex.).
                // Fix minors (M1, revisão pós-T7) — `motivoSomenteLeitura` cobria ESSE caso, mas também o de ficha
                // travada no importado (enviado à Explosão / sem permissão do Dev) — aí o texto virava "Card enviado
                // à Explosão: a grade do importado trava junto com a ficha…", que fala de EDITAR uma grade que ainda
                // nem existe (sem produto, não há grade pra travar). `motivoSemProduto` (calculado no orquestrador)
                // só chega preenchido quando o motivo REALMENTE impede criar o produto por aqui: a troca de Origem
                // pendente NÃO conta (é o PRÓPRIO Salvar do Planejamento que cria o produto, sem depender do Dev) —
                // nesse caso mantém o "salve para criar" genérico, como no card recém-criado sem OC.
                <p className="text-sm text-muted-foreground">
                  {motivoSemProduto ?? `Este card ainda não tem produto vinculado. Salve o card (com Grupo e Categoria) para o sistema criá-lo no ${tela}.`}
                </p>
              ) : variantesRevenda.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  O produto vinculado ainda não tem variantes de cor — cadastre-as no {tela}.
                </p>
              ) : tamanhosRevenda.length === 0 || (gc.semProporcao === true && !travada) ? (
                <p className="text-sm text-muted-foreground">{TEXTO_SEM_PROPORCAO}</p>
              ) : (
                <>
                  {motivoEfetivo && <p data-testid="aviso-dono-grade" className={`text-xs ${dono.estado === "erro" ? "text-destructive" : "text-muted-foreground"}`}>{motivoEfetivo}</p>}
                  {/* E2 — custo fechado: a mudança feita na OC não chegou ao card (nem ao produto) e só chega quando o custo for reaberto. */}
                  {dono.custoFechado && gc.ocDifere === true && <p data-testid="aviso-oc-difere-custo-fechado" className="text-xs text-[var(--tone-warning-fg)]">{TEXTO_OC_DIFERE_CUSTO_FECHADO}</p>}
                  {/* Quem só lê a grade (`motivoEfetivo`) já vê o motivo dela; "reabra o lacrado" só serve a quem editaria. A trava (fieldset) vale para todos. */}
                  {avisoGradeLacrada && !motivoEfetivo && <p data-testid="aviso-grade-lacrada" className="text-xs text-muted-foreground">{avisoGradeLacrada}</p>}
                  <fieldset disabled={travada} className="contents">
                    <div className="overflow-x-auto rounded-md border">
                      <table className="w-full text-sm">
                        <thead className="bg-muted/50 text-left">
                          <tr>
                            <th className="px-3 py-2">Variante</th>
                            {colunasRevenda.map(({ chave: t, rotulo, esmaecido }) => (
                              <th key={t} className={`px-3 py-2 text-right ${esmaecido ? "opacity-50" : ""}`}>
                                {rotulo}
                              </th>
                            ))}
                            <th className="px-3 py-2 text-right font-semibold">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {variantesRevenda.flatMap((v) => {
                            // E2 — a linha desta cor segue a proporção do produto? (mesma regra do banco; só avisa quando dá para editar)
                            const conf = !travada && gc.proporcao && gc.semProporcao !== true ? linhaNaProporcao(gc.acessorio === true, gc.proporcao, gradeRevenda[v.ordem] ?? {}) : null;
                            const fora = !!conf && !conf.ok;
                            const sugestao = fora ? conf!.esperado : null;
                            const linhas = [(
                            <tr key={v.ordem} className={`border-t ${fora ? "bg-[var(--tone-warning-bg)]/40" : ""}`}>
                              <td className="px-3 py-2">{varianteLabel({ cor: v.cor?.nome, apelido: v.apelido?.nome })}</td>
                              {colunasRevenda.map(({ chave: t, esmaecido }) => (
                                <td key={t} className={`px-3 py-1.5 text-right ${esmaecido ? "opacity-50" : ""}`}>
                                  <NumberInput
                                    integer
                                    blankZero
                                    placeholder="ex. 0"
                                    className="h-8 w-20 text-right ml-auto"
                                    value={gradeRevenda[v.ordem]?.[t] ?? 0}
                                    data-colab-path={`grade-revenda:${v.ordem}:${t}`}
                                    onChange={(e) => { if (travada) return; setCelulaGradeRevenda(v.ordem, t, Number(e.target.value) || 0); }}
                                  />
                                </td>
                              ))}
                              {/* E2 — o TOTAL da cor é um campo: digitar refaz a linha inteira pela proporção do produto (maior resto). Só leitura, mostra o número. */}
                              {!travada && typeof gc.setTotalLinhaRevenda === "function" && gc.semProporcao !== true ? (
                                <td className="px-3 py-1.5 text-right">
                                  <NumberInput
                                    integer
                                    blankZero
                                    placeholder="ex. 0"
                                    aria-label={`Total da cor ${varianteLabel({ cor: v.cor?.nome, apelido: v.apelido?.nome })}`}
                                    className="h-8 w-20 text-right ml-auto font-medium"
                                    value={totalLinhaRevenda(v.ordem)}
                                    data-colab-path={`grade-revenda-total:${v.ordem}`}
                                    onChange={(e) => { if (travada) return; gc.setTotalLinhaRevenda!(v.ordem, Number(e.target.value) || 0); }}
                                  />
                                </td>
                              ) : (
                                <td className="px-3 py-2 text-right font-medium tabular-nums">{totalLinhaRevenda(v.ordem)}</td>
                              )}
                            </tr>
                            )];
                            if (fora) {
                              const soma = Object.values(sugestao ?? {}).reduce((a, b) => a + b, 0);
                              linhas.push(
                                <tr key={`${v.ordem}-proporcao`} data-testid="aviso-proporcao">
                                  <td colSpan={colunasRevenda.length + 2} className="px-3 pb-2 text-xs text-[var(--tone-warning-fg)]">
                                    A linha desta cor não segue a proporção do produto.
                                    {sugestao && soma > 0 ? ` Para ${soma} peças a linha certa é: ${textoLinha(sugestao, colunasRevenda.map((c) => ({ chave: c.chave, rotulo: c.rotulo })))}.` : ""}
                                    {sugestao && soma > 0 && typeof gc.setLinhaGradeRevenda === "function" && (
                                      <Button type="button" variant="outline" size="sm" className="ml-2 h-6 px-2 text-xs" onClick={() => gc.setLinhaGradeRevenda!(v.ordem, sugestao)}>
                                        Usar sugestão
                                      </Button>
                                    )}
                                  </td>
                                </tr>,
                              );
                            }
                            return linhas;
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="border-t bg-muted/30 font-medium">
                            <td className="px-3 py-2">Total</td>
                            {colunasRevenda.map(({ chave: t, esmaecido }) => (
                              <td key={t} className={`px-3 py-2 text-right tabular-nums ${esmaecido ? "opacity-50" : ""}`}>{totalColunaRevenda(t)}</td>
                            ))}
                            <td className="px-3 py-2 text-right tabular-nums">{totalGeralRevenda}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </fieldset>
                  {dono.estado === "real" && <GradePlanejadaRealBloco gc={gc} colunas={colunasRevenda.map((c) => ({ chave: c.chave, rotulo: c.rotulo }))} />}
                </>
              )}
            </Secao>
  );
}

/** E2 — grade já RECEBIDA (ou CQ confirmado): a planejada não muda mais; mostra "Planejada / Real" por cor × tamanho. A real vem do CAD (`cad_grades.grades_reais`); sem lançamento, "—". */
function GradePlanejadaRealBloco({ gc, colunas }: { gc: GradeComprado; colunas: { chave: string; rotulo: string }[] }) {
  // A real vem SÓ do CAD (`cad_grades.grades_reais`, a mesma que o servidor usa — Ruling T9-b/T9-h). Sem real lançada no CAD, não se inventa pela OC: mostra "—" e o texto de "ainda não foi lançada".
  const real = gc.gradeReal ?? {};
  const temReal = Object.keys(real).length > 0;
  // Ruling da revisão final: a cor SEM real lançada no CAD (o `gradeRealDoCad` só traz as cores com `grade_total_real` preenchido) mostra "—" mesmo quando OUTRAS cores já têm — "0" diria "recebi zero".
  const corTemReal = (ordem: number) => real[ordem] !== undefined;
  const algumaCorSemReal = temReal && gc.variantesRevenda.some((v) => !corTemReal(v.ordem));
  const somaPlan = (ordem: number) => colunas.reduce((s, c) => s + (Number(gc.gradeRevenda[ordem]?.[c.chave]) || 0), 0);
  const somaReal = (ordem: number) => colunas.reduce((s, c) => s + (Number(real[ordem]?.[c.chave]) || 0), 0);
  return (
    <div className="space-y-1" data-testid="bloco-planejada-real">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Planejada × Real</p>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="px-3 py-2">Variante</th>
              {colunas.map((c) => <th key={c.chave} className="px-3 py-2 text-right">{c.rotulo}</th>)}
              <th className="px-3 py-2 text-right font-semibold">Total</th>
            </tr>
          </thead>
          <tbody>
            {gc.variantesRevenda.map((v) => (
              <tr key={v.ordem} className="border-t">
                <td className="px-3 py-2">{varianteLabel({ cor: v.cor?.nome, apelido: v.apelido?.nome })}</td>
                {colunas.map((c) => (
                  <td key={c.chave} className="px-3 py-2 text-right tabular-nums">
                    {Number(gc.gradeRevenda[v.ordem]?.[c.chave]) || 0} / {corTemReal(v.ordem) ? (Number(real[v.ordem]?.[c.chave]) || 0) : "—"}
                  </td>
                ))}
                <td className="px-3 py-2 text-right font-medium tabular-nums">{somaPlan(v.ordem)} / {corTemReal(v.ordem) ? somaReal(v.ordem) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">Cada número mostra planejada / real.{!temReal ? " A grade real ainda não foi lançada." : algumaCorSemReal ? " “—” = grade real ainda não lançada nesta cor." : ""}</p>
    </div>
  );
}
