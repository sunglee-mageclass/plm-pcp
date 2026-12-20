// Importação em massa (XLSX) — CONTRATO genérico.
//
// A arquitetura é: TUDO é genérico (parser/lookup/resolve/validate/template/foto-match/engine),
// e a ÚNICA coisa que muda por entidade é um `EntityImportDescriptor` (colunas, lookups, resolve,
// rpc). Assim, adicionar Aviamento/Insumo/Produto = escrever mais 1 descritor + 1 RPC + 1 aba,
// sem tocar o motor. Ver docs/plano em `.claude/plans/` e a memória `project_importacao_massa`.

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  EstadoVariante,
  ResultadoIdentificacao,
  TipoIdentificador,
  VarianteIdent,
} from "./identificar";

// ---------------------------------------------------------------------------
// Coluna de uma aba do template. `key` é o campo interno; `header` é o rótulo
// que aparece no XLSX (PT-BR). `hint` alimenta a legenda. `required` marca * no
// header e vira erro na validação se vazio.
// ---------------------------------------------------------------------------
export type ColumnSpec = {
  key: string;
  header: string;
  required?: boolean;
  hint?: string; // valores aceitos / observação, mostrado na legenda
  exemplo?: string; // valor de exemplo nas linhas `(exemplo)`
  // valores fixos aceitos (ex.: ["Revenda","Importado"]). O template escreve no header
  // "Header (Op1 | Op2)" p/ auto-documentar; o parser TOLERA o sufixo "(...)" ao casar.
  opcoes?: string[];
};

// ---------------------------------------------------------------------------
// Coluna da TABELA DE ANÁLISE (grade editável) — como renderizar cada campo já resolvido.
// Separada de ColumnSpec (que é do template XLSX). Dirige a TabelaAnalise genérica: cada
// entidade mostra SEUS campos (tecido ≠ aviamento), sem hardcode.
//   escopo: "cabecalho" (1 valor por entidade, editável só na 1ª linha) | "variante" (por cor).
//   tipo: "lookup" (dropdown CelulaLookup) | "texto" | "num" | "unidade" (metro/kg) | "multi-lookup".
//   campoId: a chave RESOLVIDA no cabeçalho/variante (ex.: "empresa_id", "cor_id").
//   digitadoKey: a chave do texto CRU (raw) p/ o fuzzy quando não casou (ex.: "fornecedor").
//   lookupId: qual lookup do descritor alimenta o dropdown (ex.: "fornecedores").
//   obrigatorio: campo obrigatório (vazio = pendência vermelha; senão "— nenhum").
//   filtraPorCorBase: apelido — filtra opções pela cor base da variante.
// ---------------------------------------------------------------------------
export type GridColuna = {
  rotulo: string;
  escopo: "cabecalho" | "variante";
  tipo: "lookup" | "multi-lookup" | "texto" | "num" | "unidade" | "tamanho";
  campoId: string;
  /** `key` do `ColumnSpec` desta coluna no TEMPLATE quando difere de `digitadoKey ?? campoId` (ex.: `unidade_medida` → `unidade`,
   *  variante `preco` → `preco_variante`). Usado pela planilha dos itens de fora (`fora.ts`) p/ devolver a edição inline à coluna certa. */
  colKey?: string;
  digitadoKey?: string;
  lookupId?: string;
  obrigatorio?: boolean;
  filtraPorCorBase?: boolean;
  cadastroTipo?: "fornecedor" | "cor" | "categoria"; // p/ o "cadastrar novo"
  wide?: boolean; // texto largo (composição)
  narrow?: boolean; // texto estreito (código, ncm) — default = largura padrão
  readonly?: boolean; // só exibe (não edita) — ex.: tamanho derivado da explosão cor×tamanho
  moeda?: boolean; // (tipo "num") campo de dinheiro → exibe SEMPRE 2 casas ("60" → "60,00")
};

