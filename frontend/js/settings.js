/* Theme Studio, Wallpapers, Low Performance Mode, Account Profile, Password & SMS Preferences */
window.CallinoidSettings = (function () {
  const C = window.Callinoid;

  const BUILTINS = [
    { label: "Gotham Architectural", url: "assets/wallpapers/gotham.svg" },
    { label: "Liquid Glass Mist", url: "assets/wallpapers/liquid.svg" },
    { label: "Cyberpunk Grid", url: "assets/wallpapers/cyber.svg" },
    { label: "Solid Color Only", url: "" },
  ];

  async function savePrefs(patch) {
    const updated = await C.api("/api/auth/preferences", {
      method: "PUT",
      body: JSON.stringify(patch),
    });
    C.currentUser.preferences = updated;
    C.applyPreferences(updated);
    window.showBanner("Preferences saved.", "ok");
    return updated;
  }

  function render(root) {
    const u = C.currentUser || {};
    const p = u.preferences || {};
    const themes = [
      { id: "batman", title: "Batman Dark Knight", desc: "Deep black, charcoal, metallic grey & subtle gold accents" },
      { id: "liquid_glass", title: "Apple Liquid Glass", desc: "Frosted translucent glass, soft blur & silver-blue glow" },
      { id: "cyberpunk", title: "Cyberpunk", desc: "Black, neon purple, electric blue & magenta" },
      { id: "minimal", title: "Minimal Professional", desc: "Crisp monochrome black, white & neutral grey" },
    ];

    let html = '<div class="grid-2">';
    html += '<div class="card"><h3>Edit My Profile</h3><form id="prof-form" style="display:flex;flex-direction:column;gap:8px;">';
    html += '<div><label class="field-label">Full Name</label><input class="input" id="pf-name" required value="' + C.esc(u.full_name || "") + '" /></div>';
    html += '<div><label class="field-label">Personal Email (Alerts)</label><input class="input" type="email" id="pf-pemail" value="' + C.esc(u.personal_email || "") + '" placeholder="you@gmail.com" /></div>';
    html += '<div><label class="field-label">Mobile Number</label><input class="input" id="pf-mobile" value="' + C.esc(u.mobile_number || "") + '" placeholder="+919876543210" /></div>';
    html += '<button class="btn btn-primary btn-sm" type="submit">Save Profile</button></form></div>';

    html += '<div class="card"><h3>Change Password</h3><form id="pw-form" style="display:flex;flex-direction:column;gap:8px;">';
    html += '<input class="input" type="password" id="pw-cur" required placeholder="Current password" />';
    html += '<input class="input" type="password" id="pw-new" required minlength="8" placeholder="New password (min 8 chars)" />';
    html += '<input class="input" type="password" id="pw-conf" required minlength="8" placeholder="Confirm new password" />';
    html += '<button class="btn btn-secondary btn-sm" type="submit">Update Password</button></form></div></div>';

    html += '<div class="card"><h3>Email Notification Preferences</h3><div class="grid-2">';
    html += '<label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" id="sms-dm"' + (p.sms_dm !== false ? " checked" : "") + ' /> Direct Message email alerts</label>';
    html += '<label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" id="sms-group"' + (p.sms_group !== false ? " checked" : "") + ' /> Important Group Chat email alerts</label>';
    html += '<label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" id="sms-ann"' + (p.sms_announcement !== false ? " checked" : "") + ' /> Company Announcement emails</label>';
    html += '<label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" id="sms-task"' + (p.sms_task !== false ? " checked" : "") + ' /> Task Assignment emails</label>';
    html += '</div><button class="btn btn-primary btn-sm" id="btn-save-sms" style="margin-top:12px;">Save Notification Settings</button></div>';

    html += '<div class="card"><h3>Theme Studio</h3><div class="grid-2">';
    themes.forEach(function (t) {
      const act = p.theme === t.id;
      html += '<button class="card" style="text-align:left;cursor:pointer;margin-bottom:0;border-color:' + (act ? 'var(--accent)' : 'var(--border)') + ';" data-theme-pick="' + t.id + '">';
      html += '<div style="font-weight:700;color:' + (act ? 'var(--accent)' : 'var(--text-main)') + ';">' + t.title + (act ? ' (Active)' : '') + '</div>';
      html += '<div style="font-size:12px;color:var(--text-muted);margin-top:4px;">' + t.desc + '</div></button>';
    });
    html += '</div></div>';

    html += '<div class="card"><h3>Low Performance Mode (Windows 7 / 2 GB RAM)</h3>';
    html += '<label style="display:flex;align-items:center;gap:10px;cursor:pointer;"><input type="checkbox" id="pref-lowperf"' + (p.low_performance_mode ? " checked" : "") + ' /><span>Disable animations, CSS blur, wallpaper filters &amp; heavy visual effects.</span></label></div>';

    html += '<div class="card"><h3>Wallpaper Customization</h3><div class="grid-2">';
    html += '<div><label class="field-label">Built-in Wallpaper</label><select id="pref-wp">';
    BUILTINS.forEach(function (b) {
      html += '<option value="' + b.url + '"' + (p.wallpaper_url === b.url ? " selected" : "") + '>' + b.label + '</option>';
    });
    html += '</select></div>';
    html += '<div><label class="field-label">Upload Custom Wallpaper</label><input class="input" type="file" id="pref-wp-up" accept=".jpg,.jpeg,.png,.webp,.svg" /></div>';
    html += '<div><label class="field-label">Background Color</label><input class="input" type="color" id="pref-color" value="' + C.esc(p.bg_color || "#07080c") + '" /></div>';
    html += '<div><label class="field-label">Background Position</label><select id="pref-pos"><option value="center">Center</option><option value="top">Top</option><option value="bottom">Bottom</option></select></div>';
    html += '<div><label class="field-label">Brightness (<span id="br-val">' + (p.bg_brightness != null ? p.bg_brightness : 75) + '</span>%)</label><input type="range" min="20" max="125" id="pref-br" value="' + (p.bg_brightness != null ? p.bg_brightness : 75) + '" style="width:100%;" /></div>';
    html += '<div><label class="field-label">Background Blur (<span id="bl-val">' + (p.bg_blur || 0) + '</span>px)</label><input type="range" min="0" max="20" id="pref-bl" value="' + (p.bg_blur || 0) + '" style="width:100%;" /></div>';
    html += '</div><div class="row-gap" style="margin-top:14px;">';
    html += '<label style="font-size:12px;display:flex;align-items:center;gap:6px;"><input type="checkbox" id="pref-ov"' + (p.overlay_enabled !== false ? " checked" : "") + ' /> Dark Overlay</label>';
    html += '<button class="btn btn-primary btn-sm" id="btn-save-wp">Save Appearance</button>';
    html += '<button class="btn btn-secondary btn-sm" id="btn-reset-wp">Reset to Default</button></div></div>';

    root.innerHTML = html;

    document.getElementById("prof-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      try {
        const updated = await C.api("/api/auth/profile", {
          method: "PUT",
          body: JSON.stringify({
            full_name: document.getElementById("pf-name").value,
            personal_email: document.getElementById("pf-pemail").value,
            mobile_number: document.getElementById("pf-mobile").value,
          }),
        });
        C.currentUser = updated;
        document.getElementById("sidebar-user-name").textContent = updated.full_name;
        window.showBanner("Profile updated.", "ok");
      } catch (err) { window.showBanner(err.message, "err"); }
    });

    document.getElementById("pw-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      try {
        const res = await C.api("/api/auth/change-password", {
          method: "POST",
          body: JSON.stringify({
            current_password: document.getElementById("pw-cur").value,
            new_password: document.getElementById("pw-new").value,
            confirm_password: document.getElementById("pw-conf").value,
          }),
        });
        document.getElementById("pw-form").reset();
        window.showBanner(res.message, "ok");
      } catch (err) { window.showBanner(err.message, "err"); }
    });

    document.getElementById("btn-save-sms").addEventListener("click", function () {
      savePrefs({
        sms_dm: document.getElementById("sms-dm").checked,
        sms_group: document.getElementById("sms-group").checked,
        sms_announcement: document.getElementById("sms-ann").checked,
        sms_task: document.getElementById("sms-task").checked,
      });
    });

    root.querySelectorAll("[data-theme-pick]").forEach(function (b) {
      b.addEventListener("click", async function () {
        const t = b.getAttribute("data-theme-pick");
        let wp = p.wallpaper_url;
        if (t === "batman") wp = "assets/wallpapers/gotham.svg";
        if (t === "liquid_glass") wp = "assets/wallpapers/liquid.svg";
        if (t === "cyberpunk") wp = "assets/wallpapers/cyber.svg";
        await savePrefs({ theme: t, wallpaper_url: wp });
        render(root);
      });
    });

    document.getElementById("pref-lowperf").addEventListener("change", function (e) {
      savePrefs({ low_performance_mode: e.target.checked });
    });

    document.getElementById("pref-br").addEventListener("input", function (e) { document.getElementById("br-val").textContent = e.target.value; });
    document.getElementById("pref-bl").addEventListener("input", function (e) { document.getElementById("bl-val").textContent = e.target.value; });

    document.getElementById("pref-wp-up").addEventListener("change", async function (e) {
      const f = e.target.files[0];
      if (!f) return;
      const form = new FormData();
      form.append("file", f);
      try {
        const res = await C.api("/api/wallpapers/upload", { method: "POST", body: form });
        C.currentUser.preferences.wallpaper_url = res.wallpaper_url;
        C.applyPreferences(C.currentUser.preferences);
        window.showBanner("Custom wallpaper applied", "ok");
      } catch (err) { window.showBanner(err.message, "err"); }
    });

    document.getElementById("btn-save-wp").addEventListener("click", function () {
      savePrefs({
        wallpaper_url: document.getElementById("pref-wp").value,
        bg_color: document.getElementById("pref-color").value,
        bg_position: document.getElementById("pref-pos").value,
        bg_brightness: Number(document.getElementById("pref-br").value),
        bg_blur: Number(document.getElementById("pref-bl").value),
        overlay_enabled: document.getElementById("pref-ov").checked,
      });
    });

    document.getElementById("btn-reset-wp").addEventListener("click", async function () {
      await savePrefs({
        theme: "batman",
        wallpaper_url: "assets/wallpapers/gotham.svg",
        bg_color: "#07080c",
        bg_position: "center",
        bg_brightness: 75,
        bg_blur: 0,
        overlay_enabled: true,
      });
      render(root);
    });
  }

  return { render: render };
})();
