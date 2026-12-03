/*
 * Diagnóstico local do painel. Registra eventos e códigos, nunca credenciais,
 * e-mail do usuário ou mensagens brutas do servidor.
 */
const diagnostico = (function () {
    "use strict";

    const CHAVE = "conexoes-polo1:diagnostico";
    const LIMITE = 40;
    const PROFUNDIDADE_MAXIMA = 3;
    const CAMPOS_SENSIVEIS = /senha|password|passwd|token|secret|apikey|api_key|authorization|cookie|credencial|chave|hash|e-?mail/i;
    const PADROES_SECRETOS = /\bBearer\s+[A-Za-z0-9._~+/-]+=*|\b(?:sbp_|sb_secret_|eyJ)[A-Za-z0-9._-]+|\b(?:password|senha|token|secret|apikey|authorization)=([^\s&]+)/gi;
    const PADRAO_EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

    function ehObjeto(valor) {
        return valor !== null && typeof valor === "object" && !Array.isArray(valor);
    }

    function sanitizar(valor, profundidade = 0) {
        if (profundidade > PROFUNDIDADE_MAXIMA) return "[...]";
        if (typeof valor === "string") {
            return valor.replace(PADROES_SECRETOS, "[oculto]").replace(PADRAO_EMAIL, "[e-mail oculto]").slice(0, 500);
        }
        if (Array.isArray(valor)) {
            return valor.slice(0, 20).map((item) => sanitizar(item, profundidade + 1));
        }
        if (!ehObjeto(valor)) return valor;

        const saida = {};
        for (const [chave, conteudo] of Object.entries(valor)) {
            if (CAMPOS_SENSIVEIS.test(chave)) continue;
            saida[chave] = sanitizar(conteudo, profundidade + 1);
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
            // O espelho no console continua disponível se sessionStorage falhar.
        }
    }

    function registrar(evento, dados = {}) {
        const nomeEvento = String(evento ?? "evento").replace(/[^a-z0-9._-]/gi, "").slice(0, 80);
        const dadosSeguros = sanitizar(dados);
        const registro = {
            quando: new Date().toISOString(),
            evento: nomeEvento,
            dados: dadosSeguros
        };

        console.info(`[diagnostico] ${nomeEvento}`, dadosSeguros);
        const lista = ler();
        lista.push(registro);
        gravar(lista);
        return registro;
    }

    function resumo() {
        return ler()
            .map((registro) => `${registro.quando} ${registro.evento} ${JSON.stringify(registro.dados)}`)
            .join("\n");
    }

    function limpar() {
        try {
            window.sessionStorage?.removeItem(CHAVE);
        } catch {
            // Ignora indisponibilidade do sessionStorage.
        }
    }

    return Object.freeze({ registrar, resumo, limpar, ler });
})();
