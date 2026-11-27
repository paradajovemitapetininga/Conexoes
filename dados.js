/* =============================================================================
   dados.js — dados e utilitários compartilhados
   Consumido por app.js (catálogo) e curso.js (página de curso).
   Mantém em um único lugar a lista local de referência, as regras de status
   de vagas e a consulta de leitura ao Supabase.
   -----------------------------------------------------------------------------
   Fonte de verdade
     O banco (Supabase) é a fonte de verdade do catálogo: o painel administrativo
     escreve nas tabelas `horarios`, `oficinas`, `categorias` e `professores` e
     o site público lê exatamente os mesmos registros. A lista local abaixo é
     apenas a rede de segurança usada quando o Supabase está indisponível —
     nenhuma informação é inventada.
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

/* --- Status de vagas ------------------------------------------------------ */
/* Atualize os valores abaixo quando a instituição confirmar as vagas. */
const STATUS_OVERRIDES = {
  // Exemplo: 'teatro|manhã|segunda-feira': 'Últimas vagas'
};
const DEFAULT_STATUS = 'Vagas disponíveis';

/* --- Oficinas com agendamento via WhatsApp (sem horários no banco) ------- */
const BOOKING_WORKSHOPS = ['Violino', 'Informática', 'Flauta'];

/* --- Catálogo local de referência (fallback quando o Supabase falha) ------ */
const courses = [
  ['Teatro','Cultura e Artes','manhã','segunda-feira','8h–9h','Silvina'],['Alongamento Danjeon','Esporte e Lazer','manhã','segunda-feira','8h–9h','Marcos'],['Alongamento','Esporte e Lazer','manhã','quinta-feira','8h30–9h30','Renato'],['Hapkido','Esporte e Lazer','manhã','segunda-feira','9h–10h','Marcos'],['Desenho','Educação e Conhecimento','manhã','quarta-feira','9h–10h','Grazi'],['Musicalização','Educação e Conhecimento','manhã','quinta-feira','9h–10h','Seme'],['Dança / Jazz iniciante','Esporte e Lazer','manhã','quinta-feira','9h30–10h30','Renato'],['Capoeira','Esporte e Lazer','manhã','quarta-feira','10h–11h','Grazi'],['Violão juvenil e adulto iniciante','Educação e Conhecimento','manhã','quinta-feira','10h–11h','Seme'],['Tênis de mesa','Esporte e Lazer','manhã','quarta-feira','10h–12h','Felipe'],['Jazz intermediário','Esporte e Lazer','manhã','quinta-feira','10h30–11h30','Renato'],['Sapateado juvenil e adulto','Cultura e Artes','manhã','quinta-feira','10h45','Renato'],
  ['Tênis de mesa iniciante','Esporte e Lazer','tarde','segunda-feira','14h–15h','Guilherme Correa'],['Desenho','Educação e Conhecimento','tarde','quarta-feira','14h–15h','Grazi'],['Musicalização','Educação e Conhecimento','tarde','quinta-feira','14h–15h','Seme'],['Tênis de mesa','Esporte e Lazer','tarde','sexta-feira','14h30–15h30','Felipe'],['Bateria','Educação e Conhecimento','tarde','terça-feira','14h–15h','Caldana'],['Tênis de mesa iniciante','Esporte e Lazer','tarde','quinta-feira','14h–15h','Guilherme Correa'],['Violão iniciante infantil','Educação e Conhecimento','tarde','segunda-feira','14h–15h','Fábio'],['Tênis de mesa','Esporte e Lazer','tarde','terça-feira','14h–16h','Felipe'],['Ballet','Cultura e Artes','tarde','quinta-feira','14h–15h','Carolina','4 a 5 anos'],['Coral','Cultura e Artes','tarde','segunda-feira','15h–16h','Silvia'],['Xadrez','Educação e Conhecimento','tarde','terça-feira','15h–16h','Fernando'],['Violão iniciante infantil','Educação e Conhecimento','tarde','segunda-feira','15h–16h','Seme'],['Violão iniciante juvenil','Educação e Conhecimento','tarde','segunda-feira','15h–16h','Fábio'],['Bateria','Educação e Conhecimento','tarde','segunda-feira','15h–16h','Caldana'],['Futebol Kids','Esporte e Lazer','tarde','quinta-feira','15h–16h','Guilherme Correa'],['Futebol Kids','Esporte e Lazer','tarde','segunda-feira','15h–16h','Guilherme Correa'],['Artesanato','Cultura e Artes','tarde','terça-feira','15h–16h','Silvia'],['Ballet','Cultura e Artes','tarde','quinta-feira','14h–15h','Carolina','6 a 10 anos'],['Teatro','Cultura e Artes','tarde','segunda-feira','15h–16h','Silvina'],['Coral','Cultura e Artes','tarde','segunda-feira','16h–17h','Silvia'],['Futebol masc.','Esporte e Lazer','tarde','terça-feira','16h–17h','Guilherme Correa'],['Desenho','Educação e Conhecimento','tarde','quarta-feira','16h–17h','Grazi'],['Violão intermediário / avançado','Educação e Conhecimento','tarde','quinta-feira','16h–17h','Seme'],['Violão','Educação e Conhecimento','tarde','sexta-feira','16h–17h','Fábio'],['Abadá Capoeira','Esporte e Lazer','tarde','terça-feira','16h–17h','Negão'],['Hapkido','Esporte e Lazer','tarde','quarta-feira','16h–17h','Marcos'],['Jazz infantojuvenil','Esporte e Lazer','tarde','quinta-feira','16h–17h','Carolina'],['Tênis de mesa','Esporte e Lazer','tarde','sexta-feira','16h30–18h30','Felipe'],['Teatro','Cultura e Artes','tarde','segunda-feira','16h–17h','Silvina'],['Bateria','Educação e Conhecimento','tarde','segunda-feira','16h–17h','Caldana'],['Artesanato','Cultura e Artes','tarde','terça-feira','16h–17h','Silvia'],['Coral','Cultura e Artes','tarde','segunda-feira','17h–18h','Silvia'],['Futebol masc.','Esporte e Lazer','tarde','terça-feira','17h–18h','Guilherme Correa'],['Desenho','Educação e Conhecimento','tarde','quarta-feira','17h–18h','Grazi'],['Fanfarra','Cultura e Artes','tarde','quinta-feira','17h–18h','Seme'],['Violão','Educação e Conhecimento','tarde','sexta-feira','17h–18h','Fábio'],['Bateria','Educação e Conhecimento','tarde','sexta-feira','17h–18h','Caldana'],['Ballet juvenil adulto','Cultura e Artes','tarde','sexta-feira','17h–18h','Carolina'],['Artesanato','Cultura e Artes','tarde','sexta-feira','17h–18h','Silvia'],['Inglês','Educação e Conhecimento','tarde','quinta-feira','17h–18h','Daniele'],['Tênis de mesa','Esporte e Lazer','tarde','quinta-feira','17h–20h','Felipe'],
  ['Teatro juvenil adulto','Cultura e Artes','noite','segunda-feira','18h–19h','Silvina'],['Artesanato infantil','Cultura e Artes','noite','segunda-feira','18h–19h','Silvia'],['Desenho','Educação e Conhecimento','noite','quarta-feira','18h–19h','Grazi'],['Musicalização','Educação e Conhecimento','noite','quinta-feira','18h–19h','Seme'],['Violão','Educação e Conhecimento','noite','sexta-feira','18h–19h','Fábio'],['Bateria','Educação e Conhecimento','noite','sexta-feira','18h–19h','Caldana'],['Inglês','Educação e Conhecimento','noite','sexta-feira','18h–19h','Daniele'],['Alongamento','Esporte e Lazer','noite','terça-feira','18h–19h','Leandro'],['Ballet','Cultura e Artes','noite','terça-feira','18h–19h','Carolina','4 a 5 anos'],['Xadrez','Educação e Conhecimento','noite','terça-feira','18h–19h','Fernando'],['Bateria','Educação e Conhecimento','noite','terça-feira','19h–19h30','Caldana'],['Xadrez','Educação e Conhecimento','noite','quarta-feira','19h–20h','Fernando'],['Expressão corporal adulto','Cultura e Artes','noite','quinta-feira','19h–20h','Carolina'],
].map(([name,category,period,day,time,instructor,age])=>({name,category,period,day,time,instructor,age}));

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

