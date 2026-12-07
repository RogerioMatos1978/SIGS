/**
 * ui.js
 * =====
 * Componentes de interface compartilhados por todas as telas do SIGS
 * (carregado pelo layout.html antes do script de cada página):
 *
 *   SIGS.ui.confirmar(...)        janela de confirmação (substitui confirm)
 *   SIGS.ui.pedirTexto(...)       janela com um campo (substitui prompt)
 *   SIGS.ui.avisar(...)           aviso no canto da tela (substitui alert)
 *   SIGS.ui.api(...)              chamada JSON à API com tratamento de erro
 *   SIGS.ui.baixar(...)           download de relatório sem abrir nova aba
 *   SIGS.ui.recarregarTrecho(...) atualiza só um bloco da página
 *   SIGS.ui.polling(...)          atualização automática econômica
 *
 * Nenhuma janela nativa do navegador é usada: elas travam a página, não
 * seguem o visual do sistema e podem ser bloqueadas pelo navegador.
 */

"use strict";

window.SIGS = window.SIGS || {};

window.SIGS.ui = (() => {
    const TEMPO_AVISO_MS = 4500;
    const INTERVALO_MAXIMO_ERRO_MS = 30000;

    // ------------------------------------------------------------------
    // Avisos (toasts)
    // ------------------------------------------------------------------

    function areaDeAvisos() {
        let area = document.getElementById("sigs-avisos");
        if (!area) {
            area = document.createElement("div");
            area.id = "sigs-avisos";
            area.className = "area-notificacoes";
            area.setAttribute("role", "status");
            area.setAttribute("aria-live", "polite");
            document.body.appendChild(area);
        }
        return area;
    }

    /**
     * Mostra um aviso temporário no canto da tela.
     * @param {string} mensagem
     * @param {"info"|"sucesso"|"erro"} tipo
     */
    function avisar(mensagem, tipo = "info") {
        const aviso = document.createElement("div");
        aviso.className = `notificacao ${tipo}`;
        aviso.textContent = mensagem;
        areaDeAvisos().appendChild(aviso);
        setTimeout(() => aviso.remove(), tipo === "erro" ? TEMPO_AVISO_MS * 2 : TEMPO_AVISO_MS);
    }

    // ------------------------------------------------------------------
    // Janelas (modal com <dialog>)
    // ------------------------------------------------------------------

    /**
     * Abre uma janela do SIGS e resolve com o valor escolhido. Esc, o botão
     * "Cancelar" ou clicar fora resolvem com ``valorCancelar``.
     */
    function abrirJanela({ titulo, mensagem, conteudo, textoConfirmar, perigo, aoConfirmar, valorCancelar }) {
        return new Promise((resolver) => {
            const janela = document.createElement("dialog");
            janela.className = "sigs-janela";
            janela.setAttribute("aria-labelledby", "sigs-janela-titulo");

            const formulario = document.createElement("form");
            formulario.method = "dialog";

            const cabecalho = document.createElement("h2");
            cabecalho.id = "sigs-janela-titulo";
            cabecalho.textContent = titulo;
            formulario.appendChild(cabecalho);

            if (mensagem) {
                const paragrafo = document.createElement("p");
                paragrafo.className = "sigs-janela-mensagem";
                paragrafo.textContent = mensagem;
                formulario.appendChild(paragrafo);
            }
            if (conteudo) {
                formulario.appendChild(conteudo);
            }

            const erro = document.createElement("p");
            erro.className = "sigs-janela-erro";
            erro.setAttribute("role", "alert");
            formulario.appendChild(erro);

            const acoes = document.createElement("div");
            acoes.className = "sigs-janela-acoes";
            const botaoCancelar = document.createElement("button");
            botaoCancelar.type = "button";
            botaoCancelar.className = "botao botao-secundario";
            botaoCancelar.textContent = "Cancelar";
            const botaoConfirmar = document.createElement("button");
            botaoConfirmar.type = "submit";
            botaoConfirmar.className = `botao ${perigo ? "botao-alerta" : "botao-primario"}`;
            botaoConfirmar.textContent = textoConfirmar;
            acoes.append(botaoCancelar, botaoConfirmar);
            formulario.appendChild(acoes);
            janela.appendChild(formulario);

            let resultado = valorCancelar;
            const fechar = () => janela.close();

            botaoCancelar.addEventListener("click", fechar);
            janela.addEventListener("click", (evento) => {
                if (evento.target === janela) {
                    fechar();
                }
            });
            formulario.addEventListener("submit", (evento) => {
                const resposta = aoConfirmar();
                if (resposta.erro) {
                    evento.preventDefault();
                    erro.textContent = resposta.erro;
                    return;
                }
                resultado = resposta.valor;
            });
            janela.addEventListener("close", () => {
                janela.remove();
                resolver(resultado);
            });

            document.body.appendChild(janela);
            janela.showModal();
            const primeiroCampo = conteudo && conteudo.querySelector("input");
            (primeiroCampo || botaoConfirmar).focus();
        });
    }

    /** Pede confirmação. Resolve ``true`` só se a pessoa confirmar. */
    function confirmar({ titulo, mensagem, textoConfirmar = "Confirmar", perigo = false }) {
        return abrirJanela({
            titulo, mensagem, textoConfirmar, perigo,
            valorCancelar: false,
            aoConfirmar: () => ({ valor: true }),
        });
    }

    /**
     * Pede um texto (ex.: novo nome, nova senha). Resolve com o texto
     * digitado (sem espaços nas pontas) ou ``null`` se cancelar.
     * ``validar(valor)`` pode devolver uma mensagem de erro para manter a
     * janela aberta.
     */
    function pedirTexto({ titulo, mensagem = "", rotulo, valorInicial = "", tipo = "text", textoConfirmar = "Salvar", validar = null, perigo = false }) {
        const campo = document.createElement("label");
        campo.className = "sigs-janela-campo";
        campo.textContent = rotulo;
        const entrada = document.createElement("input");
        entrada.type = tipo;
        entrada.value = valorInicial;
        entrada.autocomplete = "off";
        campo.appendChild(entrada);

        return abrirJanela({
            titulo, mensagem, textoConfirmar,
            conteudo: campo,
            perigo,
            valorCancelar: null,
            aoConfirmar: () => {
                const valor = entrada.value.trim();
                const mensagemErro = validar ? validar(valor) : (valor ? null : "Preencha o campo.");
                return mensagemErro ? { erro: mensagemErro } : { valor };
            },
        });
    }

    // ------------------------------------------------------------------
    // Rede
    // ------------------------------------------------------------------

    // Id do usuário para quem a página foi montada (layout.html). Vai em toda
    // requisição: se outra aba trocar o login do navegador, o servidor
    // recusa (409) em vez de entregar dados de outro usuário/empresa.
    const USUARIO_DA_PAGINA = document.querySelector('meta[name="sigs-usuario"]')?.content || "";

    function cabecalhosDaPagina(extras = {}) {
        return USUARIO_DA_PAGINA ? { "X-SIGS-Usuario": USUARIO_DA_PAGINA, ...extras } : extras;
    }

    let recarregandoPorTrocaDeLogin = false;

    /** Login trocado em outra aba: avisa e recarrega a página com o usuário certo. */
    function tratarSessaoTrocada(mensagem) {
        if (!recarregandoPorTrocaDeLogin) {
            recarregandoPorTrocaDeLogin = true;
            avisar(mensagem, "erro");
            setTimeout(() => window.location.assign("/"), 2500);
        }
        throw new Error(mensagem);
    }

    /**
     * Chama a API do SIGS (JSON). Sessão expirada leva ao login; qualquer
     * outro erro vira ``Error`` com a mensagem enviada pelo servidor.
     */
    async function api(url, opcoes = {}) {
        const cabecalhos = opcoes.body instanceof FormData ? {} : { "Content-Type": "application/json" };
        const resposta = await fetch(url, { ...opcoes, headers: cabecalhosDaPagina({ ...cabecalhos, ...(opcoes.headers || {}) }) });
        const dados = await resposta.json().catch(() => ({}));

        if (resposta.status === 409 && dados.sessao_trocada) {
            tratarSessaoTrocada(dados.erro);
        }
        if (resposta.status === 401) {
            window.location.href = "/login";
            throw new Error("Sessão expirada. Faça login novamente.");
        }
        if (!resposta.ok || dados.sucesso === false) {
            throw new Error(dados.erro || `Erro inesperado (HTTP ${resposta.status}).`);
        }
        return dados;
    }

    function nomeDoArquivo(resposta, padrao) {
        const disposicao = resposta.headers.get("Content-Disposition") || "";
        const utf8 = disposicao.match(/filename\*=UTF-8''([^;]+)/i);
        if (utf8) {
            return decodeURIComponent(utf8[1]);
        }
        const simples = disposicao.match(/filename="?([^";]+)"?/i);
        return simples ? simples[1] : padrao;
    }

    /** Baixa um arquivo gerado pelo servidor, mostrando o erro (se houver) em um aviso. */
    async function baixar(url) {
        try {
            const resposta = await fetch(url, { headers: cabecalhosDaPagina() });
            if (!resposta.ok) {
                const dados = await resposta.json().catch(() => ({}));
                if (dados.sessao_trocada) {
                    tratarSessaoTrocada(dados.erro);
                }
                throw new Error(dados.erro || `Não foi possível gerar o arquivo (HTTP ${resposta.status}).`);
            }
            const arquivo = await resposta.blob();
            const endereco = URL.createObjectURL(arquivo);
            const link = document.createElement("a");
            link.href = endereco;
            link.download = nomeDoArquivo(resposta, "relatorio");
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(endereco), 1000);
            avisar("Download iniciado.", "sucesso");
        } catch (erro) {
            avisar(erro.message, "erro");
        }
    }

    /**
     * Atualiza só o conteúdo de um bloco (ex.: o corpo de uma tabela)
     * buscando a página atual de novo no servidor — sem recarregar a
     * página, sem perder rolagem, busca digitada ou formulário aberto.
     */
    async function recarregarTrecho(seletor) {
        const resposta = await fetch(window.location.href, { headers: cabecalhosDaPagina({ Accept: "text/html" }) });
        if (resposta.status === 409) {
            tratarSessaoTrocada((await resposta.json()).erro);
        }
        if (!resposta.ok) {
            throw new Error("Não foi possível atualizar a lista.");
        }
        const pagina = new DOMParser().parseFromString(await resposta.text(), "text/html");
        const novo = pagina.querySelector(seletor);
        const atual = document.querySelector(seletor);
        if (novo && atual) {
            atual.innerHTML = novo.innerHTML;
            atual.dispatchEvent(new CustomEvent("sigs:trecho-atualizado", { bubbles: true }));
        }
    }

    /**
     * Atualização automática econômica:
     *  - só chama ``aoMudar`` quando a resposta é diferente da anterior;
     *  - pausa enquanto a aba está oculta e atualiza ao voltar;
     *  - em erro de rede, espera cada vez mais (até 30 s) antes de tentar
     *    de novo, e volta ao normal quando o servidor responde;
     *  - nunca deixa duas consultas ao mesmo tempo (a anterior é cancelada).
     *
     * @param {{executar: (sinal: AbortSignal) => Promise<any>, intervaloMs: number,
     *          aoMudar: (dados: any) => void, aoErro?: (erro: Error) => void}} opcoes
     * ``agora()`` consulta na hora e sempre redesenha (use depois de uma
     * ação do usuário, como trocar um filtro).
     *
     * @returns {{agora: () => void, parar: () => void}}
     */
    function polling({ executar, intervaloMs, aoMudar, aoErro = null }) {
        let assinaturaAnterior = null;
        let espera = intervaloMs;
        let temporizador = null;
        let controle = null;
        let ativo = true;

        async function rodada() {
            clearTimeout(temporizador);
            if (!ativo) {
                return;
            }
            if (document.hidden) {
                return; // retoma no evento visibilitychange
            }
            if (controle) {
                controle.abort();
            }
            controle = new AbortController();
            try {
                const dados = await executar(controle.signal);
                const assinatura = JSON.stringify(dados);
                if (assinatura !== assinaturaAnterior) {
                    assinaturaAnterior = assinatura;
                    aoMudar(dados);
                }
                espera = intervaloMs;
            } catch (erro) {
                if (erro.name === "AbortError") {
                    return;
                }
                espera = Math.min(espera * 2, INTERVALO_MAXIMO_ERRO_MS);
                if (aoErro) {
                    aoErro(erro);
                }
            }
            if (ativo) {
                temporizador = setTimeout(rodada, espera);
            }
        }

        document.addEventListener("visibilitychange", () => {
            if (!document.hidden) {
                rodada();
            }
        });
        rodada();

        return {
            agora() {
                assinaturaAnterior = null;
                return rodada();
            },
            parar() {
                ativo = false;
                clearTimeout(temporizador);
                if (controle) {
                    controle.abort();
                }
            },
        };
    }

    return { avisar, confirmar, pedirTexto, api, baixar, recarregarTrecho, polling };
})();
