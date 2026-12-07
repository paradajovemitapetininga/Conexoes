-- =============================================================================
-- Conexões Polo 1 — CMS, PARTE 1: oficinas como fonte principal do catálogo
-- -----------------------------------------------------------------------------
-- O que esta migration faz
--   1. Acrescenta em public.oficinas as colunas de conteúdo do curso:
--      descricao_curta, descricao, publico_alvo, faixa_etaria, diferencial,
--      o_que_levar, imagem_path, imagem_alt, exige_agendamento,
--      criado_em, atualizado_em.
--   2. Garante status/observacao/ativo em public.horarios.
--   3. Cadastra Violino, Informática e Flauta em oficinas, se ainda não
--      existirem, marcados como exige_agendamento = true (só na 1ª execução).
--   4. Copia para o banco os textos editoriais de curso-conteudo.js, SEM
--      sobrescrever nada que já esteja preenchido (edições do painel vencem).
--
-- Segurança
--   • Idempotente: pode rodar mais de uma vez.
--   • Não apaga tabelas, colunas, registros ou usuários.
--   • Não muda slugs existentes nem políticas de RLS (a leitura pública já
--     cobre as colunas novas; a escrita continua só via admin_executar).
--
-- Execução: Supabase → SQL Editor → colar → Run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Colunas novas em oficinas
-- -----------------------------------------------------------------------------
do $$
declare
    v_primeira_vez boolean;
begin
    -- exige_agendamento só recebe o valor inicial dos 3 cursos na 1ª execução;
    -- depois disso quem manda é o painel.
    v_primeira_vez := not exists (
        select 1 from information_schema.columns
         where table_schema = 'public' and table_name = 'oficinas'
           and column_name = 'exige_agendamento'
    );

    alter table public.oficinas add column if not exists descricao_curta   text;
    alter table public.oficinas add column if not exists descricao         text;
    alter table public.oficinas add column if not exists publico_alvo      text;
    alter table public.oficinas add column if not exists faixa_etaria      text;
    alter table public.oficinas add column if not exists diferencial       text;
    alter table public.oficinas add column if not exists o_que_levar       text;
    alter table public.oficinas add column if not exists imagem_path       text;
    alter table public.oficinas add column if not exists imagem_alt        text;
    alter table public.oficinas add column if not exists exige_agendamento boolean not null default false;
    alter table public.oficinas add column if not exists criado_em         timestamptz not null default now();
    alter table public.oficinas add column if not exists atualizado_em     timestamptz not null default now();

    if v_primeira_vez then
        update public.oficinas
           set exige_agendamento = true
         where slug in ('violino', 'informatica', 'flauta');
    end if;
end;
$$;

comment on column public.oficinas.exige_agendamento is
    'Quando verdadeiro, a página do curso mostra o botão de agendamento pelo WhatsApp em vez da grade de horários.';
comment on column public.oficinas.imagem_path is
    'Caminho do arquivo no bucket catalogo-cursos (Storage). Nunca Base64.';

-- -----------------------------------------------------------------------------
-- 2. Horários: colunas usadas pelo site
-- -----------------------------------------------------------------------------
alter table public.horarios add column if not exists status     text;
alter table public.horarios add column if not exists observacao text;
alter table public.horarios add column if not exists ativo      boolean not null default true;

-- -----------------------------------------------------------------------------
-- 3. atualizado_em automático
-- -----------------------------------------------------------------------------
create or replace function public.oficinas_tocar_atualizado_em()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
    new.atualizado_em := now();
    return new;
end;
$$;

drop trigger if exists trg_oficinas_atualizado_em on public.oficinas;
create trigger trg_oficinas_atualizado_em
    before update on public.oficinas
    for each row execute function public.oficinas_tocar_atualizado_em();