// ---------------------------------------------------------------------------
// Uma tabela de apoio a resolver nome→id. `table` = nome da tabela Supabase;
// `nameCol` = coluna do nome (default "nome"). `apelidoDeCorBase` marca o caso
// especial cores_apelido (chave composta `${corBaseId}::${nomeNorm}`).
// `semUnique` marca lookups sem UNIQUE(tenant,nome) (ex.: empresas) → Map de
// arrays, homônimo vira AVISO em vez de escolha silenciosa.
// ---------------------------------------------------------------------------
export type LookupSpec = {
  id: string; // identificador do lookup dentro do descritor (ex.: "cores", "fornecedores")
  table: string;
  nameCol?: string; // default "nome"
  extraCols?: string[]; // colunas extra a trazer (ex.: cor_base_id do apelido)
  apelidoDeCorBase?: boolean; // cores_apelido: chave `${cor_base_id}::${nomeNorm}`
  semUnique?: boolean; // sem UNIQUE(tenant,nome) → Map<nomeNorm, id[]> (homônimo = aviso)
  // GRADE de tamanhos (tenant_config.tamanhos_grade, não é tabela). O "id" resolvido é a própria
  // chave da grade ("34|PPP"); o Map casa TOLERANTE: número ("34") E letra ("PPP") → chave.
  gradeTamanhos?: boolean;
  // Coluna de `tenant_config` (não é tabela de cadastro): o lookup vira Map com 1 entrada
  // (`valor` → texto da coluna; vazio = Map vazio). Ex.: keywords padrão da loja (Importar Dados).
  tenantConfigCol?: string;
  // LANÇAMENTO configurável (`lancamento_opcoes`, Cadastro › Atributos): o Map casa o NOME (sem acento/caixa) E o NÚMERO e o "id" resolvido é
  // o NÚMERO em texto (é o que `modelos.semana` guarda). Banco sem a tabela / lista vazia = o padrão 1..5. O NOME vale antes do número.
  lancamentos?: boolean;
};

// Um lookup carregado: nomeNorm → id (ou id[] quando semUnique).
export type LookupMap = Map<string, string> | Map<string, string[]>;
export type LookupMaps = Record<string, LookupMap>;

// Estado de uma entidade após confrontar com o banco (upsert incremental):
//  - "novo": nome+fornecedor não existem → cria.
//  - "complementar": tecido existe (nome+MESMO fornecedor) → adiciona variantes/foto que faltam.
//  - "so_foto": tecido+cor já existem SEM foto → só completa a foto.
//  - "conflito_fornecedor": nome existe com fornecedor DIFERENTE → precisa do usuário
//    ("é o mesmo tecido?"). `artigoExistenteId`/`fornecedorExistenteNome` descrevem o que há.
//  ⚠️ COMPATIBILIDADE (Importar duplicatas, Task 4): `estado`/`mesmoTecidoConfirmado` agora são DERIVADOS de
//  `decisao`/`identificacao` só para a tela antiga (Task 5 troca a UI e pode remover). A fonte da verdade é `decisao`.
export type EstadoEntidade = "novo" | "complementar" | "so_foto" | "conflito_fornecedor";

// Decisão da pessoa (ou o padrão da análise) sobre o que fazer com UMA entidade da planilha:
//  - criar:        cria (sem alvo; o servidor ainda casa por nome como sempre)
//  - complementar: grava no item JÁ cadastrado `alvoId` (acrescenta o que falta; vazio não apaga)
//  - criar_novo:   força um item NOVO mesmo com nome igual (só tecido/produto/modelo — o banco não permite
//                  nome igual em aviamento/insumo)
//  - pular:        "Não importar" — não vai ao servidor
//  - pendente:     precisa de decisão (conflito, duplicado na planilha, casou só pelo código da variante…);
//                  NÃO vai ao servidor até a pessoa resolver
export type DecisaoEntidade =
  | { tipo: "criar" }
  | { tipo: "complementar"; alvoId: string }
  | { tipo: "criar_novo" }
  | { tipo: "pular" }
  | { tipo: "pendente"; motivo: string };

