#!/usr/bin/env python3
"""Inventaria definições de relatório e modelo, sem executar fórmulas nem consultar os dados."""
import argparse
import base64
import binascii
import json
from hashlib import sha256
import os
from pathlib import Path
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from zipfile import BadZipFile, ZipFile

from power_bi_tmdl import read_model as read_tmdl_model

FABRIC_RESOURCE = "https://api.fabric.microsoft.com"
FABRIC = FABRIC_RESOURCE + "/v1"
GUID = r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
LIMIT = 16 * 1024 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def report_ids(url):
    parsed = urlsplit(url)
    match = re.fullmatch(rf"/groups/({GUID})/reports/({GUID})(?:/[^/]+)?/?", parsed.path)
    if parsed.scheme != "https" or parsed.netloc not in {"app.powerbi.com", "app.fabric.microsoft.com"} or not match:
        raise ValueError("Use o link do relatório com /groups/<workspace>/reports/<relatório> ou um arquivo local.")
    return match.groups()


def fabric_request(path, token, method="GET"):
    request = Request(FABRIC + path, headers={"Authorization": f"Bearer {token}", "Accept": "application/json"}, method=method)
    try:
        with build_opener(NoRedirect()).open(request, timeout=20) as response:
            payload = response.read(LIMIT + 1)
            if len(payload) > LIMIT:
                raise ValueError("A definição excede o limite de leitura do piloto.")
            return response.status, response.headers, json.loads(payload) if payload else {}
    except HTTPError as error:
        raise ValueError(f"Fabric retornou HTTP {error.code}. Confira a sessão e as permissões da definição.") from None
    except (URLError, TimeoutError):
        raise ValueError("Não foi possível conectar à API do Fabric.") from None


def fabric_parts(path, token, request=fabric_request):
    status, headers, body = request(path, token, "POST")
    if status == 202:
        operation = headers.get("x-ms-operation-id", "")
        if not re.fullmatch(GUID, operation):
            raise ValueError("Fabric não informou um ID válido para a operação.")
        route = f"/operations/{operation}"
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            delay = max(1, int(headers.get("Retry-After", "2")))
            if time.monotonic() + delay >= deadline:
                break
            time.sleep(delay)
            _, headers, state = request(route, token)
            if state.get("status") == "Succeeded":
                _, _, body = request(route + "/result", token)
                break
            if state.get("status") in {"Failed", "Cancelled", "Canceled"}:
                raise ValueError("Fabric encerrou a operação sem entregar a definição.")
        if not body.get("definition"):
            raise ValueError("A definição no Fabric ficou pendente.")
    parts = body.get("definition", {}).get("parts")
    if not isinstance(parts, list):
        raise ValueError("Fabric não retornou a definição completa.")
    return {p["path"]: base64.b64decode(p["payload"], validate=True) for p in parts
            if p.get("payloadType") == "InlineBase64" and metadata_part(p["path"])}


def metadata_part(name):
    return (name in {"definition.pbir", "report.json", "Report/Layout", "DataModelSchema", "model.bim", "definition/model.bim"}
            or bool(re.fullmatch(r"definition/(?:(?:report|version)\.json|pages/.+\.json|bookmarks/.+\.json|reportExtensions\.json)", name)))


def json_object(data):
    for encoding in ("utf-8-sig", "utf-16-le", "utf-16-be"):
        try:
            value = json.loads(data.decode(encoding).lstrip("\ufeff"))
        except (UnicodeError, ValueError):
            continue
        if isinstance(value, dict):
            return value
    raise ValueError("Uma definição JSON está em um formato incompatível.")


def read_limited(path, remaining=LIMIT):
    with path.open("rb") as stream:
        data = stream.read(remaining + 1)
    if len(data) > remaining:
        raise ValueError("As definições locais excedem o limite de leitura.")
    return data


def project_path(root, relative):
    path = (root / relative).resolve()
    if not path.is_relative_to(root.resolve()):
        raise ValueError("A referência do projeto aponta para fora do diretório autorizado.")
    return path


