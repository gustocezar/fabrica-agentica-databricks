import json
from pathlib import Path
from shutil import copytree
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts/evoluir-power-bi.py"
FIXTURE = ROOT / "docs/exemplos/power-bi-pagamentos/evolucao/mudanca-exemplo.json"


def files(root):
    return {path.relative_to(root): path.read_bytes() for path in root.rglob("*") if path.is_file()}


class PowerBIProjectEvolution(unittest.TestCase):
    def setUp(self):
        workspace = TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        self.root = Path(workspace.name).resolve()
        example = self.root / "ensaio"
        subprocess.run([sys.executable, SCRIPT, example], check=True, capture_output=True)
        self.project = self.root / "PBIP sintético"
        copytree(example / "pbip", self.project)
        self.plan = json.loads(FIXTURE.read_text(encoding="utf-8"))
        self.output = self.root / "entrega"

    def execute(self, project=None, output=None):
        change = self.root / "alteracao.json"
        change.write_text(json.dumps(self.plan), encoding="utf-8")
        return subprocess.run([sys.executable, SCRIPT, output or self.output,
                               "--pbip", (project or self.project) / "piloto.pbip", "--mudanca", change],
                              capture_output=True, text=True)

    def test_exports_pbip_and_patches_that_revert_byte_for_byte(self):
        # Real project folders may have spaces, CRLF, and local analysis caches.
        model = self.project / "Modelo Sintetico.SemanticModel"
        (self.project / "piloto.SemanticModel").rename(model)
        reference = self.project / "piloto.Report/definition.pbir"
        reference.write_text(reference.read_text().replace("piloto.SemanticModel", model.name))
        table = model / "definition/tables/Pagamentos.tmdl"
        table.write_bytes(table.read_bytes().rstrip(b"\n").replace(b"\n", b"\r\n"))
        clean = files(self.project)
        cache = model / ".pbi"
        cache.mkdir()
        (cache / "cache.abf").write_bytes(b"cache de teste")
        before = files(self.project)

        result = self.execute()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(files(self.project), before)
        extracted = files(self.output / "pbip-alterado")
        changed = {path for path in extracted.keys() | clean.keys() if extracted.get(path) != clean.get(path)}
        self.assertEqual(changed, {
            table.relative_to(self.project),
            Path("piloto.Report/definition/pages/pag/visuals/pagamentosMesAnterior/visual.json"),
        })
        with ZipFile(self.output / "pbip-alterado.zip") as archive:
            self.assertIsNone(archive.testzip())
            self.assertEqual(set(archive.namelist()), {p.as_posix() for p in extracted} | {"mudanca.diff", "reversao.diff"})
            self.assertEqual(archive.read(table.relative_to(self.project).as_posix()), extracted[table.relative_to(self.project)])

        restored = self.root / "verificacao"
        restored.mkdir()
        for path, data in clean.items():
            (restored / path).parent.mkdir(parents=True, exist_ok=True)
            (restored / path).write_bytes(data)
        for name, expected in (("mudanca.diff", extracted), ("reversao.diff", clean)):
            subprocess.run(["git", "apply", "-p0", self.output / name], cwd=restored, check=True, capture_output=True)
            self.assertEqual(files(restored), expected)

        # Drive the existing renderer from the exported project, not from the hardcoded fixture.
        subprocess.run([sys.executable, "-c",
                        "from importlib import import_module; from pathlib import Path; import sys; "
                        "import_module('reconstruir-power-bi').generate(Path(sys.argv[1]), Path(sys.argv[2]))",
                        self.root / "galeria", self.output / "pbip-alterado/piloto.pbip"],
                       cwd=ROOT / "scripts", check=True, capture_output=True)
        data = json.loads((self.root / "galeria/react/dados.json").read_text())
        self.assertEqual(data["porPeriodo"], {"2026-01": 2000, "2026-02": 2505})
        self.assertEqual(data["mesAnterior"]["porPeriodo"], {"2026-01": None, "2026-02": 2000})

    def test_measure_only_preserves_every_report_file(self):
        for field in ("pagina", "cartao", "posicao"):
            del self.plan[field]
        before = files(self.project)
        result = self.execute()
        self.assertEqual(result.returncode, 0, result.stderr)
        after = files(self.output / "pbip-alterado")
        self.assertEqual({path for path in before.keys() | after.keys() if before.get(path) != after.get(path)},
                         {Path("piloto.SemanticModel/definition/tables/Pagamentos.tmdl")})
        self.assertEqual(files(self.project), before)

    def test_requested_card_needs_free_space_and_complete_placement(self):
        self.plan["posicao"]["x"] = 32
        self.assertIn("sobrepõe um visual", self.execute().stderr)
        self.assertFalse(self.output.exists())
        del self.plan["posicao"]
        self.assertIn("Para adicionar um cartão", self.execute().stderr)
        self.assertFalse(self.output.exists())

    def test_rejects_duplicate_and_git_output_without_touching_project(self):
        before = files(self.project)
        self.plan["medida"] = "valor pago"
        self.assertIn("Já existe uma medida", self.execute().stderr)
        self.assertFalse(self.output.exists())
        checkout = self.root / "checkout"
        subprocess.run(["git", "init", "--quiet", checkout], check=True)
        self.plan["medida"] = "Valor Pago no Mês Anterior"
        self.assertIn("fora de qualquer repositório Git", self.execute(output=checkout / "saida").stderr)
        self.assertFalse((checkout / "saida").exists())
        self.assertEqual(files(self.project), before)