// Item do cadastro citado pela identificação (candidato que casou ou nome parecido), com o que a tela e o
// `aplicarDecisao` precisam saber dele sem reler o banco.
export type ItemCitado = {
  id: string;
  rotulo: string;
  detalhe?: string;
  nome: string;
  fornecedorId?: string | null;
  fornecedorNome?: string | null;
  /** por quais identificadores casou (vazio = só nome parecido). */
  porQuais: TipoIdentificador[];
  /** variantes do item (cor/apelido/código) — p/ `classificarVariantes`. Ausente = a entidade não classifica por cor. */
  variantes?: VarianteIdent[];
  /** assinaturas (`assinaturaVariante`) das variantes do item no banco + se já têm foto (só tecido). */
  varsBanco?: { sig: string; temFoto?: boolean }[];
  /** (aviamento) o item já tem foto? `false` + sem cor nova ⇒ estado "só foto". */
  temFotoItem?: boolean;
  /** (Fase B) valores ATUAIS dos campos comparáveis do item no cadastro — o `de` da comparação antes→depois. Para os campos com valor
   *  automático/herdado (título, preço anterior, keywords) é o valor EFETIVO. Ausente = a entidade não compara (ou ainda não foi lido). */
  atual?: AtualDoItem;
  /** (Fase C, só produto) `ordem` de cada variante do item no cadastro, por assinatura (`assinaturaVariante` de cor+apelido) — resolve
   *  cor → variante → `ordem` p/ o shooting. */
  ordemPorSig?: Record<string, number>;
  /** (Fase C, só produto) shooting ATUAL do CQ do card. `null` = o card não tem CQ (ou o produto não tem card); `undefined` = não lido
   *  (planilha sem shooting) ou a leitura falhou — a comparação trata como "indisponível" e nunca envia. */
  shootingAtual?: ShootingPorOrdem | null;
  /** (Fase C, só produto) id do CARD (`modelos.id`) espelho do produto — o `_modelo_id` do `shooting_definir`. `null` = produto sem card.
   *  Preenchido junto do `shootingAtual` (só quando a planilha traz shooting). */
  modeloId?: string | null;
};

// ---------------------------------------------------------------------------
// Comparação antes→depois (Fase B, `comparar.ts`). Tipos aqui p/ não criar ciclo entre `types.ts` e `comparar.ts`.
// ---------------------------------------------------------------------------
/** Valor atual de UM campo do item no cadastro. `valor` é o comparável (id p/ campos de lookup; número; texto);
 *  `texto` é o rótulo legível quando `valor` é um id; `indisponivel` = não foi possível calcular o valor EFETIVO (campo com valor
 *  automático/herdado cujo cálculo falhou) — a comparação NÃO decide por ele (lista como não-alterável e NUNCA envia). */
export type ValorAtual = { valor: string | number | null; texto?: string | null; indisponivel?: boolean };
export type AtualDoItem = Record<string, ValorAtual>;

/** Campo comparável de uma entidade (declarado no descritor). `campo` = chave do CABEÇALHO resolvido (a que vai à RPC) E do `atual`. */
export type CampoComparavel = {
  campo: string;
  rotulo: string;
  tipo: "texto" | "numero" | "id";
  /** (numero) casas decimais da comparação: diferença < meia unidade da última casa é "igual" (preço 2, peso 3). Ausente = exato. */
  casas?: number;
  /** (numero) 0 na planilha = vazio (o servidor ignora 0 nos preços de venda/atacado). */
  zeroVazio?: boolean;
  /** (id) chave da coluna CRUA da planilha com o texto digitado (p/ mostrar "para" legível, ex.: "grupo"). */
  textoKey?: string;
  /** valor da planilha, quando não é `cabecalho[campo]` direto (ex.: keywords igual ao padrão da loja = sem valor próprio). */
  para?: (cab: Record<string, unknown>) => unknown;
  /** Só vai à RPC (item que casa) quando REALMENTE difere do atual/efetivo — o envio deixa de mandar "tudo preenchido". */
  soSeDifere?: boolean;
  /** Campo com valor AUTOMÁTICO/HERDADO (título, preço anterior, keywords): sem o atual/efetivo conhecido NUNCA vai ao item que casa
   *  (mandar o valor resolvido viraria literal e quebraria a herança — Ruling R3). */
  heranca?: boolean;
};

/** 1 linha da comparação antes→depois. `de`/`para` já formatados p/ exibir (null = vazio/desconhecido). `alteravel:false` = veio na
 *  planilha mas o Importar não grava (derivado/fluxo/custo…) — só informativo. */