-- -----------------------------------------------------------------------------
-- 4. Cursos de agendamento: garantir que existam em oficinas
-- -----------------------------------------------------------------------------
-- Categorias: Violino → Cultura e Artes; Informática → Educação e Conhecimento
-- (como no texto atual do site). Flauta fica SEM categoria até o administrador
-- escolher uma no painel: nenhuma informação é inventada.
insert into public.oficinas (nome, categoria_id, ativo, exige_agendamento)
select v.nome,
       (select c.id from public.categorias c where c.nome ilike v.categoria limit 1),
       true,
       true
  from (values
        ('Violino',     '%cultura%'),
        ('Informática', '%educa%'),
        ('Flauta',      null)
       ) as v(nome, categoria)
 where not exists (
        select 1 from public.oficinas o where o.slug = public.slugify(v.nome)
 );

-- -----------------------------------------------------------------------------
-- 5. Conteúdo editorial vindo de curso-conteudo.js
-- -----------------------------------------------------------------------------
-- Só preenche campos vazios. O que o painel já gravou nunca é sobrescrito.
update public.oficinas o
   set descricao_curta = coalesce(nullif(btrim(o.descricao_curta), ''), nullif(v.descricao_curta, '')),
       descricao       = coalesce(nullif(btrim(o.descricao), ''),       nullif(v.descricao, '')),
       publico_alvo    = coalesce(nullif(btrim(o.publico_alvo), ''),    nullif(v.publico, '')),
       diferencial     = coalesce(nullif(btrim(o.diferencial), ''),     nullif(v.diferencial, '')),
       o_que_levar     = coalesce(nullif(btrim(o.o_que_levar), ''),     nullif(v.o_que_levar, '')),
       imagem_alt      = coalesce(nullif(btrim(o.imagem_alt), ''),      nullif(v.alt, ''))
  from (values
    ($c$teatro$c$, $c$Teatro no Polo 1, com turmas de manhã e à tarde para quem quer entrar em cena e trabalhar em grupo.$c$, $c$O curso de Teatro pertence à área de Cultura e Artes e se encontra às segundas-feiras em três turmas: 8h, 15h e 16h. Nas aulas você pratica leitura de texto, fala e movimento em grupo, construindo cenas com a turma. É a opção de cena do catálogo, com horários de manhã e de tarde.$c$, null, $c$É o teatro com turmas de manhã e à tarde, enquanto o Teatro juvenil adulto acontece apenas à noite.$c$, null, null),
    ($c$teatro-juvenil-adulto$c$, $c$Teatro para jovens e adultos, com aula única às segundas à noite, das 18h às 19h.$c$, $c$Voltado para jovens e adultos, o Teatro juvenil adulto ocupa a segunda-feira à noite, das 18h às 19h, na área de Cultura e Artes. O trabalho se concentra em texto, interpretação e montagem de cenas para o grupo. É a única turma de teatro do catálogo com horário noturno.$c$, $c$Jovens e adultos$c$, $c$Único curso de teatro com o público de jovens e adultos no nome e com aula somente à noite.$c$, null, null),
    ($c$alongamento$c$, $c$Alongamento com turmas de manhã e à noite, para cuidar da postura e da mobilidade do corpo.$c$, $c$No curso de Alongamento, os alunos desenvolvem a flexibilidade, a mobilidade articular e a postura corporal, promovendo o equilíbrio, a redução do estresse e o bem-estar físico e mental. As aulas são ideais para liberar tensões diárias e revitalizar a energia do corpo. O curso tem turma à quinta de manhã e outra à terça à noite.$c$, null, $c$São duas turmas de alongamento no catálogo — esta, à quinta de manhã e à terça à noite, e o Alongamento Danjeon, de segunda-feira de manhã.$c$, null, $c$Participante executando um alongamento em uma sala de dança.$c$),
    ($c$alongamento-danjeon$c$, $c$Alongamento Danjeon: aula de segunda de manhã com alongamentos guiados no estilo danjeon.$c$, $c$Alongamento Danjeon é a aula de alongamento que roda às segundas-feiras de manhã, das 8h às 9h, na área de Esporte e Lazer. O horário é dedicado a alongamentos no estilo danjeon, com acompanhamento do professor ao longo de toda a turma. É uma opção para alongar o corpo antes do resto do dia, em grupo separado do curso de Alongamento.$c$, null, $c$É a segunda turma de alongamento do catálogo: a Danjeon é de segunda de manhã, e o Alongamento, de quinta de manhã e terça à noite.$c$, null, null),
    ($c$hapkido$c$, $c$Hapkido no Polo 1: turmas de segunda de manhã e quarta à tarde, com a arte marcial coreana.$c$, $c$Hapkido é o curso de arte marcial coreana da Conexões Polo 1 e tem duas turmas: segunda-feira, das 9h às 10h, e quarta-feira, das 16h às 17h. As aulas trabalham os movimentos da modalidade, com chutes, golpes e defesa. Por ter turmas nos dois períodos, dá para encaixar o treino na rotina da manhã ou da tarde.$c$, null, $c$São apenas duas turmas, uma na segunda de manhã e outra na quarta à tarde, para encaixar o treino no turno mais conveniente.$c$, null, null),
    ($c$danca-jazz-iniciante$c$, $c$Dança com estilo Jazz para iniciantes: uma aula por semana, quinta de manhã, às 9h30.$c$, $c$Dança / Jazz iniciante é a turma de entrada no Jazz do Polo 1: uma aula por semana, às quintas-feiras de manhã, das 9h30 às 10h30. O trabalho percorre os passos básicos do estilo, com o grupo acompanhando a música e o ritmo da aula. Quem já tem vivência com dança faz o Jazz intermediário, não esta turma.$c$, null, $c$É a turma inicial do Jazz, enquanto o nível intermediário exige vivência prévia e o Jazz infantojuvenil tem faixa própria.$c$, null, null),
    ($c$jazz-intermediario$c$, $c$Jazz de nível intermediário, para quem já dança e quer aprofundar técnica, giros e saltos.$c$, $c$O curso de Jazz Intermediário é voltado para quem já possui vivência na dança e busca aprimorar sua técnica, musicalização e expressão artística. As aulas exploram coreografias dinâmicas, giros, saltos e a expressividade característica do jazz, promovendo o desenvolvimento técnico, a flexibilidade e a consciência corporal. É a turma de Jazz de nível intermediário, acima do grupo iniciante.$c$, null, $c$É o único Jazz de nível intermediário do catálogo, acima do Jazz iniciante e separado do infantojuvenil.$c$, null, $c$Bailarina executando um salto no meio de uma aula de jazz.$c$),
    ($c$jazz-infantojuvenil$c$, $c$Jazz infantojuvenil: aula de quinta às 16h, com foco no público de crianças e jovens.$c$, $c$O Jazz infantojuvenil é a turma de Jazz para o público de crianças e jovens, com aula às quintas-feiras, das 16h às 17h. O trabalho segue a proposta do estilo na faixa infantojuvenil, com os passos do jazz e as coreografias da turma. Não se confunde com o Jazz iniciante, que é o primeiro contato com o estilo, nem com o intermediário.$c$, $c$Crianças e jovens$c$, $c$É a única turma de Jazz com público infantojuvenil, ao lado do grupo iniciante e do intermediário.$c$, null, null),
    ($c$capoeira$c$, $c$Capoeira no Polo 1: aula de quarta de manhã com ginga, ritmo e expressão cultural.$c$, $c$No curso de Capoeira, os alunos desenvolvem a agilidade, a coordenação motora, o ritmo e a expressão cultural através da ginga e dos movimentos característicos. As aulas estimulam a disciplina, a socialização e o bem-estar físico e mental. A turma é de quarta-feira de manhã, na área de Esporte e Lazer.$c$, null, $c$É a turma de capoeira de quarta-feira de manhã, enquanto o Abadá Capoeira é a aula de terça à tarde.$c$, null, $c$Grupo de capoeira durante uma roda, com alunos de RDC junto à capoeira.$c$),
    ($c$abada-capoeira$c$, $c$Abadá Capoeira: turma de terça à tarde, em aula separada da Capoeira de quarta.$c$, $c$Abadá Capoeira é o curso de capoeira das terças-feiras, das 16h às 17h, na área de Esporte e Lazer. A aula reúne a prática da ginga e do ritmo do estilo, em uma turma própria, com acompanhamento próprio. É uma classe separada da aula de Capoeira, que acontece às quartas de manhã, e as duas têm professores diferentes.$c$, null, $c$É a turma de capoeira de terça à tarde, com professor diferente do curso de Capoeira de quarta-feira de manhã.$c$, null, null),
    ($c$sapateado-juvenil-e-adulto$c$, $c$Sapateado para jovens e adultos, com aula de quinta às 10h45 no Polo 1.$c$, $c$Sapateado juvenil e adulto é uma oficina de Cultura e Artes que se encontra às quintas-feiras, às 10h45. A turma trabalha o gesto do sapateado, o ritmo e a leitura da música, reunindo jovens e adultos na mesma aula. É o único curso dedicado ao sapateado no catálogo do Polo 1.$c$, $c$Jovens e adultos$c$, $c$É o único curso de sapateado do catálogo e reúne jovens e adultos na mesma aula.$c$, null, null),
    ($c$tenis-de-mesa$c$, $c$Tênis de mesa no Polo 1: cinco turmas na semana para aprender a modalidade e jogar.$c$, $c$O curso de Tênis de Mesa ensina técnicas e regras da modalidade, desenvolvendo agilidade, coordenação motora, foco e reflexos rápidos. As aulas promovem o espírito esportivo, a concentração e a saúde física, sendo ideal para todas as idades e estimulando o desenvolvimento pessoal de cada aluno. São cinco turmas espalhadas pela semana, de terça a sexta-feira.$c$, $c$Todas as idades$c$, $c$É o curso de tênis de mesa completo, com cinco turmas, enquanto o Tênis de mesa iniciante é a porta de entrada com aulas de uma hora.$c$, null, $c$Aluno jogando tênis de mesa em uma mesa oficial.$c$),
    ($c$tenis-de-mesa-iniciante$c$, $c$Tênis de mesa para iniciantes: aulas de segunda e quinta às 14h, de uma hora.$c$, $c$Tênis de mesa iniciante é a turma de entrada na modalidade, com aulas de uma hora às segundas-feiras e às quintas-feiras, ambas às 14h. O foco está nos primeiros passos: postura do corpo, movimentos básicos do jogo e as regras da modalidade. É o ponto de partida antes das turmas de Tênis de Mesa, que são mais longas.$c$, null, $c$É a turma inicial da modalidade, com aulas de uma hora, ao contrário das turmas de Tênis de Mesa, que duram de uma a três horas.$c$, null, null),
    ($c$futebol-kids$c$, $c$Futebol Kids: aulas de segunda e quinta às 15h, a turma de futebol das crianças.$c$, $c$O Futebol Kids reúne as duas turmas de futebol infantil do Polo 1: uma às segundas-feiras e outra às quintas-feiras, ambas das 15h às 16h. As aulas têm a bola como centro, na área de Esporte e Lazer. É a porta de entrada das crianças no futebol, separada do Futebol masc., que é a turma dos jovens.$c$, $c$Crianças$c$, $c$É a única turma de futebol para crianças; o Futebol masc. atende os jovens, em outro dia e horário.$c$, null, null),
    ($c$futebol-masc$c$, $c$Futebol masc. para jovens: duas turmas às terças-feiras, às 16h e às 17h.$c$, $c$Futebol masc. é a turma de futebol dos jovens e tem duas aulas às terças-feiras, das 16h às 17h e das 17h às 18h. O trabalho acontece com a bola no centro das atividades, na área de Esporte e Lazer. Fica separada do Futebol Kids, que atende as crianças em outros dias e horários.$c$, $c$Jovens$c$, $c$É a turma de futebol dos jovens, com duas turmas de terça à tarde, enquanto o Futebol Kids atende as crianças.$c$, null, null),
    ($c$desenho$c$, $c$Desenho todas as quartas-feiras, em cinco turmas do começo da manhã até o fim da noite.$c$, $c$Desenho é uma das oficinas com mais opções de horário: todas as quartas-feiras, às 9h, 14h, 16h, 17h e 18h. Cada turma se dedica ao traço e à criação de imagens, com acompanhamento da professora. Como as aulas se encontram em turnos diferentes, dá para escolher o que encaixa na rotina.$c$, null, $c$É a única oficina com cinco turmas na mesma semana, todas às quartas-feiras, da manhã à noite.$c$, null, null),
    ($c$musicalizacao$c$, $c$Musicalização com aulas de quinta em três turnos, para cantar e explorar o mundo dos sons.$c$, $c$Musicalização pertence à área de Educação e Conhecimento e acontece às quintas-feiras em três horários: 9h, 14h e 18h. Nas aulas a turma canta, ouve e experimenta sons, trabalhando ritmo e escuta em grupo. É a oficina de exploração musical do catálogo, diferente do Coral, que se encontra às segundas-feiras.$c$, null, $c$É a única oficina de música realizada em três turnos de quinta-feira, enquanto o Coral é às segundas e a Bateria às terças.$c$, null, null),
    ($c$violao$c$, $c$Violão em três turmas nas sextas-feiras, com aulas às 16h, 17h e 18h.$c$, $c$O curso de Violão pertence à área de Educação e Conhecimento e ocupa as sextas-feiras, em três turmas: 16h, 17h e 18h. Nas aulas se toca em grupo, com tempo para aprender, repetir o que foi visto e tirar dúvidas. É o violão sem nível indicado no nome; as turmas de iniciante infantil, iniciante juvenil e intermediário/avançado ficam separadas.$c$, null, $c$É o único violão do catálogo sem nível no nome, ao lado das turmas de infantil, juvenil, iniciante e intermediário/avançado.$c$, null, null),
    ($c$violao-iniciante-infantil$c$, $c$Violão iniciante para crianças: aulas de segunda e quinta à tarde, na primeira etapa.$c$, $c$Violão iniciante infantil é a porta de entrada do instrumento para as crianças, com aulas de uma hora às segundas-feiras (14h) e às quintas-feiras (15h). O trabalho começa do zero: postura, afinação e os primeiros acordes, com o professor da turma acompanhando cada aluno. Para quem já passou por aqui, o caminho segue para o Violão iniciante juvenil.$c$, $c$Crianças$c$, $c$É o único violão com público infantil, com aulas de uma hora antes do Violão iniciante juvenil.$c$, null, null),
    ($c$violao-iniciante-juvenil$c$, $c$Violão iniciante para jovens: aula de segunda à tarde, no começo da caminhada.$c$, $c$O Violão iniciante juvenil é a turma de violão para quem já é jovem e está começando. A aula acontece às segundas-feiras, das 15h às 16h, e introduz o aluno no instrumento a partir do básico. Quem já domina o início e quer subir de nível faz o Violão intermediário/avançado.$c$, $c$Jovens$c$, $c$É a única turma de violão para jovens, enquanto o infantil atende crianças e o intermediário/avançado não tem faixa definida.$c$, null, null),
    ($c$violao-juvenil-e-adulto-iniciante$c$, $c$Violão para jovens e adultos que estão começando: aula de quinta de manhã, às 10h.$c$, $c$Violão juvenil e adulto iniciante atende quem é jovem ou adulto e quer começar a tocar. A turma se encontra às quintas-feiras de manhã, das 10h às 11h, na área de Educação e Conhecimento. É a porta de entrada do instrumento na faixa juvenil e adulta, diferente do Violão iniciante infantil e do iniciante juvenil. Quem já tem base avança para o Violão intermediário/avançado.$c$, $c$Jovens e adultos$c$, $c$É o único violão que reúne jovens e adultos no mesmo nível iniciante, às quintas de manhã.$c$, null, null),
    ($c$violao-intermediario-avancado$c$, $c$Violão intermediário e avançado para quem já toca: aula de quinta às 16h.$c$, $c$O Violão intermediário/avançado é a turma para quem já tem base no instrumento e quer subir de nível. As aulas acontecem às quintas-feiras, das 16h às 17h, na área de Educação e Conhecimento. É a etapa mais adiantada do violão no catálogo, acima de todas as turmas iniciantes.$c$, null, $c$É o único violão de nível intermediário/avançado do catálogo, acima de todas as turmas iniciantes.$c$, null, null),
    ($c$xadrez$c$, $c$Xadrez com três turmas às terças-feiras, à tarde e à noite, para quem gosta de jogo de tabuleiro.$c$, $c$O Xadrez é uma oficina da área de Educação e Conhecimento com três turmas às terças-feiras: 15h, 18h e 19h. A aula se organiza em torno do jogo de tabuleiro, com as partidas e o estudo de posições. É o único curso de estratégia do catálogo, e o único com turmas à tarde e à noite no mesmo dia.$c$, null, $c$É o único curso de xadrez do catálogo, com três turmas na terça-feira, incluindo a faixa da tarde e da noite.$c$, null, null),
    ($c$ingles$c$, $c$Inglês com duas turmas às quintas-feiras: uma às 17h e outra às 18h.$c$, $c$O curso de Inglês pertence à área de Educação e Conhecimento e tem duas turmas às quintas-feiras, das 17h às 18h e das 18h às 19h. A aula trabalha o idioma em sala, com prática de conversa, vocabulário e escrita no ritmo da turma. São os dois únicos horários de inglês do catálogo, no mesmo dia e em turnos diferentes.$c$, null, $c$É o único curso de idiomas do catálogo, com duas turmas no mesmo dia e em turnos diferentes.$c$, null, null),
    ($c$coral$c$, $c$Coral em três turmas às segundas-feiras, para cantar em grupo e trabalhar afinação.$c$, $c$O Coral é uma oficina de Cultura e Artes com três turmas às segundas-feiras, às 15h, 16h e 17h. O trabalho é de canto em conjunto, com atenção à afinação, ao timbre e à entrada de cada voz no grupo. Diferente da Musicalização, que explora os sons de forma mais livre, aqui a proposta é cantar juntos.$c$, null, $c$É o único coral do catálogo, com três turmas na segunda-feira, enquanto as outras oficinas de música tratam do som de outro jeito.$c$, null, null),
    ($c$bateria$c$, $c$Bateria com seis turmas às terças-feiras, do começo da tarde até o fim da noite.$c$, $c$A Bateria é a oficina de percussão do Polo 1 e funciona às terças-feiras em seis turmas: 14h, 15h, 16h, 17h, 18h e 19h. O tempo da aula é dedicado ao ritmo e à prática da percussão em conjunto, com acompanhamento do professor. É a única oficina de percussão do catálogo e a que ocupa a terça-feira do início da tarde até o fim da noite.$c$, null, $c$É a oficina de percussão do catálogo e a única com seis turmas na mesma noite de terça-feira.$c$, null, null),
    ($c$fanfarra$c$, $c$Fanfarra: uma aula de quinta às 17h, com música e tocadas em conjunto.$c$, $c$A Fanfarra é uma oficina de Cultura e Artes que se encontra às quintas-feiras, das 17h às 18h. Na aula, a turma toca em conjunto, trabalhando música e a organização do som do grupo. É uma oficina de música com horário único no catálogo, diferente do Coral, da Bateria e da Musicalização.$c$, null, $c$É a única Fanfarra do catálogo, com um único horário às quintas às 17h.$c$, null, null),
    ($c$artesanato$c$, $c$Artesanato às terças-feiras, em três turmas à tarde, para criar peças com as mãos.$c$, $c$Artesanato aparece em três turmas às terças-feiras, às 15h, 16h e 17h, dentro da área de Cultura e Artes. O tempo da aula é dedicado à prática do artesanato, com espaço para cada aluno produzir suas peças e trocar ideias com a turma. É a oficina de artesanato sem público específico no nome, ao contrário do Artesanato infantil, que é a turma da noite para crianças.$c$, null, $c$É a oficina de artesanato com três turmas à tarde, separada do Artesanato infantil, que é a turma noturna para crianças.$c$, null, null),
    ($c$artesanato-infantil$c$, $c$Artesanato para crianças: uma turma à noite, segunda-feira, das 18h às 19h.$c$, $c$O Artesanato infantil é a turma da noite para crianças, às segundas-feiras, das 18h às 19h, na área de Cultura e Artes. A aula é dedicada à prática do artesanato com as crianças, com tempo para cada uma produzir suas peças ao longo do horário. É a única turma de artesanato com público infantil e a única que começa às 18h.$c$, $c$Crianças$c$, $c$É a única turma de artesanato marcada como infantil e a única que começa às 18h.$c$, null, null),
    ($c$ballet$c$, $c$Ballet às quintas-feiras, com turmas para crianças de 4 a 5 anos e de 6 a 10 anos.$c$, $c$O Ballet é uma oficina de Cultura e Artes que se encontra às quintas-feiras, com aulas às 14h, 15h e 18h. As turmas são separadas por faixa etária: uma para crianças de 4 a 5 anos e outra para as de 6 a 10 anos. O trabalho percorre os passos básicos do ballet, com atenção à postura e ao uso do corpo.$c$, $c$Crianças de 4 a 5 anos e de 6 a 10 anos$c$, $c$É o único curso do catálogo com faixa etária registrada por turma, ao lado do Ballet juvenil adulto.$c$, null, null),
    ($c$ballet-juvenil-adulto$c$, $c$Ballet para jovens e adultos: aula única de quinta, das 17h às 18h.$c$, $c$O Ballet juvenil adulto é a turma de ballet para jovens e adultos, com aula às quintas-feiras, das 17h às 18h, na área de Cultura e Artes. A aula trabalha os passos do ballet com o grupo de idade, em uma proposta diferente das turmas infantis. É a única turma de ballet voltada a jovens e adultos, enquanto as demais atendem crianças.$c$, $c$Jovens e adultos$c$, $c$É a única turma de ballet para jovens e adultos, às 17h, enquanto as turmas de crianças têm faixas de 4 a 5 e de 6 a 10 anos.$c$, null, null),
    ($c$expressao-corporal-adulto$c$, $c$Expressão corporal para adultos: aula de quinta à noite, das 19h às 20h.$c$, $c$A Expressão corporal adulto é uma oficina de Cultura e Artes que acontece às quintas-feiras, das 19h às 20h. A aula usa o corpo e o gesto como material de trabalho, em um grupo de adultos. É a única oficina de expressão corporal do catálogo e não se confunde com o Ballet juvenil adulto, que trabalha a dança clássica.$c$, $c$Adultos$c$, $c$É a única oficina de expressão corporal do catálogo, enquanto o ballet para maiores trabalha a dança clássica.$c$, null, null)
  ) as v(slug, descricao_curta, descricao, publico, diferencial, o_que_levar, alt)
 where o.slug = v.slug;

-- -----------------------------------------------------------------------------
-- 6. Conferência (rode à parte)
-- -----------------------------------------------------------------------------
--   select nome, slug, ativo, exige_agendamento,
--          descricao_curta is not null as tem_resumo
--     from public.oficinas order by nome;
