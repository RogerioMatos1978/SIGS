# -*- coding: utf-8 -*-
"""
test_paginas_institucionais.py
==============================

Páginas "Sobre" e "Termos de Uso": abertas sem login e com links na
tela de login, no menu lateral e no rodapé.
"""

import auth
import database
from config import SIGS_VERSAO


def _cliente():
    import app as app_modulo

    return app_modulo.app.test_client()


def test_sobre_abre_sem_login_com_desenvolvedor_e_versao(banco_teste):
    resposta = _cliente().get("/sobre")
    html = resposta.get_data(as_text=True)

    assert resposta.status_code == 200
    assert "Rogério Matos" in html
    assert SIGS_VERSAO in html


def test_termos_abre_sem_login_com_lgpd_e_retencao(banco_teste):
    resposta = _cliente().get("/termos")
    html = resposta.get_data(as_text=True)

    assert resposta.status_code == 200
    assert "LGPD" in html
    assert "20 dias" in html


def test_login_tem_links_para_sobre_e_termos(banco_teste):
    html = _cliente().get("/login").get_data(as_text=True)

    assert 'href="/sobre"' in html
    assert 'href="/termos"' in html


def test_menu_lateral_tem_links_para_sobre_e_termos(banco_teste):
    database.criar_usuario("Admin", "admin_inst", auth.gerar_hash_senha("SenhaForte123"), perfil="admin")
    cliente = _cliente()
    cliente.post("/login", data={"login": "admin_inst", "senha": "SenhaForte123"})

    html = cliente.get("/sobre").get_data(as_text=True)

    assert 'class="sidebar"' in html
    assert html.count('href="/termos"') >= 2  # menu lateral + rodapé
