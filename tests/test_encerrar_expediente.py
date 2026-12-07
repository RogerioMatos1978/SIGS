# -*- coding: utf-8 -*-
"""
test_encerrar_expediente.py
===========================

"Encerrar expediente" (administrador): finaliza quem está em atendimento,
cancela quem ainda aguarda, bloqueia a emissão de todas as empresas como
"Fim do expediente", libera as mesas/guichês e encerra as sessões de
recrutadores e atendentes. Os relatórios passam a refletir o dia fechado.
"""

import pytest

import auth
import database

CONFIRMACAO = {"confirmar": "ENCERRAR"}


def _app():
    import app as app_modulo

    return app_modulo.app


def _admin():
    database.criar_usuario("Admin", "admin_exp", auth.gerar_hash_senha("SenhaForte123"), perfil="admin")
    cliente = _app().test_client()
    cliente.post("/login", data={"login": "admin_exp", "senha": "SenhaForte123"})
    return cliente


def _recrutador(empresa):
    cliente = _app().test_client()
    chave = database.obter_empresa_por_id(empresa.id).chave_acesso
    cliente.post(f"/empresas/{empresa.id}/entrar", data={"nome_completo": "Rogerio", "chave": chave})
    return cliente


def _dia_em_andamento():
    alfa = database.criar_empresa("Empresa Alfa")
    beta = database.criar_empresa("Empresa Beta")
    for _ in range(3):
        database.criar_senha(empresa_id=alfa.id, empresa=alfa.nome)
    database.criar_senha(empresa_id=beta.id, empresa=beta.nome)
    database.chamar_proxima(guiche="Mesa 01 — Empresa Alfa", usuario="R", empresa_id=alfa.id)  # em atendimento
    return alfa, beta


def test_encerrar_finaliza_atendimentos_e_cancela_quem_aguarda(banco_teste):
    _dia_em_andamento()

    resumo = database.encerrar_expediente("Admin")

    assert resumo["finalizadas"] == 1
    assert resumo["canceladas"] == 3
    assert database.contar_aguardando() == 0
    assert database.listar_ids_em_atendimento() == []
    finalizada = [s for s in database.listar_senhas_periodo() if s["status"] == "Finalizada"][0]
    assert finalizada["hora_finalizada"]


def test_encerrar_bloqueia_todas_as_empresas_como_fim_do_expediente(banco_teste):
    alfa, beta = _dia_em_andamento()
    database.bloquear_emissao_empresa(beta.id, "almoco")

    database.encerrar_expediente("Admin")

    for empresa in (alfa, beta):
        assert database.obter_empresa_por_id(empresa.id).emissao_bloqueada_motivo == "fim_expediente"
    fixas = [e for e in database.listar_empresas() if e["nome"] in database.NOMES_EMPRESAS_FIXAS]
    assert all(not e.get("emissao_bloqueada_em") for e in fixas)


def test_encerrar_atualiza_relatorios(banco_teste):
    _dia_em_andamento()

    database.encerrar_expediente("Admin")

    kpis = database.resumo_kpis_periodo()
    assert (kpis["emitidas"], kpis["atendidas"], kpis["canceladas"]) == (1, 1, 3)
    assert kpis["taxa_atendimento"] == 100.0


def test_encerrar_libera_mesas_e_derruba_sessoes_de_recrutadores(banco_teste):
    alfa, _ = _dia_em_andamento()
    recrutador = _recrutador(alfa)
    assert recrutador.get("/api/fila").status_code == 200
    admin = _admin()

    resposta = admin.post("/api/admin/encerrar-expediente", json=CONFIRMACAO)

    assert resposta.status_code == 200
    assert recrutador.get("/api/fila").status_code == 401
    assert admin.get("/api/admin/expediente/resumo").status_code == 200  # administrador continua
    with database.get_connection() as conexao:
        assert conexao.execute("SELECT COUNT(*) FROM guiches_empresa_ocupados").fetchone()[0] == 0
    assert _recrutador(alfa).get("/api/fila").status_code == 200  # entrar de novo funciona


def test_api_exige_confirmacao_escrita(banco_teste):
    _dia_em_andamento()
    admin = _admin()

    resposta = admin.post("/api/admin/encerrar-expediente", json={"confirmar": "sim"})

    assert resposta.status_code == 400
    assert database.contar_aguardando() == 3


def test_so_administrador_encerra(banco_teste):
    alfa, _ = _dia_em_andamento()

    assert _recrutador(alfa).post("/api/admin/encerrar-expediente", json=CONFIRMACAO).status_code == 403
    assert database.contar_aguardando() == 3


def test_resumo_antes_de_encerrar(banco_teste):
    _dia_em_andamento()

    dados = _admin().get("/api/admin/expediente/resumo").get_json()

    assert (dados["em_atendimento"], dados["aguardando"], dados["empresas"]) == (1, 3, 2)


def test_configuracoes_tem_card_encerrar_expediente(banco_teste):
    html = _admin().get("/configuracoes").get_data(as_text=True)

    assert 'id="btn-encerrar-expediente"' in html


# ---------------- Painel: frase do bloqueio e saída da empresa ----------------

@pytest.mark.parametrize(
    "motivo, frase",
    [("almoco", "Parada para almoço"), ("lanche", "Parada para lanche"), ("fim_expediente", "Fim do expediente")],
)
def test_cartao_da_empresa_mostra_frase_do_bloqueio(banco_teste, motivo, frase):
    alfa, _ = _dia_em_andamento()
    database.bloquear_emissao_empresa(alfa.id, motivo)

    item = next(e for e in _app().test_client().get("/api/painel/status").get_json()["por_empresa"] if e["empresa_id"] == alfa.id)

    assert item["bloqueio"] == frase


def test_empresa_sem_bloqueio_nao_tem_frase(banco_teste):
    alfa, _ = _dia_em_andamento()

    item = next(e for e in _app().test_client().get("/api/painel/status").get_json()["por_empresa"] if e["empresa_id"] == alfa.id)

    assert item["bloqueio"] is None


def test_empresa_sai_do_painel_quando_encerrou_e_nao_tem_mais_ninguem(banco_teste):
    alfa, beta = _dia_em_andamento()
    database.bloquear_emissao_empresa(alfa.id, "fim_expediente")  # ainda tem gente em atendimento e aguardando
    database.bloquear_emissao_empresa(beta.id, "fim_expediente")
    senha_beta = [s for s in database.listar_senhas_periodo(empresa_id=beta.id)][0]
    database.cancelar_senha(senha_beta["id"])  # Beta não tem mais ninguém

    nomes = [e["empresa"] for e in _app().test_client().get("/api/painel/status").get_json()["por_empresa"]]

    assert nomes == ["Empresa Alfa"]


def test_empresa_em_almoco_sem_ninguem_continua_no_painel(banco_teste):
    gama = database.criar_empresa("Empresa Gama")
    database.bloquear_emissao_empresa(gama.id, "almoco")

    nomes = [e["empresa"] for e in _app().test_client().get("/api/painel/status").get_json()["por_empresa"]]

    assert "Empresa Gama" in nomes


def test_cartao_da_tv_desenha_a_frase_ao_lado_do_nome():
    from pathlib import Path

    raiz = Path(__file__).resolve().parent.parent
    js = (raiz / "static/js/painel.js").read_text(encoding="utf-8")
    css = (raiz / "static/css/style.css").read_text(encoding="utf-8")

    assert "tv-cartao-bloqueio" in js and "empresa.bloqueio" in js
    assert ".tv-cartao-bloqueio" in css and ".tv-cartao-bloqueio--fim_expediente" in css
