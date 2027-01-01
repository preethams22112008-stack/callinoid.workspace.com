"""Lightweight streaming dataset analyzer (CSV + optional XLSX/XLS).
Designed for low-RAM hosting (Windows 7 / 2 GB RAM) without pandas/numpy overhead.
"""
import csv
import math
from pathlib import Path
from typing import Any, Dict, List, Tuple

from backend import config


def _is_number(val: Any) -> bool:
    if val is None:
        return False
    s = str(val).strip()
    if s == "":
        return False
    try:
        f = float(s.replace(",", ""))
        return math.isfinite(f)
    except ValueError:
        return False


def _to_float(val: Any) -> float:
    return float(str(val).strip().replace(",", ""))


def _read_rows(file_path: Path, ext: str, max_rows: int) -> Tuple[List[str], List[Dict[str, Any]], bool]:
    headers = []  # type: List[str]
    rows = []  # type: List[Dict[str, Any]]
    truncated = False

    if ext == ".csv":
        with file_path.open("r", encoding="utf-8-sig", errors="replace", newline="") as fh:
            reader = csv.DictReader(fh)
            headers = [str(h or "").strip() for h in (reader.fieldnames or [])]
            for idx, r in enumerate(reader):
                if idx >= max_rows:
                    truncated = True
                    break
                rows.append({k.strip(): v for k, v in r.items() if k is not None})
        return headers, rows, truncated

    if ext in (".xlsx", ".xls"):
        try:
            import openpyxl
            wb = openpyxl.load_workbook(str(file_path), read_only=True, data_only=True)
            ws = wb.active
            for idx, r in enumerate(ws.iter_rows(values_only=True)):
                if idx == 0:
                    headers = [str(c if c is not None else "col_{}".format(i + 1)).strip() for i, c in enumerate(r)]
                    continue
                if len(rows) >= max_rows:
                    truncated = True
                    break
                row_dict = {}
                for i, h in enumerate(headers):
                    val = r[i] if i < len(r) else ""
                    row_dict[h] = "" if val is None else str(val)
                rows.append(row_dict)
            wb.close()
            return headers, rows, truncated
        except ImportError:
            raise RuntimeError("Install openpyxl to parse Excel (.xlsx) files: pip install openpyxl")

    raise RuntimeError("Unsupported dataset format: {}".format(ext))


def analyze_dataset(file_path: Path, ext: str) -> Dict[str, Any]:
    max_rows = config.MAX_DATASET_ROWS
    headers, rows, truncated = _read_rows(file_path, ext, max_rows)

    numeric_cols = []
    categorical_cols = []
    missing_values = {}
    numeric_summary = {}
    distributions = {}

    for h in headers:
        non_empty = [r.get(h, "") for r in rows if str(r.get(h, "")).strip() != ""]
        miss = len(rows) - len(non_empty)
        missing_values[h] = miss
        if not non_empty:
            categorical_cols.append(h)
            continue

        num_vals = [_to_float(v) for v in non_empty if _is_number(v)]
        if len(num_vals) >= max(1, int(len(non_empty) * 0.8)):
            numeric_cols.append(h)
            mn = min(num_vals)
            mx = max(num_vals)
            avg = sum(num_vals) / len(num_vals)
            numeric_summary[h] = {
                "count": len(num_vals),
                "min": round(mn, 3),
                "max": round(mx, 3),
                "avg": round(avg, 3),
                "sum": round(sum(num_vals), 3),
            }
            # Lightweight 6-bin histogram
            if mx > mn:
                bins = [0] * 6
                width = (mx - mn) / 6.0
                for v in num_vals:
                    bi = min(5, int((v - mn) / width))
                    bins[bi] += 1
                distributions[h] = [
                    {
                        "label": "{:.1f}-{:.1f}".format(mn + i * width, mn + (i + 1) * width),
                        "value": bins[i],
                    }
                    for i in range(6)
                ]
            else:
                distributions[h] = [{"label": str(round(mn, 2)), "value": len(num_vals)}]
        else:
            categorical_cols.append(h)
            counts = {}  # type: Dict[str, int]
            for v in non_empty:
                key = str(v).strip()[:40]
                counts[key] = counts.get(key, 0) + 1
            top = sorted(counts.items(), key=lambda kv: kv[1], reverse=True)[:10]
            distributions[h] = [{"label": k, "value": v} for k, v in top]

    # Recommend meaningful chart types only
    recommended = []
    if categorical_cols and numeric_cols:
        recommended.extend(["bar", "line", "area", "pie"])
    if len(numeric_cols) >= 2:
        recommended.append("scatter")
    if numeric_cols:
        recommended.append("histogram")
    if not recommended and categorical_cols:
        recommended.extend(["bar", "pie"])

    # Build compact sample rows for interactive client-side chart switching (max 250 rows)
    sample_rows = rows[:250]

    return {
        "total_rows": len(rows),
        "total_columns": len(headers),
        "truncated": truncated,
        "max_rows_limit": max_rows,
        "columns": headers,
        "numeric_columns": numeric_cols,
        "categorical_columns": categorical_cols,
        "missing_values": missing_values,
        "numeric_summary": numeric_summary,
        "distributions": distributions,
        "recommended_charts": list(dict.fromkeys(recommended)),
        "sample_rows": sample_rows,
        "preview": rows[:12],
    }
