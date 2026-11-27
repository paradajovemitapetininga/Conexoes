/* =============================================================================
   site-config.js — configuração central do Conexões Polo 1
   -----------------------------------------------------------------------------
   Um único lugar para os dados de conexão, as chaves de terceiros e as
   opções das ferramentas de acessibilidade. Carregue este arquivo ANTES de
   qualquer outro script do site.

   O que é público e o que não é
     • A URL e a "publishable key" do Supabase são públicas por projeto: são
       usadas pelo site público para leitura do catálogo. A "secret key"
       (service role) NUNCA aparece aqui — ela fica somente no servidor
       (Edge Functions).
     • O código do UserWay é específico do domínio. Enquanto ele estiver
       vazio, o widget não é carregado — nada de placeholder em produção.
   ============================================================================= */
window.CONEXOES_CONFIG = {

  /* --- Supabase (leitura pública do catálogo) ---------------------------- */
  supabase: {
    url: 'https://cuameefomltdijuygzoy.supabase.co',
    publishableKey: 'sb_publishable_7lLG9eRfGVc3PKp19b1Ogg_eFnEiORu'
  },

  /* --- UserWay — barra flutuante de acessibilidade ------------------------
     Como obter o código: https://userway.org/code/ (com o e-mail da conta
     institucional que gerencia o domínio) ou Dashboard → Embed Code.
     Enquanto `clientId` estiver vazio, o widget não carrega. O restante da
     configuração já fica pronta (posição, cor no tom do site, link para a
     declaração de acessibilidade). */
  userway: {
    clientId: '',
    /* 3 = canto inferior direito. Alterações possíveis (documentação oficial):
       1 topo-direita · 2 meio-direita · 3 baixo-direita · 4 baixo-centro
       5 baixo-esquerda · 6 meio-esquerda · 7 topo-esquerda · 8 topo-centro */
    position: 3,
    size: 'large',
    language: 'pt',
    /* Cor do botão. A documentação oficial lista #0048FF, #00A86B, #000000
       e #FF0000; a tonalidade do site (#0d4d70) também é aceita. */
    color: '#0d4d70',
    /* 1 pessoa · 2 cadeira de rodas · 3 olho · 4 texto */
    type: 1,
    mobile: true,
    statementText: 'Declaração de acessibilidade',
    statementUrl: 'declaracao-de-acessibilidade.html'
  },

  /* --- VLibras — avatar 3D em Libras --------------------------------------
     Script oficial: https://vlibras.gov.br/app/vlibras-plugin.js
     Posição: 'L' (esquerda) ou 'R' (direita). O VLibras fica à esquerda
     para não disputar espaço com o UserWay (baixo-direita) e o WhatsApp. */
  vlibras: {
    enabled: true,
    rootPath: 'https://vlibras.gov.br/app',
    personalization: 'https://vlibras.gov.br/config/default_logo.json',
    /* 'icaro' | 'hosana' | 'guga' | 'random' */
    avatar: 'icaro',
    position: 'L'
  },

  /* --- Botão flutuante do WhatsApp ---------------------------------------- */
  whatsapp: {
    numero: '551533731002',
    mensagem: 'Olá! Gostaria de mais informações sobre as oficinas do Conexões – Polo 1.'
  },

  /* --- Painel de acessibilidade nativo ------------------------------------
     Recursos próprios para o que o plano do UserWay não cobrir. Pode ser
     desativado aqui se a instituição preferir usar apenas o UserWay. */
  acessibilidade: {
    painelNativo: true,
    /* Rótulo do botão que abre o painel. */
    rotuloBotao: 'Acessibilidade'
  }
};
