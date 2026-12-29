#!/usr/bin/env python3
"""智能化平台 - Web 控制台（仅标准库）"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from decimal import Decimal, InvalidOperation
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
HOME = Path.home()
LOCAL_CNF = HOME / ".my-shop-web-local.cnf"
REPLICA_CNF = HOME / ".my-shop-web-replica.cnf"
MYSQL = shutil.which("mysql") or "/usr/bin/mysql"
PROM = "http://127.0.0.1:9090"
HOST = "0.0.0.0"
PORT = 8088

_CACHE: dict[str, tuple[float, object]] = {}
_CACHE_LOCK = threading.Lock()
_WEBHOOK_FILE = BASE_DIR / "alertmanager_notifications.jsonl"
_WEBHOOK_LOCK = threading.Lock()


class ApiError(Exception):
    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status = status


def cached(key: str, ttl: int, loader) -> object:
    now = time.monotonic()
    with _CACHE_LOCK:
        item = _CACHE.get(key)
        if item and now - item[0] < ttl:
            return item[1]
    value = loader()
    with _CACHE_LOCK:
        _CACHE[key] = (time.monotonic(), value)
    return value


def invalidate_cache() -> None:
    with _CACHE_LOCK:
        _CACHE.clear()


def sql_quote(value: str) -> str:
    return "'" + value.replace("\\", "\\\\").replace("'", "''") + "'"


def _mysql_command(cnf: Path, sql: str, use_database: bool = True) -> list[str]:
    cmd = [MYSQL, f"--defaults-extra-file={cnf}", "--batch", "--raw",
           "--default-character-set=utf8mb4"]
    if use_database:
        cmd.append("--database=shop_core")
    cmd.extend(["-e", sql])
    return cmd


def run_query(cnf: Path, sql: str, timeout: int = 8) -> list[dict[str, str]]:
    proc = subprocess.run(_mysql_command(cnf, sql), capture_output=True, text=True, timeout=timeout)
    if proc.returncode != 0:
        raise RuntimeError((proc.stderr or proc.stdout).strip()[:800])
    lines = proc.stdout.splitlines()
    if not lines:
        return []
    headers = lines[0].split("\t")
    rows = []
    for line in lines[1:]:
        values = line.split("\t")
        if len(values) < len(headers):
            values += [""] * (len(headers) - len(values))
        rows.append(dict(zip(headers, values[:len(headers)])))
    return rows


def run_exec(cnf: Path, sql: str, timeout: int = 8) -> None:
    proc = subprocess.run(_mysql_command(cnf, sql), capture_output=True, text=True, timeout=timeout)
    if proc.returncode != 0:
        raise RuntimeError((proc.stderr or proc.stdout).strip()[:800])


def run_scalar(cnf: Path, sql: str) -> str:
    rows = run_query(cnf, sql)
    if not rows:
        return ""
    return next(iter(rows[0].values()), "")


def run_replica_status() -> dict[str, str]:
    cmd = [MYSQL, f"--defaults-extra-file={REPLICA_CNF}", "--batch", "--raw",
           "--default-character-set=utf8mb4", "-e", "SHOW REPLICA STATUS\\G"]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=3)
    if proc.returncode != 0:
        raise RuntimeError((proc.stderr or proc.stdout).strip()[:800])
    result: dict[str, str] = {}
    for line in proc.stdout.splitlines():
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        key = key.strip()
        if re.match(r"^[A-Za-z_]+$", key):
            result[key] = value.strip()
    wanted = ["Source_Host", "Source_Port", "Source_User", "Source_Server_Id",
              "Source_UUID", "Replica_IO_Running", "Replica_SQL_Running",
              "Seconds_Behind_Source", "Last_IO_Errno", "Last_IO_Error",
              "Last_SQL_Errno", "Last_SQL_Error", "Auto_Position",
              "Source_SSL_Allowed", "Retrieved_Gtid_Set", "Executed_Gtid_Set",
              "Read_Source_Log_Pos", "Replica_SQL_Running_State"]
    return {key: result.get(key, "") for key in wanted}


def prom_vector(expr: str, timeout: float = 2.0) -> list[dict]:
    url = f"{PROM}/api/v1/query?" + urllib.parse.urlencode({"query": expr})
    with urllib.request.urlopen(url, timeout=timeout) as response:
        payload = json.loads(response.read().decode("utf-8"))
    return payload.get("data", {}).get("result", [])


def prom_scalar(expr: str, timeout: float = 2.0) -> str | None:
    result = prom_vector(expr, timeout=timeout)
    if not result:
        return None
    return result[0].get("value", [None, None])[1]


def prom_range(expr: str, minutes: int = 30, step: int = 30, timeout: float = 2.0) -> list[dict]:
    end = int(time.time())
    start = end - minutes * 60
    params = urllib.parse.urlencode({"query": expr, "start": start, "end": end, "step": step})
    url = f"{PROM}/api/v1/query_range?{params}"
    with urllib.request.urlopen(url, timeout=timeout) as response:
        payload = json.loads(response.read().decode("utf-8"))
    return payload.get("data", {}).get("result", [])


def _load_overview() -> dict:
    rows = run_query(LOCAL_CNF, """
        SELECT
          (SELECT COUNT(*) FROM customers) AS customers,
          (SELECT COUNT(*) FROM products) AS products,
          (SELECT COUNT(*) FROM orders) AS orders,
          (SELECT COUNT(*) FROM order_items) AS order_items,
          (SELECT COUNT(*) FROM v_low_stock) AS low_stock,
          (SELECT COUNT(*) FROM v_unpaid_orders) AS unpaid_orders,
          (SELECT ROUND(COALESCE(SUM(total_amount),0),2) FROM orders
             WHERE order_status IN ('PAID','SHIPPED')) AS gmv
    """)
    row = rows[0] if rows else {}
    metrics = {"mysql_up": None, "qps": None, "connections": None,
               "running": None, "slow_queries": None, "uptime": None}
    try:
        metrics["mysql_up"] = prom_scalar("mysql_up", timeout=1.2)
        if metrics["mysql_up"] is not None:
            expr_map = {
                "qps": "rate(mysql_global_status_questions[2m])",
                "connections": "mysql_global_status_threads_connected",
                "running": "mysql_global_status_threads_running",
                "slow_queries": "mysql_global_status_slow_queries",
                "uptime": "mysql_global_status_uptime",
            }
            for key, expr in expr_map.items():
                try:
                    metrics[key] = prom_scalar(expr)
                except Exception:
                    metrics[key] = None
    except Exception:
        pass
    try:
        replication = run_replica_status()
    except Exception as exc:
        replication = {"error": str(exc)}
    return {"data": row, "metrics": metrics, "replication": replication,
            "generated_at": time.strftime("%Y-%m-%d %H:%M:%S")}


def api_overview() -> dict:
    return cached("overview", 45, _load_overview)  # type: ignore[return-value]


def _load_sales_trend() -> dict:
    rows = run_query(LOCAL_CNF, """
        WITH bounds AS (
          SELECT DATE(MAX(created_at)) AS max_date
          FROM orders
          WHERE order_status IN ('PAID','SHIPPED')
        )
        SELECT DATE(o.created_at) AS sale_date,
               COUNT(*) AS order_count,
               ROUND(SUM(o.total_amount),2) AS gmv,
               ROUND(AVG(o.total_amount),2) AS avg_order_amount
        FROM orders AS o
        CROSS JOIN bounds AS b
        WHERE o.order_status IN ('PAID','SHIPPED')
          AND o.created_at >= DATE_SUB(b.max_date, INTERVAL 13 DAY)
        GROUP BY DATE(o.created_at)
        ORDER BY sale_date ASC
    """)
    return {"rows": rows}


def api_sales_trend() -> dict:
    return cached("sales_trend", 60, _load_sales_trend)  # type: ignore[return-value]


def _load_order_status() -> dict:
    rows = run_query(LOCAL_CNF, """
        SELECT order_status, COUNT(*) AS order_count,
               ROUND(SUM(total_amount),2) AS total_amount
        FROM orders
        GROUP BY order_status
        ORDER BY FIELD(order_status,'NEW','PAID','SHIPPED','CANCELLED','REFUNDED')
    """)
    return {"rows": rows}


def api_order_status() -> dict:
    return cached("order_status", 60, _load_order_status)  # type: ignore[return-value]


def _load_top_products() -> dict:
    rows = run_query(LOCAL_CNF, """
        SELECT p.sku, p.product_name,
               s.sold_quantity, s.sales_amount
        FROM product_sales_summary AS s
        JOIN products AS p ON p.id = s.product_id
        ORDER BY s.sold_quantity DESC, s.sales_amount DESC
        LIMIT 10
    """)
    return {"rows": rows}


def api_top_products() -> dict:
    return cached("top_products", 120, _load_top_products)  # type: ignore[return-value]


def _load_low_stock() -> dict:
    rows = run_query(LOCAL_CNF, """
        SELECT sku, product_name, warehouse_name, quantity,
               locked_quantity, available_quantity
        FROM v_low_stock
        ORDER BY available_quantity ASC
        LIMIT 20
    """)
    return {"rows": rows}


def api_low_stock() -> dict:
    return cached("low_stock", 60, _load_low_stock)  # type: ignore[return-value]


def _load_dashboard() -> dict:
    return {
        "overview": api_overview(),
        "sales_trend": api_sales_trend(),
        "order_status": api_order_status(),
        "top_products": api_top_products(),
        "low_stock": api_low_stock(),
        "generated_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }


def api_dashboard() -> dict:
    return cached("dashboard", 45, _load_dashboard)  # type: ignore[return-value]


def _parse_int(value: str | None, default: int, minimum: int, maximum: int) -> int:
    try:
        number = int(str(value))
    except (TypeError, ValueError):
        return default
    return min(maximum, max(minimum, number))


def api_orders(params: dict[str, list[str]]) -> dict:
    status = (params.get("status", ["ALL"])[0] or "ALL").upper()
    if status not in {"ALL", "NEW", "PAID", "SHIPPED", "CANCELLED", "REFUNDED"}:
        status = "ALL"
    keyword = re.sub(r"[^0-9A-Za-z_\-\u4e00-\u9fff ]", "", (params.get("q", [""])[0] or ""))[:40]
    page = _parse_int(params.get("page", ["1"])[0], 1, 1, 1000000)
    size = _parse_int(params.get("size", ["12"])[0], 12, 5, 50)

    def loader() -> dict:
        where = ["1=1"]
        if status != "ALL":
            where.append(f"o.order_status = {sql_quote(status)}")
        if keyword:
            like = sql_quote(f"%{keyword}%")
            where.append(f"(o.order_no LIKE {like} OR c.customer_name LIKE {like})")
        where_sql = " AND ".join(where)
        total = int(run_scalar(LOCAL_CNF, f"""
            SELECT COUNT(*) FROM orders AS o JOIN customers AS c ON c.id = o.customer_id
            WHERE {where_sql}
        """) or "0")
        offset = (page - 1) * size
        rows = run_query(LOCAL_CNF, f"""
            SELECT o.id, o.order_no, c.customer_name, o.order_status,
                   o.total_amount, o.order_source, o.created_at
            FROM orders AS o JOIN customers AS c ON c.id = o.customer_id
            WHERE {where_sql}
            ORDER BY o.id DESC
            LIMIT {offset}, {size}
        """)
        return {"rows": rows, "total": total, "page": page, "size": size,
                "status": status, "q": keyword}

    return cached(f"orders:{status}:{keyword}:{page}:{size}", 10, loader)  # type: ignore[return-value]


def _load_metric_history() -> dict:
    specs = [
        ("qps", "rate(mysql_global_status_questions[2m])"),
        ("connections", "mysql_global_status_threads_connected"),
        ("buffer_reads", "rate(mysql_global_status_innodb_buffer_pool_read_requests[2m])"),
    ]
    series = {}
    error = ""
    for name, expr in specs:
        try:
            result = prom_range(expr)
        except Exception as exc:
            error = str(exc) or "Prometheus 查询失败"
            result = []
        points = []
        if result:
            for ts, value in result[0].get("values", []):
                try:
                    points.append({"ts": int(float(ts)), "value": round(float(value), 3)})
                except (TypeError, ValueError):
                    pass
        series[name] = points
    return {"series": series, "generated_at": int(time.time()), "error": error}


def api_metric_history() -> dict:
    return cached("metric_history", 30, _load_metric_history)  # type: ignore[return-value]


def _load_alerts() -> dict:
    up_rows = []
    alerts = []
    error = ""
    try:
        for item in prom_vector("up"):
            metric = item.get("metric", {})
            up_rows.append({"job": metric.get("job", ""), "instance": metric.get("instance", ""),
                            "value": item.get("value", [None, None])[1]})
        for item in prom_vector("ALERTS"):
            metric = item.get("metric", {})
            alerts.append({"alertname": metric.get("alertname", ""),
                           "state": metric.get("alertstate", ""),
                           "severity": metric.get("severity", ""),
                           "job": metric.get("job", ""),
                           "value": item.get("value", [None, None])[1]})
    except Exception as exc:
        error = str(exc) or "Prometheus 查询失败"
    return {"targets": up_rows, "alerts": alerts, "error": error,
            "generated_at": time.strftime("%Y-%m-%d %H:%M:%S")}


def api_alerts() -> dict:
    return cached("alerts", 30, _load_alerts)  # type: ignore[return-value]


def _load_replication() -> dict:
    return {"replication": run_replica_status(),
            "generated_at": time.strftime("%Y-%m-%d %H:%M:%S")}


def api_replication() -> dict:
    return cached("replication", 15, _load_replication)  # type: ignore[return-value]


def api_alert_notifications() -> dict:
    if not _WEBHOOK_FILE.is_file():
        return {"notifications": []}
    try:
        with _WEBHOOK_LOCK:
            lines = _WEBHOOK_FILE.read_text(encoding="utf-8").splitlines()[-30:]
    except OSError:
        return {"notifications": []}
    items = []
    for line in reversed(lines):
        try:
            item = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(item, dict):
            items.append(item)
    return {"notifications": items}


def record_alertmanager_webhook(payload: dict) -> dict:
    group_status = str(payload.get("status") or "unknown").lower()
    alerts = payload.get("alerts") if isinstance(payload.get("alerts"), list) else []
    received_at = time.strftime("%Y-%m-%d %H:%M:%S")
    records = []
    for alert in alerts:
        if not isinstance(alert, dict):
            continue
        labels = alert.get("labels") if isinstance(alert.get("labels"), dict) else {}
        annotations = alert.get("annotations") if isinstance(alert.get("annotations"), dict) else {}
        records.append({
            "received_at": received_at,
            "status": str(alert.get("status") or group_status).lower(),
            "alertname": labels.get("alertname", ""),
            "severity": labels.get("severity", ""),
            "job": labels.get("job", ""),
            "summary": annotations.get("summary", ""),
            "starts_at": alert.get("startsAt", ""),
            "ends_at": alert.get("endsAt", ""),
        })
    if not records:
        records.append({"received_at": received_at, "status": group_status,
                        "alertname": "Alertmanager", "severity": "",
                        "job": "", "summary": "Webhook received",
                        "starts_at": "", "ends_at": ""})
    with _WEBHOOK_LOCK:
        with _WEBHOOK_FILE.open("a", encoding="utf-8") as handle:
            for record in records:
                handle.write(json.dumps(record, ensure_ascii=False) + "\n")
        try:
            lines = _WEBHOOK_FILE.read_text(encoding="utf-8").splitlines()
            if len(lines) > 200:
                _WEBHOOK_FILE.write_text("\n".join(lines[-200:]) + "\n", encoding="utf-8")
        except OSError:
            pass
    return {"ok": True, "recorded": len(records)}


PRODUCT_SELECT = """
    SELECT p.id, p.sku, p.product_name, p.category_id, c.category_name,
           p.price, p.status, p.created_at
    FROM products AS p
    JOIN categories AS c ON c.id = p.category_id
