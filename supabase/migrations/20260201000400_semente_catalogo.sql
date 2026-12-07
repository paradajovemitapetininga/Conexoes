-- =============================================================================
-- Conexões Polo 1 — CMS, PARTE 2/3: semente do catálogo
-- -----------------------------------------------------------------------------
-- Por que esta migration existe
--   O banco de produção está sem nenhum registro. O site público, até a Parte 3,
--   exibia uma lista fixa de 66 horários guardada no JavaScript (dados.js),
--   que era a única fonte do catálogo em produção. Esta migration devolve ESSES MESMOS
--   dados ao banco — sem inventar nem alterar nenhum conteúdo — para que o catálogo
--   continue igual depois de o banco virar a fonte de verdade.
--
-- O que entra
--   • 3 categorias, 15 professores, 32 cursos e 66 horários.
--   • O texto editorial dos cursos (descrição curta, descrição, público-alvo,
--     diferencial, o que levar e texto alternativo da imagem).
--   • As 4 cores de tema que existiam no curso-conteudo.js.
--   • A faixa etária por curso e por horário (Ballet).
--
-- Procedência
--   Os dados vêm da lista local de referência que estava no site publicado
--   (dados.js) e do arquivo editorial curso-conteudo.js, ambos do repositório
--   antes desta parte do CMS. Nada foi inventado: o que não existia na lista
--   (objetivos, orientações, imagem) fica vazio.
--
-- Observações
--   • O horário '10h45' do Sapateado juvenil e adulto aparece só com o início na
--     lista original. O fim fica igual ao início no banco (para não inventar hora de
--     término) e o site mostra um único horário quando início = fim.
--   • Idempotente: pode rodar mais de uma vez sem duplicar nada.
--
-- Execução: Supabase → SQL Editor → colar → Run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Categorias
-- -----------------------------------------------------------------------------
insert into public.categorias (nome, ativo)
select v.nome, true
  from (values ('Cultura e Artes'), ('Educação e Conhecimento'), ('Esporte e Lazer')) as v(nome)
 where not exists (select 1 from public.categorias c where c.nome = v.nome);

-- -----------------------------------------------------------------------------
-- 2.Professores
-- -----------------------------------------------------------------------------
insert into public.professores (nome, ativo)
select v.nome, true
  from (values ('Caldana'), ('Carolina'), ('Daniele'), ('Felipe'), ('Fernando'), ('Fábio'), ('Grazi'), ('Guilherme Correa'), ('Leandro'), ('Marcos'), ('Negão'), ('Renato'), ('Seme'), ('Silvia'), ('Silvina')) as v(nome)
 where not exists (select 1 from public.professores p where p.nome = v.nome);

