# -*- coding: utf-8 -*-
"""
test_expediente_fechado.py
==========================

Depois do "Encerrar expediente" o sistema fica FECHADO até o administrador
abrir um novo expediente: ninguém emite senha, nenhuma empresa reativa a
emissão (nem pelo recrutador, nem pela tela Empresas) e os painéis não
mostram o letreiro de AVISO.
"""

import auth
import database

CONFIRMACAO = {"confirmar": "ENCERRAR"}


def _app():
    import app as app_modulo

    return app_modulo.app


def _logar(login, perfil):
    database.criar_usuario(perfil.title(), login, auth.gerar_hash_senha("SenhaForte123"), perfil=perfil)
    cliente = _app().test_client()
    cliente.post("/login", data={"login": login, "senha": "SenhaForte123"})
    return cliente


def _recrutador(empresa):
    cliente = _app().test_client()
    chave = database.obter_empresa_por_id(empresa.id).chave_acesso
    cliente.post(f"/empresas/{empresa.id}/entrar", data={"nome_completo": "Rogerio", "chave": chave})
    return cliente


def _dia_encerrado():
    alfa = database.criar_empresa("Empresa Alfa")
    database.criar_senha(empresa_id=alfa.id, empresa=alfa.nome)
    database.encerrar_expediente("Admin")
    return alfa


def test_estado_do_expediente(banco_teste):
    assert database.obter_expediente_encerrado() is None
    _dia_encerrado()

    estado = database.obter_expediente_encerrado()

    assert estado["encerrado_por"] == "Admin" and estado["encerrado_em"]


def test_ninguem_emite_com_o_expediente_encerrado(banco_teste):
    alfa = _dia_encerrado()
    database.desbloquear_emissao_empresa(alfa.id)  # mesmo que a empresa esteja liberada
    emissor = _logar("emissor1", "emissor")

    resposta = emissor.post("/api/emitir", json={"empresa_id": alfa.id})

    assert resposta.status_code == 409
    assert "expediente" in resposta.get_json()["erro"].lower()


def test_lista_do_emissor_avisa_que_o_expediente_foi_encerrado(banco_teste):
    _dia_encerrado()

    dados = _logar("emissor1", "emissor").get("/api/empresas").get_json()

    assert dados["expediente_encerrado"] is True and dados["empresas"] == []


def test_botao_emitir_fica_indisponivel(banco_teste):
    _dia_encerrado()

    html = _logar("emissor1", "emissor").get("/").get_data(as_text=True)

    assert 'id="btn-emitir"' in html and 'id="btn-emitir" class="botao botao-primario botao-grande" disabled' in html
    assert "Expediente encerrado" in html


def test_fila_informa_expediente_encerrado(banco_teste):
    _dia_encerrado()

    assert _logar("emissor1", "emissor").get("/api/fila").get_json()["expediente_encerrado"] is True


def test_recrutador_nao_reativa_com_o_expediente_encerrado(banco_teste):
    alfa = _dia_encerrado()
    recrutador = _recrutador(alfa)

    resposta = recrutador.post("/api/reativar-emissao")

    assert resposta.status_code == 409
    assert database.obter_empresa_por_id(alfa.id).emissao_bloqueada_em
    html = recrutador.get("/").get_data(as_text=True)
    assert 'id="btn-reativar-emissao" class="botao botao-primario botao-grande" disabled' in html


def test_administrador_nao_reativa_empresa_com_o_expediente_encerrado(banco_teste):
    alfa = _dia_encerrado()
    admin = _logar("admin1", "admin")

    assert admin.post(f"/api/admin/empresas/{alfa.id}/reativar-emissao").status_code == 409
    assert "btn-reativar-emissao-empresa" not in admin.get("/admin/empresas").get_data(as_text=True)


def test_paineis_sem_letreiro_de_aviso_com_o_expediente_encerrado(banco_teste):
    alfa = _dia_encerrado()
    cliente = _app().test_client()

    for url in ("/api/painel/status", "/api/painel/geral/status", f"/api/painel/empresa/{alfa.id}/status"):
        assert cliente.get(url).get_json()["empresas_bloqueadas"] == [], url


def test_nao_encerra_duas_vezes(banco_teste):
    _dia_encerrado()

    assert _logar("admin1", "admin").post("/api/admin/encerrar-expediente", json=CONFIRMACAO).status_code == 409


def test_abrir_expediente_libera_a_emissao(banco_teste):
    alfa = _dia_encerrado()
    admin = _logar("admin1", "admin")

    resposta = admin.post("/api/admin/abrir-expediente")

    assert resposta.status_code == 200
    assert database.obter_expediente_encerrado() is None
    assert not database.obter_empresa_por_id(alfa.id).emissao_bloqueada_em
    assert _logar("emissor1", "emissor").post("/api/emitir", json={"empresa_id": alfa.id}).status_code != 409


def test_abrir_expediente_so_quando_encerrado_e_so_administrador(banco_teste):
    alfa = database.criar_empresa("Empresa Alfa")
    admin = _logar("admin1", "admin")

    assert admin.post("/api/admin/abrir-expediente").status_code == 409
    database.encerrar_expediente("Admin")
    assert _recrutador(alfa).post("/api/admin/abrir-expediente").status_code == 403


def test_configuracoes_troca_o_botao_quando_encerrado(banco_teste):
    admin = _logar("admin1", "admin")
    assert 'id="btn-abrir-expediente"' not in admin.get("/configuracoes").get_data(as_text=True)

    _dia_encerrado()
    html = admin.get("/configuracoes").get_data(as_text=True)

    assert 'id="btn-abrir-expediente"' in html and 'id="btn-encerrar-expediente"' not in html
