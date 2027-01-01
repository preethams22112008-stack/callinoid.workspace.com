/* Notifications, Announcements (with Edit) & Gmail Email Delivery Logs */
window.CallinoidNotifications = (function () {
  const C = window.Callinoid;

  async function render(root) {
    try {
      const items = await C.api("/api/notifications");
      let html = '<div class="card"><div class="row-gap" style="justify-content:space-between;margin-bottom:12px;"><h3>In-App Notifications</h3><button class="btn btn-secondary btn-sm" id="btn-read-all">Mark All Read</button></div>';
      if (!items.length) {
        html += '<p style="color:var(--text-muted);">No notifications yet.</p>';
      } else {
        items.forEach(function (n) {
          html += '<div style="padding:10px;border:1px solid var(--border);border-radius:8px;margin-bottom:8px;opacity:' + (n.is_read ? '0.7' : '1') + ';">';
          html += '<div class="row-gap" style="justify-content:space-between;"><strong>' + C.esc(n.title) + '</strong><span style="font-size:11px;color:var(--text-muted);">' + C.esc(C.formatTime(n.created_at)) + '</span></div>';
          html += '<div style="font-size:13px;margin-top:4px;">' + C.esc(n.message) + '</div>';
          html += '<div style="font-size:11px;color:var(--text-muted);margin-top:4px;">Category: ' + C.esc(n.category) + ' • Email: ' + C.esc(n.email_status || "in_app") + '</div></div>';
        });
      }
      html += '</div>';
      root.innerHTML = html;
      document.getElementById("btn-read-all").addEventListener("click", async function () {
        await C.api("/api/notifications/mark-all-read", { method: "POST" });
        render(root);
      });
    } catch (err) { root.innerHTML = '<div class="alert alert-error">' + C.esc(err.message) + '</div>'; }
  }

  async function renderSms(root) {
    try {
      const [anns, elogs] = await Promise.all([
        C.api("/api/notifications/announcements"),
        C.api("/api/notifications/email-logs"),
      ]);
      let html = '<div class="card"><h3>Broadcast Company Announcement</h3><form id="ann-form">';
      html += '<input class="input" id="ann-title" required placeholder="Announcement title" style="margin-bottom:8px;" />';
      html += '<textarea id="ann-msg" rows="2" required placeholder="Message body..."></textarea>';
      html += '<div class="row-gap" style="margin-top:8px;"><button class="btn btn-primary btn-sm" type="submit">Send Announcement</button><label style="font-size:12px;color:var(--text-muted);"><input type="checkbox" id="ann-email" /> Also notify via Gmail</label></div></form></div>';

      html += '<div class="card"><h3>Recent Announcements (Editable)</h3>';
      if (!anns.length) {
        html += '<p style="color:var(--text-muted);font-size:13px;">No announcements yet.</p>';
      } else {
        anns.forEach(function (a) {
          html += '<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:8px;">';
          html += '<div class="row-gap" style="justify-content:space-between;"><strong>' + C.esc(a.title) + '</strong><button class="btn btn-secondary btn-sm" data-edit-ann="' + a.id + '">Edit</button></div>';
          html += '<div style="font-size:13px;margin-top:4px;">' + C.esc(a.message) + '</div></div>';
        });
      }
      html += '</div>';

      html += '<div class="card"><h3>Email Delivery Logs (Gmail)</h3><div class="table-wrap"><table><thead><tr><th>Recipient Email</th><th>Event</th><th>Subject</th><th>Status</th><th>Details</th><th>Time</th></tr></thead><tbody>';
      if (!elogs.length) {
        html += '<tr><td colspan="6" style="color:var(--text-muted);">No email logs recorded yet.</td></tr>';
      } else {
        elogs.forEach(function (em) {
          const pill = em.status === "sent" ? "pill-ok" : (em.status === "failed" ? "pill-err" : "");
          html += '<tr><td>' + C.esc(em.recipient_email) + '</td><td>' + C.esc(em.event_type) + '</td><td>' + C.esc(em.subject) + '</td><td><span class="pill ' + pill + '">' + C.esc(em.status) + '</span></td><td style="font-size:11px;max-width:200px;">' + C.esc(em.error_message || "—") + '</td><td style="font-size:11px;">' + C.esc(C.formatTime(em.created_at)) + '</td></tr>';
        });
      }
      html += '</tbody></table></div></div>';
      root.innerHTML = html;

      document.getElementById("ann-form").addEventListener("submit", async function (e) {
        e.preventDefault();
        try {
          const r = await C.api("/api/notifications/announcements", {
            method: "POST",
            body: JSON.stringify({
              title: document.getElementById("ann-title").value,
              message: document.getElementById("ann-msg").value,
              send_sms: document.getElementById("ann-email").checked,
            }),
          });
          window.showBanner("Sent to " + r.recipients + " user(s) (" + (r.email_fallback_sent || 0) + " emails sent)", "ok");
          renderSms(root);
        } catch (err) { window.showBanner(err.message, "err"); }
      });

      root.querySelectorAll("[data-edit-ann]").forEach(function (b) {
        b.addEventListener("click", function () {
          const id = Number(b.getAttribute("data-edit-ann"));
          const a = anns.find(function (x) { return x.id === id; });
          if (!a) return;
          const nt = prompt("Edit announcement title:", a.title);
          if (nt === null) return;
          const nm = prompt("Edit announcement message:", a.message);
          if (nm === null) return;
          C.api("/api/notifications/announcements/" + id, {
            method: "PUT",
            body: JSON.stringify({ title: nt, message: nm }),
          }).then(function () { window.showBanner("Announcement updated.", "ok"); renderSms(root); });
        });
      });
    } catch (err) { root.innerHTML = '<div class="alert alert-error">' + C.esc(err.message) + '</div>'; }
  }

  return { render: render, renderSms: renderSms };
})();
