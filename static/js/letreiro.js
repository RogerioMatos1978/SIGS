/**
 * letreiro.js
 * ===========
 * Rodapé de avisos dos painéis de TV (ver templates/_letreiro.html):
 * mostra as empresas que pausaram a emissão de senhas, com o texto
 * correndo como nas notícias de TV. Cada painel chama
 * ``SIGS.letreiro.atualizar(dados.empresas_bloqueadas)`` a cada
 * atualização; a faixa some quando a lista vem vazia.
 */

"use strict";

window.SIGS = window.SIGS || {};

window.SIGS.letreiro = (() => {
    // O tempo de uma volta cresce com o tamanho do texto, para qualquer
    // aviso andar no mesmo ritmo de leitura.
    const PIXELS_POR_SEGUNDO = 90;
    const DURACAO_MINIMA_S = 12;
    const SEPARADOR = "   •   ";

    const elementoLetreiro = document.getElementById("letreiro-bloqueios");
    const elementoTexto = document.getElementById("letreiro-texto");

    function montarTexto(bloqueadas) {
        return bloqueadas
            .map(
                (item) =>
                    `${item.empresa} — ${item.situacao}: não está emitindo novas senhas. ` +
                    "As senhas já emitidas serão atendidas."
            )
            .join(SEPARADOR);
    }

    /** Mostra (ou esconde) os avisos. Só reinicia a animação quando o texto muda. */
    function atualizar(bloqueadas) {
        const texto = bloqueadas && bloqueadas.length ? montarTexto(bloqueadas) : "";
        if (texto === elementoTexto.textContent) {
            return;
        }
        elementoTexto.textContent = texto;
        elementoLetreiro.hidden = !texto;
        if (texto) {
            const distancia = elementoTexto.scrollWidth + elementoLetreiro.clientWidth;
            elementoTexto.style.animationDuration = `${Math.max(DURACAO_MINIMA_S, distancia / PIXELS_POR_SEGUNDO)}s`;
        }
    }

    return { atualizar };
})();