const isBookingWorkshop = (name) => /^(violino|informatica|flauta)(?:\b|$)/i.test(String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''));

function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }

/* --- Status de vagas ------------------------------------------------------ */
function statusFor(course) { if (course.status) return course.status; const key = `${slug(course.name)}|${course.period}|${course.day}`; return STATUS_OVERRIDES[key] || DEFAULT_STATUS; }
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
/* Converte uma linha de "horarios" no mesmo formato usado pelo catálogo. */
function normalizarHorario(row) {
  const oficina = row.oficinas || {};
  const professor = row.professores || {};
  const inicio = formatarHora(row.hora_inicio), fim = formatarHora(row.hora_fim);
  return {
    id: row.id,
    oficinaId: oficina.id || row.oficina_id || null,
    professorId: professor.id || row.professor_id || null,
    name: oficina.nome || row.nome || 'Atividade',
    category: normalizarCategoria(oficina.categorias?.nome || row.categoria),
    period: periodoDaLinha(row),
    day: nomeDia(row.dia_semana),
    time: inicio && fim ? `${inicio}–${fim}` : inicio || fim || 'Horário não informado',
    instructor: professor.nome || row.professor || '—',
    age: oficina.faixa_etaria || row.faixa_etaria || '',
    status: row.status || '',
    observacao: row.observacao || '',
    /* Descrição e identificador vêm do banco: o painel pode atualizá-los
       e o site reflete a mudança sem precisar publicar uma nova versão. */
    descricao: oficina.descricao || '',
    slug: oficina.slug || courseSlug(oficina.nome || row.nome || ''),
    ativo: row.ativo !== false
  };
}

