# -*- coding: utf-8 -*-
"""
test_rotas_regressao.py
=======================

Rotas que leem ``empresa_id`` do corpo JSON: precisam responder com a
mensagem de validação (400), nunca com erro interno (500).
"""

import auth
import database


def _admin():
    import app as app_modulo

    database.criar_usuario("Admin", "admin_reg", auth.gerar_hash_senha("SenhaForte123"), perfil="admin")
    cliente = app_modulo.app.test_client()
    cliente.post("/login", data={"login": "admin_reg", "senha": "SenhaForte123"})
    return cliente


def test_emitir_sem_empresa_pede_empresa(banco_teste):
    resposta = _admin().post("/api/emitir", json={"impressora": "Qualquer"})

    assert resposta.status_code == 400
    assert resposta.get_json()["erro"] == "Selecione a empresa para emitir a senha."


def test_definir_empresa_de_usuario_inexistente_nao_quebra(banco_teste):
    resposta = _admin().post("/api/admin/usuarios/9999/empresa", json={"empresa_id": "abc"})

    assert resposta.status_code in (400, 404)
