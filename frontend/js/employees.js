/* Employee Database & Department Management (Full CRUD, Activation Link, Password Reset) */
window.CallinoidEmployees = (function () {
  const C = window.Callinoid;
  let state = { page: 1, search: "", depts: [] };

  function openEditModal(emp, root) {
    const bd = document.createElement("div");
    bd.className = "modal-backdrop";
    const deptOpts = state.depts.map(function (d) {
      return '<option value="' + d.id + '"' + (emp.department_id === d.id ? " selected" : "") + '>' + C.esc(d.name) + '</option>';
    }).join("");
    bd.innerHTML =
      '<div class="modal-box">' +
        '<h3>Edit Employee — ' + C.esc(emp.employee_id) + '</h3>' +
        '<form id="emp-edit-form" style="display:flex;flex-direction:column;gap:8px;">' +
          '<div><label class="field-label">Full Name</label><input class="input" id="ee-name" required value="' + C.esc(emp.full_name) + '" /></div>' +
          '<div><label class="field-label">Personal Email (Fallback Alerts)</label><input class="input" type="email" id="ee-pemail" value="' + C.esc(emp.personal_email || "") + '" placeholder="employee@gmail.com" /></div>' +
          '<div><label class="field-label">Mobile Number</label><input class="input" id="ee-mobile" value="' + C.esc(emp.mobile_number || "") + '" /></div>' +
          '<div><label class="field-label">Department</label><select id="ee-dept"><option value="">Unassigned</option>' + deptOpts + '</select></div>' +
          '<div><label class="field-label">Designation</label><input class="input" id="ee-desig" value="' + C.esc(emp.designation || "") + '" /></div>' +
          '<div><label class="field-label">Reporting Manager</label><input class="input" id="ee-mgr" value="' + C.esc(emp.reporting_manager || "") + '" /></div>' +
          '<div><label class="field-label">Department - College</label><input class="input" id="ee-cdept" value="' + C.esc(emp.college_department || "") + '" placeholder="e.g. CSE - Anna University" /></div>' +
          '<div><label class="field-label">College Reg. No.</label><input class="input" id="ee-creg" value="' + C.esc(emp.college_reg_no || "") + '" placeholder="e.g. 21CS045" /></div>' +
          '<div><label class="field-label">Date of Birth (DOB)</label><input class="input" type="date" id="ee-dob" value="' + C.esc(emp.dob || "") + '" /></div>' +
          '<div><label class="field-label">Gender</label><select id="ee-gender"><option value="">Select</option><option value="Male"' + (emp.gender === "Male" ? " selected" : "") + '>Male</option><option value="Female"' + (emp.gender === "Female" ? " selected" : "") + '>Female</option><option value="Other"' + (emp.gender === "Other" ? " selected" : "") + '>Other</option></select></div>' +
          '<div><label class="field-label">Blood Group</label><input class="input" id="ee-bg" value="' + C.esc(emp.blood_group || "") + '" placeholder="e.g. O+, A+, B-" /></div>' +
          '<div><label class="field-label">Skills &amp; Certifications</label><textarea id="ee-skills" rows="2" placeholder="e.g. Python, CAD, AWS">' + C.esc(emp.skills_certifications || "") + '</textarea></div>' +
          '<div><label class="field-label">Address</label><textarea id="ee-addr" rows="2" placeholder="Full residential address">' + C.esc(emp.address || "") + '</textarea></div>' +
          '<div><label class="field-label">Salary (Admin Only)</label><input class="input" id="ee-sal" value="' + C.esc(emp.salary || "") + '" placeholder="e.g. ₹25,000/mo" /></div>' +
          '<div><label class="field-label">Performance Notes (Admin Only)</label><textarea id="ee-perf" rows="2" placeholder="e.g. Excellent - Q1 rating 4.8/5">' + C.esc(emp.performance || "") + '</textarea></div>' +
          '<div><label class="field-label">Role</label><select id="ee-role"><option value="employee"' + (emp.role === "employee" ? " selected" : "") + '>Employee</option><option value="admin"' + (emp.role === "admin" ? " selected" : "") + '>Administrator</option></select></div>' +
          '<div class="row-gap" style="margin-top:8px;justify-content:flex-end;">' +
            '<button class="btn btn-secondary btn-sm" type="button" id="ee-cancel">Cancel</button>' +
            '<button class="btn btn-primary btn-sm" type="submit">Save Changes</button>' +
          '</div>' +
        '</form>' +
      '</div>';
    document.body.appendChild(bd);
    document.getElementById("ee-cancel").addEventListener("click", function () { bd.remove(); });
    document.getElementById("emp-edit-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      try {
        const dv = document.getElementById("ee-dept").value;
        await C.api("/api/employees/" + emp.id, {
          method: "PUT",
          body: JSON.stringify({
            full_name: document.getElementById("ee-name").value,
            personal_email: document.getElementById("ee-pemail").value,
            mobile_number: document.getElementById("ee-mobile").value,
            department_id: dv ? Number(dv) : null,
            designation: document.getElementById("ee-desig").value,
            reporting_manager: document.getElementById("ee-mgr").value,
            college_department: document.getElementById("ee-cdept").value,
            college_reg_no: document.getElementById("ee-creg").value,
            dob: document.getElementById("ee-dob").value,
            gender: document.getElementById("ee-gender").value,
            blood_group: document.getElementById("ee-bg").value,
            skills_certifications: document.getElementById("ee-skills").value,
            address: document.getElementById("ee-addr").value,
            salary: document.getElementById("ee-sal").value,
            performance: document.getElementById("ee-perf").value,
            role: document.getElementById("ee-role").value,
          }),
        });
        bd.remove();
        window.showBanner("Employee updated.", "ok");
        render(root);
      } catch (err) { window.showBanner(err.message, "err"); }
    });
  }

  async function render(root) {
    try {
      state.depts = await C.api("/api/departments");
      const res = await C.api("/api/employees?page=" + state.page + "&page_size=15&search=" + encodeURIComponent(state.search));
      const deptOpts = state.depts.map(function (d) {
        return '<option value="' + d.id + '">' + C.esc(d.name) + '</option>';
      }).join("");

      let html = '';
      html += '<div class="card"><h3>Add New Employee (Employee Sets Their Own Password)</h3><form id="emp-add-form">';
      html += '<div class="grid-3">';
      html += '<div><label class="field-label">Full Name</label><input class="input" id="ea-name" required /></div>';
      html += '<div><label class="field-label">Personal Email (Fallback)</label><input class="input" type="email" id="ea-pemail" placeholder="employee@gmail.com" /></div>';
      html += '<div><label class="field-label">Mobile Number</label><input class="input" id="ea-mobile" placeholder="+919876543210" /></div>';
      html += '<div><label class="field-label">Department</label><select id="ea-dept"><option value="">Unassigned</option>' + deptOpts + '</select></div>';
      html += '<div><label class="field-label">Designation</label><input class="input" id="ea-desig" value="Associate" /></div>';
      html += '<div><label class="field-label">Joining Date</label><input class="input" type="date" id="ea-join" /></div>';
      html += '<div><label class="field-label">Reporting Manager</label><input class="input" id="ea-mgr" /></div>';
      html += '<div><label class="field-label">Department - College</label><input class="input" id="ea-cdept" placeholder="e.g. ECE / College Name" /></div>';
      html += '<div><label class="field-label">College Reg. No.</label><input class="input" id="ea-creg" placeholder="e.g. 21EC012" /></div>';
      html += '<div><label class="field-label">Date of Birth (DOB)</label><input class="input" type="date" id="ea-dob" /></div>';
      html += '<div><label class="field-label">Gender</label><select id="ea-gender"><option value="">Select</option><option value="Male">Male</option><option value="Female">Female</option><option value="Other">Other</option></select></div>';
      html += '<div><label class="field-label">Blood Group</label><input class="input" id="ea-bg" placeholder="e.g. O+, A+, B-" /></div>';
      html += '<div><label class="field-label">Skills &amp; Certifications</label><input class="input" id="ea-skills" placeholder="e.g. Python, CAD, AWS" /></div>';
      html += '<div><label class="field-label">Address</label><input class="input" id="ea-addr" placeholder="Residential address" /></div>';
      html += '<div><label class="field-label">Salary</label><input class="input" id="ea-sal" placeholder="e.g. ₹25,000/mo" /></div>';
      html += '<div><label class="field-label">Performance</label><input class="input" id="ea-perf" placeholder="e.g. Good / 4.5/5" /></div>';
      html += '<div><label class="field-label">Role</label><select id="ea-role"><option value="employee">Employee</option><option value="admin">Administrator</option></select></div>';
      html += '</div>';
      html += '<div class="row-gap" style="margin-top:12px;">';
      html += '<button class="btn btn-primary btn-sm" type="submit">Create &amp; Generate Activation Link</button>';
      html += '<label style="font-size:12px;color:var(--text-muted);display:flex;align-items:center;gap:5px;">Activation link will be emailed to Personal Email if Gmail is configured.</label>';
      html += '</div></form><div id="emp-creds"></div></div>';

      html += '<div class="card"><div class="row-gap" style="justify-content:space-between;margin-bottom:12px;">';
      html += '<div class="row-gap"><input class="input" id="emp-search" placeholder="Search name, ID, email..." value="' + C.esc(state.search) + '" style="width:240px;" /><button class="btn btn-secondary btn-sm" id="btn-emp-search">Search</button></div>';
      html += '<div class="row-gap"><button class="btn btn-secondary btn-sm" id="btn-emp-export">Export CSV</button><label class="btn btn-secondary btn-sm" style="cursor:pointer;">Import CSV<input type="file" id="inp-emp-import" accept=".csv" class="hidden" /></label></div>';
      html += '</div>';

      html += '<div class="table-wrap"><table><thead><tr><th>EMP-ID</th><th>Name &amp; Designation</th><th>Phone / Email</th><th>College Dept / Reg No.</th><th>Role / Status</th><th>Actions</th></tr></thead><tbody>';
      res.items.forEach(function (u) {
        const pill = u.employment_status === "active" ? "pill-ok" : (u.employment_status === "pending_activation" ? "pill-accent" : "pill-err");
        html += '<tr><td><strong>' + C.esc(u.employee_id) + '</strong></td><td><strong>' + C.esc(u.full_name) + '</strong><br/><span style="font-size:11px;color:var(--text-muted);">' + C.esc(u.designation) + '</span></td><td>' + C.esc(u.mobile_number || "—") + '<br/><span style="font-size:11px;color:var(--text-muted);">' + C.esc(u.email) + '</span></td><td>' + C.esc(u.college_department || u.department_name || "—") + '<br/><span style="font-size:11px;color:var(--accent);">' + C.esc(u.college_reg_no || "—") + '</span></td><td><span class="pill" style="margin-right:4px;">' + C.esc(u.role.toUpperCase()) + '</span><span class="pill ' + pill + '">' + C.esc(u.employment_status) + '</span></td><td><div class="row-gap"><button class="btn btn-secondary btn-sm" data-view="' + u.id + '">View</button><button class="btn btn-secondary btn-sm" data-edit="' + u.id + '">Edit</button><button class="btn btn-secondary btn-sm" data-reset="' + u.id + '">Reset PW</button><button class="btn btn-secondary btn-sm" data-toggle="' + u.id + '" data-st="' + u.employment_status + '">' + (u.employment_status === "active" ? "Deactivate" : "Activate") + '</button><button class="btn btn-danger" data-del="' + u.id + '">Delete</button></div></td></tr>';
      });
      html += '</tbody></table></div>';

      const totalPages = Math.max(1, Math.ceil(res.total / res.page_size));
      html += '<div class="row-gap" style="justify-content:space-between;margin-top:12px;font-size:12px;color:var(--text-muted);"><span>Total: ' + res.total + ' employee(s) • Page ' + state.page + ' / ' + totalPages + '</span><div class="row-gap"><button class="btn btn-secondary btn-sm" id="pg-prev"' + (state.page <= 1 ? ' disabled' : '') + '>Prev</button><button class="btn btn-secondary btn-sm" id="pg-next"' + (state.page >= totalPages ? ' disabled' : '') + '>Next</button></div></div></div>';

      html += '<div class="card"><h3>Departments (Add &amp; Edit)</h3><div class="row-gap" style="margin-bottom:10px;">';
      state.depts.forEach(function (d) {
        html += '<button class="btn btn-secondary btn-sm" data-edit-dept="' + d.id + '">' + C.esc(d.name) + ' (' + C.esc(d.code) + ') ✎</button>';
      });
      html += '</div><form id="dept-add-form" class="row-gap"><input class="input" id="dn-name" placeholder="New department name" required style="max-width:220px;" /><input class="input" id="dn-code" placeholder="Code (e.g. FIN)" required style="max-width:120px;" /><button class="btn btn-primary btn-sm" type="submit">Add Dept</button></form></div>';

      root.innerHTML = html;

      document.getElementById("emp-add-form").addEventListener("submit", async function (e) {
        e.preventDefault();
        const form = e.target;
        const submitBtn = form.querySelector("button[type='submit']");
        if (submitBtn.disabled) return;
        submitBtn.disabled = true;
        const origLabel = submitBtn.textContent;
        submitBtn.textContent = "Creating & Sending Email...";
        try {
          const deptVal = document.getElementById("ea-dept").value;
          const created = await C.api("/api/employees", {
            method: "POST",
            body: JSON.stringify({
              full_name: document.getElementById("ea-name").value,
              personal_email: document.getElementById("ea-pemail").value,
              mobile_number: document.getElementById("ea-mobile").value,
              department_id: deptVal ? Number(deptVal) : null,
              designation: document.getElementById("ea-desig").value,
              joining_date: document.getElementById("ea-join").value,
              reporting_manager: document.getElementById("ea-mgr").value,
              college_department: document.getElementById("ea-cdept").value,
              college_reg_no: document.getElementById("ea-creg").value,
              dob: document.getElementById("ea-dob").value,
              gender: document.getElementById("ea-gender").value,
              blood_group: document.getElementById("ea-bg").value,
              skills_certifications: document.getElementById("ea-skills").value,
              address: document.getElementById("ea-addr").value,
              salary: document.getElementById("ea-sal").value,
              performance: document.getElementById("ea-perf").value,
              role: document.getElementById("ea-role").value,
            }),
          });
          const bannerHtml =
            '<div class="alert alert-success" style="margin-top:12px;">Account created for <strong>' + C.esc(created.employee.email) + '</strong> (Pending Activation).<br/>Share activation link: <code>' + C.esc(window.location.origin + created.activation_link) + '</code><br/>Email status: <strong>' + C.esc(created.email_status || "skipped") + '</strong></div>';
          window.showBanner("Employee created: " + created.employee.employee_id + " (Email: " + (created.email_status || "skipped") + ")", "ok");
          await render(root);
          const credsBox = document.getElementById("emp-creds");
          if (credsBox) credsBox.innerHTML = bannerHtml;
        } catch (err) {
          submitBtn.disabled = false;
          submitBtn.textContent = origLabel;
          window.showBanner(err.message, "err");
        }
      });

      document.getElementById("dept-add-form").addEventListener("submit", async function (e) {
        e.preventDefault();
        try {
          await C.api("/api/departments", {
            method: "POST",
            body: JSON.stringify({ name: document.getElementById("dn-name").value, code: document.getElementById("dn-code").value }),
          });
          window.showBanner("Department added.", "ok");
          render(root);
        } catch (err) { window.showBanner(err.message, "err"); }
      });

      root.querySelectorAll("[data-edit-dept]").forEach(function (b) {
        b.addEventListener("click", async function () {
          const id = Number(b.getAttribute("data-edit-dept"));
          const d = state.depts.find(function (x) { return x.id === id; });
          if (!d) return;
          const nn = prompt("Edit department name:", d.name);
          if (!nn) return;
          const nc = prompt("Edit department code:", d.code) || d.code;
          await C.api("/api/departments/" + id, { method: "PUT", body: JSON.stringify({ name: nn, code: nc, description: d.description }) });
          window.showBanner("Department updated.", "ok");
          render(root);
        });
      });

      document.getElementById("btn-emp-search").addEventListener("click", function () {
        state.search = document.getElementById("emp-search").value;
        state.page = 1;
        render(root);
      });
      document.getElementById("pg-prev").addEventListener("click", function () { if (state.page > 1) { state.page--; render(root); } });
      document.getElementById("pg-next").addEventListener("click", function () { state.page++; render(root); });

      document.getElementById("btn-emp-export").addEventListener("click", async function () {
        const resp = await fetch(C.apiUrl("/api/employees/export/csv"), { headers: { Authorization: "Bearer " + C.getToken() } });
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = "callinoid_employees.csv"; a.click();
        URL.revokeObjectURL(url);
      });

      document.getElementById("inp-emp-import").addEventListener("change", async function (e) {
        const f = e.target.files[0];
        if (!f) return;
        const form = new FormData();
        form.append("file", f);
        try {
          const r = await C.api("/api/employees/import/csv", { method: "POST", body: form });
          window.showBanner("Imported " + r.created + " employee(s), skipped " + r.skipped, "ok");
          render(root);
        } catch (err) { window.showBanner(err.message, "err"); }
      });

      root.querySelectorAll("[data-view]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const u = res.items.find(function (x) { return x.id === Number(btn.getAttribute("data-view")); });
          if (!u) return;
          const bd = document.createElement("div");
          bd.className = "modal-backdrop";
          bd.innerHTML =
            '<div class="modal-box">' +
              '<h3>Employee Profile — ' + C.esc(u.employee_id) + '</h3>' +
              '<div style="font-size:13px;line-height:1.8;">' +
                '<div><strong>EMP-ID:</strong> ' + C.esc(u.employee_id) + '</div>' +
                '<div><strong>Name:</strong> ' + C.esc(u.full_name) + '</div>' +
                '<div><strong>Phone Number:</strong> ' + C.esc(u.mobile_number || "—") + '</div>' +
                '<div><strong>Company Email:</strong> ' + C.esc(u.email) + '</div>' +
                '<div><strong>Personal Email:</strong> ' + C.esc(u.personal_email || "—") + '</div>' +
                '<div><strong>Role:</strong> ' + C.esc(u.role.toUpperCase()) + '</div>' +
                '<div><strong>Designation:</strong> ' + C.esc(u.designation || "—") + '</div>' +
                '<div><strong>Reporting Manager:</strong> ' + C.esc(u.reporting_manager || "—") + '</div>' +
                '<div><strong>Department - College:</strong> ' + C.esc(u.college_department || "—") + '</div>' +
                '<div><strong>College Reg. No.:</strong> ' + C.esc(u.college_reg_no || "—") + '</div>' +
                '<div><strong>Date of Birth (DOB):</strong> ' + C.esc(u.dob || "—") + '</div>' +
                '<div><strong>Gender:</strong> ' + C.esc(u.gender || "—") + '</div>' +
                '<div><strong>Blood Group:</strong> ' + C.esc(u.blood_group || "—") + '</div>' +
                '<div><strong>Skills &amp; Certifications:</strong> ' + C.esc(u.skills_certifications || "—") + '</div>' +
                '<div><strong>Address:</strong> ' + C.esc(u.address || "—") + '</div>' +
                '<div><strong>Salary:</strong> ' + C.esc(u.salary || "—") + '</div>' +
                '<div><strong>Performance:</strong> ' + C.esc(u.performance || "—") + '</div>' +
                '<div><strong>Company Department:</strong> ' + C.esc(u.department_name || "—") + '</div>' +
                '<div><strong>Joining Date:</strong> ' + C.esc(u.joining_date || "—") + '</div>' +
                '<div><strong>Status:</strong> ' + C.esc(u.employment_status) + '</div>' +
              '</div>' +
              '<div class="row-gap" style="justify-content:flex-end;margin-top:14px;">' +
                '<button class="btn btn-secondary btn-sm" id="vp-close">Close</button>' +
              '</div>' +
            '</div>';
          document.body.appendChild(bd);
          document.getElementById("vp-close").addEventListener("click", function () { bd.remove(); });
        });
      });

      root.querySelectorAll("[data-edit]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          const emp = res.items.find(function (u) { return u.id === Number(btn.getAttribute("data-edit")); });
          if (emp) openEditModal(emp, root);
        });
      });

      root.querySelectorAll("[data-reset]").forEach(function (btn) {
        btn.addEventListener("click", async function () {
          if (!confirm("Generate a secure password reset link for this employee?")) return;
          const r = await C.api("/api/employees/" + btn.getAttribute("data-reset") + "/reset-password", { method: "POST" });
          document.getElementById("emp-creds").innerHTML =
            '<div class="alert alert-success" style="margin-top:12px;">Password reset link generated: <code>' + C.esc(window.location.origin + r.reset_link) + '</code> (Email: ' + C.esc(r.email_status || "skipped") + ')</div>';
        });
      });

      root.querySelectorAll("[data-toggle]").forEach(function (btn) {
        btn.addEventListener("click", async function () {
          const id = btn.getAttribute("data-toggle");
          const next = btn.getAttribute("data-st") === "active" ? "inactive" : "active";
          await C.api("/api/employees/" + id, { method: "PUT", body: JSON.stringify({ employment_status: next }) });
          render(root);
        });
      });

      root.querySelectorAll("[data-del]").forEach(function (btn) {
        btn.addEventListener("click", async function () {
          if (!confirm("Delete this employee permanently?")) return;
          try {
            await C.api("/api/employees/" + btn.getAttribute("data-del"), { method: "DELETE" });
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
