-- E1 - DELTA DA SOBRA (D2, BANCO): a GRAVACAO da sobra pela proporcao com confirmacao nos 2 Salvar (Sheet do Planejamento e Plan. Tecido), a derivacao/arvore/criar card/replicar levando as marcas, e o CAD/Explosao nos TAMANHOS.
-- Desenho: docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md (secao 13, 13.1-13.7) - plano: docs/superpowers/plans/2026-12-16-e1-sobra-delta.md (D2).
-- GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b8.py (+ gen_b8_funcs.py; nunca editar a mao). PRESSUPOE a 20261231175000_e1_sobra_regra (colunas, conta nova, gatilho das marcas): a guarda recusa sem ela.
--
-- O QUE MUDA (so FUNCOES - nenhuma tabela, coluna ou gatilho; so catalogo, nenhuma trava de tabela):
--   (A) 2 FUNCOES NOVAS (so service_role; DEFINER):
--       public._e1_audit_sobra(uuid,text,text,uuid,integer,text,integer,integer,jsonb) = 1 linha de audit_log `confirmar_sobra` por cor confirmada (entidade 'Grade' no card, 'Plan. Tecido' na vaga sem card)
--       public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean) = depois do core do Salvar do plano (que apaga e reinsere as variantes), devolve as MARCAS do Tecido 1 da vaga: autor do total, confirmacao restaurada ou nova (a nova so na vaga SEM card), `sobra_nao_confirmada` na vaga SEM card (se `_recusar`)
--   (B) 14 FUNCOES REDEFINIDAS (troca de texto exata sobre o vivo; assinatura, atributos e ACL preservados):
--       _e1_grade_gravar            = o GRAVADOR UNICO: linha `{variante_numero, de, grade_total, grades, refazer, confirma_sobra, copia_de}`; (g, t) + marca na ordem a -> d -> b -> c -> e -> f (TAMANHOS) e a regra do PC (t = o total digitado, nao a
--                                     soma; sobra so grava confirmada); marca nova = (auth.uid(), clock_timestamp()) + auditoria; copia_de valida (mesma loja, mesmo total, origem confirmada) copia a marca ORIGINAL; modelos.proporcoes
--                                     entra ANTES das linhas; devolve tambem "sobras". A GUC app.e1_marcas_sistema fica 'on' SO em volta do INSERT/UPDATE que escreve marca (e e restaurada) - contrato da 175000.
--                                     [revisao final, I1] COR DISTRIBUIDA por loja nunca vira sobra: a linha que ganharia marca (confirmacao nova ou copia) numa cor do Tecido 1 que tem distribuicao em alguma vaga DESTE card = P0001 grade_nao_fecha (a MESMA recusa do Plan. Tecido).
--       _salvar_modelo_bom_core / _salvar_cad_completo_core = passam `confirma_sobra` do payload (NUNCA copia_de); o CAD grava cad_grades.grade_total_planejada/real = SOMA dos tamanhos (13.4)
--       _enviar_modelo_para_cad_core = a Explosao copia a SOMA dos tamanhos para cad_grades e usa a soma no consumo de aviamento
--       _e1_card_gravar_do_plano    = a linha do Tecido 1 leva `confirma_sobra` do payload e, com a vaga, `copia_de` = a variante da vaga (montado no servidor)
--       _salvar_plan_tecido_cards_core = fotografa as marcas do Tecido 1 do plano ANTES do core e as devolve DEPOIS (`_e1_plano_marcas_aplicar`)
--       _e1_plano_derivar           = espelha as 4 colunas do card (sobra_confirmada_por/em, grade_total_por/em) nas variantes do Tecido 1 da vaga com card
--       _plan_tecido_arvore_core    = cada variante devolve as 4 colunas
--       _plan_tecido_criar_card_core = chama a funcao unica com a proporcao e a VAGA (o card leva a marca da vaga); [revisao final] a vaga que JA tem card nao cria outro: trava a linha da vaga (FOR UPDATE) e recusa com P0001 `vaga_ja_tem_card`; [N1] a 1a trava e a da COLECAO (FOR KEY SHARE), antes da vaga: a ordem do Salvar (colecoes -> vagas)
--       _replicar_cards_plan_tecido_core = as linhas levam `copia_de` (a marca original vai para o card novo) e a copia das variantes do plano leva as 4 colunas
--       _e1_correcao_card / _e1_correcao_lista_core = o passo 7 (cad_grades) e a lista (copia do plano e CAD) comparam/gravam pelos TAMANHOS quando a cor tem sobra confirmada (13.4)
--       _e1_autor_preencher_rodar   = liga e restaura a GUC app.e1_marcas_sistema (com JWT o gatilho so aceita o autor escrito pelo servidor)
--       salvar_plan_tecido          = o RPC VELHO do Salvar do plano (aba antiga/API; repasse ao core, que apaga e reinsere as variantes SEM as 4 colunas de marca): fotografa as marcas do Tecido 1 ANTES e as devolve DEPOIS
--                                     (`_e1_plano_marcas_aplicar` sem recusa: marca de linha cuja grade nao mudou volta igual; grade mudada sem confirmar perde a sobra, como antes). Unico redefinido com EXECUTE para `authenticated` (a ACL e preservada).
--       (`_e1_plano_marcas_aplicar` nao muda de dono: a confirmacao de sobra no `_arvore` so vale para vaga SEM card - a vaga COM card confirma pelo `_cards`, que audita; `_recusar` separa o Salvar unico (recusa) do velho (so restaura).)
-- SEGURANCA: nenhum gravador aceita sobra_confirmada_*/grade_total_* vindos do payload (so `confirma_sobra` = true -> auth.uid()/clock_timestamp(); `copia_de` so e montado NO SERVIDOR: replicar e o corpo do card do Plan. Tecido);
-- o cliente nao tem INSERT/UPDATE em modelo_grades/plan_tecido_variantes (nenhum GRANT novo aqui).
-- EFEITOS DE LEITURA: `confirma_sobra` ausente (aba velha, replicar sem marca) = maior resto, sem sobra gravada; o CAD/Explosao passam a gravar a soma dos tamanhos (card sem sobra: a soma = o total; nada muda).
-- DEPLOY: o banco INTEIRO antes do site, na ordem 130000 -> 140000 -> 150000 -> 160000 -> 170000 -> 175000 -> 176000 -> `_e1_autor_preencher_rodar()` (kit) -> correcao (lista aprovada, gerada DEPOIS do autor) -> 180000 (a trava) -> Entrada 250000 -> 260000 -> SITE por ULTIMO. 175000 e 176000 vao SEMPRE juntas.
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza). So CREATE OR REPLACE: nenhuma trava de tabela (lock_timeout 1500ms = 55P03/40P01: nada mudou, rodar de novo). Idempotente.
-- GUARDA (P0001 e1b8_dep, nada muda): dependencias no md5 COMPLETO (inclusive as da 175000); cada redefinida no ANTES ou no DEPOIS; as 2 novas ausentes ou no DEPOIS.
-- Volta (LIFO): SITE -> Entrada 260000_down -> 250000_down -> 180000_down -> [_e1_correcao_desfazer] -> supabase/rollback/20261231176000_e1_sobra_gravar_down.sql (devolve os 14 ANTES, DROP das 2 novas) -> 175000_down -> ... O _down RECUSA se alguma outra funcao de public usa as 2 novas.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._e1_grade_gravar(uuid,jsonb,jsonb,text)
--     ANTES  21dd300904ed81742bc010efbcac2e79
--     DEPOIS 9c07d68e31e1fc3da93b35e2d02e8e14
--   public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)
--     ANTES  d166aa65a0e997a852dc7e5c855a3b86
--     DEPOIS 75c452b668becb51a3e873c831ac8478
--   public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)
--     ANTES  8aed45445f9898c995809bc3820602d0
--     DEPOIS 7a44c25fd9c0dbc24f47ba6ac19b4647
--   public._enviar_modelo_para_cad_core(uuid,text,text)
--     ANTES  6fd93864cf71bc4e6c1bda32415b6b90
--     DEPOIS 8127c96945953e4147af4687c051ddc6
--   public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)
--     ANTES  01acde33252b9c3a0d8e770c2bb3ae31
--     DEPOIS 4c5437efbfb6093d947bffeb45e6e301
--   public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)
--     ANTES  4a754af6dc312728f812c27e409d6070
--     DEPOIS 87a4c6db1c0680e9173a68677cb4e41a
--   public._e1_plano_derivar(uuid)
--     ANTES  51421a57ad568c6a70ff696119523e92
--     DEPOIS 72688bd82af293ec076255ae41e08e23
--   public._plan_tecido_arvore_core(uuid)
--     ANTES  b65e0e3a242ba65d7dec4dc75d5288d1
--     DEPOIS 9c899d3a007e0c277edf5611bb7a670f
--   public._plan_tecido_criar_card_core(uuid,uuid,jsonb)
--     ANTES  ff6afba7f35eb10adf35764faac8587e
--     DEPOIS 4fc98f6c83c88103176530315e6e7c07
--   public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)
--     ANTES  8d000c08a05e8b90ba8c4f8bfcd423ab
--     DEPOIS 6fd606977d18c38253480fc8dc14080f
--   public._e1_correcao_card(uuid)
--     ANTES  1b1339f8e2f4f2c8eee5140387dfa263
--     DEPOIS ddb8a8d1c8ef4b8d78eb6ed83b4b3a1c
--   public._e1_correcao_lista_core(uuid[])
--     ANTES  2b81cadb4618310c5515933c88a2435f
--     DEPOIS 582eb660081e67d8409a97a36533dff7
--   public._e1_autor_preencher_rodar()
--     ANTES  e1e7e01a38abcd010b142863752ee2e9
--     DEPOIS 19c097088dc7598c46fef918c33c6651
--   public.salvar_plan_tecido(uuid,jsonb,integer)
--     ANTES  aa2d348e246d1f2c22a6605721a5d009
--     DEPOIS a61bc44ba90fe152254e8750e4499786
--   public._e1_audit_sobra(uuid,text,text,uuid,integer,text,integer,integer,jsonb)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 6eebb3053e965e6d4acaec1742bf43e8
--   public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS f236d2ac512b87960080a271deb02011
--   dependencias (md5 COMPLETO exigido pela guarda; nenhuma muda aqui):
--     public._split_maior_resto(integer,jsonb)   29e39014e3c099a2235452c9b8051524   - o MAIOR RESTO (PA/PI, estoque, Direcionamento): NAO muda
--     public._sku_tamanho_lados(text)   5954698fe3c871589a3bbef15b638838   - lados numero/letra de um tamanho (via _e1_peso_tamanho)
--     public._e1_peso_tamanho(jsonb,text)   f2dece7f4e6ba9a7210c6e27e5f09433   - peso CRU de um tamanho
--     public._e1_pesos(jsonb,text[],text)   6327b8144f1a61de94f9e86812582490   - pesos da conta
--     public._e1_tamanhos_loja(uuid)   632c4eccc4624e3ab65946b70110f16e   - grade de tamanhos da loja (o gravador, o plano e a auditoria a leem)
--     public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)   203f68c8dec6e1c0655571d7e9cfde03   - o "fora da proporcao" do aviso `grade_refeita` (o gravador a chama)
--     public._e1_atende_auto(jsonb,jsonb)   3823a1cc954f56ee862796d2054fe7fa   - ligacao do forro (derivacao do plano e lista da correcao)
--     public._e1_t1_compactar(uuid)   9ec402b5a65a968562b5adb9524256da   - passo 5 da correcao
--     public._e1_card_ligar_forros(uuid)   03dc4c21e20a586d4aeee609e067bad4   - depois de gravar a grade
--     public._e1_card_vinculos_oc(uuid,uuid)   ec04589c82b602d7a4819827d4c0f562   - vinculos de OC da vaga (so age com a vaga ja ligada ao card)
--     public._e1_correcao_foto(uuid)   20fd422cca24ca9067c734eda583b735   - foto do card (antes_md5 da lista)
--     public._e1_correcao_prog_foto(uuid)   377199850f70cef655ccaa0833dfe58e   - Programada por cor (lista e correcao)
--     public._modelo_eh_reprovado(text,text)   9e0f976a4b8c00d0102516f1c3e4b4de   - predicado do Reprovado (lista)
--     public._modelo_eh_reprovado(text,text)   aa2a5c1672a70f0316660cb3c5f86f23   - o MESMO predicado COM as 4 linhas de comentario da migration oficial 20261103130000 = o texto de PRODUCAO (aceito tambem: a copia local tem o texto sem os comentarios, 9e0f976a; mesma semantica)
--     public._salvar_plan_tecido_core(uuid,jsonb,integer)   36c7e23f13c63474d32177d2226b9694   - o Salvar do plano (apaga e reinsere as variantes: o Salvar unico fotografa e devolve as marcas em volta dele)
--     public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)   a0a165eb97f9503422ccc209778f6c7a   - o Salvar do Sheet (cabecalho antes do BOM e do CAD; a proporcao entra antes das linhas)
--     public._e1_destrinchar(integer,jsonb,text[],text)   f963489c911634e3b316e1097ac06ace   - a conta nova (175000)
--     public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)   79282928bcfb1ae498fbfa1b7a0a04e0   - distribuicao por loja no maior resto (175000)
--     public._e1_destrinchar_mr(integer,jsonb,text[],text)   b36879da3e3403a430b234d9b9d0e479   - o maior resto (175000)
--     public._e1_pesos_reduzidos(jsonb,text[],text)   3f141a9120c2d79b424a62c486e3a80b   - pesos reduzidos (175000)
--     public._e1_sobra(integer,jsonb,text[],text)   6a15a2cf4979ae306eb33ec90f4976bc   - T mod S (175000)
--     public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)   c8f766f83413d91d398e3463182c3091   - a forma da sobra aceita (175000)
--     public.fn_e1_grade_marcas()   607ce1eb114d0474ac9d48ec8fbe7f09   - o gatilho das marcas (175000): so aceita marca vinda do servidor
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias (md5 completo); redefinidas no ANTES|DEPOIS; novas ausentes ou todas no DEPOIS
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
  v_ausentes integer := 0;
  v_depois integer := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._split_maior_resto(integer,jsonb)', '29e39014e3c099a2235452c9b8051524'),
      ('public._sku_tamanho_lados(text)', '5954698fe3c871589a3bbef15b638838'),
      ('public._e1_peso_tamanho(jsonb,text)', 'f2dece7f4e6ba9a7210c6e27e5f09433'),
      ('public._e1_pesos(jsonb,text[],text)', '6327b8144f1a61de94f9e86812582490'),
      ('public._e1_tamanhos_loja(uuid)', '632c4eccc4624e3ab65946b70110f16e'),
      ('public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)', '203f68c8dec6e1c0655571d7e9cfde03'),
      ('public._e1_atende_auto(jsonb,jsonb)', '3823a1cc954f56ee862796d2054fe7fa'),
      ('public._e1_t1_compactar(uuid)', '9ec402b5a65a968562b5adb9524256da'),
      ('public._e1_card_ligar_forros(uuid)', '03dc4c21e20a586d4aeee609e067bad4'),
      ('public._e1_card_vinculos_oc(uuid,uuid)', 'ec04589c82b602d7a4819827d4c0f562'),
      ('public._e1_correcao_foto(uuid)', '20fd422cca24ca9067c734eda583b735'),
      ('public._e1_correcao_prog_foto(uuid)', '377199850f70cef655ccaa0833dfe58e'),
      ('public._modelo_eh_reprovado(text,text)', '9e0f976a4b8c00d0102516f1c3e4b4de'),
      ('public._salvar_plan_tecido_core(uuid,jsonb,integer)', '36c7e23f13c63474d32177d2226b9694'),
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'a0a165eb97f9503422ccc209778f6c7a'),
      ('public._e1_destrinchar(integer,jsonb,text[],text)', 'f963489c911634e3b316e1097ac06ace'),
      ('public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)', '79282928bcfb1ae498fbfa1b7a0a04e0'),
      ('public._e1_destrinchar_mr(integer,jsonb,text[],text)', 'b36879da3e3403a430b234d9b9d0e479'),
      ('public._e1_pesos_reduzidos(jsonb,text[],text)', '3f141a9120c2d79b424a62c486e3a80b'),
      ('public._e1_sobra(integer,jsonb,text[],text)', '6a15a2cf4979ae306eb33ec90f4976bc'),
      ('public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)', 'c8f766f83413d91d398e3463182c3091'),
      ('public.fn_e1_grade_marcas()', '607ce1eb114d0474ac9d48ec8fbe7f09')
    ) AS f(sig, esperado)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado AND NOT (r.sig = 'public._modelo_eh_reprovado(text,text)' AND coalesce(v = 'aa2a5c1672a70f0316660cb3c5f86f23', false)) THEN
      RAISE EXCEPTION 'e1b8_dep: % com texto inesperado (md5 %) - aplique a 20261231175000 antes (e so na ordem do kit) / outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_grade_gravar(uuid,jsonb,jsonb,text)', '21dd300904ed81742bc010efbcac2e79', '9c07d68e31e1fc3da93b35e2d02e8e14'),
      ('public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)', 'd166aa65a0e997a852dc7e5c855a3b86', '75c452b668becb51a3e873c831ac8478'),
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', '8aed45445f9898c995809bc3820602d0', '7a44c25fd9c0dbc24f47ba6ac19b4647'),
      ('public._enviar_modelo_para_cad_core(uuid,text,text)', '6fd93864cf71bc4e6c1bda32415b6b90', '8127c96945953e4147af4687c051ddc6'),
      ('public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)', '01acde33252b9c3a0d8e770c2bb3ae31', '4c5437efbfb6093d947bffeb45e6e301'),
      ('public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)', '4a754af6dc312728f812c27e409d6070', '87a4c6db1c0680e9173a68677cb4e41a'),
      ('public._e1_plano_derivar(uuid)', '51421a57ad568c6a70ff696119523e92', '72688bd82af293ec076255ae41e08e23'),
      ('public._plan_tecido_arvore_core(uuid)', 'b65e0e3a242ba65d7dec4dc75d5288d1', '9c899d3a007e0c277edf5611bb7a670f'),
      ('public._plan_tecido_criar_card_core(uuid,uuid,jsonb)', 'ff6afba7f35eb10adf35764faac8587e', '4fc98f6c83c88103176530315e6e7c07'),
      ('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)', '8d000c08a05e8b90ba8c4f8bfcd423ab', '6fd606977d18c38253480fc8dc14080f'),
      ('public._e1_correcao_card(uuid)', '1b1339f8e2f4f2c8eee5140387dfa263', 'ddb8a8d1c8ef4b8d78eb6ed83b4b3a1c'),
      ('public._e1_correcao_lista_core(uuid[])', '2b81cadb4618310c5515933c88a2435f', '582eb660081e67d8409a97a36533dff7'),
      ('public._e1_autor_preencher_rodar()', 'e1e7e01a38abcd010b142863752ee2e9', '19c097088dc7598c46fef918c33c6651'),
      ('public.salvar_plan_tecido(uuid,jsonb,integer)', 'aa2d348e246d1f2c22a6605721a5d009', 'a61bc44ba90fe152254e8750e4499786')
    ) AS f(sig, antes, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'e1b8_dep: % com texto inesperado (md5 %) - nao e o ANTES nem o DEPOIS; outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_audit_sobra(uuid,text,text,uuid,integer,text,integer,integer,jsonb)', '6eebb3053e965e6d4acaec1742bf43e8'),
      ('public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)', 'f236d2ac512b87960080a271deb02011')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NULL THEN
      v_ausentes := v_ausentes + 1;
    ELSIF v = r.depois THEN
      v_depois := v_depois + 1;
    ELSE
      RAISE EXCEPTION 'e1b8_dep: % ja existe com outro texto (md5 %) - nao sobrescrevo', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT (v_ausentes = 2 OR v_depois = 2) THEN
    RAISE EXCEPTION 'e1b8_dep: estado misto (so parte das 2 funcoes novas existe) - confira antes de aplicar' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) AS FUNCOES (as 2 novas primeiro: o gravador e o Salvar unico as chamam)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._e1_audit_sobra(_tenant uuid, _tabela text, _entidade text, _registro uuid, _vn integer, _cor text, _total integer, _sobra integer, _grades jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_nome text;
  v_vals text;
BEGIN
  -- [E1 delta da sobra, 16/dez, 13.2] UMA linha de audit_log por cor confirmada: acao 'confirmar_sobra' (texto livre, como regerar_skus_loja), `_entidade` 'Grade' (card: tabela modelo_grades, registro = o card) ou
  -- 'Plan. Tecido' (vaga sem card: tabela plan_tecido_variantes, registro = a vaga), quem = auth.uid() (nome = users.nome, senao o e-mail), `dados` no formato de/para que o Historico e a Auditoria ja desenham:
  -- {"Grade v<n> - <cor> - sobra confirmada": {"para": "total T - sobram S - grade a/b/c"}} (os tamanhos na ordem da grade da loja). INSERT direto (o _audit_evento_secao grava sempre 'editar'); a auditoria NUNCA derruba o Salvar.
  SELECT coalesce(u.nome, u.email) INTO v_nome FROM public.users u WHERE u.id = v_user;
  SELECT string_agg(coalesce(CASE WHEN jsonb_typeof(_grades) = 'object' THEN _grades ->> t.k END, '0'), '/' ORDER BY t.n) INTO v_vals
    FROM unnest(public._e1_tamanhos_loja(_tenant)) WITH ORDINALITY AS t(k, n);
  INSERT INTO public.audit_log (tenant_id, user_id, user_nome, acao, entidade, tabela, registro_id, descricao, dados)
  VALUES (_tenant, v_user, v_nome, 'confirmar_sobra', _entidade, _tabela, _registro,
          E'Confirmou sobra de ' || coalesce(_sobra, 0)::text || E' pe\u00e7a(s) pela propor\u00e7\u00e3o',
          jsonb_build_object('Grade v' || coalesce(_vn, 0)::text || CASE WHEN nullif(btrim(coalesce(_cor, '')), '') IS NOT NULL THEN E' \u00b7 ' || btrim(_cor) ELSE '' END || E' \u00b7 sobra confirmada',
                             jsonb_build_object('para', E'total ' || coalesce(_total, 0)::text || E' \u00b7 sobram ' || coalesce(_sobra, 0)::text || E' \u00b7 grade ' || coalesce(v_vals, ''))));
EXCEPTION WHEN OTHERS THEN
  RETURN;
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_plano_marcas_aplicar(_colecao_id uuid, _antes jsonb, _arvore jsonb, _recusar boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_agora timestamptz := clock_timestamp();
  v_tenant uuid;
  v_tams text[];
  v_conf jsonb;
  r record;
  a jsonb;
  v_chave text;
  v_prop jsonb;
  v_tipo text;
  v_ok boolean;
  v_pedida boolean;
  v_mudou boolean;
  v_sp uuid;
  v_se timestamptz;
  v_tp uuid;
  v_te timestamptz;
  v_soma numeric;
  v_cor text;
BEGIN
  -- [E1 delta da sobra, 16/dez, 13.2/13.7] Depois do core do Salvar do plano (que apaga e reinsere as variantes: as 4 colunas voltam NULAS), devolve as MARCAS do Tecido 1 de cada vaga da colecao, por chave
  -- `slot_id|tipo|numero|variante_tecido_id (ou c:<cor> / a:<apelido>)`, a partir da FOTO de antes do core (`_antes`) e dos `confirma_sobra` do `_arvore`:
  --  * autor do total: o da foto se o total e o mesmo; senao (auth.uid(), now()) quando total > 0;
  --  * confirmacao: NULA quando a linha nao esta na forma da sobra aceita (tamanhos = conta nova e 0 < total - soma < S, com a proporcao da vaga ou, com card, a do card); `confirma_sobra = true` no `_arvore` = marca NOVA
  --    (auth.uid(), clock_timestamp()) + 1 linha de auditoria, SO para a vaga SEM card (a vaga COM card confirma pelo `_cards` do Salvar unico, que audita no gravador: no `_arvore` a confirmacao dela e IGNORADA - senao
  --    a marca nasceria sem auditoria e o card a herdaria pela copia); foto com marca e (total, grades, proporcao) iguais = marca restaurada;
  --  * vaga SEM card cuja sobra aceita MUDOU nesta gravacao (ou nasceu) e nao foi confirmada = P0001 `sobra_nao_confirmada: vaga <slot_id> v<ordem> total T sobra S` (nada fica gravado: a txn inteira cai) quando
  --    `_recusar` (o Salvar unico); com `_recusar` falso (o Salvar velho do plano) NAO recusa: so devolve as marcas das linhas cuja grade nao mudou e a sobra mudada sem confirmar fica sem marca;
  --    linha nao mexida passa como esta (marca nula); vaga COM card: o card manda (a derivacao espelha as marcas dele no plano).
  SELECT c.tenant_id INTO v_tenant FROM public.colecoes c WHERE c.id = _colecao_id;
  IF v_tenant IS NULL THEN
    RETURN;
  END IF;
  v_tams := public._e1_tamanhos_loja(v_tenant);
  -- os `confirma_sobra = true` do _arvore, por chave (so vaga com id: a vaga nova sem id nao tem como casar)
  SELECT coalesce(jsonb_object_agg(x.k, true), '{}'::jsonb) INTO v_conf
    FROM (SELECT (sl.value ->> 'id') || '|' || coalesce(nullif(m.value ->> 'tipo', ''), 'tecido') || '|' || coalesce((m.value ->> 'numero')::integer, 1)::text || '|'
                 || coalesce(nullif(v.value ->> 'variante_tecido_id', ''), 'c:' || nullif(v.value ->> 'cor_id', ''), 'a:' || nullif(v.value ->> 'cor_apelido_id', '')) AS k
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_arvore -> 'subcolecoes') = 'array' THEN _arvore -> 'subcolecoes' ELSE '[]'::jsonb END) AS sc(value)
            CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(sc.value -> 'linhas') = 'array' THEN sc.value -> 'linhas' ELSE '[]'::jsonb END) AS ln(value)
            CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(ln.value -> 'slots') = 'array' THEN ln.value -> 'slots' ELSE '[]'::jsonb END) AS sl(value)
            CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(sl.value -> 'materiais') = 'array' THEN sl.value -> 'materiais' ELSE '[]'::jsonb END) AS m(value)
            CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m.value -> 'variantes') = 'array' THEN m.value -> 'variantes' ELSE '[]'::jsonb END) AS v(value)
           WHERE jsonb_typeof(sl.value) = 'object' AND nullif(sl.value ->> 'id', '') IS NOT NULL AND (v.value -> 'confirma_sobra') = 'true'::jsonb) x
   WHERE x.k IS NOT NULL;
  FOR r IN
    SELECT pv.id, s.id AS slot_id, s.modelo_id, s.proporcoes AS s_prop, s.tamanho_tipo AS s_tipo, mo.proporcoes AS m_prop, mo.tamanho_tipo AS m_tipo,
           pm.tipo, pm.numero, pv.ordem, pv.variante_tecido_id, pv.cor_id, pv.cor_apelido_id, pv.grades, pv.grade_total,
           pv.sobra_confirmada_por AS sp, pv.sobra_confirmada_em AS se, pv.grade_total_por AS tp, pv.grade_total_em AS te
      FROM public.plan_tecido p
      JOIN public.plan_tecido_subcolecoes ps ON ps.plan_id = p.id
      JOIN public.plan_tecido_linhas l ON l.sub_id = ps.id
      JOIN public.plan_tecido_slots s ON s.linha_ref_id = l.id
      JOIN public.plan_tecido_materiais pm ON pm.slot_id = s.id AND pm.tipo = 'tecido' AND pm.numero = 1
      JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id
      LEFT JOIN public.modelos mo ON mo.id = s.modelo_id AND mo.tenant_id = p.tenant_id
     WHERE p.colecao_id = _colecao_id AND p.tenant_id = v_tenant
     ORDER BY s.slot_index, s.id, pv.ordem, pv.id
  LOOP
    v_chave := r.slot_id::text || '|' || r.tipo || '|' || r.numero::text || '|' || coalesce(r.variante_tecido_id::text, 'c:' || r.cor_id::text, 'a:' || r.cor_apelido_id::text);
    a := CASE WHEN v_chave IS NULL THEN NULL ELSE _antes -> v_chave END;
    -- a proporcao e o tipo de tamanho da vaga (com card: os do card)
    v_prop := CASE WHEN r.modelo_id IS NOT NULL AND r.m_prop IS NOT NULL THEN r.m_prop ELSE r.s_prop END;
    v_tipo := CASE WHEN r.modelo_id IS NOT NULL THEN r.m_tipo ELSE r.s_tipo END;
    v_ok := public._e1_sobra_aceita(r.grades, r.grade_total, coalesce(v_prop, '{}'::jsonb), v_tams, v_tipo);
    -- a confirmacao do `_arvore` so vale para a vaga SEM card (a do card e do `_cards`, que audita)
    v_pedida := v_chave IS NOT NULL AND r.modelo_id IS NULL AND coalesce((v_conf ->> v_chave)::boolean, false);
    -- quem/quando colocou o total: o da foto se o total e o mesmo; senao quem salvou agora (total > 0)
    IF a IS NOT NULL AND (a ->> 't')::integer IS NOT DISTINCT FROM r.grade_total THEN
      v_tp := nullif(a ->> 'tp', '')::uuid;
      v_te := nullif(a ->> 'te', '')::timestamptz;
    ELSIF r.grade_total > 0 THEN
      v_tp := v_uid;
      v_te := now();
    ELSE
      v_tp := NULL;
      v_te := NULL;
    END IF;
    v_sp := NULL;
    v_se := NULL;
    IF v_ok AND v_pedida THEN
      v_sp := v_uid;
      v_se := v_agora;
    ELSIF v_ok AND a IS NOT NULL AND (a ->> 'se') IS NOT NULL AND (a ->> 't')::integer IS NOT DISTINCT FROM r.grade_total AND (a -> 'g') IS NOT DISTINCT FROM r.grades
          AND (a -> 'p') IS NOT DISTINCT FROM coalesce(v_prop, '{}'::jsonb) THEN
      v_sp := nullif(a ->> 'sp', '')::uuid;
      v_se := (a ->> 'se')::timestamptz;
    ELSIF v_ok AND r.modelo_id IS NULL THEN
      -- vaga SEM card: sobra aceita, sem confirmacao e sem marca valida da foto; se a linha MUDOU (ou nasceu) nesta gravacao, nao fica gravada sem confirmar
      v_mudou := a IS NULL OR (a ->> 't')::integer IS DISTINCT FROM r.grade_total OR (a -> 'g') IS DISTINCT FROM r.grades OR (a -> 'p') IS DISTINCT FROM coalesce(v_prop, '{}'::jsonb);
      IF v_mudou AND coalesce(_recusar, true) THEN
        SELECT coalesce(sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) ELSE 0 END), 0) INTO v_soma
          FROM jsonb_each(CASE WHEN jsonb_typeof(r.grades) = 'object' THEN r.grades ELSE '{}'::jsonb END) AS ce;
        RAISE EXCEPTION 'sobra_nao_confirmada: vaga % v% total % sobra %', r.slot_id, r.ordem, r.grade_total, (r.grade_total - v_soma)::integer USING ERRCODE = 'P0001';
      END IF;
    END IF;
    IF (r.sp, r.se, r.tp, r.te) IS DISTINCT FROM (v_sp, v_se, v_tp, v_te) THEN
      UPDATE public.plan_tecido_variantes
         SET sobra_confirmada_por = v_sp, sobra_confirmada_em = v_se, grade_total_por = v_tp, grade_total_em = v_te
       WHERE id = r.id;
    END IF;
    IF v_ok AND v_pedida THEN
      SELECT concat_ws(' - ', coalesce(c.nome, pc.nome), coalesce(ap.nome, pap.nome)) INTO v_cor
        FROM (SELECT 1) AS one
        LEFT JOIN public.variantes_tecido vt ON vt.id = r.variante_tecido_id
        LEFT JOIN public.cores c ON c.id = vt.cor_id
        LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id
        LEFT JOIN public.cores pc ON pc.id = r.cor_id
        LEFT JOIN public.cores_apelido pap ON pap.id = r.cor_apelido_id;
      SELECT coalesce(sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) ELSE 0 END), 0) INTO v_soma
        FROM jsonb_each(CASE WHEN jsonb_typeof(r.grades) = 'object' THEN r.grades ELSE '{}'::jsonb END) AS ce;
      PERFORM public._e1_audit_sobra(v_tenant, 'plan_tecido_variantes', 'Plan. Tecido', r.slot_id, r.ordem, v_cor, r.grade_total, (r.grade_total - v_soma)::integer, r.grades);
    END IF;
  END LOOP;
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_grade_gravar(_modelo uuid, _linhas jsonb, _proporcoes jsonb DEFAULT NULL::jsonb, _incoerente text DEFAULT 'recusa'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_interno boolean;
  v_tipo text;
  v_oc boolean;
  v_prop_old jsonb;
  v_prop_ef jsonb;
  v_prop_mudou boolean;
  v_tams text[];
  v_n integer;
  i integer;
  j integer;
  e jsonb;
  v_txt text;
  v_vn integer;
  v_de integer;
  v_vns integer[] := '{}'::integer[];
  v_des integer[] := '{}'::integer[];
  v_exp boolean[] := '{}'::boolean[];
  v_dex integer[] := '{}'::integer[];
  v_oid uuid[];
  v_usados uuid[] := '{}'::uuid[];
  v_id uuid;
  v_tem_old boolean;
  v_old_g jsonb;
  v_old_t integer;
  v_old_p jsonb;
  v_old_vn integer;
  v_tot_in numeric;
  v_soma numeric;
  v_g jsonb;
  v_t numeric;
  v_destr boolean;
  v_refaz boolean;
  v_f_vn integer[] := '{}'::integer[];
  v_f_g jsonb[] := '{}'::jsonb[];
  v_f_t integer[] := '{}'::integer[];
  v_f_p jsonb[] := '{}'::jsonb[];
  v_f_oid uuid[] := '{}'::uuid[];
  v_f_ovn integer[] := '{}'::integer[];
  v_f_og jsonb[] := '{}'::jsonb[];
  v_f_ot integer[] := '{}'::integer[];
  v_f_op jsonb[] := '{}'::jsonb[];
  v_manter uuid[] := '{}'::uuid[];
  v_ref jsonb := '[]'::jsonb;
  v_avisos jsonb;
  v_tinha_pecas boolean;
  v_alguma_prog boolean;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_uid uuid := auth.uid();
  v_conf text;
  v_mk text;
  v_aceita boolean;
  v_sobra integer;
  v_old_em timestamptz;
  v_cp_ok boolean;
  v_cp_g jsonb;
  v_cp_t integer;
  v_cp_por uuid;
  v_cp_em timestamptz;
  v_cp_tpor uuid;
  v_cp_tem timestamptz;
  v_f_mk text[] := '{}'::text[];
  v_f_oem timestamptz[] := '{}'::timestamptz[];
  v_f_sb integer[] := '{}'::integer[];
  v_f_cpor uuid[] := '{}'::uuid[];
  v_f_cem timestamptz[] := '{}'::timestamptz[];
  v_f_ctp uuid[] := '{}'::uuid[];
  v_f_cte timestamptz[] := '{}'::timestamptz[];
  v_sob jsonb := '[]'::jsonb;
  v_agora timestamptz;
  v_guc text;
  v_cor text;
BEGIN
  -- E1 T2 / desenho 5.1 + 5.5: a UNICA gravacao da grade (modelo_grades) de um card. `_linhas` = o conjunto COMPLETO (linha ausente = some):
  --   [{variante_numero int, de int|null, grade_total int, grades object|null, refazer bool|null}]
  --   - `de` = numero ANTIGO da mesma cor (renumeracao: a Programada e a linha antiga seguem a cor); ausente = o proprio variante_numero. Um `de` explicito vence
  --     o implicito (uma cor NOVA no numero X nao leva a linha antiga X que outra cor reivindicou).
  --   - `grades` objeto = modo TAMANHOS (Planejamento, CAD, revenda, importar, cor distribuida): total = soma dos tamanhos; `grade_total` ausente = a soma; que
  --     nao fecha com a soma: 'recusa' = P0001 grade_nao_fecha so se a linha MUDOU (a linha legada intocada passa); 'pc_vale' (so card interno) = o pc manda e os
  --     tamanhos sao refeitos pela conta unica.
  --   - `grades` ausente = modo PC (Plan. Tecido, so interno): os tamanhos so sao refeitos se o pc OU a proporcao mudou, a cor e nova, `refazer` = true ou pc <= 0;
  --     senao ficam os que estao (a grade feita a mao no Planejamento).
  --   - linha sem peca (total 0 e nenhum tamanho > 0) NAO e gravada. Conta unica e "fora da proporcao" SO para card interno (comprado/acessorio tem chave "UN").
  -- Escreve so a DIFERENCA (IS DISTINCT FROM; conjunto igual = nenhuma DML). Programada: preservada pela cor (`de`); card INTERNO com Ordem de Criacao enviada, sem
  -- nenhuma Programada e que RECEBE a 1a grade com pecas (antes nao tinha peca nenhuma) guarda a grade gravada como meta, em toda linha com pecas (R3).
  -- `_proporcoes` nao nulo e diferente da gravada = UPDATE em modelos.proporcoes (depois de calcular o "fora da proporcao de antes"). No fim chama a derivacao do plano.
  -- Devolve {"refeitas": [{variante_numero, antes, depois, fora_antes}], "avisos": <derivacao do plano>}. Quem decide "nao travado" e quem chama (nao chama
  -- _custo_fechado_barra aqui); o trg_aab_custo_fechado segue recusando escrita de usuario em card de custo fechado.
  -- [E1 delta da sobra, 16/dez, 13.1/13.2] A SOBRA PELA PROPORCAO NAO E REPARTIDA: o pc digitado (ex.: 74 em 1-2-3-3) fica gravado em `grade_total` e os tamanhos ficam na conta nova (8/16/24/24 = 72). A linha ganha
  -- `confirma_sobra` (JSON true | false | ausente) e `copia_de` ({tabela: modelo_grades | plan_tecido_variantes, id}: so o SERVIDOR monta; o payload do usuario nunca a traz). Valor final (g, t) + marca, nesta ordem de
  -- checagem: TAMANHOS (a) total ausente ou = soma -> (g, soma), sem marca; (d) linha IGUAL a gravada (g e t) -> fica como esta (a marca, se ha, tem de seguir valida com a proporcao de agora, senao grade_nao_fecha);
  -- (b) card interno, tamanhos = a conta nova com 0 < t - soma < S, e confirma_sobra = true OU copia_de valida -> (g, t) + marca; (c) 'pc_vale' + interno -> g refeito pela conta nova: sem sobra (g, t = soma), com sobra
  -- e confirmacao/copia -> (g, t) + marca, confirma_sobra = false -> sobra_nao_confirmada, chave ausente (caminho antigo) -> g pelo MAIOR RESTO (_e1_destrinchar_mr, sem marca); (e) interno com sobra aceita sem confirmacao -> P0001
  -- sobra_nao_confirmada; (f) senao grade_nao_fecha. PC: linha inalterada (pc igual > 0, proporcao igual, sem refazer, marca - se ha - ainda valida) = nada muda; senao g = conta nova com t = pc (nao mais a soma):
  -- sem sobra = sem marca; com sobra, a mesma regra de confirmacao do 'pc_vale'. MARCA NOVA = (auth.uid(), clock_timestamp()) + 1 linha de auditoria (_e1_audit_sobra); copia_de valida = mesma loja, mesmo total, origem
  -- confirmada e na forma da conta nova com a proporcao de agora: copia sobra_confirmada_* e grade_total_* da origem (sem nova auditoria). A GUC app.e1_marcas_sistema fica 'on' SO em volta do INSERT/UPDATE que escreve marca
  -- e volta ao valor de antes (o gatilho das marcas so aceita marca vinda do servidor). `modelos.proporcoes` (quando muda) entra ANTES das linhas (a trava le a proporcao do card). Devolve tambem
  -- "sobras": [{variante_numero, total, sobra, confirmada_agora}] das linhas que terminam com sobra confirmada.
  IF _incoerente IS NULL OR _incoerente NOT IN ('recusa', 'pc_vale') THEN
    RAISE EXCEPTION 'grade_incoerente_invalido: use recusa ou pc_vale' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(_linhas) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'grade_linhas_invalidas: esperado uma lista' USING ERRCODE = 'P0001';
  END IF;
  SELECT m.tenant_id, m.origem, m.tamanho_tipo, coalesce(m.ordem_criacao_enviada, false), coalesce(m.proporcoes, '{}'::jsonb)
    INTO v_tenant, v_origem, v_tipo, v_oc, v_prop_old
    FROM public.modelos m WHERE m.id = _modelo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'grade_modelo_inexistente' USING ERRCODE = 'P0001';
  END IF;
  v_interno := coalesce(v_origem, 'interno') = 'interno';
  v_prop_mudou := coalesce(jsonb_typeof(_proporcoes) = 'object' AND _proporcoes IS DISTINCT FROM v_prop_old, false);
  v_prop_ef := CASE WHEN v_prop_mudou THEN _proporcoes ELSE v_prop_old END;
  IF v_interno THEN
    v_tams := public._e1_tamanhos_loja(v_tenant);
  END IF;

  -- (1) valida as linhas e acha a linha ANTIGA de cada uma (por `de`; o `de` explicito reivindica primeiro)
  v_n := jsonb_array_length(_linhas);
  v_oid := array_fill(NULL::uuid, ARRAY[v_n]);
  FOR i IN 1..v_n LOOP
    e := _linhas -> (i - 1);
    IF jsonb_typeof(e) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'grade_linha_invalida: a linha % nao e um objeto', i USING ERRCODE = 'P0001';
    END IF;
    v_txt := e ->> 'variante_numero';
    IF v_txt IS NULL OR v_txt !~ '^[0-9]+$' OR length(v_txt) > 9 THEN
      RAISE EXCEPTION 'grade_linha_invalida: variante_numero da linha % (esperado inteiro)', i USING ERRCODE = 'P0001';
    END IF;
    v_vn := v_txt::integer;
    IF v_vn = ANY (v_vns) THEN
      RAISE EXCEPTION 'grade_linha_invalida: variante_numero % repetido', v_vn USING ERRCODE = 'P0001';
    END IF;
    v_txt := e ->> 'de';
    IF v_txt IS NULL THEN
      v_de := v_vn;
      v_exp := v_exp || false;
    ELSE
      IF v_txt !~ '^[0-9]+$' OR length(v_txt) > 9 THEN
        RAISE EXCEPTION 'grade_linha_invalida: de da linha % (esperado inteiro)', i USING ERRCODE = 'P0001';
      END IF;
      v_de := v_txt::integer;
      IF v_de = ANY (v_dex) THEN
        RAISE EXCEPTION 'grade_linha_invalida: duas linhas reivindicam a mesma cor de origem (de %)', v_de USING ERRCODE = 'P0001';
      END IF;
      v_dex := v_dex || v_de;
      v_exp := v_exp || true;
    END IF;
    v_vns := v_vns || v_vn;
    v_des := v_des || v_de;
  END LOOP;
  FOR i IN 1..v_n LOOP
    IF v_exp[i] THEN
      SELECT mg.id INTO v_id FROM public.modelo_grades mg
       WHERE mg.modelo_id = _modelo AND mg.variante_numero = v_des[i] AND NOT (mg.id = ANY (v_usados))
       ORDER BY mg.created_at, mg.id LIMIT 1;
      IF FOUND THEN
        v_oid[i] := v_id;
        v_usados := v_usados || v_id;
      END IF;
    END IF;
  END LOOP;
  FOR i IN 1..v_n LOOP
    IF NOT v_exp[i] THEN
      SELECT mg.id INTO v_id FROM public.modelo_grades mg
       WHERE mg.modelo_id = _modelo AND mg.variante_numero = v_des[i] AND NOT (mg.id = ANY (v_usados))
       ORDER BY mg.created_at, mg.id LIMIT 1;
      IF FOUND THEN
        v_oid[i] := v_id;
        v_usados := v_usados || v_id;
      END IF;
    END IF;
  END LOOP;

  -- (2) o valor FINAL de cada linha (nenhuma DML ainda: uma recusa aqui nao grava nada)
  FOR i IN 1..v_n LOOP
    e := _linhas -> (i - 1);
    v_vn := v_vns[i];
    v_tem_old := v_oid[i] IS NOT NULL;
    v_old_g := NULL; v_old_t := NULL; v_old_p := NULL; v_old_vn := NULL; v_old_em := NULL;
    IF v_tem_old THEN
      SELECT mg.grades, mg.grade_total, mg.grades_programada, mg.variante_numero, mg.sobra_confirmada_em INTO v_old_g, v_old_t, v_old_p, v_old_vn, v_old_em
        FROM public.modelo_grades mg WHERE mg.id = v_oid[i];
    END IF;
    v_destr := false;
    v_mk := 'none';
    v_conf := CASE WHEN jsonb_typeof(e -> 'confirma_sobra') = 'boolean' THEN e ->> 'confirma_sobra' END;
    -- `grade_total` que nao e numero (ou que nao cabe em integer) = P0001 ASCII, nunca o 22P02/22003 cru; so aqui, antes de qualquer DML
    v_txt := btrim(coalesce(e ->> 'grade_total', ''));
    IF v_txt <> '' AND (v_txt !~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' OR length(v_txt) > 12) THEN
      RAISE EXCEPTION 'grade_linha_invalida: v% grade_total (esperado numero)', v_vn USING ERRCODE = 'P0001';
    END IF;
    v_tot_in := round(NULLIF(v_txt, '')::numeric);
    IF abs(v_tot_in) > 2147483647 THEN
      RAISE EXCEPTION 'grade_linha_invalida: v% grade_total (esperado numero)', v_vn USING ERRCODE = 'P0001';
    END IF;
    -- copia_de (montado SO no servidor): a marca da linha de origem vale se e da MESMA loja, tem o MESMO total, esta confirmada e na forma da conta nova com a proporcao de agora
    v_cp_ok := false;
    v_cp_por := NULL; v_cp_em := NULL; v_cp_tpor := NULL; v_cp_tem := NULL;
    IF v_interno AND v_tot_in IS NOT NULL AND jsonb_typeof(e -> 'copia_de') = 'object' AND (e -> 'copia_de' ->> 'id') ~* v_uuid THEN
      IF (e -> 'copia_de' ->> 'tabela') = 'modelo_grades' THEN
        SELECT og.grades, og.grade_total, og.sobra_confirmada_por, og.sobra_confirmada_em, og.grade_total_por, og.grade_total_em
          INTO v_cp_g, v_cp_t, v_cp_por, v_cp_em, v_cp_tpor, v_cp_tem
          FROM public.modelo_grades og JOIN public.modelos om ON om.id = og.modelo_id
         WHERE og.id = (e -> 'copia_de' ->> 'id')::uuid AND om.tenant_id = v_tenant AND og.sobra_confirmada_em IS NOT NULL;
        v_cp_ok := FOUND;
      ELSIF (e -> 'copia_de' ->> 'tabela') = 'plan_tecido_variantes' THEN
        SELECT pv.grades, pv.grade_total, pv.sobra_confirmada_por, pv.sobra_confirmada_em, pv.grade_total_por, pv.grade_total_em
          INTO v_cp_g, v_cp_t, v_cp_por, v_cp_em, v_cp_tpor, v_cp_tem
          FROM public.plan_tecido_variantes pv
          JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id
          JOIN public.plan_tecido_slots os ON os.id = pm.slot_id
         WHERE pv.id = (e -> 'copia_de' ->> 'id')::uuid AND os.tenant_id = v_tenant AND pv.sobra_confirmada_em IS NOT NULL;
        v_cp_ok := FOUND;
      END IF;
      IF v_cp_ok AND (v_cp_t IS DISTINCT FROM v_tot_in::integer OR NOT public._e1_sobra_aceita(v_cp_g, v_cp_t, v_prop_ef, v_tams, v_tipo)) THEN
        v_cp_ok := false;
      END IF;
    END IF;
    IF jsonb_typeof(e -> 'grades') = 'object' THEN
      -- modo TAMANHOS
      v_g := e -> 'grades';
      v_soma := coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(v_g) AS ce), 0);
      IF v_tot_in IS NULL OR v_tot_in = v_soma THEN
        -- (a) total ausente ou = soma: vale a soma dos tamanhos; sem marca de sobra
        v_t := v_soma;
      ELSE
        v_aceita := v_interno AND public._e1_sobra_aceita(v_g, v_tot_in::integer, v_prop_ef, v_tams, v_tipo);
        IF v_tem_old AND v_old_g IS NOT DISTINCT FROM v_g AND v_old_t IS NOT DISTINCT FROM v_tot_in::integer
           AND NOT (v_old_em IS NULL AND v_aceita AND v_conf = 'true') THEN
          -- (d) linha IGUAL a gravada (nao foi mexida): passa como esta; a marca que ela tem so segue se ainda e valida com a proporcao de agora (o 2o gravador da mesma txn cai aqui: nao gera 2a marca nem 2a auditoria)
          IF v_old_em IS NOT NULL AND NOT v_aceita THEN
            RAISE EXCEPTION 'grade_nao_fecha: v% total % soma %', v_vn, v_tot_in, v_soma USING ERRCODE = 'P0001';
          END IF;
          v_t := v_tot_in;
          IF v_old_em IS NOT NULL THEN
            v_mk := 'keep';
          END IF;
        ELSIF v_aceita AND (v_conf = 'true' OR v_cp_ok) THEN
          -- (b) a sobra pela proporcao, confirmada (ou copiada de uma linha confirmada)
          v_t := v_tot_in;
          v_mk := CASE WHEN v_conf = 'true' THEN 'new' ELSE 'copy' END;
        ELSIF _incoerente = 'pc_vale' AND v_interno THEN
          -- (c) o pc manda: os tamanhos sao refeitos pela conta nova; com sobra so fica gravada se confirmada/copiada, sem a chave (caminho antigo) vai pelo maior resto
          v_g := public._e1_destrinchar(v_tot_in::integer, v_prop_ef, v_tams, v_tipo);
          v_sobra := public._e1_sobra(v_tot_in::integer, v_prop_ef, v_tams, v_tipo);
          IF v_sobra > 0 AND v_conf = 'true' THEN
            v_mk := 'new';
          ELSIF v_sobra > 0 AND v_cp_ok THEN
            v_mk := 'copy';
          ELSIF v_sobra > 0 AND v_conf = 'false' THEN
            RAISE EXCEPTION 'sobra_nao_confirmada: v% total % sobra %', v_vn, v_tot_in, v_sobra USING ERRCODE = 'P0001';
          ELSIF v_sobra > 0 THEN
            v_g := public._e1_destrinchar_mr(v_tot_in::integer, v_prop_ef, v_tams, v_tipo);
          END IF;
          v_soma := coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(v_g) AS ce), 0);
          v_t := CASE WHEN v_mk IN ('new', 'copy') THEN v_tot_in ELSE v_soma END;
          v_destr := true;
        ELSIF v_aceita THEN
          -- (e) a forma certa da sobra, sem confirmacao
          RAISE EXCEPTION 'sobra_nao_confirmada: v% total % sobra %', v_vn, v_tot_in, v_tot_in - v_soma USING ERRCODE = 'P0001';
        ELSE
          -- (f)
          RAISE EXCEPTION 'grade_nao_fecha: v% total % soma %', v_vn, v_tot_in, v_soma USING ERRCODE = 'P0001';
        END IF;
      END IF;
    ELSE
      -- modo PC (so card interno)
      IF NOT v_interno THEN
        RAISE EXCEPTION 'grade_pc_so_interno: v% (linha sem tamanhos so vale em card interno)', v_vn USING ERRCODE = 'P0001';
      END IF;
      v_tot_in := greatest(coalesce(v_tot_in, 0), 0);
      v_refaz := coalesce(e ->> 'refazer', '') = 'true';
      IF v_tem_old AND v_tot_in > 0 AND v_old_t IS NOT DISTINCT FROM v_tot_in::integer AND NOT v_prop_mudou AND NOT v_refaz
         AND (v_old_em IS NULL OR public._e1_sobra_aceita(v_old_g, v_old_t, v_prop_ef, v_tams, v_tipo)) THEN
        -- linha inalterada (a Programada e a grade feita a mao ficam; a marca, se ha, segue valida)
        v_g := v_old_g;
        v_t := v_old_t;
        IF v_old_em IS NOT NULL THEN
          v_mk := 'keep';
        END IF;
      ELSE
        v_g := public._e1_destrinchar(v_tot_in::integer, v_prop_ef, v_tams, v_tipo);
        v_sobra := public._e1_sobra(v_tot_in::integer, v_prop_ef, v_tams, v_tipo);
        IF v_sobra > 0 AND v_conf = 'true' THEN
          v_mk := 'new';
        ELSIF v_sobra > 0 AND v_cp_ok THEN
          v_mk := 'copy';
        ELSIF v_sobra > 0 AND v_conf = 'false' THEN
          RAISE EXCEPTION 'sobra_nao_confirmada: v% total % sobra %', v_vn, v_tot_in, v_sobra USING ERRCODE = 'P0001';
        ELSIF v_sobra > 0 THEN
          v_g := public._e1_destrinchar_mr(v_tot_in::integer, v_prop_ef, v_tams, v_tipo);
        END IF;
        v_t := coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(v_g) AS ce), 0);
        IF v_mk IN ('new', 'copy') THEN
          v_t := v_tot_in;
        END IF;
        v_destr := true;
      END IF;
      v_soma := coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(v_g) AS ce), 0);
    END IF;
    -- [E1 revisao final, I1] cor DISTRIBUIDA por loja nunca vira sobra (13.2), inclusive no servidor: a confirmacao (ou a copia) numa cor do Tecido 1 que tem distribuicao em alguma vaga deste card = grade_nao_fecha
    -- (a MESMA recusa do Plan. Tecido). A cor = a variante do Tecido 1 na ordem v_vn; so olha quando a linha vai ganhar marca.
    IF v_mk IN ('new', 'copy') AND EXISTS (
         SELECT 1 FROM public.modelo_tecidos mt
           JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
           JOIN public.plan_tecido_slots ps ON ps.modelo_id = _modelo
           JOIN public.plan_tecido_materiais pm ON pm.slot_id = ps.id AND pm.tipo = 'tecido' AND pm.numero = 1
           JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id AND pv.variante_tecido_id = mtv.variante_tecido_id
          WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.ordem = v_vn
            AND pv.distribuicao IS NOT NULL AND pv.distribuicao <> '{}'::jsonb) THEN
      RAISE EXCEPTION 'grade_nao_fecha: v% total % soma %', v_vn, v_tot_in, v_soma USING ERRCODE = 'P0001';
    END IF;
    IF v_t > 2147483647 OR v_soma > 2147483647 THEN
      RAISE EXCEPTION 'grade_linha_invalida: v% soma dos tamanhos fora do limite', v_vn USING ERRCODE = 'P0001';
    END IF;
    -- linha sem peca nao e gravada (a antiga, se havia, sai no DELETE)
    IF NOT (v_t > 0 OR v_soma > 0) THEN
      CONTINUE;
    END IF;
    IF v_destr AND v_tem_old AND v_g IS DISTINCT FROM v_old_g THEN
      v_ref := v_ref || jsonb_build_object(
        'variante_numero', v_vn,
        'antes', jsonb_build_object('grades', v_old_g, 'grade_total', v_old_t),
        'depois', jsonb_build_object('grades', v_g, 'grade_total', v_t::integer),
        'fora_antes', public._e1_fora_da_proporcao(v_old_g, v_old_t, v_prop_old, v_tams, v_tipo));
    END IF;
    v_f_vn := array_append(v_f_vn, v_vn);
    v_f_g := array_append(v_f_g, v_g);
    v_f_t := array_append(v_f_t, v_t::integer);
    v_f_p := array_append(v_f_p, v_old_p);
    v_f_oid := array_append(v_f_oid, v_oid[i]);
    v_f_ovn := array_append(v_f_ovn, v_old_vn);
    v_f_og := array_append(v_f_og, v_old_g);
    v_f_ot := array_append(v_f_ot, v_old_t);
    v_f_op := array_append(v_f_op, v_old_p);
    v_f_mk := array_append(v_f_mk, v_mk);
    v_f_oem := array_append(v_f_oem, v_old_em);
    v_f_sb := array_append(v_f_sb, greatest(v_t - v_soma, 0)::integer);
    v_f_cpor := array_append(v_f_cpor, v_cp_por);
    v_f_cem := array_append(v_f_cem, v_cp_em);
    v_f_ctp := array_append(v_f_ctp, v_cp_tpor);
    v_f_cte := array_append(v_f_cte, v_cp_tem);
    IF v_mk IN ('new', 'copy', 'keep') AND v_t > v_soma THEN
      v_sob := v_sob || jsonb_build_object('variante_numero', v_vn, 'total', v_t::integer, 'sobra', (v_t - v_soma)::integer, 'confirmada_agora', v_mk = 'new');
    END IF;
    IF v_oid[i] IS NOT NULL THEN
      v_manter := v_manter || v_oid[i];
    END IF;
  END LOOP;

  -- (3) Programada (R3): preservada acima (v_f_p = a da linha antiga da cor). Captura: so card INTERNO com Ordem enviada, que nao tinha peca nenhuma, passa a
  -- ter, e nao tem Programada em linha nenhuma (nula ou {}): a grade gravada vira a meta de toda linha com pecas.
  IF v_interno AND v_oc AND coalesce(array_length(v_f_vn, 1), 0) > 0 THEN
    v_tinha_pecas := EXISTS (
      SELECT 1 FROM public.modelo_grades mg
       WHERE mg.modelo_id = _modelo
         AND (coalesce(mg.grade_total, 0) > 0
              OR (jsonb_typeof(mg.grades) = 'object' AND EXISTS (SELECT 1 FROM jsonb_each(mg.grades) AS ce WHERE CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END > 0))));
    v_alguma_prog := EXISTS (SELECT 1 FROM unnest(v_f_p) AS u(p) WHERE jsonb_typeof(u.p) = 'object' AND u.p <> '{}'::jsonb);
    IF NOT v_tinha_pecas AND NOT v_alguma_prog THEN
      FOR j IN 1..array_length(v_f_vn, 1) LOOP
        IF coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(v_f_g[j]) AS ce), 0) > 0 THEN
          v_f_p[j] := v_f_g[j];
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- (4) so a diferenca: apaga o que nao fica, atualiza o que mudou, insere o que e novo (conjunto igual = nenhuma DML). A proporcao nova do card entra ANTES das linhas (a trava le a proporcao do card);
  -- a marca da sobra (nova ou copiada) so e escrita com a GUC app.e1_marcas_sistema = 'on' em volta do proprio INSERT/UPDATE, restaurada logo depois
  IF v_prop_mudou THEN
    UPDATE public.modelos SET proporcoes = _proporcoes WHERE id = _modelo AND proporcoes IS DISTINCT FROM _proporcoes;
  END IF;
  IF EXISTS (SELECT 1 FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo AND NOT (mg.id = ANY (v_manter))) THEN
    DELETE FROM public.modelo_grades WHERE modelo_id = _modelo AND NOT (id = ANY (v_manter));
  END IF;
  v_agora := clock_timestamp();
  v_guc := coalesce(current_setting('app.e1_marcas_sistema', true), '');
  FOR j IN 1..coalesce(array_length(v_f_vn, 1), 0) LOOP
    IF v_f_oid[j] IS NULL THEN
      IF v_f_mk[j] IN ('new', 'copy') THEN
        PERFORM set_config('app.e1_marcas_sistema', 'on', true);
        INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, grades_programada, sobra_confirmada_por, sobra_confirmada_em, grade_total_por, grade_total_em)
        VALUES (_modelo, v_f_vn[j], v_f_g[j], v_f_t[j], v_f_p[j],
                CASE WHEN v_f_mk[j] = 'new' THEN v_uid ELSE v_f_cpor[j] END, CASE WHEN v_f_mk[j] = 'new' THEN v_agora ELSE v_f_cem[j] END,
                CASE WHEN v_f_mk[j] = 'new' THEN NULL ELSE v_f_ctp[j] END, CASE WHEN v_f_mk[j] = 'new' THEN NULL ELSE v_f_cte[j] END);
        PERFORM set_config('app.e1_marcas_sistema', v_guc, true);
      ELSE
        INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, grades_programada)
        VALUES (_modelo, v_f_vn[j], v_f_g[j], v_f_t[j], v_f_p[j]);
      END IF;
    ELSIF (v_f_ovn[j], v_f_og[j], v_f_ot[j], v_f_op[j]) IS DISTINCT FROM (v_f_vn[j], v_f_g[j], v_f_t[j], v_f_p[j])
          OR v_f_mk[j] IN ('new', 'copy') OR (v_f_mk[j] = 'none' AND v_f_oem[j] IS NOT NULL) THEN
      IF v_f_mk[j] = 'new' THEN
        PERFORM set_config('app.e1_marcas_sistema', 'on', true);
        UPDATE public.modelo_grades
           SET variante_numero = v_f_vn[j], grades = v_f_g[j], grade_total = v_f_t[j], grades_programada = v_f_p[j], sobra_confirmada_por = v_uid, sobra_confirmada_em = v_agora
         WHERE id = v_f_oid[j];
        PERFORM set_config('app.e1_marcas_sistema', v_guc, true);
      ELSIF v_f_mk[j] = 'copy' THEN
        PERFORM set_config('app.e1_marcas_sistema', 'on', true);
        UPDATE public.modelo_grades
           SET variante_numero = v_f_vn[j], grades = v_f_g[j], grade_total = v_f_t[j], grades_programada = v_f_p[j], sobra_confirmada_por = v_f_cpor[j], sobra_confirmada_em = v_f_cem[j], grade_total_por = v_f_ctp[j], grade_total_em = v_f_cte[j]
         WHERE id = v_f_oid[j];
        PERFORM set_config('app.e1_marcas_sistema', v_guc, true);
      ELSIF v_f_mk[j] = 'none' AND v_f_oem[j] IS NOT NULL THEN
        PERFORM set_config('app.e1_marcas_sistema', 'on', true);
        UPDATE public.modelo_grades
           SET variante_numero = v_f_vn[j], grades = v_f_g[j], grade_total = v_f_t[j], grades_programada = v_f_p[j], sobra_confirmada_por = NULL, sobra_confirmada_em = NULL
         WHERE id = v_f_oid[j];
        PERFORM set_config('app.e1_marcas_sistema', v_guc, true);
      ELSE
        UPDATE public.modelo_grades
           SET variante_numero = v_f_vn[j], grades = v_f_g[j], grade_total = v_f_t[j], grades_programada = v_f_p[j]
         WHERE id = v_f_oid[j];
      END IF;
    END IF;
    IF v_f_mk[j] = 'new' THEN
      SELECT concat_ws(' - ', c.nome, ap.nome) INTO v_cor
        FROM public.modelo_tecidos mt
        JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
        JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
        LEFT JOIN public.cores c ON c.id = vt.cor_id
        LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id
       WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.ordem = v_f_vn[j]
       ORDER BY mtv.id LIMIT 1;
      PERFORM public._e1_audit_sobra(v_tenant, 'modelo_grades', 'Grade', _modelo, v_f_vn[j], v_cor, v_f_t[j], v_f_sb[j], v_f_g[j]);
    END IF;
  END LOOP;

  -- (5) re-deriva a copia do plano (stub na T2; T3 a implementa)
  v_avisos := public._e1_plano_derivar(_modelo);
  RETURN jsonb_build_object('refeitas', v_ref, 'avisos', coalesce(v_avisos, '[]'::jsonb), 'sobras', v_sob);
