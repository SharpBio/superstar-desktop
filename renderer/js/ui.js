/* Shared UI helpers: escaping, toasts, modals, drawers, rings, formatting. */
(function () {
  window.SS = window.SS || {};
  const SS = window.SS;
  const icon = window.SSIcon;

  const STATUS_META = {
    pending: { label: "等待中", badge: "", icon: "clock" },
    running: { label: "进行中", badge: "badge--accent", icon: "activity" },
    success: { label: "已完成", badge: "badge--success", icon: "check-circle" },
    partial: { label: "部分完成", badge: "badge--warning", icon: "alert-circle" },
    failed: { label: "失败", badge: "badge--danger", icon: "alert-circle" },
    skipped: { label: "已跳过", badge: "", icon: "chevron-right" },
    cancelled: { label: "已停止", badge: "badge--warning", icon: "stop" },
    not_open: { label: "未开放", badge: "badge--warning", icon: "lock" },
  };

  function esc(value) {
    return String(value === undefined || value === null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDuration(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function timeAgo(timestamp) {
    if (!timestamp) return "刚刚";
    const seconds = Math.max(0, Math.floor(Date.now() / 1000 - Number(timestamp)));
    if (seconds < 60) return "刚刚";
    if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`;
    return `${Math.floor(seconds / 86400)} 天前`;
  }

  function formatDate(date) {
    const d = date instanceof Date ? date : new Date(date);
    const week = ["日", "一", "二", "三", "四", "五", "六"][d.getDay()];
    return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${week}`;
  }

  function greeting() {
    const h = new Date().getHours();
    if (h < 5) return "夜深了";
    if (h < 11) return "早上好";
    if (h < 14) return "中午好";
    if (h < 18) return "下午好";
    return "晚上好";
  }

  function initials(title) {
    const text = String(title || "").replace(/[\s·•—\-_/\\()（）\[\]【】]/g, "");
    if (!text) return "SS";
    return Array.from(text).slice(0, 2).join("");
  }

  function avatarText(name) {
    const text = String(name || "").trim();
    if (!text) return "学";
    if (/^[\d*]+$/.test(text)) return "学";
    return Array.from(text).slice(0, 1).join("").toUpperCase();
  }

  function statusMeta(status) {
    return STATUS_META[status] || { label: status || "未知", badge: "", icon: "dot" };
  }

  let ringCounter = 0;
  function ring(percent, size = 132, stroke = 9, label = "COMPLETED") {
    const id = "ringGrad" + ++ringCounter;
    const p = Math.max(0, Math.min(100, Number(percent) || 0));
    const radius = (size - stroke) / 2;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference * (1 - p / 100);
    return `<div class="ring" style="width:${size}px;height:${size}px">
      <svg width="${size}" height="${size}">
        <defs><linearGradient id="${id}" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#7c5cff"/><stop offset="55%" stop-color="#6d8bff"/><stop offset="100%" stop-color="#22d3ee"/>
        </linearGradient></defs>
        <circle class="ring__track" cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke-width="${stroke}"/>
        <circle class="ring__value" cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="url(#${id})"
          stroke-width="${stroke}" stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"/>
      </svg>
      <div class="ring__center">
        <div class="ring__num">${Math.round(p)}<span style="font-size:0.5em;font-weight:600">%</span></div>
        <div class="ring__unit">${esc(label)}</div>
      </div>
    </div>`;
  }

  function toast(options) {
    const opts = typeof options === "string" ? { message: options } : options || {};
    const type = opts.type || "info";
    const titleMap = { success: "操作成功", error: "出现问题", warning: "请注意", info: "提示" };
    const iconMap = { success: "check-circle", error: "alert-circle", warning: "alert-triangle", info: "info" };
    const root = document.getElementById("toast-root");
    if (!root) return;
    const node = document.createElement("div");
    node.className = `toast toast--${type}`;
    node.innerHTML = `
      <div class="toast__icon">${icon(iconMap[type] || "info", 17)}</div>
      <div class="toast__body">
        <div class="toast__title">${esc(opts.title || titleMap[type] || "提示")}</div>
        ${opts.message ? `<div class="toast__msg">${esc(opts.message)}</div>` : ""}
      </div>
      <div class="toast__bar" style="animation-duration:${opts.duration || 4000}ms"></div>`;
    root.appendChild(node);
    const remove = () => {
      if (!node.isConnected) return;
      node.classList.add("is-out");
      setTimeout(() => node.remove(), 260);
    };
    const timer = setTimeout(remove, opts.duration || 4000);
    node.addEventListener("click", () => {
      clearTimeout(timer);
      remove();
    });
  }

  function overlayRoot() {
    return document.getElementById("modal-root");
  }

  function closeModal() {
    const root = overlayRoot();
    if (!root) return;
    root.innerHTML = "";
    document.body.style.overflow = "";
  }

  function openModal(options) {
    const root = overlayRoot();
    if (!root) return;
    const opts = options || {};
    root.innerHTML = `
      <div class="overlay" data-overlay>
        <div class="modal ${opts.wide ? "modal--wide" : ""}" role="dialog" aria-modal="true">
          <div class="modal__head">
            <div>
              <div class="modal__title">${esc(opts.title || "")}</div>
              ${opts.sub ? `<div class="modal__sub">${esc(opts.sub)}</div>` : ""}
            </div>
            <button class="icon-btn" data-close title="关闭">${icon("x", 17)}</button>
          </div>
          <div class="modal__body">${opts.body || ""}</div>
          ${opts.footer === null ? "" : `<div class="modal__foot">${opts.footer || `<button class="btn" data-close>关闭</button>`}</div>`}
        </div>
      </div>`;
    document.body.style.overflow = "hidden";
    root.querySelectorAll("[data-close]").forEach((btn) => btn.addEventListener("click", closeModal));
    root.querySelector("[data-overlay]").addEventListener("click", (event) => {
      if (event.target.hasAttribute("data-overlay")) closeModal();
    });
    if (typeof opts.onMount === "function") opts.onMount(root.querySelector(".modal"));
    return root;
  }

  function openDrawer(options) {
    const root = overlayRoot();
    if (!root) return;
    const opts = options || {};
    root.innerHTML = `
      <div class="drawer-overlay" data-overlay>
        <aside class="drawer" role="dialog" aria-modal="true">
          <div class="drawer__head">
            <div style="min-width:0">
              <div class="modal__title">${esc(opts.title || "")}</div>
              ${opts.sub ? `<div class="modal__sub">${esc(opts.sub)}</div>` : ""}
            </div>
            <button class="icon-btn" data-close title="关闭">${icon("x", 17)}</button>
          </div>
          <div class="drawer__body">${opts.body || ""}</div>
          ${opts.footer === null ? "" : `<div class="drawer__foot">${opts.footer || `<button class="btn" data-close>关闭</button>`}</div>`}
        </aside>
      </div>`;
    document.body.style.overflow = "hidden";
    root.querySelectorAll("[data-close]").forEach((btn) => btn.addEventListener("click", closeModal));
    root.querySelector("[data-overlay]").addEventListener("click", (event) => {
      if (event.target.hasAttribute("data-overlay")) closeModal();
    });
    if (typeof opts.onMount === "function") opts.onMount(root.querySelector(".drawer"));
    return root;
  }

  function confirmDialog(options) {
    const opts = typeof options === "string" ? { message: options } : options || {};
    return new Promise((resolve) => {
      openModal({
        title: opts.title || "确认操作",
        sub: opts.sub || "",
        body: `<div style="font-size:13px;color:var(--text-2);line-height:1.7">${esc(opts.message || "确定要继续吗？")}</div>`,
        footer: `
          <button class="btn" data-cancel>取消</button>
          <button class="btn ${opts.danger ? "btn--danger" : "btn--primary"}" data-ok>${esc(opts.confirmText || "确定")}</button>`,
        onMount(modal) {
          modal.querySelector("[data-cancel]").addEventListener("click", () => {
            closeModal();
            resolve(false);
          });
          modal.querySelector("[data-ok]").addEventListener("click", () => {
            closeModal();
            resolve(true);
          });
        },
      });
    });
  }

  function debounce(fn, wait) {
    let timer;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait || 250);
    };
  }

  function formatNumber(value, digits = 0) {
    return Number(value || 0).toLocaleString("zh-CN", {
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    });
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1024 / 1024).toFixed(2)} MB`;
  }

  function levelClass(level) {
    const lv = String(level || "INFO").toUpperCase();
    return `log-level--${["TRACE", "DEBUG", "INFO", "SUCCESS", "WARNING", "ERROR", "CRITICAL"].includes(lv) ? lv : "INFO"}`;
  }

  function logLine(entry) {
    const msg = esc(entry.message || "");
    return `<div class="log-line">
      <span class="log-time">${esc(entry.timeText || "")}</span>
      <span class="log-level ${levelClass(entry.level)}">${esc(String(entry.level || "INFO").toUpperCase())}</span>
      <span class="log-msg">${msg}</span>
    </div>`;
  }

  function logHtml(entries, emptyText) {
    if (!entries || !entries.length) {
      return `<div class="empty" style="padding:24px 12px"><div class="empty__sub">${esc(emptyText || "暂无日志")}</div></div>`;
    }
    return entries.map(logLine).join("");
  }

  function toggleRow(title, desc, checked, attrs) {
    return `<div class="setting-row">
      <div><div class="setting-row__label">${esc(title)}</div>${desc ? `<div class="setting-row__desc">${esc(desc)}</div>` : ""}</div>
      <label class="toggle"><input type="checkbox" ${checked ? "checked" : ""} ${attrs || ""}><span class="track"></span></label>
    </div>`;
  }

  function emptyState(title, sub, iconName) {
    return `<div class="empty">
      <div class="empty__icon">${icon(iconName || "sparkles", 26)}</div>
      <div class="empty__title">${esc(title)}</div>
      ${sub ? `<div class="empty__sub">${esc(sub)}</div>` : ""}
    </div>`;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast({ type: "success", message: "已复制到剪贴板" });
      return true;
    } catch (_) {
      toast({ type: "error", message: "复制失败，请手动选择复制" });
      return false;
    }
  }

  function closeAll() {
    closeModal();
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeModal();
  });

  Object.assign(SS, {
    esc,
    formatDuration,
    timeAgo,
    formatDate,
    greeting,
    initials,
    avatarText,
    statusMeta,
    ring,
    toast,
    openModal,
    openDrawer,
    closeModal,
    closeAll,
    confirm: confirmDialog,
    debounce,
    formatNumber,
    formatBytes,
    levelClass,
    logLine,
    logHtml,
    toggleRow,
    emptyState,
    copyText,
  });
})();