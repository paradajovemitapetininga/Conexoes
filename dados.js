/* =============================================================================
   dados.js — dados e utilitários compartilhados
   Consumido por app.js (catálogo) e curso.js (página de curso).
   -----------------------------------------------------------------------------
   Fonte de verdade (CMS, parte 1)
     • A tabela `oficinas` é a fonte principal dos cursos: um curso publicado
       aparece no site mesmo sem nenhum horário cadastrado.
     • A tabela `horarios` guarda só os horários, ligados ao curso por
       `oficina_id`.
     • Não existe mais lista local de reserva: se o banco falhar, o site diz
       qual foi a falha (conexão, permissão, migration pendente, consulta) em
       vez de exibir dados antigos como se fossem o catálogo atual.
     • Nenhum nome de curso é tratado de forma especial no código. Quem exige
       agendamento é definido pelo campo `oficinas.exige_agendamento`.
   ============================================================================= */

/* --- Configuração do site ------------------------------------------------ */
/* A configuração vive em assets/js/site-config.js (carregado antes deste
   arquivo) para que as chaves e os identificadores de terceiros fiquem
   em um único lugar. Os valores abaixo são apenas a rede de segurança. */
const CONFIG = window.CONEXOES_CONFIG || {};
const SUPABASE_URL = (CONFIG.supabase && CONFIG.supabase.url) || "https://cuameefomltdijuygzoy.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = (CONFIG.supabase && CONFIG.supabase.publishableKey) || "sb_publishable_7lLG9eRfGVc3PKp19b1Ogg_eFnEiORu";

/* --- Cliente único do Supabase -------------------------------------------- */
/* O site cria um só cliente e o reaproveita nas consultas e no Realtime.
   Criar mais de um cliente faz o SDK registrar ouvintes de autenticação
   duplicados. */
let clienteSupabase = null;
function cliente() {
  if (!clienteSupabase && window.supabase && window.supabase.createClient) {
    clienteSupabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  }
  return clienteSupabase;
}
window.conexoesClienteSupabase = cliente;


/* --- Status de vagas ------------------------------------------------------ */
/* Valor mostrado quando o horário não tem status cadastrado no banco. */
const DEFAULT_STATUS = 'Vagas disponíveis';

/* Mensagem exibida quando o curso está publicado mas não tem horários. */
const MENSAGEM_SEM_HORARIOS = 'Horários em atualização. Consulte a unidade para mais informações.';

/* Texto exibido nos cursos que funcionam mediante agendamento. */
const MENSAGEM_AGENDAMENTO = 'Esta atividade funciona mediante agendamento. Entre em contato com nossa equipe pelo WhatsApp para consultar a disponibilidade e combinar um horário.';


/* --- Utilitários de texto e slug ----------------------------------------- */
/* Normaliza um texto para usar em URLs (sem acentos, espaços ou barras). */
const slug = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

/* Slug estável de um curso.
   Quando o curso vem do banco, usamos o slug gravado em `oficinas.slug`:
   ele não muda quando o curso é renomeado, e por isso o endereço publicado
   continua funcionando. Para o catálogo local (sem banco) mantemos a regra
   antiga, baseada no nome. A mesma regra existe no banco
   (public.slugify), então os dois lados produzem o mesmo identificador. */
const courseSlug = (course) => {
  if (course && typeof course === 'object' && course.slug) return String(course.slug);
  return slug(typeof course === 'string' ? course : (course && course.name) || '');
};


function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }

/* --- Imagens do Storage --------------------------------------------------- */
/* As imagens dos cursos ficam no bucket público "catalogo-cursos". O banco
   guarda o CAMINHO (oficinas.imagem_path); a URL é montada aqui.
   A "?v=" com a data de atualização troca a imagem no navegador sem que
   ninguém precise apagar o cache manualmente. */
const BUCKET_IMAGENS = 'catalogo-cursos';
const URL_STORAGE = SUPABASE_URL + '/storage/v1/object/public/' + BUCKET_IMAGENS + '/';