def local_parts(path, include_resources=False):
    root = path.resolve().parent
    if path.is_file() and path.suffix.lower() == ".tmdl":
        return {"model.bim": json.dumps(read_tmdl_model([read_limited(path)])).encode()}, False
    if path.is_file() and path.suffix.lower() == ".zip":
        with ZipFile(path) as archive:
            selected = [item for item in archive.infolist() if item.filename.lower().endswith(".tmdl")
                        and not item.filename.startswith("__MACOSX/")]
            if not selected or len(selected) > 1000 or sum(item.file_size for item in selected) > LIMIT:
                raise ValueError("Use um ZIP com até 1.000 arquivos TMDL e até 16 MiB de definições descompactadas.")
            return {"model.bim": json.dumps(read_tmdl_model(archive.read(item) for item in selected)).encode()}, False
    if path.suffix.lower() == ".pbip" and path.is_file():
        artifacts = json_object(read_limited(path)).get("artifacts", [])
        reports = [item["report"]["path"] for item in artifacts if "report" in item]
        if len(reports) != 1:
            raise ValueError("O piloto espera um único relatório no projeto PBIP.")
        path = project_path(root, reports[0])
    if path.is_dir() and path.suffix.lower() == ".report":
        files = [path / "definition.pbir", path / "report.json", *path.glob("definition/**/*.json")]
        parts = {}
        remaining = LIMIT
        for entry in files:
            if not entry.is_file() or not entry.resolve().is_relative_to(path.resolve()):
                continue
            name = entry.relative_to(path).as_posix()
            if not metadata_part(name):
                continue
            parts[name] = read_limited(entry, remaining)
            remaining -= len(parts[name])
        reference = json_object(parts.get("definition.pbir", b"{}")).get("datasetReference", {})
        model_path = (reference.get("byPath") or {}).get("path")
        if model_path:
            model_dir = (path / model_path).resolve()
            if model_dir.is_relative_to(root) and model_dir.is_dir():
                bim = project_path(root, model_dir / "model.bim")
                if bim.is_file():
                    parts["model.bim"] = read_limited(bim, remaining)
                else:
                    definition = project_path(root, model_dir / "definition")
                    files = [entry for entry in sorted(definition.rglob("*.tmdl"))
                             if entry.is_file() and entry.resolve().is_relative_to(definition)]
                    if len(files) > 1000:
                        raise ValueError("O projeto tem mais de 1.000 arquivos TMDL.")
                    definitions = []
                    for entry in files:
                        data = read_limited(entry, remaining)
                        remaining -= len(data)
                        definitions.append(data)
                    if definitions:
                        parts["model.bim"] = json.dumps(read_tmdl_model(definitions)).encode()
        return parts, False
    if path.suffix.lower() not in {".pbix", ".pbit"}:
        raise ValueError("Indique um .pbix, .pbit, .pbip, .tmdl, ZIP de TMDL, diretório .Report ou link suportado.")
    with ZipFile(path) as archive:
        selected = {}
        for item in archive.infolist():
            name = item.filename
            # The enhanced PBIR definition is packaged under Report/ in PBIX and PBIT.
            if name.startswith(("Report/definition/", "Report/StaticResources/")) or name == "Report/definition.pbir":
                name = name.removeprefix("Report/")
            resource = include_resources and not item.is_dir() and (
                name.startswith("StaticResources/") or (name.startswith("definition/") and name.endswith(".json"))
            )
            if metadata_part(name) or name == "Connections" or resource:
                if name in selected:
                    raise ValueError("Há uma definição de relatório duplicada no pacote.")
                selected[name] = item
        if sum(item.file_size for item in selected.values()) > LIMIT:
            raise ValueError("As definições compactadas excedem o limite de leitura.")
        return {name: archive.read(item) for name, item in selected.items()}, "DataModel" in archive.namelist()


def visual_position(item):
    return {key: item[key] for key in ("x", "y", "z", "width", "height") if key in item}


def filter_evidence(data):
    config = data.get("filterConfig") or {}
    value = config.get("filters", data.get("filters", []))
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            value = None
    return {"filtros": len(value) if isinstance(value, list) else None,
            "assinatura_filtros": definition_digest(value) if isinstance(value, list) and value else None}


def legacy_fields(visual, item):
    query = item.get("query") or {}
    if isinstance(query, str):
        query = json_object(query.encode())
    return bindings([visual.get("prototypeQuery", {}), query])


