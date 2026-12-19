-- EXPLOSAO: LIGA a chave _explosao_semente_vazia() - o card passa a CHEGAR vazio a Explosao ("a separar/a enviar" NULL = ninguem conferiu) (pedido do dono 18/dez/2026, Deploy A3, decisoes E1-E4; spec 12.8, Task 17).
-- E o 2o TEMPO do deploy: roda DEPOIS do SITE novo (o site novo sabe lidar com numero e com vazio; o banco velho transforma null em 0 = "conferi e nao vai" e baixa a planejada).
-- O QUE FAZ: UMA funcao so, CREATE OR REPLACE public._explosao_semente_vazia() de `SELECT false` para `SELECT true` (IMMUTABLE, sem definer, EXECUTE revogado dos 3: o CREATE OR REPLACE guarda a ACL, e a pos-condicao confere).
--   Nenhum dado muda, nenhuma tabela nem outra funcao muda. As 5 funcoes da 430000 leem a chave UMA vez, no DECLARE, a cada chamada: valem na hora (o plano em cache de quem inlinou a constante e refeito pelo Postgres).
--   A partir daqui: card novo na Explosao chega vazio (CAD novo nasce NULL; CAD que ja existia e ainda nao foi enviado tem as 2 colunas esvaziadas, com Auditoria); o Salvar do Sheet e o recebimento do comprado devolvem
--   a conferencia por par e deixam par novo vazio; o envio ao PCP bloqueia linha sem conferencia (420000). Linhas que JA existem com numero ficam como estao (nao ha backfill).
-- GUARDA (P0001, nada muda; a causa certa e a migration a aplicar estao na mensagem):
--   lossg450_dep: a chave so liga com a frente toda no texto de DEPOIS.
--     420000 (md5 exato): as 4 funcoes que ela redefine + os 2 helpers _explosao_exige_conferencia/_explosao_foto. A 420000_down deixa os 3 helpers no catalogo: so o helper nao prova a 420000, por isso as 4 funcoes entram.
--     430000 (md5 exato das 5 funcoes, a versao FECHADA do commit c68132c4 do loss-geral): _salvar_cad_completo_core, _enviar_modelo_para_cad_core, _receber_oc_p_acabado_core, _receber_item_oc_p_acabado_core e
--       _receber_item_oc_importado_core. O texto de antes recusa com "aplique a 430000"; qualquer outro texto recusa como inesperado. ATENCAO: as 2 versoes anteriores da 430000 (1a: Sheet e62dbcf7...; 2a: 6c9fc06f, Sheet 51c1ecc3...)
--       NAO servem - sem a trava do CAD antes da foto e sem a regra do par repetido, voltam as perdas de conferencia. Aplique a versao fechada (Sheet bfdc3724...) e so entao esta.
--     440000 (pelo que ela FAZ): _estoque_aviamento_core tem de baixar so o informado (SUM(COALESCE(ca.quantidade_separar, 0))) e reservar com a perda (_plan_tecido_metros_variante(ma.consumo, ma.loss_percent). O texto de antes
--       baixa a planejada (NULLIF(ca.quantidade_separar, 0)). As outras 2 funcoes da 440000 (extrato e fn_estoque_mov_log) NAO sao conferidas aqui: mudam JUNTO com o core, na mesma migration.
--   lossg450_fn: a propria chave com texto que nao e nem o da 420000 (`SELECT false`, md5 c8ef4d93...) nem o desta migration (`SELECT true`).
-- IDEMPOTENTE: com a chave ja ligada (texto DEPOIS) e a frente no DEPOIS, reaplicar e no-op.
-- TRAVA: so catalogo (CREATE OR REPLACE FUNCTION); nenhuma tabela e travada. Qualquer hora (mas so DEPOIS do site, ver ordem).
-- ORDEM DO DEPLOY (a da frente toda; a 450000 NAO segue a ordem do numero: e SEMPRE a ultima, DEPOIS do SITE):
--   380000 -> 400000 -> 410000 -> 420000 -> 430000 -> 440000 -> 460000 -> 469000 -> 470000 -> 480000 -> 500000 -> 510000 -> SITE -> 450000 (esta).
--   Site novo + banco ANTES da 420000/430000/440000 e PROIBIDO. 450000 antes do SITE tambem: cards chegariam vazios a uma tela velha, que os mostra pre-preenchidos com a necessaria e grava o numero que ninguem conferiu
--   (a aba velha da Explosao recebe `explosao_versao_antiga` e nada grava, mas o Sheet velho nao avisa).
-- ORDEM DE VOLTA (LIFO, o inverso): 450000_down (esta) PRIMEIRO - ANTES de voltar o SITE e de qualquer outro _down - e o SITE logo depois; depois 510000_down -> 500000_down -> 480000_down -> 470000_down -> 469000_down -> 460000_down
--   -> 440000_down -> 430000_down -> 420000_down -> 410000_down -> 400000_down -> 380000_down. A 450000_down para sozinha se a 440000_down fosse parar (baixa de CAD cortado que mudaria): decida ANTES de voltar o site.
--   Com a chave LIGADA, a 420000_down, a 430000_down e a 440000_down RECUSAM (lossg420_down/lossg430_down/lossg440_down: "a chave _explosao_semente_vazia() esta LIGADA - desfaca a 450000 antes").
-- ATENCAO: reaplicar a 430000 com a chave ligada recusa com "aplique a 420000" (a guarda dela compara o texto da chave com o da 420000): a causa REAL e esta migration por cima; desfaca-a (450000_down) e reaplique.
--   Esta migration nao edita a 430000; o aviso fica aqui e no relatorio da tarefa.
-- VOLTA: supabase/rollback/20261231450000_explosao_semente_vazia_liga_down.sql (`SELECT false`, texto exato de antes; NAO apaga dado e avisa por NOTICE quantas linhas NULL ficam). Sem _down_drop: nada foi criado.
--   As linhas NULL que ja existem ficam NULL: o site velho as mostra pre-preenchidas com a necessaria, o portao de envio (420000) segue exigindo conferencia e, com a 440000 viva, a baixa de aviamento conta so o numero informado.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._explosao_semente_vazia()
--     ANTES  c8ef4d938824285d432d758bc9187618
--     DEPOIS 02c5769aace20e3f71f3a57d4c4f397e
-- Dependencias da 420000 (a guarda exige o DEPOIS; nenhuma e criada nem mudada aqui):
--   public._salvar_explosao_aviamento_separar_core(uuid,jsonb)
--     ANTES  8a80a182942dc55f5bdf46de7aa759a0
--     DEPOIS 45552a29b1fa999d3c2f0f9693928b5d
--   public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)
--     ANTES  3eae6b9b7ef286e1eef9956895b1dd25
--     DEPOIS efbd6567dff7f7d503bb1b0faa84aa45
--   public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)
--     ANTES  c64e79a7bb2fb8aafcf7e297fafa4940
--     DEPOIS d7849ee9f7515a4bce1fef719df8dde4
--   public.baixar_estoque_tecido_corte(uuid,integer)
--     ANTES  599d3e6fee1c6876aefdbec6777fbc4b
--     DEPOIS 479cdb6b622619c568872ec6de81f556
--   public._explosao_exige_conferencia(uuid)
--     DEPOIS 70222ae64c9b27e090ddc01c9c5116ef
--   public._explosao_foto(uuid)
--     DEPOIS 52f69902910b991d225a346997f8cfb1
-- Dependencias da 430000 (versao fechada c68132c4; a guarda exige o DEPOIS):
--   public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)
--     ANTES  7a44c25fd9c0dbc24f47ba6ac19b4647
--     DEPOIS bfdc37242949bbdfe027edadad6bede9
--   public._enviar_modelo_para_cad_core(uuid,text,text)
--     ANTES  8127c96945953e4147af4687c051ddc6
--     DEPOIS 104866f446b359076106a92c9235e08d
--   public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)
--     ANTES  632059dd1005b5932e4490fb5ed11574
--     DEPOIS 27f6ff6e3cfacc1cb4e8faf2f8ef9771
--   public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)
--     ANTES  61928b34ac82136a45eb04928cb309ed
--     DEPOIS 280b9e268b2c6928862f9ad001d6f01d
--   public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)
--     ANTES  c7cc50cf15d81ef673b2422d4b0698dd
--     DEPOIS 214fe15acd25bb6135e571d0918fed96
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
  src text;