END
$function$;

CREATE OR REPLACE FUNCTION public._salvar_modelo_bom_core(_modelo_id uuid, _tecidos jsonb, _aviamentos jsonb, _grades jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_user uuid := auth.uid();
  t jsonb;
  a jsonb;
  v_new_tid uuid;
  v_variante uuid;
  v_oc_link jsonb;
  v_idx int;
  v_gr_linhas jsonb;  -- [E1 T2] linhas da grade que vao a _e1_grade_gravar
  -- F5-3 Task 2: estado ANTERIOR por secao (capturado antes do delete-and-reinsert)
  v_aud_tec_antes jsonb;
  v_aud_avi_antes jsonb;
  v_aud_gr_antes jsonb;
  v_aud_diff jsonb;
  v_consumo_antes jsonb; v_loss_antes jsonb;  -- [Task 3] consumo/loss do BOM por numero|tipo ANTES do delete (preserva se o payload nao traz)
  v_consumo numeric; v_loss numeric;
BEGIN
  -- trava otimista (spec 2026-08-03)
  if _rev_base is not null then
    declare v_rev int;
    begin
      select rev into v_rev from public.modelos
        where id = _modelo_id and (tenant_id = public.get_user_tenant_id() or public.is_super_admin())
        for update;
      if v_rev is distinct from _rev_base then
        raise exception 'conflito_versao: o registro foi salvo por outra pessoa'
          using errcode = 'P0409';
      end if;
    end;
  end if;

  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT tenant_id INTO v_tenant FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Modelo não encontrado';
  END IF;

  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  -- [fechamento Task 3] custo fechado trava a composicao do custo (RPC de ficha, DEFINER - a trava mora DENTRO).
  -- Permite o aplicador de custo (GUC app.custo_sistema='on'); recusa escrita de usuario (auth.uid()) com custo fechado.
  PERFORM public._custo_fechado_barra(_modelo_id, true);

  -- [NOVO] Isolamento dos IDs aninhados: todos devem pertencer ao tenant do modelo.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    WHERE (tt->>'artigo_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.artigos x WHERE x.id=(tt->>'artigo_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Artigo de outra loja no BOM' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'variantes')='array' THEN tt->'variantes' ELSE '[]'::jsonb END) vv
    WHERE jsonb_typeof(vv) <> 'null' AND (vv#>>'{}') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(vv#>>'{}')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante de tecido de outra loja no BOM' USING ERRCODE='42501'; END IF;

  -- [casar variantes MULTI] cada elemento de 'complementas' agora é um ARRAY de
  -- uuids (variantes do Tecido 1 casadas com aquele slot). TODOS devem pertencer
  -- ao tenant do modelo — mesmo contrato dos demais ids aninhados. Um nível a
  -- mais de jsonb_array_elements: cc (o slot) é um array -> itera ce (cada uuid).
  -- cc não-array vira '[]' -> não itera (seguro; cobre payload legado escalar).
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'complementas')='array' THEN tt->'complementas' ELSE '[]'::jsonb END) cc
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(cc)='array' THEN cc ELSE '[]'::jsonb END) ce
    WHERE jsonb_typeof(ce) <> 'null' AND (ce#>>'{}') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(ce#>>'{}')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante complementar de outra loja no BOM' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'oc_links')='array' THEN tt->'oc_links' ELSE '[]'::jsonb END) ol
    WHERE (ol->>'variante_tecido_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(ol->>'variante_tecido_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante do vínculo de OC de outra loja no BOM' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'oc_links')='array' THEN tt->'oc_links' ELSE '[]'::jsonb END) ol
    WHERE (ol->>'oc_tecido_item_id') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.ocs_tecido_itens it
        JOIN public.ocs_tecido oc ON oc.id = it.oc_tecido_id
        WHERE it.id=(ol->>'oc_tecido_item_id')::uuid AND oc.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Item de OC de outra loja no vínculo do BOM' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'aviamento_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.aviamentos x WHERE x.id=(aa->>'aviamento_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Aviamento de outra loja no BOM' USING ERRCODE='42501'; END IF;

  -- Variante de aviamento (opcional): tem de pertencer ao tenant E ao aviamento da MESMA linha.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'variante_aviamento_id') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.variantes_aviamento va
        WHERE va.id = (aa->>'variante_aviamento_id')::uuid
          AND va.tenant_id = v_tenant
          AND va.aviamento_id = (aa->>'aviamento_id')::uuid)
  ) THEN RAISE EXCEPTION 'Variante de aviamento inválida (não pertence ao aviamento/loja) no BOM' USING ERRCODE='42501'; END IF;
  -- [/NOVO]

  -- F5-3 Task 2: fotografa o estado ANTERIOR das 3 secoes antes dos DELETE.
  SELECT jsonb_object_agg(numero::text||'|'||tipo,
                          jsonb_build_object('artigo', artigo_id::text, 'consumo', consumo, 'loss', loss_percent))
    INTO v_aud_tec_antes FROM public.modelo_tecidos WHERE modelo_id = _modelo_id;
  SELECT jsonb_object_agg(aviamento_id::text, consumo)
    INTO v_aud_avi_antes FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id;
  SELECT jsonb_object_agg(variante_numero::text, grades)
    INTO v_aud_gr_antes FROM public.modelo_grades WHERE modelo_id = _modelo_id;

  -- [Consumo CAD zerado - Task 3] consumo/loss ANTERIORES por numero|tipo: payload SEM consumo (chave ausente/nula) PRESERVA
  -- o que o BOM ja tinha (nunca grava 0 por falta de dado). Capturado ANTES do delete, como o v_aud_tec_antes.
  SELECT coalesce(jsonb_object_agg(numero::text||'|'||tipo, consumo), '{}'::jsonb),
         coalesce(jsonb_object_agg(numero::text||'|'||tipo, loss_percent), '{}'::jsonb)
    INTO v_consumo_antes, v_loss_antes FROM public.modelo_tecidos WHERE modelo_id = _modelo_id;

  -- [BLINDAGEM 1] snapshot do ESTADO ANTERIOR do BOM (antes de qualquer delete)
  PERFORM public._modelo_bom_snapshot(_modelo_id, 'dev_bom');

  DELETE FROM public.modelo_tecido_variantes
    WHERE modelo_tecido_id IN (SELECT id FROM public.modelo_tecidos WHERE modelo_id = _modelo_id);
  DELETE FROM public.modelo_tecido_oc_links WHERE modelo_id = _modelo_id;
  DELETE FROM public.modelo_tecidos WHERE modelo_id = _modelo_id;
  DELETE FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id;
  -- [E1 T2] a grade (modelo_grades) NAO e mais apagada aqui: a gravacao unica (_e1_grade_gravar, mais abaixo) escreve so a diferenca e preserva/captura a Programada.

  IF jsonb_typeof(_tecidos) = 'array' THEN
    FOR t IN SELECT value FROM jsonb_array_elements(COALESCE(_tecidos, '[]'::jsonb)) LOOP
      IF (t->>'artigo_id') IS NULL THEN CONTINUE; END IF;

      -- consumo/loss: valor do payload MANDA (inclusive 0 explicito); chave ausente/nula PRESERVA o anterior (ou 0 se nao havia)
      IF t ? 'consumo' AND (t->>'consumo') IS NOT NULL THEN
        v_consumo := COALESCE((t->>'consumo')::numeric, 0);
      ELSE
        v_consumo := COALESCE((v_consumo_antes ->> ((t->>'numero')||'|'||(t->>'tipo')))::numeric, 0);
      END IF;
      IF t ? 'loss_percent' AND (t->>'loss_percent') IS NOT NULL THEN
        v_loss := COALESCE((t->>'loss_percent')::numeric, 0);
      ELSE
        v_loss := COALESCE((v_loss_antes ->> ((t->>'numero')||'|'||(t->>'tipo')))::numeric, 0);
      END IF;

      INSERT INTO public.modelo_tecidos
        (modelo_id, artigo_id, numero, tipo, consumo, loss_percent, custo_previsto)
      VALUES
        (_modelo_id,
         (t->>'artigo_id')::uuid,
         (t->>'numero')::int,
         t->>'tipo',
         v_consumo,
         v_loss,
         COALESCE((t->>'custo_previsto')::numeric, 0))
      RETURNING id INTO v_new_tid;

      IF jsonb_typeof(t->'variantes') = 'array' THEN
        v_idx := 0;
        FOR v_variante IN
          SELECT CASE WHEN value::text = 'null' OR value IS NULL THEN NULL ELSE (value#>>'{}')::uuid END
          FROM jsonb_array_elements(t->'variantes')
        LOOP
          v_idx := v_idx + 1;
          IF v_variante IS NOT NULL THEN
            INSERT INTO public.modelo_tecido_variantes
              (modelo_tecido_id, variante_tecido_id, ordem, multiplicador, complementa_variante_ids)
            VALUES (v_new_tid, v_variante, v_idx,
              COALESCE(NULLIF(t->'multiplicadores'->>(v_idx-1), '')::numeric, 1),
              CASE WHEN jsonb_typeof(t->'complementas'->(v_idx-1))='array'
                THEN NULLIF(ARRAY(SELECT (e#>>'{}')::uuid
                             FROM jsonb_array_elements(t->'complementas'->(v_idx-1)) e
                             WHERE jsonb_typeof(e)<>'null' AND (e#>>'{}') IS NOT NULL),
                            '{}'::uuid[])
                ELSE NULL END);
          END IF;
        END LOOP;
      END IF;

      IF jsonb_typeof(t->'oc_links') = 'array' THEN
        FOR v_oc_link IN SELECT value FROM jsonb_array_elements(t->'oc_links') LOOP
          IF (v_oc_link->>'oc_tecido_item_id') IS NULL
             OR (v_oc_link->>'variante_tecido_id') IS NULL THEN
            CONTINUE;
          END IF;
          INSERT INTO public.modelo_tecido_oc_links
            (modelo_id, tipo, numero, ordem, variante_tecido_id, oc_tecido_item_id, quantidade_m, prioridade)
          VALUES
            (_modelo_id,
             t->>'tipo',
             (t->>'numero')::int,
             (v_oc_link->>'ordem')::int,
             (v_oc_link->>'variante_tecido_id')::uuid,
             (v_oc_link->>'oc_tecido_item_id')::uuid,
             COALESCE((v_oc_link->>'quantidade_m')::numeric, 0),
             COALESCE((v_oc_link->>'prioridade')::int, 1))
          ON CONFLICT (modelo_id, tipo, numero, ordem, oc_tecido_item_id)
          DO UPDATE SET
            quantidade_m = EXCLUDED.quantidade_m,
            prioridade = EXCLUDED.prioridade,
            variante_tecido_id = EXCLUDED.variante_tecido_id;
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  IF jsonb_typeof(_aviamentos) = 'array' THEN
    v_idx := 0;
    FOR a IN SELECT value FROM jsonb_array_elements(COALESCE(_aviamentos, '[]'::jsonb)) LOOP
      IF (a->>'aviamento_id') IS NULL THEN CONTINUE; END IF;
      v_idx := v_idx + 1;
      INSERT INTO public.modelo_aviamentos
        (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto, variante_aviamento_id)
      VALUES
        (_modelo_id,
         (a->>'aviamento_id')::uuid,
         COALESCE((a->>'numero')::int, v_idx),
         COALESCE((a->>'consumo')::numeric, 0),
         COALESCE((a->>'loss_percent')::numeric, 0),
         COALESCE((a->>'custo_previsto')::numeric, 0),
         NULLIF(a->>'variante_aviamento_id','')::uuid);
    END LOOP;
  END IF;

  -- [E1 T2] grade do card = UMA gravacao so (_e1_grade_gravar): total = soma dos tamanhos, Programada preservada por variante (e capturada), so a diferenca e
  -- escrita (conjunto igual = nenhuma DML). Planejamento = modo TAMANHOS, 'recusa': linha MUDADA que nao fecha da P0001 grade_nao_fecha; a legada intocada passa.
  -- `_grades` ausente/nao-lista = lista vazia (como o DELETE + loop de antes: a grade do card some).
  -- [E1 delta da sobra, 16/dez] a linha leva `confirma_sobra` do payload (true = a sobra pela proporcao foi confirmada nesta chamada; so a gravacao unica decide e grava quem/quando); `copia_de` NUNCA passa daqui.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'variante_numero', (x.value ->> 'variante_numero')::integer,
           'grade_total', x.value -> 'grade_total',
           'grades', CASE WHEN jsonb_typeof(x.value -> 'grades') = 'object' THEN x.value -> 'grades' ELSE '{}'::jsonb END,
           'confirma_sobra', x.value -> 'confirma_sobra')
         ORDER BY x.ord), '[]'::jsonb)
    INTO v_gr_linhas
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_grades) = 'array' THEN _grades ELSE '[]'::jsonb END) WITH ORDINALITY AS x(value, ord);
  PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, NULL, 'recusa');

  -- F5-3 Task 2: monta o DIFF RESUMIDO por secao e grava 1 evento por secao (so se mudou).
  -- Protegido: a montagem NUNCA pode derrubar o Salvar (o helper ja engole, mas o diff tambem).
  BEGIN
    -- Tecidos: por (numero,tipo) -> artigo (nome)/consumo/loss
    WITH antes AS (SELECT COALESCE(v_aud_tec_antes, '{}'::jsonb) m),
         depois AS (
           SELECT COALESCE(jsonb_object_agg(numero::text||'|'||tipo,
                     jsonb_build_object('artigo', artigo_id::text, 'consumo', consumo, 'loss', loss_percent)), '{}'::jsonb) m
           FROM public.modelo_tecidos WHERE modelo_id = _modelo_id),
         chaves AS (SELECT DISTINCT k FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k),
         linhas AS (
           SELECT
             CASE lower(split_part(k,'|',2)) WHEN 'tecido' THEN 'Tecido' WHEN 'forro' THEN 'Forro'
                  WHEN 'entretela' THEN 'Entretela' ELSE initcap(split_part(k,'|',2)) END || ' ' || split_part(k,'|',1) AS rot,
             (SELECT m->k FROM antes) ja, (SELECT m->k FROM depois) jd
           FROM chaves)
    SELECT jsonb_strip_nulls(jsonb_object_agg(kk, vv)) INTO v_aud_diff FROM (
      SELECT rot||' · artigo' kk,
             jsonb_build_object('de', (SELECT nome FROM public.artigos WHERE id = (ja->>'artigo')::uuid),
                                'para', (SELECT nome FROM public.artigos WHERE id = (jd->>'artigo')::uuid)) vv
        FROM linhas WHERE (ja->>'artigo') IS DISTINCT FROM (jd->>'artigo')
      UNION ALL
      SELECT rot||' · consumo' kk, jsonb_build_object('de', (ja->>'consumo')::numeric, 'para', (jd->>'consumo')::numeric) vv
        FROM linhas WHERE (ja->>'consumo') IS DISTINCT FROM (jd->>'consumo')
      UNION ALL
      SELECT rot||' · perda (%)' kk, jsonb_build_object('de', (ja->>'loss')::numeric, 'para', (jd->>'loss')::numeric) vv
        FROM linhas WHERE (ja->>'loss') IS DISTINCT FROM (jd->>'loss')
    ) s;
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Tecidos', 'modelo_tecidos', v_aud_diff);

    -- Aviamentos: por aviamento_id -> consumo
    WITH antes AS (SELECT COALESCE(v_aud_avi_antes, '{}'::jsonb) m),
         depois AS (SELECT COALESCE(jsonb_object_agg(aviamento_id::text, consumo), '{}'::jsonb) m
                    FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id),
         chaves AS (SELECT DISTINCT k FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k)
    SELECT jsonb_strip_nulls(jsonb_object_agg(
             'Aviamento ' || COALESCE((SELECT codigo_nome FROM public.aviamentos WHERE id = k::uuid), left(k,8)) || ' · consumo',
             jsonb_build_object('de', (SELECT (m->k)::numeric FROM antes), 'para', (SELECT (m->k)::numeric FROM depois))))
      INTO v_aud_diff FROM chaves
     WHERE (SELECT m->>k FROM antes) IS DISTINCT FROM (SELECT m->>k FROM depois);
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Aviamentos', 'modelo_aviamentos', v_aud_diff);

    -- Grade: por variante_numero/tamanho -> quantidade
    WITH antes AS (SELECT COALESCE(v_aud_gr_antes, '{}'::jsonb) m),
         depois AS (SELECT COALESCE(jsonb_object_agg(variante_numero::text, grades), '{}'::jsonb) m
                    FROM public.modelo_grades WHERE modelo_id = _modelo_id),
         vns AS (SELECT DISTINCT k vn FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k),
         pares AS (
           SELECT vn, tam FROM vns
           CROSS JOIN LATERAL (
             SELECT DISTINCT kk tam FROM (
               SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM antes), '{}'::jsonb)) kk
               UNION SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM depois), '{}'::jsonb))
             ) t
           ) tt)
    SELECT jsonb_strip_nulls(jsonb_object_agg(
             'Grade v' || vn || ' ' || CASE WHEN position('|' in tam) > 0 THEN split_part(tam,'|',2) ELSE tam END,
             jsonb_build_object(
               'de',   NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric,
               'para', NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric)))
      INTO v_aud_diff FROM pares
     WHERE NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric
       IS DISTINCT FROM NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric;
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Grade', 'modelo_grades', v_aud_diff);
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;

  -- [E1 T2, R5] o BOM que acabou de ser gravado liga o forro/Tecido 2 (casamento automatico pela cor base, so cores reais do T1) e re-deriva a copia do plano;
  -- a 2a derivacao (a 1a e a do fim de _e1_grade_gravar) nao escreve nada se nada mudou.
  PERFORM public._e1_card_ligar_forros(_modelo_id);
  PERFORM public._e1_plano_derivar(_modelo_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public._salvar_cad_completo_core(_modelo_id uuid, _tecidos jsonb, _grades jsonb, _aviamentos jsonb, _etiquetas jsonb, _proporcoes jsonb, _observacoes_molde text, _data_previsao_corte date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_user uuid := auth.uid();
  v_cad_id uuid;
  v_new_tid uuid;
  t jsonb;
  v jsonb;
  a jsonb;
  e jsonb;
  v_mg record;
  v_gr_linhas jsonb;  -- [E1 T2] linhas da grade que vao a _e1_grade_gravar
  v_cq_confirmado boolean := false;
  v_reais jsonb := '{}'::jsonb;
  v_key text;
  v_has_grades boolean := (jsonb_typeof(_grades) = 'array' AND jsonb_array_length(_grades) > 0);
  -- F5-3 Task 2: estado ANTERIOR dos campos editaveis do CAD (antes do delete-and-reinsert)
  v_aud_tf_antes jsonb;     -- tamanho_folha por numero|tipo
  v_aud_var_antes jsonb;    -- quantidade_folhas/metragem_planejada por numero|tipo|ordem
  v_aud_molde_antes text;
  v_aud_diff jsonb;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT tenant_id INTO v_tenant FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Modelo não encontrado';
  END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  -- [fechamento Task 3] custo fechado BARRA o CAD de mexer no consumo (decisao do dono) - SEM bypass de sistema aqui.
  PERFORM public._custo_fechado_barra(_modelo_id, false);

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    WHERE (tt->>'artigo_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.artigos x WHERE x.id=(tt->>'artigo_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Artigo de outra loja no CAD' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_tecidos)='array' THEN _tecidos ELSE '[]'::jsonb END) tt
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(tt->'variantes')='array' THEN tt->'variantes' ELSE '[]'::jsonb END) vv
    WHERE (vv->>'variante_tecido_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido x WHERE x.id=(vv->>'variante_tecido_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Variante de tecido de outra loja no CAD' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'aviamento_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.aviamentos x WHERE x.id=(aa->>'aviamento_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Aviamento de outra loja no CAD' USING ERRCODE='42501'; END IF;

  -- Variante de aviamento (opcional): tem de pertencer ao tenant E ao aviamento da MESMA linha.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_aviamentos)='array' THEN _aviamentos ELSE '[]'::jsonb END) aa
    WHERE (aa->>'variante_aviamento_id') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.variantes_aviamento va
        WHERE va.id = (aa->>'variante_aviamento_id')::uuid
          AND va.tenant_id = v_tenant
          AND va.aviamento_id = (aa->>'aviamento_id')::uuid)
  ) THEN RAISE EXCEPTION 'Variante de aviamento inválida (não pertence ao aviamento/loja) no CAD' USING ERRCODE='42501'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_etiquetas)='array' THEN _etiquetas ELSE '[]'::jsonb END) ee
    WHERE (ee->>'etiqueta_id') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.etiquetas x WHERE x.id=(ee->>'etiqueta_id')::uuid AND x.tenant_id=v_tenant)
  ) THEN RAISE EXCEPTION 'Etiqueta de outra loja no CAD' USING ERRCODE='42501'; END IF;

  SELECT id INTO v_cad_id FROM public.cad WHERE modelo_id = _modelo_id;
  IF v_cad_id IS NULL THEN
    -- [seg s1 M2] CAD so nasce depois da Ordem de Criacao (a tela ja nao cria - D2 da F3.3): CAD sem Ordem deixava o card
    -- impossivel de excluir (FK cad.modelo_id NO ACTION). ASCII (tela: erro-mensagem.ts).
    IF NOT coalesce((SELECT m.ordem_criacao_enviada FROM public.modelos m WHERE m.id = _modelo_id), false) THEN
      RAISE EXCEPTION 'cad_sem_ordem: envie a Ordem de Criacao antes de gravar o CAD' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.cad (modelo_id, status_corte)
    VALUES (_modelo_id, 'pendente')
    RETURNING id INTO v_cad_id;
  END IF;

  -- F5-3 Task 2: fotografa os campos editaveis do CAD antes do delete-and-reinsert.
  SELECT jsonb_object_agg(numero::text||'|'||tipo, tamanho_folha)
    INTO v_aud_tf_antes FROM public.cad_tecidos WHERE cad_id = v_cad_id;
  SELECT jsonb_object_agg(ct.numero::text||'|'||ct.tipo||'|'||ctv.ordem::text,
                          jsonb_build_object('qf', ctv.quantidade_folhas, 'mp', ctv.metragem_planejada))
    INTO v_aud_var_antes
    FROM public.cad_tecido_variantes ctv
    JOIN public.cad_tecidos ct ON ct.id = ctv.cad_tecido_id
   WHERE ct.cad_id = v_cad_id;
  SELECT observacoes_molde INTO v_aud_molde_antes FROM public.cad WHERE id = v_cad_id;

  DELETE FROM public.cad_tecidos WHERE cad_id = v_cad_id;          -- cascateia variantes
  DELETE FROM public.cad_aviamentos WHERE cad_id = v_cad_id;
  DELETE FROM public.cad_etiquetas WHERE cad_id = v_cad_id;

  IF v_has_grades THEN
    SELECT EXISTS(SELECT 1 FROM public.controle_qualidade q
                  WHERE q.cad_id = v_cad_id AND q.status = 'confirmado')
      INTO v_cq_confirmado;
    IF v_cq_confirmado THEN
      SELECT COALESCE(jsonb_object_agg(
               cg.variante_numero::text,
               jsonb_build_object('gr', cg.grades_reais, 'gt', cg.grade_total_real)
             ), '{}'::jsonb)
        INTO v_reais
        FROM public.cad_grades cg
       WHERE cg.cad_id = v_cad_id;
    END IF;

    DELETE FROM public.cad_grades WHERE cad_id = v_cad_id;

    -- [E1 T2] a grade do CARD (modelo_grades) e gravada pela gravacao UNICA (so a diferenca; total = soma; Programada preservada/capturada; `_proporcoes` = o parametro).
    -- Modo TAMANHOS, 'recusa': linha MUDADA que nao fecha da P0001 grade_nao_fecha; a legada intocada passa. Linha sem peca nao e gravada.
    SELECT coalesce(jsonb_agg(jsonb_build_object(
           'variante_numero', (x.value ->> 'variante_numero')::integer,
           'grade_total', x.value -> 'grade_total',
           'grades', CASE WHEN jsonb_typeof(x.value -> 'grades') = 'object' THEN x.value -> 'grades' ELSE '{}'::jsonb END,
           'confirma_sobra', x.value -> 'confirma_sobra')
         ORDER BY x.ord), '[]'::jsonb)
    INTO v_gr_linhas
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_grades) = 'array' THEN _grades ELSE '[]'::jsonb END) WITH ORDINALITY AS x(value, ord);
    PERFORM public._e1_grade_gravar(_modelo_id, v_gr_linhas, _proporcoes, 'recusa');

    -- as cad_grades PLANEJADAS copiam o RESULTADO da gravacao (as linhas que ficaram no card), com a Grade Real preservada se o CQ ja esta confirmado.
    -- [E1 delta da sobra, 16/dez, 13.4] O CAD le os TAMANHOS: o total planejado/real = a SOMA dos tamanhos da linha (card com sobra confirmada: 74 no card, 72 no CAD), nao o `grade_total` digitado.
    FOR v_mg IN SELECT mg.variante_numero, mg.grades, mg.grade_total, coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(CASE WHEN jsonb_typeof(mg.grades) = 'object' THEN mg.grades ELSE '{}'::jsonb END) AS ce), 0) AS soma FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo_id ORDER BY mg.variante_numero LOOP
      v_key := v_mg.variante_numero::text;

      INSERT INTO public.cad_grades
        (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
      VALUES (v_cad_id, v_mg.variante_numero, v_mg.grades,
              CASE WHEN v_cq_confirmado AND v_reais ? v_key THEN v_reais->v_key->'gr' ELSE v_mg.grades END,
              COALESCE(v_mg.soma, 0),
              CASE WHEN v_cq_confirmado AND v_reais ? v_key THEN COALESCE((v_reais->v_key->>'gt')::int, 0) ELSE COALESCE(v_mg.soma, 0) END);
    END LOOP;

    IF v_cq_confirmado THEN
      FOR v_key IN SELECT jsonb_object_keys(v_reais) LOOP
        IF NOT EXISTS (SELECT 1 FROM public.cad_grades WHERE cad_id = v_cad_id AND variante_numero = v_key::int) THEN
          INSERT INTO public.cad_grades
            (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
          VALUES (v_cad_id, v_key::int, '{}'::jsonb, v_reais->v_key->'gr', 0, COALESCE((v_reais->v_key->>'gt')::int, 0));
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- Tecidos + variantes
  IF jsonb_typeof(_tecidos) = 'array' THEN
    FOR t IN SELECT value FROM jsonb_array_elements(COALESCE(_tecidos, '[]'::jsonb)) LOOP
      INSERT INTO public.cad_tecidos
        (cad_id, artigo_id, numero, tipo, consumo_cad, loss_percent_cad, custo_cad, tamanho_folha)
      VALUES
        (v_cad_id, (t->>'artigo_id')::uuid, (t->>'numero')::int, COALESCE(t->>'tipo', 'tecido'),
         COALESCE((t->>'consumo_cad')::numeric, 0), COALESCE((t->>'loss_percent_cad')::numeric, 0),
         COALESCE((t->>'custo_cad')::numeric, 0), COALESCE((t->>'tamanho_folha')::numeric, 0))
      RETURNING id INTO v_new_tid;

      IF jsonb_typeof(t->'variantes') = 'array' THEN
        FOR v IN SELECT value FROM jsonb_array_elements(t->'variantes') LOOP
          INSERT INTO public.cad_tecido_variantes
            (cad_tecido_id, variante_tecido_id, ordem, multiplicador, quantidade_folhas, metragem_planejada, metragem_enviada)
          VALUES
            (v_new_tid, (v->>'variante_tecido_id')::uuid, (v->>'ordem')::int,
             COALESCE(NULLIF(v->>'multiplicador','')::numeric, 1), COALESCE((v->>'quantidade_folhas')::numeric, 0),
             COALESCE((v->>'metragem_planejada')::numeric, 0), COALESCE((v->>'metragem_enviada')::numeric, 0));
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  -- Poda variantes DELETADAS (não estão mais no tecido-1) de cad_grades/cq/direcionamento e a
  -- baixa de estoque órfã. Helper compartilhado (localiza mudanças futuras da poda).
  PERFORM public._poda_variantes_cad(v_cad_id, _modelo_id);

  -- [E1 T2] a gravacao unica da grade (acima) ja escreveu `_proporcoes` quando mudou; aqui so o que ainda difere (IS DISTINCT FROM: sem escrita a toa) - segue valendo
  -- quando `_grades` vem vazio (a gravacao unica nem roda) e quando `_proporcoes` e NULL (vira {} como sempre).
  UPDATE public.modelos SET proporcoes = COALESCE(_proporcoes, '{}'::jsonb) WHERE id = _modelo_id AND proporcoes IS DISTINCT FROM COALESCE(_proporcoes, '{}'::jsonb);

  IF jsonb_typeof(_aviamentos) = 'array' THEN
    FOR a IN SELECT value FROM jsonb_array_elements(COALESCE(_aviamentos, '[]'::jsonb)) LOOP
      INSERT INTO public.cad_aviamentos (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar, variante_aviamento_id)
      VALUES (v_cad_id, (a->>'aviamento_id')::uuid, (a->>'numero')::int, COALESCE((a->>'consumo')::numeric, 0),
              COALESCE((a->>'quantidade_enviar')::numeric, 0), COALESCE((a->>'quantidade_separar')::numeric, 0),
              NULLIF(a->>'variante_aviamento_id','')::uuid);
    END LOOP;
  END IF;

  IF jsonb_typeof(_etiquetas) = 'array' THEN
    FOR e IN SELECT value FROM jsonb_array_elements(COALESCE(_etiquetas, '[]'::jsonb)) LOOP
      INSERT INTO public.cad_etiquetas (cad_id, etiqueta_id, cor_id, consumo, quantidade_planejada, quantidade_enviar, enviar_por_tamanho)
      VALUES (v_cad_id, (e->>'etiqueta_id')::uuid, NULLIF(e->>'cor_id','')::uuid, COALESCE((e->>'consumo')::numeric, 0),
              COALESCE((e->>'quantidade_planejada')::numeric, 0), COALESCE((e->>'quantidade_enviar')::numeric, 0),
              COALESCE(e->'enviar_por_tamanho', '{}'::jsonb));
    END LOOP;
  END IF;

  UPDATE public.cad
     SET observacoes_molde = _observacoes_molde,
         data_previsao_corte = COALESCE(_data_previsao_corte, data_previsao_corte)
   WHERE id = v_cad_id;

  -- [Consumo CAD zerado - Task 3] Back-sync CAD->BOM CONDICIONAL: so reflete no BOM o que foi PREENCHIDO no CAD
  -- (consumo_cad > 0). consumo_cad 0 = nao preenchido = NAO escreve no BOM (salvar CAD vazio NAO zera o BOM/Plan).
  -- O %loss so reflete quando o loss do CAD > 0; senao PRESERVA o do BOM (decisao do dono 03/dez: preencher so o
  -- consumo no CAD, com loss_cad 0, NAO pode zerar o loss que o BOM ja tinha).
  UPDATE public.modelo_tecidos mt
     SET consumo = ct.consumo_cad,
         loss_percent = CASE WHEN ct.loss_percent_cad > 0 THEN ct.loss_percent_cad ELSE mt.loss_percent END
    FROM public.cad_tecidos ct
   WHERE ct.cad_id = v_cad_id AND mt.modelo_id = _modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero
     AND ct.consumo_cad > 0;

  -- [Consumo CAD zerado - Task 3, Etapa 2c] Reflexo DESCE ao Plan. Tecido: o slot daquele modelo acompanha o consumo
  -- preenchido no CAD (SO consumo_cad > 0; consumo 0 nao cascateia para o Plan). Loja sem slot = 0 linhas (no-op).
  UPDATE public.plan_tecido_materiais pm
     SET consumo = ct.consumo_cad
    FROM public.cad_tecidos ct
    JOIN public.plan_tecido_slots s ON s.modelo_id = _modelo_id AND s.tenant_id = v_tenant
   WHERE ct.cad_id = v_cad_id AND pm.slot_id = s.id AND pm.tipo = ct.tipo AND pm.numero = ct.numero
     AND ct.consumo_cad > 0;

  -- F5-3 Task 2: DIFF RESUMIDO do CAD (campos editaveis). Protegido: nunca derruba o Salvar.
  BEGIN
    WITH
    tf AS (  -- tamanho_folha por numero|tipo
      SELECT COALESCE(v_aud_tf_antes, '{}'::jsonb) ant,
             (SELECT COALESCE(jsonb_object_agg(numero::text||'|'||tipo, tamanho_folha), '{}'::jsonb)
                FROM public.cad_tecidos WHERE cad_id = v_cad_id) dep),
    tfk AS (SELECT DISTINCT k FROM tf, jsonb_object_keys(tf.ant || tf.dep) k),
    tfd AS (
      SELECT 'Tecido '||split_part(k,'|',1)||' · tamanho da folha' rot,
             NULLIF((SELECT ant->>k FROM tf), '')::numeric de,
             NULLIF((SELECT dep->>k FROM tf), '')::numeric para
        FROM tfk),
    var AS (  -- quantidade_folhas / metragem_planejada por numero|tipo|ordem
      SELECT COALESCE(v_aud_var_antes, '{}'::jsonb) ant,
             (SELECT COALESCE(jsonb_object_agg(ct.numero::text||'|'||ct.tipo||'|'||ctv.ordem::text,
                        jsonb_build_object('qf', ctv.quantidade_folhas, 'mp', ctv.metragem_planejada)), '{}'::jsonb)
                FROM public.cad_tecido_variantes ctv
                JOIN public.cad_tecidos ct ON ct.id = ctv.cad_tecido_id
               WHERE ct.cad_id = v_cad_id) dep),
    vark AS (SELECT DISTINCT k FROM var, jsonb_object_keys(var.ant || var.dep) k),
    vard AS (
      SELECT 'Tecido '||split_part(k,'|',1)||' v'||split_part(k,'|',3) rot,
             (SELECT ant->k FROM var) ja, (SELECT dep->k FROM var) jd
        FROM vark)
    SELECT jsonb_strip_nulls(jsonb_object_agg(kk, vv)) INTO v_aud_diff FROM (
      SELECT rot kk, jsonb_build_object('de', de, 'para', para) vv FROM tfd WHERE de IS DISTINCT FROM para
      UNION ALL
      SELECT rot||' · qtd folhas' kk, jsonb_build_object('de', (ja->>'qf')::numeric, 'para', (jd->>'qf')::numeric) vv
        FROM vard WHERE (ja->>'qf') IS DISTINCT FROM (jd->>'qf')
      UNION ALL
      SELECT rot||' · metragem planejada' kk, jsonb_build_object('de', (ja->>'mp')::numeric, 'para', (jd->>'mp')::numeric) vv
        FROM vard WHERE (ja->>'mp') IS DISTINCT FROM (jd->>'mp')
    ) s;
    IF _observacoes_molde IS DISTINCT FROM v_aud_molde_antes THEN
      v_aud_diff := COALESCE(v_aud_diff, '{}'::jsonb)
        || jsonb_build_object('Observações do molde', jsonb_build_object('de', v_aud_molde_antes, 'para', _observacoes_molde));
    END IF;
    PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'CAD', 'cad', v_aud_diff);
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;

  -- [E1 T2, R5] o Salvar do CAD tambem liga o forro/Tecido 2 no card e re-deriva a copia do plano (2a chamada na mesma txn = nenhuma escrita)
  PERFORM public._e1_card_ligar_forros(_modelo_id);
  PERFORM public._e1_plano_derivar(_modelo_id);

  RETURN v_cad_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public._enviar_modelo_para_cad_core(_modelo_id uuid, _observacoes_tecnicas text DEFAULT NULL::text, _ficha_medida_url text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_user uuid := auth.uid();
  v_cad_id uuid;
  v_new_tid uuid;
  v_grade_total numeric;
  rt record;
  rg record;
  ra record;
  v_idx int := 0;
  v_gate_ok boolean;
  v_gate_label text;
  v_status text;
  v_status_plan text;
  v_status_gate text;
  v_explosao_antes text;  -- [seg s1 M2] GUC app.explosao_sistema (liga e RESTAURA)
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT tenant_id INTO v_tenant FROM public.modelos WHERE id = _modelo_id;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Modelo não encontrado';
  END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este modelo';
  END IF;

  -- [fechamento Task 3] custo fechado BARRA o CAD de mexer no consumo (decisao do dono) - SEM bypass de sistema aqui.
  PERFORM public._custo_fechado_barra(_modelo_id, false);

  -- leves L3 kanban #11: serializa envios do MESMO card. Mesma chave do enforce_unique_fk de cad.modelo_id (o INSERT abaixo
  -- pede de novo a mesma trava - reentrante na mesma transacao): o 2o envio simultaneo espera o 1o e, depois do COMMIT dele,
  -- acha o CAD e segue o caminho idempotente (antes: unique_violation "Ja existe registro em cad...").
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));

  -- Gate de etapa (configurável por loja, tenant_config.explosao_envio_status): o modelo
  -- só é enviado à Explosão A PARTIR da etapa configurada (ou de qualquer etapa POSTERIOR
  -- na ordem do board). Ausente ⇒ 'aprovado'. Órfã ⇒ fallback 'aprovado'.
  -- ERRCODE P0001 (NÃO 23514 — senão erro-mensagem.ts engole a mensagem PT).
  SELECT status_desenvolvimento, status_planejamento INTO v_status, v_status_plan FROM public.modelos WHERE id = _modelo_id;
  v_status_gate := public._kanban_status_gate(v_tenant, _modelo_id, v_status);
  -- leves L3 (R14 msg reprovado, P-190 A): com a chave ligada, card em 'reprovado' nao tem posicao (gate NULL) - o motivo e o
  -- reprovado, nao a etapa. ASCII com prefixo (a tela traduz: src/lib/erro-mensagem.ts).
  -- [fix round 1, A1 / P-213 A] reprovado = Dev OU Planejamento; reprovado no PLANEJAMENTO nunca vai a Explosao (qualquer
  -- chave - o _kanban_status_gate da 20261027140000 tambem o tira da regua; aqui fica independente dela).
  IF public._kanban_norm(v_status_plan) = 'reprovado'
     OR (v_status_gate IS NULL AND public._kanban_norm(v_status) = 'reprovado') THEN
    RAISE EXCEPTION 'reprovado_explosao: Card reprovado nao vai a Explosao' USING ERRCODE = 'P0001';
  END IF;
  SELECT g.ok, g.req_label INTO v_gate_ok, v_gate_label
    FROM public._explosao_envio_gate(v_tenant, v_status_gate) AS g;
  IF NOT COALESCE(v_gate_ok, false) THEN
    RAISE EXCEPTION 'O modelo precisa estar na etapa "%" (ou posterior) para ser enviado à Explosão.', v_gate_label
      USING ERRCODE = 'P0001';
  END IF;

  -- F6 Fluxo 2 (Bloco B) — requisitos CONFIGURAVEIS do Enviar a Explosao. OPT-IN: lista vazia pula tudo.
  -- Gate SO dos configurados (a lista fixa REF/nome/etc. segue so no front). Modulo desligado = satisfeita
  -- (o avaliador ja aplica _kanban_cond_na). Recusa ASCII P0001.
  DECLARE
    v_reqs jsonb;
    v_cond jsonb;
    v_faltando text;
  BEGIN
    SELECT explosao_requisitos INTO v_reqs FROM public.tenant_config WHERE tenant_id = v_tenant;
    IF v_reqs IS NOT NULL AND jsonb_typeof(v_reqs) = 'array' AND jsonb_array_length(v_reqs) > 0 THEN
      v_cond := COALESCE(public._avaliar_condicoes_kanban_core(v_tenant, ARRAY[_modelo_id]) -> _modelo_id::text, '{}'::jsonb);
      -- Lista (ASCII, separada por virgula) das keys exigidas e NAO satisfeitas (key ausente no mapa = nao satisfeita).
      SELECT string_agg(k.key, ',' ORDER BY k.key) INTO v_faltando
        FROM jsonb_array_elements_text(v_reqs) AS k(key)
        WHERE COALESCE((v_cond ->> k.key)::boolean, false) = false;
      IF v_faltando IS NOT NULL THEN
        RAISE EXCEPTION 'explosao_requisito_faltando: %', v_faltando USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END;

  -- IDEMPOTENTE: se o CAD já existe (o save do card cria/sincroniza), NÃO recria.
  -- Só atualiza observações/ficha (se informadas) e marca o modelo como enviado à Explosão.
  SELECT id INTO v_cad_id FROM public.cad WHERE modelo_id = _modelo_id ORDER BY id LIMIT 1;
  IF v_cad_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext(v_cad_id::text));  -- [urg r4] mesma chave/ordem do salvar_terceirizados
    UPDATE public.cad
       SET observacoes_tecnicas = COALESCE(_observacoes_tecnicas, observacoes_tecnicas),
           ficha_medida_url     = COALESCE(_ficha_medida_url, ficha_medida_url)
     WHERE id = v_cad_id;
    PERFORM public._servicos_da_mo_criar(_modelo_id, v_cad_id);  -- [urg r4] blocos de Servicos nascem da M.O. (antes de modelos)
    v_explosao_antes := current_setting('app.explosao_sistema', true);  -- [seg s1 M2] a guarda de modelos so aceita enviado_cad com a GUC
    PERFORM set_config('app.explosao_sistema', 'on', true);
    UPDATE public.modelos SET enviado_cad = true WHERE id = _modelo_id;
    PERFORM set_config('app.explosao_sistema', coalesce(v_explosao_antes, ''), true);
    RETURN v_cad_id;
  END IF;

  INSERT INTO public.cad (modelo_id, observacoes_tecnicas, ficha_medida_url, status_corte)
  VALUES (_modelo_id, _observacoes_tecnicas, _ficha_medida_url, 'pendente')
  RETURNING id INTO v_cad_id;

  -- Copia tecidos + variantes (preserva ordem e multiplicador).
  FOR rt IN
    SELECT id, artigo_id, numero, tipo, consumo, loss_percent, custo_previsto
    FROM public.modelo_tecidos WHERE modelo_id = _modelo_id ORDER BY numero
  LOOP
    -- consumo/perda/custo do CAD nascem ZERADOS: nao se copia o BOM (quem preenche e a pessoa, na Explosao)
    INSERT INTO public.cad_tecidos
      (cad_id, artigo_id, numero, tipo, consumo_cad, loss_percent_cad, custo_cad, tamanho_folha)
    VALUES
      (v_cad_id, rt.artigo_id, rt.numero, rt.tipo,
       0, 0, 0, 0)
    RETURNING id INTO v_new_tid;

    INSERT INTO public.cad_tecido_variantes
      (cad_tecido_id, variante_tecido_id, ordem, multiplicador,
       quantidade_folhas, metragem_planejada, metragem_enviada, complementa_variante_ids)
    SELECT v_new_tid, mtv.variante_tecido_id, mtv.ordem,
           COALESCE(mtv.multiplicador, 1), 0, 0, 0, mtv.complementa_variante_ids
    FROM public.modelo_tecido_variantes mtv
    WHERE mtv.modelo_tecido_id = rt.id;
  END LOOP;

  -- Copia grade planejada -> cad_grades (planejada = real).
  -- [E1 delta da sobra, 16/dez, 13.4] O CAD/Explosao le os TAMANHOS: o total planejado/real e o consumo de aviamento usam a SOMA dos tamanhos da linha (card com sobra confirmada: 74 no card, 72 no CAD).
  v_grade_total := 0;
  FOR rg IN
    SELECT variante_numero, grades, grade_total, coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(CASE WHEN jsonb_typeof(modelo_grades.grades) = 'object' THEN modelo_grades.grades ELSE '{}'::jsonb END) AS ce), 0) AS soma
    FROM public.modelo_grades WHERE modelo_id = _modelo_id
  LOOP
    INSERT INTO public.cad_grades
      (cad_id, variante_numero, grades_planejadas, grades_reais,
       grade_total_planejada, grade_total_real)
    VALUES
      (v_cad_id, rg.variante_numero,
       COALESCE(rg.grades, '{}'::jsonb), COALESCE(rg.grades, '{}'::jsonb),
       COALESCE(rg.soma, 0), COALESCE(rg.soma, 0));
    v_grade_total := v_grade_total + COALESCE(rg.soma, 0);
  END LOOP;

  -- Copia aviamentos (qtd = consumo * grade total geral; numero sequencial).
  -- [NOVO] leva a variante_aviamento_id do BOM p/ o CAD → cad_aviamentos vira
  -- POR aviamento×variante (base da "a separar" editável por variante na Explosão).
  FOR ra IN
    SELECT aviamento_id, consumo, variante_aviamento_id
    FROM public.modelo_aviamentos WHERE modelo_id = _modelo_id ORDER BY numero
  LOOP
    v_idx := v_idx + 1;
    INSERT INTO public.cad_aviamentos
      (cad_id, aviamento_id, numero, consumo, quantidade_enviar, quantidade_separar, variante_aviamento_id)
    VALUES
      (v_cad_id, ra.aviamento_id, v_idx,
       COALESCE(ra.consumo, 0),
       ROUND(COALESCE(ra.consumo, 0) * v_grade_total, 4),
       ROUND(COALESCE(ra.consumo, 0) * v_grade_total, 4),
       ra.variante_aviamento_id);
  END LOOP;

  PERFORM public._servicos_da_mo_criar(_modelo_id, v_cad_id);  -- [urg r4] (antes de modelos)
  v_explosao_antes := current_setting('app.explosao_sistema', true);  -- [seg s1 M2] idem
  PERFORM set_config('app.explosao_sistema', 'on', true);
  UPDATE public.modelos SET enviado_cad = true WHERE id = _modelo_id;
  PERFORM set_config('app.explosao_sistema', coalesce(v_explosao_antes, ''), true);

  RETURN v_cad_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public._e1_card_gravar_do_plano(_modelo uuid, _materiais jsonb, _proporcoes jsonb DEFAULT NULL::jsonb, _confirmar boolean DEFAULT false, _slot_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_interno boolean;
  v_arr jsonb;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  m jsonb;
  v jsonb;
  a jsonb;
  v_blocos jsonb := '[]'::jsonb;
  v_vars jsonb;
  v_tipo text;
  v_num integer;
  v_t1 boolean;
  v_vt text;
  v_visto text[];
  v_k integer;
  v_ord integer;
  v_txt text;
  v_tot numeric;
  v_soma numeric;
  v_ef numeric;
  v_grades jsonb;
  v_prev jsonb := '{}'::jsonb;
  v_comp_antes jsonb;
  v_consumo_antes jsonb;
  v_loss_antes jsonb;
  v_consumo numeric;
  v_loss numeric;
  v_t1_ids uuid[] := '{}'::uuid[];
  v_new_var integer := 0;
  v_new_t1 integer := 0;
  v_new_grade boolean := false;
  v_cur_var integer;
  v_cur_t1 integer;
  v_cur_grade boolean;
  v_de integer;
  v_des integer[] := '{}'::integer[];
  v_nov integer := 0;
  v_linhas jsonb := '[]'::jsonb;
  v_ren boolean := false;
  v_saiu boolean := false;
  v_cad uuid;
  v_corte boolean := false;
  v_cmap jsonb := '{}'::jsonb;
  v_max integer;
  r record;
  v_prop jsonb;
  v_mt uuid;
  v_res jsonb;
  v_av jsonb;
  v_avisos jsonb;
  c_off constant integer := 1000000;
BEGIN
  -- E1 T4 / desenho 5.2 + 5.3 (R2, R4, R5, R5b, R7): o CORPO UNICO que grava, no card, o que o Plan. Tecido manda. Quem chama: o Salvar unico (_salvar_plan_tecido_cards_core), o aplicar
  -- antigo (_plan_tecido_aplicar_ao_modelo_core: aba velha) e o criar card (via _plan_tecido_gravar_bom_core, que virou casca desta). `_materiais` = a lista de blocos de hoje:
  --   [{tipo, numero, artigo_id, consumo?, loss_percent?, variantes:[{variante_tecido_id, multiplicador, grade_total, grades?, complementa_variante_ids?, ordem?}]}]
  -- Quem decide "nao travado" (lancado, Explosao, custo fechado) e o CHAMADOR: aqui nada disso e conferido (o trg_aab_custo_fechado segue recusando escrita de usuario em card fechado).
  --  0) ISOLAMENTO POR LOJA antes de tudo (ver o bloco (0) abaixo): artigo e variante do payload tem de ser da loja do CARD (e a variante, do artigo do bloco ou substituta que o card ja tem).
  --  1) o payload EFETIVO e montado PRIMEIRO: so card INTERNO - cor do Tecido 1 com grade_total <= 0 SAI do BOM e da grade ("0 = x", SEM excecao, desenho 5.2) e as cores que ficam sao
  --     renumeradas 1..n na ordem do payload (o `ordem` do payload, se vier, e ignorado); `de` = o `ordem` ANTIGO da mesma variante_tecido_id (a grade e a Programada seguem a COR; cor nova
  --     recebe um `de` que nao existe, para nunca herdar a linha de outra cor que saiu). Tudo abaixo (guarda, ligacao do forro, grade) usa o payload efetivo.
  --  2) guarda "tiraria todas as cores / zeraria a grade" sem `_confirmar`: P0001 hint plan_tecido_sobrescrita (a de hoje; contagens sobre o efetivo: todas as cores a 0 dispara).
  --  3) cor DISTRIBUIDA por loja (a vaga tem distribuicao na copia do plano) mandada COM tamanhos que nao somam o total = P0001 grade_nao_fecha AQUI, antes de gravar (o 'pc_vale' nao pode
  --     engolir: quem manda nos tamanhos dessa cor e a soma das lojas). Sem `_slot_id` nao ha como saber: sem esta checagem. Linha com `grades` de cor NAO distribuida (a aba velha manda
  --     tamanhos em toda linha) cai no 'pc_vale': o pc manda e os tamanhos sao refeitos pela conta unica ("par quebrado vira pc + conta unica").
  --  4) tecido/forro do BOM como hoje (consumo/loss ausente PRESERVA o do BOM; complementa_variante_ids: chave presente = so ids de cor REAL do Tecido 1 do payload - inclusive a que saiu
  --     por "0 = x", de proposito: o forro que SO atendia a cor que saiu fica com a ligacao vazia de pc, nao cai no automatico de outra cor -, chave ausente PRESERVA a de antes);
  --     o modelo_grades NAO e mais apagado aqui (a gravacao unica _e1_grade_gravar escreve so a diferenca e preserva a Programada).
  --  5) vinculos de OC ja gravados (tecido/forro) acompanham a cor (mesmo tipo/numero/variante_tecido_id) quando o numero muda; os da cor que SAIU do bloco ("0 = x" no Tecido 1 ou cor tirada do forro) saem junto (reserva de OC de cor que o card nao usa mais).
  --  [E1 delta da sobra, 16/dez] a linha do Tecido 1 leva `confirma_sobra` (do payload da variante; true = confirmada nesta chamada) e, com `_slot_id`, `copia_de` = a variante do Tecido 1 da VAGA com a mesma cor
  --     (montado AQUI, no servidor, nunca vindo do payload): se a vaga tem a sobra confirmada para o mesmo total, o card herda a marca ORIGINAL (a gravacao unica valida e copia). Precedencia: confirma_sobra = true > copia_de valida.
  --  6) _e1_grade_gravar(_modelo, linhas, _proporcoes, 'pc_vale'): a proporcao vai por AQUI (ruling 26: entra no card ANTES de derivar o plano; so objeto nao vazio vale - `{}` nao limpa),
  --     as linhas sem `grades` (e as de cor nao distribuida) sao modo PC, a conta unica refaz os tamanhos so se o pc ou a proporcao mudaram. Depois _e1_card_ligar_forros, os vinculos de OC
  --     da vaga (_e1_card_vinculos_oc), tecidos_planejados (so se mudou) e a derivacao do plano de novo (R5: 2a chamada = nenhuma DML se nada mudou).
  -- Devolve {"refeitas": [...da _e1_grade_gravar...], "avisos": [...distribuicao_refeita, sem repetir...]}. R7 / ruling 32: o Tecido 1 renumerado (ou que perdeu cor) leva junto o CAD do card ainda
  -- NAO enviado ao corte, POR COR (bloco (5b): a cor que saiu perde a linha do CAD e da grade do CAD; as outras vao para o `ordem` novo, com a grade do CAD; cor so do CAD fica intocada e nao
  -- recusa); card com CAD ja enviado ao corte, ou com cq/direcionamento do CAD, + renumeracao = P0001 renumerar_bloqueado (a linha do `cad` e travada antes, depois de `modelos`).
  SELECT mo.tenant_id, mo.origem INTO v_tenant, v_origem FROM public.modelos mo WHERE mo.id = _modelo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'grade_modelo_inexistente' USING ERRCODE = 'P0001';
  END IF;
  v_interno := coalesce(v_origem, 'interno') = 'interno';
  v_arr := CASE WHEN jsonb_typeof(_materiais) = 'array' THEN _materiais ELSE '[]'::jsonb END;

  -- (0) ISOLAMENTO POR LOJA, ANTES de qualquer escrita (a loja e a do CARD - modelos.tenant_id -, nunca a de quem chama; o servidor chama como DEFINER e os ids vem do payload):
  --   todo `artigo_id` e todo `variante_tecido_id` do payload (tecido/forro) tem de ser da loja do card - id de outra loja (ou que nao existe) = P0001 payload_invalido, e nada e gravado;
  --   a variante tem de ser do artigo do bloco; a unica excecao e a variante SUBSTITUTA que o card JA tem naquele mesmo bloco (91 variantes em 53 cards da copia sao de outro artigo
  --   que o do bloco: recusar tambem essas travaria o Salvar do card inteiro) - cor de outro artigo que NAO estava no bloco = recusada. `complementa_variante_ids` nao precisa de
  --   checagem propria: so entram ids que estao no Tecido 1 do payload (ja validado acima) - o resto e descartado, como sempre; as OCs vem de plan_tecido_slot_oc (nao do payload) e
  --   so as da loja do card (_e1_card_vinculos_oc).
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_arr) AS b(value)
     WHERE jsonb_typeof(b.value) = 'object' AND coalesce(nullif(b.value ->> 'tipo', ''), 'tecido') IN ('tecido', 'forro') AND nullif(b.value ->> 'artigo_id', '') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.artigos ar WHERE ar.tenant_id = v_tenant AND ar.id = CASE WHEN (b.value ->> 'artigo_id') ~* v_uuid THEN (b.value ->> 'artigo_id')::uuid END)
  ) THEN
    RAISE EXCEPTION 'payload_invalido: artigo de outra loja' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_arr) AS b(value)
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(b.value -> 'variantes') = 'array' THEN b.value -> 'variantes' ELSE '[]'::jsonb END) AS x(value)
     WHERE jsonb_typeof(b.value) = 'object' AND coalesce(nullif(b.value ->> 'tipo', ''), 'tecido') IN ('tecido', 'forro') AND nullif(x.value ->> 'variante_tecido_id', '') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido vt WHERE vt.tenant_id = v_tenant AND vt.id = CASE WHEN (x.value ->> 'variante_tecido_id') ~* v_uuid THEN (x.value ->> 'variante_tecido_id')::uuid END)
  ) THEN
    RAISE EXCEPTION 'payload_invalido: variante de outra loja' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_arr) AS b(value)
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(b.value -> 'variantes') = 'array' THEN b.value -> 'variantes' ELSE '[]'::jsonb END) AS x(value)
     WHERE jsonb_typeof(b.value) = 'object' AND coalesce(nullif(b.value ->> 'tipo', ''), 'tecido') IN ('tecido', 'forro')
       AND nullif(b.value ->> 'artigo_id', '') IS NOT NULL AND nullif(x.value ->> 'variante_tecido_id', '') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.variantes_tecido vt WHERE vt.id = CASE WHEN (x.value ->> 'variante_tecido_id') ~* v_uuid THEN (x.value ->> 'variante_tecido_id')::uuid END
                          AND vt.artigo_id = CASE WHEN (b.value ->> 'artigo_id') ~* v_uuid THEN (b.value ->> 'artigo_id')::uuid END)
       AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                        WHERE mt.modelo_id = _modelo AND mt.tipo = coalesce(nullif(b.value ->> 'tipo', ''), 'tecido') AND mt.numero = coalesce((b.value ->> 'numero')::integer, 1)
                          AND mtv.variante_tecido_id = CASE WHEN (x.value ->> 'variante_tecido_id') ~* v_uuid THEN (x.value ->> 'variante_tecido_id')::uuid END)
  ) THEN
    RAISE EXCEPTION 'payload_invalido: variante de outro artigo' USING ERRCODE = 'P0001';
  END IF;
  v_prop := CASE WHEN jsonb_typeof(_proporcoes) = 'object' AND _proporcoes <> '{}'::jsonb THEN _proporcoes END;

  -- a ordem ANTIGA de cada cor do Tecido 1 do card (por variante_tecido_id)
  SELECT coalesce(jsonb_object_agg(x.vt::text, x.ordem), '{}'::jsonb) INTO v_prev
    FROM (SELECT DISTINCT ON (mtv.variante_tecido_id) mtv.variante_tecido_id AS vt, mtv.ordem
            FROM public.modelo_tecidos mt
            JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
           WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id IS NOT NULL
           ORDER BY mtv.variante_tecido_id, mtv.ordem, mtv.id) x;

  -- (1) o payload EFETIVO
  FOR m IN SELECT e.value FROM jsonb_array_elements(v_arr) AS e(value) LOOP
    v_tipo := coalesce(nullif(m ->> 'tipo', ''), 'tecido');
    CONTINUE WHEN v_tipo NOT IN ('tecido', 'forro');
    v_num := coalesce((m ->> 'numero')::integer, 1);
    v_t1 := v_tipo = 'tecido' AND v_num = 1;
    v_vars := '[]'::jsonb;
    v_visto := '{}'::text[];
    v_k := 0;
    FOR v IN SELECT e.value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m -> 'variantes') = 'array' THEN m -> 'variantes' ELSE '[]'::jsonb END) AS e(value) LOOP
      CONTINUE WHEN nullif(v ->> 'variante_tecido_id', '') IS NULL;
      v_vt := ((v ->> 'variante_tecido_id')::uuid)::text;
      CONTINUE WHEN v_vt = ANY (v_visto);  -- a mesma cor 2x no bloco: vale a 1a
      v_visto := v_visto || v_vt;
      IF v_t1 AND nullif(m ->> 'artigo_id', '') IS NOT NULL THEN
        v_t1_ids := v_t1_ids || v_vt::uuid;
      END IF;
      v_tot := NULL;
      v_txt := btrim(coalesce(v ->> 'grade_total', ''));
      IF v_txt <> '' THEN
        IF v_txt !~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' OR length(v_txt) > 12 THEN
          RAISE EXCEPTION 'grade_linha_invalida: grade_total (esperado numero)' USING ERRCODE = 'P0001';
        END IF;
        v_tot := round(v_txt::numeric);
      END IF;
      v_grades := CASE WHEN jsonb_typeof(v -> 'grades') = 'object' AND v -> 'grades' <> '{}'::jsonb THEN v -> 'grades' END;
      v_soma := CASE WHEN v_grades IS NULL THEN 0 ELSE coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(v_grades) AS ce), 0) END;
      v_ef := coalesce(v_tot, v_soma);
      -- "0 = x" (so card INTERNO, so Tecido 1): a cor sem peca sai do card
      IF v_t1 AND v_interno AND v_ef <= 0 THEN
        CONTINUE;
      END IF;
      v_k := v_k + 1;
      IF v_t1 AND v_interno THEN
        v_ord := v_k;
      ELSE
        v_ord := coalesce(nullif(v ->> 'ordem', '')::integer, v_k);
      END IF;
      IF v_t1 AND v_grades IS NOT NULL AND _slot_id IS NOT NULL AND v_tot IS NOT NULL AND v_tot <> v_soma
         AND EXISTS (SELECT 1 FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id
                      WHERE pm.slot_id = _slot_id AND pm.tipo = 'tecido' AND pm.numero = 1 AND pv.variante_tecido_id = v_vt::uuid
                        AND pv.distribuicao IS NOT NULL AND pv.distribuicao <> '{}'::jsonb) THEN
        RAISE EXCEPTION 'grade_nao_fecha: v% total % soma %', v_ord, v_tot, v_soma USING ERRCODE = 'P0001';
      END IF;
      v_vars := v_vars || jsonb_build_array(jsonb_build_object(
        'vt', v_vt, 'ordem', v_ord, 'mult', coalesce((v ->> 'multiplicador')::numeric, 1),
        'tem_comp', jsonb_exists(v, 'complementa_variante_ids'), 'comp', v -> 'complementa_variante_ids',
        'tot', v_tot, 'grades', v_grades, 'conf', v -> 'confirma_sobra'));
      v_new_var := v_new_var + 1;
      IF v_t1 THEN
        v_new_t1 := v_new_t1 + 1;
        IF v_ef > 0 THEN
          v_new_grade := true;
        END IF;
      END IF;
    END LOOP;
    v_blocos := v_blocos || jsonb_build_array(jsonb_build_object(
      'tipo', v_tipo, 'numero', v_num, 'artigo_id', nullif(m ->> 'artigo_id', ''),
      'tem_consumo', (jsonb_exists(m, 'consumo') AND (m ->> 'consumo') IS NOT NULL), 'consumo', m ->> 'consumo',
      'tem_loss', (jsonb_exists(m, 'loss_percent') AND (m ->> 'loss_percent') IS NOT NULL), 'loss', m ->> 'loss_percent',
      'vars', v_vars));
  END LOOP;

  -- (2) guarda vazio-sobre-preenchido (sobre o payload EFETIVO)
  IF NOT coalesce(_confirmar, false) THEN
    SELECT count(*), count(*) FILTER (WHERE mt.tipo = 'tecido' AND mt.numero = 1) INTO v_cur_var, v_cur_t1
      FROM public.modelo_tecido_variantes mtv
      JOIN public.modelo_tecidos mt ON mt.id = mtv.modelo_tecido_id
     WHERE mt.modelo_id = _modelo AND mt.tipo IN ('tecido', 'forro');
    v_cur_grade := EXISTS (SELECT 1 FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo AND coalesce(mg.grade_total, 0) > 0);
    IF v_cur_var > 0 AND v_new_var = 0 THEN
      RAISE EXCEPTION 'Aplicar apagaria % cor(es) já cadastrada(s) no modelo — confirme para prosseguir.', v_cur_var
        USING ERRCODE = 'P0001', HINT = 'plan_tecido_sobrescrita';
    ELSIF v_interno AND v_cur_t1 > 0 AND v_new_t1 = 0 THEN
      RAISE EXCEPTION 'Aplicar apagaria % cor(es) já cadastrada(s) no modelo — confirme para prosseguir.', v_cur_t1
        USING ERRCODE = 'P0001', HINT = 'plan_tecido_sobrescrita';
    ELSIF v_cur_grade AND NOT v_new_grade THEN
      RAISE EXCEPTION 'Aplicar zeraria a grade já preenchida do modelo — confirme para prosseguir.'
        USING ERRCODE = 'P0001', HINT = 'plan_tecido_sobrescrita';
    END IF;
  END IF;

  -- (3) R7 + ruling 32: o Tecido 1 foi RENUMERADO (cor com 0 pc que saiu, ou cor que mudou de lugar) ou perdeu cor => o CAD do card acompanha a renumeracao (5b, abaixo). So aqui, ANTES de
  -- qualquer escrita: trava a linha do `cad` (FOR NO KEY UPDATE; depois de `modelos`, que o chamador ja travou: ordem do ruling 30) e RECUSA o que nao e do Salvar - CAD ja enviado ao corte, ou com
  -- historico/direcionamento chaveado pelo numero da cor (esperado nunca: o card ja esta travado para este caminho quando e enviado a Explosao).
  IF v_interno THEN
    v_ren := EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_blocos) AS b(value), jsonb_array_elements(b.value -> 'vars') AS x(value)
       WHERE (b.value ->> 'tipo') = 'tecido' AND (b.value ->> 'numero') = '1' AND (b.value ->> 'artigo_id') IS NOT NULL
         AND (v_prev ->> (x.value ->> 'vt')) IS NOT NULL
         AND (v_prev ->> (x.value ->> 'vt'))::integer <> (x.value ->> 'ordem')::integer);
    v_saiu := EXISTS (
      SELECT 1 FROM jsonb_object_keys(v_prev) AS k(vt)
       WHERE NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(v_blocos) AS b(value), jsonb_array_elements(b.value -> 'vars') AS x(value)
          WHERE (b.value ->> 'tipo') = 'tecido' AND (b.value ->> 'numero') = '1' AND (b.value ->> 'artigo_id') IS NOT NULL AND (x.value ->> 'vt') = k.vt));
    IF v_ren OR v_saiu THEN
      SELECT c.id, coalesce(c.enviado_corte, false) INTO v_cad, v_corte FROM public.cad c WHERE c.modelo_id = _modelo ORDER BY c.id LIMIT 1 FOR NO KEY UPDATE;
      IF v_cad IS NOT NULL THEN
        IF v_corte THEN
          RAISE EXCEPTION 'renumerar_bloqueado: cad_enviado_corte' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.cq_variantes x WHERE x.controle_qualidade_id IN (SELECT q.id FROM public.controle_qualidade q WHERE q.cad_id = v_cad)) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: cq_variantes' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.cq_pos_variantes x WHERE x.controle_qualidade_id IN (SELECT q.id FROM public.controle_qualidade q WHERE q.cad_id = v_cad)) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: cq_pos_variantes' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.direcionamento x WHERE x.cad_id = v_cad) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: direcionamento' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.direcionamento_lojas x WHERE x.cad_id = v_cad) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: direcionamento_lojas' USING ERRCODE = 'P0001';
        END IF;
      END IF;
    END IF;
  END IF;

  -- (4) BOM: [BLINDAGEM 1] foto do estado anterior; guarda o casamento do forro e o consumo/perda ANTES do delete (a chave ausente do payload PRESERVA)
  PERFORM public._modelo_bom_snapshot(_modelo, 'aplicar');
  SELECT coalesce(jsonb_object_agg(mt.tipo || '|' || mt.numero || '|' || mtv.variante_tecido_id::text, to_jsonb(mtv.complementa_variante_ids)), '{}'::jsonb)
    INTO v_comp_antes
    FROM public.modelo_tecido_variantes mtv
    JOIN public.modelo_tecidos mt ON mt.id = mtv.modelo_tecido_id
   WHERE mt.modelo_id = _modelo AND mt.tipo IN ('tecido', 'forro')
     AND mtv.variante_tecido_id IS NOT NULL AND mtv.complementa_variante_ids IS NOT NULL;
  SELECT coalesce(jsonb_object_agg(mt.tipo || '|' || mt.numero, mt.consumo), '{}'::jsonb),
         coalesce(jsonb_object_agg(mt.tipo || '|' || mt.numero, mt.loss_percent), '{}'::jsonb)
    INTO v_consumo_antes, v_loss_antes
    FROM public.modelo_tecidos mt
   WHERE mt.modelo_id = _modelo AND mt.tipo IN ('tecido', 'forro');
  -- limpa só tecido/forro (entretela e demais tipos ficam intactos); a grade planejada NAO e apagada (a _e1_grade_gravar escreve so a diferenca)
  DELETE FROM public.modelo_tecido_variantes WHERE modelo_tecido_id IN (SELECT id FROM public.modelo_tecidos WHERE modelo_id = _modelo AND tipo IN ('tecido', 'forro'));
  DELETE FROM public.modelo_tecidos WHERE modelo_id = _modelo AND tipo IN ('tecido', 'forro');

  FOR m IN SELECT e.value FROM jsonb_array_elements(v_blocos) AS e(value) LOOP
    CONTINUE WHEN (m ->> 'artigo_id') IS NULL;
    v_tipo := m ->> 'tipo';
    v_num := (m ->> 'numero')::integer;
    v_t1 := v_tipo = 'tecido' AND v_num = 1;
    -- consumo/loss: valor do payload MANDA (inclusive 0 explicito); chave ausente/nula PRESERVA o anterior (ou 0 se nao havia)
    IF (m ->> 'tem_consumo')::boolean THEN
      v_consumo := coalesce((m ->> 'consumo')::numeric, 0);
    ELSE
      v_consumo := coalesce((v_consumo_antes ->> (v_tipo || '|' || v_num))::numeric, 0);
    END IF;
    IF (m ->> 'tem_loss')::boolean THEN
      v_loss := coalesce((m ->> 'loss')::numeric, 0);
    ELSE
      v_loss := coalesce((v_loss_antes ->> (v_tipo || '|' || v_num))::numeric, 0);
    END IF;
    INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent)
    VALUES (_modelo, (m ->> 'artigo_id')::uuid, v_num, v_tipo, v_consumo, v_loss)
    RETURNING id INTO v_mt;
    FOR v IN SELECT e.value FROM jsonb_array_elements(m -> 'vars') AS e(value) LOOP
      INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador, complementa_variante_ids)
      VALUES (v_mt, (v ->> 'vt')::uuid, (v ->> 'ordem')::integer, (v ->> 'mult')::numeric,
              CASE
                WHEN v_t1 THEN NULL   -- o Tecido 1 é a âncora: nunca casa
                WHEN (v ->> 'tem_comp')::boolean THEN (
                  SELECT nullif(array_agg(DISTINCT x.id), '{}'::uuid[])
                    FROM (SELECT (el.val)::uuid AS id
                            FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(v -> 'comp') = 'array' THEN v -> 'comp' ELSE '[]'::jsonb END) AS el(val)
                           WHERE el.val ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') x
                   WHERE x.id = ANY (v_t1_ids))
                ELSE (   -- chave ausente: PRESERVA o casamento anterior, so com cores do Tecido 1 do PAYLOAD (PR13) - inclusive a que saiu por "0 = x" (v_t1_ids a inclui DE PROPOSITO: o forro que so a atendia fica em 0)
                  SELECT nullif(array_agg(DISTINCT x.id), '{}'::uuid[])
                    FROM (SELECT (el.val)::uuid AS id
                            FROM jsonb_array_elements_text(v_comp_antes -> (v_tipo || '|' || v_num || '|' || (v ->> 'vt'))) AS el(val)) x
                   WHERE x.id = ANY (v_t1_ids))
              END);
      IF v_t1 THEN
        -- a linha de grade da cor: `de` = a ordem ANTIGA da MESMA cor (cor nova ou `de` repetido = numero que nao existe)
        v_de := CASE WHEN jsonb_exists(v_prev, v ->> 'vt') THEN (v_prev ->> (v ->> 'vt'))::integer END;
        IF v_de IS NULL OR v_de = ANY (v_des) THEN
          v_nov := v_nov + 1;
          v_de := c_off + v_nov;
        END IF;
        v_des := v_des || v_de;
        v_linhas := v_linhas || jsonb_build_array(
          jsonb_build_object('variante_numero', (v ->> 'ordem')::integer, 'de', v_de, 'grade_total', v -> 'tot', 'confirma_sobra', v -> 'conf')
          || CASE WHEN _slot_id IS NOT NULL AND v_interno THEN coalesce((
               SELECT jsonb_build_object('copia_de', jsonb_build_object('tabela', 'plan_tecido_variantes', 'id', pv.id))
                 FROM public.plan_tecido_variantes pv JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id
                WHERE pm.slot_id = _slot_id AND pm.tipo = 'tecido' AND pm.numero = 1 AND pv.variante_tecido_id = (v ->> 'vt')::uuid
                ORDER BY pv.ordem, pv.id LIMIT 1), '{}'::jsonb) ELSE '{}'::jsonb END
          || CASE WHEN jsonb_typeof(v -> 'grades') = 'object' THEN jsonb_build_object('grades', v -> 'grades')
                  WHEN NOT v_interno THEN jsonb_build_object('grades', '{}'::jsonb)
                  ELSE '{}'::jsonb END);
      END IF;
    END LOOP;
  END LOOP;

  -- (5) vinculos de OC ja gravados acompanham a cor: o vinculo de cor que SAIU do bloco sai junto; quem mudou de numero (mesmo tipo/numero/variante) vai para o numero novo (2 fases: UNIQUE no numero)
  DELETE FROM public.modelo_tecido_oc_links l
   WHERE l.modelo_id = _modelo AND l.tipo IN ('tecido', 'forro')
     AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                      WHERE mt.modelo_id = _modelo AND mt.tipo = l.tipo AND mt.numero = l.numero AND mtv.variante_tecido_id = l.variante_tecido_id);
  UPDATE public.modelo_tecido_oc_links l SET ordem = l.ordem + c_off
   WHERE l.modelo_id = _modelo AND l.tipo IN ('tecido', 'forro')
     AND (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
           WHERE mt.modelo_id = l.modelo_id AND mt.tipo = l.tipo AND mt.numero = l.numero AND mtv.variante_tecido_id = l.variante_tecido_id
           ORDER BY mtv.ordem, mtv.id LIMIT 1) IS DISTINCT FROM l.ordem
     AND (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
           WHERE mt.modelo_id = l.modelo_id AND mt.tipo = l.tipo AND mt.numero = l.numero AND mtv.variante_tecido_id = l.variante_tecido_id
           ORDER BY mtv.ordem, mtv.id LIMIT 1) IS NOT NULL;
  UPDATE public.modelo_tecido_oc_links l
     SET ordem = (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                   WHERE mt.modelo_id = l.modelo_id AND mt.tipo = l.tipo AND mt.numero = l.numero AND mtv.variante_tecido_id = l.variante_tecido_id
                   ORDER BY mtv.ordem, mtv.id LIMIT 1)
   WHERE l.modelo_id = _modelo AND l.tipo IN ('tecido', 'forro') AND l.ordem >= c_off;

  -- (5b) ruling 32 / R7: o CAD ainda NAO enviado ao corte acompanha a renumeracao do Tecido 1 POR COR (variante_tecido_id), nunca por numero. Sem isto o CAD guardaria os `ordem` antigos e o Enviar a
  -- Explosao (que, com CAD existente, NAO o reescreve) cortaria a cor errada. (a) a cor que SAIU do BOM neste Salvar (estava no Tecido 1 de antes e nao esta no de agora) perde a linha do CAD
  -- (cad_tecido_variantes e cad_grades); (b) a cor que esta no BOM e no CAD vai para o `ordem` novo do BOM e a linha dela em cad_grades a acompanha (2 fases: UNIQUE (cad_id, variante_numero));
  -- (c) cor so do CAD (divergencia legada: nao esta no BOM, nem saiu agora) fica INTOCADA e NAO recusa (ao contrario de _e1_t1_compactar) - so se o numero dela for um DESTINO de outra cor ela vai
  -- (variante e grade juntas) para o proximo numero livre, para nunca dar 23505. So escreve a diferenca. Valores (pecas) do CAD nao mudam: quem os regrava e o Salvar do CAD.
  IF v_cad IS NOT NULL THEN
    SELECT coalesce(jsonb_object_agg(x.ordem::text, nb.ordem), '{}'::jsonb) INTO v_cmap
      FROM public.cad_tecidos ct
      JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
      JOIN LATERAL (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                     WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = x.variante_tecido_id
                     ORDER BY mtv.ordem, mtv.id LIMIT 1) nb ON true
     WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1 AND x.ordem IS DISTINCT FROM nb.ordem;
    DELETE FROM public.cad_grades g
     WHERE g.cad_id = v_cad AND g.variante_numero IN (
       SELECT x.ordem FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
        WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1 AND jsonb_exists(v_prev, x.variante_tecido_id::text)
          AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                           WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = x.variante_tecido_id));
    DELETE FROM public.cad_tecido_variantes x USING public.cad_tecidos ct
     WHERE x.cad_tecido_id = ct.id AND ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1 AND jsonb_exists(v_prev, x.variante_tecido_id::text)
       AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                        WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = x.variante_tecido_id);
    IF v_cmap <> '{}'::jsonb THEN
      SELECT greatest(coalesce((SELECT max(g.variante_numero) FROM public.cad_grades g WHERE g.cad_id = v_cad), 0),
                      coalesce((SELECT max(x.ordem) FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
                                 WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1), 0),
                      coalesce((SELECT max(e.value::integer) FROM jsonb_each_text(v_cmap) AS e), 0)) INTO v_max;
      -- numero de cor que NAO se move (so do CAD: com ou SEM linha de grade) e que e destino de outra cor: a cor (variante + grade, se tiver) vai para o proximo numero livre
      FOR r IN
        SELECT d.n FROM (
          SELECT g.variante_numero AS n FROM public.cad_grades g WHERE g.cad_id = v_cad
          UNION
          SELECT x.ordem AS n FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1
        ) d
         WHERE NOT jsonb_exists(v_cmap, d.n::text) AND d.n IN (SELECT e.value::integer FROM jsonb_each_text(v_cmap) AS e)
         ORDER BY d.n
      LOOP
        v_max := v_max + 1;
        UPDATE public.cad_tecido_variantes x SET ordem = v_max
         WHERE x.ordem = r.n AND x.cad_tecido_id IN (SELECT ct.id FROM public.cad_tecidos ct WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1);
        UPDATE public.cad_grades SET variante_numero = v_max WHERE cad_id = v_cad AND variante_numero = r.n;
      END LOOP;
      UPDATE public.cad_grades g SET variante_numero = g.variante_numero + c_off WHERE g.cad_id = v_cad AND jsonb_exists(v_cmap, g.variante_numero::text);
      UPDATE public.cad_grades g SET variante_numero = (v_cmap ->> (g.variante_numero - c_off)::text)::integer WHERE g.cad_id = v_cad AND g.variante_numero >= c_off;
      UPDATE public.cad_tecido_variantes x
         SET ordem = (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                       WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = x.variante_tecido_id ORDER BY mtv.ordem, mtv.id LIMIT 1)
       WHERE x.cad_tecido_id IN (SELECT ct.id FROM public.cad_tecidos ct WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1)
         AND (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
               WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = x.variante_tecido_id ORDER BY mtv.ordem, mtv.id LIMIT 1) IS NOT NULL
         AND (SELECT mtv.ordem FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
               WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = x.variante_tecido_id ORDER BY mtv.ordem, mtv.id LIMIT 1) IS DISTINCT FROM x.ordem;
    END IF;
  END IF;

  -- (6) a grade (UMA gravacao so; a proporcao entra no card ANTES da derivacao), a ligacao do forro, os vinculos de OC da vaga, tecidos_planejados e a derivacao do plano
  v_res := public._e1_grade_gravar(_modelo, v_linhas, v_prop, 'pc_vale');
  PERFORM public._e1_card_ligar_forros(_modelo);
  PERFORM public._e1_card_vinculos_oc(_slot_id, _modelo);
  -- snapshot do Planejamento (tecidos_planejados) sempre consistente com o BOM real (so escreve se mudou)
  UPDATE public.modelos mo SET tecidos_planejados = x.arr
    FROM (SELECT coalesce(array_agg(DISTINCT mt.artigo_id), '{}'::uuid[]) AS arr
            FROM public.modelo_tecidos mt WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.artigo_id IS NOT NULL) x
   WHERE mo.id = _modelo AND mo.tecidos_planejados IS DISTINCT FROM x.arr;
  v_av := public._e1_plano_derivar(_modelo);
  v_avisos := coalesce(v_res -> 'avisos', '[]'::jsonb);
  FOR a IN SELECT e.value FROM jsonb_array_elements(coalesce(v_av, '[]'::jsonb)) AS e(value) LOOP
    IF NOT jsonb_contains(v_avisos, jsonb_build_array(a)) THEN
      v_avisos := v_avisos || jsonb_build_array(a);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('refeitas', coalesce(v_res -> 'refeitas', '[]'::jsonb), 'avisos', v_avisos);
