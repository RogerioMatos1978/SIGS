# -*- coding: utf-8 -*-
"""
test_sem_popups_navegador.py
============================

O SIGS usa as próprias janelas e avisos (static/js/ui.js). Nenhuma tela
pode abrir janelas nativas do navegador (alert/confirm/prompt) nem abrir
downloads em nova janela (window.open).
"""

import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PADRAO_POPUP = re.compile(r"\b(?:window\.)?(?:alert|confirm|prompt)\s*\(|window\.open\s*\(")


def _arquivos_de_interface():
    yield from (RAIZ / "static" / "js").glob("*.js")
    yield from (RAIZ / "templates").glob("*.html")


def test_nenhum_popup_nativo_do_navegador():
    ocorrencias = []
    for arquivo in _arquivos_de_interface():
        for numero, linha in enumerate(arquivo.read_text(encoding="utf-8").splitlines(), start=1):
            codigo = linha.split("//", 1)[0]
            if PADRAO_POPUP.search(codigo):
                ocorrencias.append(f"{arquivo.relative_to(RAIZ)}:{numero}: {linha.strip()}")

    assert ocorrencias == []


def test_ui_js_carregado_em_todas_as_paginas():
    layout = (RAIZ / "templates" / "layout.html").read_text(encoding="utf-8")

    assert "js/ui.js" in layout