"""


def _product_by_id(product_id: int) -> dict[str, str] | None:
    rows = run_query(LOCAL_CNF, f"{PRODUCT_SELECT} WHERE p.id = {product_id}")
    return rows[0] if rows else None


def _product_by_sku(sku: str) -> dict[str, str] | None:
    rows = run_query(LOCAL_CNF, f"{PRODUCT_SELECT} WHERE p.sku = {sql_quote(sku)}")
    return rows[0] if rows else None


def _validate_product(payload: dict) -> dict:
    sku = str(payload.get("sku", "")).strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{2,30}", sku):
        raise ApiError("物资编号只能包含字母、数字、下划线和短横线，长度 2-30 位")
    name = str(payload.get("product_name", "")).strip()
    if not (1 <= len(name) <= 100) or not re.fullmatch(r"[\u4e00-\u9fffA-Za-z0-9 _\-()（）·./]{1,100}", name):
        raise ApiError("物资名称长度需为 1-100 位，只能包含中文、字母、数字和常用符号")
    try:
        category_id = int(payload.get("category_id"))
    except (TypeError, ValueError):
        raise ApiError("请选择物资分类")
    if category_id <= 0:
        raise ApiError("请选择物资分类")
    exists = run_scalar(LOCAL_CNF, f"SELECT COUNT(*) FROM categories WHERE id = {category_id}")
    if int(exists or "0") == 0:
        raise ApiError("所选物资分类不存在")
    try:
        price = Decimal(str(payload.get("price", ""))).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError, TypeError):
        raise ApiError("价格格式不正确")
    if not price.is_finite() or price <= 0 or price > Decimal("99999999.99"):
        raise ApiError("价格必须大于 0 且不超过 99999999.99")
    status = str(payload.get("status", "ON_SALE")).upper()
    if status not in {"ON_SALE", "OFF_SHELF"}:
        raise ApiError("物资状态不正确")
    return {"sku": sku, "product_name": name, "category_id": category_id,
            "price": f"{price:.2f}", "status": status}


def _write_error(exc: Exception) -> ApiError:
    text = str(exc)
    if "Duplicate entry" in text:
        return ApiError("物资编号已存在，请更换 SKU", 409)
    if "foreign key constraint fails" in text.lower():
        return ApiError("该物资已被业务数据引用，无法完成操作", 409)
    return ApiError("数据库写入失败：" + text, 500)


def api_products(params: dict[str, list[str]]) -> dict:
    status = (params.get("status", ["ALL"])[0] or "ALL").upper()
    if status not in {"ALL", "ON_SALE", "OFF_SHELF"}:
        status = "ALL"
    category_raw = params.get("category_id", ["0"])[0] or "0"
    category_id = _parse_int(category_raw, 0, 0, 1000000)
    keyword = re.sub(r"[^0-9A-Za-z_\-\u4e00-\u9fff ]", "", (params.get("q", [""])[0] or ""))[:40]
    page = _parse_int(params.get("page", ["1"])[0], 1, 1, 1000000)
    size = _parse_int(params.get("size", ["10"])[0], 10, 5, 50)

    where = ["1=1"]
    if status != "ALL":
        where.append(f"p.status = {sql_quote(status)}")
    if category_id > 0:
        where.append(f"p.category_id = {category_id}")
    if keyword:
        like = sql_quote(f"%{keyword}%")
        where.append(f"(p.sku LIKE {like} OR p.product_name LIKE {like})")
    where_sql = " AND ".join(where)
    total = int(run_scalar(LOCAL_CNF, f"""
        SELECT COUNT(*) FROM products AS p JOIN categories AS c ON c.id = p.category_id
        WHERE {where_sql}
    """) or "0")
    offset = (page - 1) * size
    rows = run_query(LOCAL_CNF, f"""
        {PRODUCT_SELECT}
        WHERE {where_sql}
        ORDER BY p.id DESC
        LIMIT {offset}, {size}
    """)
    categories = run_query(LOCAL_CNF, "SELECT id, category_name FROM categories ORDER BY id")
    return {"rows": rows, "total": total, "page": page, "size": size,
            "status": status, "category_id": category_id, "q": keyword,
            "categories": categories}


def api_product_detail(product_id: int) -> dict:
    row = _product_by_id(product_id)
    if not row:
        raise ApiError("物资不存在", 404)
    return {"product": row}


def api_product_create(payload: dict) -> dict:
    clean = _validate_product(payload)
    sql = f"""
        INSERT INTO products (sku, product_name, category_id, price, status, created_at)
        VALUES ({sql_quote(clean['sku'])}, {sql_quote(clean['product_name'])},
                {clean['category_id']}, {clean['price']},
                {sql_quote(clean['status'])}, NOW())
    """
    try:
        run_exec(LOCAL_CNF, sql)
    except Exception as exc:
        raise _write_error(exc)
    invalidate_cache()
    return {"ok": True, "message": "物资已新增", "product": _product_by_sku(clean["sku"])}


def api_product_update(product_id: int, payload: dict) -> dict:
    if not _product_by_id(product_id):
        raise ApiError("物资不存在", 404)
    clean = _validate_product(payload)
    sql = f"""
        UPDATE products
        SET sku = {sql_quote(clean['sku'])},
            product_name = {sql_quote(clean['product_name'])},
            category_id = {clean['category_id']},
            price = {clean['price']},
            status = {sql_quote(clean['status'])}
        WHERE id = {product_id}
    """
    try:
        run_exec(LOCAL_CNF, sql)
    except Exception as exc:
        raise _write_error(exc)
    invalidate_cache()
    return {"ok": True, "message": "物资已更新", "product": _product_by_id(product_id)}


def api_product_delete(product_id: int) -> dict:
    if not _product_by_id(product_id):
        raise ApiError("物资不存在", 404)
    refs = run_query(LOCAL_CNF, f"""
        SELECT
          (SELECT COUNT(*) FROM order_items WHERE product_id = {product_id}) AS order_refs,
          (SELECT COUNT(*) FROM inventory WHERE product_id = {product_id}) AS inventory_refs,
          (SELECT COUNT(*) FROM inventory_logs WHERE product_id = {product_id}) AS log_refs
    """)
    row = refs[0] if refs else {}
    if any(int(row.get(k, "0") or "0") > 0 for k in ("order_refs", "inventory_refs", "log_refs")):
        raise ApiError("该物资存在库存或历史订单，不能删除；请将状态改为“已下架”", 409)
    try:
        run_exec(LOCAL_CNF, f"DELETE FROM products WHERE id = {product_id}")
    except Exception as exc:
        raise _write_error(exc)
    invalidate_cache()
    return {"ok": True, "message": "物资已删除"}


class Handler(BaseHTTPRequestHandler):
    server_version = "IntelligentPlatformDashboard/2.0"

    def _send_json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, path: Path) -> None:
        if not path.is_file():
            self.send_error(404)
            return
        content_type = "text/plain; charset=utf-8"
        if path.suffix == ".html":
            content_type = "text/html; charset=utf-8"
        elif path.suffix == ".css":
            content_type = "text/css; charset=utf-8"
        elif path.suffix == ".js":
            content_type = "application/javascript; charset=utf-8"
        elif path.suffix == ".svg":
            content_type = "image/svg+xml"
        data = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def _read_json(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ApiError("请求内容长度不正确")
        if length <= 0:
            raise ApiError("请求内容不能为空")
        if length > 262144:
            raise ApiError("请求内容过大", 413)
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ApiError("请求数据不是有效的 JSON")
        if not isinstance(payload, dict):
            raise ApiError("请求数据格式不正确")
        return payload

    def _handle_error(self, exc: Exception) -> None:
        if isinstance(exc, ApiError):
            self._send_json({"error": exc.message}, exc.status)
        else:
            self._send_json({"error": str(exc)}, 500)

    def _product_id(self, path: str) -> int | None:
        match = re.fullmatch(r"/api/products/(\d+)", path)
        return int(match.group(1)) if match else None

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        params = urllib.parse.parse_qs(parsed.query)
        try:
            if path in ("/", "/index.html"):
                self._send_file(STATIC_DIR / "index.html")
            elif path == "/static/style.css":
                self._send_file(STATIC_DIR / "style.css")
            elif path == "/static/app.js":
                self._send_file(STATIC_DIR / "app.js")
            elif path == "/api/dashboard":
                self._send_json(api_dashboard())
            elif path == "/api/overview":
                self._send_json(api_overview())
            elif path == "/api/sales-trend":
                self._send_json(api_sales_trend())
            elif path == "/api/order-status":
                self._send_json(api_order_status())
            elif path == "/api/top-products":
                self._send_json(api_top_products())
            elif path == "/api/low-stock":
                self._send_json(api_low_stock())
            elif path == "/api/orders":
                self._send_json(api_orders(params))
            elif path == "/api/products":
                self._send_json(api_products(params))
            elif self._product_id(path) is not None:
                self._send_json(api_product_detail(self._product_id(path)))  # type: ignore[arg-type]
            elif path == "/api/metric-history":
                self._send_json(api_metric_history())
            elif path == "/api/alerts":
                self._send_json(api_alerts())
            elif path == "/api/alert-notifications":
                self._send_json(api_alert_notifications())
            elif path == "/api/replication":
                self._send_json(api_replication())
            else:
                self._send_json({"error": "not found"}, 404)
        except Exception as exc:
            self._handle_error(exc)

    def do_POST(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        try:
            if path == "/api/alertmanager-webhook":
                if self.client_address[0] not in ("127.0.0.1", "::1"):
                    raise ApiError("forbidden", 403)
                self._send_json(record_alertmanager_webhook(self._read_json()))
            elif path == "/api/products":
                self._send_json(api_product_create(self._read_json()), 201)
            else:
                raise ApiError("not found", 404)
        except Exception as exc:
            self._handle_error(exc)

    def do_PUT(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        try:
            product_id = self._product_id(path)
            if product_id is None:
                raise ApiError("not found", 404)
            self._send_json(api_product_update(product_id, self._read_json()))
        except Exception as exc:
            self._handle_error(exc)

    def do_DELETE(self) -> None:
        path = urllib.parse.urlparse(self.path).path
        try:
            product_id = self._product_id(path)
            if product_id is None:
                raise ApiError("not found", 404)
            self._send_json(api_product_delete(product_id))
        except Exception as exc:
            self._handle_error(exc)

    def log_message(self, fmt: str, *args) -> None:
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), fmt % args))


if __name__ == "__main__":
    print(f"智能化平台控制台启动：http://{HOST}:{PORT}")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()