BEGIN
  -- a chave: tem de existir (420000) e estar no texto de antes (`SELECT false`) ou no desta migration (`SELECT true`)
  v := md5(pg_get_functiondef(to_regprocedure('public._explosao_semente_vazia()')));
  IF v IS NULL THEN
    RAISE EXCEPTION 'lossg450_dep: public._explosao_semente_vazia() nao existe - aplique a 420000 antes (ordem: 420000 -> 430000 -> 440000 -> SITE -> 450000); nada mudou' USING ERRCODE = 'P0001';
  END IF;
  IF v IS DISTINCT FROM 'c8ef4d938824285d432d758bc9187618' AND v IS DISTINCT FROM '02c5769aace20e3f71f3a57d4c4f397e' THEN
    RAISE EXCEPTION 'lossg450_fn: a chave _explosao_semente_vazia() com texto inesperado (md5 %) - outra frente mexeu; gere de novo; nada mudou', v USING ERRCODE = 'P0001';
  END IF;

  -- 420000 (md5 exato): as 4 funcoes + os 2 helpers (so o helper nao prova a 420000: a 420000_down os deixa no catalogo)
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_explosao_aviamento_separar_core(uuid,jsonb)', '8a80a182942dc55f5bdf46de7aa759a0', '45552a29b1fa999d3c2f0f9693928b5d'),
      ('public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)', '3eae6b9b7ef286e1eef9956895b1dd25', 'efbd6567dff7f7d503bb1b0faa84aa45'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'c64e79a7bb2fb8aafcf7e297fafa4940', 'd7849ee9f7515a4bce1fef719df8dde4'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '599d3e6fee1c6876aefdbec6777fbc4b', '479cdb6b622619c568872ec6de81f556'),
      ('public._explosao_exige_conferencia(uuid)', NULL, '70222ae64c9b27e090ddc01c9c5116ef'),
      ('public._explosao_foto(uuid)', NULL, '52f69902910b991d225a346997f8cfb1')
    ) AS t(sig, antes, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT DISTINCT FROM r.depois THEN
      CONTINUE;
    ELSIF v IS NULL THEN
      RAISE EXCEPTION 'lossg450_dep: % nao existe - aplique a 420000 antes (ordem: 420000 -> 430000 -> 440000 -> SITE -> 450000); nada mudou', r.sig USING ERRCODE = 'P0001';
    ELSIF v IS NOT DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'lossg450_dep: % ainda esta no texto de antes - aplique a 420000 antes (ordem: 420000 -> 430000 -> 440000 -> SITE -> 450000); nada mudou', r.sig USING ERRCODE = 'P0001';
    ELSE
      RAISE EXCEPTION 'lossg450_dep: % com texto inesperado (md5 %) - outra frente mexeu por cima da 420000; gere de novo; nada mudou', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  -- 430000 (md5 exato, versao FECHADA c68132c4): as 5 funcoes que ela redefine
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', '7a44c25fd9c0dbc24f47ba6ac19b4647', 'bfdc37242949bbdfe027edadad6bede9'),
      ('public._enviar_modelo_para_cad_core(uuid,text,text)', '8127c96945953e4147af4687c051ddc6', '104866f446b359076106a92c9235e08d'),
      ('public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)', '632059dd1005b5932e4490fb5ed11574', '27f6ff6e3cfacc1cb4e8faf2f8ef9771'),
      ('public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)', '61928b34ac82136a45eb04928cb309ed', '280b9e268b2c6928862f9ad001d6f01d'),
      ('public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)', 'c7cc50cf15d81ef673b2422d4b0698dd', '214fe15acd25bb6135e571d0918fed96')
    ) AS t(sig, antes, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT DISTINCT FROM r.depois THEN
      CONTINUE;
    ELSIF v IS NULL THEN
      RAISE EXCEPTION 'lossg450_dep: % nao existe - aplique a 430000 antes (ordem: 420000 -> 430000 -> 440000 -> SITE -> 450000); nada mudou', r.sig USING ERRCODE = 'P0001';
    ELSIF v IS NOT DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'lossg450_dep: % ainda esta no texto de antes - aplique a 430000 antes (ordem: 420000 -> 430000 -> 440000 -> SITE -> 450000); nada mudou', r.sig USING ERRCODE = 'P0001';
    ELSE
      RAISE EXCEPTION 'lossg450_dep: % com texto inesperado (md5 %) - pode ser uma versao ANTERIOR da 430000 (sem a trava do CAD antes da foto e sem a regra do par repetido) ou outra frente por cima; aplique a versao fechada (c68132c4) da 430000 antes; nada mudou', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  -- 440000 (pelo que ela FAZ): o core de aviamento baixa so o informado e reserva com a perda
  IF to_regprocedure('public._estoque_aviamento_core(uuid)') IS NULL THEN
    RAISE EXCEPTION 'lossg450_dep: public._estoque_aviamento_core(uuid) nao existe - aplique a 440000 antes (ordem: 420000 -> 430000 -> 440000 -> SITE -> 450000); nada mudou' USING ERRCODE = 'P0001';
  END IF;
  SELECT p.prosrc INTO src FROM pg_proc p WHERE p.oid = to_regprocedure('public._estoque_aviamento_core(uuid)');
  IF strpos(src, 'SUM(COALESCE(ca.quantidade_separar, 0))') = 0 OR strpos(src, '_plan_tecido_metros_variante(ma.consumo, ma.loss_percent') = 0 THEN
    IF strpos(src, 'NULLIF(ca.quantidade_separar') > 0 THEN
      RAISE EXCEPTION 'lossg450_dep: public._estoque_aviamento_core(uuid) ainda esta no texto de antes (a baixa cairia na planejada) - aplique a 440000 antes (ordem: 420000 -> 430000 -> 440000 -> SITE -> 450000); nada mudou' USING ERRCODE = 'P0001';
    END IF;
    RAISE EXCEPTION 'lossg450_dep: public._estoque_aviamento_core(uuid) com texto inesperado (nao baixa so o informado nem reserva com a perda) - outra frente mexeu por cima da 440000; gere de novo; nada mudou' USING ERRCODE = 'P0001';
  END IF;

  -- ACL/atributos da chave de ANTES: a pos-condicao exige a MESMA (CREATE OR REPLACE guarda; aqui se prova)
  PERFORM set_config('app.lossg450_antes', (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure('public._explosao_semente_vazia()')), true);
END
$guarda$;

-- a chave (texto canonico do catalogo)
CREATE OR REPLACE FUNCTION public._explosao_semente_vazia()
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$ SELECT true $function$;

DO $pos$
DECLARE
  r record;
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._explosao_semente_vazia()'))) IS DISTINCT FROM '02c5769aace20e3f71f3a57d4c4f397e' THEN
    RAISE EXCEPTION 'lossg450_pos: a chave nao ficou no texto esperado' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure('public._explosao_semente_vazia()')) IS DISTINCT FROM current_setting('app.lossg450_antes', true) THEN
    RAISE EXCEPTION 'lossg450_pos: ACL/atributos da chave mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._explosao_semente_vazia()', 'EXECUTE') OR has_function_privilege('authenticated', 'public._explosao_semente_vazia()', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure('public._explosao_semente_vazia()') AND x.grantee = 0) THEN
    RAISE EXCEPTION 'lossg450_pos: a chave ficou executavel por anon/authenticated/PUBLIC' USING ERRCODE = 'P0001';
  END IF;
  IF public._explosao_semente_vazia() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'lossg450_pos: a chave _explosao_semente_vazia() tem de devolver true' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_explosao_semente_vazia') <> 1 THEN
    RAISE EXCEPTION 'lossg450_pos: sobrecarga inesperada da chave' USING ERRCODE = 'P0001';
  END IF;
  -- as 6 dependencias da 420000 e as 5 da 430000 seguem no DEPOIS (esta migration so troca a chave)
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_explosao_aviamento_separar_core(uuid,jsonb)', '45552a29b1fa999d3c2f0f9693928b5d'),
      ('public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)', 'efbd6567dff7f7d503bb1b0faa84aa45'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'd7849ee9f7515a4bce1fef719df8dde4'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '479cdb6b622619c568872ec6de81f556'),
      ('public._explosao_exige_conferencia(uuid)', '70222ae64c9b27e090ddc01c9c5116ef'),
      ('public._explosao_foto(uuid)', '52f69902910b991d225a346997f8cfb1'),
      ('public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', 'bfdc37242949bbdfe027edadad6bede9'),
      ('public._enviar_modelo_para_cad_core(uuid,text,text)', '104866f446b359076106a92c9235e08d'),
      ('public._receber_oc_p_acabado_core(uuid,jsonb,jsonb)', '27f6ff6e3cfacc1cb4e8faf2f8ef9771'),
      ('public._receber_item_oc_p_acabado_core(uuid,uuid,jsonb,jsonb,integer)', '280b9e268b2c6928862f9ad001d6f01d'),
      ('public._receber_item_oc_importado_core(uuid,uuid,jsonb,jsonb,jsonb,integer)', '214fe15acd25bb6135e571d0918fed96')
    ) AS t(sig, depois)
  LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'lossg450_pos: % mudou (esta migration so troca a chave)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RAISE NOTICE 'lossg450: chave _explosao_semente_vazia() LIGADA - a partir daqui os cards chegam vazios a Explosao ("a separar/a enviar" NULL = ninguem conferiu); o envio ao PCP bloqueia linha sem conferencia';
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
