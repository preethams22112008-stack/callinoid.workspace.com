/* Task Management Module (with Full Edit Modal) */
window.CallinoidTasks = (function () {
  const C = window.Callinoid;

  function openEditModal(t, root) {
    const bd = document.createElement("div");
    bd.className = "modal-backdrop";
    bd.innerHTML =
      '<div class="modal-box">' +
        '<h3>Edit Task</h3>' +
        '<form id="te-form" style="display:flex;flex-direction:column;gap:8px;">' +
          '<div><label class="field-label">Title</label><input class="input" id="te-title" required value="' + C.esc(t.title) + '" /></div>' +
          '<div><label class="field-label">Description</label><textarea id="te-desc" rows="2">' + C.esc(t.description || "") + '</textarea></div>' +
          '<div><label class="field-label">Priority</label><select id="te-prio"><option value="low"' + (t.priority === "low" ? " selected" : "") + '>Low</option><option value="medium"' + (t.priority === "medium" ? " selected" : "") + '>Medium</option><option value="high"' + (t.priority === "high" ? " selected" : "") + '>High</option><option value="critical"' + (t.priority === "critical" ? " selected" : "") + '>Critical</option></select></div>' +
          '<div><label class="field-label">Due Date</label><input class="input" type="date" id="te-due" value="' + C.esc(t.due_date || "") + '" /></div>' +
          '<div><label class="field-label">Status</label><select id="te-status"><option value="pending"' + (t.status === "pending" ? " selected" : "") + '>Pending</option><option value="in_progress"' + (t.status === "in_progress" ? " selected" : "") + '>In Progress</option><option value="completed"' + (t.status === "completed" ? " selected" : "") + '>Completed</option></select></div>' +
          '<div class="row-gap" style="justify-content:flex-end;margin-top:8px;">' +
            '<button class="btn btn-secondary btn-sm" type="button" id="te-cancel">Cancel</button>' +
            '<button class="btn btn-primary btn-sm" type="submit">Save Changes</button>' +
          '</div>' +
        '</form>' +
      '</div>';
    document.body.appendChild(bd);
    document.getElementById("te-cancel").addEventListener("click", function () { bd.remove(); });
    document.getElementById("te-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      await C.api("/api/tasks/" + t.id, {
        method: "PUT",
        body: JSON.stringify({
          title: document.getElementById("te-title").value,
          description: document.getElementById("te-desc").value,
          priority: document.getElementById("te-prio").value,
          due_date: document.getElementById("te-due").value,
          status: document.getElementById("te-status").value,
        }),
      });
      bd.remove();
      window.showBanner("Task updated.", "ok");
      render(root);
    });
  }

  async function render(root) {
    try {
      const [tasks, empsRes] = await Promise.all([
        C.api("/api/tasks"),
        C.api("/api/employees?page=1&page_size=100"),
      ]);
      const opts = empsRes.items.map(function (u) {
        return '<option value="' + u.id + '">' + C.esc(u.full_name) + ' (' + C.esc(u.employee_id) + ')</option>';
      }).join("");

      let html = '<div class="card"><h3>Create &amp; Assign Task</h3><form id="task-form"><div class="grid-3">';
      html += '<input class="input" id="t-title" required placeholder="Task title" />';
      html += '<select id="t-assign">' + opts + '</select>';
      html += '<select id="t-prio"><option value="low">Low</option><option value="medium" selected>Medium</option><option value="high">High</option><option value="critical">Critical</option></select>';
      html += '<input class="input" type="date" id="t-due" />';
      html += '<input class="input" id="t-desc" placeholder="Description" />';
      html += '<div class="row-gap"><button class="btn btn-primary btn-sm" type="submit">Assign Task</button><label style="font-size:11px;color:var(--text-muted);"><input type="checkbox" id="t-sms" /> Email</label></div>';
      html += '</div></form></div>';

      html += '<div class="card"><h3>Tasks</h3><div class="table-wrap"><table><thead><tr><th>Title</th><th>Assignee</th><th>Priority</th><th>Due</th><th>Status</th><th>Actions</th></tr></thead><tbody>';
      if (!tasks.length) {
        html += '<tr><td colspan="6" style="color:var(--text-muted);">No tasks yet.</td></tr>';
      } else {
        tasks.forEach(function (t) {
          html += '<tr><td><strong>' + C.esc(t.title) + '</strong><br/><span style="font-size:11px;color:var(--text-muted);">' + C.esc(t.description) + '</span></td><td>' + C.esc(t.assigned_to_name) + '</td><td><span class="pill">' + C.esc(t.priority) + '</span></td><td>' + C.esc(t.due_date || "—") + '</td><td><select data-tst="' + t.id + '" style="width:125px;"><option value="pending"' + (t.status === "pending" ? " selected" : "") + '>Pending</option><option value="in_progress"' + (t.status === "in_progress" ? " selected" : "") + '>In Progress</option><option value="completed"' + (t.status === "completed" ? " selected" : "") + '>Completed</option></select></td><td><div class="row-gap"><button class="btn btn-secondary btn-sm" data-tedit="' + t.id + '">Edit</button><button class="btn btn-danger" data-tdel="' + t.id + '">Delete</button></div></td></tr>';
        });
      }
      html += '</tbody></table></div></div>';
      root.innerHTML = html;

      document.getElementById("task-form").addEventListener("submit", async function (e) {
        e.preventDefault();
        try {
          await C.api("/api/tasks", {
            method: "POST",
            body: JSON.stringify({
              title: document.getElementById("t-title").value,
              description: document.getElementById("t-desc").value,
              priority: document.getElementById("t-prio").value,
              due_date: document.getElementById("t-due").value,
              assigned_to_id: Number(document.getElementById("t-assign").value),
              send_sms: document.getElementById("t-sms").checked,
            }),
          });
          window.showBanner("Task assigned", "ok");
          render(root);
        } catch (err) { window.showBanner(err.message, "err"); }
      });

      root.querySelectorAll("[data-tst]").forEach(function (sel) {
        sel.addEventListener("change", async function () {
          await C.api("/api/tasks/" + sel.getAttribute("data-tst"), {
            method: "PUT",
            body: JSON.stringify({ status: sel.value }),
          });
        });
      });

      root.querySelectorAll("[data-tedit]").forEach(function (b) {
        b.addEventListener("click", function () {
          const t = tasks.find(function (x) { return x.id === Number(b.getAttribute("data-tedit")); });
          if (t) openEditModal(t, root);
        });
      });

      root.querySelectorAll("[data-tdel]").forEach(function (b) {
        b.addEventListener("click", async function () {
          if (!confirm("Delete task?")) return;
          await C.api("/api/tasks/" + b.getAttribute("data-tdel"), { method: "DELETE" });
          render(root);
        });
      });
    } catch (err) { root.innerHTML = '<div class="alert alert-error">' + C.esc(err.message) + '</div>'; }
  }

  return { render: render };
})();
