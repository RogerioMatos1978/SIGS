/**
 * painel.js
 * =========
 * Painel de chamadas da TV (templates/painel.html), feito para muitas
 * empresas chamando ao mesmo tempo.
 *
 * Como nenhuma chamada se perde nem se sobrepõe:
 *  1. A TV guarda o id da última chamada que já recebeu e, a cada
 *     atualização, pede ao servidor só as chamadas feitas DEPOIS dela
 *     (/api/painel/status?desde=<id>). Todas chegam, em ordem.
 *  2. As chamadas novas entram numa fila de anúncios. Cada anúncio fica
 *     ~4,5 s em destaque, com bip. Se a fila acumular (mais de 3), até 4
 *     chamadas são mostradas juntas; com mais de 8 esperando, cada anúncio
 *     dura 3 s — assim a TV nunca fica muito atrasada.
 *  3. A grade mostra as senhas em atendimento de cada empresa (até 5);
 *     acima de 30 empresas, as páginas trocam sozinhas.
 *  4. Senhas finalizadas saem da tela: o servidor informa quais ainda estão
 *     em atendimento (``em_atendimento``) e o destaque e "Também chamadas"
 *     só mantêm essas.
 *  5. A coluna "Senhas aguardando" mostra o total na fila e as últimas
 *     senhas emitidas.
 */

"use strict";

const TEMPO_ATUALIZACAO_MS = (window.SIGS_CONFIG && window.SIGS_CONFIG.tempoAtualizacaoMs) || 2000;
const DURACAO_ANUNCIO_MS = 4500;
// Com muitas chamadas esperando, cada anúncio fica menos tempo, para a TV
// alcançar logo as chamadas mais recentes.
const DURACAO_ANUNCIO_RAPIDO_MS = 3000;
const FILA_PARA_ACELERAR = 8;
const MAX_ANUNCIOS_JUNTOS = 4;
const FILA_PARA_AGRUPAR = 3;
const QTD_TAMBEM_CHAMADAS = 6;
const EMPRESAS_POR_PAGINA = 30;
const TROCA_PAGINA_MS = 15000;

const elementoData = document.getElementById("painel-data");
const elementoHora = document.getElementById("painel-hora");
const elementoAnuncio = document.getElementById("tv-anuncio");
const elementoFilaInfo = document.getElementById("tv-fila-info");
const elementoRecentes = document.getElementById("tv-recentes");
const elementoGrade = document.getElementById("grade-empresas");
const elementoPaginaInfo = document.getElementById("tv-pagina-info");
const elementoAguardando = document.getElementById("tv-aguardando");
const elementoTotalAguardando = document.getElementById("tv-total-aguardando");

// null = TV recém-aberta: o servidor só informa o id atual, sem reanunciar o histórico.
let ultimoEventoId = null;
const filaAnuncios = [];
let anunciando = false;
let anunciadas = []; // da mais nova para a mais antiga
let empresas = [];
let paginaAtual = 0;
let empresasChamandoAgora = new Set();
let emAtendimento = new Set();
let loteEmDestaque = [];

function formatarNumero(numero) {
    return String(numero).padStart(3, "0");
}

function criar(tag, classe, texto = "") {
    const elemento = document.createElement(tag);
    if (classe) {
        elemento.className = classe;
    }
    elemento.textContent = texto;
    return elemento;
}

// -----------------------------------------------------------------------
// Fila de anúncios
// -----------------------------------------------------------------------

function enfileirar(chamadas) {
    filaAnuncios.push(...chamadas);
    atualizarInfoFila();
    if (!anunciando) {
        proximoAnuncio();
    }
}

