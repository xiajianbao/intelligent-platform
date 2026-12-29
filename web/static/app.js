const state = {
  view: "overview",
  orders: { page: 1, size: 12, status: "ALL", q: "" },
  products: { page: 1, size: 10, status: "ALL", category_id: "0", q: "", rows: [], categories: [], total: 0 }
};

const VIEW_META = {
  overview: ["监控总览", "综合业务数据库运行概况"],
  orders: ["运营订单", "运营订单查询、状态筛选和分页浏览"],
  inventory: ["物资与库存", "物资库存和仓库库存风险"],
  products: ["物资管理", "物资资料查询、新增、编辑和删除"],
  replication: ["数据同步", "GTID 主从复制、TLS 和延迟状态"],
  monitoring: ["监控告警", "Prometheus 指标、目标和当前告警"]
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}
function fmtInt(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString("zh-CN") : "—";
}
function fmtMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return "¥" + n.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtNum(value, digits = 2) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString("zh-CN", { maximumFractionDigits: digits }) : "—";
}
function fmtTime(value) {
  if (!value || value === "NULL") return "—";
  return String(value).replace("T", " ");
}

async function api(url, options = {}) {
  const config = { cache: "no-store", ...options };
  if (config.body && !config.headers) {
    config.headers = { "Content-Type": "application/json" };
  }
  const response = await fetch(url, config);
  let payload;
  try { payload = await response.json(); } catch (_) { payload = { error: "服务器返回格式错误" }; }
  if (!response.ok || payload.error) throw new Error(payload.error || `请求失败：${response.status}`);
  return payload;
}

let toastTimer = null;
function toast(message) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

function statusBadge(text, tone = "muted") {
  return `<span class="badge badge-${tone}">${esc(text)}</span>`;
}
function orderStatusBadge(status) {
  const map = {
    NEW: ["待支付", "warn"], PAID: ["已支付", "info"], SHIPPED: ["已发货", "ok"],
    CANCELLED: ["已取消", "muted"], REFUNDED: ["已退款", "danger"]
  };
  const [label, tone] = map[status] || [status || "未知", "muted"];
  return statusBadge(label, tone);
}
function productStatusBadge(status) {
  const map = { ON_SALE: ["在售", "ok"], OFF_SHELF: ["已下架", "muted"] };
  const [label, tone] = map[status] || [status || "未知", "muted"];
  return statusBadge(label, tone);
}

