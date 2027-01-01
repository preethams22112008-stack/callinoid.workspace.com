/* Microsoft Teams-Inspired 3-Section Chat (DMs, Groups, Departments, Real-Time WebSocket) */
window.CallinoidChat = (function () {
  const C = window.Callinoid;
  const EMOJIS = ["👍", "❤️", "😊", "🎉", "✅", "🔥", "👀", "🙏", "💡", "⚡", "📌", "📎", "😂", "🚀", "👏", "❗"];

  let socket = null;
  let rooms = [];
  let colleagues = [];
  let departments = [];
  let activeRoomId = null;
  let activeInfo = null;
  let messages = [];
  let rightCollapsed = false;
  let mobileRoomOpen = false;
  let replyTo = null;
  let editingMsg = null;
  let convSearch = "";
  let msgSearch = "";
  let typingTimer = null;
  let lastTypingSent = 0;

  function initials(name) {
    if (!name) return "?";
    return name.trim().split(/\s+/).slice(0, 2).map(function (p) { return p[0].toUpperCase(); }).join("");
  }

  function avatarHtml(name, photo, isOnline, small) {
    const inner = photo
      ? '<img src="' + C.esc(photo) + '" alt="" />'
      : C.esc(initials(name));
    const dot = isOnline === undefined ? "" : '<span class="presence-dot' + (isOnline ? " online" : "") + '"></span>';
    return '<div class="avatar' + (small ? " sm" : "") + '">' + inner + dot + '</div>';
  }

  function cleanup() {
    if (socket) {
      try { socket.close(); } catch (e) {}
      socket = null;
    }
  }

  function connectSocket(roomId) {
    cleanup();
    const url = C.wsUrl("/api/chat/ws/" + roomId + "?token=" + encodeURIComponent(C.getToken()));
    try {
      socket = new WebSocket(url);
      socket.onmessage = function (ev) {
        try {
          const data = JSON.parse(ev.data);
          handleSocketEvent(data);
        } catch (e) {}
      };
    } catch (e) {}
  }

  function handleSocketEvent(ev) {
    if (ev.type === "typing") {
      if (C.currentUser && ev.user_id !== C.currentUser.id) {
        const bar = document.getElementById("chat-typing-bar");
        if (bar) {
          bar.textContent = ev.user_name + " is typing...";
          clearTimeout(typingTimer);
          typingTimer = setTimeout(function () { bar.textContent = ""; }, 2600);
        }
      }
      return;
    }
    if (ev.type === "read") {
      if (C.currentUser && ev.user_id !== C.currentUser.id) {
        messages.forEach(function (m) {
          if (m.sender_id === C.currentUser.id) m.read_by_count = Math.max(1, m.read_by_count || 0);
        });
        renderStream();
      }
      return;
    }
    if (ev.type === "edit") {
      messages = messages.map(function (m) { return m.id === ev.id ? ev : m; });
      renderStream();
      return;
    }
    if (ev.type === "delete") {
      messages = messages.map(function (m) {
        if (m.id === ev.id) {
          return Object.assign({}, m, { is_deleted: true, content: "", attachment_file_id: null, attachment_name: null, is_pinned: false });
        }
        return m;
      });
      renderStream();
      loadRoomInfo(activeRoomId);
      return;
    }
    if (ev.type === "pin") {
      messages = messages.map(function (m) {
        return m.id === ev.id ? Object.assign({}, m, { is_pinned: ev.is_pinned }) : m;
      });
      renderStream();
      loadRoomInfo(activeRoomId);
      return;
    }
    // New message
    if (!messages.some(function (m) { return m.id === ev.id; })) {
      messages.push(ev);
      renderStream();
      if (socket && socket.readyState === WebSocket.OPEN && C.currentUser && ev.sender_id !== C.currentUser.id) {
        socket.send(JSON.stringify({ type: "read" }));
      }
    }
  }

  async function loadRooms() {
    rooms = await C.api("/api/chat/rooms");
  }

  async function loadRoomInfo(roomId) {
    if (!roomId) return;
    try {
      activeInfo = await C.api("/api/chat/rooms/" + roomId + "/info");
      renderRightPanel();
    } catch (e) {}
  }

  async function openRoom(roomId) {
    activeRoomId = roomId;
    mobileRoomOpen = true;
    replyTo = null;
    editingMsg = null;
    msgSearch = "";
    const wrap = document.getElementById("teams-chat-wrap");
    if (wrap) wrap.classList.add("mobile-room-open");
    renderLeftList();
    renderHeader();
    renderReplyBanner();
    try {
      messages = await C.api("/api/chat/rooms/" + roomId + "/messages");
      renderStream();
      connectSocket(roomId);
      loadRoomInfo(roomId);
      rooms = rooms.map(function (r) { return r.id === roomId ? Object.assign({}, r, { unread_count: 0 }) : r; });
      renderLeftList();
    } catch (err) {
      window.showBanner(err.message, "err");
    }
  }

  function renderLeftList() {
    const el = document.getElementById("chat-rooms-list");
    if (!el) return;
    const q = convSearch.trim().toLowerCase();
    const filtered = rooms.filter(function (r) {
      return !q || r.name.toLowerCase().indexOf(q) !== -1 || (r.last_message || "").toLowerCase().indexOf(q) !== -1;
    });

    const dms = filtered.filter(function (r) { return r.room_type === "direct"; });
    const groups = filtered.filter(function (r) { return r.room_type === "group"; });
    const depts = filtered.filter(function (r) { return r.room_type === "department"; });

    function block(title, list) {
      if (!list.length) return "";
      let h = '<div class="chat-cat-label">' + title + '</div>';
      list.forEach(function (r) {
        const isOnline = r.peer ? r.peer.is_online : undefined;
        const photo = r.peer ? r.peer.profile_photo : "";
        const badge = r.unread_count > 0 ? '<span class="badge-count">' + r.unread_count + '</span>' : '';
        h += '<button class="room-item' + (r.id === activeRoomId ? " active" : "") + '" data-rid="' + r.id + '">';
        h += avatarHtml(r.name, photo, isOnline, true);
        h += '<div class="room-meta"><div class="room-name">' + C.esc(r.name) + '</div><div class="room-preview">' + C.esc(r.last_message || "No messages yet") + '</div></div>';
        h += badge + '</button>';
      });
      return h;
    }

    el.innerHTML = block("Direct Messages", dms) + block("Group Chats", groups) + block("Teams & Departments", depts) || '<div style="padding:14px;color:var(--text-muted);font-size:12px;">No conversations found. Click + New to start one.</div>';
    el.querySelectorAll("[data-rid]").forEach(function (b) {
      b.addEventListener("click", function () { openRoom(Number(b.getAttribute("data-rid"))); });
    });
  }

  function renderHeader() {
    const el = document.getElementById("chat-center-header");
    if (!el) return;
    const room = rooms.find(function (r) { return r.id === activeRoomId; });
    if (!room) {
      el.innerHTML = '<div><strong>Select a conversation</strong></div>';
      return;
    }
    const statusText = room.peer
      ? (room.peer.is_online ? "Online" : "Offline") + (room.peer.designation ? " • " + room.peer.designation : "")
      : (room.room_type === "department" ? "Department Team Channel" : "Group Conversation");

    el.innerHTML =
      '<div class="row-gap" style="min-width:0;">' +
        '<button class="btn btn-secondary btn-sm chat-back-btn" id="btn-chat-back" type="button">Back</button>' +
        avatarHtml(room.name, room.peer ? room.peer.profile_photo : "", room.peer ? room.peer.is_online : undefined, true) +
        '<div style="min-width:0;"><div style="font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + C.esc(room.name) + '</div><div style="font-size:11px;color:var(--text-muted);">' + C.esc(statusText) + '</div></div>' +
      '</div>' +
      '<div class="row-gap">' +
        '<input class="input" id="chat-msg-search" placeholder="Search chat..." value="' + C.esc(msgSearch) + '" style="width:140px;padding:5px 8px;font-size:12px;" />' +
        '<button class="btn btn-secondary btn-sm" id="btn-toggle-right" type="button">' + (rightCollapsed ? "Info" : "Hide Info") + '</button>' +
      '</div>';

    document.getElementById("btn-chat-back").addEventListener("click", function () {
      mobileRoomOpen = false;
      document.getElementById("teams-chat-wrap").classList.remove("mobile-room-open");
    });
    document.getElementById("btn-toggle-right").addEventListener("click", function () {
      rightCollapsed = !rightCollapsed;
      document.getElementById("teams-chat-wrap").classList.toggle("right-collapsed", rightCollapsed);
      renderHeader();
    });
    document.getElementById("chat-msg-search").addEventListener("keydown", async function (e) {
      if (e.key === "Enter") {
        msgSearch = e.target.value;
        messages = await C.api("/api/chat/rooms/" + activeRoomId + "/messages?q=" + encodeURIComponent(msgSearch));
        renderStream();
      }
    });
  }

  function renderStream() {
    const box = document.getElementById("chat-stream");
    if (!box) return;
    if (!messages.length) {
      box.innerHTML = '<div style="margin:auto;color:var(--text-muted);font-size:13px;">No messages yet. Say hello!</div>';
      return;
    }
    let html = "";
    messages.forEach(function (m) {
      const mine = C.currentUser && m.sender_id === C.currentUser.id;
      html += '<div class="t-msg' + (mine ? " mine" : "") + '">';
      if (!mine) html += avatarHtml(m.sender_name, m.sender_photo, undefined, true);
      html += '<div><div class="t-msg-bubble' + (m.is_important && !m.is_deleted ? " important" : "") + '">';
      html += '<div class="t-msg-head"><strong>' + C.esc(mine ? "You" : m.sender_name) + '</strong><span>' + C.esc(C.formatTime(m.created_at)) + '</span>' + (m.is_pinned ? '<span class="pill pill-accent" style="font-size:9px;padding:0 5px;">Pinned</span>' : '') + (m.is_important && !m.is_deleted ? '<span class="pill pill-err" style="font-size:9px;padding:0 5px;">Important</span>' : '') + '</div>';
      if (m.reply_preview && !m.is_deleted) {
        html += '<div class="t-reply-quote"><strong>' + C.esc(m.reply_preview.sender_name) + ':</strong> ' + C.esc(m.reply_preview.content) + '</div>';
      }
      if (m.is_deleted) {
        html += '<div class="t-msg-body deleted">This message was deleted.</div>';
      } else {
        html += '<div class="t-msg-body">' + C.esc(m.content) + '</div>';
        if (m.attachment_file_id) {
          html += '<button class="btn btn-secondary btn-sm" style="margin-top:6px;" data-att="' + m.attachment_file_id + '" data-name="' + C.esc(m.attachment_name || "file") + '">📎 ' + C.esc(m.attachment_name || "Attachment") + '</button>';
        }
      }
      html += '<div class="t-msg-foot">';
      if (m.is_edited && !m.is_deleted) html += '<span>(edited)</span>';
      if (mine && !m.is_deleted) html += '<span>' + (m.read_by_count > 0 ? "✓✓ Seen" : "✓ Sent") + '</span>';
      html += '</div></div>';
      if (!m.is_deleted) {
        html += '<div class="t-msg-actions">';
        html += '<button class="icon-action" data-reply="' + m.id + '">Reply</button>';
        html += '<button class="icon-action" data-pin="' + m.id + '">' + (m.is_pinned ? "Unpin" : "Pin") + '</button>';
        if (mine) html += '<button class="icon-action" data-edit="' + m.id + '">Edit</button>';
        if (mine || (C.currentUser && C.currentUser.role === "admin")) html += '<button class="icon-action" data-del="' + m.id + '">Delete</button>';
        html += '</div>';
      }
      html += '</div></div>';
    });
    box.innerHTML = html;
    box.scrollTop = box.scrollHeight;

    box.querySelectorAll("[data-att]").forEach(function (b) {
      b.addEventListener("click", function () { C.downloadWithAuth(b.getAttribute("data-att"), b.getAttribute("data-name")); });
    });
    box.querySelectorAll("[data-reply]").forEach(function (b) {
      b.addEventListener("click", function () {
        const id = Number(b.getAttribute("data-reply"));
        replyTo = messages.find(function (x) { return x.id === id; }) || null;
        editingMsg = null;
        renderReplyBanner();
        document.getElementById("chat-input").focus();
      });
    });
    box.querySelectorAll("[data-edit]").forEach(function (b) {
      b.addEventListener("click", function () {
        const id = Number(b.getAttribute("data-edit"));
        editingMsg = messages.find(function (x) { return x.id === id; }) || null;
        replyTo = null;
        if (editingMsg) document.getElementById("chat-input").value = editingMsg.content;
        renderReplyBanner();
        document.getElementById("chat-input").focus();
      });
    });
    box.querySelectorAll("[data-pin]").forEach(function (b) {
      b.addEventListener("click", async function () {
        await C.api("/api/chat/messages/" + b.getAttribute("data-pin") + "/pin", { method: "POST" });
      });
    });
    box.querySelectorAll("[data-del]").forEach(function (b) {
      b.addEventListener("click", async function () {
        if (!confirm("Delete this message?")) return;
        await C.api("/api/chat/messages/" + b.getAttribute("data-del"), { method: "DELETE" });
      });
    });
  }

  function renderReplyBanner() {
    const el = document.getElementById("chat-reply-banner");
    if (!el) return;
    if (editingMsg) {
      el.className = "reply-banner";
      el.innerHTML = '<span>Editing message: <strong>' + C.esc(editingMsg.content.slice(0, 60)) + '</strong></span><button class="icon-action" id="cancel-reply">Cancel</button>';
      document.getElementById("cancel-reply").addEventListener("click", function () {
        editingMsg = null;
        document.getElementById("chat-input").value = "";
        renderReplyBanner();
      });
    } else if (replyTo) {
      el.className = "reply-banner";
      el.innerHTML = '<span>Replying to <strong>' + C.esc(replyTo.sender_name) + '</strong>: ' + C.esc(replyTo.content.slice(0, 60)) + '</span><button class="icon-action" id="cancel-reply">Cancel</button>';
      document.getElementById("cancel-reply").addEventListener("click", function () {
        replyTo = null;
        renderReplyBanner();
      });
    } else {
      el.className = "hidden";
      el.innerHTML = "";
    }
  }

  function renderRightPanel() {
    const el = document.getElementById("chat-right");
    if (!el) return;
    if (!activeInfo) {
      el.innerHTML = '<div style="color:var(--text-muted);font-size:12px;">Select a conversation to view details.</div>';
      return;
    }
    let html = '<div class="right-sec"><h4>Conversation Info</h4>';
    if (activeInfo.room_type !== "direct") {
      html += '<div class="row-gap" style="margin-bottom:6px;"><input class="input" id="rn-name" value="' + C.esc(activeInfo.name) + '" style="font-size:12px;padding:5px 8px;" /><button class="btn btn-secondary btn-sm" id="btn-rn-save">Save</button></div>';
      html += '<textarea id="rn-desc" rows="2" placeholder="Description..." style="font-size:12px;">' + C.esc(activeInfo.description || "") + '</textarea>';
    } else {
      html += '<div style="font-size:12px;color:var(--text-muted);">Private 1-to-1 encrypted conversation.</div>';
    }
    html += '</div>';

    html += '<div class="right-sec"><h4>Members (' + activeInfo.members.length + ')</h4>';
    activeInfo.members.forEach(function (m) {
      html += '<div class="member-row">' + avatarHtml(m.full_name, m.profile_photo, m.is_online, true) + '<div><div style="font-weight:600;">' + C.esc(m.full_name) + '</div><div style="font-size:10px;color:var(--text-muted);">' + C.esc(m.designation || m.role) + '</div></div></div>';
    });
    html += '</div>';

    html += '<div class="right-sec"><h4>Pinned Messages (' + activeInfo.pinned_messages.length + ')</h4>';
    if (!activeInfo.pinned_messages.length) {
      html += '<div style="font-size:11px;color:var(--text-muted);">No pinned messages.</div>';
    } else {
      activeInfo.pinned_messages.forEach(function (p) {
        html += '<div class="t-reply-quote"><strong>' + C.esc(p.sender_name) + ':</strong> ' + C.esc(p.content.slice(0, 80)) + '</div>';
      });
    }
    html += '</div>';

    html += '<div class="right-sec"><h4>Shared Files (' + activeInfo.shared_files.length + ')</h4>';
    if (!activeInfo.shared_files.length) {
      html += '<div style="font-size:11px;color:var(--text-muted);">No shared files yet.</div>';
    } else {
      activeInfo.shared_files.forEach(function (f) {
        html += '<button class="btn btn-secondary btn-sm" style="width:100%;justify-content:flex-start;margin-bottom:4px;" data-sf="' + f.id + '" data-sfn="' + C.esc(f.original_name) + '">📎 ' + C.esc(f.original_name) + '</button>';
      });
    }
    html += '</div>';
    el.innerHTML = html;

    const saveBtn = document.getElementById("btn-rn-save");
    if (saveBtn) {
      saveBtn.addEventListener("click", async function () {
        await C.api("/api/chat/rooms/" + activeInfo.id, {
          method: "PUT",
          body: JSON.stringify({
            name: document.getElementById("rn-name").value,
            description: document.getElementById("rn-desc").value,
          }),
        });
        window.showBanner("Conversation updated", "ok");
        await loadRooms();
        renderLeftList();
        renderHeader();
      });
    }
    el.querySelectorAll("[data-sf]").forEach(function (b) {
      b.addEventListener("click", function () { C.downloadWithAuth(b.getAttribute("data-sf"), b.getAttribute("data-sfn")); });
    });
  }

  function openNewChatModal() {
    const bd = document.createElement("div");
    bd.className = "modal-backdrop";
    const colOpts = colleagues.filter(function (u) { return C.currentUser && u.id !== C.currentUser.id; }).map(function (u) {
      return '<div class="member-row" style="justify-content:space-between;"><div class="row-gap">' + avatarHtml(u.full_name, u.profile_photo, u.is_online, true) + '<div><strong>' + C.esc(u.full_name) + '</strong><div style="font-size:11px;color:var(--text-muted);">' + C.esc(u.designation || u.email) + '</div></div></div><button class="btn btn-primary btn-sm" data-dm="' + u.id + '">Message</button></div>';
    }).join("");
    const deptOpts = departments.map(function (d) { return '<option value="' + d.id + '">' + C.esc(d.name) + '</option>'; }).join("");

    bd.innerHTML =
      '<div class="modal-box">' +
        '<div class="row-gap" style="justify-content:space-between;margin-bottom:10px;"><h3>Start New Conversation</h3><button class="btn btn-secondary btn-sm" id="modal-close">Close</button></div>' +
        '<h4 style="font-size:11px;text-transform:uppercase;color:var(--text-muted);margin-bottom:6px;">Direct Message a Colleague</h4>' +
        '<div style="max-height:170px;overflow-y:auto;margin-bottom:14px;">' + (colOpts || '<div style="font-size:12px;color:var(--text-muted);">No other employees yet.</div>') + '</div>' +
        '<hr style="border-color:var(--border);margin:12px 0;" />' +
        '<h4 style="font-size:11px;text-transform:uppercase;color:var(--text-muted);margin-bottom:6px;">Create Group or Department Channel</h4>' +
        '<form id="new-grp-form" style="display:flex;flex-direction:column;gap:8px;">' +
          '<input class="input" id="ng-name" required placeholder="Channel or group name" />' +
          '<select id="ng-type"><option value="group">Group Chat</option><option value="department">Department Team Channel</option></select>' +
          '<select id="ng-dept"><option value="">No specific department</option>' + deptOpts + '</select>' +
          '<button class="btn btn-primary btn-sm" type="submit">Create Channel</button>' +
        '</form>' +
      '</div>';

    document.body.appendChild(bd);
    document.getElementById("modal-close").addEventListener("click", function () { bd.remove(); });
    bd.querySelectorAll("[data-dm]").forEach(function (b) {
      b.addEventListener("click", async function () {
        const res = await C.api("/api/chat/dm/" + b.getAttribute("data-dm"), { method: "POST" });
        bd.remove();
        await loadRooms();
        openRoom(res.id);
      });
    });
    document.getElementById("new-grp-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      const dVal = document.getElementById("ng-dept").value;
      const res = await C.api("/api/chat/rooms", {
        method: "POST",
        body: JSON.stringify({
          name: document.getElementById("ng-name").value,
          room_type: document.getElementById("ng-type").value,
          department_id: dVal ? Number(dVal) : null,
        }),
      });
      bd.remove();
      await loadRooms();
      openRoom(res.id);
    });
  }

  async function render(root) {
    cleanup();
    try {
      const results = await Promise.all([
        C.api("/api/chat/rooms"),
        C.api("/api/employees?page=1&page_size=100"),
        C.api("/api/departments"),
      ]);
      rooms = results[0];
      colleagues = results[1].items || [];
      departments = results[2] || [];
      if (!activeRoomId && rooms.length) activeRoomId = rooms[0].id;

      root.innerHTML =
        '<div class="teams-chat' + (rightCollapsed ? " right-collapsed" : "") + (mobileRoomOpen ? " mobile-room-open" : "") + '" id="teams-chat-wrap">' +
          '<div class="chat-left">' +
            '<div class="chat-left-header"><strong>Chats &amp; Teams</strong><button class="btn btn-primary btn-sm" id="btn-new-chat" type="button">+ New</button></div>' +
            '<div class="chat-left-search"><input class="input" id="conv-search" placeholder="Search conversations..." value="' + C.esc(convSearch) + '" style="padding:6px 10px;font-size:12px;" /></div>' +
            '<div class="chat-rooms-scroll" id="chat-rooms-list"></div>' +
          '</div>' +
          '<div class="chat-center">' +
            '<div class="chat-center-header" id="chat-center-header"></div>' +
            '<div class="chat-stream" id="chat-stream"></div>' +
            '<div class="typing-bar" id="chat-typing-bar"></div>' +
            '<div id="chat-reply-banner" class="hidden"></div>' +
            '<form class="chat-composer" id="chat-composer">' +
              '<button type="button" class="btn btn-secondary btn-sm" id="btn-emoji" title="Emoji">😊</button>' +
              '<label class="btn btn-secondary btn-sm" style="cursor:pointer;" title="Attach file">📎<input type="file" id="chat-file-in" class="hidden" /></label>' +
              '<label style="font-size:11px;display:flex;align-items:center;gap:3px;color:var(--text-muted);" title="Mark important (triggers email alerts)"><input type="checkbox" id="chat-imp" />!</label>' +
              '<input class="input" id="chat-input" placeholder="Type a message..." style="flex:1;" autocomplete="off" />' +
              '<button class="btn btn-primary btn-sm" type="submit">Send</button>' +
              '<div class="emoji-popover hidden" id="emoji-pop">' + EMOJIS.map(function (em) { return '<button type="button" class="emoji-btn" data-em="' + em + '">' + em + '</button>'; }).join("") + '</div>' +
            '</form>' +
          '</div>' +
          '<div class="chat-right" id="chat-right"></div>' +
        '</div>';

      renderLeftList();
      if (activeRoomId) await openRoom(activeRoomId);

      document.getElementById("btn-new-chat").addEventListener("click", openNewChatModal);
      document.getElementById("conv-search").addEventListener("input", function (e) {
        convSearch = e.target.value;
        renderLeftList();
      });

      const pop = document.getElementById("emoji-pop");
      document.getElementById("btn-emoji").addEventListener("click", function () {
        pop.classList.toggle("hidden");
      });
      pop.querySelectorAll("[data-em]").forEach(function (eb) {
        eb.addEventListener("click", function () {
          const inp = document.getElementById("chat-input");
          inp.value += eb.getAttribute("data-em");
          pop.classList.add("hidden");
          inp.focus();
        });
      });

      document.getElementById("chat-input").addEventListener("input", function () {
        const now = Date.now();
        if (socket && socket.readyState === WebSocket.OPEN && now - lastTypingSent > 1800) {
          socket.send(JSON.stringify({ type: "typing" }));
          lastTypingSent = now;
        }
      });

      document.getElementById("chat-file-in").addEventListener("change", async function (e) {
        const f = e.target.files[0];
        if (!f || !activeRoomId) return;
        const form = new FormData();
        form.append("file", f);
        form.append("is_shared", "false");
        form.append("description", "Shared in chat");
        try {
          const up = await C.api("/api/files/upload", { method: "POST", body: form });
          await C.api("/api/chat/rooms/" + activeRoomId + "/messages", {
            method: "POST",
            body: JSON.stringify({ content: "Shared file: " + up.original_name, attachment_file_id: up.id }),
          });
          loadRoomInfo(activeRoomId);
        } catch (err) {
          window.showBanner(err.message, "err");
        }
        e.target.value = "";
      });

      document.getElementById("chat-composer").addEventListener("submit", async function (e) {
        e.preventDefault();
        const inp = document.getElementById("chat-input");
        const text = inp.value.trim();
        if (!text || !activeRoomId) return;
        inp.value = "";

        if (editingMsg) {
          try {
            await C.api("/api/chat/messages/" + editingMsg.id, {
              method: "PUT",
              body: JSON.stringify({ content: text }),
            });
            editingMsg = null;
            renderReplyBanner();
          } catch (err) { window.showBanner(err.message, "err"); }
          return;
        }

        const important = document.getElementById("chat-imp").checked;
        document.getElementById("chat-imp").checked = false;
        const payload = {
          type: "message",
          content: text,
          reply_to_id: replyTo ? replyTo.id : null,
          is_important: important,
        };
        replyTo = null;
        renderReplyBanner();

        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify(payload));
        } else {
          const msg = await C.api("/api/chat/rooms/" + activeRoomId + "/messages", {
            method: "POST",
            body: JSON.stringify(payload),
          });
          if (!messages.some(function (m) { return m.id === msg.id; })) {
            messages.push(msg);
            renderStream();
          }
        }
      });
    } catch (err) {
      root.innerHTML = '<div class="alert alert-error">' + C.esc(err.message) + '</div>';
    }
  }

  return { render: render, cleanup: cleanup };
})();
