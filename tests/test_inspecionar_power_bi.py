import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from zipfile import ZipFile

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "inspecionar-power-bi.py"
sys.path.insert(0, str(SCRIPT.parent))
SPEC = importlib.util.spec_from_file_location("inspecionar_power_bi", SCRIPT)
pbi = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pbi)

WORKSPACE = "00000000-0000-0000-0000-000000000001"
REPORT = "00000000-0000-0000-0000-000000000002"
MODEL = "00000000-0000-0000-0000-000000000003"
REPORT_URL = f"https://app.powerbi.com/groups/{WORKSPACE}/reports/{REPORT}/page?experience=power-bi"


def as_bytes(value):
    return json.dumps(value).encode()


class PowerBIInspection(unittest.TestCase):
    def test_pbix_layout_and_unread_binary_model(self):
        with tempfile.TemporaryDirectory() as directory:
            pbix = Path(directory) / "piloto.pbix"
            layout = {"sections": [{"name": "id", "displayName": "Pagamentos", "visualContainers": [
                {"x": 18, "config": json.dumps({"name": "v", "singleVisual": {"visualType": "card"}})}
            ]}]}
            with ZipFile(pbix, "w") as archive:
                archive.writestr("Report/Layout", json.dumps(layout, ensure_ascii=False).encode("utf-16"))
                archive.writestr("DataModel", "marcador de dados privados")
            result = pbi.inspect(str(pbix))
        self.assertEqual(result["paginas"][0]["visuais"][0]["posicao"], {"x": 18})
        self.assertIsNone(result["modelo"])
        self.assertTrue(any("binário PBIX" in gap for gap in result["lacunas"]))
        self.assertNotIn("dados privados", json.dumps(result))

    def test_enhanced_pbir_in_thin_pbix_and_pbit(self):
        project = SCRIPT.parents[1] / "docs" / "exemplos" / "power-bi-pagamentos"
        definition = next(project.glob("*.Report")) / "definition"
        with tempfile.TemporaryDirectory() as directory:
            for extension in ("pbix", "pbit"):
                with self.subTest(extension=extension):
                    package = Path(directory) / f"piloto.{extension}"
                    with ZipFile(package, "w") as archive:
                        if extension == "pbix":
                            archive.writestr("Connections", as_bytes({
                                "Connections": [{"ConnectionString": "host-sintetico"}],
                                "RemoteArtifacts": [{"DatasetId": MODEL}],
                            }))
                        else:
                            archive.writestr("Report/definition.pbir", as_bytes({
                                "datasetReference": {"byConnection": {"connectionString": "host-sintetico"}}
                            }))
                        for entry in definition.rglob("*.json"):
                            archive.write(entry, "Report/definition/" + entry.relative_to(definition).as_posix())
                    result = pbi.inspect(str(package))
                    self.assertTrue(result["layout_disponivel"])
                    self.assertEqual(result["paginas"][0]["nome"], "Pagamentos")
                    self.assertEqual(result["linhagem_visual"][0]["campo"], "Valor Pago")
                    self.assertIsNone(result["modelo"])
                    self.assertTrue(any("modelo semântico remoto" in gap for gap in result["lacunas"]))
                    self.assertNotIn("host-sintetico", json.dumps(result))
                    self.assertNotIn(MODEL, json.dumps(result))

    def test_legacy_query_resolves_local_alias(self):
        query = {
            "From": [{"Name": "p", "Entity": "Pagamentos"}],
            "Select": [{"Measure": {"Expression": {"SourceRef": {"Source": "p"}}, "Property": "Valor Pago"}}],
        }
        result = pbi.legacy_pages({"sections": [{"name": "pag", "visualContainers": [
            {"config": json.dumps({"name": "cartao", "singleVisual": {"prototypeQuery": query}}),
             "filters": "[{}]"}
        ]}]})
        visual = result[0]["visuais"][0]
        self.assertEqual(visual["campos"], [{"tabela": "Pagamentos", "campo": "Valor Pago", "tipo": "Measure"}])
        self.assertEqual(visual["filtros"], 1)

    def test_baseline_summarizes_model_rules_without_raw_expressions(self):
        original = {"model": {"tables": [{"name": "Pagamentos", "columns": [
            {"name": "calculada", "expression": "123 + 45"}],
            "measures": [{"name": "Pago", "expression": "SUM(Pagamentos[valor])",
                          "kpi": {"targetExpression": "500"}}],
            "partitions": [{"name": "Origem", "source": {"expression": "Databricks.Catalogs(\"privado\")"}}]
        }], "roles": [{"name": "Leitor", "tablePermissions": [
            {"name": "Pagamentos", "filterExpression": "[segredo] = 0",
             "columnPermissions": [{"name": "segredo", "metadataPermission": "none"}]}]}]}}
        result = pbi.model_inventory(as_bytes(original))
        self.assertEqual({rule["tipo"] for rule in result["regras"]},
                         {"Coluna calculada", "Partição", "RLS", "OLS"})
        self.assertEqual(result["kpis"][0]["nome"], "Pago")
        self.assertEqual(len(result["referencias_dax"][0]["assinatura"]), 64)
        self.assertNotIn("Databricks.Catalogs(\"privado", json.dumps(result))
        self.assertNotIn("[segredo] = 0", json.dumps(result))

    def test_tmdl_file_and_zip_inventory(self):
        fixture = SCRIPT.parents[1] / "docs" / "exemplos" / "power-bi-pagamentos" / "pagamentos.tmdl"
        model = pbi.inspect(str(fixture))["modelo"]
        self.assertEqual(model["referencias_dax"][0]["soma"], {"tabela": "Pagamentos", "coluna": "valor"})
        self.assertEqual(model["tabelas"][0]["colunas"], ["valor"])
        self.assertIn("Soma dos valores pagos", model["referencias_dax"][0]["descricao"])
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "modelo.zip"
            with ZipFile(archive, "w") as zip_file:
                zip_file.writestr("definition/tables/Pagamentos.tmdl", fixture.read_text() +
                                  '\n\tpartition Atual = m\n\t\tmode: directQuery\n'
                                  '\t\tsource = Value.NativeQuery(Fonte, "SELECT valor FROM exemplo.piloto.pagamentos")\n'
                                  '\tpartition Historico = entity\n\t\tmode: directLake\n'
                                  '\t\tsource\n\t\t\tentityName: Pagamentos\n')
                zip_file.writestr("definition/roles/Leitura.tmdl", "role Leitura\n")
                zip_file.writestr("definition/relationships.tmdl",
                                  "relationship r\n\tfromColumn: Pagamentos.valor\n\ttoColumn: 'Outros Dados'.valor")
                zip_file.writestr("../segredo.txt", "não extrair")
            result = pbi.inspect(str(archive))
            self.assertEqual(result["paginas"], [])
            self.assertEqual(result["modelo"]["papeis"], ["Leitura"])
            partitions = result["modelo"]["tabelas"][0]["particoes"]
            self.assertEqual([(part["nome"], part["modo"], part["tipo_fonte"]) for part in partitions],
                             [("Atual", "directQuery", "m"), ("Historico", "directLake", "entity")])
            self.assertTrue(partitions[0]["sql_nativo"])
            self.assertIsNone(partitions[0]["objeto_uc_candidato"])
            self.assertIsNotNone(partitions[0]["assinatura"])
            self.assertIsNone(partitions[1]["assinatura"])
            self.assertEqual(result["modelo"]["relacionamentos"][0]["toTable"], "Outros Dados")
            self.assertFalse((Path(directory).parent / "segredo.txt").exists())

    def test_reports_navigation_candidates_without_exposing_connection_string(self):
        expression = ('let Source = Databricks.Catalogs("private.example", "private-path"), '
                      'a = Source{[Name="finance", Kind="Database"]}[Data], '
                      'b = a{[Name="pagamentos", Kind="Schema"]}[Data], '
                      'c = b{[Name="lancamentos", Kind="Table"]}[Data] in c')
        model = pbi.model_inventory(as_bytes({"model": {"tables": [{"name": "Pagamentos",
            "measures": [{"name": "Valor Pago", "expression": "SUM(Pagamentos[valor])"}],
            "partitions": [{"source": {"expression": expression}}]
        }]}}))
        self.assertEqual(model["tabelas"][0]["navegacao_m"], [
            {"nome": "finance", "tipo": "Database"},
            {"nome": "pagamentos", "tipo": "Schema"},
            {"nome": "lancamentos", "tipo": "Table"},
        ])
        self.assertEqual(model["referencias_dax"][0]["referencias"], ["Pagamentos[valor]"])
        self.assertEqual(model["tabelas"][0]["objetos_uc_candidatos"], ["finance.pagamentos.lancamentos"])
        self.assertIsNone(pbi.physical_candidate(model["tabelas"][0]["navegacao_m"] * 2))
        self.assertNotIn("private-path", json.dumps(model))

    def test_pbip_links_visual_to_measure_and_model(self):
        source = SCRIPT.parents[1] / "docs" / "exemplos" / "power-bi-pagamentos" / "piloto.pbip"
        output = subprocess.run([sys.executable, str(SCRIPT), str(source)], check=True, capture_output=True, text=True)
        result = json.loads(output.stdout)
        self.assertEqual(result["linhagem_visual"], [
            {"pagina": "pag", "visual": "total", "tabela": "Pagamentos", "campo": "Valor Pago", "tipo": "Measure"}
        ])
        self.assertEqual(result["paginas"][0]["visuais"][0]["posicao"]["width"], 256)
        self.assertEqual(result["modelo"]["tabelas"][0]["conectores"], ["Databricks.Catalogs"])
        self.assertEqual(result["modelo"]["relacionamentos"][0]["toTable"], "Calendario")
        self.assertEqual(result["modelo"]["papeis"], ["Analistas"])

    def test_link_model_denied_keeps_report(self):
        definition = {"datasetReference": {"byConnection": {"pbiModelDatabaseName": MODEL}}}
        with patch.dict(pbi.os.environ, {"FABRICA_FABRIC_TOKEN": "token-ficticio"}), patch.object(
            pbi, "fabric_parts", side_effect=[{
                "definition.pbir": as_bytes(definition),
                "definition/pages/pag/page.json": as_bytes({"displayName": "Pagamentos"})
            }, ValueError("Fabric retornou HTTP 403.")],
        ) as fetch:
            result = pbi.inspect(REPORT_URL)
        self.assertEqual(fetch.call_args_list[1].args[0], f"/workspaces/{WORKSPACE}/semanticModels/{MODEL}/getDefinition?format=TMSL")
        self.assertEqual(result["paginas"][0]["nome"], "Pagamentos")
        self.assertIsNone(result["modelo"])
        self.assertTrue(any("403" in gap for gap in result["lacunas"]))

    def test_async_fabric_definition_download(self):
        requests = []

        def fetch(route, token, method="GET"):
            requests.append((route, method))
            if method == "POST":
                return 202, {"x-ms-operation-id": REPORT, "Retry-After": "1"}, {}
            if route.endswith("/result"):
                return 200, {}, {"definition": {"parts": [
                    {"path": "definition.pbir", "payloadType": "InlineBase64", "payload": "e30="},
                    {"path": "dados.csv", "payloadType": "InlineBase64", "payload": "ignorado"}
                ]}}
            return 200, {}, {"status": "Succeeded"}

        with patch.object(pbi.time, "sleep"):
            self.assertEqual(pbi.fabric_parts("/relatorio", "token-ficticio", fetch), {"definition.pbir": b"{}"})
        self.assertEqual(requests, [("/relatorio", "POST"), (f"/operations/{REPORT}", "GET"),
                                    (f"/operations/{REPORT}/result", "GET")])

    def test_browser_login_uses_delegated_scopes_and_ephemeral_port(self):
        client = Mock()
        client.acquire_token_interactive.return_value = {"access_token": "token-ficticio"}
        factory = Mock(return_value=client)
        with patch.dict(sys.modules, {"msal": SimpleNamespace(PublicClientApplication=factory)}), patch("sys.stderr"):
            self.assertEqual(pbi.browser_token(WORKSPACE, REPORT), "token-ficticio")
        factory.assert_called_once_with(REPORT, authority=f"https://login.microsoftonline.com/{WORKSPACE}")
        client.acquire_token_interactive.assert_called_once_with(
            scopes=["https://api.fabric.microsoft.com/Report.ReadWrite.All",
                    "https://api.fabric.microsoft.com/SemanticModel.ReadWrite.All"],
            timeout=180,
        )

    def test_cli_refuses_browser_login_for_local_file(self):
        result = subprocess.run([sys.executable, str(SCRIPT), "teste.pbix", "--login-fabric", WORKSPACE, REPORT],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn("Use o link", result.stderr)

    def test_rejects_foreign_host_before_api_call(self):
        with patch.object(pbi, "fabric_parts") as fetch:
            with self.assertRaises(ValueError):
                pbi.inspect(REPORT_URL.replace("app.powerbi.com", "app.powerbi.com.example.org"))
            fetch.assert_not_called()

    def test_rejects_pbip_report_path_outside_project(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "piloto.pbip"
            file.write_bytes(as_bytes({"artifacts": [{"report": {"path": "../outro.Report"}}]}))
            with self.assertRaisesRegex(ValueError, "fora do diretório"):
                pbi.inspect(str(file))


if __name__ == "__main__":
    unittest.main()