function lineChart(points, labelKey, valueKey, formatter = fmtNum) {
  if (!Array.isArray(points) || points.length === 0) {
    return `<div class="empty-state">暂无数据</div>`;
  }
  const values = points.map(p => Number(p[valueKey]) || 0);
  const max = Math.max(...values, 1);
  const W = 720, H = 260, L = 52, R = 18, T = 22, B = 38;
  const pw = W - L - R, ph = H - T - B;
  const x = i => L + (points.length === 1 ? pw / 2 : (i * pw) / (points.length - 1));
  const y = v => T + ph - (v / max) * ph;
  const coords = values.map((v, i) => [x(i), y(v)]);
  const path = coords.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const area = `${path} L${coords[coords.length - 1][0].toFixed(1)},${T + ph} L${coords[0][0].toFixed(1)},${T + ph} Z`;
  let grid = "";
  for (let i = 0; i <= 4; i++) {
    const gy = T + (ph * i) / 4;
    grid += `<line class="chart-grid" x1="${L}" y1="${gy}" x2="${W - R}" y2="${gy}"/>`;
    grid += `<text class="chart-label" x="${L - 8}" y="${gy + 4}" text-anchor="end">${esc(formatter(max * (1 - i / 4)))}</text>`;
  }
  const idxs = Array.from(new Set([0, Math.floor((points.length - 1) / 2), points.length - 1]));
  const xLabels = idxs.map(i => {
    const label = String(points[i][labelKey] ?? "").slice(0, 10);
    return `<text class="chart-label" x="${x(i)}" y="${H - 12}" text-anchor="middle">${esc(label)}</text>`;
  }).join("");
  const dots = coords.map(p => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.7" fill="#2457c5"/>`).join("");
  return `<div class="chart-box"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="趋势图">${grid}
    <line class="chart-axis" x1="${L}" y1="${T + ph}" x2="${W - R}" y2="${T + ph}"/>
    <line class="chart-axis" x1="${L}" y1="${T}" x2="${L}" y2="${T + ph}"/>
    <path class="chart-area" d="${area}"/><path class="chart-line" d="${path}"/>${dots}${xLabels}</svg></div>`;
}

function barList(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return `<div class="empty-state">暂无数据</div>`;
  const max = Math.max(...rows.map(r => Number(r.order_count) || 0), 1);
  return `<div class="bar-list">` + rows.map(r => {
    const count = Number(r.order_count) || 0;
    const pct = Math.max(3, (count / max) * 100);
    return `<div class="bar-row"><div class="bar-name">${esc(r.order_status || "未知")}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
      <div class="bar-value">${fmtInt(count)} 单</div></div>`;
  }).join("") + `</div>`;
}

function renderKpiCards(items) {
  return `<div class="view-grid kpis">` + items.map(item => `
    <div class="card kpi-card ${esc(item.tone || "gray")}">
      <div class="kpi-label">${esc(item.label)}</div>
      <div class="kpi-value">${item.value}</div>
      <div class="kpi-note">${item.note || ""}</div>
    </div>`).join("") + `</div>`;
}

function renderTopProducts(rows) {
  if (!rows || !rows.length) return `<div class="empty-state">暂无数据</div>`;
  return `<div class="table-wrap"><table class="table">
    <thead><tr><th>#</th><th>物资</th><th class="num">销量</th><th class="num">销售额</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td>
      <td><strong>${esc(r.product_name)}</strong><div class="muted-text mono">${esc(r.sku)}</div></td>
      <td class="num">${fmtInt(r.sold_quantity)}</td>
      <td class="num">${fmtMoney(r.sales_amount)}</td></tr>`).join("")}</tbody>
  </table></div>`;
}

function renderLowStock(rows) {
  if (!rows || !rows.length) return `<div class="empty-state">暂无低库存物资</div>`;
  return `<div class="table-wrap"><table class="table">
    <thead><tr><th>物资</th><th>仓库</th><th class="num">库存</th><th class="num">可用</th></tr></thead>
    <tbody>${rows.map(r => `<tr>
      <td><strong>${esc(r.product_name)}</strong><div class="muted-text mono">${esc(r.sku)}</div></td>
      <td>${esc(r.warehouse_name)}</td>
      <td class="num">${fmtInt(r.quantity)}</td>
      <td class="num">${fmtInt(r.available_quantity)}</td></tr>`).join("")}</tbody>
  </table></div>`;
}

function repIsOk(rep) {
  return rep && rep.Replica_IO_Running === "Yes" && rep.Replica_SQL_Running === "Yes";
}

async function renderOverview() {
  const dashboard = await api("/api/dashboard");
  const overview = dashboard.overview || {};
  const trend = dashboard.sales_trend || {};
  const status = dashboard.order_status || {};
  const top = dashboard.top_products || {};
  const low = dashboard.low_stock || {};
  const d = overview.data || {};
  const m = overview.metrics || {};
  const rep = overview.replication || {};
  const repTone = repIsOk(rep) ? "ok" : (rep.error ? "danger" : "warn");
  const repText = repIsOk(rep) ? "正常" : (rep.error ? "异常" : "检查中");
  const cards = renderKpiCards([
    { label: "累计营业收入", value: fmtMoney(d.gmv), note: "PAID + SHIPPED 订单", tone: "blue" },
    { label: "业务订单总数", value: fmtInt(d.orders), note: `订单明细 ${fmtInt(d.order_items)} 行`, tone: "green" },
    { label: "客户总数", value: fmtInt(d.customers), note: `物资 ${fmtInt(d.products)} 类`, tone: "gray" },
    { label: "低库存物资", value: fmtInt(d.low_stock), note: `待支付订单 ${fmtInt(d.unpaid_orders)} 笔`, tone: "orange" },
    { label: "当前 QPS", value: fmtNum(m.qps), note: "Prometheus 2 分钟速率", tone: "blue" },
    { label: "当前连接数", value: fmtInt(m.connections), note: `运行线程 ${fmtInt(m.running)}`, tone: "gray" },
    { label: "慢查询累计", value: fmtInt(m.slow_queries), note: "mysqld 全局状态", tone: "orange" },
    { label: "复制状态", value: statusBadge(repText, repTone), note: "V11 从库 IO / SQL 线程", tone: "gray" }
  ]);
  $("#content").innerHTML = `
    ${cards}
    <div class="view-grid grid-2 section-gap">
      <div class="card"><div class="card-header"><div><h2>近 14 天营收趋势</h2><p>日营业收入</p></div></div>
        <div class="card-body">${lineChart(trend.rows, "sale_date", "gmv", fmtMoney)}</div></div>
      <div class="card"><div class="card-header"><div><h2>订单状态分布</h2><p>按订单数量统计</p></div></div>
        <div class="card-body">${barList(status.rows)}</div></div>
    </div>
    <div class="view-grid grid-2 section-gap">
      <div class="card"><div class="card-header"><div><h2>热销物资 TOP 10</h2><p>已支付和已发货订单销量</p></div></div>
        <div class="card-body">${renderTopProducts(top.rows)}</div></div>
      <div class="card"><div class="card-header"><div><h2>低库存预警</h2><p>可用库存低于 50 的物资</p></div></div>
        <div class="card-body">${renderLowStock(low.rows)}</div></div>
    </div>`;
}

async function fetchOrders() {
  const box = $("#orders-table");
  if (box) box.innerHTML = `<div class="loading">正在加载订单...</div>`;
  const s = state.orders;
  const params = new URLSearchParams({ page: String(s.page), size: String(s.size), status: s.status, q: s.q });
  const data = await api("/api/orders?" + params.toString());
  const rows = data.rows || [];
  const totalPages = Math.max(1, Math.ceil(Number(data.total || 0) / Number(data.size || 12)));
  if (state.orders.page > totalPages) { state.orders.page = totalPages; return fetchOrders(); }
  const body = rows.length ? rows.map(r => `<tr>
    <td class="mono">${esc(r.order_no)}</td>
    <td>${esc(r.customer_name)}</td>
    <td>${orderStatusBadge(r.order_status)}</td>
    <td class="num">${fmtMoney(r.total_amount)}</td>
    <td>${esc(r.order_source)}</td>
    <td class="nowrap">${esc(fmtTime(r.created_at))}</td>
  </tr>`).join("") : `<tr><td colspan="6"><div class="empty-state">没有符合条件的订单</div></td></tr>`;
  $("#orders-table").innerHTML = `
    <div class="table-wrap"><table class="table">
      <thead><tr><th>订单号</th><th>客户</th><th>状态</th><th class="num">金额</th><th>来源</th><th>创建时间</th></tr></thead>
      <tbody>${body}</tbody>
    </table></div>
    <div class="pagination"><span>共 ${fmtInt(data.total)} 条，第 ${data.page} / ${totalPages} 页</span>
      <div class="pagination-actions">
        <button class="btn btn-sm" id="orders-prev" ${data.page <= 1 ? "disabled" : ""}>上一页</button>
        <button class="btn btn-sm" id="orders-next" ${data.page >= totalPages ? "disabled" : ""}>下一页</button>
      </div></div>`;
  $("#orders-prev")?.addEventListener("click", () => { state.orders.page -= 1; fetchOrders().catch(showError); });
  $("#orders-next")?.addEventListener("click", () => { state.orders.page += 1; fetchOrders().catch(showError); });
}

async function renderOrders() {
  const statuses = [["ALL", "全部状态"], ["NEW", "待支付"], ["PAID", "已支付"], ["SHIPPED", "已发货"], ["CANCELLED", "已取消"], ["REFUNDED", "已退款"]];
  $("#content").innerHTML = `
    <div class="card">
      <div class="card-header"><div><h2>运营订单列表</h2><p>支持按状态、订单号和客户名称筛选</p></div></div>
      <div class="card-body">
        <div class="toolbar" style="margin-bottom:14px">
          <label class="field">状态 <select class="select" id="order-status-select">
            ${statuses.map(([v, l]) => `<option value="${v}" ${state.orders.status === v ? "selected" : ""}>${l}</option>`).join("")}
          </select></label>
          <label class="field">关键词 <input class="input" id="order-search-input" value="${esc(state.orders.q)}" placeholder="订单号或客户名称"></label>
          <button class="btn btn-primary" id="order-filter-btn">查询</button>
          <button class="btn" id="order-reset-btn">重置</button>
        </div>
        <div id="orders-table"><div class="loading">正在加载订单...</div></div>
      </div>
    </div>`;
  $("#order-filter-btn").addEventListener("click", () => {
    state.orders.status = $("#order-status-select").value;
    state.orders.q = $("#order-search-input").value.trim();
    state.orders.page = 1;
    fetchOrders().catch(showError);
  });
  $("#order-reset-btn").addEventListener("click", () => {
    state.orders = { page: 1, size: 12, status: "ALL", q: "" };
    renderOrders().catch(showError);
  });
  await fetchOrders();
}

async function renderInventory() {
  const [overview, low] = await Promise.all([api("/api/overview"), api("/api/low-stock")]);
  const d = overview.data || {};
  const cards = renderKpiCards([
    { label: "物资种类", value: fmtInt(d.products), note: "products 表", tone: "blue" },
    { label: "低库存记录", value: fmtInt(d.low_stock), note: "可用库存 < 50", tone: "orange" },
    { label: "库存记录数", value: "5000", note: "物资 × 仓库组合", tone: "gray" },
    { label: "仓库数量", value: "5", note: "华东 / 华北 / 华南 / 西南 / 华中", tone: "green" }
  ]);
  $("#content").innerHTML = `${cards}<div class="card section-gap">
    <div class="card-header"><div><h2>低库存预警列表</h2><p>来自业务视图 v_low_stock</p></div></div>
    <div class="card-body">${renderLowStock(low.rows)}</div></div>`;
}

function productQueryParams() {
  const s = state.products;
  return new URLSearchParams({
    page: String(s.page), size: String(s.size), status: s.status,
    category_id: String(s.category_id), q: s.q
  }).toString();
}

function renderProductsTable(data) {
  const rows = data.rows || [];
  const total = Number(data.total || 0);
  const page = Number(data.page || 1);
  const size = Number(data.size || 10);
  const totalPages = Math.max(1, Math.ceil(total / size));
  state.products.page = page;
  state.products.total = total;
  state.products.rows = rows;
  const body = rows.length ? rows.map(r => `<tr>
    <td>${esc(r.id)}</td>
    <td class="mono">${esc(r.sku)}</td>
    <td><strong>${esc(r.product_name)}</strong></td>
    <td>${esc(r.category_name)}</td>
    <td class="num">${fmtMoney(r.price)}</td>
    <td>${productStatusBadge(r.status)}</td>
    <td class="nowrap">${esc(fmtTime(r.created_at))}</td>
    <td><div class="action-buttons">
      <button class="btn-link" data-action="edit" data-id="${esc(r.id)}">编辑</button>
      <button class="btn-link danger" data-action="delete" data-id="${esc(r.id)}">删除</button>
    </div></td>
  </tr>`).join("") : `<tr><td colspan="8"><div class="empty-state">没有符合条件的物资</div></td></tr>`;
  const box = $("#products-table");
  box.innerHTML = `
    <div class="table-wrap"><table class="table">
      <thead><tr><th>ID</th><th>物资编号</th><th>物资名称</th><th>分类</th><th class="num">单价</th><th>状态</th><th>创建时间</th><th>操作</th></tr></thead>
      <tbody>${body}</tbody>
    </table></div>
    <div class="pagination"><span>共 ${fmtInt(total)} 条，第 ${page} / ${totalPages} 页</span>
      <div class="pagination-actions">
        <button class="btn btn-sm" id="products-prev" ${page <= 1 ? "disabled" : ""}>上一页</button>
        <button class="btn btn-sm" id="products-next" ${page >= totalPages ? "disabled" : ""}>下一页</button>
      </div></div>`;
  $("#products-prev")?.addEventListener("click", () => { state.products.page -= 1; fetchProducts().catch(showError); });
  $("#products-next")?.addEventListener("click", () => { state.products.page += 1; fetchProducts().catch(showError); });
  box.querySelectorAll("button[data-action]").forEach(btn => {
    btn.addEventListener("click", () => {
      const product = state.products.rows.find(r => String(r.id) === String(btn.dataset.id));
      if (!product) return;
      if (btn.dataset.action === "edit") openProductModal(product);
      else deleteProduct(product);
    });
  });
}

async function loadProductsData() {
  return api("/api/products?" + productQueryParams());
}

async function fetchProducts() {
  const box = $("#products-table");
  if (box) box.innerHTML = `<div class="loading">正在加载物资...</div>`;
  const data = await loadProductsData();
  if (Array.isArray(data.categories)) state.products.categories = data.categories;
  renderProductsTable(data);
}

async function renderProducts() {
  const data = await loadProductsData();
  state.products.categories = data.categories || [];
  const categories = state.products.categories;
  const categoryOptions = `<option value="0">全部分类</option>` + categories.map(c =>
    `<option value="${esc(c.id)}" ${String(state.products.category_id) === String(c.id) ? "selected" : ""}>${esc(c.category_name)}</option>`
  ).join("");
  const statusOptions = `
    <option value="ALL" ${state.products.status === "ALL" ? "selected" : ""}>全部状态</option>
    <option value="ON_SALE" ${state.products.status === "ON_SALE" ? "selected" : ""}>在售</option>
    <option value="OFF_SHELF" ${state.products.status === "OFF_SHELF" ? "selected" : ""}>已下架</option>`;
  $("#content").innerHTML = `
    <div class="card">
      <div class="card-header">
        <div><h2>物资资料管理</h2><p>支持物资查询、新增、编辑和删除</p></div>
        <div class="card-actions"><button class="btn btn-primary" id="product-add-btn">新增物资</button></div>
      </div>
      <div class="card-body">
        <div class="toolbar" style="margin-bottom:14px">
          <label class="field">分类 <select class="select" id="product-category-select">${categoryOptions}</select></label>
          <label class="field">状态 <select class="select" id="product-status-select">${statusOptions}</select></label>
          <label class="field">关键词 <input class="input" id="product-search-input" value="${esc(state.products.q)}" placeholder="物资编号或名称"></label>
          <button class="btn btn-primary" id="product-filter-btn">查询</button>
          <button class="btn" id="product-reset-btn">重置</button>
        </div>
        <div id="products-table"></div>
      </div>
    </div>`;
  renderProductsTable(data);
  $("#product-add-btn").addEventListener("click", () => openProductModal(null));
  $("#product-filter-btn").addEventListener("click", () => {
    state.products.category_id = $("#product-category-select").value;
    state.products.status = $("#product-status-select").value;
    state.products.q = $("#product-search-input").value.trim();
    state.products.page = 1;
    fetchProducts().catch(showError);
  });
  $("#product-search-input").addEventListener("keydown", event => {
    if (event.key === "Enter") $("#product-filter-btn").click();
  });
  $("#product-reset-btn").addEventListener("click", () => {
    state.products = { page: 1, size: 10, status: "ALL", category_id: "0", q: "", rows: [], categories: state.products.categories, total: 0 };
    renderProducts().catch(showError);
  });
}

let modalKeyHandler = null;
function closeProductModal() {
  const modal = $("#product-modal");
  if (modal) modal.remove();
  if (modalKeyHandler) {
    document.removeEventListener("keydown", modalKeyHandler);
    modalKeyHandler = null;
  }
}

function openProductModal(product = null) {
  closeProductModal();
  const isEdit = Boolean(product);
  const categories = state.products.categories || [];
  const selectedCategory = product ? String(product.category_id) : (categories[0] ? String(categories[0].id) : "");
  const categoryOptions = categories.map(c =>
    `<option value="${esc(c.id)}" ${String(selectedCategory) === String(c.id) ? "selected" : ""}>${esc(c.category_name)}</option>`
  ).join("");
  const status = product ? product.status : "ON_SALE";
  const html = `
    <div class="modal-backdrop" id="product-modal">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="product-modal-title">
        <div class="modal-header">
          <h2 id="product-modal-title">${isEdit ? "编辑物资" : "新增物资"}</h2>
          <button type="button" class="modal-close" id="product-modal-close" aria-label="关闭">×</button>
        </div>
        <form class="modal-body" id="product-form">
          <div class="form-grid">
            <label class="form-field">物资编号 <span class="required">*</span>
              <input class="input" id="product-sku" maxlength="30" required value="${esc(product?.sku || "")}" placeholder="例如 SKU001001">
            </label>
            <label class="form-field">物资名称 <span class="required">*</span>
              <input class="input" id="product-name" maxlength="100" required value="${esc(product?.product_name || "")}" placeholder="例如 运营物资001001">
            </label>
            <label class="form-field">物资分类 <span class="required">*</span>
              <select class="select" id="product-category" required>${categoryOptions}</select>
            </label>
            <label class="form-field">单价（元） <span class="required">*</span>
              <input class="input" id="product-price" type="number" min="0.01" max="99999999.99" step="0.01" required value="${esc(product?.price || "")}" placeholder="0.00">
            </label>
            <label class="form-field">状态
              <select class="select" id="product-status">
                <option value="ON_SALE" ${status === "ON_SALE" ? "selected" : ""}>在售</option>
                <option value="OFF_SHELF" ${status === "OFF_SHELF" ? "selected" : ""}>已下架</option>
              </select>
            </label>
          </div>
          <div class="form-error" id="product-form-error"></div>
          <div class="form-actions">
            <button type="button" class="btn" id="product-modal-cancel">取消</button>
            <button type="submit" class="btn btn-primary" id="product-submit-btn">保存</button>
          </div>
        </form>
      </div>
    </div>`;
  document.body.insertAdjacentHTML("beforeend", html);
  const close = () => closeProductModal();
  $("#product-modal-close").addEventListener("click", close);
  $("#product-modal-cancel").addEventListener("click", close);
  $("#product-modal").addEventListener("click", event => { if (event.target.id === "product-modal") close(); });
  modalKeyHandler = event => { if (event.key === "Escape") close(); };
  document.addEventListener("keydown", modalKeyHandler);
  $("#product-form").addEventListener("submit", async event => {
    event.preventDefault();
    const errorBox = $("#product-form-error");
    const submit = $("#product-submit-btn");
    errorBox.textContent = "";
    submit.disabled = true;
    const payload = {
      sku: $("#product-sku").value.trim(),
      product_name: $("#product-name").value.trim(),
      category_id: Number($("#product-category").value),
      price: $("#product-price").value,
      status: $("#product-status").value
    };
    try {
      const result = isEdit
        ? await api(`/api/products/${product.id}`, { method: "PUT", body: JSON.stringify(payload) })
        : await api("/api/products", { method: "POST", body: JSON.stringify(payload) });
      closeProductModal();
      toast(result.message || "保存成功");
      state.products.page = 1;
      await fetchProducts();
    } catch (error) {
      errorBox.textContent = error.message;
      submit.disabled = false;
    }
  });
}

async function deleteProduct(product) {
  if (!window.confirm(`确定删除物资 ${product.sku}（${product.product_name}）吗？`)) return;
  try {
    const result = await api(`/api/products/${product.id}`, { method: "DELETE" });
    toast(result.message || "物资已删除");
    if (state.products.page > 1 && state.products.rows.length === 1) state.products.page -= 1;
    await fetchProducts();
  } catch (error) {
    window.alert(error.message);
  }
}

async function renderReplication() {
  const data = await api("/api/replication");
  const r = data.replication || {};
  const ok = repIsOk(r);
  const banner = r.error
    ? `<div class="banner danger"><strong>无法读取从库状态：</strong>${esc(r.error)}</div>`
    : ok
      ? `<div class="banner ok"><strong>复制链路正常：</strong>V11 从库 IO / SQL 线程都在运行。</div>`
      : `<div class="banner danger"><strong>复制链路异常：</strong>请检查 Replica_IO_Running / Replica_SQL_Running。</div>`;
  const cards = renderKpiCards([
    { label: "IO 接收线程", value: statusBadge(r.Replica_IO_Running || "未知", r.Replica_IO_Running === "Yes" ? "ok" : "danger"), note: `延迟 ${esc(r.Seconds_Behind_Source || "—")} 秒`, tone: "blue" },
    { label: "SQL 应用线程", value: statusBadge(r.Replica_SQL_Running || "未知", r.Replica_SQL_Running === "Yes" ? "ok" : "danger"), note: esc(r.Replica_SQL_Running_State || ""), tone: "green" },
    { label: "复制延迟", value: fmtNum(r.Seconds_Behind_Source, 0) + " 秒", note: "Seconds_Behind_Source", tone: "gray" },
    { label: "TLS 复制", value: statusBadge(r.Source_SSL_Allowed || "未知", r.Source_SSL_Allowed === "Yes" ? "ok" : "muted"), note: "Source_SSL_Allowed", tone: "orange" }
  ]);
  $("#content").innerHTML = `${banner}${cards}
    <div class="card section-gap"><div class="card-header"><div><h2>GTID 复制详细信息</h2><p>数据来自 V11 的 SHOW REPLICA STATUS</p></div></div>
      <div class="card-body"><dl class="info-list">
        <dt>Source_Host</dt><dd>${esc(r.Source_Host || "—")}:${esc(r.Source_Port || "—")}</dd>
        <dt>Source_Server_Id</dt><dd>${esc(r.Source_Server_Id || "—")}</dd>
        <dt>Source_UUID</dt><dd class="mono">${esc(r.Source_UUID || "—")}</dd>
        <dt>Auto_Position</dt><dd>${esc(r.Auto_Position || "—")}</dd>
        <dt>Retrieved_Gtid_Set</dt><dd class="mono">${esc(r.Retrieved_Gtid_Set || "—")}</dd>
        <dt>Executed_Gtid_Set</dt><dd class="mono">${esc(r.Executed_Gtid_Set || "—")}</dd>
        <dt>Last_IO_Error</dt><dd>${esc(r.Last_IO_Error || "无")}</dd>
        <dt>Last_SQL_Error</dt><dd>${esc(r.Last_SQL_Error || "无")}</dd>
      </dl></div></div>`;
}

function historyPoints(points) {
  return (points || []).map(p => ({
    time: new Date(Number(p.ts) * 1000).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    value: Number(p.value) || 0
  }));
}

async function renderMonitoring() {
  const [alerts, history, overview, notices] = await Promise.all([
    api("/api/alerts"), api("/api/metric-history"), api("/api/overview"), api("/api/alert-notifications")
  ]);
  const m = overview.metrics || {};
  const targets = alerts.targets || [];
  const alertRows = alerts.alerts || [];
  const promError = alerts.error || history.error || "";
  const notificationRows = notices.notifications || [];
  const cards = renderKpiCards([
    { label: "MySQL 存活", value: statusBadge(m.mysql_up === "1" ? "在线" : "异常", m.mysql_up === "1" ? "ok" : "danger"), note: "mysql_up", tone: "green" },
    { label: "当前 QPS", value: fmtNum(m.qps), note: "2 分钟滑动速率", tone: "blue" },
    { label: "活跃连接", value: fmtInt(m.connections), note: `运行线程 ${fmtInt(m.running)}`, tone: "gray" },
    { label: "运行时长", value: fmtInt(m.uptime) + " 秒", note: "MySQL Uptime", tone: "orange" }
  ]);
  const targetTable = targets.length ? `<div class="table-wrap"><table class="table">
    <thead><tr><th>任务</th><th>实例</th><th>状态</th></tr></thead>
    <tbody>${targets.map(t => `<tr><td>${esc(t.job)}</td><td>${esc(t.instance)}</td>
      <td>${statusBadge(String(t.value) === "1" ? "UP" : "DOWN", String(t.value) === "1" ? "ok" : "danger")}</td></tr>`).join("")}</tbody>
  </table></div>` : `<div class="empty-state">暂无监控目标</div>`;
  const alertTable = alertRows.length ? `<div class="table-wrap"><table class="table">
    <thead><tr><th>告警</th><th>状态</th><th>级别</th><th>任务</th></tr></thead>
    <tbody>${alertRows.map(a => `<tr><td>${esc(a.alertname)}</td>
      <td>${statusBadge(a.state === "firing" ? "触发中" : (a.state || "—"), a.state === "firing" ? "danger" : "warn")}</td>
      <td>${esc(a.severity || "—")}</td><td>${esc(a.job || "—")}</td></tr>`).join("")}</tbody>
  </table></div>` : `<div class="banner ok" style="margin:0">当前没有触发中的 Prometheus 告警。</div>`;
  const noticeTable = notificationRows.length ? `<div class="table-wrap"><table class="table">
    <thead><tr><th>时间</th><th>状态</th><th>告警</th><th>级别</th><th>任务</th><th>摘要</th></tr></thead>
    <tbody>${notificationRows.map(n => `<tr>
      <td class="nowrap">${esc(n.received_at || "—")}</td>
      <td>${statusBadge(n.status === "firing" ? "触发" : (n.status === "resolved" ? "已恢复" : (n.status || "—")), n.status === "firing" ? "danger" : (n.status === "resolved" ? "ok" : "muted"))}</td>
      <td>${esc(n.alertname || "—")}</td>
      <td>${esc(n.severity || "—")}</td>
      <td>${esc(n.job || "—")}</td>
      <td>${esc(n.summary || "—")}</td>
    </tr>`).join("")}</tbody>
  </table></div>` : `<div class="banner ok" style="margin:0">暂无 Alertmanager webhook 通知。</div>`;
  const promUrl = `${location.protocol}//${location.hostname}:9090/graph`;
  const errorBanner = promError ? `<div class="banner danger"><strong>Prometheus 查询异常：</strong>${esc(promError)}</div>` : "";
  $("#content").innerHTML = `${errorBanner}${cards}
    <div class="view-grid grid-3 section-gap">
      <div class="card"><div class="card-header"><div><h2>QPS 趋势</h2><p>rate(questions[2m])</p></div></div>
        <div class="card-body">${lineChart(historyPoints(history.series?.qps), "time", "value", v => fmtNum(v, 1))}</div></div>
      <div class="card"><div class="card-header"><div><h2>连接数趋势</h2><p>Threads_connected</p></div></div>
        <div class="card-body">${lineChart(historyPoints(history.series?.connections), "time", "value", v => fmtNum(v, 0))}</div></div>
      <div class="card"><div class="card-header"><div><h2>Buffer Pool 请求</h2><p>read_requests / 秒</p></div></div>
        <div class="card-body">${lineChart(historyPoints(history.series?.buffer_reads), "time", "value", v => fmtNum(v, 0))}</div></div>
    </div>
    <div class="view-grid grid-2 section-gap">
      <div class="card"><div class="card-header"><div><h2>Prometheus 目标</h2><p>up 指标状态</p></div>
        <a class="btn btn-sm" href="${promUrl}" target="_blank" rel="noopener">打开原生图表</a></div>
        <div class="card-body">${targetTable}</div></div>
      <div class="card"><div class="card-header"><div><h2>当前告警</h2><p>ALERTS 指标</p></div></div>
        <div class="card-body">${alertTable}</div></div>
    </div>
    <div class="card section-gap"><div class="card-header"><div><h2>Alertmanager 最近通知</h2><p>通过 webhook 接收的告警和恢复事件</p></div></div>
      <div class="card-body">${noticeTable}</div></div>`;
}

