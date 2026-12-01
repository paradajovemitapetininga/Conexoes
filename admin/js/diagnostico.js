/*
 * Registro de diagnóstico do painel administrativo (Conexões Polo 1).
 *
 * POR QUE EXISTE
 *   Até agora o painel mostrava sempre a mesma mensagem ("E-mail ou senha
 *   inválidos.") para qualquer erro do Supabase Auth. Isso escondia a causa
 *   real — e-mail não confirmado, projeto errado, indisponibilidade de rede —
 *   e deixava a manutenção dependente de adivinhação.
 *
 *   Este módulo registra o que aconteceu, em um formato legível, SEM expor
 *   credenciais: senhas, tokens e chaves nunca são gravados.
 *
 * ONDE O REGISTRO FICA
 *   • console.info    → para quem está diante do navegador;
 *   • sessionStorage → para o suporte copiar um bloco e colar no chamado.
 *
 *   Nada é enviado para servidor nenhum: o registro não sai do navegador.
 */
const diagnostico = (function () {
    "use strict";

    const CHAVE = "conexoes-polo1:diagnostico";
    const LIMITE = 40;
    const PROFUNDIDADE_MAXIMA = 3;

    // Qualquer campo com estes nomes é substituído por "[oculto]".
    const CAMPOS_SENSIVEIS = /senha|password|passwd|token|secret|apikey|api_key|authorization|cookie|credencial|chave|hash/i;

    function ehObjeto(valor) {
        return valor !== null && typeof valor === "object" && !Array.isArray(valor);
    }

    /** Copia o objeto removendo campos sensíveis (não altera o original). */
    function sanitizar(valor, profundidade = 0) {
        if (profundidade > PROFUNDIDADE_MAXIMA) return "[...]";
        if (Array.isArray(valor)) {
            return valor.slice(0, 20).map((item) => sanitizar(item, profundidade + 1));
        }
        if (!ehObjeto(valor)) return valor;

        const saida = {};
        for (const [chave, conteudo] of Object.entries(valor)) {
            saida[chave] = CAMPOS_SENSIVEIS.test(chave)
                ? "[oculto]"
                : sanitizar(conteudo, profundidade + 1);
        }
        return saida;
    }

    function ler() {
        try {
            const bruto = window.sessionStorage?.getItem(CHAVE);
            const lista = bruto ? JSON.parse(bruto) : [];
            return Array.isArray(lista) ? lista : [];
        } catch {
            return [];
        }
    }

    function gravar(lista) {
        try {
            window.sessionStorage?.setItem(CHAVE, JSON.stringify(lista.slice(-LIMITE)));
        } catch {
            // Modo privado ou cota cheia: o console continua sendo o registro.
        }
    }

    /**
     * Registra um evento.
     * @param {string} evento identificador curto ("login.falha", "sessao.perdida"...)
     * @param {object} [dados]  detalhes livres de segredo
     * @returns {object} o registro criado
     */
    function registrar(evento, dados = {}) {
        const registro = {
            quando: new Date().toISOString(),
            evento,
            dados: sanitizar(dados)
        };

        console.info(`[diagnostico] ${evento}`, registro.dados);

        const lista = ler();
        lista.push(registro);
        gravar(lista);

        return registro;
    }

    /** Bloco pronto para colar num chamado de suporte. */
    function resumo() {
        return ler()
            .map((registro) => `${registro.quando} ${registro.evento} ${JSON.stringify(registro.dados)}`)
            .join("\n");
    }

    function limpar() {
        try {
            window.sessionStorage?.removeItem(CHAVE);
        } catch {
            // ignora
        }
    }

    return Object.freeze({ registrar, resumo, limpar, ler });
})();
