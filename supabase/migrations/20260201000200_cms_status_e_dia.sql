-- =============================================================================
-- Conexões Polo 1 — CMS, PARTE 2: convenções de horário e de status de vagas
-- -----------------------------------------------------------------------------
-- O que esta migration faz
--   Ajusta três restrições da tabela public.horarios que estão em conflito
--   com o que o site, o painel e os testes já usam. Sem esta correção, o
--   painel administrativo NÃO CONSEGUIA salvar um horário em produção.
--
-- 1. dia_semana: 0 = domingo … 6 = sábado
--    A restrição antiga aceitava apenas de 2 a 6 — ou seja, bloqueava
--    domingo (0) e segunda-feira (1). O site (dados.js, função nomeDia), o
--    painel (admin/horarios.html) e os testes usam 0 = domingo. A restrição
--    é que estava errada.
--
-- 2. status de vagas: os rótulos que o painel já oferece
--    A restrição antiga aceitava só 'disponivel', 'sem_vagas' e
--    'indisponivel'. O painel oferece 'Vagas disponíveis', 'Últimas vagas',
--    'Vagas esgotadas', 'Lista de espera' e 'Turma confirmada', e o site
--    mostra o rótulo como está. Gravar qualquer uma dessas opções era
--    recusado pelo banco. Os códigos antigos continuam aceitos, para não
--    quebrar nenhum registro legado.
--
-- 3. hora_fim pode ser igual a hora_inicio
--    Existe uma turma (Sapateado juvenil e adulto, quinta às 10h45) que só
--    tem hora de início — o horário de término não foi informado pela
--    instituição. Com a restrição antiga (fim > início) esse registro não
--    cabia no banco. Agora o site mostra um horário único quando o fim é
--    igual ao início, sem inventar hora de término.
--
-- Observação: o painel continua exigindo hora de término ao cadastrar um
-- horário novo (admin_executar). Esta migration só abre a possibilidade
-- para o caso legítimo de "ainda não informado".
--
-- Idempotente: pode rodar mais de uma vez.
-- Execução: Supabase → SQL Editor → colar → Run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Dia da semana: 0 = domingo … 6 = sábado
-- -----------------------------------------------------------------------------
alter table public.horarios drop constraint if exists horarios_dia_semana_check;
alter table public.horarios add constraint horarios_dia_semana_check
    check (dia_semana >= 0 and dia_semana <= 6);

comment on column public.horarios.dia_semana is
    'Dia da semana: 0 = domingo, 1 = segunda-feira, 2 = terça-feira, 3 = quarta-feira, 4 = quinta-feira, 5 = sexta-feira, 6 = sábado. Mesma convenção do site e do painel.';

-- -----------------------------------------------------------------------------
-- 2. Status de vagas: os rótulos do painel
-- -----------------------------------------------------------------------------
alter table public.horarios drop constraint if exists horarios_status_check;
alter table public.horarios add constraint horarios_status_check
    check (status in (
        'Vagas disponíveis',
        'Últimas vagas',
        'Vagas esgotadas',
        'Lista de espera',
        'Turma confirmada',
        'disponivel',
        'sem_vagas',
        'indisponivel'
    ));

comment on column public.horarios.status is
    'Situação das vagas. Rótulos do painel: Vagas disponíveis, Últimas vagas, Vagas esgotadas, Lista de espera, Turma confirmada.';

-- -----------------------------------------------------------------------------
-- 3. Hora de término pode ser igual à de início (turma sem término informado)
-- -----------------------------------------------------------------------------
alter table public.horarios drop constraint if exists horarios_check;
alter table public.horarios add constraint horarios_check
    check (hora_fim >= hora_inicio);