-- -----------------------------------------------------------------------------
-- 3. Cursos (oficinas) com o conteúdo editorial
-- -----------------------------------------------------------------------------
insert into public.oficinas (
    nome, slug, categoria_id, descricao_curta, descricao, publico_alvo,
    faixa_etaria, diferencial, o_que_levar, imagem_alt,
    cor_destaque, cor_periodo, cor_vagas, cor_vagas_destaque,
    exige_agendamento, ativo
)
select
    o.nome, o.slug, c.id, o.descricao_curta, o.descricao, o.publico_alvo,
    nullif(o.faixa_etaria, ''), o.diferencial, o.o_que_levar, o.imagem_alt,
    o.cor_destaque, o.cor_periodo, o.cor_vagas, o.cor_vagas_destaque,
    false, true
  from jsonb_to_recordset($c$[
  {
    "nome": "Teatro",
    "slug": "teatro",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Teatro no Polo 1, com turmas de manhã e à tarde para quem quer entrar em cena e trabalhar em grupo.",
    "descricao": "O curso de Teatro pertence à área de Cultura e Artes e se encontra às segundas-feiras em três turmas: 8h, 15h e 16h. Nas aulas você pratica leitura de texto, fala e movimento em grupo, construindo cenas com a turma. É a opção de cena do catálogo, com horários de manhã e de tarde.",
    "publico_alvo": null,
    "diferencial": "É o teatro com turmas de manhã e à tarde, enquanto o Teatro juvenil adulto acontece apenas à noite.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Alongamento Danjeon",
    "slug": "alongamento-danjeon",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Alongamento Danjeon: aula de segunda de manhã com alongamentos guiados no estilo danjeon.",
    "descricao": "Alongamento Danjeon é a aula de alongamento que roda às segundas-feiras de manhã, das 8h às 9h, na área de Esporte e Lazer. O horário é dedicado a alongamentos no estilo danjeon, com acompanhamento do professor ao longo de toda a turma. É uma opção para alongar o corpo antes do resto do dia, em grupo separado do curso de Alongamento.",
    "publico_alvo": null,
    "diferencial": "É a segunda turma de alongamento do catálogo: a Danjeon é de segunda de manhã, e o Alongamento, de quinta de manhã e terça à noite.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Alongamento",
    "slug": "alongamento",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Alongamento com turmas de manhã e à noite, para cuidar da postura e da mobilidade do corpo.",
    "descricao": "No curso de Alongamento, os alunos desenvolvem a flexibilidade, a mobilidade articular e a postura corporal, promovendo o equilíbrio, a redução do estresse e o bem-estar físico e mental. As aulas são ideais para liberar tensões diárias e revitalizar a energia do corpo. O curso tem turma à quinta de manhã e outra à terça à noite.",
    "publico_alvo": null,
    "diferencial": "São duas turmas de alongamento no catálogo — esta, à quinta de manhã e à terça à noite, e o Alongamento Danjeon, de segunda-feira de manhã.",
    "o_que_levar": null,
    "imagem_alt": "Participante executando um alongamento em uma sala de dança.",
    "cor_destaque": "#8a9a70",
    "cor_periodo": "#a9b295",
    "cor_vagas": "#cb9c82",
    "cor_vagas_destaque": "#ce7b4c"
  },
  {
    "nome": "Hapkido",
    "slug": "hapkido",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Hapkido no Polo 1: turmas de segunda de manhã e quarta à tarde, com a arte marcial coreana.",
    "descricao": "Hapkido é o curso de arte marcial coreana da Conexões Polo 1 e tem duas turmas: segunda-feira, das 9h às 10h, e quarta-feira, das 16h às 17h. As aulas trabalham os movimentos da modalidade, com chutes, golpes e defesa. Por ter turmas nos dois períodos, dá para encaixar o treino na rotina da manhã ou da tarde.",
    "publico_alvo": null,
    "diferencial": "São apenas duas turmas, uma na segunda de manhã e outra na quarta à tarde, para encaixar o treino no turno mais conveniente.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Desenho",
    "slug": "desenho",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Desenho todas as quartas-feiras, em cinco turmas do começo da manhã até o fim da noite.",
    "descricao": "Desenho é uma das oficinas com mais opções de horário: todas as quartas-feiras, às 9h, 14h, 16h, 17h e 18h. Cada turma se dedica ao traço e à criação de imagens, com acompanhamento da professora. Como as aulas se encontram em turnos diferentes, dá para escolher o que encaixa na rotina.",
    "publico_alvo": null,
    "diferencial": "É a única oficina com cinco turmas na mesma semana, todas às quartas-feiras, da manhã à noite.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Musicalização",
    "slug": "musicalizacao",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Musicalização com aulas de quinta em três turnos, para cantar e explorar o mundo dos sons.",
    "descricao": "Musicalização pertence à área de Educação e Conhecimento e acontece às quintas-feiras em três horários: 9h, 14h e 18h. Nas aulas a turma canta, ouve e experimenta sons, trabalhando ritmo e escuta em grupo. É a oficina de exploração musical do catálogo, diferente do Coral, que se encontra às segundas-feiras.",
    "publico_alvo": null,
    "diferencial": "É a única oficina de música realizada em três turnos de quinta-feira, enquanto o Coral é às segundas e a Bateria às terças.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Dança / Jazz iniciante",
    "slug": "danca-jazz-iniciante",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Dança com estilo Jazz para iniciantes: uma aula por semana, quinta de manhã, às 9h30.",
    "descricao": "Dança / Jazz iniciante é a turma de entrada no Jazz do Polo 1: uma aula por semana, às quintas-feiras de manhã, das 9h30 às 10h30. O trabalho percorre os passos básicos do estilo, com o grupo acompanhando a música e o ritmo da aula. Quem já tem vivência com dança faz o Jazz intermediário, não esta turma.",
    "publico_alvo": null,
    "diferencial": "É a turma inicial do Jazz, enquanto o nível intermediário exige vivência prévia e o Jazz infantojuvenil tem faixa própria.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Capoeira",
    "slug": "capoeira",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Capoeira no Polo 1: aula de quarta de manhã com ginga, ritmo e expressão cultural.",
    "descricao": "No curso de Capoeira, os alunos desenvolvem a agilidade, a coordenação motora, o ritmo e a expressão cultural através da ginga e dos movimentos característicos. As aulas estimulam a disciplina, a socialização e o bem-estar físico e mental. A turma é de quarta-feira de manhã, na área de Esporte e Lazer.",
    "publico_alvo": null,
    "diferencial": "É a turma de capoeira de quarta-feira de manhã, enquanto o Abadá Capoeira é a aula de terça à tarde.",
    "o_que_levar": null,
    "imagem_alt": "Grupo de capoeira durante uma roda, com alunos de RDC junto à capoeira.",
    "cor_destaque": "#295d47",
    "cor_periodo": "#799184",
    "cor_vagas": "#7b7e83",
    "cor_vagas_destaque": "#c0790c"
  },
  {
    "nome": "Violão juvenil e adulto iniciante",
    "slug": "violao-juvenil-e-adulto-iniciante",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Violão para jovens e adultos que estão começando: aula de quinta de manhã, às 10h.",
    "descricao": "Violão juvenil e adulto iniciante atende quem é jovem ou adulto e quer começar a tocar. A turma se encontra às quintas-feiras de manhã, das 10h às 11h, na área de Educação e Conhecimento. É a porta de entrada do instrumento na faixa juvenil e adulta, diferente do Violão iniciante infantil e do iniciante juvenil. Quem já tem base avança para o Violão intermediário/avançado.",
    "publico_alvo": "Jovens e adultos",
    "diferencial": "É o único violão que reúne jovens e adultos no mesmo nível iniciante, às quintas de manhã.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Tênis de mesa",
    "slug": "tenis-de-mesa",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Tênis de mesa no Polo 1: cinco turmas na semana para aprender a modalidade e jogar.",
    "descricao": "O curso de Tênis de Mesa ensina técnicas e regras da modalidade, desenvolvendo agilidade, coordenação motora, foco e reflexos rápidos. As aulas promovem o espírito esportivo, a concentração e a saúde física, sendo ideal para todas as idades e estimulando o desenvolvimento pessoal de cada aluno. São cinco turmas espalhadas pela semana, de terça a sexta-feira.",
    "publico_alvo": "Todas as idades",
    "diferencial": "É o curso de tênis de mesa completo, com cinco turmas, enquanto o Tênis de mesa iniciante é a porta de entrada com aulas de uma hora.",
    "o_que_levar": null,
    "imagem_alt": "Aluno jogando tênis de mesa em uma mesa oficial.",
    "cor_destaque": "#3e5975",
    "cor_periodo": "#8799af",
    "cor_vagas": "#99a2ab",
    "cor_vagas_destaque": "#e14c05"
  },
  {
    "nome": "Jazz intermediário",
    "slug": "jazz-intermediario",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Jazz de nível intermediário, para quem já dança e quer aprofundar técnica, giros e saltos.",
    "descricao": "O curso de Jazz Intermediário é voltado para quem já possui vivência na dança e busca aprimorar sua técnica, musicalização e expressão artística. As aulas exploram coreografias dinâmicas, giros, saltos e a expressividade característica do jazz, promovendo o desenvolvimento técnico, a flexibilidade e a consciência corporal. É a turma de Jazz de nível intermediário, acima do grupo iniciante.",
    "publico_alvo": null,
    "diferencial": "É o único Jazz de nível intermediário do catálogo, acima do Jazz iniciante e separado do infantojuvenil.",
    "o_que_levar": null,
    "imagem_alt": "Bailarina executando um salto no meio de uma aula de jazz.",
    "cor_destaque": "#366177",
    "cor_periodo": "#acb3bd",
    "cor_vagas": "#6c757e",
    "cor_vagas_destaque": "#c47701"
  },
  {
    "nome": "Sapateado juvenil e adulto",
    "slug": "sapateado-juvenil-e-adulto",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Sapateado para jovens e adultos, com aula de quinta às 10h45 no Polo 1.",
    "descricao": "Sapateado juvenil e adulto é uma oficina de Cultura e Artes que se encontra às quintas-feiras, às 10h45. A turma trabalha o gesto do sapateado, o ritmo e a leitura da música, reunindo jovens e adultos na mesma aula. É o único curso dedicado ao sapateado no catálogo do Polo 1.",
    "publico_alvo": "Jovens e adultos",
    "diferencial": "É o único curso de sapateado do catálogo e reúne jovens e adultos na mesma aula.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Tênis de mesa iniciante",
    "slug": "tenis-de-mesa-iniciante",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Tênis de mesa para iniciantes: aulas de segunda e quinta às 14h, de uma hora.",
    "descricao": "Tênis de mesa iniciante é a turma de entrada na modalidade, com aulas de uma hora às segundas-feiras e às quintas-feiras, ambas às 14h. O foco está nos primeiros passos: postura do corpo, movimentos básicos do jogo e as regras da modalidade. É o ponto de partida antes das turmas de Tênis de Mesa, que são mais longas.",
    "publico_alvo": null,
    "diferencial": "É a turma inicial da modalidade, com aulas de uma hora, ao contrário das turmas de Tênis de Mesa, que duram de uma a três horas.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Bateria",
    "slug": "bateria",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Bateria com seis turmas às terças-feiras, do começo da tarde até o fim da noite.",
    "descricao": "A Bateria é a oficina de percussão do Polo 1 e funciona às terças-feiras em seis turmas: 14h, 15h, 16h, 17h, 18h e 19h. O tempo da aula é dedicado ao ritmo e à prática da percussão em conjunto, com acompanhamento do professor. É a única oficina de percussão do catálogo e a que ocupa a terça-feira do início da tarde até o fim da noite.",
    "publico_alvo": null,
    "diferencial": "É a oficina de percussão do catálogo e a única com seis turmas na mesma noite de terça-feira.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Violão iniciante infantil",
    "slug": "violao-iniciante-infantil",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Violão iniciante para crianças: aulas de segunda e quinta à tarde, na primeira etapa.",
    "descricao": "Violão iniciante infantil é a porta de entrada do instrumento para as crianças, com aulas de uma hora às segundas-feiras (14h) e às quintas-feiras (15h). O trabalho começa do zero: postura, afinação e os primeiros acordes, com o professor da turma acompanhando cada aluno. Para quem já passou por aqui, o caminho segue para o Violão iniciante juvenil.",
    "publico_alvo": "Crianças",
    "diferencial": "É o único violão com público infantil, com aulas de uma hora antes do Violão iniciante juvenil.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Ballet",
    "slug": "ballet",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "4 a 5 anos e 6 a 10 anos",
    "descricao_curta": "Ballet às quintas-feiras, com turmas para crianças de 4 a 5 anos e de 6 a 10 anos.",
    "descricao": "O Ballet é uma oficina de Cultura e Artes que se encontra às quintas-feiras, com aulas às 14h, 15h e 18h. As turmas são separadas por faixa etária: uma para crianças de 4 a 5 anos e outra para as de 6 a 10 anos. O trabalho percorre os passos básicos do ballet, com atenção à postura e ao uso do corpo.",
    "publico_alvo": "Crianças de 4 a 5 anos e de 6 a 10 anos",
    "diferencial": "É o único curso do catálogo com faixa etária registrada por turma, ao lado do Ballet juvenil adulto.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Coral",
    "slug": "coral",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Coral em três turmas às segundas-feiras, para cantar em grupo e trabalhar afinação.",
    "descricao": "O Coral é uma oficina de Cultura e Artes com três turmas às segundas-feiras, às 15h, 16h e 17h. O trabalho é de canto em conjunto, com atenção à afinação, ao timbre e à entrada de cada voz no grupo. Diferente da Musicalização, que explora os sons de forma mais livre, aqui a proposta é cantar juntos.",
    "publico_alvo": null,
    "diferencial": "É o único coral do catálogo, com três turmas na segunda-feira, enquanto as outras oficinas de música tratam do som de outro jeito.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Xadrez",
    "slug": "xadrez",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Xadrez com três turmas às terças-feiras, à tarde e à noite, para quem gosta de jogo de tabuleiro.",
    "descricao": "O Xadrez é uma oficina da área de Educação e Conhecimento com três turmas às terças-feiras: 15h, 18h e 19h. A aula se organiza em torno do jogo de tabuleiro, com as partidas e o estudo de posições. É o único curso de estratégia do catálogo, e o único com turmas à tarde e à noite no mesmo dia.",
    "publico_alvo": null,
    "diferencial": "É o único curso de xadrez do catálogo, com três turmas na terça-feira, incluindo a faixa da tarde e da noite.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Violão iniciante juvenil",
    "slug": "violao-iniciante-juvenil",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Violão iniciante para jovens: aula de segunda à tarde, no começo da caminhada.",
    "descricao": "O Violão iniciante juvenil é a turma de violão para quem já é jovem e está começando. A aula acontece às segundas-feiras, das 15h às 16h, e introduz o aluno no instrumento a partir do básico. Quem já domina o início e quer subir de nível faz o Violão intermediário/avançado.",
    "publico_alvo": "Jovens",
    "diferencial": "É a única turma de violão para jovens, enquanto o infantil atende crianças e o intermediário/avançado não tem faixa definida.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Futebol Kids",
    "slug": "futebol-kids",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Futebol Kids: aulas de segunda e quinta às 15h, a turma de futebol das crianças.",
    "descricao": "O Futebol Kids reúne as duas turmas de futebol infantil do Polo 1: uma às segundas-feiras e outra às quintas-feiras, ambas das 15h às 16h. As aulas têm a bola como centro, na área de Esporte e Lazer. É a porta de entrada das crianças no futebol, separada do Futebol masc., que é a turma dos jovens.",
    "publico_alvo": "Crianças",
    "diferencial": "É a única turma de futebol para crianças; o Futebol masc. atende os jovens, em outro dia e horário.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Artesanato",
    "slug": "artesanato",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Artesanato às terças-feiras, em três turmas à tarde, para criar peças com as mãos.",
    "descricao": "Artesanato aparece em três turmas às terças-feiras, às 15h, 16h e 17h, dentro da área de Cultura e Artes. O tempo da aula é dedicado à prática do artesanato, com espaço para cada aluno produzir suas peças e trocar ideias com a turma. É a oficina de artesanato sem público específico no nome, ao contrário do Artesanato infantil, que é a turma da noite para crianças.",
    "publico_alvo": null,
    "diferencial": "É a oficina de artesanato com três turmas à tarde, separada do Artesanato infantil, que é a turma noturna para crianças.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Futebol masc.",
    "slug": "futebol-masc",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Futebol masc. para jovens: duas turmas às terças-feiras, às 16h e às 17h.",
    "descricao": "Futebol masc. é a turma de futebol dos jovens e tem duas aulas às terças-feiras, das 16h às 17h e das 17h às 18h. O trabalho acontece com a bola no centro das atividades, na área de Esporte e Lazer. Fica separada do Futebol Kids, que atende as crianças em outros dias e horários.",
    "publico_alvo": "Jovens",
    "diferencial": "É a turma de futebol dos jovens, com duas turmas de terça à tarde, enquanto o Futebol Kids atende as crianças.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Violão intermediário / avançado",
    "slug": "violao-intermediario-avancado",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Violão intermediário e avançado para quem já toca: aula de quinta às 16h.",
    "descricao": "O Violão intermediário/avançado é a turma para quem já tem base no instrumento e quer subir de nível. As aulas acontecem às quintas-feiras, das 16h às 17h, na área de Educação e Conhecimento. É a etapa mais adiantada do violão no catálogo, acima de todas as turmas iniciantes.",
    "publico_alvo": null,
    "diferencial": "É o único violão de nível intermediário/avançado do catálogo, acima de todas as turmas iniciantes.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Violão",
    "slug": "violao",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Violão em três turmas nas sextas-feiras, com aulas às 16h, 17h e 18h.",
    "descricao": "O curso de Violão pertence à área de Educação e Conhecimento e ocupa as sextas-feiras, em três turmas: 16h, 17h e 18h. Nas aulas se toca em grupo, com tempo para aprender, repetir o que foi visto e tirar dúvidas. É o violão sem nível indicado no nome; as turmas de iniciante infantil, iniciante juvenil e intermediário/avançado ficam separadas.",
    "publico_alvo": null,
    "diferencial": "É o único violão do catálogo sem nível no nome, ao lado das turmas de infantil, juvenil, iniciante e intermediário/avançado.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Abadá Capoeira",
    "slug": "abada-capoeira",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Abadá Capoeira: turma de terça à tarde, em aula separada da Capoeira de quarta.",
    "descricao": "Abadá Capoeira é o curso de capoeira das terças-feiras, das 16h às 17h, na área de Esporte e Lazer. A aula reúne a prática da ginga e do ritmo do estilo, em uma turma própria, com acompanhamento próprio. É uma classe separada da aula de Capoeira, que acontece às quartas de manhã, e as duas têm professores diferentes.",
    "publico_alvo": null,
    "diferencial": "É a turma de capoeira de terça à tarde, com professor diferente do curso de Capoeira de quarta-feira de manhã.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Jazz infantojuvenil",
    "slug": "jazz-infantojuvenil",
    "categoria": "Esporte e Lazer",
    "faixa_etaria": "",
    "descricao_curta": "Jazz infantojuvenil: aula de quinta às 16h, com foco no público de crianças e jovens.",
    "descricao": "O Jazz infantojuvenil é a turma de Jazz para o público de crianças e jovens, com aula às quintas-feiras, das 16h às 17h. O trabalho segue a proposta do estilo na faixa infantojuvenil, com os passos do jazz e as coreografias da turma. Não se confunde com o Jazz iniciante, que é o primeiro contato com o estilo, nem com o intermediário.",
    "publico_alvo": "Crianças e jovens",
    "diferencial": "É a única turma de Jazz com público infantojuvenil, ao lado do grupo iniciante e do intermediário.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Fanfarra",
    "slug": "fanfarra",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Fanfarra: uma aula de quinta às 17h, com música e tocadas em conjunto.",
    "descricao": "A Fanfarra é uma oficina de Cultura e Artes que se encontra às quintas-feiras, das 17h às 18h. Na aula, a turma toca em conjunto, trabalhando música e a organização do som do grupo. É uma oficina de música com horário único no catálogo, diferente do Coral, da Bateria e da Musicalização.",
    "publico_alvo": null,
    "diferencial": "É a única Fanfarra do catálogo, com um único horário às quintas às 17h.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Ballet juvenil adulto",
    "slug": "ballet-juvenil-adulto",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Ballet para jovens e adultos: aula única de quinta, das 17h às 18h.",
    "descricao": "O Ballet juvenil adulto é a turma de ballet para jovens e adultos, com aula às quintas-feiras, das 17h às 18h, na área de Cultura e Artes. A aula trabalha os passos do ballet com o grupo de idade, em uma proposta diferente das turmas infantis. É a única turma de ballet voltada a jovens e adultos, enquanto as demais atendem crianças.",
    "publico_alvo": "Jovens e adultos",
    "diferencial": "É a única turma de ballet para jovens e adultos, às 17h, enquanto as turmas de crianças têm faixas de 4 a 5 e de 6 a 10 anos.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Inglês",
    "slug": "ingles",
    "categoria": "Educação e Conhecimento",
    "faixa_etaria": "",
    "descricao_curta": "Inglês com duas turmas às quintas-feiras: uma às 17h e outra às 18h.",
    "descricao": "O curso de Inglês pertence à área de Educação e Conhecimento e tem duas turmas às quintas-feiras, das 17h às 18h e das 18h às 19h. A aula trabalha o idioma em sala, com prática de conversa, vocabulário e escrita no ritmo da turma. São os dois únicos horários de inglês do catálogo, no mesmo dia e em turnos diferentes.",
    "publico_alvo": null,
    "diferencial": "É o único curso de idiomas do catálogo, com duas turmas no mesmo dia e em turnos diferentes.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Teatro juvenil adulto",
    "slug": "teatro-juvenil-adulto",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Teatro para jovens e adultos, com aula única às segundas à noite, das 18h às 19h.",
    "descricao": "Voltado para jovens e adultos, o Teatro juvenil adulto ocupa a segunda-feira à noite, das 18h às 19h, na área de Cultura e Artes. O trabalho se concentra em texto, interpretação e montagem de cenas para o grupo. É a única turma de teatro do catálogo com horário noturno.",
    "publico_alvo": "Jovens e adultos",
    "diferencial": "Único curso de teatro com o público de jovens e adultos no nome e com aula somente à noite.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Artesanato infantil",
    "slug": "artesanato-infantil",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Artesanato para crianças: uma turma à noite, segunda-feira, das 18h às 19h.",
    "descricao": "O Artesanato infantil é a turma da noite para crianças, às segundas-feiras, das 18h às 19h, na área de Cultura e Artes. A aula é dedicada à prática do artesanato com as crianças, com tempo para cada uma produzir suas peças ao longo do horário. É a única turma de artesanato com público infantil e a única que começa às 18h.",
    "publico_alvo": "Crianças",
    "diferencial": "É a única turma de artesanato marcada como infantil e a única que começa às 18h.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  },
  {
    "nome": "Expressão corporal adulto",
    "slug": "expressao-corporal-adulto",
    "categoria": "Cultura e Artes",
    "faixa_etaria": "",
    "descricao_curta": "Expressão corporal para adultos: aula de quinta à noite, das 19h às 20h.",
    "descricao": "A Expressão corporal adulto é uma oficina de Cultura e Artes que acontece às quintas-feiras, das 19h às 20h. A aula usa o corpo e o gesto como material de trabalho, em um grupo de adultos. É a única oficina de expressão corporal do catálogo e não se confunde com o Ballet juvenil adulto, que trabalha a dança clássica.",
    "publico_alvo": "Adultos",
    "diferencial": "É a única oficina de expressão corporal do catálogo, enquanto o ballet para maiores trabalha a dança clássica.",
    "o_que_levar": null,
    "imagem_alt": null,
    "cor_destaque": null,
    "cor_periodo": null,
    "cor_vagas": null,
    "cor_vagas_destaque": null
  }
]$c$::jsonb) as o(
        nome text, slug text, categoria text, faixa_etaria text,
        descricao_curta text, descricao text, publico_alvo text,
        diferencial text, o_que_levar text, imagem_alt text,
        cor_destaque text, cor_periodo text, cor_vagas text, cor_vagas_destaque text
    )
  join public.categorias c on c.nome = o.categoria
 where not exists (select 1 from public.oficinas x where x.slug = o.slug);

-- -----------------------------------------------------------------------------
-- 4. Horários
-- -----------------------------------------------------------------------------
insert into public.horarios (
    oficina_id, professor_id, dia_semana, hora_inicio, hora_fim,
    status, faixa_etaria, ativo
)
select
    f.id, p.id, h.dia::smallint, h.inicio::time, h.fim::time,
    'Vagas disponíveis', h.faixa, true
  from jsonb_to_recordset($c$[
  {
    "curso": "teatro",
    "professor": "Silvina",
    "dia": 1,
    "inicio": "08:00",
    "fim": "09:00",
    "faixa": null
  },
  {
    "curso": "alongamento-danjeon",
    "professor": "Marcos",
    "dia": 1,
    "inicio": "08:00",
    "fim": "09:00",
    "faixa": null
  },
  {
    "curso": "alongamento",
    "professor": "Renato",
    "dia": 4,
    "inicio": "08:30",
    "fim": "09:30",
    "faixa": null
  },
  {
    "curso": "hapkido",
    "professor": "Marcos",
    "dia": 1,
    "inicio": "09:00",
    "fim": "10:00",
    "faixa": null
  },
  {
    "curso": "desenho",
    "professor": "Grazi",
    "dia": 3,
    "inicio": "09:00",
    "fim": "10:00",
    "faixa": null
  },
  {
    "curso": "musicalizacao",
    "professor": "Seme",
    "dia": 4,
    "inicio": "09:00",
    "fim": "10:00",
    "faixa": null
  },
  {
    "curso": "danca-jazz-iniciante",
    "professor": "Renato",
    "dia": 4,
    "inicio": "09:30",
    "fim": "10:30",
    "faixa": null
  },
  {
    "curso": "capoeira",
    "professor": "Grazi",
    "dia": 3,
    "inicio": "10:00",
    "fim": "11:00",
    "faixa": null
  },
  {
    "curso": "violao-juvenil-e-adulto-iniciante",
    "professor": "Seme",
    "dia": 4,
    "inicio": "10:00",
    "fim": "11:00",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa",
    "professor": "Felipe",
    "dia": 3,
    "inicio": "10:00",
    "fim": "12:00",
    "faixa": null
  },
  {
    "curso": "jazz-intermediario",
    "professor": "Renato",
    "dia": 4,
    "inicio": "10:30",
    "fim": "11:30",
    "faixa": null
  },
  {
    "curso": "sapateado-juvenil-e-adulto",
    "professor": "Renato",
    "dia": 4,
    "inicio": "10:45",
    "fim": "10:45",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa-iniciante",
    "professor": "Guilherme Correa",
    "dia": 1,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": null
  },
  {
    "curso": "desenho",
    "professor": "Grazi",
    "dia": 3,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": null
  },
  {
    "curso": "musicalizacao",
    "professor": "Seme",
    "dia": 4,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa",
    "professor": "Felipe",
    "dia": 5,
    "inicio": "14:30",
    "fim": "15:30",
    "faixa": null
  },
  {
    "curso": "bateria",
    "professor": "Caldana",
    "dia": 2,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa-iniciante",
    "professor": "Guilherme Correa",
    "dia": 4,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": null
  },
  {
    "curso": "violao-iniciante-infantil",
    "professor": "Fábio",
    "dia": 1,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa",
    "professor": "Felipe",
    "dia": 2,
    "inicio": "14:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "ballet",
    "professor": "Carolina",
    "dia": 4,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": "4 a 5 anos"
  },
  {
    "curso": "coral",
    "professor": "Silvia",
    "dia": 1,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "xadrez",
    "professor": "Fernando",
    "dia": 2,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "violao-iniciante-infantil",
    "professor": "Seme",
    "dia": 1,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "violao-iniciante-juvenil",
    "professor": "Fábio",
    "dia": 1,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "bateria",
    "professor": "Caldana",
    "dia": 1,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "futebol-kids",
    "professor": "Guilherme Correa",
    "dia": 4,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "futebol-kids",
    "professor": "Guilherme Correa",
    "dia": 1,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "artesanato",
    "professor": "Silvia",
    "dia": 2,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "ballet",
    "professor": "Carolina",
    "dia": 4,
    "inicio": "14:00",
    "fim": "15:00",
    "faixa": "6 a 10 anos"
  },
  {
    "curso": "teatro",
    "professor": "Silvina",
    "dia": 1,
    "inicio": "15:00",
    "fim": "16:00",
    "faixa": null
  },
  {
    "curso": "coral",
    "professor": "Silvia",
    "dia": 1,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "futebol-masc",
    "professor": "Guilherme Correa",
    "dia": 2,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "desenho",
    "professor": "Grazi",
    "dia": 3,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "violao-intermediario-avancado",
    "professor": "Seme",
    "dia": 4,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "violao",
    "professor": "Fábio",
    "dia": 5,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "abada-capoeira",
    "professor": "Negão",
    "dia": 2,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "hapkido",
    "professor": "Marcos",
    "dia": 3,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "jazz-infantojuvenil",
    "professor": "Carolina",
    "dia": 4,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa",
    "professor": "Felipe",
    "dia": 5,
    "inicio": "16:30",
    "fim": "18:30",
    "faixa": null
  },
  {
    "curso": "teatro",
    "professor": "Silvina",
    "dia": 1,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "bateria",
    "professor": "Caldana",
    "dia": 1,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "artesanato",
    "professor": "Silvia",
    "dia": 2,
    "inicio": "16:00",
    "fim": "17:00",
    "faixa": null
  },
  {
    "curso": "coral",
    "professor": "Silvia",
    "dia": 1,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "futebol-masc",
    "professor": "Guilherme Correa",
    "dia": 2,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "desenho",
    "professor": "Grazi",
    "dia": 3,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "fanfarra",
    "professor": "Seme",
    "dia": 4,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "violao",
    "professor": "Fábio",
    "dia": 5,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "bateria",
    "professor": "Caldana",
    "dia": 5,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "ballet-juvenil-adulto",
    "professor": "Carolina",
    "dia": 5,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "artesanato",
    "professor": "Silvia",
    "dia": 5,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "ingles",
    "professor": "Daniele",
    "dia": 4,
    "inicio": "17:00",
    "fim": "18:00",
    "faixa": null
  },
  {
    "curso": "tenis-de-mesa",
    "professor": "Felipe",
    "dia": 4,
    "inicio": "17:00",
    "fim": "20:00",
    "faixa": null
  },
  {
    "curso": "teatro-juvenil-adulto",
    "professor": "Silvina",
    "dia": 1,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "artesanato-infantil",
    "professor": "Silvia",
    "dia": 1,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "desenho",
    "professor": "Grazi",
    "dia": 3,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "musicalizacao",
    "professor": "Seme",
    "dia": 4,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "violao",
    "professor": "Fábio",
    "dia": 5,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "bateria",
    "professor": "Caldana",
    "dia": 5,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "ingles",
    "professor": "Daniele",
    "dia": 5,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "alongamento",
    "professor": "Leandro",
    "dia": 2,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "ballet",
    "professor": "Carolina",
    "dia": 2,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": "4 a 5 anos"
  },
  {
    "curso": "xadrez",
    "professor": "Fernando",
    "dia": 2,
    "inicio": "18:00",
    "fim": "19:00",
    "faixa": null
  },
  {
    "curso": "bateria",
    "professor": "Caldana",
    "dia": 2,
    "inicio": "19:00",
    "fim": "19:30",
    "faixa": null
  },
  {
    "curso": "xadrez",
    "professor": "Fernando",
    "dia": 3,
    "inicio": "19:00",
    "fim": "20:00",
    "faixa": null
  },
  {
    "curso": "expressao-corporal-adulto",
    "professor": "Carolina",
    "dia": 4,
    "inicio": "19:00",
    "fim": "20:00",
    "faixa": null
  }
]$c$::jsonb) as h(
        curso text, professor text, dia integer, inicio text, fim text, faixa text
    )
  join public.oficinas f on f.slug = h.curso
  left join public.professores p on p.nome = h.professor
 where not exists (
       select 1 from public.horarios x
        where x.oficina_id = f.id
          and x.dia_semana = h.dia::smallint
          and x.hora_inicio = h.inicio::time
          and x.hora_fim = h.fim::time
 );

-- -----------------------------------------------------------------------------
-- 5. Categoria dos cursos que funcionam mediante agendamento
--
-- A migration 20260201000000 (Parte 1) cadastrou Violino, Informática e
-- Flauta procurando a categoria pelo nome. Naquela momento a tabela
-- categorias ainda estava vazia, então os três ficaram sem categoria.
--
-- Violino e Informática recebem aqui a categoria que o próprio site publica
-- na seção "Sobre" (o texto que está no ar hoje):
--   • Cultura e Artes: Artesanato, Coral, Fanfarra, Musicalização, Teatro,
--     Violão e Violino.
--   • Educação: Informática, Inglês, Desenho e Xadrez.
--
-- Flauta continua SEM categoria de propósito: o site publicado não a cita em
-- nenhuma lista, e a instituição ainda não definiu em qual área ela entra.
-- O painel administrativo permite definir a qualquer momento.
-- -----------------------------------------------------------------------------
update public.oficinas o
   set categoria_id = c.id
  from public.categorias c
 where c.nome = case o.slug
        when 'violino'    then 'Cultura e Artes'
        when 'informatica' then 'Educação e Conhecimento'
        else o.slug
      end
   and o.slug in ('violino', 'informatica');

-- -----------------------------------------------------------------------------
-- 6. Conferência (rode à parte)
-- -----------------------------------------------------------------------------
--   select (select count(*) from public.categorias)   as categorias,
--          (select count(*) from public.professores) as professores,
--          (select count(*) from public.oficinas)     as cursos,
--          (select count(*) from public.horarios)     as horarios;