function proximoAnuncio() {
    if (filaAnuncios.length === 0) {
        anunciando = false;
        atualizarInfoFila();
        limparDestaqueFinalizado();
        return;
    }
    anunciando = true;
    const quantidade = filaAnuncios.length > FILA_PARA_AGRUPAR ? Math.min(MAX_ANUNCIOS_JUNTOS, filaAnuncios.length) : 1;
    const lote = filaAnuncios.splice(0, quantidade);

    mostrarAnuncio(lote);
    anunciadas = [...lote.slice().reverse(), ...anunciadas].slice(0, QTD_TAMBEM_CHAMADAS + MAX_ANUNCIOS_JUNTOS);
    renderizarTambemChamadas();
    empresasChamandoAgora = new Set(lote.map((chamada) => chamada.empresa_id));
    renderizarGrade();
    atualizarInfoFila();
    tocarBip();

    setTimeout(proximoAnuncio, filaAnuncios.length > FILA_PARA_ACELERAR ? DURACAO_ANUNCIO_RAPIDO_MS : DURACAO_ANUNCIO_MS);
}

function mostrarAnuncio(lote) {
    loteEmDestaque = lote;
    const cartoes = lote.map((chamada) => {
        const cartao = criar("article", "tv-chamada");
        cartao.append(
            criar("span", "tv-chamada-numero", formatarNumero(chamada.numero)),
            criar("span", "tv-chamada-empresa", chamada.empresa),
            criar("span", "tv-chamada-mesa", chamada.mesa || "")
        );
        return cartao;
    });
    elementoAnuncio.className = `tv-anuncio tv-anuncio--${lote.length}`;
    elementoAnuncio.replaceChildren(...cartoes);
    // Reinicia a animação de entrada mesmo em anúncios seguidos.
    void elementoAnuncio.offsetWidth;
    elementoAnuncio.classList.add("animar");
}

function atualizarInfoFila() {
    elementoFilaInfo.textContent = filaAnuncios.length
        ? `+ ${filaAnuncios.length} chamada(s) a seguir`
        : "";
}

/** "Também chamadas": anunciadas antes do destaque atual e ainda em atendimento. */
function renderizarTambemChamadas() {
    const noDestaque = new Set(loteEmDestaque.map((chamada) => chamada.id));
    const visiveis = anunciadas.filter((chamada) => !noDestaque.has(chamada.id) && emAtendimento.has(chamada.senha_id));
    const itens = visiveis.slice(0, QTD_TAMBEM_CHAMADAS).map((chamada) => {
        const item = criar("li", "tv-recente");
        item.append(
            criar("span", "tv-recente-numero", formatarNumero(chamada.numero)),
            criar("span", "tv-recente-empresa", chamada.empresa),
            criar("span", "tv-recente-mesa", chamada.mesa || "")
        );
        return item;
    });
    elementoRecentes.replaceChildren(...itens);
}

/** Depois que a fila de anúncios acaba, tira do destaque as senhas já finalizadas. */
function limparDestaqueFinalizado() {
    if (anunciando || loteEmDestaque.length === 0) {
        return;
    }
    if (loteEmDestaque.every((chamada) => !emAtendimento.has(chamada.senha_id))) {
        loteEmDestaque = [];
        elementoAnuncio.className = "tv-anuncio";
        elementoAnuncio.replaceChildren(criar("p", "tv-anuncio-vazio", "Aguardando a próxima chamada…"));
    }
}

// -----------------------------------------------------------------------
// Senhas aguardando
// -----------------------------------------------------------------------

function renderizarAguardando(aguardando) {
    elementoTotalAguardando.textContent = aguardando.total.toLocaleString("pt-BR");
    elementoAguardando.replaceChildren(
        ...aguardando.ultimas.map((senha) => {
            const item = criar("li", "tv-aguardando-item");
            item.append(
                criar("span", "tv-aguardando-numero", formatarNumero(senha.numero)),
                criar("span", "tv-aguardando-empresa", senha.empresa)
            );
            return item;
        })
    );
}

// -----------------------------------------------------------------------
// Grade das empresas
// -----------------------------------------------------------------------

function colunasDaGrade(quantidade) {
    if (quantidade <= 4) return 2;
    if (quantidade <= 9) return 3;
    if (quantidade <= 16) return 4;
    if (quantidade <= 25) return 5;
    return 6;
}

