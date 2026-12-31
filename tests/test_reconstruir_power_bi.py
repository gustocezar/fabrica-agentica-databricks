from hashlib import sha256
from importlib import import_module
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
reconstruction = import_module("reconstruir-power-bi")


class PowerBIReconstruction(unittest.TestCase):
    def test_reconstruction_refuses_semantic_drift(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            contract = ROOT / "docs/exemplos/power-bi-pagamentos/contrato-semantico.json"
            for label in ("formula", "recorte"):
                with self.subTest(label=label):
                    source = json.loads(contract.read_bytes())
                    if label == "formula":
                        source["indicadores"]["valor-pago"]["dax"] = "MAX(Pagamentos[valor])"
                    else:
                        source["recortes"]["2026-02"]["valor-pago"] = 2504
                    changed = root / "contrato.json"
                    changed.write_text(json.dumps(source), encoding="utf-8")
                    output = root / "kit"
                    with patch.object(reconstruction, "CONTRACT", changed):
                        with self.assertRaisesRegex(ValueError, "contrato sintético"):
                            reconstruction.generate(output)
                    self.assertFalse(output.exists())

    def test_three_artifacts_use_the_same_fixture_and_measure(self):
        with TemporaryDirectory() as temp:
            out = Path(temp) / "kit"
            subprocess.run([sys.executable, str(ROOT / "scripts/reconstruir-power-bi.py"), str(out)],
                           check=True, capture_output=True)
            snapshot = json.loads((out / "react/dados.json").read_text())
            self.assertEqual(snapshot, {"pagina": "Pagamentos", "medida": "Valor Pago",
                                        "porPeriodo": {"2026-01": 2000, "2026-02": 2505}, "totalCentavos": 4505})
            contract = ROOT / "docs/exemplos/power-bi-pagamentos/contrato-semantico.json"
            evidence = json.loads((out / "evidencia-semantica.json").read_text())
            self.assertEqual(evidence["sha256"], sha256(contract.read_bytes()).hexdigest())
            self.assertEqual(evidence["indicadores"], ["valor-pago"])
            html = (out / "pagamentos.html").read_text()
            self.assertEqual(json.loads(re.search(r"const dados = (.+);", html)[1]), snapshot)
            self.assertIn('default-src \'none\'', html)
            self.assertTrue((out / "react/main.jsx").is_file())

            aibi = json.loads((out / "pagamentos.lvdash.json").read_text())
            dataset = aibi["datasets"][0]
            with sqlite3.connect(":memory:") as conn:
                total = conn.execute("".join(dataset["queryLines"])).fetchone()[0]
            self.assertEqual(round(total * 100), snapshot["totalCentavos"])
            page = aibi["pages"][0]
            self.assertEqual(page["displayName"], snapshot["pagina"])
            widget = page["layout"][0]["widget"]
            query = widget["queries"][0]["query"]
            self.assertEqual(query["datasetName"], dataset["name"])
            self.assertEqual(query["fields"][0]["name"], widget["spec"]["encodings"]["value"]["fieldName"])
            self.assertEqual(widget["spec"]["frame"]["title"], snapshot["medida"])

            rerun = subprocess.run([sys.executable, str(ROOT / "scripts/reconstruir-power-bi.py"), str(out)],
                                   capture_output=True)
            self.assertEqual(rerun.returncode, 2)
            self.assertEqual(json.loads((out / "react/dados.json").read_text()), snapshot)


if __name__ == "__main__":
    unittest.main()
