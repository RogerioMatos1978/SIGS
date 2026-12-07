# -*- coding: utf-8 -*-
"""
test_relatorios_api.py
======================

API e tela de Relatórios: validação do período, comparação com o período
anterior, frases de destaque e recorte do recrutador.
"""

import pytest

import auth
import database

MENSAGEM_DATAS_INVERTIDAS = "A data inicial não pode ser maior que a data final."


def _cliente(login: str, perfil: str = "admin", empresa_id=None):
    import app as app_modulo

    database.criar_usuario(f"Usuário {login}", login, auth.gerar_hash_senha("SenhaForte123"), perfil=perfil, empresa_id=empresa_id)
    cliente = app_modulo.app.test_client()
    cliente.post("/login", data={"login": login, "senha": "SenhaForte123"})
    return cliente


def _cliente_recrutador(empresa_id: int):
    """Recrutador entra pela chave de acesso da empresa (nome + 8 dígitos)."""
    import app as app_modulo

    chave = database.obter_empresa_por_id(empresa_id).chave_acesso
    cliente = app_modulo.app.test_client()
    cliente.post(f"/empresas/{empresa_id}/entrar", data={"nome_completo": "Recrutadora", "chave": chave})
    return cliente


def _senha_em(empresa, data_hora: str):
    senha = database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    with database.get_connection() as conexao:
        conexao.execute("UPDATE senhas SET data_hora = ? WHERE id = ?", (data_hora, senha.id))
        conexao.commit()
    return senha


@pytest.fixture
def admin(banco_teste):
    return _cliente("admin_rel")


def test_resumo_datas_invertidas_retorna_400(admin):
    resposta = admin.get("/api/relatorios/resumo?inicio=2026-12-10&fim=2026-12-01")

    assert resposta.status_code == 400
    assert resposta.get_json()["erro"] == MENSAGEM_DATAS_INVERTIDAS


def test_resumo_data_malformada_retorna_400(admin):
    resposta = admin.get("/api/relatorios/resumo?inicio=31/12/2026")

    assert resposta.status_code == 400
    assert "data" in resposta.get_json()["erro"].lower()


@pytest.mark.parametrize("formato", ["csv", "excel", "pdf", "empresas/pdf"])
def test_exportacoes_com_datas_invertidas_retornam_400(admin, formato):
    resposta = admin.get(f"/api/relatorios/{formato}?inicio=2026-12-10&fim=2026-12-01")

    assert resposta.status_code == 400
    assert resposta.get_json()["erro"] == MENSAGEM_DATAS_INVERTIDAS


def test_resumo_comparativo_null_sem_periodo(admin):
    dados = admin.get("/api/relatorios/resumo").get_json()

    assert dados["sucesso"] is True
    assert dados["comparativo"] is None


def test_resumo_comparativo_calcula_variacao(admin):
    empresa = database.criar_empresa("Empresa Alfa")
    # Período anterior (01–02/12): 2 senhas. Período atual (03–04/12): 3.
    for data_hora in ("2026-12-01 09:00:00", "2026-12-02 09:00:00",
                      "2026-12-03 09:00:00", "2026-12-03 10:00:00", "2026-12-04 09:00:00"):
        _senha_em(empresa, data_hora)

    dados = admin.get("/api/relatorios/resumo?inicio=2026-12-03&fim=2026-12-04").get_json()

    assert dados["kpis"]["emitidas"] == 3
    assert dados["comparativo"]["emitidas"] == 50.0
    # Nenhuma atendida em nenhum dos dois períodos: variação indefinida.
    assert dados["comparativo"]["atendidas"] is None


