from base64 import b64decode
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts/preparar-homologacao-power-bi.py"
MODEL = "11111111-1111-4111-8111-111111111111"


def unpack(path, format_name, create):
    body = json.loads(path.read_bytes())
    assert ("displayName" in body) == create
    assert body["definition"]["format"] == format_name
    return {part["path"]: b64decode(part["payload"], validate=True) for part in body["definition"]["parts"]}


class PreparePowerBIHomologation(unittest.TestCase):
    def test_manifest_and_payloads_preserve_report_and_restore_baseline(self):
        with TemporaryDirectory() as temporary:
            out = Path(temporary) / "solicitacoes"
            subprocess.run([sys.executable, SCRIPT, out, "--modelo-id", MODEL], check=True)
            base = unpack(out / "baseline/modelo.json", "TMDL", True)
            changed = unpack(out / "alterado/modelo.json", "TMDL", False)
            self.assertEqual(base, unpack(out / "revertido/modelo.json", "TMDL", False))
            self.assertEqual({name for name in base if base[name] != changed[name]},
                             {"definition/tables/Pagamentos.tmdl"})
            report = unpack(out / "baseline/relatorio.json", "PBIR", True)
            after = unpack(out / "alterado/relatorio.json", "PBIR", False)
            self.assertEqual(report, unpack(out / "revertido/relatorio.json", "PBIR", False))
            self.assertEqual(set(after) - set(report), {"definition/pages/pag/visuals/pagamentosMesAnterior/visual.json"})
            self.assertEqual({name: after[name] for name in report}, report)
            self.assertEqual(json.loads(report["definition.pbir"])["datasetReference"],
                             {"byConnection": {"connectionString": "semanticmodelid=" + MODEL}})
            manifest = json.loads((out / "manifesto.json").read_bytes())
            for phase, evidence in manifest["fases"].items():
                for filename, expected in evidence["sha256"].items():
                    self.assertEqual(sha256((out / phase / filename).read_bytes()).hexdigest(), expected)
            self.assertEqual((out / "revertido/validar.dax").read_bytes(), (out / "baseline/validar.dax").read_bytes())

    def test_model_only_package_without_a_workspace_model_id(self):
        with TemporaryDirectory() as temporary:
            out = Path(temporary) / "solicitacoes"
            subprocess.run([sys.executable, SCRIPT, out], check=True)
            self.assertEqual(len(list(out.glob("*/modelo.json"))), 3)
            self.assertEqual(list(out.glob("*/relatorio.json")), [])
            self.assertFalse(json.loads((out / "manifesto.json").read_bytes())["relatorioPreparado"])