function showError(error) {
  const msg = error && error.message ? error.message : String(error);
  $("#content").innerHTML = `<div class="banner danger"><strong>页面加载失败：</strong>${esc(msg)}
    <div class="muted-text" style="margin-top:6px">请确认核心业务数据已导入，并已启动 Web 控制台和 MySQL。</div></div>`;
}

async function loadView(view, silent = false) {
  state.view = VIEW_META[view] ? view : "overview";
  const [title, subtitle] = VIEW_META[state.view];
  $("#page-title").textContent = title;
  $("#page-subtitle").textContent = subtitle;
  $$(".nav-item").forEach(btn => btn.classList.toggle("active", btn.dataset.view === state.view));
  if (!silent) $("#content").innerHTML = `<div class="loading">正在加载数据...</div>`;
  try {
    if (state.view === "overview") await renderOverview();
    else if (state.view === "orders") await renderOrders();
    else if (state.view === "inventory") await renderInventory();
    else if (state.view === "products") await renderProducts();
    else if (state.view === "replication") await renderReplication();
    else if (state.view === "monitoring") await renderMonitoring();
    $("#last-updated").textContent = "最后刷新：" + new Date().toLocaleTimeString("zh-CN", { hour12: false });
    if (!silent) toast("数据已刷新");
  } catch (error) {
    showError(error);
    if (!silent) toast("刷新失败");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const dbHost = $("#db-host");
  if (dbHost) dbHost.textContent = location.hostname || "V10 主库";
  $$(".nav-item").forEach(btn => btn.addEventListener("click", () => loadView(btn.dataset.view)));
  $("#refresh-btn").addEventListener("click", () => loadView(state.view));
  loadView("overview");
  setInterval(() => {
    if (!document.hidden && !document.querySelector(".modal-backdrop") &&
        ["overview", "replication", "monitoring"].includes(state.view)) {
      loadView(state.view, true);
    }
  }, 60000);
});