function criarCartaoEmpresa(empresa) {
    const cartao = criar("article", "tv-cartao");
    if (empresasChamandoAgora.has(empresa.empresa_id)) {
        cartao.classList.add("tv-cartao--chamando");
    }
    const topo = criar("div", "tv-cartao-topo");
    topo.append(criar("h3", "tv-cartao-nome", empresa.empresa));
    if (empresa.bloqueio) {
        // Frase da pausa ao lado do nome: "Parada para almoço", "Fim do expediente"...
        topo.append(criar("span", `tv-cartao-bloqueio tv-cartao-bloqueio--${empresa.bloqueio_motivo}`, empresa.bloqueio));
    }
    cartao.append(topo);

    const [maisRecente, ...anteriores] = empresa.chamadas;
    if (!maisRecente) {
        cartao.classList.add("tv-cartao--livre");
        cartao.append(criar("p", "tv-cartao-vazio", "Ninguém em atendimento"));
        return cartao;
    }
    const principal = criar("div", "tv-cartao-principal");
    principal.append(
        criar("span", "tv-cartao-numero", formatarNumero(maisRecente.numero)),
        criar("span", "tv-cartao-mesa", maisRecente.mesa || "")
    );
    const lista = criar("ol", "tv-cartao-anteriores");
    anteriores.forEach((chamada) => lista.append(criar("li", "", formatarNumero(chamada.numero))));
    cartao.append(principal, lista);
    return cartao;
}

function renderizarGrade() {
    const totalPaginas = Math.max(1, Math.ceil(empresas.length / EMPRESAS_POR_PAGINA));
    paginaAtual %= totalPaginas;
    const visiveis = empresas.slice(paginaAtual * EMPRESAS_POR_PAGINA, (paginaAtual + 1) * EMPRESAS_POR_PAGINA);

    elementoGrade.style.setProperty("--colunas", colunasDaGrade(visiveis.length));
    elementoGrade.replaceChildren(...visiveis.map(criarCartaoEmpresa));
    elementoPaginaInfo.textContent = totalPaginas > 1 ? `Página ${paginaAtual + 1} de ${totalPaginas}` : "";
}

function trocarPagina() {
    if (empresas.length > EMPRESAS_POR_PAGINA) {
        paginaAtual += 1;
        renderizarGrade();
    }
}

// -----------------------------------------------------------------------
// Atualização
// -----------------------------------------------------------------------

/** Pede as chamadas novas (depois da última recebida), a grade e os avisos. */
async function buscarStatus(sinal) {
    const consulta = ultimoEventoId === null ? "" : `?desde=${ultimoEventoId}`;
    const dados = await SIGS.ui.api(`/api/painel/status${consulta}`, { signal: sinal });
    delete dados.hora; // o relógio anda sozinho na tela
    delete dados.chamada_atual; // usado pela tela do atendente, não por esta
    return dados;
}

function renderizarPainel(dados) {
    elementoData.textContent = dados.data;
    ultimoEventoId = dados.ultimo_evento_id;
    emAtendimento = new Set(dados.em_atendimento);
    empresas = dados.por_empresa;
    renderizarGrade();
    renderizarAguardando(dados.aguardando);
    renderizarTambemChamadas();
    limparDestaqueFinalizado();
    if (dados.chamadas_novas.length) {
        enfileirar(dados.chamadas_novas);
    }
    SIGS.letreiro.atualizar(dados.empresas_bloqueadas);
}

function atualizarRelogioLocal() {
    elementoHora.textContent = new Date().toLocaleTimeString("pt-BR");
}

/** Botão "Atualizar" (TV de toque): recarrega o painel inteiro se algo travar. */
function atualizarPainelInteiro(evento) {
    evento.currentTarget.disabled = true;
    evento.currentTarget.querySelector("span").textContent = "Atualizando…";
    window.location.reload();
}

function inicializar() {
    document.getElementById("btn-atualizar-painel").addEventListener("click", atualizarPainelInteiro);
    SIGS.ui.polling({
        executar: buscarStatus,
        intervaloMs: TEMPO_ATUALIZACAO_MS,
        aoMudar: renderizarPainel,
        aoErro: (erro) => console.error("Falha de comunicação com o servidor:", erro),
    });
    atualizarRelogioLocal();
    setInterval(atualizarRelogioLocal, 1000);
    setInterval(trocarPagina, TROCA_PAGINA_MS);
}

document.addEventListener("DOMContentLoaded", inicializar);