END
$function$;

CREATE OR REPLACE FUNCTION public._salvar_plan_tecido_cards_core(_colecao_id uuid, _arvore jsonb, _rev_base integer, _cards jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_arr jsonb;
  r record;
  e jsonb;
  a jsonb;
  g jsonb;
  v_estado jsonb := '{}'::jsonb;
  v_feitos uuid[] := '{}'::uuid[];
  v_validos uuid[] := '{}'::uuid[];
  v_mid uuid;
  v_slot uuid;
  v_motivo text;
  v_res jsonb;
  v_pulados jsonb := '[]'::jsonb;
  v_avisos jsonb := '[]'::jsonb;
  v_nome text;
  v_cor text;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_antes jsonb;
BEGIN
  -- E1 T4 / desenho 5.3: o SALVAR UNICO do Plan. Tecido = a arvore (plano) + os cards mexidos, numa transacao so (tudo ou nada). `_cards` = [{slot_id, modelo_id, proporcoes, confirmar, materiais:[...]}]
  -- (so as vagas mexidas; `materiais` = a lista de blocos do aplicar de hoje, com pc por cor e SEM tamanhos - o banco destrincha pela conta unica; `grades` so na cor distribuida por loja).
  -- ORDEM UNICA DE TRAVAS (rulings 30 e 35): colecoes (plano; FOR UPDATE SEMPRE - a _salvar_plan_tecido_core so o faz com `_rev_base`, e sem ele a 1a trava seria a do gatilho de bump,
  -- plan_tecido -> colecoes, a ordem INVERSA) -> advisory do CARD (`cad:modelo_id:<id>`, a do Enviar a Explosao/excluir_cad/aprovar M.O.; em ordem de id) -> modelos de cada card (FOR UPDATE, em
  -- ordem de id: dois Salvares nunca se cruzam em card) -> cad (so quando renumera; dentro da funcao unica) -> filhas do card -> plan_tecido -> materiais.
  -- Residual ACEITO (como a R4): um Salvar do card pelo Planejamento (modelos primeiro) concorrente, na MESMA colecao, pode levar 40P01 - detectado, sem perda; a tela traduz.
  --  1) trava a colecao e os cards (ids em ordem); le o estado de cada um (lancado, enviado_cad, custo_fechado_em) JA com a trava;
  --  2) _salvar_plan_tecido_core(colecao, arvore, rev_base): a trava otimista de hoje (P0409 com `_rev_base` velho = NADA gravado) e a arvore;
  --  3) por card (em ordem de modelo_id): card de outra loja/colecao, nao interno, ou sem a vaga (slot_id) NESTE plano = IGNORADO (IDOR; nem pulado, nem erro); card travado
  --     (lancado | enviado_cad | custo_fechado) = PULADO com o motivo, sem erro (nenhuma escrita no card - nem ligar forros); senao _e1_card_gravar_do_plano;
  --  [E1 delta da sobra, 16/dez, 13.2] as MARCAS das variantes do Tecido 1 do plano (autor do total e confirmacao da sobra): o Salvar do plano apaga e reinsere as variantes, entao (1) ANTES do core o servidor
  --     fotografa {total, grades, proporcao, as 4 colunas} por vaga|tipo|numero|cor e (2) DEPOIS do core `_e1_plano_marcas_aplicar` as devolve (restaura a marca igual, carimba o autor do total mudado, grava a
  --     confirmacao pedida no `_arvore` SO para a vaga SEM card, e recusa a vaga SEM card com sobra mudada e sem confirmacao); (3) os cards passam `confirma_sobra` do payload (a vaga COM card confirma por aqui, que audita);
  --     (4) a derivacao espelha as marcas do card no plano.
  --  4) a derivacao do plano de TODO card valido de `_cards` (inclusive os pulados: o plano deles volta a ser o do card);
  --  5) devolve {plan_rev (o novo), arvore (a de hoje, na ordem de slot_index), pulados [{modelo_id, motivo}], avisos (R8)}.
  -- Avisos R8: {tipo:'grade_refeita', modelo_id, nome, variante_numero, cor, antes:{grades,total}, depois:{grades,total}} so quando a cor estava FORA da proporcao antes (a conta unica
  -- substituiu uma grade feita a mao) e {tipo:'distribuicao_refeita', modelo_id, nome, cor} (P1 = A, vem da derivacao).
  SELECT c.tenant_id INTO v_tenant
    FROM public.colecoes c
   WHERE c.id = _colecao_id AND (c.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Coleção não encontrada ou sem permissão.';
  END IF;
  v_arr := CASE WHEN jsonb_typeof(_cards) = 'array' THEN _cards ELSE '[]'::jsonb END;

  -- ruling 35: a chave do CARD (`cad:modelo_id:<id>`, a MESMA do enforce_unique_fk de cad.modelo_id, do enviar_modelo_para_cad, do excluir_cad e do aprovar M.O.) de cada card candidato, EM ORDEM DE ID,
  -- DEPOIS de `colecoes` e ANTES de `modelos` (e do `cad`): quem toma `modelos` antes dela (nos outros caminhos ela vem 1a) cruzaria AB/BA com o Enviar a Explosao (CAD existente) = 40P01 e o
  -- Salvar inteiro cairia. Ordem: colecoes -> advisory do card -> modelos -> cad -> filhas -> plan_tecido -> materiais.
  FOR r IN
    SELECT mo.id FROM public.modelos mo
     WHERE mo.tenant_id = v_tenant AND mo.colecao_id = _colecao_id AND coalesce(mo.origem, 'interno') = 'interno'
       AND mo.id IN (SELECT CASE WHEN (x.value ->> 'modelo_id') ~* v_uuid THEN (x.value ->> 'modelo_id')::uuid END FROM jsonb_array_elements(v_arr) AS x(value) WHERE jsonb_typeof(x.value) = 'object')
     ORDER BY mo.id
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || r.id::text));
  END LOOP;

  FOR r IN
    SELECT mo.id, coalesce(mo.lancado, false) AS lancado, coalesce(mo.enviado_cad, false) AS enviado, (mo.custo_fechado_em IS NOT NULL) AS fechado
      FROM public.modelos mo
     WHERE mo.tenant_id = v_tenant AND mo.colecao_id = _colecao_id AND coalesce(mo.origem, 'interno') = 'interno'
       AND mo.id IN (SELECT CASE WHEN (x.value ->> 'modelo_id') ~* v_uuid THEN (x.value ->> 'modelo_id')::uuid END FROM jsonb_array_elements(v_arr) AS x(value) WHERE jsonb_typeof(x.value) = 'object')
     ORDER BY mo.id
       FOR UPDATE OF mo
  LOOP
    v_estado := v_estado || jsonb_build_object(r.id::text,
      CASE WHEN r.lancado THEN 'lancado' WHEN r.enviado THEN 'enviado_cad' WHEN r.fechado THEN 'custo_fechado' ELSE '' END);
  END LOOP;

  -- [E1 delta da sobra] a foto das marcas do Tecido 1 da colecao, ANTES do core (que apaga e reinsere as variantes do plano)
  SELECT coalesce(jsonb_object_agg(y.k, y.v), '{}'::jsonb) INTO v_antes
    FROM (SELECT DISTINCT ON (z.k) z.k, z.v
            FROM (SELECT s.id::text || '|' || pm.tipo || '|' || pm.numero::text || '|' || coalesce(pv.variante_tecido_id::text, 'c:' || pv.cor_id::text, 'a:' || pv.cor_apelido_id::text) AS k,
                         jsonb_build_object('t', pv.grade_total, 'g', pv.grades, 'p', coalesce(CASE WHEN s.modelo_id IS NOT NULL AND mo.proporcoes IS NOT NULL THEN mo.proporcoes ELSE s.proporcoes END, '{}'::jsonb),
                                            'sp', pv.sobra_confirmada_por, 'se', pv.sobra_confirmada_em, 'tp', pv.grade_total_por, 'te', pv.grade_total_em) AS v,
                         pv.ordem AS ord, pv.id AS pid
                    FROM public.plan_tecido p
                    JOIN public.plan_tecido_subcolecoes ps ON ps.plan_id = p.id
                    JOIN public.plan_tecido_linhas l ON l.sub_id = ps.id
                    JOIN public.plan_tecido_slots s ON s.linha_ref_id = l.id
                    JOIN public.plan_tecido_materiais pm ON pm.slot_id = s.id AND pm.tipo = 'tecido' AND pm.numero = 1
                    JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id
                    LEFT JOIN public.modelos mo ON mo.id = s.modelo_id AND mo.tenant_id = p.tenant_id
                   WHERE p.colecao_id = _colecao_id AND p.tenant_id = v_tenant) z
           WHERE z.k IS NOT NULL
           ORDER BY z.k, z.ord, z.pid) y;
  PERFORM public._salvar_plan_tecido_core(_colecao_id, _arvore, _rev_base);
  PERFORM public._e1_plano_marcas_aplicar(_colecao_id, v_antes, _arvore, true);

  FOR e IN
    SELECT x.value
      FROM jsonb_array_elements(v_arr) WITH ORDINALITY AS x(value, n)
     WHERE jsonb_typeof(x.value) = 'object' AND (x.value ->> 'modelo_id') ~* v_uuid
     ORDER BY (x.value ->> 'modelo_id')::uuid, x.n
  LOOP
    v_mid := (e ->> 'modelo_id')::uuid;
    CONTINUE WHEN NOT jsonb_exists(v_estado, v_mid::text);   -- outra loja/colecao ou nao interno
    CONTINUE WHEN v_mid = ANY (v_feitos);                    -- o mesmo card 2x em `_cards`: vale o 1o
    -- a vaga DESTE plano que tem o card (e, se veio slot_id, tem de ser essa)
    v_slot := NULL;
    IF nullif(e ->> 'slot_id', '') IS NULL OR (e ->> 'slot_id') ~* v_uuid THEN
      SELECT s.id INTO v_slot
        FROM public.plan_tecido_slots s
        JOIN public.plan_tecido_linhas l ON l.id = s.linha_ref_id
        JOIN public.plan_tecido_subcolecoes ps ON ps.id = l.sub_id
        JOIN public.plan_tecido p ON p.id = ps.plan_id
       WHERE p.colecao_id = _colecao_id AND p.tenant_id = v_tenant AND s.modelo_id = v_mid
         AND (nullif(e ->> 'slot_id', '') IS NULL OR s.id = (e ->> 'slot_id')::uuid)
       ORDER BY s.slot_index, s.id
       LIMIT 1;
    END IF;
    CONTINUE WHEN v_slot IS NULL;
    v_feitos := v_feitos || v_mid;
    v_validos := v_validos || v_mid;
    v_motivo := v_estado ->> v_mid::text;
    IF v_motivo <> '' THEN
      v_pulados := v_pulados || jsonb_build_array(jsonb_build_object('modelo_id', v_mid, 'motivo', v_motivo));
      CONTINUE;
    END IF;
    v_res := public._e1_card_gravar_do_plano(v_mid, e -> 'materiais', e -> 'proporcoes', coalesce(e ->> 'confirmar', '') = 'true', v_slot);
    SELECT mo.nome INTO v_nome FROM public.modelos mo WHERE mo.id = v_mid;
    FOR g IN SELECT x.value FROM jsonb_array_elements(coalesce(v_res -> 'refeitas', '[]'::jsonb)) AS x(value) WHERE coalesce(x.value ->> 'fora_antes', '') = 'true' LOOP
      SELECT concat_ws(' - ', c.nome, ap.nome) INTO v_cor
        FROM public.modelo_tecidos mt
        JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
        JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
        LEFT JOIN public.cores c ON c.id = vt.cor_id
        LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id
       WHERE mt.modelo_id = v_mid AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.ordem = (g ->> 'variante_numero')::integer
       ORDER BY mtv.id LIMIT 1;
      v_avisos := v_avisos || jsonb_build_array(jsonb_build_object(
        'tipo', 'grade_refeita', 'modelo_id', v_mid, 'nome', v_nome, 'variante_numero', g -> 'variante_numero', 'cor', v_cor,
        'antes', jsonb_build_object('grades', g #> '{antes,grades}', 'total', g #> '{antes,grade_total}'),
        'depois', jsonb_build_object('grades', g #> '{depois,grades}', 'total', g #> '{depois,grade_total}')));
    END LOOP;
    FOR a IN SELECT x.value FROM jsonb_array_elements(coalesce(v_res -> 'avisos', '[]'::jsonb)) AS x(value) LOOP
      IF NOT jsonb_contains(v_avisos, jsonb_build_array(a)) THEN
        v_avisos := v_avisos || jsonb_build_array(a);
      END IF;
    END LOOP;
  END LOOP;

  -- a derivacao do plano de TODO card valido (os gravados ja a fizeram: 2a chamada = nenhuma DML; os pulados: o plano deles volta a ser o do card)
  FOREACH v_mid IN ARRAY v_validos LOOP
    FOR a IN SELECT x.value FROM jsonb_array_elements(coalesce(public._e1_plano_derivar(v_mid), '[]'::jsonb)) AS x(value) LOOP
      IF NOT jsonb_contains(v_avisos, jsonb_build_array(a)) THEN
        v_avisos := v_avisos || jsonb_build_array(a);
      END IF;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'plan_rev', (SELECT c.plan_rev FROM public.colecoes c WHERE c.id = _colecao_id),
    'arvore', public._plan_tecido_arvore_core(_colecao_id),
    'pulados', v_pulados,
    'avisos', v_avisos);
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_plano_derivar(_modelo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_nome text;
  v_prop jsonb;
  v_tipo text;
  v_tams text[];
  v_cad uuid;
  v_blocos jsonb;
  v_grades jsonb;
  v_nb integer;
  v_avisos jsonb := '[]'::jsonb;
  v_av jsonb;
  v_travados uuid[] := '{}'::uuid[];
  v_bumped uuid[] := '{}'::uuid[];
  v_tent integer;
  v_sl_prop jsonb;
  -- ruling 24 (decisao do dono P2 = A: a entretela e do card, nao do Plan. Tecido): os tipos de bloco que a derivacao cuida. A entretela (e qualquer outro tipo) fica FORA: a tela do Plan. Tecido so monta tecido/forro e o proximo Salvar dela
  -- apagaria o que a derivacao escrevesse. Incluir de novo = trocar SO este array (a ordem dos blocos e o `CASE` do ORDER BY dos blocos ja preve a entretela).
  v_tipos_derivados constant text[] := ARRAY['tecido', 'forro'];
  sl record;
  v_cur jsonb;
  v_cur_cmp jsonb;
  v_npm integer;
  v_des jsonb;
  v_des_m jsonb[];
  v_bm integer[];
  v_pm_usado boolean[];
  v_t1ext jsonb;
  v_mudou boolean;
  v_prop_dif boolean;
  v_pass integer;
  i integer;
  j integer;
  k integer;
  n integer;
  m integer;
  b jsonb;
  pm jsonb;
  cv jsonb;
  pv jsonb;
  v_cvs jsonb;
  v_pvs jsonb;
  ncv integer;
  npv integer;
  v_vm integer[];
  v_pu boolean[];
  v_dv jsonb;
  v_is_t1 boolean;
  v_gr jsonb;
  v_g jsonb;
  v_t integer;
  v_dist jsonb;
  v_nd jsonb;
  v_dg jsonb;
  v_dt numeric;
  v_cg jsonb;
  v_label text;
  v_cor jsonb;
  v_aviso jsonb;
  v_cons numeric;
  v_numero integer;
  v_key text;
  v_cnt_c integer;
  v_cnt_p integer;
  v_bp jsonb;
  v_bf jsonb;
  v_auto jsonb;
  v_eff jsonb;
  v_ids jsonb;
  v_atende jsonb;
  v_lista jsonb;
  v_ok boolean;
  v_fora boolean;
  v_zero boolean;
  v_ord integer;
  v_mid uuid;
BEGIN
  -- E1 T3 / desenho 5.4 + R5/R5b/R5c/R6: a COPIA DO PLANO (plan_tecido_materiais/_variantes + plan_tecido_slots.proporcoes) das vagas deste card e DERIVADA do card, no servidor,
  -- depois de qualquer gravacao da grade/BOM (a chamam _e1_grade_gravar e os 3 cores de BOM). Escreve SO na copia do plano (R5b: nenhuma tabela do card - modelo_tecidos/
  -- modelo_tecido_variantes tem trg_aab_custo_fechado); le a ligacao do forro/T2 que o card TEM (complementa_variante_ids); so card INTERNO (revenda/importado = {}).
  -- Para cada vaga (plan_tecido_slots.modelo_id = o card) monta o estado DESEJADO e so reescreve a vaga se ele DIFERE do gravado (vaga ja igual = nenhuma DML, R6):
  --  * blocos = os do card de tipo tecido/forro (v_tipos_derivados; a entretela NAO entra e o que o plano ja tem de outro tipo nunca e apagado - ruling 24), ordem (tipo, numero); material casado com o do plano por (tipo, artigo) - o plano e RENUMERADO pelo BOM; material so-do-plano
  --    SEM artigo fica (com artigo e sem bloco no card cai). consumo = CAD (>0) senao BOM; 0 = o do plano; perda = a do card.
  --  * cores = as do card na ordem do card (ordem 1..n); Tecido 1: pc/tamanhos = os do card (modelo_grades por `ordem`), a distribuicao por loja da MESMA variante e mantida e e REFEITA (P1 = A,
  --    _e1_dist_refazer) quando o total ou os tamanhos do card nao fecham com ela (aviso distribuicao_refeita); a marca "oculta" sai (o card manda).
  --  * forro/Tecido 2: ligacao = complementa_variante_ids do card; `atende` do plano = espelho de atendeDoBom (lista so quando difere do automatico); pc = soma das cores do T1
  --    que ela atende (a regra da tela: lista a mao primeiro, automatico pela cor base depois, cada cor do T1 servida por 1); sem ligacao = o pc do plano e mantido (Ponto 2).
  --  * depois das do card ficam as so-do-plano do MESMO artigo: oculta, cor planejada (sem variante real) e cor com 0 pc ("nao usada"); a cor so-do-plano de artigo que SAIU do bloco cai;
  --    a "nao usada" REAL do T1 continua entre as cores que o forro atende (forro que so atendia a cor passa a 0); a cor so PLANEJADA (sem variante real) nunca entra no atendimento.
  --  * plan_tecido_slots.proporcoes := modelos.proporcoes. TRAVA e bump (ruling 23, R5c): detecta o que mudaria SEM trava; so se houver o que escrever trava a `colecoes` do plano (FOR UPDATE,
  --    o MESMO modo e a MESMA ordem do Salvar do Plan. Tecido: colecoes -> plan_tecido -> vaga) UMA vez por plano, RELE o card e a vaga e RECALCULA (quem segurava a trava ja commitou: escrever em
  --    cima da leitura velha apagaria o que ele gravou) e so entao faz o `UPDATE plan_tecido SET updated_at` (1 por plano) e escreve. Sem mudanca = sem trava e sem bump.
  --    Devolve [{tipo:'distribuicao_refeita', modelo_id, nome, variante_tecido_id, cor}].
  --  [E1 delta da sobra, 16/dez, 13.2/13.7] as cores do Tecido 1 da vaga com card espelham tambem as 4 colunas de marca do card (sobra_confirmada_por/em = quem/quando confirmou a sobra; grade_total_por/em = quem/quando
  --    colocou o total): so reescreve se difere (IS DISTINCT FROM, como o resto). Forro/Tecido 2 nao tem marca.
  SELECT m.tenant_id, m.origem, m.nome, coalesce(m.proporcoes, '{}'::jsonb), m.tamanho_tipo
    INTO v_tenant, v_origem, v_nome, v_prop, v_tipo
    FROM public.modelos m WHERE m.id = _modelo;
  IF NOT FOUND OR coalesce(v_origem, 'interno') <> 'interno' THEN
    RETURN '[]'::jsonb;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.plan_tecido_slots s WHERE s.modelo_id = _modelo) THEN
    RETURN '[]'::jsonb;
  END IF;
  v_tams := public._e1_tamanhos_loja(v_tenant);

  FOR sl IN
    SELECT s.id AS slot_id, p.id AS plan_id, p.colecao_id
      FROM public.plan_tecido_slots s
      JOIN public.plan_tecido_linhas l ON l.id = s.linha_ref_id
      JOIN public.plan_tecido_subcolecoes ps ON ps.id = l.sub_id
      JOIN public.plan_tecido p ON p.id = ps.plan_id
     WHERE s.modelo_id = _modelo AND p.tenant_id = v_tenant
     ORDER BY p.colecao_id, s.slot_index, s.id
  LOOP
    -- Ate 2 tentativas por vaga: a 1a SO LE e detecta (sem trava); se ha o que escrever e a `colecoes` do plano ainda nao esta travada, trava e volta a 2a, que RELE tudo (o card, a
    -- vaga e a copia do plano) e RECALCULA com a trava. Plano ja travado por esta chamada (2a vaga do mesmo plano) escreve direto.
    FOR v_tent IN 1..2 LOOP
      v_av := '[]'::jsonb;
      SELECT coalesce(m.proporcoes, '{}'::jsonb), m.tamanho_tipo, m.nome INTO v_prop, v_tipo, v_nome FROM public.modelos m WHERE m.id = _modelo;
      EXIT WHEN NOT FOUND;
      SELECT s.proporcoes INTO v_sl_prop FROM public.plan_tecido_slots s WHERE s.id = sl.slot_id AND s.modelo_id = _modelo;
      EXIT WHEN NOT FOUND;
      SELECT c.id INTO v_cad FROM public.cad c WHERE c.modelo_id = _modelo LIMIT 1;

      -- blocos do card (ordem tipo, numero; 1 por (tipo, numero)) com as cores (ordem, 1 por variante) e o consumo efetivo (CAD > 0 senao BOM)
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'tipo', b.tipo, 'numero', b.numero, 'artigo_id', b.artigo_id,
               'consumo', coalesce((SELECT max(cc.consumo_cad) FILTER (WHERE cc.consumo_cad > 0) FROM public.cad_tecidos cc WHERE cc.cad_id = v_cad AND cc.tipo = b.tipo AND cc.numero = b.numero), b.consumo, 0),
               'loss', coalesce(b.loss_percent, 0),
               'vars', coalesce((
                 SELECT jsonb_agg(jsonb_build_object('row', x.id, 'vt', x.vt, 'ordem', x.ordem, 'mult', x.mult, 'comp', x.comp, 'cor_id', x.cor_id, 'ap', x.ap, 'art', x.art) ORDER BY x.ordem, x.id)
                   FROM (SELECT DISTINCT ON (mtv.variante_tecido_id) mtv.id, mtv.variante_tecido_id AS vt, mtv.ordem, mtv.multiplicador AS mult, to_jsonb(mtv.complementa_variante_ids) AS comp,
                                vt.cor_id, vt.cor_apelido_id AS ap, vt.artigo_id AS art
                           FROM public.modelo_tecido_variantes mtv
                           JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
                          WHERE mtv.modelo_tecido_id = b.id
                          ORDER BY mtv.variante_tecido_id, mtv.ordem, mtv.id) x), '[]'::jsonb))
             ORDER BY CASE b.tipo WHEN 'tecido' THEN 0 WHEN 'forro' THEN 1 WHEN 'entretela' THEN 2 ELSE 3 END, b.tipo, b.numero), '[]'::jsonb)
        INTO v_blocos
        FROM (SELECT DISTINCT ON (mt.tipo, mt.numero) mt.id, mt.tipo::text AS tipo, mt.numero, mt.artigo_id, mt.consumo, mt.loss_percent
                FROM public.modelo_tecidos mt WHERE mt.modelo_id = _modelo AND mt.tipo = ANY (v_tipos_derivados)
               ORDER BY mt.tipo, mt.numero, mt.created_at NULLS LAST, mt.id) b;
      v_nb := jsonb_array_length(v_blocos);

      -- grade do card por `variante_numero` (= `ordem` da cor no Tecido 1): {"<n>": {g, t}}
      SELECT coalesce(jsonb_object_agg(x.vn::text, jsonb_build_object('g', x.g, 't', x.t, 'sp', x.sp, 'se', x.se, 'tp', x.tp, 'te', x.te)), '{}'::jsonb)
        INTO v_grades
        FROM (SELECT DISTINCT ON (mg.variante_numero) mg.variante_numero AS vn,
                     CASE WHEN jsonb_typeof(mg.grades) = 'object' THEN mg.grades ELSE '{}'::jsonb END AS g,
                     coalesce(mg.grade_total, (SELECT coalesce(sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END), 0)::integer
                                              FROM jsonb_each(CASE WHEN jsonb_typeof(mg.grades) = 'object' THEN mg.grades ELSE '{}'::jsonb END) AS ce)) AS t,
                     mg.sobra_confirmada_por AS sp, mg.sobra_confirmada_em AS se, mg.grade_total_por AS tp, mg.grade_total_em AS te
                FROM public.modelo_grades mg WHERE mg.modelo_id = _modelo AND mg.variante_numero IS NOT NULL
               ORDER BY mg.variante_numero, mg.created_at NULLS LAST, mg.id) x;


      -- (1) o plano de HOJE desta vaga: materiais (com id) e cores
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', pm2.id, 'tipo', pm2.tipo, 'numero', pm2.numero, 'artigo_id', pm2.artigo_id, 'consumo', pm2.consumo, 'loss', pm2.loss_percent, 'ordem', pm2.ordem,
               'vars', coalesce((SELECT jsonb_agg(jsonb_build_object('vt', pv2.variante_tecido_id, 'cor_id', pv2.cor_id, 'ap', pv2.cor_apelido_id, 'ordem', pv2.ordem, 'mult', pv2.multiplicador,
                                                                     'g', pv2.grades, 't', pv2.grade_total, 'dist', pv2.distribuicao, 'atende', pv2.atende, 'oculta', pv2.oculta,
                                                                     'sp', pv2.sobra_confirmada_por, 'se', pv2.sobra_confirmada_em, 'tp', pv2.grade_total_por, 'te', pv2.grade_total_em) ORDER BY pv2.ordem, pv2.id)
                                   FROM public.plan_tecido_variantes pv2 WHERE pv2.material_id = pm2.id), '[]'::jsonb))
             ORDER BY pm2.ordem, pm2.tipo, pm2.numero, pm2.id), '[]'::jsonb)
        INTO v_cur
        FROM public.plan_tecido_materiais pm2 WHERE pm2.slot_id = sl.slot_id AND pm2.tipo = ANY (v_tipos_derivados);
      v_npm := jsonb_array_length(v_cur);
      SELECT coalesce(jsonb_agg(e.e - 'id' ORDER BY e.n), '[]'::jsonb) INTO v_cur_cmp FROM jsonb_array_elements(v_cur) WITH ORDINALITY AS e(e, n);

      -- (2) casamento bloco do card -> material do plano: (tipo, artigo, numero) igual; depois (tipo, artigo); depois o rascunho sem artigo de mesmo (tipo, numero)
      v_bm := array_fill(0, ARRAY[greatest(v_nb, 1)]);
      v_pm_usado := array_fill(false, ARRAY[greatest(v_npm, 1)]);
      FOR v_pass IN 1..3 LOOP
        FOR i IN 1..v_nb LOOP
          CONTINUE WHEN v_bm[i] <> 0;
          b := v_blocos -> (i - 1);
          FOR j IN 1..v_npm LOOP
            CONTINUE WHEN v_pm_usado[j];
            pm := v_cur -> (j - 1);
            CONTINUE WHEN (pm ->> 'tipo') IS DISTINCT FROM (b ->> 'tipo');
            IF v_pass = 1 AND (pm ->> 'artigo_id') IS NOT DISTINCT FROM (b ->> 'artigo_id') AND (pm ->> 'numero') = (b ->> 'numero') THEN
              v_bm[i] := j; v_pm_usado[j] := true; EXIT;
            ELSIF v_pass = 2 AND (pm ->> 'artigo_id') IS NOT DISTINCT FROM (b ->> 'artigo_id') THEN
              v_bm[i] := j; v_pm_usado[j] := true; EXIT;
            ELSIF v_pass = 3 AND (pm ->> 'artigo_id') IS NULL AND (pm ->> 'numero') = (b ->> 'numero') THEN
              v_bm[i] := j; v_pm_usado[j] := true; EXIT;
            END IF;
          END LOOP;
        END LOOP;
      END LOOP;

      -- (3) o estado DESEJADO de cada bloco: passada 1 = o Tecido 1 (alimenta `v_t1ext`), passada 2 = os demais blocos
      v_des_m := array_fill(NULL::jsonb, ARRAY[greatest(v_nb, 1)]);
      v_t1ext := '[]'::jsonb;
      FOR v_pass IN 1..2 LOOP
        FOR i IN 1..v_nb LOOP
          b := v_blocos -> (i - 1);
          v_is_t1 := (b ->> 'tipo') = 'tecido' AND (b ->> 'numero')::integer = 1;
          CONTINUE WHEN (v_pass = 1) <> v_is_t1;
          j := v_bm[i];
          pm := CASE WHEN j > 0 THEN v_cur -> (j - 1) END;
          v_cvs := b -> 'vars';
          v_pvs := coalesce(pm -> 'vars', '[]'::jsonb);
          ncv := jsonb_array_length(v_cvs);
          npv := jsonb_array_length(v_pvs);
          v_vm := array_fill(0, ARRAY[greatest(ncv, 1)]);
          v_pu := array_fill(false, ARRAY[greatest(npv, 1)]);
          -- cor do card -> cor do plano: pela variante; depois a "planejada" (sem variante real) de mesma cor + apelido, se for a UNICA candidata dos dois lados
          FOR n IN 1..ncv LOOP
            FOR k IN 1..npv LOOP
              IF NOT v_pu[k] AND (v_pvs -> (k - 1)) ->> 'vt' = (v_cvs -> (n - 1)) ->> 'vt' THEN
                v_vm[n] := k; v_pu[k] := true; EXIT;
              END IF;
            END LOOP;
          END LOOP;
          FOR n IN 1..ncv LOOP
            CONTINUE WHEN v_vm[n] <> 0;
            cv := v_cvs -> (n - 1);
            CONTINUE WHEN (cv ->> 'cor_id') IS NULL;
            v_key := (cv ->> 'cor_id') || '|' || coalesce(cv ->> 'ap', '');
            v_cnt_c := 0;
            FOR m IN 1..ncv LOOP
              IF v_vm[m] = 0 AND ((v_cvs -> (m - 1)) ->> 'cor_id') IS NOT NULL AND ((v_cvs -> (m - 1)) ->> 'cor_id') || '|' || coalesce((v_cvs -> (m - 1)) ->> 'ap', '') = v_key THEN
                v_cnt_c := v_cnt_c + 1;
              END IF;
            END LOOP;
            v_cnt_p := 0;
            k := 0;
            FOR m IN 1..npv LOOP
              pv := v_pvs -> (m - 1);
              IF NOT v_pu[m] AND (pv ->> 'vt') IS NULL AND (pv ->> 'cor_id') IS NOT NULL AND (pv ->> 'cor_id') || '|' || coalesce(pv ->> 'ap', '') = v_key THEN
                v_cnt_p := v_cnt_p + 1;
                k := m;
              END IF;
            END LOOP;
            IF v_cnt_c = 1 AND v_cnt_p = 1 THEN
              v_vm[n] := k; v_pu[k] := true;
            END IF;
          END LOOP;

          v_dv := '[]'::jsonb;
          IF v_is_t1 THEN
            FOR n IN 1..ncv LOOP
              cv := v_cvs -> (n - 1);
              pv := CASE WHEN v_vm[n] > 0 THEN v_pvs -> (v_vm[n] - 1) END;
              v_gr := v_grades -> (cv ->> 'ordem');
              v_g := coalesce(v_gr -> 'g', '{}'::jsonb);
              v_t := coalesce((v_gr ->> 't')::integer, 0);
              v_dist := CASE WHEN jsonb_typeof(pv -> 'dist') = 'object' THEN pv -> 'dist' ELSE '{}'::jsonb END;
              IF v_dist <> '{}'::jsonb THEN
                -- soma das lojas por tamanho e o total da distribuicao x o que o card tem agora
                SELECT coalesce(jsonb_object_agg(s.k, s.q), '{}'::jsonb), coalesce(sum(s.q), 0)
                  INTO v_dg, v_dt
                  FROM (SELECT ce.key AS k, sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) AS q
                          FROM jsonb_each(v_dist) AS l,
                               LATERAL jsonb_each(CASE WHEN jsonb_typeof(l.value) = 'object' AND jsonb_typeof(l.value -> 'grades') = 'object' THEN l.value -> 'grades' ELSE '{}'::jsonb END) AS ce
                         GROUP BY ce.key) s
                 WHERE s.q > 0;
                SELECT coalesce(jsonb_object_agg(s.k, s.q), '{}'::jsonb)
                  INTO v_cg
                  FROM (SELECT ce.key AS k, CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END AS q
                          FROM jsonb_each(CASE WHEN jsonb_typeof(v_g) = 'object' THEN v_g ELSE '{}'::jsonb END) AS ce) s
                 WHERE s.q > 0;
                IF v_dg IS DISTINCT FROM v_cg OR v_dt IS DISTINCT FROM v_t::numeric THEN
                  v_nd := public._e1_dist_refazer(v_dist, v_t, v_prop, v_tams, v_tipo);
                  IF v_nd IS DISTINCT FROM v_dist THEN
                    SELECT concat_ws(' - ', c.nome, a.nome) INTO v_label
                      FROM public.variantes_tecido vt LEFT JOIN public.cores c ON c.id = vt.cor_id LEFT JOIN public.cores_apelido a ON a.id = vt.cor_apelido_id
                     WHERE vt.id = (cv ->> 'vt')::uuid;
                    -- 1 aviso por cor mesmo com o card em 2 vagas
                    v_aviso := jsonb_build_object('tipo', 'distribuicao_refeita', 'modelo_id', _modelo, 'nome', v_nome, 'variante_tecido_id', cv -> 'vt', 'cor', v_label);
                    IF NOT jsonb_contains(v_av, jsonb_build_array(v_aviso)) THEN
                      v_av := v_av || v_aviso;
                    END IF;
                    v_dist := v_nd;
                  END IF;
                END IF;
              END IF;
              v_dv := v_dv || jsonb_build_object('vt', cv -> 'vt', 'cor_id', cv -> 'cor_id', 'ap', cv -> 'ap', 'ordem', n, 'mult', cv -> 'mult', 'g', v_g, 't', v_t,
                                                 'dist', v_dist, 'atende', NULL::jsonb, 'oculta', false,
                                                 'sp', v_gr -> 'sp', 'se', v_gr -> 'se', 'tp', v_gr -> 'tp', 'te', v_gr -> 'te');
            END LOOP;
          ELSE
            -- ligacao do forro/T2: a lista do card filtrada pelas cores do T1 (as do card + as "nao usadas" que o plano guarda); `atende` do plano = espelho de atendeDoBom
            v_bp := '[]'::jsonb;
            FOR n IN 1..ncv LOOP
              cv := v_cvs -> (n - 1);
              v_bp := v_bp || jsonb_build_object('k', cv ->> 'row', 'cor_id', cv -> 'cor_id');
            END LOOP;
            v_auto := public._e1_atende_auto(v_t1ext, v_bp);
            v_bf := '[]'::jsonb;
            FOR n IN 1..ncv LOOP
              cv := v_cvs -> (n - 1);
              SELECT coalesce(jsonb_agg(c.v ORDER BY c.n), '[]'::jsonb) INTO v_ids
                FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(cv -> 'comp') = 'array' THEN cv -> 'comp' ELSE '[]'::jsonb END) WITH ORDINALITY AS c(v, n)
               WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(v_t1ext) AS t WHERE t.value ->> 'k' = c.v);
              v_atende := NULL;
              IF jsonb_array_length(v_ids) > 0 THEN
                v_lista := coalesce(v_auto -> (cv ->> 'row'), '[]'::jsonb);
                IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_ids) AS a(v) WHERE NOT jsonb_exists(v_lista, a.v))
                   AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_lista) AS a(v) WHERE NOT jsonb_exists(v_ids, a.v)) THEN
                  v_atende := NULL;
                ELSE
                  SELECT count(*) INTO v_cnt_c FROM jsonb_array_elements(v_cvs) AS e WHERE (e.value ->> 'cor_id') IS NOT DISTINCT FROM (cv ->> 'cor_id');
                  v_ok := v_cnt_c <= 1 AND (cv ->> 'cor_id') IS NOT NULL
                          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_ids) AS a(v)
                                           WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_t1ext) AS t WHERE t.value ->> 'k' = a.v AND (t.value ->> 'cor_id') IS NOT DISTINCT FROM (cv ->> 'cor_id')));
                  v_atende := CASE WHEN v_ok THEN NULL ELSE v_ids END;
                END IF;
              END IF;
              v_bf := v_bf || jsonb_build_object('k', cv ->> 'row', 'cor_id', cv -> 'cor_id', 'atende', v_atende);
            END LOOP;
            v_eff := public._e1_atende_auto(v_t1ext, v_bf);
            FOR n IN 1..ncv LOOP
              cv := v_cvs -> (n - 1);
              pv := CASE WHEN v_vm[n] > 0 THEN v_pvs -> (v_vm[n] - 1) END;
              v_atende := (v_bf -> (n - 1)) -> 'atende';
              v_lista := coalesce(v_eff -> (cv ->> 'row'), '[]'::jsonb);
              IF jsonb_array_length(v_lista) > 0 THEN
                SELECT coalesce(sum((t.value ->> 't')::integer), 0)::integer INTO v_t
                  FROM jsonb_array_elements(v_t1ext) AS t WHERE jsonb_exists(v_lista, t.value ->> 'k');
                SELECT coalesce(jsonb_object_agg(s.k, s.q), '{}'::jsonb)
                  INTO v_g
                  FROM (SELECT ce.key AS k, sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END) AS q
                          FROM jsonb_array_elements(v_t1ext) AS t,
                               LATERAL jsonb_each(CASE WHEN jsonb_typeof(t.value -> 'g') = 'object' THEN t.value -> 'g' ELSE '{}'::jsonb END) AS ce
                         WHERE jsonb_exists(v_lista, t.value ->> 'k')
                         GROUP BY ce.key) s;
              ELSE
                v_g := coalesce(pv -> 'g', '{}'::jsonb);
                v_t := coalesce((pv ->> 't')::integer, 0);
              END IF;
              v_dv := v_dv || jsonb_build_object('vt', cv -> 'vt', 'cor_id', cv -> 'cor_id', 'ap', cv -> 'ap', 'ordem', n, 'mult', cv -> 'mult', 'g', v_g, 't', v_t,
                                                 'dist', '{}'::jsonb, 'atende', v_atende, 'oculta', false,
                                                 'sp', NULL::jsonb, 'se', NULL::jsonb, 'tp', NULL::jsonb, 'te', NULL::jsonb);
            END LOOP;
          END IF;

          -- o que SO o plano tem e fica: oculta, planejada (sem variante real), 0 pc ("nao usada"); a de artigo que saiu do bloco cai
          v_ord := ncv;
          FOR k IN 1..npv LOOP
            CONTINUE WHEN v_pu[k];
            pv := v_pvs -> (k - 1);
            v_zero := coalesce((pv ->> 't')::integer, 0) = 0
                      AND NOT EXISTS (SELECT 1 FROM jsonb_each(CASE WHEN jsonb_typeof(pv -> 'g') = 'object' THEN pv -> 'g' ELSE '{}'::jsonb END) AS ce
                                       WHERE CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END > 0);
            CONTINUE WHEN NOT (coalesce((pv ->> 'oculta')::boolean, false) OR (pv ->> 'vt') IS NULL OR v_zero);
            IF (pv ->> 'vt') IS NOT NULL THEN
              SELECT EXISTS (SELECT 1 FROM public.variantes_tecido x
                              WHERE x.id = (pv ->> 'vt')::uuid AND x.artigo_id IS NOT NULL
                                AND x.artigo_id::text <> coalesce(b ->> 'artigo_id', '')
                                AND x.artigo_id::text NOT IN (SELECT e.value ->> 'art' FROM jsonb_array_elements(v_cvs) AS e WHERE (e.value ->> 'art') IS NOT NULL))
                INTO v_fora;
              CONTINUE WHEN v_fora;
            END IF;
            v_ord := v_ord + 1;
            v_cor := jsonb_build_object('cor_id', pv -> 'cor_id', 'ap', pv -> 'ap');
            IF (pv ->> 'vt') IS NOT NULL THEN
              -- a cor real da variante (o plano antigo pode ter guardado cor_id NULL; e dela que o atendimento por cor base le)
              SELECT jsonb_build_object('cor_id', x.cor_id, 'ap', x.cor_apelido_id) INTO v_cor FROM public.variantes_tecido x WHERE x.id = (pv ->> 'vt')::uuid;
            END IF;
            v_dv := v_dv || jsonb_build_object('vt', pv -> 'vt', 'cor_id', v_cor -> 'cor_id', 'ap', v_cor -> 'ap', 'ordem', v_ord, 'mult', pv -> 'mult', 'g', pv -> 'g', 't', pv -> 't',
                                               'dist', CASE WHEN v_is_t1 THEN pv -> 'dist' ELSE '{}'::jsonb END, 'atende', pv -> 'atende', 'oculta', pv -> 'oculta',
                                               'sp', pv -> 'sp', 'se', pv -> 'se', 'tp', pv -> 'tp', 'te', pv -> 'te');
          END LOOP;

          -- consumo: o do card (CAD > 0, senao BOM); 0 = o consumo que o plano ja tinha para o mesmo artigo
          v_cons := (b ->> 'consumo')::numeric;
          IF coalesce(v_cons, 0) = 0 AND pm IS NOT NULL AND coalesce((pm ->> 'consumo')::numeric, 0) > 0 AND (pm ->> 'artigo_id') IS NOT NULL THEN
            v_cons := (pm ->> 'consumo')::numeric;
          END IF;
          v_des_m[i] := jsonb_build_object('tipo', b ->> 'tipo', 'numero', (b ->> 'numero')::integer, 'artigo_id', b -> 'artigo_id', 'consumo', coalesce(v_cons, 0),
                                           'loss', (b ->> 'loss')::numeric, 'vars', v_dv);
          IF v_is_t1 THEN
            -- as cores do T1 para o atendimento (ruling 27): as do card (na ordem) e as "nao usadas" REAIS do plano (depois); a cor so PLANEJADA (sem variante real) nao entra
            SELECT coalesce(jsonb_agg(jsonb_build_object('k', e.value ->> 'vt',
                                                         'cor_id', e.value -> 'cor_id', 'cor_apelido_id', e.value -> 'ap', 't', e.value -> 't', 'g', e.value -> 'g') ORDER BY e.n), '[]'::jsonb)
              INTO v_t1ext
              FROM jsonb_array_elements(v_dv) WITH ORDINALITY AS e(value, n)
             WHERE (e.value ->> 'vt') IS NOT NULL;
          END IF;
        END LOOP;
      END LOOP;

      -- (4) o desejado inteiro: blocos do card (ordem 0..n-1), depois os rascunhos do plano (material SEM artigo e sem bloco no card; renumerado se o numero colidir)
      v_des := '[]'::jsonb;
      FOR i IN 1..v_nb LOOP
        v_des := v_des || (v_des_m[i] || jsonb_build_object('ordem', i - 1));
      END LOOP;
      FOR j IN 1..v_npm LOOP
        CONTINUE WHEN v_pm_usado[j];
        pm := v_cur -> (j - 1);
        CONTINUE WHEN (pm ->> 'artigo_id') IS NOT NULL;
        v_numero := (pm ->> 'numero')::integer;
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_des) AS e WHERE e.value ->> 'tipo' = pm ->> 'tipo' AND (e.value ->> 'numero')::integer = v_numero) THEN
          SELECT max((e.value ->> 'numero')::integer) + 1 INTO v_numero FROM jsonb_array_elements(v_des) AS e WHERE e.value ->> 'tipo' = pm ->> 'tipo';
        END IF;
        v_des := v_des || jsonb_build_object('tipo', pm ->> 'tipo', 'numero', v_numero, 'artigo_id', NULL::jsonb, 'consumo', pm -> 'consumo', 'loss', pm -> 'loss',
                                             'ordem', jsonb_array_length(v_des), 'vars', pm -> 'vars');
      END LOOP;

      -- (5) so escreve se difere (material/cor ou proporcao). Sem mudanca: sai (sem trava, sem bump). Com mudanca e a `colecoes` ainda sem trava: trava (a MESMA linha e o MESMO modo do
      -- Salvar do Plan. Tecido, `FOR UPDATE`) e recalcula; com a trava, o bump do plano (1 por plano) vem ANTES da escrita (colecoes -> plan_tecido -> vaga).
      v_prop_dif := coalesce(v_sl_prop, '{}'::jsonb) IS DISTINCT FROM v_prop;
      v_mudou := v_des IS DISTINCT FROM v_cur_cmp;
      IF NOT (v_mudou OR v_prop_dif) THEN
        EXIT;
      END IF;
      IF NOT (sl.plan_id = ANY (v_travados)) THEN
        PERFORM 1 FROM public.colecoes c WHERE c.id = sl.colecao_id FOR UPDATE;
        v_travados := v_travados || sl.plan_id;
        CONTINUE;
      END IF;
      IF NOT (sl.plan_id = ANY (v_bumped)) THEN
        UPDATE public.plan_tecido SET updated_at = now() WHERE id = sl.plan_id;
        v_bumped := v_bumped || sl.plan_id;
      END IF;
      IF v_prop_dif THEN
        UPDATE public.plan_tecido_slots SET proporcoes = v_prop WHERE id = sl.slot_id;
      END IF;
      IF v_mudou THEN
        DELETE FROM public.plan_tecido_materiais WHERE slot_id = sl.slot_id AND tipo = ANY (v_tipos_derivados);
        FOR i IN 0..jsonb_array_length(v_des) - 1 LOOP
          b := v_des -> i;
          INSERT INTO public.plan_tecido_materiais (tenant_id, slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem)
          VALUES (v_tenant, sl.slot_id, nullif(b ->> 'artigo_id', '')::uuid, b ->> 'tipo', (b ->> 'numero')::integer, coalesce((b ->> 'consumo')::numeric, 0),
                  coalesce((b ->> 'loss')::numeric, 0), (b ->> 'ordem')::integer)
          RETURNING id INTO v_mid;
          INSERT INTO public.plan_tecido_variantes (tenant_id, material_id, variante_tecido_id, cor_id, cor_apelido_id, ordem, multiplicador, grades, grade_total, distribuicao, atende, oculta,
                                                    sobra_confirmada_por, sobra_confirmada_em, grade_total_por, grade_total_em)
          SELECT v_tenant, v_mid, nullif(e.value ->> 'vt', '')::uuid, nullif(e.value ->> 'cor_id', '')::uuid, nullif(e.value ->> 'ap', '')::uuid, (e.value ->> 'ordem')::integer,
                 coalesce((e.value ->> 'mult')::numeric, 1), coalesce(e.value -> 'g', '{}'::jsonb), coalesce((e.value ->> 't')::integer, 0),
                 CASE WHEN jsonb_typeof(e.value -> 'dist') = 'object' THEN e.value -> 'dist' ELSE '{}'::jsonb END,
                 CASE WHEN jsonb_typeof(e.value -> 'atende') = 'array' THEN e.value -> 'atende' END, coalesce((e.value ->> 'oculta')::boolean, false),
                 nullif(e.value ->> 'sp', '')::uuid, nullif(e.value ->> 'se', '')::timestamptz, nullif(e.value ->> 'tp', '')::uuid, nullif(e.value ->> 'te', '')::timestamptz
            FROM jsonb_array_elements(b -> 'vars') AS e;
        END LOOP;
      END IF;
      -- os avisos so valem para o que foi de fato escrito (1 por cor, mesmo com o card em 2 vagas)
      FOR i IN 0..jsonb_array_length(v_av) - 1 LOOP
        IF NOT jsonb_contains(v_avisos, jsonb_build_array(v_av -> i)) THEN
          v_avisos := v_avisos || (v_av -> i);
        END IF;
      END LOOP;
      EXIT;
    END LOOP;
  END LOOP;
  RETURN v_avisos;