/* --- Consulta de horários no Supabase ------------------------------------ */
/* Vira falso quando o banco ainda não tem as colunas novas (antes da
   migration do slug). */
let colunasCompletasDisponiveis = true;

/* Busca os horários públicos. Sempre devolve {cursos, origem, aviso}:
   - cursos: lista normalizada (vinda do banco ou o catálogo local);
   - origem: 'supabase' | 'local';
   - aviso: mensagem opcional para exibir quando o fallback local foi usado. */
async function buscarHorarios() {
  if (!window.supabase || !window.supabase.createClient) {
    return {
      cursos: courses,
      origem: 'local',
      aviso: 'Não foi possível carregar o Supabase. Exibindo o catálogo de referência local.'
    };
  }
  try {
    const db = cliente();
    if (!db) throw new Error('Supabase indisponível');

    /* Consulta completa (com slug e descrição, usados pelo painel).
       Se o banco ainda não tiver essas colunas — antes de aplicar a
       migration — o site refaz a consulta no formato antigo, em vez de
       ficar sem catálogo. A escolha fica memorizada, para não repetir a
       requisição que falha a cada recarga. */
    const colunas = 'id,dia_semana,hora_inicio,hora_fim,status,observacao,ativo,oficina_id,professor_id,oficinas(id,nome,slug,descricao,categorias(nome)),professores(id,nome)';
    const colunasAntigas = 'dia_semana,hora_inicio,hora_fim,status,oficinas(nome,categorias(nome)),professores(nome)';

    let { data, error } = colunasCompletasDisponiveis
      ? await db.from('horarios').select(colunas).order('dia_semana')
      : await db.from('horarios').select(colunasAntigas).order('dia_semana');

    if (error && colunasCompletasDisponiveis && /does not exist|column/i.test(String(error.message || ''))) {
      /* O banco ainda não tem as colunas novas (migration não aplicada):
         refaz a consulta no formato antigo e não repete a tentativa. */
      console.info('Consulta completa indisponível; usando o formato compatível.', error.message);
      colunasCompletasDisponiveis = false;
      const alternativa = await db.from('horarios').select(colunasAntigas).order('dia_semana');
      data = alternativa.data;
      error = alternativa.error;
    }
    if (error) throw error;
    const horarios = (data || [])
      .map(normalizarHorario)
      .filter(item => item.name && item.ativo && !isBookingWorkshop(item.name));
    if (horarios.length) {
      return { cursos: horarios, origem: 'supabase', aviso: '' };
    }
    return {
      cursos: courses,
      origem: 'local',
      aviso: 'O Supabase respondeu, mas não há horários públicos visíveis no momento. Exibindo o catálogo de referência local. Verifique se há registros em “horarios” e se a política de leitura pública permite acessá-los.'
    };
  } catch (error) {
    console.error('Falha ao carregar horários do Supabase:', error);
    return {
      cursos: courses,
      origem: 'local',
      aviso: 'Não foi possível consultar os horários no Supabase. Exibindo o catálogo de referência local; confira a configuração da tabela e as permissões de leitura.'
    };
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
