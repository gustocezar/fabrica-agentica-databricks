from importlib import import_module
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
extraction = import_module("extrair-power-bi")


evolution = import_module("evoluir-power-bi")


def synthetic_package(source):
    with TemporaryDirectory() as temp:
        project = Path(temp) / "pbip"
        evolution.prepare_project(project)
        report = project / "piloto.Report"
        expected = {file.relative_to(report).as_posix(): file.read_bytes()
                    for file in (report / "definition").rglob("*.json")}
        expected["StaticResources/RegisteredResources/Tema.json"] = b'{ "name": "Pagamentos sinteticos" }'
        with ZipFile(source, "w") as archive:
            archive.write(evolution.assets / "modelo-sintetico.bim", "DataModelSchema")
            for name, data in expected.items():
                archive.writestr("Report/" + name, data)
            if source.suffix == ".pbix":
                archive.writestr("DataModel", "BINARIO_SINTETICO")
        return expected


class PowerBIExtraction(unittest.TestCase):
    def test_binary_with_no_extractor_and_legacy_layout_returns_partial_zip(self):
        with TemporaryDirectory() as temp, patch.dict("os.environ", {"FABRICA_POWERBI_PBITOOLS": ""}):
            path = Path(temp)
            source = path / "pagamentos.pbix"
            output = path / "definicoes.zip"
            with ZipFile(source, "w") as archive:
                archive.writestr("Report/Layout", '{"sections":[]}')
                archive.writestr("DataModel", "DADOS_DO_MODELO")
                archive.writestr("DataMashup", "CACHE_INTERNO")
            extraction.extract(source, output)
            with ZipFile(output) as archive:
                manifest = json.loads(archive.read("manifesto.json"))
                self.assertEqual(manifest["modelo"], "indisponível")
                self.assertEqual(manifest["relatorio"], "layout legado")
                self.assertIn("modelo binário", manifest["pendencias"][0])
                self.assertEqual(set(archive.namelist()), {"manifesto.json", "relatorio/Report/Layout"})

    def test_extractor_packages_tmdl_and_ignores_exported_rows(self):
        with TemporaryDirectory() as temp:
            path = Path(temp)
            source = path / "pagamentos.pbix"
            output = path / "definicoes.zip"
            with ZipFile(source, "w") as archive:
                archive.writestr("DataModel", "BINARIO_SINTETICO")
                archive.writestr("Report/definition/pages/pag/page.json", '{"name":"pag"}')

            def run(args, **options):
                model = Path(args[args.index("-extractFolder") + 1]) / "Model"
                model.mkdir(parents=True)
                (model / "model.tmdl").write_text("model Model")
                (model / "database.tmdl").write_text("database")
                (model / "rows.csv").write_text("valor\n20")
                self.assertEqual(args[:3], ["pbi-tools", "extract", str(source)])
                self.assertEqual(args[-2:], ["-modelSerialization", "Tmdl"])
                self.assertNotIn("FABRICA_FABRIC_TOKEN", options["env"])
                return subprocess.CompletedProcess(args, 0)

            with patch.dict("os.environ", {"FABRICA_POWERBI_PBITOOLS": "pbi-tools", "FABRICA_FABRIC_TOKEN": "dummy"}), \
                    patch.object(extraction.subprocess, "run", side_effect=run) as called:
                extraction.extract(source, output)
                called.assert_called_once()
            with ZipFile(output) as archive:
                manifest = json.loads(archive.read("manifesto.json"))
                self.assertEqual(manifest["modelo"], "TMDL")
                self.assertEqual(manifest["relatorio"], "PBIR")
                self.assertEqual(archive.read("modelo/tmdl/model.tmdl"), b"model Model")
                self.assertNotIn("modelo/tmdl/rows.csv", archive.namelist())

    def test_pbir_layout_and_static_resources_are_preserved_byte_for_byte(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "pagamentos.pbix"
            output = root / "definicoes.zip"
            parts = {
                "definition/version.json": b'{ "version": "2.0.0" }',
                "definition/pages/pages.json": b'{"pageOrder":["pag"]}',
                "definition/pages/pag/page.json": b'{"name":"pag","width":1280,"height":720}',
                "definition/bookmarks/a.bookmark.json": b'{"name":"a"}',
                "StaticResources/RegisteredResources/Tema.json": b'{ "name": "Pagamentos" }',
            }
            with ZipFile(source, "w") as archive:
                for name, data in parts.items():
                    archive.writestr("Report/" + name, data)
                archive.writestr("DataMashup", "CACHE_INTERNO")
            extraction.extract(source, output)
            with ZipFile(output) as archive:
                self.assertEqual({name: archive.read("relatorio/" + name) for name in parts}, parts)
                self.assertEqual(len(archive.namelist()), len(parts) + 1)

    def test_builds_editable_pbip_for_both_extensions_and_preserves_layout(self):
        converter = os.environ.get("FABRICA_POWERBI_TOM_DLL")
        with TemporaryDirectory() as temp:
            root = Path(temp)
            stub = root / "Fabrica.Tmdl.dll"
            stub.touch()
            definitions = evolution.assets / "modelo/definition"

            def convert(args, _directory):
                self.assertEqual(args[:2], ["dotnet", str(stub.resolve())])
                self.assertEqual(json.loads(Path(args[2]).read_bytes())["compatibilityLevel"], 1600)
                from shutil import copytree
                copytree(definitions, args[3])

            for extension in ("pbit", "pbix"):
                with self.subTest(extension=extension):
                    source = root / ("pagamentos." + extension)
                    output = root / (extension + ".zip")
                    expected = synthetic_package(source)
                    if converter:
                        extraction.extract(source, output)
                    else:
                        with patch.dict("os.environ", {"FABRICA_POWERBI_TOM_DLL": str(stub)}), \
                                patch.object(extraction, "convert_command", side_effect=convert):
                            extraction.extract(source, output)
                    unpacked = root / extension
                    with ZipFile(output) as archive:
                        manifest = json.loads(archive.read("manifesto.json"))
                        self.assertEqual(manifest["modelo"], "TMDL")
                        self.assertEqual(manifest["projetoPBIP"], "projeto/Relatorio.pbip")
                        self.assertEqual({name: archive.read("projeto/Relatorio.Report/" + name) for name in expected}, expected)
                        self.assertNotIn("DataModel", archive.namelist())
                        archive.extractall(unpacked)
                    entry = unpacked / manifest["projetoPBIP"]
                    inventory = extraction.pbi.inspect(str(entry))
                    self.assertEqual(inventory["modelo"]["referencias_dax"][0]["medida"], "Valor Pago")
                    spec = root / "mudanca.json"
                    change = json.loads((evolution.assets / "mudanca-exemplo.json").read_bytes())
                    for key in ("pagina", "cartao", "posicao"):
                        del change[key]
                    spec.write_text(json.dumps(change), encoding="utf-8")
                    edited = root / ("edicao-" + extension)
                    evolution.patch_project(entry, spec, edited)
                    edited_report = edited / "pbip-alterado/Relatorio.Report"
                    self.assertEqual({name: (edited_report / name).read_bytes() for name in expected}, expected)

    def test_unsafe_archive_path_is_rejected_before_creating_output(self):
        with TemporaryDirectory() as temp:
            source = Path(temp) / "entrada.pbix"
            output = Path(temp) / "definicoes.zip"
            with ZipFile(source, "w") as archive:
                archive.writestr("Report/definition/pages/../../../fora.json", "{}")
            with self.assertRaisesRegex(ValueError, "caminho"):
                extraction.extract(source, output)
            self.assertFalse(output.exists())
