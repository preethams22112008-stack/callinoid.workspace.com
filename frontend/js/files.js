/* Files, Folders (Rename), Reports (Edit), Product Analysis (Edit) & Data Uploads */
window.CallinoidFiles = (function () {
  const C = window.Callinoid;

  async function renderFiles(root) {
    try {
      const files = await C.api("/api/files");
      const folders = await C.api("/api/files/folders");
      const folderOpts = folders.map(function (f) { return '<option value="' + f.id + '">' + C.esc(f.name) + '</option>'; }).join("");

      let html = '<div class="grid-2">';
      html += '<div class="card"><h3>Upload File</h3><form id="f-up-form"><div class="row-gap">';
      html += '<input type="file" id="f-input" class="input" required style="flex:1;" />';
      html += '<select id="f-folder" style="width:150px;"><option value="">Root</option>' + folderOpts + '</select>';
      html += '<button class="btn btn-primary btn-sm" type="submit">Upload</button></div>';
      html += '<input class="input" id="f-desc" placeholder="Optional description" style="margin-top:8px;" /></form></div>';

      html += '<div class="card"><h3>Folders (Create &amp; Rename)</h3><form id="fld-form" class="row-gap" style="margin-bottom:8px;">';
      html += '<input class="input" id="fld-name" required placeholder="Folder name" style="flex:1;" />';
      html += '<button class="btn btn-secondary btn-sm" type="submit">Add Folder</button></form><div class="row-gap">';
      folders.forEach(function (fld) {
        html += '<button class="btn btn-secondary btn-sm" data-ren-fld="' + fld.id + '" data-fld-name="' + C.esc(fld.name) + '">' + C.esc(fld.name) + ' ✎</button>';
      });
      html += '</div></div></div>';

      html += '<div class="card"><div class="row-gap" style="margin-bottom:12px;">';
      html += '<input class="input" id="f-search" placeholder="Search files..." style="max-width:280px;" />';
      html += '<button class="btn btn-secondary btn-sm" id="btn-f-search">Search</button></div>';
      html += '<div class="table-wrap"><table><thead><tr><th>File</th><th>Category</th><th>Owner</th><th>Size</th><th>Actions</th></tr></thead><tbody id="f-tbody">';
      html += fileRows(files);
      html += '</tbody></table></div></div>';

      root.innerHTML = html;
      bindFileActions(root, files);

      root.querySelectorAll("[data-ren-fld]").forEach(function (b) {
        b.addEventListener("click", async function () {
          const cur = b.getAttribute("data-fld-name");
          const next = prompt("Rename folder:", cur);
          if (!next || next === cur) return;
          await C.api("/api/files/folders/" + b.getAttribute("data-ren-fld"), { method: "PUT", body: JSON.stringify({ name: next, is_shared: true }) });
          window.showBanner("Folder renamed.", "ok");
          renderFiles(root);
        });
      });

      document.getElementById("f-up-form").addEventListener("submit", async function (e) {
        e.preventDefault();
        const file = document.getElementById("f-input").files[0];
        if (!file) return;
        const form = new FormData();
        form.append("file", file);
        const fld = document.getElementById("f-folder").value;
        if (fld) form.append("folder_id", fld);
        form.append("description", document.getElementById("f-desc").value);
        try {
          await C.api("/api/files/upload", { method: "POST", body: form });
          window.showBanner("Uploaded " + file.name, "ok");
          renderFiles(root);
        } catch (err) { window.showBanner(err.message, "err"); }
      });

      document.getElementById("fld-form").addEventListener("submit", async function (e) {
        e.preventDefault();
        try {
          await C.api("/api/files/folders", { method: "POST", body: JSON.stringify({ name: document.getElementById("fld-name").value }) });
          window.showBanner("Folder created", "ok");
          renderFiles(root);
        } catch (err) { window.showBanner(err.message, "err"); }
      });

      document.getElementById("btn-f-search").addEventListener("click", async function () {
        const q = document.getElementById("f-search").value;
        const res = await C.api("/api/files?search=" + encodeURIComponent(q));
        document.getElementById("f-tbody").innerHTML = fileRows(res);
        bindFileActions(root, res);
      });
    } catch (err) {
      root.innerHTML = '<div class="alert alert-error">' + C.esc(err.message) + '</div>';
    }
  }

  function fileRows(files) {
    if (!files.length) return '<tr><td colspan="5" style="color:var(--text-muted);">No files found.</td></tr>';
    return files.map(function (f) {
      const canEdit = C.currentUser && (C.currentUser.role === "admin" || C.currentUser.id === f.owner_id);
      return '<tr><td><strong>' + C.esc(f.original_name) + '</strong><br/><span style="font-size:11px;color:var(--text-muted);">' + C.esc(f.description) + '</span></td><td><span class="pill">' + C.esc(f.category) + '</span></td><td>' + C.esc(f.owner_name) + '</td><td>' + C.formatBytes(f.size_bytes) + '</td><td><div class="row-gap"><button class="btn btn-secondary btn-sm" data-dl="' + f.id + '" data-fn="' + C.esc(f.original_name) + '">Download</button>' + (canEdit ? '<button class="btn btn-secondary btn-sm" data-fedit="' + f.id + '">Edit</button><button class="btn btn-danger" data-fdel="' + f.id + '">Delete</button>' : '') + '</div></td></tr>';
    }).join("");
  }

  function bindFileActions(root, files) {
    root.querySelectorAll("[data-dl]").forEach(function (b) {
      b.addEventListener("click", function () {
        C.downloadWithAuth(b.getAttribute("data-dl"), b.getAttribute("data-fn")).catch(function (e) { window.showBanner(e.message, "err"); });
      });
    });
    root.querySelectorAll("[data-fedit]").forEach(function (b) {
      b.addEventListener("click", async function () {
        const id = Number(b.getAttribute("data-fedit"));
        const f = (files || []).find(function (x) { return x.id === id; });
        if (!f) return;
        const nn = prompt("Edit filename:", f.original_name);
        if (nn === null) return;
        const nd = prompt("Edit description:", f.description || "");
        if (nd === null) return;
        await C.api("/api/files/" + id, { method: "PUT", body: JSON.stringify({ original_name: nn, description: nd }) });
        window.showBanner("File metadata updated.", "ok");
        renderFiles(root);
      });
    });
    root.querySelectorAll("[data-fdel]").forEach(function (b) {
      b.addEventListener("click", async function () {
        if (!confirm("Delete file permanently?")) return;
        await C.api("/api/files/" + b.getAttribute("data-fdel"), { method: "DELETE" });
        renderFiles(root);
      });
    });
  }

  async function renderReports(root, filters) {
    filters = filters || { search: "", department: "", category: "", status: "", report_date: "" };
    try {
      const qs = new URLSearchParams();
      Object.keys(filters).forEach(function (k) { if (filters[k]) qs.set(k, filters[k]); });
      const list = await C.api("/api/reports?" + qs.toString());
      const isAdmin = C.currentUser && C.currentUser.role === "admin";
      let html = '<div class="card"><h3>Upload Company Report</h3><form id="rep-form"><div class="grid-3">';
      html += '<input class="input" id="r-title" required placeholder="Report title" />';
      html += '<input class="input" id="r-cat" value="Operations" placeholder="Category" />';
      html += '<input class="input" type="file" id="r-file" required /></div>';
      html += '<textarea id="r-sum" rows="2" placeholder="Summary..." style="margin-top:8px;"></textarea>';
      html += '<button class="btn btn-primary btn-sm" type="submit" style="margin-top:8px;">Submit Report</button></form></div>';

      html += '<div class="card"><div class="row-gap" style="margin-bottom:12px;">';
      html += '<input class="input" id="rf-search" placeholder="Search employee name, ID or title..." value="' + C.esc(filters.search) + '" style="max-width:240px;" />';
      html += '<input class="input" id="rf-dept" placeholder="Department..." value="' + C.esc(filters.department) + '" style="max-width:140px;" />';
      html += '<input class="input" id="rf-cat" placeholder="Category..." value="' + C.esc(filters.category) + '" style="max-width:130px;" />';
      html += '<select id="rf-status" style="width:135px;"><option value="">All Status</option><option value="submitted">Submitted</option><option value="reviewed">Reviewed</option><option value="approved">Approved</option><option value="draft">Draft</option></select>';
      html += '<input class="input" type="date" id="rf-date" value="' + C.esc(filters.report_date) + '" style="width:145px;" />';
      html += '<button class="btn btn-secondary btn-sm" id="rf-go">Filter</button></div>';

      html += '<div class="table-wrap"><table><thead><tr><th>Employee</th><th>Report Title</th><th>Category / Dept</th><th>Date</th><th>Status</th><th>Actions</th></tr></thead><tbody>';
      if (!list.length) {
        html += '<tr><td colspan="6" style="color:var(--text-muted);">No reports found.</td></tr>';
      } else {
        list.forEach(function (r) {
          html += '<tr><td><strong>' + C.esc(r.uploaded_by) + '</strong><br/><span style="font-size:11px;color:var(--accent);">' + C.esc(r.employee_id || "—") + '</span></td><td><strong>' + C.esc(r.title) + '</strong></td><td>' + C.esc(r.category) + '<br/><span style="font-size:11px;color:var(--text-muted);">' + C.esc(r.department_name || "—") + '</span></td><td>' + C.esc(r.report_date || (r.created_at || "").slice(0, 10)) + '</td><td><span class="pill pill-accent">' + C.esc(r.status) + '</span></td><td><div class="row-gap"><button class="btn btn-secondary btn-sm" data-rview="' + r.id + '">Details</button>' + (r.file_id ? '<button class="btn btn-secondary btn-sm" data-dl="' + r.file_id + '" data-fn="' + C.esc(r.file_name || "report") + '">Download</button>' : '') + '</div></td></tr>';
        });
      }
      html += '</tbody></table></div></div>';
      root.innerHTML = html;
      document.getElementById("rf-status").value = filters.status || "";
      bindFileActions(root, []);

      document.getElementById("rf-go").addEventListener("click", function () {
        renderReports(root, {
          search: document.getElementById("rf-search").value,
          department: document.getElementById("rf-dept").value,
          category: document.getElementById("rf-cat").value,
          status: document.getElementById("rf-status").value,
          report_date: document.getElementById("rf-date").value,
        });
      });

      root.querySelectorAll("[data-rview]").forEach(function (b) {
        b.addEventListener("click", function () {
          const r = list.find(function (x) { return x.id === Number(b.getAttribute("data-rview")); });
          if (!r) return;
          const bd = document.createElement("div");
          bd.className = "modal-backdrop";
          bd.innerHTML =
            '<div class="modal-box">' +
              '<h3>Report Details</h3>' +
              '<div style="font-size:13px;line-height:1.7;margin-bottom:12px;">' +
                '<div><strong>Employee:</strong> ' + C.esc(r.uploaded_by) + ' (' + C.esc(r.employee_id || "—") + ')</div>' +
                '<div><strong>Department:</strong> ' + C.esc(r.department_name || "—") + '</div>' +
                '<div><strong>Title:</strong> ' + C.esc(r.title) + '</div>' +
                '<div><strong>Category:</strong> ' + C.esc(r.category) + '</div>' +
                '<div><strong>Summary:</strong> ' + C.esc(r.summary || "—") + '</div>' +
                '<div><strong>Admin Remarks:</strong> ' + C.esc(r.admin_remarks || "None yet") + '</div>' +
              '</div>' +
              (isAdmin
                ? '<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;">' +
                    '<select id="rm-st"><option value="submitted">Submitted</option><option value="reviewed">Reviewed</option><option value="approved">Approved</option><option value="draft">Draft</option></select>' +
                    '<textarea id="rm-rem" rows="2" placeholder="Administrator remarks...">' + C.esc(r.admin_remarks || "") + '</textarea>' +
                    '<button class="btn btn-primary btn-sm" id="rm-save">Save Review</button></div>'
                : '') +
              '<div class="row-gap" style="justify-content:flex-end;">' +
                (r.file_id ? '<button class="btn btn-secondary btn-sm" id="rm-dl">Download File</button>' : '') +
                '<button class="btn btn-secondary btn-sm" id="rm-close">Close</button>' +
              '</div>' +
            '</div>';
          document.body.appendChild(bd);
          document.getElementById("rm-close").addEventListener("click", function () { bd.remove(); });
          if (r.file_id) document.getElementById("rm-dl").addEventListener("click", function () { C.downloadWithAuth(r.file_id, r.file_name || "report"); });
          if (isAdmin) {
            document.getElementById("rm-st").value = r.status;
            document.getElementById("rm-save").addEventListener("click", async function () {
              await C.api("/api/reports/" + r.id, {
                method: "PUT",
                body: JSON.stringify({ status: document.getElementById("rm-st").value, admin_remarks: document.getElementById("rm-rem").value }),
              });
              bd.remove();
              window.showBanner("Report review saved.", "ok");
              renderReports(root, filters);
            });
          }
        });
      });

      document.getElementById("rep-form").addEventListener("submit", async function (e) {
        e.preventDefault();
        const form = new FormData();
        form.append("title", document.getElementById("r-title").value);
        form.append("category", document.getElementById("r-cat").value);
        form.append("summary", document.getElementById("r-sum").value);
        form.append("file", document.getElementById("r-file").files[0]);
        try {
          await C.api("/api/reports", { method: "POST", body: form });
          window.showBanner("Report submitted", "ok");
          renderReports(root, filters);
        } catch (err) { window.showBanner(err.message, "err"); }
      });
    } catch (err) { root.innerHTML = '<div class="alert alert-error">' + C.esc(err.message) + '</div>'; }
  }

  async function renderProducts(root) {
    try {
      const list = await C.api("/api/products");
      let html = '<div class="card"><h3>Add Product Record</h3><form id="prod-form"><div class="grid-3">';
      html += '<input class="input" id="p-sku" required placeholder="SKU (e.g. CLN-01)" />';
      html += '<input class="input" id="p-name" required placeholder="Product name" />';
      html += '<input class="input" id="p-cat" placeholder="Category" value="Hardware" />';
      html += '<input class="input" type="number" step="0.01" id="p-price" required placeholder="Unit Price" />';
      html += '<input class="input" type="number" step="0.01" id="p-cost" required placeholder="Unit Cost" />';
      html += '<input class="input" type="number" id="p-units" required placeholder="Units Sold" />';
      html += '</div><button class="btn btn-primary btn-sm" type="submit" style="margin-top:10px;">Save Product</button></form></div>';

      html += '<div class="card"><h3>Product Performance</h3><div class="table-wrap"><table><thead><tr><th>SKU</th><th>Name</th><th>Units</th><th>Revenue</th><th>Margin</th><th>Actions</th></tr></thead><tbody>';
      list.forEach(function (p) {
        html += '<tr><td>' + C.esc(p.sku) + '</td><td>' + C.esc(p.name) + '</td><td>' + p.units_sold + '</td><td>₹' + p.revenue.toLocaleString() + '</td><td>' + p.margin + '%</td><td><div class="row-gap"><button class="btn btn-secondary btn-sm" data-pedit="' + p.id + '">Edit</button><button class="btn btn-danger" data-pdel="' + p.id + '">Delete</button></div></td></tr>';
      });
      html += '</tbody></table></div></div>';
      root.innerHTML = html;

      document.getElementById("prod-form").addEventListener("submit", async function (e) {
        e.preventDefault();
        try {
          await C.api("/api/products", {
            method: "POST",
            body: JSON.stringify({
              sku: document.getElementById("p-sku").value,
              name: document.getElementById("p-name").value,
              category: document.getElementById("p-cat").value,
              unit_price: Number(document.getElementById("p-price").value),
              unit_cost: Number(document.getElementById("p-cost").value),
              units_sold: Number(document.getElementById("p-units").value),
            }),
          });
          window.showBanner("Product saved", "ok");
          renderProducts(root);
        } catch (err) { window.showBanner(err.message, "err"); }
      });

      root.querySelectorAll("[data-pedit]").forEach(function (b) {
        b.addEventListener("click", async function () {
          const id = Number(b.getAttribute("data-pedit"));
          const p = list.find(function (x) { return x.id === id; });
          if (!p) return;
          const nn = prompt("Edit product name:", p.name);
          if (nn === null) return;
          const nu = prompt("Edit units sold:", String(p.units_sold));
          if (nu === null) return;
          await C.api("/api/products/" + id, {
            method: "PUT",
            body: JSON.stringify({
              sku: p.sku, name: nn, category: p.category,
              unit_price: p.unit_price, unit_cost: p.unit_cost,
              units_sold: Number(nu), quality_score: p.quality_score, period: p.period,
            }),
          });
          window.showBanner("Product updated.", "ok");
          renderProducts(root);
        });
      });

      root.querySelectorAll("[data-pdel]").forEach(function (b) {
        b.addEventListener("click", async function () {
          await C.api("/api/products/" + b.getAttribute("data-pdel"), { method: "DELETE" });
          renderProducts(root);
        });
      });
    } catch (err) { root.innerHTML = '<div class="alert alert-error">' + C.esc(err.message) + '</div>'; }
  }

  async function renderDatasets(root, selectedId) {
    try {
      const list = await C.api("/api/datasets");
      const active = (selectedId && list.find(function (d) { return d.id === selectedId; })) || list[0] || null;
      const an = (active && active.analysis && active.analysis.columns) ? active.analysis : null;

      let html = '<div class="card"><h3>Upload Dataset for Automatic Analysis &amp; Charts (CSV, XLS, XLSX)</h3><form id="ds-form" class="row-gap">';
      html += '<input class="input" id="ds-name" required placeholder="Dataset name" style="max-width:260px;" />';
      html += '<input class="input" type="file" id="ds-file" accept=".csv,.xls,.xlsx" required style="flex:1;" />';
      html += '<button class="btn btn-primary btn-sm" type="submit">Analyze &amp; Visualize</button></form></div>';

      if (active && an) {
        html += '<div class="grid-4">';
        html += '<div class="card" style="margin:0;"><div class="stat-label">Records</div><div class="stat-val">' + an.total_rows + '</div></div>';
        html += '<div class="card" style="margin:0;"><div class="stat-label">Columns</div><div class="stat-val">' + an.total_columns + '</div></div>';
        html += '<div class="card" style="margin:0;"><div class="stat-label">Numeric Cols</div><div class="stat-val">' + an.numeric_columns.length + '</div></div>';
        html += '<div class="card" style="margin:0;"><div class="stat-label">Missing Values</div><div class="stat-val">' + Object.values(an.missing_values || {}).reduce(function (a, b) { return a + b; }, 0) + '</div></div>';
        html += '</div>';

        const colOpts = an.columns.map(function (c) { return '<option value="' + C.esc(c) + '">' + C.esc(c) + '</option>'; }).join("");
        const yOpts = '<option value="">(Row Count)</option>' + an.numeric_columns.map(function (c) { return '<option value="' + C.esc(c) + '">' + C.esc(c) + '</option>'; }).join("");
        const chartTypes = (an.recommended_charts && an.recommended_charts.length ? an.recommended_charts : ["bar", "line", "area", "pie", "histogram", "scatter"]);

        html += '<div class="card" style="margin-top:16px;"><div class="row-gap" style="justify-content:space-between;margin-bottom:10px;">';
        html += '<h3>Interactive Chart — ' + C.esc(active.dataset_name) + '</h3>';
        html += '<div class="row-gap"><button class="btn btn-secondary btn-sm" id="btn-dl-png">Download PNG</button><button class="btn btn-secondary btn-sm" id="btn-dl-json">Export Summary JSON</button></div></div>';
        html += '<div class="grid-3" style="margin-bottom:10px;">';
        html += '<div><label class="field-label">Chart Type</label><select id="ch-type">' + ["bar", "line", "area", "pie", "histogram", "scatter"].map(function (t) { return '<option value="' + t + '"' + (t === chartTypes[0] ? " selected" : "") + '>' + t.toUpperCase() + '</option>'; }).join("") + '</select></div>';
        html += '<div><label class="field-label">X-Axis Column</label><select id="ch-x">' + colOpts + '</select></div>';
        html += '<div><label class="field-label">Y-Axis Column (Numeric)</label><select id="ch-y">' + yOpts + '</select></div></div>';
        html += '<div style="width:100%;overflow:hidden;border-radius:10px;border:1px solid var(--border);"><canvas id="ds-canvas" height="300"></canvas></div></div>';

        if (Object.keys(an.numeric_summary || {}).length) {
          html += '<div class="card"><h3>Numeric Summary</h3><div class="table-wrap"><table><thead><tr><th>Column</th><th>Count</th><th>Min</th><th>Max</th><th>Average</th><th>Missing</th></tr></thead><tbody>';
          Object.keys(an.numeric_summary).forEach(function (k) {
            const s = an.numeric_summary[k];
            html += '<tr><td><strong>' + C.esc(k) + '</strong></td><td>' + s.count + '</td><td>' + s.min + '</td><td>' + s.max + '</td><td>' + s.avg + '</td><td>' + (an.missing_values[k] || 0) + '</td></tr>';
          });
          html += '</tbody></table></div></div>';
        }
      }

      html += '<div class="card"><h3>Dataset Upload History</h3><div class="table-wrap"><table><thead><tr><th>Name</th><th>Type</th><th>Rows</th><th>Status</th><th>Action</th></tr></thead><tbody>';
      list.forEach(function (d) {
        html += '<tr><td><strong>' + C.esc(d.dataset_name) + '</strong></td><td>' + C.esc(d.file_type.toUpperCase()) + '</td><td>' + d.row_count + '</td><td><span class="pill pill-accent">' + C.esc(d.validation_status) + '</span></td><td><button class="btn btn-secondary btn-sm" data-ds-open="' + d.id + '">Visualize</button></td></tr>';
      });
      html += '</tbody></table></div></div>';
      root.innerHTML = html;

      if (active && an) {
        const xSel = document.getElementById("ch-x");
        const ySel = document.getElementById("ch-y");
        const tSel = document.getElementById("ch-type");
        if (an.categorical_columns.length) xSel.value = an.categorical_columns[0];
        if (an.numeric_columns.length) ySel.value = an.numeric_columns[0];
        const redraw = function () {
          window.CallinoidCharts.drawChart(document.getElementById("ds-canvas"), tSel.value, an, xSel.value, ySel.value);
        };
        tSel.addEventListener("change", redraw);
        xSel.addEventListener("change", redraw);
        ySel.addEventListener("change", redraw);
        redraw();

        document.getElementById("btn-dl-png").addEventListener("click", function () {
          const url = document.getElementById("ds-canvas").toDataURL("image/png");
          const a = document.createElement("a");
          a.href = url; a.download = active.dataset_name.replace(/\s+/g, "_") + "_chart.png"; a.click();
        });
        document.getElementById("btn-dl-json").addEventListener("click", function () {
          const blob = new Blob([JSON.stringify(an, null, 2)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url; a.download = active.dataset_name.replace(/\s+/g, "_") + "_summary.json"; a.click();
          URL.revokeObjectURL(url);
        });
      }

      root.querySelectorAll("[data-ds-open]").forEach(function (b) {
        b.addEventListener("click", function () { renderDatasets(root, Number(b.getAttribute("data-ds-open"))); });
      });

      document.getElementById("ds-form").addEventListener("submit", async function (e) {
        e.preventDefault();
        const form = new FormData();
        form.append("dataset_name", document.getElementById("ds-name").value);
        form.append("file", document.getElementById("ds-file").files[0]);
        try {
          const created = await C.api("/api/datasets/upload", { method: "POST", body: form });
          window.showBanner("Dataset analyzed (" + created.row_count + " rows)", "ok");
          renderDatasets(root, created.id);
        } catch (err) { window.showBanner(err.message, "err"); }
      });
    } catch (err) { root.innerHTML = '<div class="alert alert-error">' + C.esc(err.message) + '</div>'; }
  }

  return {
    renderFiles: renderFiles,
    renderReports: renderReports,
    renderProducts: renderProducts,
    renderDatasets: renderDatasets,
  };
})();
