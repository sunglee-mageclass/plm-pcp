// Seção 1 "Informações Gerais do Produto" do detalhe do Planejamento. Extraída na F3.0 (set/2026)
// de `PlanejamentoDetail.tsx` SEM mudança de comportamento: o JSX abaixo foi MOVIDO como estava; o
// estado continua no orquestrador e chega por props com os MESMOS nomes. F3.1: "Descrição do produto" no
// fim da seção (último campo, largura total) e "— Nenhum —" no Estilista.
// Dez/2026 (Status/Lacrado): L1 = Status · Lacrado · Estilista · Origem (4 células; Status com 4 opções, SÓ do Planejamento).
// Dez/2026 (Lacrado, Task 6): o Select Não/Sim virou o botão Fechar/Reabrir (`LacradoBotao`, slot `lacradoCelula`, permissão própria) e, com o card FECHADO, o Status vira
// uma caixa de leitura "Lacrado" (derivado — `rotuloStatusExibido`; o status gravado não muda). `lacrado` saiu do Draft: a célula mora FORA do fieldset do Planejamento.
// F3.6 (Parte B — spec 2026-09-25 §5.1): L1 Status | Estilista | Origem · L2 Nome do Modelo (50%) | Versão (25%) | NCM do
// Produto (25%) · L3 Grupo · Categoria · Sub 1 · Sub 2 · L4 Título para a página (automático / editado / ↺) · L5 Descrição ·
// L6 Peso (kg) | Comprimento | Largura | Altura (cm). Os mesmos campos no Dialog "Novo Modelo" (ruling 8).
// 11/dez/2026 (Lançamento configurável): a antiga seção "Coleção" entrou aqui como L3b — Coleção · Subcoleção · Linha · Lançamento / Mês · Ano,
// logo depois da L3 e antes do Título (L4); o bloco chega pelo slot `colecaoCampos` (`ColecaoCampos`).
import type { Dispatch, SetStateAction } from "react";
import { RotateCcw } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/shared/NumberInput";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { rotuloStatusExibido } from "@/lib/status-planejamento";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFieldLabels } from "@/hooks/useFieldLabels";
import { STATUS_OPTS, type Opt, type CatOpt, type SubOpt, type Draft } from "@/components/planejamento/modelo-shared";
import { Secao, FieldText, FieldSelect } from "@/components/planejamento/planejamento-detail/campos";
import type { OpcaoOrigem } from "@/components/planejamento/planejamento-detail/comprado";
import { InfoHover } from "@/components/shared/InfoHover";
import { numeroDoInput } from "@/components/planejamento/planejamento-detail/helpers";
import { aoColarNcm, filtrarNcm, ncmMudouInvalido, MSG_NCM_INVALIDO, PLACEHOLDER_NCM } from "@/lib/ncm";
import { tituloAoDigitar, tituloAoSair, tituloExibido } from "@/lib/titulo-pagina";
import { hoverTituloHerdado, seloTitulo, tituloAutomatico as tituloAutomaticoDe, type VersaoAnteriorInfo } from "@/lib/versao-anterior";
import { FalhaVersaoAnterior } from "@/components/shared/FalhaVersaoAnterior";
import { KeywordsCampo } from "@/components/planejamento/planejamento-detail/KeywordsCampo";

/** "i" ao lado de "Origem" com o motivo de cada opção travada — opções com o MESMO motivo (ex.: edição pendente)
 *  saem numa linha só ("Revenda, Importado: …"). Sem opção travada ⇒ não renderiza nada. */
function MotivosOrigemInfo({ opcoes }: { opcoes: OpcaoOrigem[] }) {
  const porMotivo = new Map<string, string[]>();
  for (const o of opcoes) {
    if (!o.disabled || !o.motivo) continue;
    porMotivo.set(o.motivo, [...(porMotivo.get(o.motivo) ?? []), o.label]);
  }
  if (porMotivo.size === 0) return null;
  return (
    <InfoHover ariaLabel="Por que algumas origens estão travadas?">
      {[...porMotivo].map(([motivo, labels]) => (
        <p key={motivo}><span className="font-semibold">{labels.join(", ")}:</span> {motivo}</p>
      ))}
    </InfoHover>
  );
}