export type DiffCampo = {
  campo: string; rotulo: string; de: string | null; para: string | null; alteravel: boolean;
  /** (Fase C) quando `alteravel:false`: por que — ex.: "sem Controle de Qualidade" (shooting por cor). A tela mostra ao lado do valor. */
  motivo?: string;
};

// ---------------------------------------------------------------------------
// Problema detectado numa linha ANTES de gravar. `nivel`:
//  - "erro"    → bloqueia a linha (não será enviada ao servidor)
//  - "aviso"   → não bloqueia, só sinaliza (ex.: homônimo, sem foto)
//  - "duplicata" → linha será PULADA (duplicata intra-arquivo ou já existe no banco)
// ---------------------------------------------------------------------------
export type Problema = {
  nivel: "erro" | "aviso" | "duplicata";
  campo?: string; // coluna relacionada, se houver
  mensagem: string;
};

// ---------------------------------------------------------------------------
// Linha crua vinda do parser: chave da coluna → valor de célula (string trim).
// `__linha` = número da linha na planilha (2 = 1ª de dados), p/ mensagens.
// ---------------------------------------------------------------------------
// `_exportSoLeitura` (opcional, só em linha vinda do EXPORTAR — Fase B): colunas do arquivo que o Importar NÃO grava (derivados/fluxo/
// custo/SKU/serviços/shooting/grade), por RÓTULO do arquivo → texto. A comparação antes→depois as mostra como "não alterável".
// Linha do template não tem a chave. Ler pelo helper `soLeituraDaLinha` (`export-adapter.ts`), não direto.
//
// `_shootingImport` (opcional, só em linha vinda do EXPORTAR — Fase C): shooting POR COR da planilha, chaveado pela COR (cor base +
// cor apelido, `chaveCorShooting`) — o arquivo baixado NÃO traz a `ordem` da variante; quem resolve cor → variante → `ordem` é a Task 2,
// pelo CADASTRO (`produto_*_variantes`). Todas as linhas do MESMO produto carregam o MESMO mapa. Flags de PRESENÇA (R3): `foto` só existe
// se a coluna "Shooting" veio na planilha; `data` só se "Data de shooting" veio (chave ausente = NÃO mexer naquele campo). Sem nenhuma das
// 2 colunas = a chave `_shootingImport` não existe. Ler por `shootingImportDaLinha` (`export-adapter.ts`).
export type ShootingCor = { rotulo: string; foto?: boolean; data?: string | null };
export type ShootingPorCor = Record<string, ShootingCor>;
/** Shooting ATUAL de um card (de `controle_qualidade.shooting_variantes`), por `ordem` da variante: ausente = foto false, sem data. */
export type ShootingPorOrdem = Record<number, { foto: boolean; data: string | null }>;
export type RawRow = Record<string, string> & { __linha: number; _exportSoLeitura?: Record<string, string>; _shootingImport?: ShootingPorCor };

// Resultado de resolver + validar uma linha crua.
export type ResolvedRow = {
  raw: RawRow;
  cabecalho: Record<string, unknown>; // payload do cabeçalho (ids já resolvidos)
  variantes: Record<string, unknown>[]; // payload das variantes (ids já resolvidos)
  categoriaIds?: string[]; // p/ set_artigo_categorias (tecido) e afins
  fotoNome: string | null; // nome normalizável p/ casar com a foto
  problemas: Problema[];
  // chave natural p/ agrupar variantes da MESMA entidade (mesmo nome) e dedupe intra-arquivo.
  chave: string;
};

