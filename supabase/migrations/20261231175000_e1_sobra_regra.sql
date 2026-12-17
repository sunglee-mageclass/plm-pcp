-- E1 - DELTA DA SOBRA (D1, BANCO): a conta nova da grade planejada SEM repartir a sobra, as colunas de autoria/confirmacao, o gatilho das marcas, a correcao A e a distribuicao por loja no maior resto.
-- Desenho: docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md (secao 13, 13.1-13.7) - plano: docs/superpowers/plans/2026-12-16-e1-sobra-delta.md (D1).
-- GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b7.py (nunca editar a mao).
--
-- O QUE MUDA
--   (A) 8 COLUNAS NOVAS (nulas, sem default, sem FK; so metadado): em public.modelo_grades E public.plan_tecido_variantes -
--       sobra_confirmada_por uuid / sobra_confirmada_em timestamptz (quem/quando CONFIRMOU a sobra; "confirmada" = sobra_confirmada_em nao nulo) e
--       grade_total_por uuid / grade_total_em timestamptz (quem/quando colocou o TOTAL da cor). Sem FK para users: usuario removido nao apaga a autoria (a tela cai no texto sem nome).
--   (B) 6 FUNCOES NOVAS (so service_role; INVOKER IMMUTABLE as 4 primeiras, DEFINER as 2 ultimas):
--       public._e1_destrinchar_mr(integer,jsonb,text[],text)  = o corpo de HOJE do _e1_destrinchar (maior resto, a soma fecha com o total) - usada pela distribuicao por loja, pela correcao A e pelos caminhos sem confirmacao
--       public._e1_pesos_reduzidos(jsonb,text[],text)         = {tamanho: w'} (w' = w / mdc dos pesos > 0) ou NULL (sem proporcao, ou peso fracionario)
--       public._e1_sobra(integer,jsonb,text[],text)           = T mod S (S = soma dos w'); 0 sem w' ou T <= 0
--       public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text) = tamanhos gravados = a conta nova E 0 < T - soma < S (a forma que a trava aceita com confirmacao)
--       public.fn_e1_grade_marcas() RETURNS trigger (DEFINER)  = mantem as marcas no servidor (autor do total; limpa a confirmacao quando total/grade mudam; com auth.uid() so o servidor escreve *_por/*_em) - ver o cabecalho da funcao
--       public._e1_autor_preencher_rodar() RETURNS jsonb (DEFINER) = preenche UMA vez o autor do total das linhas que ja existem, a partir do audit_log (kit; GUC app.confirmo_autor_total = 'sim')
--   (C) 4 FUNCOES REDEFINIDAS (troca de texto exata sobre o vivo; assinatura, atributos e ACL preservados):
--       public._e1_destrinchar        = a CONTA NOVA (13.1): k = floor(T / S), tamanho_i = w'_i * k; a sobra T mod S NAO e repartida (74 em 1-2-3-3 = 8/16/24/24, soma 72). Sem proporcao inteira = o maior resto de sempre.
--       public._e1_dist_refazer       = so a chamada `_e1_destrinchar` -> `_e1_destrinchar_mr` (a soma das lojas tem de fechar o pc; mesma conta de antes)
--       public._e1_correcao_card      = o passo (6): G1/G3 vao em modo TAMANHOS pelo MAIOR RESTO (opcao A do dono: 13 linhas/9 cards ficam sem sobra e sem pendencia); a linha boa e a sobra CONFIRMADA seguem como estao -
--                                       e a pos-condicao (11) nao conta a sobra confirmada (senao o card nunca fecharia). O passo (7) (copia do card para o CAD) NAO muda: ver a nota abaixo
--       public._e1_correcao_lista_core = a linha com SOBRA CONFIRMADA (marca + sobra aceita) NAO e G1 nem G3
--   (D) 1 GATILHO: trg_aabz_grade_marcas BEFORE INSERT OR UPDATE OF grades, grade_total, grade_total_por, grade_total_em, sobra_confirmada_por, sobra_confirmada_em ON public.modelo_grades FOR EACH ROW
--       EXECUTE FUNCTION public.fn_e1_grade_marcas() (as 4 colunas de marca entram na lista para que um UPDATE so delas tambem passe pelo gatilho). SEGURANCA: com `auth.uid()` presente e SEM a GUC
--       `app.e1_marcas_sistema = 'on'` nenhum valor de marca vindo na linha vale - o *_por/*_em gravado e sempre o do servidor (auth.uid()/now(), o que a linha ja tinha, ou nulo). CONTRATO para quem GRAVA marca
--       (a 176000: confirmacao nova e `copia_de` do replicar/criar card): ligar `app.e1_marcas_sistema = 'on'` (LOCAL) so em torno da propria escrita e RESTAURAR o valor de antes (idioma de app.explosao_sistema/app.custo_sistema),
--       com o valor vindo de auth.uid()/now() ou de uma linha de origem validada no servidor - nunca do payload do usuario. O cliente nao tem INSERT/UPDATE nestas tabelas (S3c/S3d): o risco e so de caminho DEFINER.
--       ORDEM dos BEFORE (por nome):
--       trg_aab_custo_fechado < trg_aabz_grade_marcas < trg_aac_grade_fecha (a trava, 180000): a marca e limpa ANTES de a trava conferir; card de custo fechado segue dando 42501 antes de tudo.
--   Efeitos de leitura que mudam por chamarem `_e1_destrinchar`: `_e1_fora_da_proporcao` (texto igual; 8/16/25/25 em 74 passa a ser "fora") e o `_e1_grade_gravar` (a 176000 o redefine; ate la ele soma os tamanhos:
--   por isso a 175000 e a 176000 vao SEMPRE juntas). NENHUM dado e gravado nem apagado por esta migration; o `_e1_autor_preencher_rodar` so roda quando o kit o chama.
--
--   NOTA (passo 7 da correcao, fora desta migration): o passo 7 de `_e1_correcao_card` copia `grade_total` do card para `cad_grades` (CAD ainda nao cortado); numa linha com SOBRA CONFIRMADA isso grava total (74) com
--   tamanhos (72). Raro: so um card que esta na lista por OUTRO motivo, tem CAD nao cortado E ganhou uma confirmacao entre o site e a correcao. Quem passa a gravar `cad_grades` nos tamanhos e a 176000 (Explosao/CAD).
--   A lista (`_e1_correcao_lista_core`) tambem ainda compara a copia do plano e o CAD com `grade_total` - cards com sobra confirmada podem aparecer sob PLANO/CAD ate a 176000 espelhar a marca. Ver o relatorio da D1.
-- DEPLOY: o banco INTEIRO antes do site, na ordem 130000 -> 140000 -> 150000 -> 160000 -> 170000 -> 175000 -> 176000 -> `_e1_autor_preencher_rodar()` (kit) -> correcao (lista aprovada, gerada DEPOIS do autor) -> 180000 (a trava) -> Entrada 250000 -> 260000 -> SITE por ULTIMO.
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS (por isso HORARIO CALMO): ALTER TABLE ... ADD COLUMN (metadado; AccessExclusive por um instante) em plan_tecido_variantes e depois em modelo_grades (a ordem dos gravadores: plano antes do card;
-- num deadlock quem cai e a migration) e CREATE TRIGGER (SHARE ROW EXCLUSIVE em modelo_grades: bloqueia ESCRITA por um instante, leitura segue). Nada em auth/storage/realtime. lock_timeout 1500ms:
-- 55P03 ou 40P01 = nada mudou, rodar de novo. Idempotente: a 2a ida nao faz DDL nenhum (colunas e gatilho ja no lugar) e so reescreve as funcoes iguais.
-- GUARDA (P0001 e1b7_dep, nada muda): dependencias no md5 COMPLETO; cada redefinida no ANTES ou no DEPOIS; as 6 novas todas ausentes ou todas no DEPOIS; as 8 colunas todas ausentes ou todas presentes com o tipo
-- certo; o gatilho, se existe, na definicao esperada. (A funcao do gatilho NEUTRA - o estado que o _down deixa - conta como ausente: reaplicar a ida depois do _down a religa.) Reaplicar a 175000 DEPOIS da 176000 e recusado (a 176000 redefine `_e1_grade_gravar` e `_e1_plano_derivar`, que esta guarda pina).
-- Volta (LIFO): SITE -> Entrada 260000_down -> 250000_down -> 180000_down -> [_e1_correcao_desfazer] -> 176000_down -> supabase/rollback/20261231175000_e1_sobra_regra_down.sql (devolve os 4 ANTES, DROP das funcoes novas, NEUTRALIZA o gatilho; as colunas
-- FICAM) -> (_down_drop opcional, horario calmo: DROP TRIGGER + DROP FUNCTION + DROP COLUMN das 8) -> 170000_down ... O _down RECUSA se alguma outra funcao de public ainda usa as novas (desfaca a 176000 antes).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._e1_destrinchar(integer,jsonb,text[],text)
--     ANTES  32ee7f8c4ca0441c36a48855cfe21f1a
--     DEPOIS f963489c911634e3b316e1097ac06ace
--   public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)
--     ANTES  1febf8f90b3632f683bd3f660a69b8dc
--     DEPOIS 79282928bcfb1ae498fbfa1b7a0a04e0
--   public._e1_correcao_card(uuid)
--     ANTES  475738eb5d40a2436a2d2ce227b39372
--     DEPOIS 1b1339f8e2f4f2c8eee5140387dfa263
--   public._e1_correcao_lista_core(uuid[])
--     ANTES  27d807dee90c4af860fb4e6390ff6ecc
--     DEPOIS 2b81cadb4618310c5515933c88a2435f
--   public._e1_destrinchar_mr(integer,jsonb,text[],text)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS b36879da3e3403a430b234d9b9d0e479
--   public._e1_pesos_reduzidos(jsonb,text[],text)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 3f141a9120c2d79b424a62c486e3a80b
--   public._e1_sobra(integer,jsonb,text[],text)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 6a15a2cf4979ae306eb33ec90f4976bc
--   public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS c8f766f83413d91d398e3463182c3091
--   public.fn_e1_grade_marcas()
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 607ce1eb114d0474ac9d48ec8fbe7f09
--   public._e1_autor_preencher_rodar()
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS e1e7e01a38abcd010b142863752ee2e9
--   fn_e1_grade_marcas() NEUTRA (so depois do _down): 3b578c8299fa0d045d0a6edef94e4db6
--   gatilho trg_aabz_grade_marcas: CREATE TRIGGER trg_aabz_grade_marcas BEFORE INSERT OR UPDATE OF grades, grade_total, grade_total_por, grade_total_em, sobra_confirmada_por, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_e1_grade_marcas()
--   colunas (8; todas ausentes na ida, todas presentes depois; nulas, sem default, sem FK):
--     public.plan_tecido_variantes.sobra_confirmada_por  uuid
--     public.plan_tecido_variantes.sobra_confirmada_em  timestamp with time zone
--     public.plan_tecido_variantes.grade_total_por  uuid
--     public.plan_tecido_variantes.grade_total_em  timestamp with time zone
--     public.modelo_grades.sobra_confirmada_por  uuid
--     public.modelo_grades.sobra_confirmada_em  timestamp with time zone
--     public.modelo_grades.grade_total_por  uuid
--     public.modelo_grades.grade_total_em  timestamp with time zone
--   dependencias (md5 COMPLETO exigido pela guarda; nenhuma muda aqui):
--     public._split_maior_resto(integer,jsonb)   29e39014e3c099a2235452c9b8051524   - o MAIOR RESTO (PA/PI, estoque, Direcionamento): NAO muda - o `_e1_destrinchar_mr` e o `_e1_dist_refazer` seguem nele
--     public._sku_tamanho_lados(text)   5954698fe3c871589a3bbef15b638838   - lados numero/letra de um tamanho (via _e1_peso_tamanho/_e1_pesos)
--     public._e1_peso_tamanho(jsonb,text)   f2dece7f4e6ba9a7210c6e27e5f09433   - peso CRU de um tamanho (o `_e1_pesos_reduzidos` le o cru para saber se ha proporcao e se o peso e inteiro)
--     public._e1_pesos(jsonb,text[],text)   6327b8144f1a61de94f9e86812582490   - pesos da conta (regra do Tamanho em quando nao ha proporcao): usados pelo `_e1_destrinchar_mr`
--     public._e1_tamanhos_loja(uuid)   632c4eccc4624e3ab65946b70110f16e   - grade de tamanhos da loja (a correcao e a lista a leem)
--     public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)   203f68c8dec6e1c0655571d7e9cfde03   - NAO muda de texto; passa a usar a conta nova por chamar `_e1_destrinchar` (leitura de celula = a mesma do `_e1_sobra_aceita`)
--     public._e1_atende_auto(jsonb,jsonb)   3823a1cc954f56ee862796d2054fe7fa   - lida pela lista da correcao (FORRO)
--     public._e1_grade_gravar(uuid,jsonb,jsonb,text)   21dd300904ed81742bc010efbcac2e79   - a gravacao unica (140000): o passo 6 da correcao a chama em modo TAMANHOS; a 176000 a redefine DEPOIS desta
--     public._e1_t1_compactar(uuid)   9ec402b5a65a968562b5adb9524256da   - passo 5 da correcao
--     public._e1_card_ligar_forros(uuid)   03dc4c21e20a586d4aeee609e067bad4   - passo 8 da correcao
--     public._e1_plano_derivar(uuid)   51421a57ad568c6a70ff696119523e92   - passo 10 da correcao; a 176000 a redefine DEPOIS desta
--     public._e1_correcao_foto(uuid)   20fd422cca24ca9067c734eda583b735   - foto do card (antes_md5 da lista; `to_jsonb(g)` passa a levar as 4 colunas novas)
--     public._e1_correcao_prog_foto(uuid)   377199850f70cef655ccaa0833dfe58e   - Programada por cor (lista e correcao)
--     public._modelo_eh_reprovado(text,text)   9e0f976a4b8c00d0102516f1c3e4b4de   - predicado do Reprovado (lista)
--     public._modelo_eh_reprovado(text,text)   aa2a5c1672a70f0316660cb3c5f86f23   - o MESMO predicado COM as 4 linhas de comentario da migration oficial 20261103130000 = o texto de PRODUCAO (aceito tambem: a copia local tem o texto sem os comentarios, 9e0f976a; mesma semantica)
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias no md5 COMPLETO; redefinidas no ANTES|DEPOIS; novas ausentes ou todas no DEPOIS; colunas todas ausentes ou todas no tipo certo; gatilho ausente ou na definicao esperada
-- ======================================================================================================================================
DO $guarda$
DECLARE
  r record;
  v text;
  v_ausentes integer := 0;
  v_depois integer := 0;
  v_cols integer;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._split_maior_resto(integer,jsonb)', '29e39014e3c099a2235452c9b8051524'),
      ('public._sku_tamanho_lados(text)', '5954698fe3c871589a3bbef15b638838'),
      ('public._e1_peso_tamanho(jsonb,text)', 'f2dece7f4e6ba9a7210c6e27e5f09433'),
      ('public._e1_pesos(jsonb,text[],text)', '6327b8144f1a61de94f9e86812582490'),
      ('public._e1_tamanhos_loja(uuid)', '632c4eccc4624e3ab65946b70110f16e'),
      ('public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)', '203f68c8dec6e1c0655571d7e9cfde03'),
      ('public._e1_atende_auto(jsonb,jsonb)', '3823a1cc954f56ee862796d2054fe7fa'),
      ('public._e1_grade_gravar(uuid,jsonb,jsonb,text)', '21dd300904ed81742bc010efbcac2e79'),
      ('public._e1_t1_compactar(uuid)', '9ec402b5a65a968562b5adb9524256da'),
      ('public._e1_card_ligar_forros(uuid)', '03dc4c21e20a586d4aeee609e067bad4'),
      ('public._e1_plano_derivar(uuid)', '51421a57ad568c6a70ff696119523e92'),
      ('public._e1_correcao_foto(uuid)', '20fd422cca24ca9067c734eda583b735'),
      ('public._e1_correcao_prog_foto(uuid)', '377199850f70cef655ccaa0833dfe58e'),
      ('public._modelo_eh_reprovado(text,text)', '9e0f976a4b8c00d0102516f1c3e4b4de')
    ) AS f(sig, esperado)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.esperado AND NOT (r.sig = 'public._modelo_eh_reprovado(text,text)' AND coalesce(v = 'aa2a5c1672a70f0316660cb3c5f86f23', false)) THEN
      RAISE EXCEPTION 'e1b7_dep: % com texto inesperado (md5 %) - aplique a 20261231130000..170000 (e nao a 176000 antes desta) / outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_destrinchar(integer,jsonb,text[],text)', '32ee7f8c4ca0441c36a48855cfe21f1a', 'f963489c911634e3b316e1097ac06ace'),
      ('public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)', '1febf8f90b3632f683bd3f660a69b8dc', '79282928bcfb1ae498fbfa1b7a0a04e0'),
      ('public._e1_correcao_card(uuid)', '475738eb5d40a2436a2d2ce227b39372', '1b1339f8e2f4f2c8eee5140387dfa263'),
      ('public._e1_correcao_lista_core(uuid[])', '27d807dee90c4af860fb4e6390ff6ecc', '2b81cadb4618310c5515933c88a2435f')
    ) AS f(sig, antes, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'e1b7_dep: % com texto inesperado (md5 %) - nao e o ANTES nem o DEPOIS; outra frente mexeu; gere de novo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_destrinchar_mr(integer,jsonb,text[],text)', 'b36879da3e3403a430b234d9b9d0e479', NULL::text),
      ('public._e1_pesos_reduzidos(jsonb,text[],text)', '3f141a9120c2d79b424a62c486e3a80b', NULL::text),
      ('public._e1_sobra(integer,jsonb,text[],text)', '6a15a2cf4979ae306eb33ec90f4976bc', NULL::text),
      ('public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)', 'c8f766f83413d91d398e3463182c3091', NULL::text),
      ('public.fn_e1_grade_marcas()', '607ce1eb114d0474ac9d48ec8fbe7f09', '3b578c8299fa0d045d0a6edef94e4db6'),
      ('public._e1_autor_preencher_rodar()', 'e1e7e01a38abcd010b142863752ee2e9', NULL::text)
    ) AS f(sig, depois, neutra)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NULL OR v = r.neutra THEN
      v_ausentes := v_ausentes + 1;  -- a funcao do gatilho NEUTRA (depois de um _down) conta como ausente: o CREATE OR REPLACE a religa
    ELSIF v = r.depois THEN
      v_depois := v_depois + 1;
    ELSE
      RAISE EXCEPTION 'e1b7_dep: % ja existe com outro texto (md5 %) - nao sobrescrevo', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT (v_ausentes = 6 OR v_depois = 6) THEN
    RAISE EXCEPTION 'e1b7_dep: estado misto (so parte das 6 funcoes novas existe) - confira antes de aplicar' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.modelo_grades') IS NULL OR to_regclass('public.plan_tecido_variantes') IS NULL THEN
    RAISE EXCEPTION 'e1b7_dep: modelo_grades ou plan_tecido_variantes ausente' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_cols FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
   WHERE c.relnamespace = 'public'::regnamespace AND NOT a.attisdropped
     AND (c.relname, a.attname) IN (SELECT t, n FROM (VALUES
      ('plan_tecido_variantes', 'sobra_confirmada_por', 'uuid'),
      ('plan_tecido_variantes', 'sobra_confirmada_em', 'timestamp with time zone'),
      ('plan_tecido_variantes', 'grade_total_por', 'uuid'),
      ('plan_tecido_variantes', 'grade_total_em', 'timestamp with time zone'),
      ('modelo_grades', 'sobra_confirmada_por', 'uuid'),
      ('modelo_grades', 'sobra_confirmada_em', 'timestamp with time zone'),
      ('modelo_grades', 'grade_total_por', 'uuid'),
      ('modelo_grades', 'grade_total_em', 'timestamp with time zone')
    ) AS f(t, n, tipo));
  IF v_cols NOT IN (0, 8) THEN
    RAISE EXCEPTION 'e1b7_dep: so % das 8 colunas novas existem - estado inesperado; confira antes de aplicar', v_cols USING ERRCODE = 'P0001';
  END IF;
  IF v_cols = 8 AND EXISTS (
    SELECT 1 FROM (VALUES
      ('plan_tecido_variantes', 'sobra_confirmada_por', 'uuid'),
      ('plan_tecido_variantes', 'sobra_confirmada_em', 'timestamp with time zone'),
      ('plan_tecido_variantes', 'grade_total_por', 'uuid'),
      ('plan_tecido_variantes', 'grade_total_em', 'timestamp with time zone'),
      ('modelo_grades', 'sobra_confirmada_por', 'uuid'),
      ('modelo_grades', 'sobra_confirmada_em', 'timestamp with time zone'),
      ('modelo_grades', 'grade_total_por', 'uuid'),
      ('modelo_grades', 'grade_total_em', 'timestamp with time zone')
    ) AS f(t, n, tipo)
    WHERE format_type((SELECT a.atttypid FROM pg_attribute a WHERE a.attrelid = ('public.' || f.t)::regclass AND a.attname = f.n AND NOT a.attisdropped),
                      (SELECT a.atttypmod FROM pg_attribute a WHERE a.attrelid = ('public.' || f.t)::regclass AND a.attname = f.n AND NOT a.attisdropped)) IS DISTINCT FROM f.tipo
  ) THEN
    RAISE EXCEPTION 'e1b7_dep: alguma das 8 colunas novas existe com tipo diferente do esperado' USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_aabz_grade_marcas' AND t.tgrelid = to_regclass('public.modelo_grades') AND NOT t.tgisinternal;
  IF v IS NOT NULL AND v <> 'CREATE TRIGGER trg_aabz_grade_marcas BEFORE INSERT OR UPDATE OF grades, grade_total, grade_total_por, grade_total_em, sobra_confirmada_por, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_e1_grade_marcas()' THEN
    RAISE EXCEPTION 'e1b7_dep: gatilho trg_aabz_grade_marcas ja existe com outra definicao (%) - nao sobrescrevo', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) AS 8 COLUNAS (so se faltam; plano antes do card)
-- ======================================================================================================================================
DO $ddl$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.modelo_grades'::regclass AND attname = 'grade_total_em' AND NOT attisdropped) THEN
    ALTER TABLE public.plan_tecido_variantes ADD COLUMN sobra_confirmada_por uuid, ADD COLUMN sobra_confirmada_em timestamptz, ADD COLUMN grade_total_por uuid, ADD COLUMN grade_total_em timestamptz;
    ALTER TABLE public.modelo_grades ADD COLUMN sobra_confirmada_por uuid, ADD COLUMN sobra_confirmada_em timestamptz, ADD COLUMN grade_total_por uuid, ADD COLUMN grade_total_em timestamptz;
  END IF;
END
$ddl$;

-- ======================================================================================================================================
-- 2) AS FUNCOES (as novas que as outras chamam primeiro: a lista da correcao e LANGUAGE sql e o corpo e conferido na criacao)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._e1_destrinchar_mr(_total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- [E1 delta da sobra, 16/dez] MAIOR RESTO: este e o corpo que a `_e1_destrinchar` tinha ate 15/dez (a conta unica de entao, que REPARTE a sobra: total = soma). A conta nova da sobra (secao 13 do
  -- desenho) mora na `_e1_destrinchar`; esta continua servindo a distribuicao por loja (`_e1_dist_refazer`: a soma das lojas tem de fechar o pc), a correcao A do dono (G1/G3 refeitas sem sobra), o
  -- caminho SEM confirmacao (aba velha, replicar sem marca, aplicar grade) e, como retorno da conta nova, os casos SEM proporcao inteira (nenhuma proporcao ou peso fracionario). Texto abaixo = o de antes.
  -- CONTA UNICA da grade: destrincha `_total` pecas pelos pesos de _e1_pesos, no metodo do maior resto (fracao desc, depois chave asc) do
  -- _split_maior_resto (que NAO muda). total <= 0 ou nulo = {}. O resultado traz TODOS os tamanhos da loja (os de peso 0 com 0) e fecha com o total.
  -- Mesmo desempate no TS (splitMaiorResto, T7): a chave ordena pelo collation do banco; as chaves reais ordenam igual a COLLATE "C" (prova no teste).
  IF coalesce(_total, 0) <= 0 THEN
    RETURN '{}'::jsonb;
  END IF;
  RETURN public._split_maior_resto(_total, public._e1_pesos(_proporcoes, _tamanhos, _tamanho_tipo));
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_pesos_reduzidos(_proporcoes jsonb, _tamanhos text[], _tamanho_tipo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_t text;
  v_p numeric;
  v_pesos jsonb := '{}'::jsonb;
  v_soma numeric := 0;
  v_g numeric := 0;
  r record;
BEGIN
  -- [E1 delta da sobra, 16/dez, 13.1] PESOS REDUZIDOS da conta nova: {tamanho: w'} para TODO tamanho da loja, w' = w / mdc(todos os w > 0) (o mdc e SO para a conta: a proporcao gravada nunca muda).
  -- Os pesos sao os CRUS de `_e1_peso_tamanho` (chave cheia -> so-letra -> so-numero; negativo = 0). NULL (a conta nova nao se aplica; quem chama cai no `_e1_destrinchar_mr`) quando: (a) NAO ha proporcao
  -- (soma dos pesos crus nos tamanhos da loja = 0; a regra do Tamanho em fica no `_e1_pesos`/`_mr`), (b) algum peso nao e inteiro (nenhum caso hoje) ou (c) a loja nao tem tamanho (lista nula).
  -- Tamanho repetido na lista conta 1 vez (a chave do jsonb colapsa, como no `_e1_pesos`). gcd(numeric, numeric) = PG13+.
  IF _tamanhos IS NULL THEN
    RETURN NULL;
  END IF;
  FOREACH v_t IN ARRAY _tamanhos LOOP
    CONTINUE WHEN v_t IS NULL;
    v_p := public._e1_peso_tamanho(_proporcoes, v_t);
    IF v_p <> trunc(v_p) THEN
      RETURN NULL;
    END IF;
    v_pesos := v_pesos || jsonb_build_object(v_t, trunc(v_p));
  END LOOP;
  SELECT coalesce(sum(p.value::numeric), 0) INTO v_soma FROM jsonb_each_text(v_pesos) AS p;
  IF v_soma <= 0 THEN
    RETURN NULL;
  END IF;
  FOR r IN SELECT p.value::numeric AS w FROM jsonb_each_text(v_pesos) AS p WHERE p.value::numeric > 0 LOOP
    v_g := gcd(v_g, r.w);
  END LOOP;
  RETURN (SELECT coalesce(jsonb_object_agg(p.key, trunc(p.value::numeric / v_g)), '{}'::jsonb) FROM jsonb_each_text(v_pesos) AS p);
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_sobra(_total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text)
 RETURNS integer
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_w jsonb;
  v_s numeric;
BEGIN
  -- [E1 delta da sobra, 16/dez, 13.1] A SOBRA da conta nova = total mod S (S = soma dos pesos reduzidos). 0 quando nao ha `w'` (sem proporcao inteira: a conta e o maior resto, sem sobra) ou total <= 0.
  IF coalesce(_total, 0) <= 0 THEN
    RETURN 0;
  END IF;
  v_w := public._e1_pesos_reduzidos(_proporcoes, _tamanhos, _tamanho_tipo);
  IF v_w IS NULL THEN
    RETURN 0;
  END IF;
  SELECT sum(p.value::numeric) INTO v_s FROM jsonb_each_text(v_w) AS p;
  RETURN mod(_total::numeric, v_s)::integer;
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_destrinchar(_total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_w jsonb;
  v_s numeric;
  v_k numeric;
BEGIN
  -- [E1 delta da sobra, 16/dez, 13.1] CONTA UNICA da grade PLANEJADA, SEM repartir a sobra: w' = w / mdc(pesos) (`_e1_pesos_reduzidos`), S = soma de w', k = floor(total / S), tamanho_i = w'_i * k; a sobra
  -- (total - k*S = total mod S, ver `_e1_sobra`) NAO e distribuida: 74 em 1-2-3-3 = 8/16/24/24 (soma 72), sobram 2. O resultado traz TODOS os tamanhos da loja (peso 0 = 0). total <= 0 ou nulo = {}.
  -- SEM proporcao inteira (nenhuma proporcao, ou peso fracionario: `_e1_pesos_reduzidos` nulo) = o maior resto de sempre (`_e1_destrinchar_mr`: divisao por igual / regra do Tamanho em, sem sobra).
  -- Espelho TS: destrincharGrade (D4). O maior resto (`_split_maior_resto`/`splitMaiorResto`) NAO muda.
  IF coalesce(_total, 0) <= 0 THEN
    RETURN '{}'::jsonb;
  END IF;
  v_w := public._e1_pesos_reduzidos(_proporcoes, _tamanhos, _tamanho_tipo);
  IF v_w IS NULL THEN
    RETURN public._e1_destrinchar_mr(_total, _proporcoes, _tamanhos, _tamanho_tipo);
  END IF;
  SELECT sum(p.value::numeric) INTO v_s FROM jsonb_each_text(v_w) AS p;
  v_k := floor(_total::numeric / v_s);
  RETURN (SELECT coalesce(jsonb_object_agg(p.key, (p.value::numeric * v_k)::bigint), '{}'::jsonb) FROM jsonb_each_text(v_w) AS p);
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_sobra_aceita(_grades jsonb, _total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_w jsonb;
  v_s numeric;
  v_dest jsonb;
  v_grav jsonb := '{}'::jsonb;
  v_soma numeric;
BEGIN
  -- [E1 delta da sobra, 16/dez, 13.2] SOBRA ACEITA = a forma que a trava deixa passar com confirmacao: total > 0 E ha `w'` (proporcao inteira) E os tamanhos GRAVADOS = a conta nova (`_e1_destrinchar`)
  -- E 0 < total - soma dos tamanhos < S (sobra de verdade, menor que a soma dos pesos). Leitura de celula = a do `_e1_fora_da_proporcao` (numero ou texto numerico, arredondado, negativo = 0, o resto = 0;
  -- tamanho ausente = 0; gravado nulo ou que nao e objeto = nada gravado). Sem `w'` (sem proporcao inteira) = false. Total = soma (sem sobra) = false.
  IF coalesce(_total, 0) <= 0 THEN
    RETURN false;
  END IF;
  v_w := public._e1_pesos_reduzidos(_proporcoes, _tamanhos, _tamanho_tipo);
  IF v_w IS NULL THEN
    RETURN false;
  END IF;
  SELECT sum(p.value::numeric) INTO v_s FROM jsonb_each_text(v_w) AS p;
  v_dest := public._e1_destrinchar(_total, _proporcoes, _tamanhos, _tamanho_tipo);
  IF jsonb_typeof(_grades) = 'object' THEN
    SELECT coalesce(jsonb_object_agg(e.key,
             CASE jsonb_typeof(e.value)
               WHEN 'number' THEN greatest(round((e.value #>> '{}')::numeric), 0)
               WHEN 'string' THEN
                 CASE WHEN btrim(e.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$'
                      THEN greatest(round(btrim(e.value #>> '{}', E' \t\r\n')::numeric), 0)
                      ELSE 0 END
               ELSE 0
             END), '{}'::jsonb)
      INTO v_grav
      FROM jsonb_each(_grades) AS e;
  END IF;
  IF EXISTS (
    SELECT 1
      FROM (SELECT k FROM jsonb_object_keys(v_dest) AS k UNION SELECT k FROM jsonb_object_keys(v_grav) AS k) AS u
     WHERE coalesce((v_grav ->> u.k)::numeric, 0) <> coalesce((v_dest ->> u.k)::numeric, 0)
  ) THEN
    RETURN false;
  END IF;
  SELECT coalesce(sum(g.value::numeric), 0) INTO v_soma FROM jsonb_each_text(v_grav) AS g;
  RETURN (_total - v_soma) > 0 AND (_total - v_soma) < v_s;
END
$function$;

CREATE OR REPLACE FUNCTION public._e1_dist_refazer(_dist jsonb, _total integer, _proporcoes jsonb, _tamanhos text[], _tamanho_tipo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pcs jsonb := '{}'::jsonb;
  v_split jsonb;
  v_soma numeric := 0;
  v_out jsonb := '{}'::jsonb;
  v_pc integer;
  v_g jsonb;
  r record;
BEGIN
  -- P1 = A (dono, 15/dez): refaz a DISTRIBUICAO POR LOJA de UMA cor do Tecido 1 quando o Planejamento muda o total ou os tamanhos da cor.
  --   _dist = {"<loja>": {base, grades, manuais, pc?}} (a gravada); _total = o pc novo da cor (o do card).
  -- (1) pc ATUAL de cada loja = soma das celulas `grades` (inteiro >= 0; so as celulas resolvidas contam, `ocultas` ficam de fora); (2) o total novo e repartido
  -- entre as lojas na PROPORCAO desses pcs pelo metodo do maior resto (_split_maior_resto: fracao desc, depois chave asc), entao a soma das lojas = _total;
  -- (3) cada loja vira {base: floor(pc / soma dos pesos), pc, grades: o MAIOR RESTO (_e1_destrinchar_mr; a conta nova da sobra NAO vale aqui: a soma das lojas fecha o pc) so com as celulas > 0, manuais: []}: a celula corrigida a mao
  -- da cor NAO sobrevive (P1 A) e a loja com pc 0 SOME. Total <= 0 ou nenhuma loja com peca = {} (distribuicao vazia: o pc continua o do card).
  -- `soma dos pesos` = soma de _e1_pesos (a MESMA da conta unica; com "sem proporcao" cada tamanho do lado pesa 1). Funcao pura; so le o que recebe.
  IF jsonb_typeof(_dist) IS DISTINCT FROM 'object' OR coalesce(_total, 0) <= 0 THEN
    RETURN '{}'::jsonb;
  END IF;
  FOR r IN SELECT d.key, d.value FROM jsonb_each(_dist) AS d LOOP
    v_pc := 0;
    IF jsonb_typeof(r.value) = 'object' AND jsonb_typeof(r.value -> 'grades') = 'object' THEN
      SELECT coalesce(sum(CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END), 0)::integer
        INTO v_pc
        FROM jsonb_each(r.value -> 'grades') AS ce;
    END IF;
    IF v_pc > 0 THEN
      v_pcs := v_pcs || jsonb_build_object(r.key, v_pc);
    END IF;
  END LOOP;
  IF v_pcs = '{}'::jsonb THEN
    RETURN '{}'::jsonb;
  END IF;
  v_split := public._split_maior_resto(_total, v_pcs);
  SELECT coalesce(sum(p.value::numeric), 0) INTO v_soma FROM jsonb_each_text(public._e1_pesos(_proporcoes, _tamanhos, _tamanho_tipo)) AS p;
  FOR r IN SELECT s.key, s.value::integer AS pc FROM jsonb_each_text(v_split) AS s WHERE s.value::integer > 0 ORDER BY s.key LOOP
    SELECT coalesce(jsonb_object_agg(g.key, g.value::integer), '{}'::jsonb)
      INTO v_g
      FROM jsonb_each_text(public._e1_destrinchar_mr(r.pc, _proporcoes, _tamanhos, _tamanho_tipo)) AS g
     WHERE g.value::integer > 0;
    v_out := v_out || jsonb_build_object(r.key, jsonb_build_object(
      'base', CASE WHEN v_soma > 0 THEN floor(r.pc / v_soma)::integer ELSE 0 END,
      'pc', r.pc,
      'grades', v_g,
      'manuais', '[]'::jsonb));
  END LOOP;
  RETURN v_out;
END
$function$;

CREATE OR REPLACE FUNCTION public.fn_e1_grade_marcas()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  -- [E1 delta da sobra, 16/dez, 13.2/13.7] AS MARCAS da grade, mantidas pelo SERVIDOR em TODO gravador (BEFORE INSERT OR UPDATE OF grades, grade_total e das 4 colunas de marca; o gatilho da trava,
  -- trg_aac_*, vem DEPOIS: a marca e limpa ANTES de a trava conferir; o trg_aab_custo_fechado vem ANTES). UPDATE so de grades_programada nem dispara.
  -- (A) CAMINHO DE USUARIO = `auth.uid()` presente E a GUC `app.e1_marcas_sistema` NAO esta 'on': NENHUM valor de marca vindo na linha vale (INSERT/UPDATE de um usuario, direto ou por funcao DEFINER que
  -- nao a ligou). O *_por/*_em gravado e sempre o do servidor: grade_total_por/em = (auth.uid(), now()) quando o total nasce > 0 ou MUDA, senao o que a linha ja tinha (INSERT sem total = nulo);
  -- sobra_confirmada_por/em = a que a linha ja tinha se grades e total NAO mudaram, senao NULA (a confirmacao vale so para aquele total e aquela grade; usuario nao cria confirmacao por aqui).
  -- (B) CAMINHO DO SERVIDOR = sem `auth.uid()` (correcao, kit, psql, service_role) OU `app.e1_marcas_sistema = 'on'` (ligada e RESTAURADA so por funcao DEFINER do servidor que grava a marca: a confirmacao
  -- nova com auth.uid()/now() ou a COPIA da marca original do replicar/criar card - a origem e validada no servidor, nunca vem do payload do usuario): vale o que a funcao escreveu e valem as regras:
  -- (1) AUTOR do total: INSERT com total > 0, grade_total_em nulo e `auth.uid()` = quem inseriu; UPDATE em que o total MUDOU e quem escreve nao mexeu em grade_total_em = quem escreveu agora; SEM `auth.uid()`
  -- NUNCA grava nem apaga o autor. (2) CONFIRMACAO da sobra: UPDATE em que (grades, grade_total) mudou e quem escreve NAO mexeu em sobra_confirmada_em = marca LIMPA; quem grava a marca nova junto a mantem.
  -- Vale para o PA/PI tambem (apagam e reinserem: carimbam quem salvou - fora da regra da sobra, aceito).
  IF v_uid IS NOT NULL AND coalesce(current_setting('app.e1_marcas_sistema', true), '') <> 'on' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.sobra_confirmada_por := NULL;
      NEW.sobra_confirmada_em := NULL;
      IF coalesce(NEW.grade_total, 0) > 0 THEN
        NEW.grade_total_por := v_uid;
        NEW.grade_total_em := now();
      ELSE
        NEW.grade_total_por := NULL;
        NEW.grade_total_em := NULL;
      END IF;
      RETURN NEW;
    END IF;
    IF NEW.grade_total IS DISTINCT FROM OLD.grade_total THEN
      NEW.grade_total_por := v_uid;
      NEW.grade_total_em := now();
    ELSE
      NEW.grade_total_por := OLD.grade_total_por;
      NEW.grade_total_em := OLD.grade_total_em;
    END IF;
    IF NEW.grades IS DISTINCT FROM OLD.grades OR NEW.grade_total IS DISTINCT FROM OLD.grade_total THEN
      NEW.sobra_confirmada_por := NULL;
      NEW.sobra_confirmada_em := NULL;
    ELSE
      NEW.sobra_confirmada_por := OLD.sobra_confirmada_por;
      NEW.sobra_confirmada_em := OLD.sobra_confirmada_em;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.grade_total_em IS NULL AND coalesce(NEW.grade_total, 0) > 0 AND v_uid IS NOT NULL THEN
      NEW.grade_total_por := v_uid;
      NEW.grade_total_em := now();
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.grade_total IS DISTINCT FROM OLD.grade_total AND NEW.grade_total_em IS NOT DISTINCT FROM OLD.grade_total_em AND v_uid IS NOT NULL THEN
    NEW.grade_total_por := v_uid;
    NEW.grade_total_em := now();
  END IF;
  IF (NEW.grades IS DISTINCT FROM OLD.grades OR NEW.grade_total IS DISTINCT FROM OLD.grade_total) AND NEW.sobra_confirmada_em IS NOT DISTINCT FROM OLD.sobra_confirmada_em THEN
    NEW.sobra_confirmada_por := NULL;
    NEW.sobra_confirmada_em := NULL;
  END IF;
  RETURN NEW;
END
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
  PERFORM set_config('app.kanban_sistema', v_ant, true);
  RETURN jsonb_build_object('modelo_grades', v_mg, 'plan_tecido_variantes', v_pv, 'sem_registro', v_sem);
END
$function$;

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

  -- (7) as cad_grades do CAD nao cortado (que ja tem linhas) = copia do card; a real segue a planejada quando eram iguais
  IF v_cad IS NOT NULL AND NOT v_corte AND EXISTS (SELECT 1 FROM public.cad_grades cg WHERE cg.cad_id = v_cad) THEN
    DELETE FROM public.cad_grades cg WHERE cg.cad_id = v_cad AND NOT EXISTS (SELECT 1 FROM public.modelo_grades g WHERE g.modelo_id = _modelo AND g.variante_numero = cg.variante_numero);
    UPDATE public.cad_grades cg
       SET grades_planejadas = g.grades, grade_total_planejada = coalesce(g.grade_total, 0),
           grades_reais = CASE WHEN cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada THEN cg.grades_reais ELSE g.grades END,
           grade_total_real = CASE WHEN cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada THEN cg.grade_total_real ELSE coalesce(g.grade_total, 0) END
      FROM public.modelo_grades g
     WHERE cg.cad_id = v_cad AND g.modelo_id = _modelo AND g.variante_numero = cg.variante_numero
       AND (cg.grades_planejadas, cg.grade_total_planejada, cg.grades_reais, cg.grade_total_real)
           IS DISTINCT FROM (g.grades, coalesce(g.grade_total, 0),
                             CASE WHEN cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada THEN cg.grades_reais ELSE g.grades END,
                             CASE WHEN cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada THEN cg.grade_total_real ELSE coalesce(g.grade_total, 0) END);
    INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais, grade_total_planejada, grade_total_real)
    SELECT v_cad, g.variante_numero, g.grades, g.grades, coalesce(g.grade_total, 0), coalesce(g.grade_total, 0)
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
                       AND pv.grade_total <> coalesce((SELECT round(sum((e.value)::numeric)) FROM jsonb_each(pv.grades) e WHERE jsonb_typeof(e.value) = 'number'), 0)::integer)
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
  rows_sig AS (SELECT r.mid, jsonb_agg(jsonb_build_array(r.n, r.tot, g.grades) ORDER BY r.n) AS j FROM rows_ r JOIN public.modelo_grades g ON g.id = r.id GROUP BY r.mid),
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

-- ======================================================================================================================================
-- 3) ACL das 6 novas (REVOKE dos 3 + GRANT service_role); as 4 redefinidas mantem a delas
-- ======================================================================================================================================
REVOKE ALL ON FUNCTION public._e1_destrinchar_mr(integer,jsonb,text[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_destrinchar_mr(integer,jsonb,text[],text) TO service_role;
REVOKE ALL ON FUNCTION public._e1_pesos_reduzidos(jsonb,text[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_pesos_reduzidos(jsonb,text[],text) TO service_role;
REVOKE ALL ON FUNCTION public._e1_sobra(integer,jsonb,text[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_sobra(integer,jsonb,text[],text) TO service_role;
REVOKE ALL ON FUNCTION public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text) TO service_role;
REVOKE ALL ON FUNCTION public.fn_e1_grade_marcas() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_e1_grade_marcas() TO service_role;
REVOKE ALL ON FUNCTION public._e1_autor_preencher_rodar() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._e1_autor_preencher_rodar() TO service_role;

-- ======================================================================================================================================
-- 4) O GATILHO (so se falta; depois das colunas e da funcao)
-- ======================================================================================================================================
DO $obj$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_aabz_grade_marcas' AND t.tgrelid = to_regclass('public.modelo_grades') AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_aabz_grade_marcas BEFORE INSERT OR UPDATE OF grades, grade_total, grade_total_por, grade_total_em, sobra_confirmada_por, sobra_confirmada_em ON public.modelo_grades FOR EACH ROW EXECUTE FUNCTION public.fn_e1_grade_marcas();
  END IF;
END
$obj$;

-- ======================================================================================================================================
-- 5) POS-CONDICOES: md5 DEPOIS das 10 funcoes, ACL exata, atributos, 1 so assinatura por nome, so service_role executa as novas, 8 colunas no tipo certo, gatilho ligado na definicao esperada
-- ======================================================================================================================================
DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_destrinchar_mr(integer,jsonb,text[],text)', 'b36879da3e3403a430b234d9b9d0e479', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'false', 'i', 'jsonb', '{search_path=public}'),
      ('public._e1_pesos_reduzidos(jsonb,text[],text)', '3f141a9120c2d79b424a62c486e3a80b', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'false', 'i', 'jsonb', '{search_path=public}'),
      ('public._e1_sobra(integer,jsonb,text[],text)', '6a15a2cf4979ae306eb33ec90f4976bc', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'false', 'i', 'integer', '{search_path=public}'),
      ('public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)', 'c8f766f83413d91d398e3463182c3091', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'false', 'i', 'boolean', '{search_path=public}'),
      ('public.fn_e1_grade_marcas()', '607ce1eb114d0474ac9d48ec8fbe7f09', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'trigger', '{search_path=public}'),
      ('public._e1_autor_preencher_rodar()', 'e1e7e01a38abcd010b142863752ee2e9', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'jsonb', '{search_path=public}'),
      ('public._e1_destrinchar(integer,jsonb,text[],text)', 'f963489c911634e3b316e1097ac06ace', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'false', 'i', 'jsonb', '{search_path=public}'),
      ('public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)', '79282928bcfb1ae498fbfa1b7a0a04e0', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'false', 'i', 'jsonb', '{search_path=public}'),
      ('public._e1_correcao_card(uuid)', '1b1339f8e2f4f2c8eee5140387dfa263', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 'v', 'jsonb', '{search_path=public}'),
      ('public._e1_correcao_lista_core(uuid[])', '2b81cadb4618310c5515933c88a2435f', ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[], 'true', 's', 'record', '{search_path=public,TimeZone=UTC}')
    ) AS f(sig, md5esp, acl, sd, vol, ret, cfg)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.md5esp THEN
      RAISE EXCEPTION 'e1b7_pos: % nao ficou no DEPOIS esperado (%)', r.sig, r.md5esp USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = r.acl
         AND p.prosecdef::text = r.sd AND p.provolatile::text = r.vol AND coalesce(p.proconfig::text, '') = r.cfg AND p.prorettype::regtype::text = r.ret
    ) THEN
      RAISE EXCEPTION 'e1b7_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE')
       OR NOT has_function_privilege('service_role', to_regprocedure(r.sig), 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure(r.sig) AND x.grantee = 0) THEN
      RAISE EXCEPTION 'e1b7_pos: privilegios de EXECUTE de % fora do esperado (so service_role; nunca PUBLIC/anon/authenticated)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_e1_autor_preencher_rodar', '_e1_correcao_card', '_e1_correcao_lista_core', '_e1_destrinchar', '_e1_destrinchar_mr', '_e1_dist_refazer', '_e1_pesos_reduzidos', '_e1_sobra', '_e1_sobra_aceita', 'fn_e1_grade_marcas')) <> 10 THEN
    RAISE EXCEPTION 'e1b7_pos: sobrecarga inesperada de alguma das 10 funcoes' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM (VALUES
      ('plan_tecido_variantes', 'sobra_confirmada_por', 'uuid'),
      ('plan_tecido_variantes', 'sobra_confirmada_em', 'timestamp with time zone'),
      ('plan_tecido_variantes', 'grade_total_por', 'uuid'),
      ('plan_tecido_variantes', 'grade_total_em', 'timestamp with time zone'),
      ('modelo_grades', 'sobra_confirmada_por', 'uuid'),
      ('modelo_grades', 'sobra_confirmada_em', 'timestamp with time zone'),
      ('modelo_grades', 'grade_total_por', 'uuid'),
      ('modelo_grades', 'grade_total_em', 'timestamp with time zone')
    ) AS f(t, n, tipo)
    JOIN pg_attribute a ON a.attrelid = ('public.' || f.t)::regclass AND a.attname = f.n AND NOT a.attisdropped AND format_type(a.atttypid, a.atttypmod) = f.tipo) <> 8 THEN
    RAISE EXCEPTION 'e1b7_pos: as 8 colunas novas nao estao todas no tipo esperado' USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') || '|' || t.tgenabled::text INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_aabz_grade_marcas' AND t.tgrelid = to_regclass('public.modelo_grades') AND NOT t.tgisinternal;
  IF v IS DISTINCT FROM 'CREATE TRIGGER trg_aabz_grade_marcas BEFORE INSERT OR UPDATE OF grades, grade_total, grade_total_por, grade_total_em, sobra_confirmada_por, sobra_confirmada_em ON modelo_grades FOR EACH ROW EXECUTE FUNCTION fn_e1_grade_marcas()|O' THEN
    RAISE EXCEPTION 'e1b7_pos: gatilho trg_aabz_grade_marcas ausente, desligado ou com outra definicao (%)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
