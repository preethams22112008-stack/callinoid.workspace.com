/* ACCOUNTS — Company Money Flow Ledger (Income, Expenses, Balance & Charts) */
window.CallinoidAccounts = (function () {
  const C = window.Callinoid;
  let state = { txType: "", search: "" };

  function drawLedgerChart(canvas, byCat) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const W = canvas.width = canvas.parentElement.clientWidth || 640;
    const H = canvas.height = 240;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "rgba(8, 12, 20, 0.8)";
    ctx.fillRect(0, 0, W, H);

    if (!byCat || !byCat.length) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "13px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Add income or expense entries to visualize cash flow.", W / 2, H / 2);
      return;
    }

    const pad = { l: 64, r: 20, t: 24, b: 42 };
    const cw = W - pad.l - pad.r;
    const ch = H - pad.t - pad.b;
    const maxV = Math.max.apply(null, byCat.map(function (c) { return Math.max(c.income, c.expense); }).concat([1]));

    ctx.strokeStyle = "rgba(148,163,184,0.35)";
    ctx.beginPath();
    ctx.moveTo(pad.l, pad.t);
    ctx.lineTo(pad.l, pad.t + ch);
    ctx.lineTo(pad.l + cw, pad.t + ch);
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "10px Segoe UI, sans-serif";
    ctx.textAlign = "right";
    for (let i = 0; i <= 3; i++) {
      const val = (maxV * i) / 3;
      const py = pad.t + ch - (ch * i) / 3;
      ctx.fillText("₹" + Math.round(val).toLocaleString(), pad.l - 6, py + 3);
    }

    const step = cw / byCat.length;
    const bw = Math.max(8, Math.min(28, step * 0.34));
    ctx.textAlign = "center";
    byCat.slice(0, 10).forEach(function (c, i) {
      const cx = pad.l + step * i + step / 2;
      const ih = (c.income / maxV) * ch;
      const eh = (c.expense / maxV) * ch;
      ctx.fillStyle = "#22c55e";
      ctx.fillRect(cx - bw - 2, pad.t + ch - ih, bw, ih);
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(cx + 2, pad.t + ch - eh, bw, eh);
      ctx.fillStyle = "#cbd5e1";
      ctx.fillText(String(c.category).slice(0, 11), cx, pad.t + ch + 18);
    });
  }

  function openEditModal(tx, root) {
    const bd = document.createElement("div");
    bd.className = "modal-backdrop";
    bd.innerHTML =
      '<div class="modal-box">' +
        '<h3>Edit Transaction #' + tx.id + '</h3>' +
        '<form id="tx-ed-form" style="display:flex;flex-direction:column;gap:8px;">' +
          '<div class="grid-2">' +
            '<div><label class="field-label">Date</label><input class="input" type="date" id="te-date" required value="' + C.esc(tx.tx_date) + '" /></div>' +
            '<div><label class="field-label">Type</label><select id="te-type"><option value="income"' + (tx.tx_type === "income" ? " selected" : "") + '>Income (+)</option><option value="expense"' + (tx.tx_type === "expense" ? " selected" : "") + '>Expense (-)</option></select></div>' +
          '</div>' +
          '<div class="grid-2">' +
            '<div><label class="field-label">Category</label><input class="input" id="te-cat" required value="' + C.esc(tx.category) + '" /></div>' +
            '<div><label class="field-label">Amount (₹)</label><input class="input" type="number" step="0.01" min="0.01" id="te-amt" required value="' + tx.amount + '" /></div>' +
          '</div>' +
          '<div class="grid-2">' +
            '<div><label class="field-label">Payment Method</label><select id="te-meth"><option value="bank"' + (tx.payment_method === "bank" ? " selected" : "") + '>Bank Transfer</option><option value="upi"' + (tx.payment_method === "upi" ? " selected" : "") + '>UPI</option><option value="cash"' + (tx.payment_method === "cash" ? " selected" : "") + '>Cash</option><option value="card"' + (tx.payment_method === "card" ? " selected" : "") + '>Card</option></select></div>' +
            '<div><label class="field-label">Reference No</label><input class="input" id="te-ref" value="' + C.esc(tx.reference_no || "") + '" /></div>' +
          '</div>' +
          '<div><label class="field-label">Description</label><textarea id="te-desc" rows="2">' + C.esc(tx.description || "") + '</textarea></div>' +
          '<div class="row-gap" style="justify-content:flex-end;margin-top:6px;">' +
            '<button class="btn btn-secondary btn-sm" type="button" id="te-cancel">Cancel</button>' +
            '<button class="btn btn-primary btn-sm" type="submit">Save Changes</button>' +
          '</div>' +
        '</form>' +
      '</div>';
    document.body.appendChild(bd);
    document.getElementById("te-cancel").addEventListener("click", function () { bd.remove(); });
    document.getElementById("tx-ed-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      try {
        await C.api("/api/accounting/transactions/" + tx.id, {
          method: "PUT",
          body: JSON.stringify({
            tx_date: document.getElementById("te-date").value,
            tx_type: document.getElementById("te-type").value,
            category: document.getElementById("te-cat").value,
            amount: Number(document.getElementById("te-amt").value),
            payment_method: document.getElementById("te-meth").value,
            reference_no: document.getElementById("te-ref").value,
            description: document.getElementById("te-desc").value,
          }),
        });
        bd.remove();
        window.showBanner("Transaction updated.", "ok");
        render(root);
      } catch (err) { window.showBanner(err.message, "err"); }
    });
  }

  async function render(root) {
    try {
      const qs = new URLSearchParams();
      if (state.txType) qs.set("tx_type", state.txType);
      if (state.search) qs.set("search", state.search);
      const [summary, list] = await Promise.all([
        C.api("/api/accounting/summary"),
        C.api("/api/accounting/transactions?" + qs.toString()),
      ]);
      const today = new Date().toISOString().slice(0, 10);

      let html = '<div class="grid-4">';
      html += '<div class="card" style="margin:0;"><div class="stat-label">Total Income</div><div class="stat-val" style="color:#4ade80;">₹' + summary.total_income.toLocaleString() + '</div></div>';
      html += '<div class="card" style="margin:0;"><div class="stat-label">Total Expense</div><div class="stat-val" style="color:#f87171;">₹' + summary.total_expense.toLocaleString() + '</div></div>';
      html += '<div class="card" style="margin:0;"><div class="stat-label">Net Balance</div><div class="stat-val">₹' + summary.net_balance.toLocaleString() + '</div></div>';
      html += '<div class="card" style="margin:0;"><div class="stat-label">Transactions</div><div class="stat-val">' + summary.transaction_count + '</div></div>';
      html += '</div>';

      html += '<div class="card" style="margin-top:16px;"><h3>Record Money Flow Entry</h3><form id="tx-add-form">';
      html += '<div class="grid-3">';
      html += '<div><label class="field-label">Date</label><input class="input" type="date" id="tx-date" required value="' + today + '" /></div>';
      html += '<div><label class="field-label">Type</label><select id="tx-type"><option value="income">Income (+)</option><option value="expense">Expense (-)</option></select></div>';
      html += '<div><label class="field-label">Category</label><input class="input" id="tx-cat" required placeholder="e.g. Client Payment, Rent, Salary" /></div>';
      html += '<div><label class="field-label">Amount (₹)</label><input class="input" type="number" step="0.01" min="0.01" id="tx-amt" required placeholder="0.00" /></div>';
      html += '<div><label class="field-label">Payment Method</label><select id="tx-meth"><option value="bank">Bank Transfer</option><option value="upi">UPI</option><option value="cash">Cash</option><option value="card">Card</option></select></div>';
      html += '<div><label class="field-label">Reference No</label><input class="input" id="tx-ref" placeholder="Invoice / UTR / Receipt" /></div>';
      html += '</div>';
      html += '<div class="row-gap" style="margin-top:10px;"><input class="input" id="tx-desc" placeholder="Notes / description..." style="flex:1;" /><button class="btn btn-primary btn-sm" type="submit">Add Entry</button></div>';
      html += '</form></div>';

      html += '<div class="card"><h3>Income vs Expense by Category <span style="font-size:11px;color:var(--text-muted);font-weight:400;">(Green = Income, Red = Expense)</span></h3>';
      html += '<div style="width:100%;overflow:hidden;border-radius:10px;border:1px solid var(--border);"><canvas id="acc-canvas" height="240"></canvas></div></div>';

      html += '<div class="card"><div class="row-gap" style="justify-content:space-between;margin-bottom:12px;">';
      html += '<div class="row-gap"><input class="input" id="tx-search" placeholder="Search category, notes, ref..." value="' + C.esc(state.search) + '" style="width:220px;" />';
      html += '<select id="tx-ftype" style="width:135px;"><option value="">All Types</option><option value="income"' + (state.txType === "income" ? " selected" : "") + '>Income</option><option value="expense"' + (state.txType === "expense" ? " selected" : "") + '>Expense</option></select>';
      html += '<button class="btn btn-secondary btn-sm" id="tx-filter-btn">Filter</button></div>';
      html += '<button class="btn btn-secondary btn-sm" id="tx-export-csv">Export CSV</button></div>';

      html += '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Category</th><th>Description</th><th>Method / Ref</th><th>Amount</th><th>Actions</th></tr></thead><tbody>';
      if (!list.length) {
        html += '<tr><td colspan="7" style="color:var(--text-muted);">No money flow entries recorded yet.</td></tr>';
      } else {
        list.forEach(function (t) {
          const isInc = t.tx_type === "income";
          html += '<tr><td>' + C.esc(t.tx_date) + '</td><td><span class="pill ' + (isInc ? "pill-ok" : "pill-err") + '">' + C.esc(t.tx_type.toUpperCase()) + '</span></td><td><strong>' + C.esc(t.category) + '</strong></td><td>' + C.esc(t.description || "—") + '</td><td>' + C.esc(t.payment_method.toUpperCase()) + (t.reference_no ? '<br/><span style="font-size:11px;color:var(--text-muted);">' + C.esc(t.reference_no) + '</span>' : '') + '</td><td style="font-weight:700;color:' + (isInc ? "#4ade80" : "#f87171") + ';">' + (isInc ? "+" : "-") + '₹' + t.amount.toLocaleString() + '</td><td><div class="row-gap"><button class="btn btn-secondary btn-sm" data-tx-edit="' + t.id + '">Edit</button><button class="btn btn-danger" data-tx-del="' + t.id + '">Delete</button></div></td></tr>';
        });
      }
      html += '</tbody></table></div></div>';

      root.innerHTML = html;
      drawLedgerChart(document.getElementById("acc-canvas"), summary.by_category);

      document.getElementById("tx-add-form").addEventListener("submit", async function (e) {
        e.preventDefault();
        try {
          await C.api("/api/accounting/transactions", {
            method: "POST",
            body: JSON.stringify({
              tx_date: document.getElementById("tx-date").value,
              tx_type: document.getElementById("tx-type").value,
              category: document.getElementById("tx-cat").value,
              amount: Number(document.getElementById("tx-amt").value),
              payment_method: document.getElementById("tx-meth").value,
              reference_no: document.getElementById("tx-ref").value,
              description: document.getElementById("tx-desc").value,
            }),
          });
          window.showBanner("Transaction recorded.", "ok");
          render(root);
        } catch (err) { window.showBanner(err.message, "err"); }
      });

      document.getElementById("tx-filter-btn").addEventListener("click", function () {
        state.search = document.getElementById("tx-search").value;
        state.txType = document.getElementById("tx-ftype").value;
        render(root);
      });

      document.getElementById("tx-export-csv").addEventListener("click", async function () {
        const resp = await fetch(C.apiUrl("/api/accounting/export/csv"), { headers: { Authorization: "Bearer " + C.getToken() } });
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = "callinoid_money_flow.csv"; a.click();
        URL.revokeObjectURL(url);
      });

      root.querySelectorAll("[data-tx-edit]").forEach(function (b) {
        b.addEventListener("click", function () {
          const tx = list.find(function (x) { return x.id === Number(b.getAttribute("data-tx-edit")); });
          if (tx) openEditModal(tx, root);
        });
      });

      root.querySelectorAll("[data-tx-del]").forEach(function (b) {
        b.addEventListener("click", async function () {
          if (!confirm("Delete this transaction?")) return;
          try {
            await C.api("/api/accounting/transactions/" + b.getAttribute("data-tx-del"), { method: "DELETE" });
            render(root);
          } catch (err) { window.showBanner(err.message, "err"); }
        });
      });
    } catch (err) {
      root.innerHTML = '<div class="alert alert-error">' + C.esc(err.message) + '</div>';
    }
  }

  return { render: render };
})();