// Uma entidade agregada (1 cabeçalho + N variantes vindas de N linhas com o mesmo nome).
export type EntidadeAgregada = ResolvedRow & {
  fotoPath?: string | null; // (fotoModo "entidade") path no storage da foto principal
  // (fotoModo "variante") path por índice de variante — só as que o usuário confirmou.
  fotoPathVariante?: (string | null)[];
  // --- preenchidos por analisarBanco (upsert incremental) ---
  estado?: EstadoEntidade;
  artigoAlvoId?: string | null; // artigo existente a complementar (ou null = criar)
  // por variante: true se a cor+apelido já existe no artigo alvo (p/ marcar "só foto"/"existe").
  varianteExiste?: boolean[];
  varianteTemFoto?: boolean[]; // por variante: já tem foto no banco (não sobrescrever)
  // conflito_fornecedor: nome do fornecedor do tecido existente + a decisão do usuário.
  fornecedorExistenteNome?: string | null;
  mesmoTecidoConfirmado?: boolean; // [compat tela antiga] usuário disse "sim, é o mesmo" (usa artigoAlvoId)

  // --- Importar duplicatas (Task 4): preenchidos por analisarBanco via `aplicarIdentificacao` ---
  /** Linhas ORIGINAIS da planilha que viraram esta entidade (1ª = a do cabeçalho). Sem valor = só `raw`. */
  linhas?: RawRow[];
  /** Quantas linhas da planilha foram juntadas nesta entidade ("N linhas juntadas"). */
  linhasJuntadas?: number;
  /** Resultado do motor de identificação contra o cadastro da loja. */
  identificacao?: ResultadoIdentificacao;
  /** Itens do cadastro citados pela identificação (candidatos + parecidos), com rótulo/detalhe p/ a tela. */
  itensCitados?: ItemCitado[];
  /** Mesmo REF/SKU/código de OUTRO item da própria planilha. */
  duplicadoNaPlanilha?: boolean;
  /** Decisão vigente (padrão da análise ou a da pessoa). Ausente = tratar como `criar`. */
  decisao?: DecisaoEntidade;
  /** Por variante: estado contra o item ALVO da decisão (nova/existe/conflito). Só com decisão `complementar`. */
  variantesEstado?: EstadoVariante[];
};

// Modo de casamento de foto:
//  - "entidade": 1 foto por registro, casa pelo NOME (produto: Nome_Modelo/_Referencia/_Desenho).
//  - "variante": N fotos, 1 por COR, casa por Nome_CorApelido (tecido — cada cor tem sua foto).
export type FotoModo = "entidade" | "variante";

// ---------------------------------------------------------------------------
// DESCRITOR — a única peça específica por entidade.
// ---------------------------------------------------------------------------
export type EntityImportDescriptor = {
  entidade: string; // "tecido" | "aviamento" | ...
  sheetName: string; // nome da aba no XLSX ("Tecido")
  label: string; // rótulo humano ("Tecidos")
  colunas: ColumnSpec[];
  lookups: LookupSpec[];
  // colunas da TABELA DE ANÁLISE (grade editável) — como renderizar cada campo. Se ausente, a
  // tabela cai num fallback mínimo (só nome+cor). Ordem = ordem das colunas na grade.
  gridColunas?: GridColuna[];
  // chave do cabecalho que guarda o NOME EXIBÍVEL (original, não normalizado). Tecido="nome",
  // aviamento="codigo_nome". Usado pela tabela de análise, relatório e rótulo de foto. Default "nome".
  nomeCampo?: string;
  temVariante?: boolean; // a entidade tem variantes de cor? (aviamento: cor opcional; produto revenda: sim)
  // A RPC aceita `_criar_novo` (item novo mesmo com nome igual): tecido/produto/modelo. Aviamento/insumo NÃO
  // (nome único no banco) — `criar_novo` com nome igual vira pendência "renomeie na planilha".
  criarNovo?: boolean;
  // Regra de nome ÚNICO no banco (aviamento = nome+fornecedor; insumo = nome). Só p/ quem não tem `criarNovo`.
  unicidadeNome?: "nome" | "nome_fornecedor";
  temFoto: boolean;
  fotoModo?: FotoModo; // default "entidade"; tecido usa "variante"
  bucket?: string; // bucket de storage p/ a foto (ex.: "tecido-variantes")
  fotoPrefix?: string; // subpasta dentro do tenantPrefix (ex.: "importacao")

  // chave natural da linha (agrupa variantes + dedupe). Normalmente o nome normalizado.
  chaveNatural: (row: RawRow) => string;

  // (fotoModo "variante") chave de casamento de UMA variante com o nome do arquivo de foto.
  // Ex. tecido: normalizeCat(`${nome}_${apelido ?? corBase}`). O foto-match casa o nome do
  // arquivo (sem extensão) com essa chave. Ausente = usa só a chaveNatural (fotoModo entidade).
  chaveFotoVariante?: (ent: ResolvedRow, varIdx: number) => string;

  // resolve + valida UMA linha crua (nome→id no CLIENTE, via maps). NÃO grava nada.
  resolve: (row: RawRow, maps: LookupMaps) => ResolvedRow;

  // recomputa `problemas` a partir dos VALORES RESOLVIDOS atuais (após o usuário corrigir na
  // tabela editável). Sem isso, um erro do resolve inicial persistiria e a linha corrigida seria
  // pulada em silêncio. Devolve o novo array de problemas. Opcional (entidades sem edição inline).
  revalidar?: (ent: EntidadeAgregada) => Problema[];

  // confronta as entidades agregadas com o BANCO (1 consulta em lote) e MUTA cada uma com o
  // estado do upsert: novo / complementar / so_foto / conflito_fornecedor + artigoAlvoId +
  // varianteExiste[]/varianteTemFoto[]. Opcional (entidades sem upsert não implementam).
  analisarBanco?: (sb: SupabaseClient, entidades: EntidadeAgregada[]) => Promise<void>;

  // (Fase B) campos que a comparação antes→depois confronta com o item do cadastro (`ItemCitado.atual`, preenchido pelo
  // `analisarBanco`). Ausente = a entidade não compara. Ver `comparar.ts`.
  comparar?: CampoComparavel[];

  // grava UMA entidade agregada (cabeçalho + variantes) atômico via RPC transacional.
  // Recebe a foto já subida (path) quando houver. Lança em erro (o motor isola por linha).
  // Retorna a AÇÃO realizada (do upsert) p/ o relatório; void = trata como "criado" (retrocompat).
  rpc: (sb: SupabaseClient, ent: EntidadeAgregada) => Promise<ResultadoRpc | void>;
};

