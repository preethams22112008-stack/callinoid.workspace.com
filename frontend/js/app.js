/* Main Shell & Lazy Section Router */
(function () {
  if (!document.getElementById("nav-list")) return;

  const C = window.Callinoid;
  const navEl = document.getElementById("nav-list");
  const root = document.getElementById("view-root");
  const titleEl = document.getElementById("page-title");
  const subEl = document.getElementById("page-sub");
  const alertEl = document.getElementById("global-alert");

  window.showBanner = function (msg, kind) {
    alertEl.className = "alert " + (kind === "ok" ? "alert-success" : "alert-error");
    alertEl.textContent = msg;
    setTimeout(function () {
      alertEl.className = "hidden";
    }, 5000);
  };

  const COMMON_TABS = [
    { id: "overview", label: "Overview", sub: "Workspace summary & activity" },
    { id: "chat", label: "Team Chat", sub: "Lightweight real-time messaging" },
    { id: "files", label: "Files & Search", sub: "Upload, organize & download documents" },
    { id: "reports", label: "Check Report", sub: "Employee-identified company reports" },
    { id: "accounts", label: "Accounts", sub: "Company money flow — income, expenses & balance" },
    { id: "datasets", label: "Data Upload", sub: "CSV, XLS & XLSX analysis with auto-charts" },
    { id: "tasks", label: "Tasks", sub: "Track deadlines & progress" },
    { id: "notifications", label: "Notifications", sub: "In-app & SMS history" },
    { id: "settings", label: "Theme Studio", sub: "Themes, wallpapers & low-perf mode" },
  ];

  const ADMIN_TABS = [
    { id: "employees", label: "Employee Database", sub: "Add, edit, import & export employees" },
    { id: "sms", label: "Email & Announcements", sub: "Gmail delivery logs & company broadcasts" },
    { id: "server", label: "Server Monitor", sub: "CPU, RAM, disk & SQLite status" },
  ];

  let activeTab = "overview";
  let navTabs = [];

  function renderNav() {
    navEl.innerHTML = "";
    navTabs.forEach(function (t) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nav-btn" + (t.id === activeTab ? " active" : "");
      btn.textContent = t.label;
      btn.addEventListener("click", function () {
        openTab(t.id);
        document.getElementById("sidebar").classList.remove("open");
      });
      navEl.appendChild(btn);
    });
  }

  function openTab(id) {
    activeTab = id;
    const meta = navTabs.find(function (t) { return t.id === id; }) || navTabs[0];
    titleEl.textContent = meta.label;
    subEl.textContent = meta.sub;
    renderNav();
    root.innerHTML = '<div class="card">Loading...</div>';

    if (window.CallinoidChat && id !== "chat") {
      window.CallinoidChat.cleanup();
    }

    switch (id) {
      case "overview": window.CallinoidDashboard.render(root); break;
      case "server": window.CallinoidDashboard.renderServer(root); break;
      case "employees": window.CallinoidEmployees.render(root); break;
      case "files": window.CallinoidFiles.renderFiles(root); break;
      case "reports": window.CallinoidFiles.renderReports(root); break;
      case "accounts": window.CallinoidAccounts.render(root); break;
      case "datasets": window.CallinoidFiles.renderDatasets(root); break;
      case "tasks": window.CallinoidTasks.render(root); break;
      case "chat": window.CallinoidChat.render(root); break;
      case "notifications": window.CallinoidNotifications.render(root); break;
      case "sms": window.CallinoidNotifications.renderSms(root); break;
      case "settings": window.CallinoidSettings.render(root); break;
      default: window.CallinoidDashboard.render(root);
    }
  }

  window.CallinoidOpenTab = openTab;

  document.getElementById("btn-menu").addEventListener("click", function () {
    document.getElementById("sidebar").classList.toggle("open");
  });

  document.getElementById("btn-theme-shortcut").addEventListener("click", function () {
    openTab("settings");
  });

  document.getElementById("btn-logout").addEventListener("click", async function () {
    try { await C.api("/api/auth/logout", { method: "POST" }); } catch (e) {}
    C.clearToken();
    window.location.href = "login.html";
  });

  async function boot() {
    if (!C.getToken()) {
      window.location.href = "login.html";
      return;
    }
    try {
      const user = await C.api("/api/auth/me");
      C.currentUser = user;
      C.applyPreferences(user.preferences);
      document.getElementById("sidebar-user-name").textContent = user.full_name;
      document.getElementById("sidebar-user-meta").textContent = user.email + " • " + user.employee_id;
      document.getElementById("role-pill").textContent = user.role === "admin" ? "ADMIN" : "EMPLOYEE";
      navTabs = user.role === "admin"
        ? [COMMON_TABS[0]].concat(ADMIN_TABS).concat(COMMON_TABS.slice(1))
        : COMMON_TABS.slice();
      openTab("overview");
    } catch (err) {
      C.clearToken();
      window.location.href = "login.html";
    }
  }

  boot();
})();
