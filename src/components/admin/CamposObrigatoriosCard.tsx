import { normKey } from "@/lib/kanban-auto";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { InfoHover } from "@/components/shared/InfoHover";
import {
  SEGUIR_KANBAN, TEXTO_BOTAO_INICIO, TEXTO_COLUNA_ORFA, TEXTO_COLUNA_REPROVADO, TEXTO_SEM_CAMPOS,
  agruparLinhas, avisosInicio, linhasObrig, opcoesColunaObrig, textoSeguirKanban,
  type ColunaBoard, type LinhaObrig, type ObrigColunasMapa, type SeletorObrig,
} from "@/lib/obrigatorios/config-tela";

// NÍVEL 2 dos campos obrigatórios (Config da Loja; admin da loja e super admin): para cada campo que o super admin MARCOU (nível 1), a coluna do quadro a partir da qual
// o card só salva com o campo preenchido e não avança sem ele. Por padrão o campo SEGUE o kanban: vale a partir da coluna em que a loja ligou "Exigir campos obrigatórios a partir daqui"
// (nas listas "Status do Kanban" e "Fluxo de Revenda", logo acima/abaixo); aqui só se escolhe uma coluna PRÓPRIA, que vence essa. Entra no rascunho `cfg` da página e grava no "Salvar"
// da página (compare-and-set por coluna, P0409 e anel de presença como os outros blocos): este card NÃO grava nada sozinho. Toda a regra (opções, "Seguir o kanban" remove a chave, o outro
// fluxo intacto, Reprovado/coluna que sumiu) mora em `src/lib/obrigatorios/config-tela.ts`; aqui só se desenha.
//  • o "Reprovado" nunca é opção (é a coluna dentro do fluxo em que nada é exigido); a coluna MANUAL pode (R6);
//  • config gravada por fora com o Reprovado ou com uma coluna que sumiu do quadro aparece com aviso âmbar próprio e continua valendo no banco como está até a pessoa trocar e salvar;
//  • o 2º seletor ("Comprados") só existe se a loja usa Produto Acabado/Importado; o campo que não vale para o comprado mostra "não se aplica".

const TEXTO_AJUDA = `Os campos marcados pelo super admin valem a partir da coluna em que você ligar "${TEXTO_BOTAO_INICIO}" (nas colunas do kanban). Se quiser, escolha aqui uma coluna própria para um campo. Daí em diante o card só salva com o campo preenchido e não avança enquanto ele estiver vazio.`;
const ROTULO_ENVIO = "Exigir também ao enviar à Explosão e ao enviar para PCP";

const AVISO = "text-xs text-amber-700 dark:text-amber-300";

function SeletorColuna({
  id, rotuloAcessivel, opcoes, sel, disabled, onChange,
}: {
  id: string;
  rotuloAcessivel: string;
  opcoes: ColunaBoard[];
  sel: SeletorObrig;
  disabled: boolean;
  onChange: (coluna: string | null) => void;
}) {
  const gravada = sel.gravada === null ? "" : normKey(sel.gravada);
  const fora = sel.estado === "orfa" || sel.estado === "reprovado";
  const valor = sel.estado === "segue_kanban" ? SEGUIR_KANBAN : gravada;
  // O seletor ocupa a largura inteira da coluna do card (não 14rem fixos: "Seguir o kanban (a partir de Em Modelagem)" cortava o nome da coluna) e, se ainda assim faltar espaço, o texto inteiro fica no `title`.
  const textoAtual = sel.estado === "segue_kanban" ? textoSeguirKanban(sel.inicio) : (opcoes.find((o) => normKey(o.key) === gravada)?.label ?? gravada);
  return (
    <div className="space-y-1">
      <Select value={valor} disabled={disabled} onValueChange={(v) => onChange(v === SEGUIR_KANBAN ? null : v)}>
        <SelectTrigger id={id} aria-label={rotuloAcessivel} title={textoAtual} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={SEGUIR_KANBAN}>{textoSeguirKanban(sel.inicio)}</SelectItem>
          {opcoes.map((o) => (
            <SelectItem key={o.key} value={o.key}>{o.label}</SelectItem>
          ))}
          {/* A coluna gravada que a tela não deixa mais escolher: aparece (para a pessoa ver o que está valendo), mas não dá para reescolhê-la. */}
          {fora && <SelectItem value={gravada} disabled>{sel.estado === "reprovado" ? "Reprovado (não permitido)" : "Coluna que não existe mais"}</SelectItem>}
        </SelectContent>
      </Select>
      {sel.estado === "reprovado" && <p role="status" className={AVISO}>{TEXTO_COLUNA_REPROVADO}</p>}
      {sel.estado === "orfa" && <p role="status" className={AVISO}>{TEXTO_COLUNA_ORFA}</p>}
    </div>
  );
}

