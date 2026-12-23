"""Inventário de declarações TMDL. A gramática executável continua a cargo de TOM."""
import re

NAME = r"(?:'(?:[^']|'')+'|[^\s=.]+)"
DECL = re.compile(rf"(?:(ref)\s+)?(table|column|measure|partition|role|relationship)\s+({NAME})(?:\s*=\s*(.*))?$")
ENDPOINT = re.compile(rf"({NAME})\.({NAME})$")


def unquote(name):
    return name[1:-1].replace("''", "'") if name.startswith("'") and name.endswith("'") else name


def expression(lines, position, depth, inline):
    if inline and inline != "```":
        return inline
    body = []
    indent = None
    for raw in lines[position + 1:]:
        text = raw.strip()
        if not text:
            continue
        size = len(raw.expandtabs(4)) - len(raw.lstrip().expandtabs(4))
        if text == "```" or size <= depth or (indent is not None and size < indent):
            break
        if indent is None:
            indent = size
        if text.startswith(("formatString:", "displayFolder:", "lineageTag:", "annotation ", "mode:")):
            break
        body.append(text)
    return " ".join(body)


def read_model(parts):
    tables, roles, relationships = {}, {}, []
    for data in parts:
        lines = data.decode("utf-8-sig").splitlines()
        table = relationship = None
        table_depth = 0
        for index, raw in enumerate(lines):
            line = raw.strip()
            depth = len(raw.expandtabs(4)) - len(raw.lstrip().expandtabs(4))
            match = DECL.fullmatch(line)
            if line and depth == 0:
                table = relationship = None
            if relationship is not None and ":" in line:
                key, _, value = line.partition(":")
                endpoint = ENDPOINT.fullmatch(value.strip())
                if key in {"fromColumn", "toColumn"} and endpoint:
                    side = key.removesuffix("Column")
                    relationship[side + "Table"], relationship[key] = map(unquote, endpoint.groups())
            if not match:
                continue
            _, kind, token, inline = match.groups()
            name = unquote(token)
            if kind == "table":
                table_depth = depth
                table = tables.setdefault(name, {"name": name, "columns": [], "measures": [], "partitions": []})
            elif kind == "role" and depth == 0:
                roles[name] = {"name": name}
            elif kind == "relationship" and depth == 0:
                relationship = {}
                relationships.append(relationship)
            elif table is not None and depth > table_depth:
                if kind == "column":
                    table["columns"].append({"name": name})
                elif kind == "measure":
                    comments = []
                    for previous in range(index - 1, -1, -1):
                        comment = lines[previous].strip()
                        if not comment.startswith("///"):
                            break
                        comments.append(comment[3:].strip())
                    table["measures"].append({"name": name, "expression": expression(lines, index, depth, inline),
                                              "description": "\n".join(reversed(comments))})
                elif kind == "partition":
                    partition = {"name": name, "source": {"type": inline or None}}
                    child_depth = None
                    for source in range(index + 1, len(lines)):
                        raw_source = lines[source].expandtabs(4)
                        line_source = raw_source.strip()
                        if not line_source:
                            continue
                        source_depth = len(raw_source) - len(raw_source.lstrip())
                        if source_depth <= depth:
                            break
                        if child_depth is None:
                            child_depth = source_depth
                        if source_depth != child_depth:
                            continue
                        if line_source.startswith("mode:"):
                            partition["mode"] = line_source.partition(":")[2].strip()
                        source_match = re.fullmatch(r"source\s*=\s*(.*)", line_source)
                        if source_match:
                            partition["source"]["expression"] = expression(lines, source, source_depth, source_match[1])
                    table["partitions"].append(partition)
    return {"model": {"assessmentPartial": True, "tables": list(tables.values()), "roles": list(roles.values()),
                      "relationships": [rel for rel in relationships if "fromTable" in rel and "toTable" in rel]}}
