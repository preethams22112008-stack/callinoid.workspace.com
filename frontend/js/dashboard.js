/* Overview Analytics & Admin Server Monitor */
window.CallinoidDashboard = (function () {
  const C = window.Callinoid;

  async function render(root) {
    try {
      const d = await C.api("/api/dashboard/summary");
      const isAdmin = C.currentUser && C.currentUser.role === "admin";
      let html = '<div class="grid-4">';
      if (isAdmin) {
        html += stat("Total Employees", d.total_employees, (d.active_employees || 0) + " active");
      } else {
        html += stat("Company Reports", d.total_reports, "Submitted reports");
      }
      html += stat("Files Stored", d.total_files, C.formatBytes(d.total_storage_bytes));
      html += stat("Tasks Completed", d.tasks_completed + " / " + d.tasks_total, d.tasks_pending + " pending • " + d.tasks_in_progress + " active");
      html += stat("Product Revenue", "₹" + Number(d.total_revenue || 0).toLocaleString(), isAdmin ? "See Accounts for money flow" : (d.unread_notifications + " unread alerts"));
      html += '</div>';

      const pctDone = d.tasks_total ? Math.round((d.tasks_completed / d.tasks_total) * 100) : 0;
      const pctProg = d.tasks_total ? Math.round((d.tasks_in_progress / d.tasks_total) * 100) : 0;
      const pctPend = d.tasks_total ? Math.round((d.tasks_pending / d.tasks_total) * 100) : 0;

      html += '<div class="grid-2">';
      html += '<div class="card"><h3>Task Distribution</h3>';
      html += bar("Completed", pctDone, d.tasks_completed);
      html += bar("In Progress", pctProg, d.tasks_in_progress);
      html += bar("Pending", pctPend, d.tasks_pending);
      html += '</div>';

      html += '<div class="card"><h3>Quick Actions</h3><div class="row-gap">';
      html += '<button class="btn btn-primary btn-sm" onclick="CallinoidOpenTab(\'chat\')">Team Chat</button>';
      html += '<button class="btn btn-secondary btn-sm" onclick="CallinoidOpenTab(\'files\')">Upload Files</button>';
      html += '<button class="btn btn-secondary btn-sm" onclick="CallinoidOpenTab(\'tasks\')">Manage Tasks</button>';
      html += '<button class="btn btn-secondary btn-sm" onclick="CallinoidOpenTab(\'settings\')">Theme Studio</button>';
      if (isAdmin) {
        html += '<button class="btn btn-secondary btn-sm" onclick="CallinoidOpenTab(\'employees\')">Add Employee</button>';
        html += '<button class="btn btn-secondary btn-sm" onclick="CallinoidOpenTab(\'server\')">Server Status</button>';
      }
      html += '</div></div></div>';

      if (isAdmin && d.recent_activity && d.recent_activity.length) {
        html += '<div class="card"><h3>Recent Activity Log</h3><div class="table-wrap"><table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Details</th></tr></thead><tbody>';
        d.recent_activity.forEach(function (a) {
          html += '<tr><td>' + C.esc(C.formatTime(a.created_at)) + '</td><td>' + C.esc(a.actor) + '</td><td><span class="pill pill-accent">' + C.esc(a.action) + '</span></td><td>' + C.esc(a.details) + '</td></tr>';
        });
        html += '</tbody></table></div></div>';
      }
      root.innerHTML = html;
    } catch (err) {
      root.innerHTML = '<div class="alert alert-error">' + C.esc(err.message) + '</div>';
    }
  }

  async function renderServer(root) {
    try {
      const s = await C.api("/api/server/status");
      const hrs = Math.floor(s.uptime_seconds / 3600);
      const mins = Math.floor((s.uptime_seconds % 3600) / 60);
      let html = '<div class="grid-4">';
      html += stat("Server Status", s.status.toUpperCase(), "Uptime: " + hrs + "h " + mins + "m");
      html += stat("CPU Usage", s.cpu_percent + "%", "Single-worker mode");
      html += stat("RAM Usage", s.ram_percent + "%", s.ram_used_mb + " / " + s.ram_total_mb + " MB");
      html += stat("Disk Free", s.disk_free_gb + " GB", "of " + s.disk_total_gb + " GB total");
      html += '</div>';

      html += '<div class="card"><h3>Storage & Gateway Details</h3>';
      html += '<div class="grid-3">';
      html += '<div><div class="stat-label">SQLite Database Size</div><div style="font-size:18px;font-weight:700;margin-top:4px;">' + s.database_size_kb + ' KB</div></div>';
      html += '<div><div class="stat-label">Uploaded Files</div><div style="font-size:18px;font-weight:700;margin-top:4px;">' + s.total_uploaded_files + '</div></div>';
      html += '<div><div class="stat-label">SMS Provider</div><div style="font-size:18px;font-weight:700;margin-top:4px;text-transform:uppercase;">' + C.esc(s.sms_provider) + '</div></div>';
      html += '</div>';
      html += '<button class="btn btn-secondary btn-sm" style="margin-top:14px;" id="btn-refresh-srv">Refresh Snapshot</button>';
      html += '</div>';
      root.innerHTML = html;
      document.getElementById("btn-refresh-srv").addEventListener("click", function () { renderServer(root); });
    } catch (err) {
      root.innerHTML = '<div class="alert alert-error">' + C.esc(err.message) + '</div>';
    }
  }

  function stat(label, val, sub) {
    return '<div class="card" style="margin-bottom:0;"><div class="stat-label">' + C.esc(label) + '</div><div class="stat-val">' + C.esc(val) + '</div><div class="stat-sub">' + C.esc(sub) + '</div></div>';
  }

  function bar(label, pct, count) {
    return '<div class="bar-row"><span style="width:85px;">' + C.esc(label) + '</span><div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div><span style="width:45px;text-align:right;">' + count + '</span></div>';
  }

  return { render: render, renderServer: renderServer };
})();