END
$function$;

CREATE OR REPLACE FUNCTION public._plan_tecido_arvore_core(_colecao_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when p.id is null then null else jsonb_build_object(
    'plan_id', p.id, 'colecao_id', p.colecao_id,
    'subcolecoes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'subcolecao_id', s.subcolecao_id, 'ordem', s.ordem,
        'categorias_tecido', coalesce((select jsonb_agg(sc.categoria_id order by sc.ordem, sc.created_at)
          from plan_tecido_subcolecao_categorias sc where sc.subcolecao_id = s.id), '[]'::jsonb),
        'linhas', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', l.id, 'linha_id', l.linha_id, 'categoria_id', l.categoria_id, 'ordem', l.ordem,
            'slots', coalesce((
              select jsonb_agg(jsonb_build_object(
                'id', sl.id, 'modelo_id', sl.modelo_id, 'ref', m.ref, 'nome', coalesce(m.nome, sl.nome),
                'thumb_path', coalesce((m.fotos_modelo)[1], m.desenho_tecnico_url, m.croqui_url),
                'categoria_id', sl.categoria_id, 'categoria_tecido_id', sl.categoria_tecido_id, 'mix_id', case when sl.modelo_id is not null then m.mix_id else sl.mix_id end,
                'tamanho_tipo', case when sl.modelo_id is not null then m.tamanho_tipo else sl.tamanho_tipo end,  -- [tamanho-em v1]
                'status', case when sl.modelo_id is not null then null else sl.status end,  -- [F2 C] com card: deriva do modelo (front); sem card: da vaga
                'linha_id', case when sl.modelo_id is not null and m.id is not null then m.linha_id else l.linha_id end,  -- [F2 linha-persist] card real: modelos.linha_id; vaga: a lane
                'usar_estoque', sl.usar_estoque,
                'proporcoes', coalesce(sl.proporcoes, m.proporcoes),
                'custo_simulado', sl.custo_simulado,
                'custo_terceirizados_previsto', sl.custo_terceirizados_previsto,
                'custos_adicionais', sl.custos_adicionais, 'preco_venda', sl.preco_venda,
                'referencia_paths', to_jsonb(coalesce(sl.referencia_paths,'{}'::text[])),
                'materiais', coalesce((
                  select jsonb_agg(jsonb_build_object(
                    'id', mt.id, 'artigo_id', mt.artigo_id, 'artigo_nome', a.nome,
                    'unidade_medida', a.unidade_medida, 'rendimento', a.rendimento,
                    'preco_por_metro', a.preco_por_metro,
                    'tipo', mt.tipo, 'numero', mt.numero, 'consumo', mt.consumo,
                    'loss_percent', mt.loss_percent, 'ordem', mt.ordem,
                    'variantes', coalesce((
                      select jsonb_agg(jsonb_build_object(
                        'id', vv.id, 'variante_tecido_id', vv.variante_tecido_id,
                        'variante_artigo_id', vt.artigo_id,
                        'cor_id', vv.cor_id, 'cor_apelido_id', vv.cor_apelido_id,
                        'label', concat_ws(' - ', coalesce(cor.nome, pcor.nome), coalesce(ap.nome, pap.nome)),
                        'cor_nome', coalesce(cor.nome, pcor.nome),
                        'ordem', vv.ordem, 'multiplicador', vv.multiplicador,
                        'grades', vv.grades, 'grade_total', vv.grade_total,
                        'sobra_confirmada_por', vv.sobra_confirmada_por, 'sobra_confirmada_em', vv.sobra_confirmada_em,
                        'grade_total_por', vv.grade_total_por, 'grade_total_em', vv.grade_total_em,
                        'oculta', vv.oculta,
                        'distribuicao', vv.distribuicao, 'atende', vv.atende) order by vv.ordem)
                      from plan_tecido_variantes vv
                      left join variantes_tecido vt on vt.id = vv.variante_tecido_id
                      left join cores cor on cor.id = vt.cor_id
                      left join cores_apelido ap on ap.id = vt.cor_apelido_id
                      left join cores pcor on pcor.id = vv.cor_id
                      left join cores_apelido pap on pap.id = vv.cor_apelido_id
                      where vv.material_id = mt.id), '[]'::jsonb)) order by mt.ordem)
                  from plan_tecido_materiais mt
                  left join artigos a on a.id = mt.artigo_id
                  where mt.slot_id = sl.id), '[]'::jsonb)) order by sl.slot_index)
              from plan_tecido_slots sl
              left join modelos m on m.id = sl.modelo_id and m.tenant_id = p.tenant_id  -- [seg s3c] B3: so modelo da loja do plano
              where sl.linha_ref_id = l.id), '[]'::jsonb)) order by l.ordem)
          from plan_tecido_linhas l where l.sub_id = s.id), '[]'::jsonb)) order by s.ordem)
      from plan_tecido_subcolecoes s where s.plan_id = p.id), '[]'::jsonb)
  ) end
  from (select id, colecao_id, tenant_id from plan_tecido where colecao_id = _colecao_id) p;
