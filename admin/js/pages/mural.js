/* Gerenciador CMS do Mural Digital. Toda escrita usa a camada de API existente. */
(function paginaMural() {
    "use strict";

    const ROTULOS_CATEGORIA = {
        evento: "Evento",
        informacao: "Informação",
        aviso: "Aviso",
        outros: "Outros"
    };
    const ROTULOS_CLASSIFICACAO = {
        informacao: "Informação",
        evento_festival: "Evento / Festival",
        aviso: "Aviso",
        cancelamento: "Cancelamento"
    };
    const ROTULOS_STATUS = {
        rascunho: "Rascunho",
        publicado: "Publicado",
        arquivado: "Arquivado"
    };
    const TIPOS_IMAGEM = new Set(["image/jpeg", "image/png", "image/webp"]);
    const TAMANHO_MAXIMO_IMAGEM = 5 * 1024 * 1024;

    const el = {
        lista: document.getElementById("lista-publicacoes"),
        contagem: document.getElementById("contagem-publicacoes"),
        feedback: document.getElementById("feedback-mural"),
        erro: document.getElementById("erro-mural"),
        novo: document.getElementById("novo-publicacao"),
        secao: document.getElementById("secao-form-publicacao"),
        tituloFormulario: document.getElementById("titulo-form-publicacao"),
        formulario: document.getElementById("form-publicacao"),
        erroFormulario: document.getElementById("erro-form-publicacao"),
        titulo: document.getElementById("publicacao-titulo"),
        resumo: document.getElementById("publicacao-resumo"),
        conteudo: document.getElementById("publicacao-conteudo"),
        categoria: document.getElementById("publicacao-categoria"),
        classificacao: document.getElementById("publicacao-classificacao"),
        data: document.getElementById("publicacao-data"),
        expiracao: document.getElementById("publicacao-expiracao"),
        destaque: document.getElementById("publicacao-destaque"),
        ordem: document.getElementById("publicacao-ordem"),
        previa: document.getElementById("previa-publicacao"),
        previaCategoria: document.getElementById("previa-categoria"),
        previaData: document.getElementById("previa-data"),
        previaTitulo: document.getElementById("previa-titulo"),
        previaResumo: document.getElementById("previa-resumo"),
        previaIntegral: document.querySelector(".mural-previa__integral"),
        previaIntegralCategoria: document.getElementById("previa-integral-categoria"),
        previaIntegralData: document.getElementById("previa-integral-data"),
        previaIntegralTitulo: document.getElementById("previa-integral-titulo"),
        previaIntegralResumo: document.getElementById("previa-integral-resumo"),
        previaConteudo: document.getElementById("previa-conteudo"),
        previaGaleria: document.getElementById("previa-galeria"),
        arquivosAnexos: document.getElementById("mural-anexos-arquivos"),
        dropzoneAnexos: document.getElementById("mural-anexos-dropzone"),
        listaAnexosExistentes: document.getElementById("mural-anexos-existentes"),
        listaAnexosNovos: document.getElementById("mural-anexos-novos"),
        salvarRascunho: document.getElementById("salvar-rascunho"),
        publicar: document.getElementById("publicar-publicacao"),
        cancelar: document.getElementById("cancelar-publicacao"),
        busca: document.getElementById("filtro-mural-busca"),
        filtroCategoria: document.getElementById("filtro-mural-categoria"),
        filtroStatus: document.getElementById("filtro-mural-status")
    };

    const estado = {
        publicacoes: [],
        editandoId: null,
        anexosExistentes: [],
        anexosNovos: [],
        anexosRemover: new Set(),
        inicializado: false
    };
    let sequenciaAnexo = 0;

    function atualizarPrevia() {
        const classificacao = el.classificacao.value || "informacao";
        const rotulo = ROTULOS_CLASSIFICACAO[classificacao] || "Informação";
        const titulo = el.titulo.value.trim() || "Título do comunicado";
        const resumo = el.resumo.value.trim() || "O resumo será exibido aqui.";
        const data = el.data.value ? ui.formatarDataHora(new Date(el.data.value).toISOString()) : "";
        el.previa.dataset.classificacao = classificacao;
        el.previaIntegral.dataset.classificacao = classificacao;
        el.previaCategoria.textContent = rotulo;
        el.previaIntegralCategoria.textContent = rotulo;
        el.previaData.textContent = data;
        el.previaIntegralData.textContent = data;
        el.previaTitulo.textContent = titulo;
        el.previaIntegralTitulo.textContent = titulo;
        el.previaResumo.textContent = resumo;
        el.previaIntegralResumo.textContent = resumo;
        el.previaConteudo.textContent = el.conteudo.value.trim() || "O conteúdo completo ficará disponível ao abrir o comunicado.";
        renderizarGaleriaPrevia();
    }

    function criarCelula(texto) {
        const td = document.createElement("td");
        td.textContent = texto;
        return td;
    }

    function criarBotaoRotina(rotulo, acao, id, tipo = "btn--contorno") {
        const botao = document.createElement("button");
        botao.type = "button";
        botao.className = `btn ${tipo} btn--pequeno`;
        botao.dataset.acao = acao;
        botao.dataset.id = id;
        botao.textContent = rotulo;
        return botao;
    }

    function renderizarLista() {
        const termo = el.busca.value.trim().toLocaleLowerCase("pt-BR");
        const categoria = el.filtroCategoria.value;
        const status = el.filtroStatus.value;
        const itens = estado.publicacoes.filter((item) => {
            if (termo && !String(item.titulo || "").toLocaleLowerCase("pt-BR").includes(termo)) return false;
            if (categoria && item.categoria !== categoria) return false;
            if (status !== "todos" && item.status !== status) return false;
            return true;
        });

        el.lista.replaceChildren();
        el.contagem.textContent = itens.length === 1 ? "1 publicação encontrada" : `${itens.length} publicações encontradas`;
        if (!itens.length) {
            const linha = document.createElement("tr");
            const celula = document.createElement("td");
            celula.colSpan = 6;
            celula.className = "estado-vazio";
            celula.textContent = estado.publicacoes.length ? "Nenhuma publicação corresponde aos filtros." : "Ainda não há publicações cadastradas.";
            linha.append(celula);
            el.lista.append(linha);
            return;
        }

        itens.forEach((item) => {
            const linha = document.createElement("tr");
            const celulaTitulo = document.createElement("th");
            celulaTitulo.scope = "row";
            celulaTitulo.className = "mural-titulo-celula";
            const titulo = document.createElement("strong");
            titulo.textContent = item.titulo;
            const resumo = document.createElement("small");
            resumo.textContent = item.resumo;
            celulaTitulo.append(titulo, resumo);
            linha.append(celulaTitulo);
            linha.append(criarCelula(ROTULOS_CATEGORIA[item.categoria] || "—"));

            const celulaData = document.createElement("td");
            celulaData.textContent = ui.formatarDataHora(item.data_publicacao) || "—";
            if (item.criado_em) {
                const criado = document.createElement("small");
                criado.className = "identificador";
                criado.textContent = `Criado em ${ui.formatarDataHora(item.criado_em)}`;
                celulaData.append(document.createElement("br"), criado);
            }
            linha.append(celulaData);

            const celulaStatus = document.createElement("td");
            const etiqueta = document.createElement("span");
            etiqueta.className = `etiqueta mural-status-etiqueta etiqueta--${item.status}`;
            etiqueta.textContent = ROTULOS_STATUS[item.status] || item.status;
            celulaStatus.append(etiqueta);
            linha.append(celulaStatus);

            const celulaDestaque = document.createElement("td");
            const destaque = document.createElement("span");
            destaque.className = "etiqueta mural-destaque-etiqueta" + (item.destaque_semana ? " etiqueta--laranja" : " etiqueta--cinza");
            destaque.textContent = item.destaque_semana ? "Destaque" : "—";
            celulaDestaque.append(destaque);
            linha.append(celulaDestaque);

            const acoes = document.createElement("td");
            acoes.className = "mural-acoes";
            acoes.append(criarBotaoRotina("Editar", "editar", item.id));
            if (item.status === "publicado") {
                acoes.append(criarBotaoRotina("Despublicar", "despublicar", item.id, "btn--neutro"));
            } else {
                acoes.append(criarBotaoRotina(item.status === "arquivado" ? "Restaurar rascunho" : "Publicar", item.status === "arquivado" ? "despublicar" : "publicar", item.id, "btn--neutro"));
            }
            if (item.status !== "arquivado") acoes.append(criarBotaoRotina("Arquivar", "arquivar", item.id, "btn--neutro"));
            acoes.append(criarBotaoRotina("Excluir", "excluir", item.id, "btn--perigo"));
            linha.append(acoes);
            el.lista.append(linha);
        });
    }

    async function carregarPublicacoes() {
        el.contagem.textContent = "Carregando publicações…";
        try {
            estado.publicacoes = await api.listarPublicacoes();
            renderizarLista();
            ui.limparFeedback(el.erro);
        } catch (erro) {
            el.lista.replaceChildren();
            const linha = document.createElement("tr");
            const celula = document.createElement("td");
            celula.colSpan = 6;
            celula.className = "estado-vazio";
            celula.textContent = erro.message || "Não foi possível carregar as publicações.";
            linha.append(celula);
            el.lista.append(linha);
            el.contagem.textContent = "Falha ao carregar publicações.";
        }
    }

    function valorLocal(data) {
        if (!data) return "";
        const local = new Date(data);
        if (Number.isNaN(local.getTime())) return "";
        const fuso = local.getTimezoneOffset() * 60000;
        return new Date(local.getTime() - fuso).toISOString().slice(0, 16);
    }

    function revogarUrlLocal(url) {
        if (typeof url === "string" && url.startsWith("blob:")) URL.revokeObjectURL(url);
    }

    function limparEstadoAnexos() {
        [...estado.anexosNovos, ...estado.anexosExistentes].forEach((anexo) => revogarUrlLocal(anexo.previewUrl));
        estado.anexosExistentes = [];
        estado.anexosNovos = [];
        estado.anexosRemover.clear();
        if (el.arquivosAnexos) el.arquivosAnexos.value = "";
        renderizarAnexos();
    }

    function limparFormulario() {
        limparEstadoAnexos();
        el.formulario.reset();
        estado.editandoId = null;
        el.data.value = valorLocal(new Date());
        el.ordem.value = "0";
        el.categoria.value = "informacao";
        el.classificacao.value = "informacao";
        el.tituloFormulario.textContent = "Nova publicação";
        el.erroFormulario.textContent = "";
        [el.titulo, el.resumo, el.conteudo, el.data, el.expiracao, el.ordem].forEach(ui.limparErroNoCampo);
        ui.limparFeedback(el.erro);
        atualizarPrevia();
    }

    function urlAssinadaPara(payload, id) {
        if (!payload) return "";
        const urlDireta = (objeto) => {
            if (typeof objeto === "string") return objeto;
            return objeto?.signed_url || objeto?.url_assinada || objeto?.url || objeto?.publicUrl || "";
        };
        if (Array.isArray(payload)) {
            const entrada = payload.find((item) => String(item?.id ?? item?.anexo_id) === String(id));
            return urlDireta(entrada);
        }
        if (typeof payload !== "object") return "";
        const direta = urlDireta(payload[String(id)]);
        if (direta) return direta;
        for (const chave of ["urls", "anexos", "itens", "dados"]) {
            if (payload[chave]) {
                const encontrada = urlAssinadaPara(payload[chave], id);
                if (encontrada) return encontrada;
            }
        }
        return "";
    }

    async function carregarAnexosMural(publicacaoId) {
        const anexos = await api.listarAnexosMural(publicacaoId);
        const ids = anexos.map((anexo) => anexo.id).filter((id) => id !== null && id !== undefined);
        let urls = {};
        if (ids.length) urls = await api.assinarAnexosMural(ids);
        estado.anexosExistentes = anexos.map((anexo) => ({
            ...anexo,
            previewUrl: urlAssinadaPara(urls, anexo.id)
        }));
        renderizarAnexos();
        atualizarPrevia();
    }

    async function abrirFormulario(publicacao = null) {
        limparFormulario();
        if (publicacao) {
            estado.editandoId = publicacao.id;
            el.tituloFormulario.textContent = "Editar publicação";
            el.titulo.value = publicacao.titulo || "";
            el.resumo.value = publicacao.resumo || "";
            el.conteudo.value = publicacao.conteudo || "";
            el.categoria.value = publicacao.categoria || "informacao";
            el.classificacao.value = publicacao.classificacao_visual || "informacao";
            el.data.value = valorLocal(publicacao.data_publicacao);
            el.expiracao.value = valorLocal(publicacao.data_expiracao);
            el.destaque.checked = Boolean(publicacao.destaque_semana);
            el.ordem.value = String(publicacao.ordem_exibicao ?? 0);
            atualizarPrevia();
        }
        el.secao.hidden = false;
        ui.rolarPara(el.secao);
        el.titulo.focus();
        if (publicacao) {
            el.listaAnexosExistentes.replaceChildren();
            const carregando = document.createElement("p");
            carregando.className = "ajuda";
            carregando.textContent = "Carregando imagens cadastradas…";
            el.listaAnexosExistentes.append(carregando);
            try {
                await carregarAnexosMural(publicacao.id);
            } catch (erro) {
                el.listaAnexosExistentes.replaceChildren();
                el.erroFormulario.textContent = `${erro?.message || "Não foi possível carregar os anexos."} Os anexos existentes não foram alterados.`;
            }
        }
    }

    function renderizarAnexoCard(container, imagem, tipo, removido, acoes) {
        const cartao = document.createElement("article");
        cartao.className = "mural-anexo";
        cartao.dataset.removido = String(removido);
        const imagemWrap = document.createElement("div");
        imagemWrap.className = "mural-anexo__imagem";
        if (imagem.previewUrl) {
            const img = document.createElement("img");
            img.src = imagem.previewUrl;
            img.alt = imagem.alt_text || imagem.alt || "";
            img.loading = "lazy";
            imagemWrap.append(img);
        } else {
            imagemWrap.textContent = "Prévia indisponível";
        }
        const nome = document.createElement("span");
        nome.className = "mural-anexo__nome";
        nome.textContent = imagem.nome_original || imagem.nome_arquivo || imagem.file?.name || "Imagem anexada";
        cartao.append(imagemWrap, nome);

        if (tipo === "novo" && !imagem.enviado) {
            const campoAlt = document.createElement("label");
            campoAlt.className = "mural-anexo__alt";
            campoAlt.append(document.createTextNode("Descrição alternativa (opcional)"));
            const inputAlt = document.createElement("input");
            inputAlt.type = "text";
            inputAlt.maxLength = 500;
            inputAlt.value = imagem.alt || "";
            inputAlt.dataset.altKey = imagem.key;
            inputAlt.setAttribute("aria-label", `Descrição alternativa para ${imagem.file.name}`);
            campoAlt.append(inputAlt);
            cartao.append(campoAlt);
        } else if ((imagem.alt_text || imagem.alt) && tipo === "existente") {
            const altAtual = document.createElement("span");
            altAtual.className = "mural-anexo__estado";
            altAtual.textContent = `Alt: ${imagem.alt_text || imagem.alt}`;
            cartao.append(altAtual);
        }

        const linhaAcoes = document.createElement("div");
        linhaAcoes.className = "mural-anexo__acoes";
        const acao = document.createElement("button");
        acao.type = "button";
        acao.className = removido ? "btn btn--neutro btn--pequeno" : "btn btn--contorno btn--pequeno";
        if (tipo === "novo" && !imagem.enviado) {
            acao.dataset.removerNovo = imagem.key;
            acao.textContent = "Remover seleção";
        } else if (tipo === "novo" && !imagem.anexoId) {
            acao.disabled = true;
            acao.textContent = "Enviado";
            const info = document.createElement("span");
            info.className = "mural-anexo__estado";
            info.textContent = "Abra a publicação novamente para gerenciar este anexo.";
            linhaAcoes.append(acao, info);
        } else {
            const id = tipo === "existente" ? imagem.id : imagem.anexoId;
            acao.dataset.removerAnexoId = String(id);
            acao.textContent = removido ? "Desfazer remoção" : "Marcar remoção";
        }
        if (!(tipo === "novo" && imagem.enviado && !imagem.anexoId)) linhaAcoes.append(acao);
        if (imagem.enviado && !removido) {
            const estadoEnvio = document.createElement("span");
            estadoEnvio.className = "mural-anexo__estado";
            estadoEnvio.textContent = "Enviado ao salvar";
            linhaAcoes.append(estadoEnvio);
        }
        linhaAcoes.append(...acoes);
        cartao.append(linhaAcoes);
        container.append(cartao);
    }

    function renderizarAnexos() {
        if (!el.listaAnexosExistentes || !el.listaAnexosNovos) return;
        el.listaAnexosExistentes.replaceChildren();
        el.listaAnexosNovos.replaceChildren();
        estado.anexosExistentes.forEach((anexo) => renderizarAnexoCard(
            el.listaAnexosExistentes,
            anexo,
            "existente",
            estado.anexosRemover.has(String(anexo.id)),
            []
        ));
        estado.anexosNovos.forEach((anexo) => {
            const removido = anexo.anexoId && estado.anexosRemover.has(String(anexo.anexoId));
            renderizarAnexoCard(el.listaAnexosNovos, anexo, "novo", Boolean(removido), []);
        });
        renderizarGaleriaPrevia();
    }

    function renderizarGaleriaPrevia() {
        if (!el.previaGaleria) return;
        el.previaGaleria.replaceChildren();
        const imagens = [
            ...estado.anexosExistentes
                .filter((anexo) => !estado.anexosRemover.has(String(anexo.id)))
                .map((anexo) => ({ url: anexo.previewUrl, alt: anexo.alt_text || "" })),
            ...estado.anexosNovos
                .filter((anexo) => !anexo.anexoId || !estado.anexosRemover.has(String(anexo.anexoId)))
                .map((anexo) => ({ url: anexo.previewUrl, alt: anexo.alt || "" }))
        ].filter((imagem) => imagem.url);
        imagens.forEach((imagem) => {
            const figura = document.createElement("figure");
            const img = document.createElement("img");
            img.src = imagem.url;
            img.alt = imagem.alt;
            img.loading = "lazy";
            figura.append(img);
            if (imagem.alt) {
                const legenda = document.createElement("figcaption");
                legenda.textContent = imagem.alt;
                figura.append(legenda);
            }
            el.previaGaleria.append(figura);
        });
    }

    function mensagemTipoImagem(file) {
        return file.type
            ? "Selecione um arquivo JPEG, PNG ou WEBP válido."
            : "Não foi possível identificar o formato do arquivo. Escolha JPEG, PNG ou WEBP.";
    }

    function adicionarArquivos(files) {
        const problemas = [];
        Array.from(files || []).forEach((file) => {
            if (!TIPOS_IMAGEM.has(file.type)) {
                problemas.push(`${file.name}: ${mensagemTipoImagem(file)}`);
                return;
            }
            if (file.size > TAMANHO_MAXIMO_IMAGEM) {
                problemas.push(`${file.name}: o arquivo excede 5 MB.`);
                return;
            }
            estado.anexosNovos.push({
                key: `anexo-${Date.now()}-${sequenciaAnexo++}`,
                file,
                alt: "",
                previewUrl: URL.createObjectURL(file),
                enviado: false,
                anexoId: null
            });
        });
        el.erroFormulario.textContent = problemas.join(" ");
        renderizarAnexos();
    }

    function removerSelecaoNova(key) {
        const indice = estado.anexosNovos.findIndex((anexo) => anexo.key === key && !anexo.enviado);
        if (indice < 0) return;
        revogarUrlLocal(estado.anexosNovos[indice].previewUrl);
        estado.anexosNovos.splice(indice, 1);
        renderizarAnexos();
    }

    function validarFormulario() {
        let valido = true;
        [el.titulo, el.resumo, el.conteudo, el.data, el.expiracao, el.ordem].forEach(ui.limparErroNoCampo);
        el.erroFormulario.textContent = "";
        const campos = [
            [el.titulo, "Informe o título do comunicado."],
            [el.resumo, "Informe um resumo."],
            [el.conteudo, "Informe o conteúdo completo."],
            [el.data, "Informe a data de publicação."]
        ];
        campos.forEach(([campo, mensagem]) => {
            if (!campo.value.trim()) {
                ui.mostrarErroNoCampo(campo, mensagem);
                valido = false;
            }
        });
        if (el.expiracao.value && el.data.value && new Date(el.expiracao.value) < new Date(el.data.value)) {
            ui.mostrarErroNoCampo(el.expiracao, "A expiração não pode ser anterior à publicação.");
            valido = false;
        }
        const ordem = Number(el.ordem.value);
        if (!Number.isInteger(ordem) || ordem < 0) {
            ui.mostrarErroNoCampo(el.ordem, "Informe um número inteiro igual ou maior que zero.");
            valido = false;
        }
        if (!valido) el.formulario.querySelector("[aria-invalid='true']")?.focus();
        return valido;
    }

    function payload(status) {
        return {
            id: estado.editandoId,
            titulo: el.titulo.value.trim(),
            resumo: el.resumo.value.trim(),
            conteudo: el.conteudo.value.trim(),
            categoria: el.categoria.value,
            classificacao_visual: el.classificacao.value,
            status,
            data_publicacao: new Date(el.data.value).toISOString(),
            data_expiracao: el.expiracao.value ? new Date(el.expiracao.value).toISOString() : null,
            destaque_semana: el.destaque.checked,
            ordem_exibicao: Number(el.ordem.value)
        };
    }

    function extrairIdPublicacao(resultado, idAnterior) {
        return idAnterior ?? resultado?.id ?? resultado?.publicacao?.id ?? resultado?.dados?.id ?? null;
    }

    function base64DoArquivo(file) {
        return new Promise((resolve, reject) => {
            const leitor = new FileReader();
            leitor.onerror = () => reject(new Error(`Não foi possível ler o arquivo “${file.name}”.`));
            leitor.onload = () => {
                const resultado = String(leitor.result || "");
                const separador = resultado.indexOf(",");
                if (separador < 0) {
                    reject(new Error(`Não foi possível preparar o arquivo “${file.name}”.`));
                    return;
                }
                resolve(resultado.slice(separador + 1));
            };
            leitor.readAsDataURL(file);
        });
    }

    function idAnexoDaResposta(resposta) {
        return resposta?.id ?? resposta?.anexo?.id ?? resposta?.dados?.id ?? null;
    }

    async function persistirAnexos(publicacaoId, senha) {
        for (let indice = 0; indice < estado.anexosNovos.length; indice += 1) {
            const anexo = estado.anexosNovos[indice];
            if (anexo.enviado) continue;
            const conteudoBase64 = await base64DoArquivo(anexo.file);
            const resposta = await api.enviarAnexoMural(publicacaoId, {
                nome: anexo.file.name,
                tipo: anexo.file.type,
                base64: conteudoBase64,
                alt_text: anexo.alt.trim(),
                ordem_exibicao: estado.anexosExistentes.length + indice
            }, senha);
            anexo.enviado = true;
            anexo.anexoId = idAnexoDaResposta(resposta);
            renderizarAnexos();
        }

        for (const id of Array.from(estado.anexosRemover)) {
            await api.removerAnexoMural(id, senha);
            estado.anexosRemover.delete(String(id));
            estado.anexosExistentes = estado.anexosExistentes.filter((anexo) => String(anexo.id) !== String(id));
            const novoIndex = estado.anexosNovos.findIndex((anexo) => String(anexo.anexoId) === String(id));
            if (novoIndex >= 0) {
                revogarUrlLocal(estado.anexosNovos[novoIndex].previewUrl);
                estado.anexosNovos.splice(novoIndex, 1);
            }
            renderizarAnexos();
        }
    }

    function haOperacoesAnexoPendentes() {
        return estado.anexosNovos.some((anexo) => !anexo.enviado) || estado.anexosRemover.size > 0;
    }

    async function salvar(status) {
        if (!validarFormulario()) return;
        const mensagem = status === "publicado"
            ? "Confirme sua senha para salvar e publicar este comunicado."
            : "Confirme sua senha para salvar este rascunho.";
        const concluiu = await confirmarSenha.pedir({
            descricao: mensagem,
            rotuloConfirmar: status === "publicado" ? "Salvar e publicar" : "Salvar rascunho",
            aoConfirmar: async (senha) => {
                const idAnterior = estado.editandoId;
                const acao = idAnterior ? "atualizar_publicacao" : "criar_publicacao";
                const registro = payload(status);
                const resultado = await api.executar(acao, registro, senha);
                const publicacaoId = extrairIdPublicacao(resultado, idAnterior);
                if (publicacaoId) {
                    estado.editandoId = publicacaoId;
                    el.tituloFormulario.textContent = "Editar publicação";
                }

                if (haOperacoesAnexoPendentes()) {
                    if (!publicacaoId) {
                        const erroId = new Error("O texto pode ter sido salvo, mas não foi possível recuperar o identificador da publicação para concluir os anexos. Reabra a publicação e tente novamente.");
                        el.erroFormulario.textContent = erroId.message;
                        throw erroId;
                    }
                    try {
                        await persistirAnexos(publicacaoId, senha);
                    } catch (erroAnexo) {
                        const mensagemAnexo = `O texto pode ter sido salvo, mas há operações de anexo pendentes. Os anexos que não foram removidos continuam cadastrados; tente salvar novamente ou reabra a publicação. Detalhe: ${erroAnexo?.message || "falha ao processar anexo"}`;
                        el.erroFormulario.textContent = mensagemAnexo;
                        throw new Error(mensagemAnexo);
                    }
                }

                ui.mostrarFeedback(el.feedback, "sucesso", status === "publicado"
                    ? "Publicação salva. O mural público será atualizado automaticamente."
                    : "Rascunho salvo.");
            }
        });
        if (concluiu) {
            el.secao.hidden = true;
            limparFormulario();
            await carregarPublicacoes();
        }
    }

    async function executarAcao(acao, publicacao) {
        if (acao === "editar") {
            await abrirFormulario(publicacao);
            return;
        }
        const textos = {
            publicar: ["Publicar comunicado", "O comunicado ficará visível no site público quando estiver dentro do período de validade.", "Publicar"],
            despublicar: ["Despublicar comunicado", "O comunicado deixará de aparecer no site e voltará a ser um rascunho.", "Despublicar"],
            arquivar: ["Arquivar comunicado", "O comunicado sairá do mural público e continuará disponível no CMS.", "Arquivar"],
            excluir: ["Excluir comunicado", "A publicação será removida permanentemente. Esta ação não pode ser desfeita.", "Excluir"]
        }[acao];
        if (!textos) return;
        if (!(await ui.confirmar({ titulo: textos[0], mensagem: textos[1], rotuloConfirmar: textos[2], perigo: acao === "excluir" }))) return;
        await confirmarSenha.pedir({
            descricao: `Confirme sua senha para ${acao === "despublicar" ? "despublicar" : acao} “${publicacao.titulo}”.`,
            rotuloConfirmar: textos[2],
            aoConfirmar: async (senha) => {
                const acaoApi = `${acao === "despublicar" ? "despublicar" : acao}_publicacao`;
                await api.executar(acaoApi, { id: publicacao.id }, senha);
            }
        }).then(async (concluiu) => {
            if (concluiu) {
                ui.mostrarFeedback(el.feedback, "sucesso", acao === "excluir" ? "Publicação excluída." : "Situação da publicação atualizada.");
                await carregarPublicacoes();
            }
        });
    }

    function ligarEventos() {
        el.novo.addEventListener("click", () => abrirFormulario().catch(mostrarErro));
        el.cancelar.addEventListener("click", () => {
            el.secao.hidden = true;
            limparFormulario();
        });
        el.salvarRascunho.addEventListener("click", () => salvar("rascunho").catch(mostrarErro));
        el.publicar.addEventListener("click", () => salvar("publicado").catch(mostrarErro));
        el.formulario.addEventListener("submit", (evento) => evento.preventDefault());
        [el.titulo, el.resumo, el.conteudo, el.classificacao, el.data].forEach((campo) => campo.addEventListener("input", atualizarPrevia));
        el.classificacao.addEventListener("change", atualizarPrevia);
        el.data.addEventListener("change", atualizarPrevia);
        [el.busca, el.filtroCategoria, el.filtroStatus].forEach((campo) => campo.addEventListener("input", renderizarLista));

        el.arquivosAnexos.addEventListener("change", () => {
            adicionarArquivos(el.arquivosAnexos.files);
            el.arquivosAnexos.value = "";
        });
        el.dropzoneAnexos.addEventListener("dragover", (evento) => {
            evento.preventDefault();
            el.dropzoneAnexos.classList.add("is-arrastando");
        });
        el.dropzoneAnexos.addEventListener("dragleave", (evento) => {
            if (!el.dropzoneAnexos.contains(evento.relatedTarget)) el.dropzoneAnexos.classList.remove("is-arrastando");
        });
        el.dropzoneAnexos.addEventListener("drop", (evento) => {
            evento.preventDefault();
            el.dropzoneAnexos.classList.remove("is-arrastando");
            adicionarArquivos(evento.dataTransfer?.files);
        });
        el.listaAnexosNovos.addEventListener("input", (evento) => {
            const input = evento.target.closest("input[data-alt-key]");
            if (!input) return;
            const anexo = estado.anexosNovos.find((item) => item.key === input.dataset.altKey);
            if (anexo) anexo.alt = input.value;
            renderizarGaleriaPrevia();
        });
        [el.listaAnexosExistentes, el.listaAnexosNovos].forEach((lista) => lista.addEventListener("click", (evento) => {
            const removerNovo = evento.target.closest("button[data-remover-novo]");
            if (removerNovo) {
                removerSelecaoNova(removerNovo.dataset.removerNovo);
                return;
            }
            const alternar = evento.target.closest("button[data-remover-anexo-id]");
            if (!alternar) return;
            const id = String(alternar.dataset.removerAnexoId);
            if (estado.anexosRemover.has(id)) estado.anexosRemover.delete(id);
            else estado.anexosRemover.add(id);
            renderizarAnexos();
        }));

        el.lista.addEventListener("click", (evento) => {
            const botao = evento.target.closest("button[data-acao]");
            if (!botao) return;
            const publicacao = estado.publicacoes.find((item) => String(item.id) === botao.dataset.id);
            if (!publicacao) return;
            executarAcao(botao.dataset.acao, publicacao).catch(mostrarErro);
        });
    }

    function mostrarErro(erro) {
        console.error("[mural-cms] Operação não concluída:", erro);
        ui.mostrarFeedback(el.erro, "erro", erro?.message || "Não foi possível concluir a operação.");
    }

    function iniciar(sessao) {
        if (estado.inicializado) return;
        estado.inicializado = true;
        if (!authService.temNivel(sessao.papel, "editor")) return;
        el.novo.hidden = false;
        ligarEventos();
        limparFormulario();
        carregarPublicacoes();
    }

    ui.quandoPronto(iniciar);
})();