def legacy_pages(layout):
    pages = []
    for section in layout.get("sections", []):
        visuals = []
        for i, item in enumerate(section.get("visualContainers", [])):
            config = item.get("config") or "{}"
            if isinstance(config, str):
                config = json_object(config.encode())
            visual = config.get("singleVisual", {})
            visuals.append({"id": config.get("name", str(i)), "tipo": visual.get("visualType"),
                            "posicao": visual_position(item), "campos": legacy_fields(visual, item),
                            **filter_evidence(item)})
        pages.append({"id": section.get("name"), "nome": section.get("displayName"), "visuais": visuals,
                      **filter_evidence(section)})
    return pages


def bindings(body):
    result = set()
    def walk(node, aliases):
        if isinstance(node, dict):
            sources = node.get("From")
            if isinstance(sources, list):
                aliases = {**aliases, **{item["Name"]: item["Entity"] for item in sources
                                          if isinstance(item, dict) and "Name" in item and "Entity" in item}}
            for kind in ("Column", "Measure"):
                field = node.get(kind)
                if isinstance(field, dict) and isinstance(field.get("Property"), str):
                    source = field.get("Expression", {}).get("SourceRef", {})
                    entity = source.get("Entity") or aliases.get(source.get("Source"))
                    if isinstance(entity, str):
                        result.add((entity, field["Property"], kind))
            for child in node.values():
                walk(child, aliases)
        elif isinstance(node, list):
            for child in node:
                walk(child, aliases)
    walk(body, {})
    return [{"tabela": table, "campo": field, "tipo": kind} for table, field, kind in sorted(result)]


def pbir_pages(parts):
    pages = {}
    for name, payload in sorted(parts.items()):
        page = re.fullmatch(r"definition/pages/([^/]+)/page\.json", name)
        if page:
            value = json_object(payload)
            pages[page[1]] = {"id": page[1], "nome": value.get("displayName"), "visuais": [], **filter_evidence(value)}
    for name, payload in sorted(parts.items()):
        match = re.fullmatch(r"definition/pages/([^/]+)/visuals/([^/]+)/visual\.json", name)
        if not match or match[1] not in pages:
            continue
        value = json_object(payload)
        visual = value.get("visual", {})
        pages[match[1]]["visuais"].append({"id": match[2], "tipo": visual.get("visualType"),
                                          "posicao": value.get("position", {}), "campos": bindings(visual.get("query", {})),
                                          **filter_evidence(value)})
    order = json_object(parts.get("definition/pages/pages.json", b"{}")).get("pageOrder", [])
    return list({key: pages[key] for key in [*order, *pages] if key in pages}.values())


def dax_references(expression):
    content = " ".join(expression) if isinstance(expression, list) else expression
    if not isinstance(content, str):
        return []
    # References are evidence to review. Variables, comments and quoted text can be ambiguous.
    return sorted(set(re.findall(r"(?:'[^']+'|[A-Za-z_][\w]*)?\[[^\]\r\n]+\]", content)))[:100]


def connector_names(expression):
    content = " ".join(expression) if isinstance(expression, list) else str(expression)
    return re.findall(r"\b(?:Azure)?Databricks\.(?:Catalogs|Query)\b", content, re.I)


def navigation_candidates(expression):
    content = " ".join(expression) if isinstance(expression, list) else str(expression)
    if not connector_names(content):
        return []
    steps = re.findall(r'\[\s*Name\s*=\s*"([^"]+)"\s*,\s*Kind\s*=\s*"(Database|Catalog|Schema|Table|View)"\s*\]', content, re.I)
    return [{"nome": name, "tipo": kind} for name, kind in steps[:100]]


def physical_candidate(steps):
    if len(steps) != 3 or [step["tipo"].lower() for step in steps][1] != "schema":
        return None
    kinds = [step["tipo"].lower() for step in steps]
    names = [step["nome"] for step in steps]
    if kinds[0] in {"database", "catalog"} and kinds[2] in {"table", "view"} and all(
        re.fullmatch(r"[A-Za-z_]\w*", name, re.ASCII) for name in names
    ):
        return ".".join(names)
    return None


def definition_digest(value):
    if value is None or value == "":
        return None
    if isinstance(value, list) and all(isinstance(part, str) for part in value):
        value = "\n".join(value)
    if isinstance(value, str):
        value = value.strip()
    return sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def inventory_rule(kind, table, name, definition):
    return {"tipo": kind, "tabela": table, "nome": name, "assinatura": definition_digest(definition)}