function LinhaDoCampo({
  linha, opcoesProprio, opcoesComprado, disabled, onEscolher,
}: {
  linha: LinhaObrig;
  opcoesProprio: ColunaBoard[];
  opcoesComprado: ColunaBoard[];
  disabled: boolean;
  onEscolher: (fluxo: "proprio" | "comprado", coluna: string | null) => void;
}) {
  return (
    <div className="space-y-2 rounded-md border p-3" data-campo={linha.key}>
      <div className="flex items-center gap-1.5">
        <span className="text-sm font-medium">{linha.rotulo}</span>
        {linha.aviso && <InfoHover ariaLabel={`Sobre ${linha.rotulo}`}>{linha.aviso}</InfoHover>}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={`obrig-proprio-${linha.key}`} className="text-xs text-muted-foreground">A partir de</Label>
          <SeletorColuna
            id={`obrig-proprio-${linha.key}`}
            rotuloAcessivel={`${linha.rotulo}: a partir de`}
            opcoes={opcoesProprio}
            sel={linha.proprio}
            disabled={disabled}
            onChange={(c) => onEscolher("proprio", c)}
          />
          {linha.avisoRef?.proprio && <p role="status" className={AVISO}>{linha.avisoRef.proprio}</p>}
        </div>
        {linha.comprado !== null && (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <Label htmlFor={`obrig-comprado-${linha.key}`} className="text-xs text-muted-foreground">Comprados: a partir de</Label>
              {linha.dicaGrade && <InfoHover ariaLabel="Sobre a grade dos comprados">{linha.dicaGrade}</InfoHover>}
            </div>
            {linha.comprado === "nao_se_aplica" ? (
              <p className="py-2 text-xs text-muted-foreground">não se aplica</p>
            ) : (
              <SeletorColuna
                id={`obrig-comprado-${linha.key}`}
                rotuloAcessivel={`${linha.rotulo}: comprados, a partir de`}
                opcoes={opcoesComprado}
                sel={linha.comprado}
                disabled={disabled}
                onChange={(c) => onEscolher("comprado", c)}
              />
            )}
            {linha.avisoRef?.comprado && <p role="status" className={AVISO}>{linha.avisoRef.comprado}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

export function CamposObrigatoriosCard({
  permitidos,
  erro,
  tentando,
  onTentarDeNovo,
  colunas,
  onEscolherColuna,
  exigeEnvio,
  onExigeEnvioChange,
  fluxoProprio,
  fluxoComprado,
  revendaCampos,
  refDaLoja,
  anelColunas = "",
  anelEnvio = "",
  disabled = false,
}: {
  /** O nível 1 (o que a loja pode exigir). `undefined` = carregando ou com erro: nunca se mostra "nenhum campo" sem ter lido. */
  permitidos: readonly string[] | undefined;
  erro: boolean;
  tentando: boolean;
  onTentarDeNovo: () => void;
  /** O mapa do rascunho da página (`cfg.obrig_colunas`), só para desenhar. A EDIÇÃO sai por `onEscolherColuna` (a página aplica sobre o rascunho mais novo: `definirColunaObrig`); `null` = "Não exigir". */
  colunas: ObrigColunasMapa;
  onEscolherColuna: (fluxo: "proprio" | "comprado", campo: string, coluna: string | null) => void;
  exigeEnvio: boolean;
  onExigeEnvioChange: (ligado: boolean) => void;
  /** TODAS as colunas do quadro de cada fluxo, na ordem (com o Reprovado: é com elas que se vê se a coluna gravada ainda existe). `fluxoComprado: null` = a loja não usa Produto Acabado/Importado. */
  fluxoProprio: ColunaBoard[];
  fluxoComprado: ColunaBoard[] | null;
  /** O rascunho de `revenda_campos` (a seção s4 é a que mostra a grade). */
  revendaCampos?: Record<string, boolean>;
  /** O rascunho de `status_kanban` e `ref_exibir_status` (a coluna em que a REF nasce): o REF / SKU avisa "Vale a partir da coluna da REF (X)" quando a coluna escolhida vem antes dela. */
  refDaLoja?: { statusKanban: unknown; refExibirStatus: unknown };
  /** Classes do anel âmbar de conflito P0409 dos 2 blocos. */
  anelColunas?: string;
  anelEnvio?: string;
  disabled?: boolean;
}) {
  const linhas = permitidos === undefined ? [] : linhasObrig({ permitidos, colunas, fluxoProprio, fluxoComprado, revendaCampos, refDaLoja });
  const opcoesProprio = opcoesColunaObrig(fluxoProprio);
  const opcoesComprado = opcoesColunaObrig(fluxoComprado ?? []);
  const grupos = agruparLinhas(linhas);
  const avisos = avisosInicio(linhas);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Campos obrigatórios</CardTitle>
        <CardDescription>{TEXTO_AJUDA}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div data-colab-path="cfg:obrig_colunas" className={"space-y-4 " + anelColunas}>
          {erro && (
            <div className="space-y-2 text-sm">
              <p className="text-destructive font-medium">Não foi possível carregar os campos obrigatórios desta loja.</p>
              <Button type="button" variant="outline" size="sm" onClick={onTentarDeNovo} disabled={tentando}>
                {tentando ? "Tentando…" : "Tentar de novo"}
              </Button>
            </div>
          )}
          {!erro && permitidos === undefined && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {permitidos !== undefined && linhas.length === 0 && <p className="text-sm text-muted-foreground">{TEXTO_SEM_CAMPOS}</p>}
          {avisos.map((a) => (
            <p key={a.fluxo} role="status" className={AVISO}>{a.texto}</p>
          ))}
          {grupos.map((g) => (
            <div key={g.grupo} className="space-y-2">
              <div className="text-xs font-medium text-muted-foreground">{g.grupo}</div>
              <div className="space-y-2">
                {g.linhas.map((l) => (
                  <LinhaDoCampo
                    key={l.key}
                    linha={l}
                    opcoesProprio={opcoesProprio}
                    opcoesComprado={opcoesComprado}
                    disabled={disabled}
                    onEscolher={(fluxo, coluna) => onEscolherColuna(fluxo, l.key, coluna)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div data-colab-path="cfg:obrig_exige_envio" className={"flex items-center gap-3 border-t pt-3 " + anelEnvio}>
          <Switch
            id="obrig-exige-envio"
            checked={exigeEnvio}
            disabled={disabled}
            onCheckedChange={(v) => onExigeEnvioChange(!!v)}
            aria-label={ROTULO_ENVIO}
          />
          <Label htmlFor="obrig-exige-envio" className="cursor-pointer font-normal">{ROTULO_ENVIO}</Label>
        </div>
      </CardContent>
    </Card>
  );
}