$function$;

CREATE OR REPLACE FUNCTION public._plan_tecido_criar_card_core(_tenant uuid, _colecao_id uuid, _slot jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_mid uuid; v_mes uuid; v_ano uuid; v_sub text;
  v_tt text;  -- [tamanho-em v1]
  v_prop jsonb;  -- [E1 T4] a proporcao da vaga
  v_slot_id uuid;  -- [E1 delta da sobra] a vaga (da loja), de onde o card herda a marca da sobra
  v_slot_modelo uuid;  -- [E1 revisao final] o card que a vaga JA tem (se tem)
  v_col_tenant uuid;  -- [E1 revisao final, N1] a loja da colecao lida JA com a trava (FOR KEY SHARE)
begin
  -- [E1 revisao final, N1] a 1a trava e a da COLECAO (FOR KEY SHARE: o mesmo modo que a FK de `modelos.colecao_id` pegaria no INSERT), ANTES da vaga - a ordem do Salvar do Plan. Tecido (colecoes -> vagas); sem isto o Criar card
  -- (vaga -> colecoes) e o Salvar (colecoes -> vagas) da mesma colecao davam deadlock (40P01). O Salvar segura `colecoes FOR UPDATE`: o Criar espera ANTES de segurar qualquer coisa.
  select tenant_id into v_col_tenant from colecoes where id = _colecao_id for key share;
  if v_col_tenant is distinct from _tenant then
    raise exception 'Coleção de outra loja.' using errcode = '42501';
  end if;
  -- [E1 revisao final, 16/dez] a vaga que ja tem card nao cria outro (2 abas / clique duplo): trava a linha da vaga (FOR UPDATE) antes de escrever qualquer coisa; a 2a chamada espera a 1a e ve o `modelo_id` preenchido.
  if nullif(_slot->>'slot_id','') is not null then
    select sl.modelo_id into v_slot_modelo from plan_tecido_slots sl where sl.id = (_slot->>'slot_id')::uuid and sl.tenant_id = _tenant for update;
    if v_slot_modelo is not null then
      raise exception 'vaga_ja_tem_card: a vaga ja tem um card' using errcode = 'P0001';
    end if;
  end if;
  select mes_id, ano_id into v_mes, v_ano from colecoes where id = _colecao_id;
  v_sub := nullif(_slot->>'subcolecao_nome','');
  if v_sub is null and nullif(_slot->>'subcolecao_id','') is not null then
    select nome into v_sub from colecao_subcolecoes where id = (_slot->>'subcolecao_id')::uuid and tenant_id = _tenant;
  end if;

  -- [tamanho-em v1] "Tamanho em" do card = o da VAGA SALVA (P-119 A); sem vaga salva com valor, o do payload
  -- (validado); senão Letra.
  v_tt := nullif(_slot->>'tamanho_tipo', '');
  if v_tt is not null and v_tt not in ('letra', 'numero') then
    raise exception 'tamanho_tipo invalido: use letra ou numero' using errcode = 'P0001';
  end if;
  if nullif(_slot->>'slot_id','') is not null then
    v_tt := coalesce((select sl.tamanho_tipo from plan_tecido_slots sl
                       where sl.id = (_slot->>'slot_id')::uuid and sl.tenant_id = _tenant), v_tt);
  end if;

  -- [E1 T4] o card nasce com a PROPORCAO da vaga (desenho 5.3): a do payload, senao a da vaga salva; so objeto nao vazio vale (a conta unica da grade a le logo abaixo, no BOM)
  v_prop := case when jsonb_typeof(_slot->'proporcoes') = 'object' and _slot->'proporcoes' <> '{}'::jsonb then _slot->'proporcoes' end;
  if v_prop is null and nullif(_slot->>'slot_id','') is not null then
    select case when jsonb_typeof(sl.proporcoes) = 'object' and sl.proporcoes <> '{}'::jsonb then sl.proporcoes end into v_prop
      from plan_tecido_slots sl where sl.id = (_slot->>'slot_id')::uuid and sl.tenant_id = _tenant;
  end if;

  insert into modelos (tenant_id, nome, colecao_id, subcolecao, linha_id, categoria_principal_id,
                       mes_id, ano_id, preco_venda, custo_terceirizados_previsto, custo_simulado,
                       origem, status_planejamento, mix_id, tamanho_tipo, proporcoes)
  values (_tenant,
          coalesce(nullif(_slot->>'nome',''), nullif(_slot->>'ref',''), 'Novo modelo (Plan. Tecido)'),
          _colecao_id, v_sub,
          nullif(_slot->>'linha_id','')::uuid, nullif(_slot->>'categoria_id','')::uuid,
          v_mes, v_ano,
          nullif(_slot->>'preco_venda','')::numeric,
          coalesce(nullif(_slot->>'custo_terceirizados_previsto','')::numeric, 0),
          coalesce(_slot->'custo_simulado', '{}'::jsonb),
          'interno', 'em_planejamento',
          nullif(_slot->>'mix_id','')::uuid,   -- herda o mix reservado pela vaga (decisão 9)
          coalesce(v_tt, 'letra'),  -- [tamanho-em v1]
          coalesce(v_prop, '{}'::jsonb))  -- [E1 T4]
  returning id into v_mid;

  -- [E1 delta da sobra, 16/dez, 13.2] o card leva a marca da VAGA (S1): a funcao unica recebe a proporcao e a vaga (da MESMA loja), entao a linha do Tecido 1 ganha `confirma_sobra` do payload e `copia_de` da variante da
  -- vaga (so vale se a vaga tem a sobra confirmada para o mesmo total); sem vaga ou sem marca = sem sobra (maior resto). A vaga ainda nao esta ligada ao card: os vinculos de OC da vaga seguem para o proximo Salvar.
  if nullif(_slot->>'slot_id','') is not null then
    select sl.id into v_slot_id from plan_tecido_slots sl where sl.id = (_slot->>'slot_id')::uuid and sl.tenant_id = _tenant;
  end if;
  perform public._e1_card_gravar_do_plano(v_mid, _slot->'materiais', v_prop, true, v_slot_id);

  -- [urg R2] insumos padrao da loja (P-306 B): o card interno novo nasce com a lista da Config da Loja na secao Insumos
  -- (re-validada; nunca derruba a criacao - ver _insumos_padrao_aplicar).
  perform public._insumos_padrao_aplicar(v_mid);

  -- [G4] migra referências do slot (se houver) para o modelo recém-criado.
  update modelos set fotos_referencia = fotos_referencia || (
    select coalesce(array_agg(t.x),'{}') from jsonb_array_elements_text(coalesce(_slot->'referencia_paths','[]'::jsonb)) t(x)
  ) where id = v_mid and jsonb_array_length(coalesce(_slot->'referencia_paths','[]'::jsonb)) > 0;

  -- vincula o slot do plano ao modelo criado (persistente; some o botão "Criar card")
  if nullif(_slot->>'slot_id','') is not null then
    update plan_tecido_slots set modelo_id = v_mid, tamanho_tipo = null  -- [tamanho-em v1] com card, a vaga fica NULL
    where id = (_slot->>'slot_id')::uuid and tenant_id = _tenant;
    -- [E1 T4] a vaga agora tem o card: a copia do plano passa a ser a DERIVADA dele (a derivacao do BOM, la em cima, rodou antes de a vaga ser ligada e nao achou vaga)
    perform public._e1_plano_derivar(v_mid);
  end if;

  return v_mid;
end $function$;

CREATE OR REPLACE FUNCTION public._replicar_cards_plan_tecido_core(_tenant uuid, _destino_colecao_id uuid, _destino_subcolecao_id uuid, _modelo_ids uuid[], _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_sub_nome text; v_col_nome text; v_mes uuid; v_ano uuid;
  v_plan uuid; v_sub_pt uuid; v_rev int;
  v_root uuid; v_versao int; v_novo uuid; v_slot uuid; v_slot_idx int; v_ln uuid;
  o record; mt_old record; v_novo_mt uuid; v_out jsonb := '[]'::jsonb;
begin
  -- (0) Guardas de tenant/destino.
  if _tenant is null or _tenant = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Loja inválida.' using errcode = '42501';
  end if;
  if (select tenant_id from colecoes where id = _destino_colecao_id) is distinct from _tenant then
    raise exception 'Coleção de destino de outra loja.' using errcode = '42501';
  end if;
  if _destino_subcolecao_id is not null then
    select nome into v_sub_nome from colecao_subcolecoes
      where id = _destino_subcolecao_id and colecao_id = _destino_colecao_id and tenant_id = _tenant;
    if v_sub_nome is null then
      raise exception 'Subcoleção de destino inválida.' using errcode = '42501';
    end if;
  end if;
  -- nome da coleção destino p/ a coluna TEXTO `modelos.colecao` (o card lê isso) + mes/ano.
  select nome, mes_id, ano_id into v_col_nome, v_mes, v_ano from colecoes where id = _destino_colecao_id;

  if exists (select 1 from modelos where id = any(_modelo_ids) and tenant_id = _tenant and origem = 'revenda') then
    raise exception 'Replicar cards de revenda ainda não é suportado.' using errcode = 'P0001';
  end if;

  -- (1) [E1 T3 ruling 29] Trava da coleção DESTINO SEMPRE, ANTES de tocar plan_tecido (mesma ordem do Salvar do Plan. Tecido e da derivação: colecoes -> plan_tecido;
  -- o gatilho trg_colab_bump faz UPDATE colecoes depois de cada escrita em plan_tecido, então travar só depois = ordem inversa = deadlock). Só a COMPARAÇÃO do rev
  -- (trava otimista) continua condicional: o front só conhece o rev quando destino == coleção aberta.
  select plan_rev into v_rev from colecoes where id = _destino_colecao_id for update;
  if _rev_base is not null and coalesce(v_rev, 0) is distinct from _rev_base then
    raise exception 'conflito_versao: o registro foi salvo por outra pessoa' using errcode = 'P0409';
  end if;

  -- (2) Garante plan_tecido + subcoleção-do-plano no DESTINO.
  insert into plan_tecido (colecao_id) values (_destino_colecao_id)
    on conflict (colecao_id) do update set updated_at = now()
    returning id into v_plan;

  if _destino_subcolecao_id is not null then
    insert into plan_tecido_subcolecoes (plan_id, subcolecao_id, ordem)
    values (v_plan, _destino_subcolecao_id,
            coalesce((select ordem from colecao_subcolecoes where id = _destino_subcolecao_id), 0))
    on conflict (plan_id, subcolecao_id) do update set ordem = excluded.ordem
    returning id into v_sub_pt;
  else
    select id into v_sub_pt from plan_tecido_subcolecoes
      where plan_id = v_plan and subcolecao_id is null limit 1;
    if v_sub_pt is null then
      insert into plan_tecido_subcolecoes (plan_id, subcolecao_id, ordem)
      values (v_plan, null, 0) returning id into v_sub_pt;
    end if;
  end if;

  -- (3) Por modelo origem.
  for o in select * from modelos where id = any(_modelo_ids) and tenant_id = _tenant for update loop
    v_root := coalesce(o.modelo_base_id, o.id);
    select coalesce(max(versao), 1) + 1 into v_versao
      from modelos where (id = v_root or modelo_base_id = v_root) and tenant_id = _tenant;

    -- Modelo novo: escalares + colecao TEXTO (v3) + custos stored (v3) + semana herdada.
    -- REF do original MANTIDA (copia ref/ref_auto — regra do dono; o card nasce
    -- ordem_criacao_enviada=false, então fn_modelo_ref_auto não sobrescreve).
    -- [preco-versao v1] P-150 A/P-155 B: título e preço anterior nascem AUTOMÁTICOS (herdam da maior versão existente)
    insert into modelos (
      tenant_id, nome, colecao, colecao_id, subcolecao, mes_id, ano_id,
      linha_id, categoria_principal_id, categoria_secundaria_id, subcategoria1_id, subcategoria2_id,
      estilista_id, modelista_id, piloteiro1_id, piloteiro2_id, piloteiro3_id,
      preco_venda, preco_atacado, markup_editado, proporcoes, custos_adicionais, custo_simulado,
      custo_terceirizados_previsto, custo_peca_previsto, custo_tecido_total, custo_forro_total,
      custo_entretela_total, custo_aviamento_total,
      observacoes_tecnicas, observacoes_gerais, observacoes_mao_obra,
      fotos_modelo, fotos_referencia, croqui_url, desenho_tecnico_url, tecidos_planejados,
      origem, status_planejamento, ordem_criacao_enviada, lancado, data_lancamento, semana,
      versao, modelo_base_id, mix_id, ref, ref_auto, descricao_produto, peso_kg, comprimento_cm, largura_cm, altura_cm, titulo_pagina, ncm, preco_anterior, tamanho_tipo
    ) values (
      _tenant, o.nome, v_col_nome, _destino_colecao_id, v_sub_nome, v_mes, v_ano,
      o.linha_id, o.categoria_principal_id, o.categoria_secundaria_id, o.subcategoria1_id, o.subcategoria2_id,
      o.estilista_id, o.modelista_id, o.piloteiro1_id, o.piloteiro2_id, o.piloteiro3_id,
      o.preco_venda, o.preco_atacado, o.markup_editado, o.proporcoes, o.custos_adicionais, coalesce(o.custo_simulado, '{}'::jsonb),
      o.custo_terceirizados_previsto, o.custo_peca_previsto, o.custo_tecido_total, o.custo_forro_total,
      o.custo_entretela_total, o.custo_aviamento_total,
      o.observacoes_tecnicas, o.observacoes_gerais, o.observacoes_mao_obra,
      o.fotos_modelo, o.fotos_referencia, o.croqui_url, o.desenho_tecnico_url, o.tecidos_planejados,
      'interno', 'em_planejamento', false, false, o.data_lancamento, o.semana,
      v_versao, v_root, o.mix_id, o.ref, o.ref_auto, o.descricao_produto, o.peso_kg, o.comprimento_cm, o.largura_cm, o.altura_cm, NULL, CASE WHEN regexp_replace(o.ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$' THEN regexp_replace(o.ncm, '[^0-9]', '', 'g') END, NULL, o.tamanho_tipo
    ) returning id into v_novo;

    -- BOM PROFUNDO. Tecido/forro/entretela + variantes BLOCO-A-BLOCO (loop por bloco de origem).
    for mt_old in select * from modelo_tecidos where modelo_id = o.id order by numero, tipo, id loop
      insert into modelo_tecidos (modelo_id, artigo_id, numero, tipo, consumo, loss_percent, custo_previsto)
      values (v_novo, mt_old.artigo_id, mt_old.numero, mt_old.tipo, mt_old.consumo, mt_old.loss_percent, mt_old.custo_previsto)
      returning id into v_novo_mt;
      insert into modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem, multiplicador, complementa_variante_ids)
      select v_novo_mt, mtv.variante_tecido_id, mtv.ordem, mtv.multiplicador, mtv.complementa_variante_ids
        from modelo_tecido_variantes mtv where mtv.modelo_tecido_id = mt_old.id;
    end loop;

    -- [E1 delta da sobra, 16/dez] cada linha leva `copia_de` = a linha do original: a sobra CONFIRMADA do original (mesmo total, forma da conta nova) vai para o card novo com a marca ORIGINAL (quem/quando), sem nova auditoria.
    -- [E1 T2] a grade do card NOVO = a do original pela gravacao UNICA (so card interno; sem Programada: o card nasce sem Ordem enviada). 'pc_vale': o pc (total) manda;
    -- linha legada do original que nao fecha com os tamanhos sai COERENTE na copia (refeita pela proporcao do original). Linha sem peca nao e copiada.
    perform public._e1_grade_gravar(v_novo,
      (select coalesce(jsonb_agg(jsonb_build_object('variante_numero', g0.variante_numero, 'grade_total', g0.grade_total, 'grades', g0.grades,
                                                    'copia_de', jsonb_build_object('tabela', 'modelo_grades', 'id', g0.id))
                                 order by g0.variante_numero, g0.id), '[]'::jsonb)
         from modelo_grades g0 where g0.modelo_id = o.id),
      o.proporcoes, 'pc_vale');

    insert into modelo_aviamentos (modelo_id, aviamento_id, numero, consumo, loss_percent, custo_previsto, variante_aviamento_id)
    select v_novo, aviamento_id, numero, consumo, loss_percent, custo_previsto, variante_aviamento_id
      from modelo_aviamentos where modelo_id = o.id;

    insert into modelo_etiquetas (tenant_id, modelo_id, etiqueta_id, cor_id, numero, consumo, loss_percent, custo_previsto)
    select _tenant, v_novo, etiqueta_id, cor_id, numero, consumo, loss_percent, custo_previsto
      from modelo_etiquetas where modelo_id = o.id;

    insert into modelo_observacoes (tenant_id, modelo_id, ordem, descricao, observacao)
    select _tenant, v_novo, ordem, descricao, observacao from modelo_observacoes where modelo_id = o.id;

    insert into modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor, aprovado, motivo_reprovacao, observacoes)
    select _tenant, v_novo, categoria_terceirizado_id, valor, null, null, observacoes
      from modelo_servico_mo where modelo_id = o.id;

    -- (3b) LINHA do bucket certo: casa (linha_id, categoria_id) do modelo → slot no bucket do OTB.
    select id into v_ln from plan_tecido_linhas
      where sub_id = v_sub_pt
        and linha_id is not distinct from o.linha_id
        and categoria_id is not distinct from o.categoria_principal_id
      order by ordem limit 1;
    if v_ln is null then
      insert into plan_tecido_linhas (sub_id, linha_id, categoria_id, ordem)
      values (v_sub_pt, o.linha_id, o.categoria_principal_id,
              coalesce((select max(ordem) + 1 from plan_tecido_linhas where sub_id = v_sub_pt), 0))
      returning id into v_ln;
    end if;

    select sl.id into v_slot
      from plan_tecido_slots sl
      where sl.linha_ref_id = v_ln and sl.modelo_id is null
      order by sl.slot_index
      limit 1 for update skip locked;

    if v_slot is not null then
      -- [tamanho-em v1] vaga livre reaproveitada: com card ela fica NULL (o valor mora no modelo, copiado da origem).
      update plan_tecido_slots set modelo_id = v_novo, tamanho_tipo = null where id = v_slot;
    else
      select coalesce(max(slot_index), -1) + 1 into v_slot_idx
        from plan_tecido_slots where linha_ref_id = v_ln;
      insert into plan_tecido_slots (linha_ref_id, modelo_id, slot_index, nome, preco_venda,
                                     categoria_id, custos_adicionais, custo_simulado)
      values (v_ln, v_novo, v_slot_idx, o.nome, o.preco_venda,
              o.categoria_principal_id, o.custos_adicionais, coalesce(o.custo_simulado, '{}'::jsonb))
      returning id into v_slot;
    end if;

    -- (3c) Copia materiais/variantes/proporcoes/categoria_tecido do slot ORIGEM (se houver) → destino.
    delete from plan_tecido_materiais where slot_id = v_slot;
    with src as (
      select ps.id as slot_id from plan_tecido_slots ps
        where ps.modelo_id = o.id and ps.tenant_id = _tenant limit 1
    ), mats as (
      insert into plan_tecido_materiais (slot_id, artigo_id, tipo, numero, consumo, loss_percent, ordem)
      select v_slot, pm.artigo_id, pm.tipo, pm.numero, pm.consumo, pm.loss_percent, pm.ordem
        from plan_tecido_materiais pm join src on pm.slot_id = src.slot_id
      returning id, tipo, numero
    )
    insert into plan_tecido_variantes (material_id, variante_tecido_id, ordem, multiplicador, grades, grade_total, cor_id, cor_apelido_id,
                                       sobra_confirmada_por, sobra_confirmada_em, grade_total_por, grade_total_em)
    select m.id, pv.variante_tecido_id, pv.ordem, pv.multiplicador, pv.grades, pv.grade_total, pv.cor_id, pv.cor_apelido_id,
           pv.sobra_confirmada_por, pv.sobra_confirmada_em, pv.grade_total_por, pv.grade_total_em
      from plan_tecido_variantes pv
      join plan_tecido_materiais pm_old on pm_old.id = pv.material_id
      join src on pm_old.slot_id = src.slot_id
      join mats m on m.tipo = pm_old.tipo and m.numero = pm_old.numero;
    update plan_tecido_slots dst set
      proporcoes = coalesce((select proporcoes from plan_tecido_slots where modelo_id = o.id and tenant_id = _tenant limit 1), dst.proporcoes),
      categoria_tecido_id = coalesce((select categoria_tecido_id from plan_tecido_slots where modelo_id = o.id and tenant_id = _tenant limit 1), dst.categoria_tecido_id)
    where dst.id = v_slot;

    v_out := v_out || jsonb_build_object('origem_modelo_id', o.id, 'novo_modelo_id', v_novo, 'slot_id', v_slot);
  end loop;

  return v_out;
end $function$;

CREATE OR REPLACE FUNCTION public._e1_correcao_card(_modelo uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c_off constant integer := 1000000;
  v_origem text;
  v_oc boolean;
  v_mt uuid;
  v_cad uuid;
  v_corte boolean := false;
  v_ct1 uuid;
  v_eh_prog boolean := false;
  v_prog_rest integer := 0;
  v_prog_grav integer := 0;
  v_saem integer := 0;
  v_orf_casadas integer := 0;
  v_orf_saem jsonb := '[]'::jsonb;
  v_cad_alinhado boolean := false;
  v_cad_linhas integer := 0;
  v_snap jsonb;
  v_vt uuid;
  v_dest integer;
  v_cmap jsonb := '{}'::jsonb;
  v_dif boolean := false;
  v_buraco boolean := false;
  v_linhas jsonb;
  r record;
BEGIN
  -- E1 T5, desenho 6: a correcao de UM card (so card INTERNO; quem decide "elegivel", confere o "antes" aprovado e faz o backup e o _e1_correcao_rodar). Idempotente: num card limpo nao muda nada.
  -- Ordem (cada passo reusa a funcao da frente; nada de conta propria): (1) Programada: card com Ordem enviada, com grade e SEM Programada em linha nenhuma - a das linhas com foto (por COR,
  -- _e1_correcao_prog_foto) e restaurada AGORA, antes de qualquer renumeracao (a linha segue a cor); (2) linha de grade sem cor no Tecido 1 (orfa): casada pela cor da foto mais recente do BOM,
  -- senao SAI e e relatada; (3) cor do Tecido 1 SEM linha de grade com total > 0 (G2, ZERO e SEM_PECAS: a linha de total <= 0 OU nenhuma linha; D3 + D4, sem excecao) SAI do card (cor do Tecido 1, linha da grade, vinculos de OC dela; a ligacao do forro
  -- que a atendia fica como esta, como no "0 = x" do Salvar unico: o forro que so atendia a cor vai a 0 na derivacao do plano); (4) o CAD ainda NAO enviado ao corte e realinhado ao BOM POR COR (cor que nao esta no BOM sai
  -- com a linha de grade dela, cor do BOM que falta entra com zeros, o numero do CAD vira o do BOM, com a grade do CAD) - o que o Salvar do CAD faria, sem o _poda_variantes_cad (que apaga a grade do CARD
  -- pelos numeros do CAD); (5) _e1_t1_compactar renumera o Tecido 1 em 1..n (grade, vinculos de OC e CAD acompanham a cor); (6) UMA chamada de _e1_grade_gravar com TODAS as linhas: `refazer` so em G1 e
  -- G3 (pc vale, tamanhos pelo MAIOR RESTO - _e1_destrinchar_mr, opcao A do dono, 16/dez: sem sobra -, proporcao ATUAL do card, em modo TAMANHOS); a linha boa e a sobra ja CONFIRMADA nunca sao refeitas; (7) cad_grades do CAD nao cortado (que ja tem linhas) = copia do card (planejada; a real segue quando era
  -- igual a planejada); (8) _e1_card_ligar_forros; (9) Programada: a linha com pecas ainda sem Programada ganha a grade corrigida como meta; (10) _e1_plano_derivar; (11) pos-condicoes (P0001 e nada fica).
  -- Trava o card (chave advisory + modelos FOR UPDATE, as MESMAS da frente) e o CAD (FOR NO KEY UPDATE). Devolve o resumo do que fez.
  SELECT m.origem, coalesce(m.ordem_criacao_enviada, false) INTO v_origem, v_oc FROM public.modelos m WHERE m.id = _modelo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'correcao_modelo_inexistente' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(v_origem, 'interno') <> 'interno' THEN
    RAISE EXCEPTION 'correcao_so_interno' USING ERRCODE = 'P0001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo::text));
  PERFORM 1 FROM public.modelos m WHERE m.id = _modelo FOR UPDATE;
  SELECT mt.id INTO v_mt FROM public.modelo_tecidos mt WHERE mt.modelo_id = _modelo AND mt.tipo = 'tecido' AND mt.numero = 1 ORDER BY mt.created_at, mt.id LIMIT 1;

  -- (1) Programada das linhas com foto (por cor), antes de qualquer renumeracao
  IF v_oc
     AND EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo AND coalesce(g.grade_total, 0) > 0)
     AND NOT EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo AND g.grades_programada IS NOT NULL AND g.grades_programada <> '{}'::jsonb) THEN
    v_eh_prog := true;
    FOR r IN SELECT p.grade_id, p.prog FROM public._e1_correcao_prog_foto(_modelo) p JOIN public.modelo_grades g ON g.id = p.grade_id WHERE coalesce(g.grade_total, 0) > 0 LOOP
      UPDATE public.modelo_grades SET grades_programada = r.prog WHERE id = r.grade_id AND grades_programada IS DISTINCT FROM r.prog;
      v_prog_rest := v_prog_rest + 1;
    END LOOP;
  END IF;

  -- (2) linha de grade sem cor no Tecido 1 (so quando o Tecido 1 tem cor): casada pela cor da foto mais recente do BOM, senao sai
  IF v_mt IS NOT NULL AND EXISTS (SELECT 1 FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt) THEN
    SELECT s.payload INTO v_snap FROM public.modelo_bom_snapshots s WHERE s.modelo_id = _modelo ORDER BY s.created_at DESC, s.id LIMIT 1;
    FOR r IN
      SELECT g.id, g.variante_numero AS n FROM public.modelo_grades g
       WHERE g.modelo_id = _modelo AND NOT EXISTS (SELECT 1 FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt AND mv.ordem = g.variante_numero)
       ORDER BY g.variante_numero, g.created_at, g.id
    LOOP
      v_vt := NULL;
      v_dest := NULL;
      IF v_snap IS NOT NULL THEN
        SELECT (v ->> 'variante_tecido_id')::uuid INTO v_vt
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_snap -> 'modelo_tecidos') = 'array' THEN v_snap -> 'modelo_tecidos' ELSE '[]'::jsonb END) AS tt(t),
               jsonb_array_elements(CASE WHEN jsonb_typeof(tt.t -> 'variantes') = 'array' THEN tt.t -> 'variantes' ELSE '[]'::jsonb END) AS v
         WHERE tt.t ->> 'tipo' = 'tecido' AND tt.t ->> 'numero' = '1' AND v ->> 'ordem' = r.n::text
         LIMIT 1;
      END IF;
      IF v_vt IS NOT NULL THEN
        SELECT mv.ordem INTO v_dest FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt AND mv.variante_tecido_id = v_vt ORDER BY mv.ordem, mv.id LIMIT 1;
      END IF;
      IF v_dest IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.modelo_grades g2 WHERE g2.modelo_id = _modelo AND g2.variante_numero = v_dest) THEN
        UPDATE public.modelo_grades SET variante_numero = v_dest WHERE id = r.id;
        v_orf_casadas := v_orf_casadas + 1;
      ELSE
        DELETE FROM public.modelo_grades WHERE id = r.id;
        v_orf_saem := v_orf_saem || to_jsonb(r.n);
      END IF;
    END LOOP;
  END IF;

  -- (3) a cor do Tecido 1 SEM linha de grade com total > 0 sai do card (D3 + D4; Ruling 40): linha de total <= 0 (G2/ZERO) E cor sem linha nenhuma (SEM_PECAS)
  IF v_mt IS NOT NULL THEN
    FOR r IN
      SELECT DISTINCT mv.id AS mtv_id, mv.ordem
        FROM public.modelo_tecido_variantes mv
       WHERE mv.modelo_tecido_id = v_mt
         AND NOT EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo AND g.variante_numero = mv.ordem AND coalesce(g.grade_total, 0) > 0)
       ORDER BY mv.ordem, mv.id
    LOOP
      DELETE FROM public.modelo_tecido_variantes WHERE id = r.mtv_id;
      DELETE FROM public.modelo_grades WHERE modelo_id = _modelo AND variante_numero = r.ordem;
      DELETE FROM public.modelo_tecido_oc_links WHERE modelo_id = _modelo AND tipo = 'tecido' AND numero = 1 AND ordem = r.ordem;
      v_saem := v_saem + 1;
    END LOOP;
  END IF;

  -- (4) o CAD ainda nao enviado ao corte acompanha o BOM por cor
  SELECT c.id, coalesce(c.enviado_corte, false) INTO v_cad, v_corte FROM public.cad c WHERE c.modelo_id = _modelo ORDER BY c.id LIMIT 1 FOR NO KEY UPDATE;
  IF v_mt IS NOT NULL THEN
    SELECT (min(mv.ordem) <> 1 OR max(mv.ordem) <> count(*) OR count(*) <> count(DISTINCT mv.ordem)) INTO v_buraco FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt HAVING count(*) > 0;
    v_buraco := coalesce(v_buraco, false);
  END IF;
  IF v_cad IS NOT NULL AND NOT v_corte AND v_mt IS NOT NULL THEN
    SELECT ct.id INTO v_ct1 FROM public.cad_tecidos ct WHERE ct.cad_id = v_cad AND ct.tipo = 'tecido' AND ct.numero = 1 ORDER BY ct.created_at, ct.id LIMIT 1;
    IF v_ct1 IS NOT NULL THEN
      IF EXISTS (SELECT 1 FROM public.cad_tecido_variantes cv WHERE cv.cad_tecido_id = v_ct1 GROUP BY cv.ordem HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'renumerar_bloqueado: cad_diverge' USING ERRCODE = 'P0001';
      END IF;
      v_dif := coalesce((SELECT jsonb_agg(jsonb_build_array(cv.variante_tecido_id, cv.ordem) ORDER BY cv.ordem, cv.variante_tecido_id::text) FROM public.cad_tecido_variantes cv WHERE cv.cad_tecido_id = v_ct1), '[]'::jsonb)
               IS DISTINCT FROM coalesce((SELECT jsonb_agg(jsonb_build_array(mv.variante_tecido_id, mv.ordem) ORDER BY mv.ordem, mv.variante_tecido_id::text) FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt), '[]'::jsonb);
      IF v_dif OR v_buraco THEN
        IF EXISTS (SELECT 1 FROM public.cq_variantes x WHERE x.controle_qualidade_id IN (SELECT q.id FROM public.controle_qualidade q WHERE q.cad_id = v_cad)) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: cq_variantes' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.cq_pos_variantes x WHERE x.controle_qualidade_id IN (SELECT q.id FROM public.controle_qualidade q WHERE q.cad_id = v_cad)) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: cq_pos_variantes' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.direcionamento x WHERE x.cad_id = v_cad) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: direcionamento' USING ERRCODE = 'P0001';
        END IF;
        IF EXISTS (SELECT 1 FROM public.direcionamento_lojas x WHERE x.cad_id = v_cad) THEN
          RAISE EXCEPTION 'renumerar_bloqueado: direcionamento_lojas' USING ERRCODE = 'P0001';
        END IF;
      END IF;
      IF v_dif THEN
        v_cad_alinhado := true;
        -- (a) cor do CAD que o BOM nao tem (ou sem cor, ou repetida): sai com a linha de grade do numero dela
        FOR r IN
          SELECT cv.id, cv.ordem, cv.variante_tecido_id AS vt, row_number() OVER (PARTITION BY cv.variante_tecido_id ORDER BY cv.ordem, cv.id) AS rn
            FROM public.cad_tecido_variantes cv WHERE cv.cad_tecido_id = v_ct1
        LOOP
          IF r.vt IS NULL OR r.rn > 1 OR NOT EXISTS (SELECT 1 FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt AND mv.variante_tecido_id = r.vt) THEN
            DELETE FROM public.cad_grades WHERE cad_id = v_cad AND variante_numero = r.ordem;
            DELETE FROM public.cad_tecido_variantes WHERE id = r.id;
          END IF;
        END LOOP;
        -- (b) grade do CAD de numero que nao e de cor nenhuma que fica (orfa): sai (a poda do CAD); as outras vao para o numero do BOM (2 fases: UNIQUE cad_id x variante_numero)
        DELETE FROM public.cad_grades g WHERE g.cad_id = v_cad AND NOT EXISTS (SELECT 1 FROM public.cad_tecido_variantes cv WHERE cv.cad_tecido_id = v_ct1 AND cv.ordem = g.variante_numero);
        SELECT coalesce(jsonb_object_agg(cv.ordem::text, mv.ordem), '{}'::jsonb) INTO v_cmap
          FROM public.cad_tecido_variantes cv JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = v_mt AND mv.variante_tecido_id = cv.variante_tecido_id
         WHERE cv.cad_tecido_id = v_ct1 AND cv.ordem <> mv.ordem;
        IF v_cmap <> '{}'::jsonb THEN
          UPDATE public.cad_grades g SET variante_numero = g.variante_numero + c_off WHERE g.cad_id = v_cad AND jsonb_exists(v_cmap, g.variante_numero::text);
          UPDATE public.cad_grades g SET variante_numero = (v_cmap ->> (g.variante_numero - c_off)::text)::integer WHERE g.cad_id = v_cad AND g.variante_numero >= c_off;
          UPDATE public.cad_tecido_variantes cv SET ordem = mv.ordem FROM public.modelo_tecido_variantes mv
           WHERE cv.cad_tecido_id = v_ct1 AND mv.modelo_tecido_id = v_mt AND mv.variante_tecido_id = cv.variante_tecido_id AND cv.ordem <> mv.ordem;
        END IF;
        -- (c) cor do BOM que o CAD nao tem: entra com zeros (como uma cor nova no Salvar do CAD)
        INSERT INTO public.cad_tecido_variantes (cad_tecido_id, variante_tecido_id, ordem, multiplicador, quantidade_folhas, metragem_planejada, metragem_enviada)
        SELECT v_ct1, mv.variante_tecido_id, mv.ordem, mv.multiplicador, 0, 0, 0
          FROM public.modelo_tecido_variantes mv
         WHERE mv.modelo_tecido_id = v_mt AND mv.variante_tecido_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.cad_tecido_variantes cv WHERE cv.cad_tecido_id = v_ct1 AND cv.variante_tecido_id = mv.variante_tecido_id);
      END IF;
    END IF;
  END IF;

  -- (5) o Tecido 1 vira 1..n (a grade, os vinculos de OC e o CAD acompanham a cor)
  IF v_mt IS NOT NULL THEN
    PERFORM public._e1_t1_compactar(_modelo);
  END IF;

  -- (6) a grade: UMA gravacao com TODAS as linhas. G1 (total <> soma, os dois > 0) e G3 (total > 0 sem tamanhos) vao em modo TAMANHOS pelo MAIOR RESTO (_e1_destrinchar_mr; OPCAO A do dono, 16/dez):
  -- o pc vale, a grade fecha com ele (grade_total = soma) e NADA fica pendente de confirmacao - a conta nova, que deixa sobra, NAO vale aqui. A linha boa e a sobra ja CONFIRMADA (marca valida = sobra
  -- aceita com a proporcao ATUAL do card) seguem como estao (`refazer` falso: o gravador as mantem). Proporcao/tipo = os do card; tamanhos = os da loja.
  SELECT coalesce(jsonb_agg(CASE WHEN x.tot > 0 AND (x.soma = 0 OR x.soma <> x.tot) AND NOT (x.conf IS NOT NULL AND public._e1_sobra_aceita(x.gr, x.tot, mm.prop, mm.tams, mm.tipo))
                                 THEN jsonb_build_object('variante_numero', x.variante_numero, 'grade_total', x.tot, 'grades', public._e1_destrinchar_mr(x.tot, mm.prop, mm.tams, mm.tipo))
                                 ELSE jsonb_build_object('variante_numero', x.variante_numero, 'grade_total', x.tot, 'refazer', false) END ORDER BY x.variante_numero), '[]'::jsonb)
    INTO v_linhas
    FROM (SELECT DISTINCT ON (g.variante_numero) g.variante_numero, coalesce(g.grade_total, 0) AS tot, g.grades AS gr, g.sobra_confirmada_em AS conf,
                 coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer AS soma
            FROM public.modelo_grades g WHERE g.modelo_id = _modelo ORDER BY g.variante_numero, g.created_at, g.id) x
   CROSS JOIN (SELECT coalesce(m.proporcoes, '{}'::jsonb) AS prop, m.tamanho_tipo AS tipo, public._e1_tamanhos_loja(m.tenant_id) AS tams FROM public.modelos m WHERE m.id = _modelo) mm;
  IF jsonb_array_length(v_linhas) > 0 THEN
    PERFORM public._e1_grade_gravar(_modelo, v_linhas, NULL, 'recusa');
  END IF;

  -- (7) as cad_grades do CAD nao cortado (que ja tem linhas) = copia do card; a real segue a planejada quando eram iguais.
  -- [E1 delta da sobra, 16/dez, 13.4] o CAD le os TAMANHOS: o total planejado/real e a SOMA dos tamanhos da linha (card com sobra confirmada: 74 no card, 72 no CAD), nunca o total digitado.
  IF v_cad IS NOT NULL AND NOT v_corte AND EXISTS (SELECT 1 FROM public.cad_grades cg WHERE cg.cad_id = v_cad) THEN
    DELETE FROM public.cad_grades cg WHERE cg.cad_id = v_cad AND NOT EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo AND g.variante_numero = cg.variante_numero);
    UPDATE public.cad_grades cg
       SET grades_planejadas = g.grades, grade_total_planejada = coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer,
           grades_reais = CASE WHEN cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada THEN cg.grades_reais ELSE g.grades END,
           grade_total_real = CASE WHEN cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada THEN cg.grade_total_real ELSE coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer END
      FROM public.modelo_grades g
     WHERE cg.cad_id = v_cad AND g.modelo_id = _modelo AND g.variante_numero = cg.variante_numero
       AND (cg.grades_planejadas, cg.grade_total_planejada, cg.grades_reais, cg.grade_total_real)
           IS DISTINCT FROM (g.grades, coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer,
                             CASE WHEN cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada THEN cg.grades_reais ELSE g.grades END,
                             CASE WHEN cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada THEN cg.grade_total_real ELSE coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer END);
    INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
    SELECT v_cad, g.variante_numero, g.grades, g.grades, coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer, coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer
      FROM public.modelo_grades g
     WHERE g.modelo_id = _modelo AND NOT EXISTS (SELECT 1 FROM public.cad_grades cg WHERE cg.cad_id = v_cad AND cg.variante_numero = g.variante_numero);
    GET DIAGNOSTICS v_cad_linhas = ROW_COUNT;
  END IF;

  -- (8) a ligacao do forro/Tecido 2 (so as que casam pela cor base; a sem par fica para o dono)
  PERFORM public._e1_card_ligar_forros(_modelo);

  -- (9) Programada: a linha com pecas que ainda nao tem (sem foto) ganha a grade corrigida como meta
  IF v_eh_prog THEN
    UPDATE public.modelo_grades SET grades_programada = grades
     WHERE modelo_id = _modelo AND coalesce(grade_total, 0) > 0 AND (grades_programada IS NULL OR grades_programada = '{}'::jsonb) AND grades <> '{}'::jsonb;
    GET DIAGNOSTICS v_prog_grav = ROW_COUNT;
  END IF;

  -- (10) a copia do plano (sempre; 2a chamada = nenhuma DML)
  PERFORM public._e1_plano_derivar(_modelo);

  -- (11) pos-condicoes
  -- [delta da sobra, 16/dez] a SOBRA CONFIRMADA (marca + sobra aceita com a proporcao atual) tem total <> soma DE PROPOSITO: nao entra nesta pos-condicao (o passo 6 a deixou como estava)
  IF EXISTS (SELECT 1 FROM public.modelo_grades g
               CROSS JOIN (SELECT coalesce(m.proporcoes, '{}'::jsonb) AS prop, m.tamanho_tipo AS tipo, public._e1_tamanhos_loja(m.tenant_id) AS tams FROM public.modelos m WHERE m.id = _modelo) mm
              WHERE g.modelo_id = _modelo
                AND coalesce(g.grade_total, 0) <> coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer
                AND NOT (g.sobra_confirmada_em IS NOT NULL AND public._e1_sobra_aceita(g.grades, coalesce(g.grade_total, 0), mm.prop, mm.tams, mm.tipo))) THEN
    RAISE EXCEPTION 'pos_condicao: linha de grade com total diferente da soma dos tamanhos - nada gravado' USING ERRCODE = 'P0001';
  END IF;
  IF v_mt IS NOT NULL AND EXISTS (SELECT 1 FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt)
     AND (SELECT (min(mv.ordem) <> 1 OR max(mv.ordem) <> count(*) OR count(*) <> count(DISTINCT mv.ordem)) FROM public.modelo_tecido_variantes mv WHERE mv.modelo_tecido_id = v_mt) THEN
    RAISE EXCEPTION 'pos_condicao: Tecido 1 ainda com buraco na numeracao - nada gravado' USING ERRCODE = 'P0001';
  END IF;
  RETURN jsonb_build_object('cores_saem', v_saem, 'orfas_casadas', v_orf_casadas, 'orfas_saem', v_orf_saem, 'prog_restauradas', v_prog_rest, 'prog_gravadas', v_prog_grav,
                            'cad_alinhado', v_cad_alinhado, 'cad_linhas_novas', v_cad_linhas);
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_correcao_lista_core(_ids uuid[])
 RETURNS TABLE(tenant_id uuid, loja text, modelo_id uuid, ref text, nome text, grupos text[], elegivel boolean, motivo text, antes_md5 text, efeitos jsonb, linha text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'UTC'
AS $function$
  -- E1 T5 (desenho 6): a lista da correcao unica da grade, UM registro por card que tem algum grupo (a lista inteira se `_ids` e NULL). Grupos (so card INTERNO entra na correcao; o resto
  -- aparece com o motivo `nao_interno` para a contagem fechar com o Passo 0):
  -- [E1 delta da sobra, 16/dez, 13.4] CAD e copia do plano comparam pelos TAMANHOS quando a cor tem SOBRA CONFIRMADA (total 74 no card, 72 nos tamanhos/CAD): `rows_sig` usa a soma nessas linhas e `plano_inc` nao conta o total <> soma delas.
  --   G1 = total <> soma e os dois > 0 (o pc vale, tamanhos refeitos pelo MAIOR RESTO: opcao A do dono) | G2 = total 0 com tamanhos (a cor sai) | G3 = total > 0 sem tamanhos (destrincha pelo maior resto) | ZERO = total 0 e tamanhos 0 (a cor sai) | [delta da sobra, 16/dez] a linha com SOBRA CONFIRMADA (sobra_confirmada_em nao nulo E sobra aceita com a proporcao atual do card = `sobra_ok`) NAO e G1 nem G3 (nao e incoerente: o dono a confirmou)
  --   SEM_PECAS = cor do Tecido 1 SEM linha de grade nenhuma (0 pc que o Planejamento ja podou; Ruling 40, D4 sem excecao): a cor sai do card como as de G2/ZERO |
  --   SEM_CORES = o card fica sem nenhuma cor de Tecido 1 (todas saem: total <= 0 ou sem linha) | FORRO = linha de tecido nr>=2/forro sem ligacao gravada que casa pela cor base | FORRO_SEM_PAR = sem par (o dono escolhe "atende a")
  --   BURACO = numeracao do Tecido 1 fora de 1..n (ou linha de grade de numero sem cor no Tecido 1: orfa) | T1T2 = Tecido 1 do plano e o 2 do BOM trocados | PROG_RESTAURA / PROG_GRAVA = card com Ordem enviada, com grade, SEM Programada em linha nenhuma
  --   (restaura da foto por cor / grava a grade corrigida como meta; entra tambem o card cuja 1a grade COM TAMANHOS nasce da correcao - so G3 -, `efeitos.prog_nasce`: D6 "a 1a grade guarda a meta") | CAD = o CAD ainda nao enviado ao corte nao bate com o card | PLANO = a copia do plano nao bate com o card | REPROVADO e KANBAN_REGREDIR (informativos: nao fazem o card entrar na lista).
  -- elegivel: nao_interno | custo_fechado | lancado | enviado_cad | integrado (integravel ou integrado) | renumerar_bloqueado (CAD ja cortado, ou com cq/direcionamento, e a correcao teria de
  -- renumerar/realinhar o CAD) | BURACO_CAD_DIVERGE (o CAD nao tem Tecido 1 alinhavel: cor nula/repetida ou ordem repetida). antes_md5 = md5 da FOTO SEM a copia do plano (`_e1_correcao_foto - 'plano'`: o Salvar do Plan. Tecido apaga e regrava as linhas do plano da colecao inteira, com id novo - o conteudo do plano que importa entra na lista como os grupos PLANO/T1T2). linha =
  -- tenant|modelo_id|grupos (separados por virgula)|antes_md5 (a forma canonica que o dono aprova; o hash e o de _e1_correcao_hash).
  -- efeitos (o que o dono ve antes de aprovar): kanban_pode_mover, kanban_pode_regredir, custo_refeito, skus_orfaos, fica_sem_cores, reserva_muda + os numeros (linhas por grupo, cores que saem, cores sem linha de grade).
  -- FUSO: a funcao fixa timezone = UTC (proconfig): o antes_md5 (md5 da foto, com timestamptz) e a linha canonica nao dependem do fuso de quem lista (aprovar num fuso e rodar noutro nao pula calado).
  -- KANBAN_REGREDIR (informativo, como o REPROVADO; entra na linha canonica e no hash) / efeitos.kanban_pode_regredir: a correcao RECOPIA cad_grades (passo 7) e o UPDATE de `grades_reais` dispara
  --   trg_kanban_regredir_cad_grades -> _kanban_regredir_modelo, que no kanban MANUAL (tenant_config.kanban_automatico desligado) recua o card para a 1a coluna cujo requisito falha e grava
  --   revisao_pendente.kanban (o #Erro da tela); o desfazer NAO devolve a coluna nem o #Erro. Calculado SO EM LEITURA (nada gravado) e SEMPRE A MAIS, nunca a menos: true quando a loja e MANUAL e tem requisito
  --   configurado, o card (interno, nao lancado) esta numa coluna do board que tem requisito proprio ou alguma coluna ANTERIOR tem (a cascata acumula), o CAD ainda nao cortado tem linha de cad_grades com a
  --   Real = Planejada (e a que a correcao regrava; Real digitada diferente nao muda) e a correcao mexe na grade do card/CAD (G1, G2, G3, ZERO, SEM_PECAS, BURACO ou CAD). Nao avalia as condicoes de cada requisito (pode marcar card que nao recuaria).
  WITH alvo AS (
    SELECT m.id, m.tenant_id AS tid, m.ref AS ref_, m.nome AS nome_, coalesce(m.proporcoes, '{}'::jsonb) AS prop_, m.tamanho_tipo AS tipo_, coalesce(m.origem, 'interno') AS origem, coalesce(m.ordem_criacao_enviada, false) AS oc,
           coalesce(m.lancado, false) AS lancado, coalesce(m.enviado_cad, false) AS enviado_cad, (m.custo_fechado_em IS NOT NULL) AS custo_fechado,
           lower(btrim(coalesce(m.status_desenvolvimento::text, ''))) AS col_,
           public._modelo_eh_reprovado(m.status_desenvolvimento::text, m.status_planejamento::text) AS reprovado
      FROM public.modelos m
     WHERE _ids IS NULL OR m.id = ANY (_ids)),
  rows_ AS (
    SELECT g.id, g.modelo_id AS mid, g.variante_numero AS n, coalesce(g.grade_total, 0) AS tot, g.grades_programada AS prog,
           coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(g.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer AS soma,
           CASE WHEN g.sobra_confirmada_em IS NULL THEN false
                ELSE public._e1_sobra_aceita(g.grades, coalesce(g.grade_total, 0), a.prop_, public._e1_tamanhos_loja(a.tid), a.tipo_) END AS sobra_ok
      FROM public.modelo_grades g JOIN alvo a ON a.id = g.modelo_id),
  rows_g AS (
    SELECT r.*, (r.tot > 0 AND r.soma > 0 AND r.tot <> r.soma AND NOT r.sobra_ok) AS g1, (r.tot = 0 AND r.soma > 0) AS g2, (r.tot > 0 AND r.soma = 0 AND NOT r.sobra_ok) AS g3, (r.tot = 0 AND r.soma = 0) AS zero
      FROM rows_ r),
  card_g AS (
    SELECT r.mid, count(*) FILTER (WHERE r.g1) AS n_g1, count(*) FILTER (WHERE r.g2) AS n_g2, count(*) FILTER (WHERE r.g3) AS n_g3, count(*) FILTER (WHERE r.zero) AS n_zero,
           max(r.tot) AS max_tot, max(r.soma) AS max_soma, bool_and(r.prog IS NULL OR r.prog = '{}'::jsonb) AS sem_prog, count(*) FILTER (WHERE r.tot > 0) AS n_pecas
      FROM rows_g r GROUP BY r.mid),
  t1 AS (
    SELECT mt.modelo_id AS mid, mv.id AS mtv_id, mv.ordem, mv.variante_tecido_id AS vt
      FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id JOIN alvo a ON a.id = mt.modelo_id
     WHERE mt.tipo = 'tecido' AND mt.numero = 1),
  t1_ag AS (
    SELECT t.mid, count(*) AS n, min(t.ordem) AS mn, max(t.ordem) AS mx, count(DISTINCT t.ordem) AS nd FROM t1 t GROUP BY t.mid),
  orfas AS (  -- linha de grade cujo numero nao e de cor nenhuma do Tecido 1 (so quando o Tecido 1 tem cor)
    SELECT r.mid, count(*) AS n
      FROM rows_ r JOIN t1_ag ag ON ag.mid = r.mid LEFT JOIN t1 t ON t.mid = r.mid AND t.ordem = r.n
     WHERE t.mtv_id IS NULL GROUP BY r.mid),
  pos AS (SELECT DISTINCT r.mid, r.n FROM rows_ r WHERE r.tot > 0),
  saem AS (  -- cor do Tecido 1 SEM linha de grade com total > 0 (linha de total <= 0 = G2/ZERO; sem linha nenhuma = SEM_PECAS, o 0 pc que o Planejamento ja podou): a cor sai do card (D4, Ruling 40)
    SELECT t.mid, t.vt, t.ordem FROM t1 t LEFT JOIN pos p ON p.mid = t.mid AND p.n = t.ordem WHERE p.mid IS NULL),
  saem_ag AS (
    SELECT s.mid, count(*) AS n, array_agg(s.vt) FILTER (WHERE s.vt IS NOT NULL) AS vts FROM saem s GROUP BY s.mid),
  sem_linha AS (  -- cor do Tecido 1 sem linha de grade nenhuma (SEM_PECAS; ja entra em `saem`): so para o grupo e a contagem
    SELECT t.mid, count(*) AS n FROM t1 t LEFT JOIN rows_ r ON r.mid = t.mid AND r.n = t.ordem WHERE r.id IS NULL GROUP BY t.mid),
  prog_lin AS (  -- linhas com total > 0 cuja Programada vem da foto (por cor)
    SELECT a.id AS mid, count(*) AS n
      FROM alvo a CROSS JOIN LATERAL public._e1_correcao_prog_foto(a.id) p JOIN rows_ r ON r.id = p.grade_id AND r.tot > 0
     WHERE a.oc AND a.origem = 'interno' GROUP BY a.id),
  forro_t1 AS (
    SELECT t.mid, jsonb_agg(jsonb_build_object('k', t.vt::text, 'cor_id', vt.cor_id, 'cor_apelido_id', vt.cor_apelido_id) ORDER BY t.ordem, t.mtv_id) AS j,
           array_agg(DISTINCT vt.cor_id) FILTER (WHERE vt.cor_id IS NOT NULL) AS cores
      FROM t1 t LEFT JOIN public.variantes_tecido vt ON vt.id = t.vt WHERE t.vt IS NOT NULL GROUP BY t.mid),
  forro_bl AS (
    SELECT mt.id AS bloco_id, mt.modelo_id AS mid,
           jsonb_agg(jsonb_build_object('k', mtv.id::text, 'cor_id', vt.cor_id,
                                        'atende', CASE WHEN coalesce(cardinality(mtv.complementa_variante_ids), 0) > 0 THEN to_jsonb(mtv.complementa_variante_ids) END)
                     ORDER BY mtv.ordem, mtv.id) AS j
      FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id LEFT JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id JOIN alvo a ON a.id = mt.modelo_id
     WHERE mt.tipo IN ('tecido', 'forro') AND NOT (mt.tipo = 'tecido' AND mt.numero = 1) GROUP BY mt.id, mt.modelo_id),
  forro_lin AS (  -- linha de forro/tecido nr>=2 sem ligacao gravada. casa = tem cor do Tecido 1 de MESMA cor base (a conta do Passo 0); serve = o "atende a" automatico a ligaria de verdade
    SELECT b.mid, mtv.id AS mtv_id,
           (vt.cor_id IS NOT NULL AND f.cores IS NOT NULL AND vt.cor_id = ANY (f.cores)) AS casa,
           (f.j IS NOT NULL AND jsonb_array_length(coalesce(public._e1_atende_auto(f.j, b.j) -> mtv.id::text, '[]'::jsonb)) > 0) AS serve
      FROM forro_bl b
      JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = b.bloco_id
      LEFT JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
      LEFT JOIN forro_t1 f ON f.mid = b.mid
     WHERE coalesce(cardinality(mtv.complementa_variante_ids), 0) = 0 AND mtv.variante_tecido_id IS NOT NULL),
  forro_ag AS (
    SELECT l.mid, count(*) FILTER (WHERE l.casa) AS n_forro, count(*) FILTER (WHERE NOT l.casa) AS n_sem_par, count(*) FILTER (WHERE l.casa AND NOT l.serve) AS n_ja_servida
      FROM forro_lin l GROUP BY l.mid),
  t1t2 AS (
    SELECT DISTINCT s.modelo_id AS mid
      FROM public.plan_tecido_slots s
      JOIN public.plan_tecido_materiais p1 ON p1.slot_id = s.id AND p1.tipo = 'tecido' AND p1.numero = 1
      JOIN public.plan_tecido_materiais p2 ON p2.slot_id = s.id AND p2.tipo = 'tecido' AND p2.numero = 2
      JOIN public.modelo_tecidos b1 ON b1.modelo_id = s.modelo_id AND b1.tipo = 'tecido' AND b1.numero = 1
      JOIN public.modelo_tecidos b2 ON b2.modelo_id = s.modelo_id AND b2.tipo = 'tecido' AND b2.numero = 2
     WHERE s.modelo_id IN (SELECT id FROM alvo)
       AND p1.artigo_id IS DISTINCT FROM b1.artigo_id AND p1.artigo_id IS NOT DISTINCT FROM b2.artigo_id AND p2.artigo_id IS NOT DISTINCT FROM b1.artigo_id),
  plano_inc AS (  -- a copia do plano nao bate com o card: cor do Tecido 1 do plano com total <> soma, Tecido 1 do plano com outro artigo, ou total do plano <> total do card (mesma cor). Forro/T2 sem ligacao mantem o pc do plano (de proposito)
    SELECT DISTINCT s.modelo_id AS mid
      FROM public.plan_tecido_slots s
     WHERE s.modelo_id IN (SELECT id FROM alvo)
       AND (EXISTS (SELECT 1 FROM public.plan_tecido_materiais pm JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id
                     WHERE pm.slot_id = s.id AND pm.tipo = 'tecido' AND pm.numero = 1
                       AND pv.grade_total <> coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(pv.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer
                       AND NOT (pv.sobra_confirmada_em IS NOT NULL
                                AND public._e1_sobra_aceita(pv.grades, pv.grade_total, (SELECT a2.prop_ FROM alvo a2 WHERE a2.id = s.modelo_id),
                                                            public._e1_tamanhos_loja((SELECT a2.tid FROM alvo a2 WHERE a2.id = s.modelo_id)), (SELECT a2.tipo_ FROM alvo a2 WHERE a2.id = s.modelo_id))))
            OR EXISTS (SELECT 1 FROM public.plan_tecido_materiais p1 JOIN public.modelo_tecidos b1 ON b1.modelo_id = s.modelo_id AND b1.tipo = 'tecido' AND b1.numero = 1
                        WHERE p1.slot_id = s.id AND p1.tipo = 'tecido' AND p1.numero = 1 AND p1.artigo_id IS DISTINCT FROM b1.artigo_id)
            OR EXISTS (SELECT 1 FROM public.plan_tecido_materiais pm
                         JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id
                         JOIN public.modelo_tecidos mt ON mt.modelo_id = s.modelo_id AND mt.tipo = 'tecido' AND mt.numero = 1
                         JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id AND mv.variante_tecido_id = pv.variante_tecido_id
                         JOIN public.modelo_grades g ON g.modelo_id = s.modelo_id AND g.variante_numero = mv.ordem
                        WHERE pm.slot_id = s.id AND pm.tipo = 'tecido' AND pm.numero = 1 AND pv.grade_total <> coalesce(g.grade_total, 0)))),
  cad_i AS (  -- o CAD do card (1 por card) e se ainda nao foi ao corte
    SELECT a.id AS mid, c.id AS cad_id, coalesce(c.enviado_corte, false) AS corte,
           EXISTS (SELECT 1 FROM public.cad_tecidos ct WHERE ct.cad_id = c.id AND ct.tipo = 'tecido' AND ct.numero = 1) AS tem_t1,
           (EXISTS (SELECT 1 FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE ct.cad_id = c.id AND ct.tipo = 'tecido' AND ct.numero = 1 AND x.variante_tecido_id IS NULL)
            OR EXISTS (SELECT 1 FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE ct.cad_id = c.id AND ct.tipo = 'tecido' AND ct.numero = 1 GROUP BY x.variante_tecido_id HAVING count(*) > 1)
            OR EXISTS (SELECT 1 FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id WHERE ct.cad_id = c.id AND ct.tipo = 'tecido' AND ct.numero = 1 GROUP BY x.ordem HAVING count(*) > 1)) AS t1_ruim,
           (EXISTS (SELECT 1 FROM public.controle_qualidade q JOIN public.cq_variantes v ON v.controle_qualidade_id = q.id WHERE q.cad_id = c.id)
            OR EXISTS (SELECT 1 FROM public.controle_qualidade q JOIN public.cq_pos_variantes v ON v.controle_qualidade_id = q.id WHERE q.cad_id = c.id)
            OR EXISTS (SELECT 1 FROM public.direcionamento d WHERE d.cad_id = c.id) OR EXISTS (SELECT 1 FROM public.direcionamento_lojas d WHERE d.cad_id = c.id)) AS com_historico
      FROM alvo a JOIN public.cad c ON c.modelo_id = a.id),
  t1_sig AS (SELECT t.mid, jsonb_agg(jsonb_build_array(t.vt, t.ordem) ORDER BY t.ordem, t.vt::text) AS j FROM t1 t GROUP BY t.mid),
  rows_sig AS (SELECT r.mid, jsonb_agg(jsonb_build_array(r.n, CASE WHEN r.sobra_ok THEN r.soma ELSE r.tot END, g.grades) ORDER BY r.n) AS j FROM rows_ r JOIN public.modelo_grades g ON g.id = r.id GROUP BY r.mid),
  cad_t1_sig AS (
    SELECT ci.cad_id, jsonb_agg(jsonb_build_array(x.variante_tecido_id, x.ordem) ORDER BY x.ordem, x.variante_tecido_id::text) AS j
      FROM cad_i ci JOIN public.cad_tecidos ct ON ct.cad_id = ci.cad_id AND ct.tipo = 'tecido' AND ct.numero = 1 JOIN public.cad_tecido_variantes x ON x.cad_tecido_id = ct.id
     WHERE NOT ci.corte GROUP BY ci.cad_id),
  cad_gr_sig AS (
    SELECT cg.cad_id, jsonb_agg(jsonb_build_array(cg.variante_numero, coalesce(cg.grade_total_planejada, 0), cg.grades_planejadas) ORDER BY cg.variante_numero) AS j,
           bool_or(coalesce(cg.grade_total_planejada, 0) <> coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(cg.grades_planejadas) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer
                   OR (cg.grades_reais IS NOT NULL AND coalesce(cg.grade_total_real, 0) <> coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(cg.grades_reais) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer)) AS incoer
      FROM public.cad_grades cg WHERE cg.cad_id IN (SELECT ci.cad_id FROM cad_i ci WHERE NOT ci.corte) GROUP BY cg.cad_id),
  cad_f AS (  -- o CAD ainda nao cortado nao bate com o card: grade do CAD incoerente, cores/numeros do Tecido 1 do CAD diferentes do BOM, ou (CAD que ja tem linhas de grade) grade do CAD diferente da do card
    SELECT ci.mid
      FROM cad_i ci
      LEFT JOIN cad_t1_sig ct ON ct.cad_id = ci.cad_id LEFT JOIN cad_gr_sig cs ON cs.cad_id = ci.cad_id
      LEFT JOIN t1_sig ts ON ts.mid = ci.mid LEFT JOIN rows_sig rs ON rs.mid = ci.mid
     WHERE NOT ci.corte
       AND (coalesce(cs.incoer, false)
            OR coalesce(ct.j, '[]'::jsonb) IS DISTINCT FROM coalesce(ts.j, '[]'::jsonb)
            OR (cs.cad_id IS NOT NULL AND coalesce(cs.j, '[]'::jsonb) IS DISTINCT FROM coalesce(rs.j, '[]'::jsonb)))),
  kb_ord AS (  -- o board das lojas em kanban MANUAL com requisito configurado (o mesmo caminho de _kanban_regredir_modelo, so leitura)
    SELECT tc.tenant_id AS tid, r.ord, r.key, coalesce(tc.kanban_requisitos, '{}'::jsonb) -> r.key AS req
      FROM public.tenant_config tc
      CROSS JOIN LATERAL public._kanban_status_rows(tc.tenant_id) r
     WHERE NOT public._kanban_ligado(tc.tenant_id) AND coalesce(tc.kanban_requisitos, '{}'::jsonb) <> '{}'::jsonb
       AND tc.tenant_id IN (SELECT a.tid FROM alvo a)),
  kb_card AS (  -- o card na coluna (do board) cujo requisito, ou o de alguma coluna anterior, esta configurado
    SELECT a.id AS mid
      FROM alvo a
      CROSS JOIN LATERAL (SELECT min(k.ord) AS ord FROM kb_ord k WHERE k.tid = a.tid AND k.key = a.col_) cur
     WHERE a.origem = 'interno' AND NOT a.lancado AND cur.ord IS NOT NULL
       AND EXISTS (SELECT 1 FROM kb_ord k WHERE k.tid = a.tid AND k.ord <= cur.ord AND k.req IS NOT NULL AND k.req <> '[]'::jsonb)),
  cad_seg AS (  -- o CAD ainda nao cortado tem linha de cad_grades com a Real = Planejada: a correcao a regrava (passo 7) e o UPDATE de grades_reais dispara o regredir do kanban manual
    SELECT DISTINCT ci.mid
      FROM cad_i ci JOIN public.cad_grades cg ON cg.cad_id = ci.cad_id
     WHERE NOT ci.corte AND cg.grades_reais IS NOT DISTINCT FROM cg.grades_planejadas AND cg.grade_total_real IS NOT DISTINCT FROM cg.grade_total_planejada),
  ef AS (
    SELECT a.id AS mid,
           EXISTS (SELECT 1 FROM public.modelo_etiquetas me JOIN public.etiquetas e ON e.id = me.etiqueta_id
                    WHERE me.modelo_id = a.id AND nullif(btrim(e.tamanho_vinculado), '') IS NOT NULL) AS insumo_tam,
           (SELECT count(*) FROM public.modelo_skus sk WHERE sk.modelo_id = a.id AND sk.variante_key = ANY (coalesce(sa.vts, ARRAY[]::uuid[])))::integer AS skus_orf,
           coalesce((SELECT tc.kanban_automatico FROM public.tenant_config tc WHERE tc.tenant_id = a.tid), false) AS kanban_auto,
           EXISTS (SELECT 1 FROM public.integracao_produtos ip WHERE ip.modelo_id = a.id AND ip.estado IN ('integravel', 'integrado')) AS integ
      FROM alvo a LEFT JOIN saem_ag sa ON sa.mid = a.id),
  base AS (
    SELECT a.*, coalesce(g.n_g1, 0) AS n_g1, coalesce(g.n_g2, 0) AS n_g2, coalesce(g.n_g3, 0) AS n_g3, coalesce(g.n_zero, 0) AS n_zero,
           coalesce(ag.n, 0) AS t1_n, coalesce(sa.n, 0) AS n_saem, coalesce(sl.n, 0) AS n_sem_linha,
           (a.origem = 'interno' AND coalesce(ag.n, 0) > 0 AND (ag.mn <> 1 OR ag.mx <> ag.nd OR ag.n <> ag.nd OR coalesce(orf.n, 0) > 0)) AS buraco, coalesce(orf.n, 0) AS n_orfas,
           (a.origem = 'interno' AND coalesce(ag.n, 0) > 0 AND coalesce(sa.n, 0) = ag.n) AS sem_cores,
           (a.origem = 'interno' AND coalesce(sl.n, 0) > 0) AS sem_pecas,
           (kc.mid IS NOT NULL AND cs.mid IS NOT NULL) AS kb_cad,
           coalesce(fa.n_forro, 0) AS n_forro, coalesce(fa.n_sem_par, 0) AS n_sem_par, coalesce(fa.n_ja_servida, 0) AS n_ja_servida,
           (t2.mid IS NOT NULL) AS t1t2, (pi_.mid IS NOT NULL) AS plano_inc, (cf.mid IS NOT NULL) AS cad_f,
           (a.oc AND coalesce(g.max_tot, 0) > 0 AND coalesce(g.sem_prog, false) AND (coalesce(g.max_soma, 0) > 0 OR coalesce(g.n_g3, 0) > 0)) AS prog,
           (a.oc AND coalesce(g.max_tot, 0) > 0 AND coalesce(g.sem_prog, false) AND coalesce(g.max_soma, 0) = 0 AND coalesce(g.n_g3, 0) > 0) AS prog_nasce,
           coalesce(pl.n, 0) AS prog_lin_n,
           coalesce(g.n_pecas, 0)::integer AS lin_com_pecas,
           ci.cad_id, coalesce(ci.corte, false) AS cad_corte, coalesce(ci.tem_t1, false) AS cad_tem_t1, coalesce(ci.t1_ruim, false) AS cad_t1_ruim, coalesce(ci.com_historico, false) AS cad_hist,
           e.insumo_tam, e.skus_orf, e.kanban_auto, e.integ
      FROM alvo a
      LEFT JOIN card_g g ON g.mid = a.id LEFT JOIN t1_ag ag ON ag.mid = a.id LEFT JOIN saem_ag sa ON sa.mid = a.id LEFT JOIN sem_linha sl ON sl.mid = a.id LEFT JOIN orfas orf ON orf.mid = a.id
      LEFT JOIN forro_ag fa ON fa.mid = a.id LEFT JOIN t1t2 t2 ON t2.mid = a.id LEFT JOIN plano_inc pi_ ON pi_.mid = a.id LEFT JOIN cad_f cf ON cf.mid = a.id
      LEFT JOIN kb_card kc ON kc.mid = a.id LEFT JOIN cad_seg cs ON cs.mid = a.id
      LEFT JOIN prog_lin pl ON pl.mid = a.id LEFT JOIN cad_i ci ON ci.mid = a.id LEFT JOIN ef e ON e.mid = a.id),
  grp AS (
    SELECT b.*,
           (b.prog AND b.prog_lin_n > 0) AS prog_rest, (b.prog AND b.lin_com_pecas > b.prog_lin_n) AS prog_grava,
           (b.kb_cad AND (b.n_g1 + b.n_g2 + b.n_g3 + b.n_zero > 0 OR b.sem_pecas OR b.buraco OR b.cad_f)) AS kanban_pode_regredir,
           (b.buraco OR b.n_saem > 0) AS precisa_renumerar,
           array_remove(ARRAY[
             CASE WHEN b.n_g1 > 0 THEN 'G1' END, CASE WHEN b.n_g2 > 0 THEN 'G2' END, CASE WHEN b.n_g3 > 0 THEN 'G3' END, CASE WHEN b.n_zero > 0 THEN 'ZERO' END,
             CASE WHEN b.sem_pecas THEN 'SEM_PECAS' END, CASE WHEN b.sem_cores THEN 'SEM_CORES' END, CASE WHEN b.n_forro > 0 THEN 'FORRO' END, CASE WHEN b.n_sem_par > 0 THEN 'FORRO_SEM_PAR' END,
             CASE WHEN b.buraco THEN 'BURACO' END, CASE WHEN b.t1t2 THEN 'T1T2' END,
             CASE WHEN b.prog AND b.prog_lin_n > 0 THEN 'PROG_RESTAURA' END, CASE WHEN b.prog AND b.lin_com_pecas > b.prog_lin_n THEN 'PROG_GRAVA' END,
             CASE WHEN b.cad_f THEN 'CAD' END, CASE WHEN b.plano_inc THEN 'PLANO' END], NULL) AS grupos_base
      FROM base b),
  grp2 AS (  -- o grupo informativo do Reprovado vai por ultimo (o literal montado: o anti-drift do mod-4 caca o literal cru entre aspas em todo corpo de funcao)
    SELECT g.*, g.grupos_base || CASE WHEN g.reprovado THEN ARRAY['REPROV' || 'ADO'] ELSE ARRAY[]::text[] END
                              || CASE WHEN g.kanban_pode_regredir THEN ARRAY['KANBAN_REGREDIR'] ELSE ARRAY[]::text[] END AS grupos_ FROM grp g),
  fim AS (
    SELECT g.*,
           CASE WHEN g.origem <> 'interno' THEN 'nao_interno'
                WHEN g.custo_fechado THEN 'custo_fechado'
                WHEN g.lancado THEN 'lancado'
                WHEN g.enviado_cad THEN 'enviado_cad'
                WHEN g.integ THEN 'integrado'
                WHEN g.cad_id IS NOT NULL AND g.cad_corte AND g.precisa_renumerar THEN 'renumerar_bloqueado'
                WHEN g.cad_id IS NOT NULL AND NOT g.cad_corte AND g.cad_hist AND (g.precisa_renumerar OR g.cad_f) THEN 'renumerar_bloqueado'
                WHEN g.cad_id IS NOT NULL AND NOT g.cad_corte AND g.t1_n > 0 AND (g.precisa_renumerar OR g.cad_f) AND (NOT g.cad_tem_t1 OR g.cad_t1_ruim) THEN 'BURACO_CAD_DIVERGE'
           END AS motivo_,
           fo.h AS foto_md5
      FROM grp2 g CROSS JOIN LATERAL (SELECT md5((public._e1_correcao_foto(g.id) - 'plano')::text) AS h) fo
     WHERE cardinality(g.grupos_base) > 0)
  SELECT f.tid, t.nome::text, f.id, f.ref_::text, f.nome_::text, f.grupos_, f.motivo_ IS NULL, f.motivo_, f.foto_md5,
         jsonb_build_object(
           'kanban_pode_mover', (f.kanban_auto AND f.n_saem > 0 AND NOT f.sem_cores),
           'kanban_pode_regredir', f.kanban_pode_regredir,
           'custo_refeito', (NOT f.custo_fechado AND (f.n_saem > 0 OR f.buraco OR f.n_forro > 0 OR (f.insumo_tam AND (f.n_g1 + f.n_g2 + f.n_g3 + f.n_zero > 0 OR f.prog)))),
           'skus_orfaos', f.skus_orf,
           'fica_sem_cores', f.sem_cores,
           'reserva_muda', (f.n_forro > 0 OR f.n_saem > 0 OR f.buraco),
           'linhas', jsonb_build_object('G1', f.n_g1, 'G2', f.n_g2, 'G3', f.n_g3, 'ZERO', f.n_zero, 'FORRO', f.n_forro, 'FORRO_SEM_PAR', f.n_sem_par, 'PROG_RESTAURA', f.prog_lin_n, 'SEM_PECAS', CASE WHEN f.sem_pecas THEN f.n_sem_linha ELSE 0 END),
           'cores_saem', f.n_saem, 'cores_sem_linha', f.n_sem_linha, 'linhas_orfas', f.n_orfas, 'forro_ja_servida', f.n_ja_servida, 'prog_nasce', f.prog_nasce),
         f.tid::text || '|' || f.id::text || '|' || array_to_string(f.grupos_, ',') || '|' || f.foto_md5
    FROM fim f JOIN public.tenants t ON t.id = f.tid
$function$;

CREATE OR REPLACE FUNCTION public._e1_autor_preencher_rodar()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ant text;
  v_mg integer := 0;
  v_pv integer := 0;
  v_sem integer := 0;
  v_marc text;
BEGIN
  -- [E1 delta da sobra, 16/dez, 13.7] PREENCHE UMA VEZ o autor do total (grade_total_por/em) das linhas que ja existem, a partir do audit_log. Roda no KIT, logo depois da 176000 e ANTES do site (BEGIN;
  -- SET LOCAL app.confirmo_autor_total = 'sim'; SELECT public._e1_autor_preencher_rodar(); COMMIT;) - FORA da transacao do ADD COLUMN (que segura AccessExclusive em modelo_grades ate o COMMIT: um UPDATE de
  -- ~1.600 linhas ali travaria a leitura do card). Sem a GUC: P0001 confirmacao_ausente.
  -- (1) modelo_grades com grade_total_em nulo e total > 0: o audit_log MAIS RECENTE (created_at DESC, id DESC) com tabela 'modelo_grades', registro_id = o card e alguma chave de `dados` que comeca com
  -- 'Grade v<n> ' (com o ESPACO: v1 nao casa com v12) cujo valor tem `para` nao nulo -> grade_total_por = user_id (pode ser nulo: evento do sistema), grade_total_em = created_at. A entidade 'Grade (revenda)'
  -- (chaves 'v1 G') nao casa com o prefixo e fica de fora. Linha sem evento fica nula (conta em `sem_registro`). (2) plan_tecido_variantes do Tecido 1 de vaga COM card, com grade_total_em nulo: espelha o
  -- autor da linha do card (mesma cor = variante_tecido_id <-> modelo_tecido_variantes.ordem = variante_numero). Idempotente (so preenche o que esta nulo; a 2a rodada = 0). Pula a fila do kanban
  -- (app.kanban_sistema, restaurada no fim); a fila do custo ja ignora (so olha grades/total). EFEITO ACEITO: o trg_colab_bump sobe o `rev` de cada card tocado (1x) - por isso roda ANTES do site.
  -- Devolve {"modelo_grades": n, "plan_tecido_variantes": n, "sem_registro": n}.
  IF coalesce(current_setting('app.confirmo_autor_total', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'confirmacao_ausente: rode dentro de BEGIN com SET LOCAL app.confirmo_autor_total = sim' USING ERRCODE = 'P0001';
  END IF;
  v_ant := coalesce(current_setting('app.kanban_sistema', true), '');
  PERFORM set_config('app.kanban_sistema', 'e1_autor', true);
  -- [E1 delta da sobra] o gatilho das marcas so aceita autor/confirmacao escritos pelo servidor quando a GUC app.e1_marcas_sistema = 'on' (com auth.uid()): liga so em volta dos UPDATEs e restaura
  v_marc := coalesce(current_setting('app.e1_marcas_sistema', true), '');
  PERFORM set_config('app.e1_marcas_sistema', 'on', true);
  UPDATE public.modelo_grades g
     SET grade_total_por = x.por, grade_total_em = x.em
    FROM (SELECT DISTINCT ON (t.id) t.id, a.user_id AS por, a.created_at AS em
            FROM public.modelo_grades t
            JOIN public.audit_log a ON a.tabela = 'modelo_grades' AND a.registro_id = t.modelo_id
           WHERE t.grade_total_em IS NULL AND coalesce(t.grade_total, 0) > 0
             AND CASE WHEN jsonb_typeof(a.dados) = 'object'
                      THEN EXISTS (SELECT 1 FROM jsonb_each(a.dados) AS e
                                    WHERE starts_with(e.key, 'Grade v' || t.variante_numero::text || ' ')
                                      AND coalesce(jsonb_typeof(e.value -> 'para'), 'null') <> 'null')
                      ELSE false END
           ORDER BY t.id, a.created_at DESC, a.id DESC) AS x
   WHERE g.id = x.id AND g.grade_total_em IS NULL;
  GET DIAGNOSTICS v_mg = ROW_COUNT;
  UPDATE public.plan_tecido_variantes pv
     SET grade_total_por = x.por, grade_total_em = x.em
    FROM (SELECT DISTINCT ON (v.id) v.id, g.grade_total_por AS por, g.grade_total_em AS em
            FROM public.plan_tecido_variantes v
            JOIN public.plan_tecido_materiais pm ON pm.id = v.material_id AND pm.tipo = 'tecido' AND pm.numero = 1
            JOIN public.plan_tecido_slots s ON s.id = pm.slot_id AND s.modelo_id IS NOT NULL
            JOIN public.modelo_tecidos mt ON mt.modelo_id = s.modelo_id AND mt.tipo = 'tecido' AND mt.numero = 1
            JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id AND mv.variante_tecido_id = v.variante_tecido_id
            JOIN public.modelo_grades g ON g.modelo_id = s.modelo_id AND g.variante_numero = mv.ordem
           WHERE v.grade_total_em IS NULL AND g.grade_total_em IS NOT NULL
           ORDER BY v.id, g.created_at, g.id) AS x
   WHERE pv.id = x.id AND pv.grade_total_em IS NULL;
  GET DIAGNOSTICS v_pv = ROW_COUNT;
  SELECT count(*)::integer INTO v_sem FROM public.modelo_grades g WHERE g.grade_total_em IS NULL AND coalesce(g.grade_total, 0) > 0;
  PERFORM set_config('app.e1_marcas_sistema', v_marc, true);
  PERFORM set_config('app.kanban_sistema', v_ant, true);
  RETURN jsonb_build_object('modelo_grades', v_mg, 'plan_tecido_variantes', v_pv, 'sem_registro', v_sem);
END
$function$;

CREATE OR REPLACE FUNCTION public.salvar_plan_tecido(_colecao_id uuid, _arvore jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_antes jsonb;
  v_tenant uuid;
  v_ret uuid;
begin
  if not public.tenant_module_enabled('criacao') then
    raise exception 'Módulo criacao não habilitado para esta loja' using errcode='42501';
  end if;
  PERFORM public._exige_modulos('otb');  -- [modularidade P-253 A] Plan. Tecido faz parte do OTB
  -- [seg s3d] permissao de PAGINA no servidor (Reforco de seguranca S3d, P-231 = D2 A): exige EDITAR criacao_plan_tecido.
  PERFORM public._seg_exige_pagina('criacao_plan_tecido');
  -- [E1 delta da sobra, 16/dez, 13.7] o core apaga e reinsere as variantes do plano (as 4 colunas de marca voltam NULAS): o Salvar velho tambem fotografa as marcas do Tecido 1 da colecao ANTES e as devolve DEPOIS
  --  (`_e1_plano_marcas_aplicar`, so a RESTAURACAO: marca de linha cuja grade nao mudou volta igual; o autor do total segue o total; sem confirmacao nova e sem recusa - grade mudada sem confirmar perde a sobra, como antes).
  SELECT c.tenant_id INTO v_tenant FROM public.colecoes c WHERE c.id = _colecao_id;
  SELECT coalesce(jsonb_object_agg(y.k, y.v), '{}'::jsonb) INTO v_antes
    FROM (SELECT DISTINCT ON (z.k) z.k, z.v
            FROM (SELECT s.id::text || '|' || pm.tipo || '|' || pm.numero::text || '|' || coalesce(pv.variante_tecido_id::text, 'c:' || pv.cor_id::text, 'a:' || pv.cor_apelido_id::text) AS k,
                         jsonb_build_object('t', pv.grade_total, 'g', pv.grades, 'p', coalesce(CASE WHEN s.modelo_id IS NOT NULL AND mo.proporcoes IS NOT NULL THEN mo.proporcoes ELSE s.proporcoes END, '{}'::jsonb),
                                            'sp', pv.sobra_confirmada_por, 'se', pv.sobra_confirmada_em, 'tp', pv.grade_total_por, 'te', pv.grade_total_em) AS v,
                         pv.ordem AS ord, pv.id AS pid
                    FROM public.plan_tecido p
                    JOIN public.plan_tecido_subcolecoes ps ON ps.plan_id = p.id
                    JOIN public.plan_tecido_linhas l ON l.sub_id = ps.id
                    JOIN public.plan_tecido_slots s ON s.linha_ref_id = l.id
                    JOIN public.plan_tecido_materiais pm ON pm.slot_id = s.id AND pm.tipo = 'tecido' AND pm.numero = 1
                    JOIN public.plan_tecido_variantes pv ON pv.material_id = pm.id
                    LEFT JOIN public.modelos mo ON mo.id = s.modelo_id AND mo.tenant_id = p.tenant_id
                   WHERE p.colecao_id = _colecao_id AND p.tenant_id = v_tenant) z
           WHERE z.k IS NOT NULL
           ORDER BY z.k, z.ord, z.pid) y;
  v_ret := public._salvar_plan_tecido_core(_colecao_id, _arvore, _rev_base);
  PERFORM public._e1_plano_marcas_aplicar(_colecao_id, v_antes, '{}'::jsonb, false);
  return v_ret;
end $function$;

-- ======================================================================================================================================
-- 2) ACL das 2 novas (REVOKE dos 3 + GRANT service_role); as 14 redefinidas mantem a delas
-- ======================================================================================================================================
REVOKE ALL ON FUNCTION public._e1_audit_sobra(uuid,text,text,uuid,integer,text,integer,integer,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_audit_sobra(uuid,text,text,uuid,integer,text,integer,integer,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean) TO service_role;

-- ======================================================================================================================================
-- 3) POS-CONDICOES: md5 DEPOIS das 16 funcoes, ACL exata, atributos, 1 so assinatura por nome, so service_role executa as novas (e as 13 internas)
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_audit_sobra(uuid,text,text,uuid,integer,text,integer,integer,jsonb)', '6eebb3053e965e6d4acaec1742bf43e8', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'void', '{search_path=public}', false),
      ('public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)', 'f236d2ac512b87960080a271deb02011', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'void', '{search_path=public}', false),
      ('public._e1_grade_gravar(uuid,jsonb,jsonb,text)', '9c07d68e31e1fc3da93b35e2d02e8e14', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'jsonb', '{search_path=public}', false),
      ('public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)', '75c452b668becb51a3e873c831ac8478', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'void', '{search_path=public}', false),
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', '7a44c25fd9c0dbc24f47ba6ac19b4647', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'uuid', '{search_path=public}', false),
      ('public._enviar_modelo_para_cad_core(uuid,text,text)', '8127c96945953e4147af4687c051ddc6', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'uuid', '{search_path=public}', false),
      ('public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)', '4c5437efbfb6093d947bffeb45e6e301', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'jsonb', '{search_path=public}', false),
      ('public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)', '87a4c6db1c0680e9173a68677cb4e41a', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'jsonb', '{search_path=public}', false),
      ('public._e1_plano_derivar(uuid)', '72688bd82af293ec076255ae41e08e23', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'jsonb', '{search_path=public}', false),
      ('public._plan_tecido_arvore_core(uuid)', '9c899d3a007e0c277edf5611bb7a670f', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 's', 'jsonb', '{search_path=public}', false),
      ('public._plan_tecido_criar_card_core(uuid,uuid,jsonb)', '4fc98f6c83c88103176530315e6e7c07', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'uuid', '{search_path=public}', false),
      ('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)', '6fd606977d18c38253480fc8dc14080f', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'jsonb', '{search_path=public}', false),
      ('public._e1_correcao_card(uuid)', 'ddb8a8d1c8ef4b8d78eb6ed83b4b3a1c', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'jsonb', '{search_path=public}', false),
      ('public._e1_correcao_lista_core(uuid[])', '582eb660081e67d8409a97a36533dff7', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 's', 'record', '{search_path=public,TimeZone=UTC}', false),
      ('public._e1_autor_preencher_rodar()', '19c097088dc7598c46fef918c33c6651', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'jsonb', '{search_path=public}', false),
      ('public.salvar_plan_tecido(uuid,jsonb,integer)', 'a61bc44ba90fe152254e8750e4499786', ARRAY['authenticated=X/postgres', 'postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'uuid', '{search_path=public}', true)
    ) AS f(sig, md5esp, acl, sd, vol, ret, cfg, ext)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'e1b8_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = r.acl
         AND p.prosecdef::text = r.sd AND p.provolatile::text = r.vol AND coalesce(p.proconfig::text, '') = r.cfg AND p.prorettype::regtype::text = r.ret
    ) THEN
      RAISE EXCEPTION 'e1b8_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE') IS DISTINCT FROM r.ext
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0) THEN
      RAISE EXCEPTION 'e1b8_pos: privilegios de EXECUTE de % fora do esperado (service_role sempre; nunca PUBLIC/anon; authenticated so no RPC publico salvar_plan_tecido)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_e1_audit_sobra', '_e1_autor_preencher_rodar', '_e1_card_gravar_do_plano', '_e1_correcao_card', '_e1_correcao_lista_core', '_e1_grade_gravar', '_e1_plano_derivar', '_e1_plano_marcas_aplicar', '_enviar_modelo_para_cad_core', '_plan_tecido_arvore_core', '_plan_tecido_criar_card_core', '_replicar_cards_plan_tecido_core', '_salvar_cad_completo_core', '_salvar_modelo_bom_core', '_salvar_plan_tecido_cards_core', 'salvar_plan_tecido')) <> 16 THEN
    RAISE EXCEPTION 'e1b8_pos: sobrecarga inesperada de alguma das 16 funcoes' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