def measure_reference(table, measure, expression, description=None):
    reference = {"tabela": table, "medida": measure, "referencias": dax_references(expression)}
    fingerprint = definition_digest(expression)
    if fingerprint:
        reference["assinatura"] = fingerprint
    if isinstance(description, str) and description.strip():
        reference["descricao"] = description.strip()
    content = " ".join(expression) if isinstance(expression, list) else expression
    match = re.fullmatch(r"\s*SUM\s*\(\s*(?:'((?:[^']|'')+)'|([A-Za-z_]\w*))\s*\[([^\]\r\n]+)\]\s*\)\s*",
                         content, re.I) if isinstance(content, str) else None
    if match:
        reference["soma"] = {"tabela": (match[1] or match[2]).replace("''", "'"), "coluna": match[3]}
    return reference


def model_inventory(data):
    model = json_object(data).get("model", {})
    tables = []
    rules = []
    kpis = []
    for table in model.get("tables", []):
        connectors = set()
        candidates = []
        objects = set()
        partitions = []
        for index, partition in enumerate(table.get("partitions", []), 1):
            source = partition.get("source") or {}
            expression = source.get("expression") or source.get("query")
            if isinstance(expression, list) and all(isinstance(line, str) for line in expression):
                expression = "\n".join(expression)
            if not isinstance(expression, str):
                expression = None
            name = partition.get("name") or f"Partição {index}"
            found_connectors = sorted(set(connector_names(expression))) if expression else []
            connectors.update(found_connectors)
            steps = navigation_candidates(expression) if found_connectors else []
            candidates.extend(steps)
            object_name = physical_candidate(steps)
            if object_name:
                objects.add(object_name)
            kind = source.get("type")
            mode = partition.get("mode")
            partitions.append({
                "nome": name,
                "modo": mode if isinstance(mode, str) and re.fullmatch(r"[a-zA-Z]+", mode) else None,
                "tipo_fonte": kind if isinstance(kind, str) and re.fullmatch(r"[a-zA-Z]+", kind) else None,
                "assinatura": definition_digest(expression),
                "conectores": found_connectors,
                "sql_nativo": kind == "query" or bool(expression and re.search(r"\bValue\.NativeQuery\b", expression, re.I)),
                "objeto_uc_candidato": object_name,
            })
            if expression:
                rules.append(inventory_rule("Partição", table.get("name"), name, expression))
        for column in table.get("columns", []):
            if column.get("expression"):
                rules.append(inventory_rule("Coluna calculada", table.get("name"), column.get("name"), column["expression"]))
        for measure in table.get("measures", []):
            if measure.get("kpi"):
                kpis.append(inventory_rule("KPI nativo", table.get("name"), measure.get("name"), measure["kpi"]))
        tables.append({"nome": table.get("name"), "colunas": [c.get("name") for c in table.get("columns", [])],
                       "medidas": [m.get("name") for m in table.get("measures", [])], "conectores": sorted(connectors), "navegacao_m": candidates,
                       "objetos_uc_candidatos": sorted(objects), "particoes": partitions})
    for role in model.get("roles", []):
        for rule in role.get("tablePermissions", []):
            if rule.get("filterExpression"):
                rules.append(inventory_rule("RLS", rule.get("name"), role.get("name"), rule["filterExpression"]))
            if rule.get("metadataPermission") or rule.get("columnPermissions"):
                rules.append(inventory_rule("OLS", rule.get("name"), role.get("name"),
                                            [rule.get("metadataPermission"), rule.get("columnPermissions")]))
    keys = ("fromTable", "fromColumn", "toTable", "toColumn", "isActive", "crossFilteringBehavior", "fromCardinality", "toCardinality")
    references = [measure_reference(table.get("name"), measure.get("name"), measure.get("expression"), measure.get("description"))
                  for table in model.get("tables", []) for measure in table.get("measures", [])]
    return {"tabelas": tables, "referencias_dax": references, "relacionamentos": [{k: rel[k] for k in keys if k in rel} for rel in model.get("relationships", [])],
            "papeis": [role.get("name") for role in model.get("roles", [])],
            "regras": rules, "kpis": kpis,
            "cobertura_regras": "parcial" if model.get("assessmentPartial") else "declaracoes"}


