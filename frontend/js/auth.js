/* Shared Auth, API Helper & Theme Application */
(function () {
  const TOKEN_KEY = "callinoid_token";

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || "";
  }

  function setToken(token, remember) {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    if (remember) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      sessionStorage.setItem(TOKEN_KEY, token);
    }
  }

  function clearToken() {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  }

  function apiUrl(path) {
    const base = (window.CALLINOID_API_BASE || "").replace(/\/$/, "");
    return base + path;
  }

  function wsUrl(path) {
    const base = (window.CALLINOID_API_BASE || "").replace(/\/$/, "");
    if (base) {
      return base.replace(/^http/, "ws") + path;
    }
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return proto + "//" + window.location.host + path;
  }

  async function api(path, options) {
    options = options || {};
    const headers = Object.assign({}, options.headers || {});
    const token = getToken();
    if (token) headers["Authorization"] = "Bearer " + token;
    if (options.body && !(options.body instanceof FormData) && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const resp = await fetch(apiUrl(path), Object.assign({}, options, { headers: headers }));
    if (!resp.ok) {
      let msg = "Request failed (" + resp.status + ")";
      try {
        const data = await resp.json();
        msg = data.detail || data.message || msg;
      } catch (e) {}
      throw new Error(msg);
    }
    return resp.json();
  }

  function applyPreferences(prefs) {
    if (!prefs) return;
    document.documentElement.setAttribute("data-theme", prefs.theme || "batman");
    const bg = document.getElementById("bg-layer");
    const overlay = document.getElementById("bg-overlay");
    if (prefs.low_performance_mode) {
      document.body.classList.add("low-perf");
    } else {
      document.body.classList.remove("low-perf");
    }
    if (bg) {
      bg.style.backgroundColor = prefs.bg_color || "";
      bg.style.backgroundPosition = prefs.bg_position || "center";
      if (prefs.wallpaper_url && !prefs.low_performance_mode) {
        bg.style.backgroundImage = "url('" + prefs.wallpaper_url + "')";
      } else {
        bg.style.backgroundImage = "none";
      }
      if (!prefs.low_performance_mode) {
        const br = prefs.bg_brightness != null ? prefs.bg_brightness : 75;
        const bl = prefs.bg_blur != null ? prefs.bg_blur : 0;
        bg.style.filter = "brightness(" + br + "%) blur(" + bl + "px)";
      } else {
        bg.style.filter = "none";
      }
    }
    if (overlay) {
      overlay.style.display = prefs.overlay_enabled === false ? "none" : "block";
    }
  }

  function esc(str) {
    const d = document.createElement("div");
    d.textContent = str == null ? "" : String(str);
    return d.innerHTML;
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 B";
    const k = 1024;
    const units = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return (bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1) + " " + units[i];
  }

  function formatTime(iso) {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleString();
    } catch (e) {
      return iso;
    }
  }

  async function downloadWithAuth(fileId, filename) {
    const resp = await fetch(apiUrl("/api/files/" + fileId + "/download"), {
      headers: { Authorization: "Bearer " + getToken() },
    });
    if (!resp.ok) throw new Error("Download failed");
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || "download";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  window.Callinoid = {
    api: api,
    apiUrl: apiUrl,
    wsUrl: wsUrl,
    getToken: getToken,
    setToken: setToken,
    clearToken: clearToken,
    applyPreferences: applyPreferences,
    esc: esc,
    formatBytes: formatBytes,
    formatTime: formatTime,
    downloadWithAuth: downloadWithAuth,
    currentUser: null,
  };

  /* Login Page Bootstrap */
  const loginForm = document.getElementById("login-form");
  if (!loginForm) return;

  const setupForm = document.getElementById("setup-form");
  const forgotForm = document.getElementById("forgot-form");
  const resetForm = document.getElementById("reset-form");
  const activateForm = document.getElementById("activate-form");
  const alertBox = document.getElementById("auth-alert");
  const heading = document.getElementById("auth-heading");
  const sub = document.getElementById("auth-sub");

  function showAlert(msg, kind) {
    alertBox.className = "alert " + (kind === "ok" ? "alert-success" : "alert-error");
    alertBox.textContent = msg;
  }

  function showForm(which) {
    [setupForm, loginForm, forgotForm, resetForm, activateForm].forEach(function (f) {
      if (f) f.classList.add("hidden");
    });
    alertBox.className = "hidden";
    if (which === "setup") {
      setupForm.classList.remove("hidden");
      heading.textContent = "Initial Administrator Setup";
      sub.textContent = "No admin account exists yet. Create your first secure admin account.";
    } else if (which === "forgot") {
      forgotForm.classList.remove("hidden");
      heading.textContent = "Forgot Password";
      sub.textContent = "Request a secure time-limited reset token via SMS.";
    } else if (which === "reset") {
      resetForm.classList.remove("hidden");
      heading.textContent = "Reset Password";
      sub.textContent = "Enter your reset token and choose a new password.";
    } else if (which === "activate") {
      activateForm.classList.remove("hidden");
      heading.textContent = "Activate Employee Account";
      sub.textContent = "Create and confirm your own secure password to activate access.";
    } else {
      loginForm.classList.remove("hidden");
      heading.textContent = "Sign In";
      sub.textContent = "Access the private company server.";
    }
  }

  const params = new URLSearchParams(window.location.search);
  const activateParam = params.get("activate");
  const resetParam = params.get("reset");

  if (activateParam) {
    document.getElementById("act-token").value = activateParam;
    showForm("activate");
  } else if (resetParam) {
    document.getElementById("reset-token").value = resetParam;
    showForm("reset");
  } else {
    api("/api/auth/setup-status")
      .then(function (st) {
        if (st.needs_setup) showForm("setup");
      })
      .catch(function () {});
  }

  document.getElementById("link-forgot").addEventListener("click", function (e) {
    e.preventDefault();
    showForm("forgot");
  });
  document.getElementById("link-activate").addEventListener("click", function (e) {
    e.preventDefault();
    showForm("activate");
  });
  document.getElementById("btn-back-login-1").addEventListener("click", function () {
    showForm("login");
  });
  document.getElementById("btn-back-login-2").addEventListener("click", function () {
    showForm("login");
  });
  document.getElementById("btn-back-login-3").addEventListener("click", function () {
    showForm("login");
  });

  setupForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    try {
      const res = await api("/api/auth/setup", {
        method: "POST",
        body: JSON.stringify({
          full_name: document.getElementById("setup-name").value,
          email: document.getElementById("setup-email").value,
          mobile_number: document.getElementById("setup-mobile").value,
          password: document.getElementById("setup-password").value,
        }),
      });
      setToken(res.access_token, true);
      window.location.href = "index.html";
    } catch (err) {
      showAlert(err.message, "err");
    }
  });

  loginForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    try {
      const remember = document.getElementById("login-remember").checked;
      const res = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: document.getElementById("login-email").value,
          password: document.getElementById("login-password").value,
          remember: remember,
        }),
      });
      setToken(res.access_token, remember);
      window.location.href = "index.html";
    } catch (err) {
      showAlert(err.message, "err");
    }
  });

  forgotForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    try {
      const email = document.getElementById("forgot-email").value;
      const res = await api("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: email }),
      });
      showForm("reset");
      showAlert(res.message, "ok");
    } catch (err) {
      showAlert(err.message, "err");
    }
  });

  resetForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    try {
      const res = await api("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
          token: document.getElementById("reset-token").value,
          new_password: document.getElementById("reset-password").value,
          confirm_password: document.getElementById("reset-confirm").value,
        }),
      });
      showForm("login");
      showAlert(res.message, "ok");
    } catch (err) {
      showAlert(err.message, "err");
    }
  });

  activateForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    try {
      const res = await api("/api/auth/activate", {
        method: "POST",
        body: JSON.stringify({
          token: document.getElementById("act-token").value,
          password: document.getElementById("act-password").value,
          confirm_password: document.getElementById("act-confirm").value,
        }),
      });
      showForm("login");
      document.getElementById("login-email").value = res.email || "";
      showAlert(res.message, "ok");
    } catch (err) {
      showAlert(err.message, "err");
    }
  });
})();
