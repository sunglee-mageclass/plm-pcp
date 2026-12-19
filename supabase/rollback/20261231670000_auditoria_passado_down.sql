-- Volta da 20261231670000_auditoria_passado: zera as 5 colunas (verbo, rotulo, modelo_id, origem, motivo) SO das linhas de audit_log que a passagem do passado preencheu (as marcadas em
-- audit_passado_marca) e apaga as marcas. Linha NOVA (gravada com verbo pelo fn_audit) nunca tem marca: nao e tocada. user_id, user_nome, dados, descricao e created_at nunca foram mexidos.
-- As 3 funcoes e a tabela de marcas FICAM (inertes; a ida pode rodar de novo). Para apagar tudo: o _down_drop.sql, DEPOIS deste.
-- Sem marcas = no-op quase de graca. Sem confirmacao (GUC): o que a volta zera e so o que a ida preencheu, e a ida refaz. Idempotente.
-- ATENCAO: tudo numa transacao so. Com MUITAS marcas (centenas de milhares) prefira o kit chamando `SELECT public._audit_passado_desfazer(2000);` ate devolver 0 (cada chamada e uma transacao curta);
-- este arquivo faz o mesmo laco, de uma vez. Se uma marca estiver travada por outra sessao o laco para (audg670d_travadas) e NADA muda: rode de novo quando a outra sessao terminar.
-- NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $volta$
DECLARE
  v_resta bigint;
  v_antes bigint;
BEGIN
  IF to_regprocedure('public._audit_passado_desfazer(integer)') IS NULL OR to_regclass('public.audit_passado_marca') IS NULL THEN
    RAISE NOTICE 'audg670d: a passagem do passado nao esta instalada; nada a desfazer';
    RETURN;
  END IF;
  SELECT count(*) INTO v_resta FROM public.audit_passado_marca;
  WHILE v_resta > 0 LOOP
    v_antes := v_resta;
    v_resta := public._audit_passado_desfazer(20000);
    IF v_resta >= v_antes THEN
      RAISE EXCEPTION 'audg670d_travadas: % marca(s) travada(s) por outra sessao; nada foi mudado - rode de novo depois', v_resta USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$volta$;

COMMIT;