def pbix_binary_model(source):
    from pbixray import PBIXRay
    model = PBIXRay(source)
    table_names = [str(table) for table in model.tables]
    tables = {name: {"nome": name, "colunas": [], "medidas": [], "conectores": [], "navegacao_m": [], "objetos_uc_candidatos": []} for name in table_names}
    for row in model.schema.to_dict("records"):
        if row["TableName"] in tables:
            tables[row["TableName"]]["colunas"].append(row["ColumnName"])
    references = []
    for row in model.dax_measures.to_dict("records"):
        table, measure = row["TableName"], row["Name"]
        if table in tables:
            tables[table]["medidas"].append(measure)
            references.append(measure_reference(table, measure, row["Expression"], row.get("Description")))
    for row in model.power_query.to_dict("records"):
        if row["TableName"] in tables:
            current = tables[row["TableName"]]["conectores"]
            tables[row["TableName"]]["conectores"] = sorted(set(current + connector_names(row["Expression"])))
            entry = tables[row["TableName"]]
            steps = navigation_candidates(row["Expression"])
            entry["navegacao_m"].extend(steps)
            object_name = physical_candidate(steps)
            if object_name and object_name not in entry["objetos_uc_candidatos"]:
                entry["objetos_uc_candidatos"].append(object_name)
    relationships = [{"fromTable": r["FromTableName"], "fromColumn": r["FromColumnName"],
                      "toTable": r["ToTableName"], "toColumn": r["ToColumnName"]}
                     for r in model.relationships.to_dict("records")]
    permissions = model.rls.to_dict("records")
    roles = sorted({r["RoleName"] for r in permissions if isinstance(r["RoleName"], str)})
    rules = [inventory_rule("RLS", row.get("TableName"), row["RoleName"], row["FilterExpression"])
             for row in permissions if isinstance(row.get("FilterExpression"), str) and row["FilterExpression"].strip()]
    for row in model.dax_columns.to_dict("records"):
        rules.append(inventory_rule("Coluna calculada", row.get("TableName"), row.get("ColumnName"), row.get("Expression")))
    for row in model.power_query.to_dict("records"):
        if isinstance(row.get("Expression"), str) and row["Expression"].strip():
            rules.append(inventory_rule("Consulta M", row.get("TableName"), row.get("TableName"), row["Expression"]))
    return {"tabelas": list(tables.values()), "referencias_dax": references,
            "relacionamentos": relationships, "papeis": roles, "regras": rules, "cobertura_regras": "parcial"}


def browser_token(tenant_id, client_id):
    if not all(re.fullmatch(GUID, identifier) for identifier in (tenant_id, client_id)):
        raise ValueError("Informe os IDs do tenant e do aplicativo Entra no formato UUID.")
    try:
        from msal import PublicClientApplication
    except ImportError:
        raise ValueError("Instale a dependência opcional com python3 -m pip install msal.") from None

    scopes = [f"{FABRIC_RESOURCE}/{name}" for name in ("Report.ReadWrite.All", "SemanticModel.ReadWrite.All")]
    print("Conclua o login do Microsoft Fabric no navegador.", file=sys.stderr)
    try:
        app = PublicClientApplication(client_id, authority=f"https://login.microsoftonline.com/{tenant_id}")
        result = app.acquire_token_interactive(scopes=scopes, timeout=180)
    except Exception:
        raise ValueError("Falha ao abrir ou concluir o login. Confira a rede e o registro do aplicativo Entra.") from None
    token = result.get("access_token")
    if not token:
        raise ValueError("Microsoft Entra não concedeu acesso. Confira o consentimento e a política do tenant.")
    return token


def has_remote_model(parts):
    reference = json_object(parts.get("definition.pbir", b"{}")).get("datasetReference") or {}
    if reference.get("byConnection") is not None:
        return True
    # Connections is optional. Preserve the layout if the package has an unknown form.
    if "Connections" in parts:
        try:
            artifacts = json_object(parts["Connections"]).get("RemoteArtifacts")
        except ValueError:
            return False
        return isinstance(artifacts, list) and any(
            isinstance(item, dict) and isinstance(item.get("DatasetId"), str) and re.fullmatch(GUID, item["DatasetId"])
            for item in artifacts
        )
    return False