def test_resumo_traz_series_ranking_e_destaques(admin):
    empresa = database.criar_empresa("Empresa Alfa")
    _senha_em(empresa, "2026-12-03 09:15:00")

    dados = admin.get("/api/relatorios/resumo?inicio=2026-12-03&fim=2026-12-03").get_json()

    assert dados["periodo"] == {"inicio": "2026-12-03", "fim": "2026-12-03"}
    assert {"emitidas", "atendidas", "fila_agora"} <= set(dados["kpis"])
    assert len(dados["por_dia"]) == 1
    assert len(dados["por_hora"]) == 24
    assert dados["ranking"][0]["empresa"] == "Empresa Alfa"
    assert 1 <= len(dados["destaques"]) <= 4
    assert all(isinstance(frase, str) and frase for frase in dados["destaques"])


def test_destaque_aponta_horario_de_pico(admin):
    empresa = database.criar_empresa("Empresa Alfa")
    _senha_em(empresa, "2026-12-03 09:15:00")
    _senha_em(empresa, "2026-12-03 09:40:00")
    _senha_em(empresa, "2026-12-03 14:00:00")

    dados = admin.get("/api/relatorios/resumo?inicio=2026-12-03&fim=2026-12-03").get_json()

    assert any("9h" in frase for frase in dados["destaques"])


def test_admin_filtra_ranking_por_empresa(admin):
    empresa_a = database.criar_empresa("Empresa A")
    empresa_b = database.criar_empresa("Empresa B")
    _senha_em(empresa_a, "2026-12-03 09:00:00")
    _senha_em(empresa_b, "2026-12-03 09:00:00")

    dados = admin.get(f"/api/relatorios/resumo?empresa_id={empresa_a.id}").get_json()

    assert [item["empresa"] for item in dados["ranking"]] == ["Empresa A"]


def test_recrutador_ve_so_propria_empresa_mesmo_apos_renomear(banco_teste):
    empresa_a = database.criar_empresa("Empresa A")
    empresa_b = database.criar_empresa("Empresa B")
    _senha_em(empresa_a, "2026-12-03 09:00:00")
    _senha_em(empresa_b, "2026-12-03 09:00:00")
    recrutador = _cliente_recrutador(empresa_a.id)
    database.renomear_empresa(empresa_a.id, "Empresa A Nova")

    dados = recrutador.get(f"/api/relatorios/resumo?empresa_id={empresa_b.id}").get_json()

    assert [item["empresa"] for item in dados["ranking"]] == ["Empresa A Nova"]
    assert dados["kpis"]["emitidas"] == 1


def test_painel_geral_usa_mesmos_indicadores(banco_teste):
    import app as app_modulo

    empresa = database.criar_empresa("Empresa Alfa")
    database.criar_senha(empresa_id=empresa.id, empresa=empresa.nome)
    database.chamar_proxima(guiche="Guichê 01", usuario="Atendente")

    dados = app_modulo.app.test_client().get("/api/painel/geral/status").get_json()

    assert dados["resumo_feirao"]["total_emitidas"] == 1
    assert dados["resumo_feirao"]["total_atendidas"] == 1
    assert isinstance(dados["resumo_feirao"]["espera_media"], str)


def test_formatar_tempo_legivel():
    import app as app_modulo

    assert app_modulo._formatar_tempo_legivel(0) == "—"
    assert app_modulo._formatar_tempo_legivel(42) == "42 s"
    assert app_modulo._formatar_tempo_legivel(300) == "5 min"
    assert app_modulo._formatar_tempo_legivel(330) == "5 min 30 s"
    assert app_modulo._formatar_tempo_legivel(3900) == "1 h 05 min"


def test_tela_relatorios_renderiza_blocos_do_painel(admin):
    html = admin.get("/relatorios").get_data(as_text=True)

    for marcador in ('id="filtros"', 'id="kpis"', 'id="destaques"', 'id="glossario"', 'id="filtro-empresa"',
                     "css/relatorios.css", "Como ler este painel"):
        assert marcador in html


def test_tela_relatorios_do_recrutador_sem_seletor_de_empresa(banco_teste):
    empresa = database.criar_empresa("Empresa A")
    html = _cliente_recrutador(empresa.id).get("/relatorios").get_data(as_text=True)

    assert 'id="kpis"' in html
    assert 'id="filtro-empresa"' not in html