/* Monta a URL pública de uma imagem. Devolve '' quando o curso não tem imagem. */
function urlImagem(caminho, versao) {
  const limpo = String(caminho ?? '').trim();
  if (!limpo) return '';
  const partes = limpo.split('/').map(encodeURIComponent).join('/');
  const base = URL_STORAGE + partes;
  return versao ? base + '?v=' + encodeURIComponent(versao) : base;
}

/* --- Status de vagas ------------------------------------------------------ */
function statusFor(course) { return (course && course.status) || DEFAULT_STATUS; }
function statusClass(status) { return status.toLowerCase().includes('lotad') ? 'status-full' : status.toLowerCase().includes('últ') ? 'status-last' : 'status-open'; }

/* --- Contraste (WCAG 2.2 AA) ---------------------------------------------- */
/* Converte uma cor hexadecimal em luminância relativa (WCAG). */
function luminanciaRelativa(hex) {
  const valor = String(hex || '').trim().replace('#', '');
  const completo = valor.length === 3 ? valor.split('').map(c => c + c).join('') : valor;
  if (!/^[0-9a-f]{6}$/i.test(completo)) return 0;
  const canais = [0, 2, 4].map(i => parseInt(completo.slice(i, i + 2), 16) / 255);
  const linear = canais.map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

/* Razão de contraste entre duas cores (1 a 21). */
function razaoContraste(a, b) {
  const l1 = luminanciaRelativa(a);
  const l2 = luminanciaRelativa(b);
  const claro = Math.max(l1, l2);
  const escuro = Math.min(l1, l2);
  return (claro + 0.05) / (escuro + 0.05);
}

/* Escurece uma cor até ela atingir o contraste mínimo pedido.
   Usado para: (1) o texto do sobretítulo do curso sobre fundo branco e
   (2) o fundo das etiquetas coloridas, que sempre usam texto branco.
   Escurecer preserva a identidade da cor sem ferir o contraste. */
function corComContrasteSeguro(cor, fundo, minimo) {
  const alvo = String(cor || '').trim();
  if (!/^#?[0-9a-f]{3,6}$/i.test(alvo)) return cor;
  let atual = alvo.startsWith('#') ? alvo : `#${alvo}`;
  if (alvo.length === 3 || alvo.length === 4) {
    atual = '#' + alvo.replace('#', '').split('').map(c => c + c).join('');
  }
  const rgb = [1, 3, 5].map(i => parseInt(atual.slice(i, i + 2), 16));
  let fator = 0;
  for (let passo = 0; passo < 60; passo += 1) {
    const misturado = rgb.map(v => Math.round(v * (1 - fator)));
    const hex = '#' + misturado.map(v => v.toString(16).padStart(2, '0')).join('');
    if (razaoContraste(hex, fundo) >= minimo) return hex;
    fator += 0.05;
  }
  return '#000000';
}

/* --- Normalização das linhas do banco ------------------------------------ */
function normalizarCategoria(value) {
  const text = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (text.includes('esporte') || text.includes('sport') || text.includes('lazer')) return 'Esporte e Lazer';
  if (text.includes('cultura') || text.includes('arte')) return 'Cultura e Artes';
  if (text.includes('educacao') || text.includes('education') || text.includes('conhecimento')) return 'Educação e Conhecimento';
  return value || 'Outras atividades';
}
function nomeDia(value) {
  const dias = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  if (typeof value === 'number' || /^[0-9]+$/.test(String(value))) return dias[Number(value)] || String(value);
  return String(value || '—');
}
function formatarHora(value) {
  if (!value) return '';
  const match = String(value).match(/^([0-9]{1,2}):([0-9]{2})/);
  if (!match) return String(value);
  return `${Number(match[1])}h${match[2] === '00' ? '' : match[2]}`;
}
function periodoDaLinha(row) {
  const explicit = String(row.periodo || row.period || '').toLowerCase();
  if (explicit.includes('manhã') || explicit.includes('manha') || explicit.includes('tarde') || explicit.includes('noite')) return explicit;
  const hour = Number(String(row.hora_inicio || '').split(':')[0]);
  if (!Number.isFinite(hour)) return 'horário não informado';
  return hour < 12 ? 'manhã' : hour < 18 ? 'tarde' : 'noite';
}

/* --- Normalização das linhas do banco (CMS) ------------------------------- */
const textoOuVazio = (valor) => String(valor ?? '').trim();

/* Converte uma linha de "oficinas" no formato usado pelo site.
   Tudo o que aparece na página do curso vem daqui: o banco é a fonte de
   verdade e nenhum nome de curso é tratado de forma especial no código. */
function normalizarOficina(row) {
  const caminho = textoOuVazio(row.imagem_path);
  const versao = row.atualizado_em || '';
  return {
    id: row.id,
    slug: textoOuVazio(row.slug) || slug(row.nome),
    name: textoOuVazio(row.nome) || 'Atividade',
    category: normalizarCategoria(row.categorias && row.categorias.nome),
    categoryId: row.categoria_id || null,
    descricaoCurta: textoOuVazio(row.descricao_curta),
    descricao: textoOuVazio(row.descricao),
    objetivos: textoOuVazio(row.objetivos),
    orientacoes: textoOuVazio(row.orientacoes),
    publico: textoOuVazio(row.publico_alvo),
    faixaEtaria: textoOuVazio(row.faixa_etaria),
    diferencial: textoOuVazio(row.diferencial),
    oQueLevar: textoOuVazio(row.o_que_levar),
    imagemPath: caminho,
    imagemAlt: textoOuVazio(row.imagem_alt),
    imagemUrl: urlImagem(caminho, versao),
    exigeAgendamento: row.exige_agendamento === true,
    cores: {
      destaque: textoOuVazio(row.cor_destaque),
      periodo: textoOuVazio(row.cor_periodo),
      vagas: textoOuVazio(row.cor_vagas),
      vagasDestaque: textoOuVazio(row.cor_vagas_destaque)
    },
    atualizadoEm: versao,
    horarios: []
  };
}

/* Converte uma linha de "horarios" no formato usado pelo site. */
function normalizarHorario(row) {
  const professor = row.professores || {};
  const inicio = formatarHora(row.hora_inicio), fim = formatarHora(row.hora_fim);
  /* Quando o fim é igual ao início, a turma não tem hora de término
     informada: mostra um horário único em vez de "10h45–10h45". */
  const tempo = inicio && fim
    ? (inicio === fim ? inicio : `${inicio}–${fim}`)
    : (inicio || fim || 'Horário não informado');
  return {
    id: row.id,
    oficinaId: row.oficina_id,
    professorId: professor.id || row.professor_id || null,
    period: periodoDaLinha(row),
    day: nomeDia(row.dia_semana),
    diaNumero: Number(row.dia_semana),
    horaInicio: row.hora_inicio || '',
    time: tempo,
    instructor: professor.nome || '—',
    status: textoOuVazio(row.status),
    observacao: textoOuVazio(row.observacao),
    faixaEtaria: textoOuVazio(row.faixa_etaria),
    ativo: row.ativo !== false
  };
}

/* Agrupa os horários por oficina_id e devolve os cursos com seus horários.
   Horários de cursos que não estão na lista (arquivados) são ignorados. */
function montarCatalogo(linhasOficinas, linhasHorarios) {
  const porId = new Map();
  (linhasOficinas || []).map(normalizarOficina).forEach(oficina => porId.set(oficina.id, oficina));
  (linhasHorarios || []).map(normalizarHorario).filter(h => h.ativo).forEach(horario => {
    const oficina = porId.get(horario.oficinaId);
    if (oficina) oficina.horarios.push(horario);
  });
  const ordemDia = h => (Number.isFinite(h.diaNumero) ? h.diaNumero : 99);
  porId.forEach(oficina => oficina.horarios.sort((a, b) =>
    ordemDia(a) - ordemDia(b) || String(a.horaInicio).localeCompare(String(b.horaInicio))));
  return Array.from(porId.values()).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/* --- WhatsApp ------------------------------------------------------------- */
/* O número do WhatsApp vive SÓ na configuração central
   (assets/js/site-config.js). Nenhum outro arquivo do site repete o número:
   quem troca o número na configuração troca em todo o lugar. */
function numeroWhatsapp() {
  return ((CONFIG.whatsapp && CONFIG.whatsapp.numero) || '').replace(/[^0-9]/g, '');
}

/* Monta o link do WhatsApp com a mensagem inicial já preenchida. */
function urlWhatsapp(texto) {
  const numero = numeroWhatsapp();
  if (!numero) return '';
  return 'https://wa.me/' + numero + (texto ? '?text=' + encodeURIComponent(texto) : '');
}

/* --- Auxiliares do catálogo (um cartão por curso) ------------------------- */

/* Status do curso: o mais restritivo entre as turmas.
   "Vagas esgotadas" tem prioridade sobre "Últimas vagas", que tem prioridade
   sobre "Vagas disponíveis" — o cartão nunca parece mais disponível do que a
   turma mais urgente. */
function statusDoCurso(curso) {
  const lista = ((curso && curso.horarios) || [])
    .map(h => String(h.status || '').trim())
    .filter(Boolean);
  if (!lista.length) return DEFAULT_STATUS;
  const esgotado = lista.find(s => /lotad|esgotad/i.test(s));
  if (esgotado) return esgotado;
  const ultimas = lista.find(s => /\u00falt|ult/i.test(s));
  if (ultimas) return ultimas;
  return lista[0];
}

/* Professores do curso, sem repetir (a ordem é a dos horários). */
function professoresDoCurso(curso) {
  const nomes = [];
  ((curso && curso.horarios) || []).forEach(h => {
    if (h.instructor && h.instructor !== '\u2014' && nomes.indexOf(h.instructor) === -1) {
      nomes.push(h.instructor);
    }
  });
  return nomes;
}

/* --- Estados da consulta ---------------------------------------------------- */
const MENSAGENS_CATALOGO = {
  vazio: 'Ainda não há cursos publicados no momento. Volte em breve ou consulte a unidade.',
  conexao: 'Não foi possível conectar ao servidor do catálogo. Verifique a sua internet e tente novamente.',
  permissao: 'O servidor recusou a leitura do catálogo (erro de permissão). A equipe técnica precisa revisar as políticas de acesso.',
  migracao: 'O banco de dados ainda não foi atualizado para esta versão do site. A equipe técnica precisa aplicar a migration pendente.',
  consulta: 'Ocorreu um erro ao consultar o catálogo. Tente novamente em instantes.'
};

/* Classifica a falha para mostrar a mensagem certa (e não esconder o problema). */
function classificarErro(erro) {
  const texto = [erro && erro.message, erro && erro.details, erro && erro.hint].filter(Boolean).join(' ');
  const codigo = String((erro && erro.code) || '');
  const status = Number(erro && erro.status);
  if (codigo === '42703' || codigo === 'PGRST204' || codigo === 'PGRST200'
      || /column .* does not exist|could not find .* column|could not find a relationship/i.test(texto)) return 'migracao';
  if (codigo === '42501' || status === 401 || status === 403
      || /permission denied|row-level security|not authorized|invalid api key|jwt/i.test(texto)) return 'permissao';
  if ((erro && erro.name === 'TypeError') || status === 0
      || /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(texto)) return 'conexao';
  return 'consulta';
}

/* --- Consulta do catálogo no Supabase ------------------------------------- */
const COLUNAS_OFICINAS = 'id,nome,slug,descricao_curta,descricao,objetivos,orientacoes,publico_alvo,faixa_etaria,diferencial,o_que_levar,imagem_path,imagem_alt,exige_agendamento,ativo,atualizado_em,categorias(id,nome)';
const COLUNAS_HORARIOS = 'id,oficina_id,professor_id,dia_semana,hora_inicio,hora_fim,status,observacao,faixa_etaria,ativo,professores(id,nome)';

/* Busca o catálogo público. Sempre devolve:
   { estado, mensagem, oficinas, linhas, agendamento, erro }
   estado: 'ok' | 'vazio' | 'conexao' | 'permissao' | 'migracao' | 'consulta'
   Em qualquer estado diferente de 'ok' a lista vem vazia: nunca há dados
   antigos no lugar dos dados do banco. */
async function buscarCatalogo() {
  const falha = (estado, erro) => ({
    estado, mensagem: MENSAGENS_CATALOGO[estado], oficinas: [], linhas: [], agendamento: [], erro: erro || null
  });
  try {
    const db = cliente();
    if (!db) return falha('conexao', new Error('Biblioteca do Supabase indisponível'));
    const [resOficinas, resHorarios] = await Promise.all([
      db.from('oficinas').select(COLUNAS_OFICINAS).eq('ativo', true).order('nome'),
      db.from('horarios').select(COLUNAS_HORARIOS).eq('ativo', true).order('dia_semana')
    ]);
    const erro = resOficinas.error || resHorarios.error;
    if (erro) throw erro;

    const oficinas = montarCatalogo(resOficinas.data, resHorarios.data);
    if (!oficinas.length) return falha('vazio');
    return { estado: 'ok', mensagem: '', oficinas, erro: null };
  } catch (erro) {
    console.error('Falha ao carregar o catálogo do Supabase:', erro);
    return falha(classificarErro(erro), erro);
  }
}

/* Carrega UM curso (e os horários dele) pelo identificador.
   A página do curso usa esta função: não precisa baixar o catálogo inteiro.
   Devolve { estado, mensagem, curso, erro } com os mesmos estados do catálogo:
   'ok' | 'vazio' (não existe) | 'conexao' | 'permissao' | 'migracao' | 'consulta'. */
async function buscarCurso(slugAlvo) {
  const falha = (estado, erro) => ({
    estado, mensagem: MENSAGENS_CATALOGO[estado], curso: null, erro: erro || null
  });
  const alvo = String(slugAlvo || '').trim();
  if (!alvo) return falha('vazio');

  try {
    const db = cliente();
    if (!db) return falha('conexao', new Error('Biblioteca do Supabase indisponível'));

    const resOficina = await db.from('oficinas')
      .select(COLUNAS_OFICINAS)
      .eq('ativo', true)
      .eq('slug', alvo)
      .maybeSingle();

    if (resOficina.error) throw resOficina.error;
    if (!resOficina.data) return falha('vazio');

    const oficina = normalizarOficina(resOficina.data);

    const resHorarios = await db.from('horarios')
      .select(COLUNAS_HORARIOS)
      .eq('oficina_id', oficina.id)
      .eq('ativo', true)
      .order('dia_semana');

    if (resHorarios.error) throw resHorarios.error;

    const horarios = (resHorarios.data || []).map(normalizarHorario).filter(h => h.ativo);
    horarios.sort((a, b) =>
      (a.diaNumero - b.diaNumero) || String(a.horaInicio).localeCompare(String(b.horaInicio)));
    oficina.horarios = horarios;

    return { estado: 'ok', mensagem: '', curso: oficina, erro: null };
  } catch (erro) {
    console.error('Falha ao carregar o curso no Supabase:', erro);
    return falha(classificarErro(erro), erro);
  }
}

/* --- Atualização automática do catálogo (Realtime) ------------------------ */
/* O painel administrativo escreve no mesmo banco. Com o Realtime ligado
   (migration 20260101000200), o site aberto no navegador recebe a mudança
   e redesenha o catálogo — sem publicar uma nova versão do site.
   Se o Realtime não estiver disponível, nada quebra: o site continua
   mostrando os dados da última leitura. */
function assinarAtualizacoes(callback) {
  if (!window.supabase || !window.supabase.createClient) return () => {};
  try {
    const db = cliente();
    if (!db) return () => {};
    const canal = db
      .channel('catalogo-conexoes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'horarios' }, callback)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'oficinas' }, callback)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categorias' }, callback)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'professores' }, callback)
      .subscribe();
    return () => { try { db.removeChannel(canal); } catch (erro) { console.warn('Falha ao fechar o canal:', erro); } };
  } catch (error) {
    console.warn('Realtime indisponível:', error);
    return () => {};
  }
}