// O que a RPC de uma entidade devolve ao motor: só a AÇÃO (retrocompat) ou a ação + detalhes.
export type ResultadoRpc =
  | AcaoImport
  | {
      acao: AcaoImport;
      /** id do item gravado/complementado no servidor (quando a RPC devolve). */
      alvoId?: string;
      /** variantes que o servidor recusou (índice da variante na entidade + motivo). */
      variantesRecusadas?: VarianteRecusada[];
    };

export type VarianteRecusada = { indiceLinha: number; motivo: string };

// Ação efetiva de uma linha do upsert (espelha o `acao` da RPC importar_tecido_linha).
export type AcaoImport = "criado" | "complementado" | "so_foto" | "inalterado";

// ---------------------------------------------------------------------------
// Relatório final da importação (mostrado após confirmar).
// ---------------------------------------------------------------------------
// Resultado POR ENTIDADE (contrato da Task 5/6 — planilha dos itens que ficaram de fora):
//  - status criado/complementado/inalterado/so_foto = GRAVADO (inalterado = o servidor conferiu e nada mudou: conta
//    como ok, NÃO é "de fora"); pulado (Não importar / pendência / erro bloqueante / duplicata) e erro = NÃO gravado.
export type ImportReportItem = {
  chave: string;
  /** tipo da entidade (`desc.entidade`: "tecido", "aviamento"…). */
  tipo: string;
  nome: string;
  status: AcaoImport | "pulado" | "erro";
  motivo?: string;
  /** id do item usado/gravado no servidor (complementar = o alvo escolhido). */
  alvoId?: string;
  /** variantes (índice na entidade) que o servidor recusou, com o motivo. */
  variantesRecusadas?: VarianteRecusada[];
  /** (Fase C) shooting por cor: nº de CORES gravadas por `shooting_definir` neste item (ausente = nada foi enviado). Passo À PARTE da gravação do
   *  produto: o `status` do item NÃO muda por causa do shooting. */
  shootingCores?: number;
  /** (Fase C) aviso do shooting que NÃO foi (todo) gravado — ex.: "shooting ignorado: sem Controle de Qualidade". O produto segue gravado. */
  avisoShooting?: string;
};

export type ImportReport = {
  entidade: string;
  criados: number;
  complementados: number;
  soFoto: number;
  inalterados: number;
  pulados: number;
  erros: number;
  itens: ImportReportItem[];
};