// L6 (ruling 2 + R4): MoneyInput limita as casas NA DIGITAÇÃO (3 no peso, 2 nas medidas) e emite "" quando vazio (NULL = vazio
// com placeholder — ui-padroes §D); o NumberInput viraria "0" (0 é medida válida) e não limita casas.
const MEDIDAS = [
  { key: "peso_kg", label: "Peso (kg)", casas: 3, placeholder: "ex. 0,000" },
  { key: "comprimento_cm", label: "Comprimento (cm)", casas: 2, placeholder: "ex. 0,00" },
  { key: "largura_cm", label: "Largura (cm)", casas: 2, placeholder: "ex. 0,00" },
  { key: "altura_cm", label: "Altura (cm)", casas: 2, placeholder: "ex. 0,00" },
] as const;
type ChaveMedida = (typeof MEDIDAS)[number]["key"];
const comMedida = (d: Draft, k: ChaveMedida, v: number | null): Draft => {
  const out = { ...d };
  out[k] = v;
  return out;
};

export function InfoGeraisSecao({
  draft, setDraftTracked, grupoSel, setGrupoSel, grupos, categorias, estilistas, sub1Opts, sub2Opts, fl, numero, selo, origemOpcoes,
  nomeLoja, planBloqueado, compartilhadoBloqueado, travaIntegracao, ncmServidor = null, versaoAnterior = null, versaoAnteriorCarregando = false,
  versaoAnteriorErro = false, onTentarVersaoAnterior,
  keywordsLoja = null, keywordsLojaPronto = false, keywordsLojaErro = false, keywordsLojaTentando = false, onRecarregarKeywordsLoja,
  colecaoCampos, lacrado = false, lacradoCelula, statusDesenvolvimento = null, avisoExpTrava, cqMedidas,
}: {
  /** Lacrado (Task 6) — o card está FECHADO: o Status vira leitura ("Lacrado", ou "Reprovado" se for o caso). */
  lacrado?: boolean;
  /** Lacrado (Task 6) — o botão Fechar/Reabrir (`LacradoBotao`); fica FORA do fieldset do Planejamento (o botão tem permissão e motivo próprios). Ausente = a célula não aparece (ex.: card novo). */
  lacradoCelula?: React.ReactNode;
  /** Etapa do kanban SALVA (`modelos.status_desenvolvimento`; não está no Draft): card lacrado e reprovado só no kanban mostra "Reprovado" (Reprovado vence o lacre). */
  statusDesenvolvimento?: string | null;
  draft: Draft;
  setDraftTracked: Dispatch<SetStateAction<Draft>>;
  grupoSel: string | null;
  setGrupoSel: Dispatch<SetStateAction<string | null>>;
  grupos: Opt[];
  categorias: CatOpt[];
  estilistas: Opt[];
  sub1Opts: SubOpt[];
  sub2Opts: SubOpt[];
  fl: ReturnType<typeof useFieldLabels>;
  /** F3.3 — numeração e selo da seção (orquestrador). */
  numero?: number;
  selo?: React.ReactNode;
  /** F3.4 — opções do Select "Origem" (com "Importado" pelo módulo; troca travada pelas regras da D1 — `opcoesOrigem`). */
  origemOpcoes: OpcaoOrigem[];
  /** F3.6 — `tenants.nome` (a MARCA da loja — ruling 1) p/ o Título automático; null enquanto carrega (título sem " | "). */
  nomeLoja: string | null;
  /** P-53 A — campos que SÓ o Sheet antigo do Planejamento editava: Status, Origem, Versão, NCM, Título para a
   *  página, Peso/Comprimento/Largura/Altura, Descrição do produto (fix 1, m-4: o Dev antigo nunca teve esse campo). */
  planBloqueado: boolean;
  /** P-53 A — campos que os DOIS Sheets antigos editavam: Nome, Estilista, Grupo/Categoria/Subcategorias. */
  compartilhadoBloqueado: boolean;
  /** Integração (F4) — colunas travadas pelo produto integrável/integrado (o banco recusa; aqui só desabilita). */
  travaIntegracao?: ReadonlySet<string>;
  /** NCM como está no SERVIDOR (base do rascunho; null no card novo): o aviso "8 números" só aparece se a pessoa MUDOU o NCM e ele não
   *  fecha 8 — um NCM antigo curto/com ponto que ela não tocou não acusa nada (e salvar outro campo continua funcionando). */
  ncmServidor?: string | null;
  /** P-155 B + R4 — a versão anterior do card (RPC `modelos_versao_anterior`, pela versão SALVA); null = v1/órfã. */
  versaoAnterior?: VersaoAnteriorInfo;
  /** v2+ com a versão anterior ainda carregando: o Título fica desabilitado — sem o herdado, o "digitou igual ao
   *  automático → volta a automático" compararia com o valor errado (R4). */
  versaoAnteriorCarregando?: boolean;
  /** I1 (revisão front): a RPC falhou SEM dado em cache — o Título segue bloqueado (mesmo motivo R4), com a falha e
   *  "Tentar de novo" ao lado do rótulo (nunca um "carregando" eterno). Com dado em cache, isto é false. */
  versaoAnteriorErro?: boolean;
  onTentarVersaoAnterior?: () => void;
  /** Keywords (SEO) — padrão da loja (`useKeywordsLoja`); o campo só destrava quando `keywordsLojaPronto` (Review Focus 2). */
  keywordsLoja?: string | null;
  keywordsLojaPronto?: boolean;
  keywordsLojaErro?: boolean;
  keywordsLojaTentando?: boolean;
  onRecarregarKeywordsLoja?: () => void;
  /** Slot dos 6 campos de Coleção (`ColecaoCampos`), entre as Subcategorias e o Título para a página. Ausente = a seção não os mostra. */
  colecaoCampos?: React.ReactNode;
  /** Deploy F / 71º — o aviso âmbar "recebimento confirmado na Expedição" (com o atalho), no topo da seção; ausente = nada. */
  avisoExpTrava?: React.ReactNode;
  /** Pós-F — o bloco SÓ LEITURA "Medidas do CQ do PCP" (`CqMedidasBloco`), no FIM da seção, depois do Peso/Comprimento/Largura/Altura e FORA do fieldset deles. Ausente = nada (card novo, Desenvolvimento, Integração…: `mostraMedidasCq`). */
  cqMedidas?: React.ReactNode;
}) {
  const trava = travaIntegracao ?? new Set<string>();
  const ncmInvalido = ncmMudouInvalido(draft.ncm, ncmServidor);
  // P-155 B + R4: o automático da v2+ é o título EFETIVO da versão anterior (herdado, recursivo); na v1/órfã, o
  // calculado do Nome do RASCUNHO + a loja (como sempre). O colapso "digitou igual ao automático" compara com ESTE valor —
  // na v2+, digitar o título "próprio" (calculado do Nome dela) fica DIGITADO (não some em silêncio).
  const autoTitulo = tituloAutomaticoDe(versaoAnterior, draft.nome, nomeLoja);
  const tituloCalculado = autoTitulo.valor;
  const tituloAutomatico = draft.titulo_pagina === null;
  const hoverHerdado = hoverTituloHerdado(autoTitulo);
  const semVersaoAnterior = versaoAnteriorCarregando || versaoAnteriorErro; // sem o herdado: bloqueia o Título
  return (
          <Secao id="info" titulo="Informações Gerais do Produto" numero={numero} selo={selo}>
            {avisoExpTrava}
            {/* L1: Status · Lacrado · Estilista · Origem (F3.6: o Nome foi para a L2; dez/2026: Lacrado). P-53 A: Status/Lacrado/Origem
                são SÓ do Planejamento; Estilista é COMPARTILHADO (o Dev também grava). 1 coluna no celular, 2 no sm, 4 no lg.
                `items-start`: a célula do Lacrado é mais alta (motivo / "Fechado por…" embaixo do botão) e a grade esticava as outras;
                cada `grid gap-1` repartia a sobra entre rótulo e caixa e os selects desciam em relação ao botão. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 items-start gap-3">
              <fieldset disabled={planBloqueado} className="contents">
                <div className="grid gap-1">
                  <Label>Status</Label>
                  {lacrado ? (
                    // Card fechado: o status é "Lacrado" (derivado; reprovado vence) e só muda reabrindo. Caixa de leitura no tamanho do Select.
                    <div data-testid="status-lacrado-leitura" className="flex h-9 items-center rounded-md border bg-muted/50 px-3 text-sm max-md:h-11">
                      {rotuloStatusExibido(draft.status_planejamento, true, statusDesenvolvimento)}
                    </div>
                  ) : (
                    <Select value={draft.status_planejamento} onValueChange={(v) => setDraftTracked((d) => ({ ...d, status_planejamento: v }))}>
                      <SelectTrigger data-corvo-alvo="status_planejamento"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {STATUS_OPTS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              </fieldset>
              {lacradoCelula && (
                // Fora do fieldset do Planejamento: o botão decide sozinho (permissão própria + motivo visível); o `fieldset` do grupo (só leitura) ainda o desabilita para quem só lê.
                <div className="grid gap-1" data-testid="lacrado-campo" data-corvo-alvo="lacrado">
                  <Label>Lacrado</Label>
                  <div data-corvo-alvo="lacrado_fechado">{lacradoCelula}</div>
                </div>
              )}
              <fieldset disabled={compartilhadoBloqueado} className="contents">
                <FieldSelect
                  label={fl("estilista")}
                  value={draft.estilista_id}
                  onChange={(v) => setDraftTracked((d) => ({ ...d, estilista_id: v }))}
                  onLimpar={() => setDraftTracked((d) => ({ ...d, estilista_id: null }))}
                  options={estilistas}
                  corvoAlvo="estilista_definido"
                />
              </fieldset>
              <fieldset disabled={planBloqueado} className="contents">
                <div className="grid gap-1">
                  {/* F3.4 — D1: por que a troca está travada (item desabilitado do Radix não mostra `title`). Dono 25/set:
                      sem texto fixo embaixo do campo — o motivo aparece no "i" ao lado do rótulo, ao passar o mouse. */}
                  {/* O "i" (14 px) é mais alto que o rótulo: em linha (flex) ele alargava a faixa do rótulo e o Select descia 1 px em relação aos vizinhos.
                      Posicionado ao lado do rótulo SEM ocupar altura (absolute), a distância rótulo→caixa fica igual à das outras células. */}
                  <div className="relative grid w-fit">
                    <Label>Origem</Label>
                    <span className="absolute left-full top-1/2 ml-1.5 -translate-y-1/2"><MotivosOrigemInfo opcoes={origemOpcoes} /></span>
                  </div>
                  <Select value={draft.origem} onValueChange={(v) => setDraftTracked((d) => ({ ...d, origem: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {origemOpcoes.map((o) => (
                        <SelectItem key={o.value} value={o.value} disabled={o.disabled}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </fieldset>
            </div>

            {/* L2 (decisão do dono 25/set): Nome do Modelo 50% · Versão 25% · NCM do Produto 25%. Versão editável (versão≥2 =
                repetição — badge ↻ vN; clamp mínimo 1, coluna NOT NULL). NCM = SÓ números, exatamente 8 (dono, 11/12/2026) — sem tabela
                oficial nem sugestão; vazio grava NULL. O filtro vale só para o que a pessoa DIGITA/COLA: um NCM que veio do servidor
                (ex.: "6104.4300" antigo, travado pela Integração) aparece e é salvo como está.
                Alinhamento: `items-start` + rótulo do NCM em 1 linha (`truncate`+`title`) — em Sheet estreito (~640 px) "NCM do Produto" quebrava em 2 linhas e a caixa descia 6,5 px. */}
            <div className="grid grid-cols-1 sm:grid-cols-[2fr_1fr_1fr] items-start gap-3">
              <fieldset disabled={compartilhadoBloqueado || trava.has("nome")} className="contents">
                <FieldText
                  label="Nome do Modelo"
                  value={draft.nome}
                  onChange={(v) => setDraftTracked((d) => ({ ...d, nome: v }))}
                  colabPath="nome"
                />
              </fieldset>
              <fieldset disabled={planBloqueado} className="contents">
                <div className="grid gap-1">
                  <Label>Versão</Label>
                  <NumberInput
                    integer
                    value={draft.versao}
                    onChange={(e) => {
                      const n = Math.max(1, Math.trunc(Number(e.target.value) || 1));
                      setDraftTracked((d) => ({ ...d, versao: n }));
                    }}
                    data-colab-path="versao"
                  />
                </div>
                <fieldset disabled={trava.has("ncm")} className="contents">
                <div className="grid gap-1">
                  <Label htmlFor="ncm-produto" className="truncate" title="NCM do Produto">NCM do Produto</Label>
                  {/* P8 (fix1) — SEM `maxLength`: cortava o texto COLADO antes de `filtrarNcm` rodar (ex.: "NCM: 6204.43.00"
                      virava "NCM: 620" — o prefixo "NCM: " já consumia os caracteres). `filtrarNcm` já limita a 8 números. */}
                  <Input
                    id="ncm-produto"
                    inputMode="numeric"
                    placeholder={PLACEHOLDER_NCM}
                    value={draft.ncm ?? ""}
                    onChange={(e) => { const v = filtrarNcm(e.target.value); setDraftTracked((d) => ({ ...d, ncm: v === "" ? null : v })); }}
                    // colar um NCM de 8 números SUBSTITUI o campo (o colar nativo juntaria ao valor que já está lá: "6104.4300" + "6204.43.00" → "43006204")
                    onPaste={(e) => aoColarNcm(e, (v) => setDraftTracked((d) => ({ ...d, ncm: v })))}
                    aria-invalid={ncmInvalido || undefined}
                    aria-describedby={ncmInvalido ? "ncm-produto-aviso" : undefined}
                    className={ncmInvalido ? "border-destructive" : undefined}
                    data-colab-path="ncm"
                    data-corvo-alvo="ncm_preenchido"
                  />
                  {ncmInvalido && <p id="ncm-produto-aviso" role="alert" className="text-xs text-destructive">{MSG_NCM_INVALIDO}</p>}
                </div>
                </fieldset>
              </fieldset>
            </div>

            {/* Linha 3: Grupo · Categoria · Subcategoria 1 · Subcategoria 2 — COMPARTILHADOS (o Dev também grava). */}
            <fieldset disabled={compartilhadoBloqueado} className="contents">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <FieldSelect
                label="Grupo"
                value={grupoSel}
                onChange={(v) => {
                  setGrupoSel(v);
                  // Se a categoria atual não pertence ao novo grupo, limpa categoria + subs.
                  const cat = categorias.find((c) => c.id === draft.categoria_principal_id);
                  if (cat && cat.grupo_id !== v) setDraftTracked((d) => ({ ...d, categoria_principal_id: null, subcategoria1_id: null, subcategoria2_id: null }));
                }}
                options={grupos}
              />
              <FieldSelect
                label="Categoria"
                value={draft.categoria_principal_id}
                onChange={(v) => {
                  // Mantém o Grupo coerente e reseta as subcategorias (pertencem à categoria).
                  const cat = categorias.find((c) => c.id === v);
                  if (cat?.grupo_id) setGrupoSel(cat.grupo_id);
                  setDraftTracked((d) => ({ ...d, categoria_principal_id: v, subcategoria1_id: null, subcategoria2_id: null }));
                }}
                options={grupoSel ? categorias.filter((c) => c.grupo_id === grupoSel) : categorias}
                corvoAlvo="categoria_definida"
              />
              <FieldSelect
                label="Subcategoria 1"
                value={draft.subcategoria1_id}
                onChange={(v) => setDraftTracked((d) => ({ ...d, subcategoria1_id: v }))}
                options={sub1Opts.filter((s) => s.categoria_id === draft.categoria_principal_id)}
                corvoAlvo="subcategoria1_definida"
              />
              <FieldSelect
                label="Subcategoria 2"
                value={draft.subcategoria2_id}
                onChange={(v) => setDraftTracked((d) => ({ ...d, subcategoria2_id: v }))}
                options={sub2Opts.filter((s) => s.categoria_id === draft.categoria_principal_id)}
                corvoAlvo="subcategoria2_definida"
              />
            </div>
            </fieldset>

            {/* L3b (dono, 11/dez/2026): Coleção · Subcoleção · Linha · Lançamento · Mês de Planejamento · Ano — a antiga seção
                "Coleção" entrou aqui, depois das Subcategorias e antes do Título para a página. O bloco (`ColecaoCampos`) vem do
                orquestrador por este slot, com o PRÓPRIO fieldset de trava (compartilhado); vale no Sheet e no Dialog "Novo Modelo". */}
            {colecaoCampos}

            {/* L4 (ruling 1): Título para a página. NULL = AUTOMÁTICO (Nome em iniciais maiúsculas + " | " + loja, ao vivo a
                cada tecla no Nome; Nome vazio ⇒ vazio, nunca " | Loja" solto). Digitar algo DIFERENTE vira manual (R5); esvaziar
                volta ao automático no blur (R6); ↺ grava NULL. O merge compara o campo como qualquer outro (ruling 9). */}
            {/* P-53 A: Título para a página é SÓ do Planejamento.
                Fix round 1 (I1/I-1 das revisões): a linha do rótulo (Label + os DOIS InfoHover + o badge "automático")
                fica FORA do fieldset travado — um <button> dentro de <fieldset disabled> fica de fato desabilitado
                (sem foco, sem click), então o hover/toque/teclado do InfoHover nunca abriria enquanto travado. SÓ o
                Input e o botão ↺ (que precisam mesmo travar) ficam dentro do fieldset. */}
            <div className="grid gap-1">
              <div className="flex items-center gap-2">
                <Label htmlFor="titulo-pagina">Título para a página</Label>
                {/* Dono 26/set: a explicação sai de baixo do campo e vira hover (padrão InfoHover — nunca texto fixo). */}
                <InfoHover ariaLabel="Como funciona o Título para a página?">
                  <p>Na v2+, segue o Título da versão anterior enquanto ninguém editar; na v1, o Nome do Modelo + o nome da loja. Editado à mão, fica fixo até clicar em ↺.</p>
                </InfoHover>
                {/* Ruling da revisão (Task 21): travado + automático — o "i" avisa que o valor automático continua
                    acompanhando o Nome mesmo com o campo travado pela Integração (o Salvar OMITE a coluna quando
                    travada; o servidor recusaria byte-a-byte se ela fosse reenviada — usePlanejamentoSave.ts). */}
                {trava.has("titulo_pagina") && tituloAutomatico && (
                  <InfoHover ariaLabel="Título travado pela Integração">
                    <p>{autoTitulo.fonte === "herdado"
                      ? `Automático: segue o Título da v${autoTitulo.versao}, mesmo travado pela Integração.`
                      : "Automático: acompanha o Nome do produto (e o nome da loja), mesmo travado pela Integração."}</p>
                  </InfoHover>
                )}
                {tituloAutomatico && tituloCalculado !== "" && !semVersaoAnterior && (
                  <StatusBadge tone="neutral" className="rounded-full px-2 py-0.5 normal-case tracking-normal">{seloTitulo(autoTitulo)}</StatusBadge>
                )}
                {tituloAutomatico && hoverHerdado && !semVersaoAnterior && (
                  <InfoHover ariaLabel="De onde vem o Título herdado?"><p>{hoverHerdado}</p></InfoHover>
                )}
                {versaoAnteriorCarregando && (
                  <InfoHover ariaLabel="Aguardando a versão anterior"><p>Carregando o Título da versão anterior — aguarde para editar.</p></InfoHover>
                )}
                {versaoAnteriorErro && onTentarVersaoAnterior && <FalhaVersaoAnterior onTentar={onTentarVersaoAnterior} />}
              </div>
              <fieldset disabled={planBloqueado || trava.has("titulo_pagina") || semVersaoAnterior} className="contents">
              <div className="flex items-center gap-2">
                <Input
                  id="titulo-pagina"
                  className="min-w-0 flex-1"
                  placeholder="Nome do Modelo | Nome da loja"
                  value={semVersaoAnterior && tituloAutomatico ? (versaoAnteriorErro ? "" : "…") : tituloExibido(draft.titulo_pagina, tituloCalculado)}
                  onChange={(e) => { const v = e.target.value; setDraftTracked((d) => ({ ...d, titulo_pagina: tituloAoDigitar(v, tituloCalculado) })); }}
                  onBlur={() => setDraftTracked((d) => ({ ...d, titulo_pagina: tituloAoSair(d.titulo_pagina, tituloCalculado) }))}
                  data-colab-path="titulo_pagina"
                  data-corvo-alvo="titulo_pagina_preenchido"
                />
                {/* P9 (fix1) — `max-md:min-h-11` (não `max-sm:`): alinha com o `Input` acima, que é `max-md:h-11`
                    (640–767px também ganha alvo de toque de 44px, não só <640px). */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 max-md:min-h-11"
                  disabled={tituloAutomatico}
                  onClick={() => setDraftTracked((d) => ({ ...d, titulo_pagina: null }))}
                  aria-label="Título: voltar ao automático"
                  title="Voltar ao automático"
                >
                  <RotateCcw className="h-4 w-4 sm:mr-1" />
                  <span className="max-sm:sr-only">automático</span>
                </Button>
              </div>
              </fieldset>
            </div>

            {/* Keywords (SEO) por produto: NULL = herda AO VIVO o padrão da loja; ver `KeywordsCampo`. Compartilhado (Planejamento OU Dev). */}
            <KeywordsCampo
              draft={draft} setDraftTracked={setDraftTracked}
              keywordsLoja={keywordsLoja} keywordsLojaPronto={keywordsLojaPronto} keywordsLojaErro={keywordsLojaErro}
              keywordsLojaTentando={keywordsLojaTentando}
              onRecarregarKeywordsLoja={onRecarregarKeywordsLoja}
              compartilhadoBloqueado={compartilhadoBloqueado} travado={trava.has("keywords")}
            />

            {/* Campo NOVO "Descrição do produto" (dono, 22/set): texto longo, largura total, ÚLTIMO campo da
                seção 1 — no Sheet e no Dialog de card novo. Coluna `modelos.descricao_produto` (migration
                20260930180000); o Salvar manda NULL quando vazio. Não vai para a Ficha Técnica (não pedido). */}
            {/* P-53 A (fix 1, m-4 RULING): Descrição do produto é SÓ do Planejamento — o Dev antigo NUNCA teve
                esse campo (o brief da rodada 1 errou ao classificá-lo como compartilhado). */}
            <fieldset disabled={planBloqueado || trava.has("descricao_produto")} className="contents">
            <div className="grid gap-1">
              <Label>Descrição do produto</Label>
              <Textarea
                rows={3}
                placeholder="Descreva o produto…"
                value={draft.descricao_produto}
                onChange={(e) => setDraftTracked((d) => ({ ...d, descricao_produto: e.target.value }))}
                data-colab-path="descricao_produto"
                data-corvo-alvo="descricao_produto_preenchida"
              />
            </div>
            </fieldset>

            {/* L6 (ruling 2): Peso (kg, 3 casas) · Comprimento · Largura · Altura (cm, 2 casas). NULL = vazio; 0 vale.
                P-53 A: SÓ do Planejamento. */}
            <fieldset disabled={planBloqueado} className="contents">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {MEDIDAS.map((m) => {
                const input = (
                  <>
                    <Label htmlFor={`medida-${m.key}`}>{m.label}</Label>
                    <MoneyInput
                      id={`medida-${m.key}`}
                      decimals={m.casas}
                      fixedDecimals
                      placeholder={m.placeholder}
                      value={draft[m.key] ?? ""}
                      onChange={(e) => { const v = numeroDoInput(e.target.value); setDraftTracked((d) => comMedida(d, m.key, v)); }}
                      data-colab-path={m.key}
                      disabled={trava.has(m.key)}
                    />
                  </>
                );
                if (m.key === "peso_kg") return <div key={m.key} className="grid gap-1" data-corvo-alvo="peso_preenchido">{input}</div>;
                if (m.key === "comprimento_cm") return <div key={m.key} className="grid gap-1" data-corvo-alvo="dimensoes_preenchidas">{input}</div>;
                return <div key={m.key} className="grid gap-1">{input}</div>;
              })}
            </div>
            </fieldset>

            {/* Pós-F: as medidas que o CQ do PCP gravou, só para ler. Fica FORA do fieldset do Peso (não é campo deste card) e no fim da seção. */}
            {cqMedidas}
          </Secao>
  );
}