def inspect(source, token=None):
    gaps = []
    binary = False
    remote_model = None
    if source.startswith("https://"):
        workspace, report = report_ids(source)
        token = token or os.environ.get("FABRICA_FABRIC_TOKEN", "").strip()
        if not token:
            raise ValueError("Configure FABRICA_FABRIC_TOKEN com OAuth de uma identidade autorizada no Fabric.")
        parts = fabric_parts(f"/workspaces/{workspace}/reports/{report}/getDefinition", token)
        ref = json_object(parts.get("definition.pbir", b"{}")).get("datasetReference", {})
        connection = ref.get("byConnection") or {}
        match = re.search(rf"(?:^|;)\s*semanticmodelid\s*=\s*({GUID})(?:;|$)", connection.get("connectionString") or "", re.I)
        model_id = match[1] if match else connection.get("pbiModelDatabaseName", "")
        if isinstance(model_id, str) and re.fullmatch(GUID, model_id):
            try:
                parts.update(fabric_parts(f"/workspaces/{workspace}/semanticModels/{model_id}/getDefinition?format=TMSL", token))
                remote_model = {"workspace": workspace, "dataset": model_id}
            except ValueError as e:
                gaps.append(f"Modelo no mesmo workspace não pôde ser obtido. {e}")
        else:
            gaps.append("A definição não forneceu um ID reconhecido para o modelo.")
    else:
        parts, binary = local_parts(Path(source))
    legacy = next((parts[k] for k in ("Report/Layout", "report.json") if k in parts), None)
    pages = pbir_pages(parts) if any(k.startswith("definition/pages/") for k in parts) else legacy_pages(json_object(legacy)) if legacy else []
    model = next((parts[k] for k in ("model.bim", "definition/model.bim", "DataModelSchema") if k in parts), None)
    metadata = model_inventory(model) if model is not None else None
    if model is None and binary and os.environ.get("FABRICA_POWERBI_PBIXRAY") == "1":
        try:
            metadata = pbix_binary_model(source)
        except ImportError:
            gaps.append("Modelo binário PBIX. Instale PBIXRay no Python configurado para extrair os metadados.")
        except Exception:
            gaps.append("PBIXRay não conseguiu extrair os metadados deste modelo binário.")
    elif model is None and has_remote_model(parts):
        gaps.append("O relatório referencia um modelo semântico remoto. Use uma definição autorizada do modelo para examinar medidas e fontes.")
    elif model is None:
        gaps.append("Modelo binário PBIX exige extrator específico." if binary else "Definição semântica TMSL indisponível.")
    if legacy:
        gaps.append("Layout legado. Confira os vínculos que o inventário conseguiu identificar em cada visual.")
    if not pages:
        gaps.append("Nenhuma página pôde ser identificada. Uma definição TMDL descreve o modelo semântico e não contém o layout PBIR.")
    lineage = [{"pagina": page["id"], "visual": visual["id"], **field}
               for page in pages for visual in page["visuais"] for field in visual.get("campos", [])]
    gaps.append("Os objetos físicos do Unity Catalog e as dependências DAX/M exigem confirmação. As referências DAX são indícios textuais.")
    report_filters = filter_evidence(json_object(legacy or parts["definition/report.json"])) if legacy or "definition/report.json" in parts else {}
    return {"paginas": pages, "filtros_relatorio": report_filters.get("filtros"),
            "assinatura_filtros_relatorio": report_filters.get("assinatura_filtros"),
            "layout_disponivel": bool(legacy or any(k.startswith("definition/pages/") for k in parts)),
            "modelo_binario_no_arquivo": binary,
            "marcadores": sorted(Path(k).name.removesuffix(".bookmark.json")
                                                   for k in parts if k.endswith(".bookmark.json")),
            "linhagem_visual": lineage, "modelo": metadata, "origem_remota": remote_model,
            "lacunas": gaps}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origem", help="Link de relatório no Power BI/Fabric, PBIX, PBIT, PBIP, TMDL, ZIP de TMDL ou diretório .Report")
    parser.add_argument("--login-fabric", nargs=2, metavar=("TENANT_ID", "CLIENT_ID"),
                        help="Abre o login do Entra no navegador com um aplicativo corporativo autorizado")
    args = parser.parse_args()
    try:
        token = None
        if args.login_fabric:
            report_ids(args.origem)
            token = browser_token(*args.login_fabric)
        result = inspect(args.origem, token)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError, BadZipFile, binascii.Error) as error:
        parser.exit(2, f"Falha na leitura: {error}\n")
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
