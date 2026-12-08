/* ==========================================================================
   Standar Pelayanan KPPBC TMP C Bontang 2026 — Simplified Table-First Controller
   ========================================================================== */
(() => {
  "use strict";

  const DATA = window.SP_DATA;
  if (!DATA || !Array.isArray(DATA.services)) {
    console.error("SP_DATA tidak ditemukan. Pastikan data.js dimuat sebelum app.js.");
    return;
  }

  const WA_KONSULTASI = "6282154901850";

  function buildWhatsAppUrl(text) {
    const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    const encoded = encodeURIComponent(text);
    return isMobile
      ? `https://wa.me/${WA_KONSULTASI}?text=${encoded}`
      : `https://web.whatsapp.com/send?phone=${WA_KONSULTASI}&text=${encoded}`;
  }
  let lastHandoffText = "";
  let feedbackSeq = 0;

  const state = {
    tab: "layanan",
    cluster: "all",
    unit: "all",
    status: "all",
    q: "",
    sortKey: "no",
    sortDir: "asc",
    expandedRows: new Set(),
    activeServiceNo: null,
    paletteIndex: 0,
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normalizeText(str) {
    return String(str ?? "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  let toastTimer;
  function showToast(msg) {
    const toast = $("#toast");
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 3200);
  }

  async function copyText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg || "Disalin ke clipboard.");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(successMsg || "Disalin ke clipboard.");
    }
  }

  function statusBadgeHtml(service) {
    if (service.status_code === "unggulan") {
      return `<span class="status-pill status-pill-gold"><span class="status-dot" aria-hidden="true"></span>${escapeHtml(service.status_public)}</span>`;
    }
    return `<span class="status-pill status-pill-neutral"><span class="status-dot" aria-hidden="true"></span>${escapeHtml(service.status_public)}</span>`;
  }

  /* ------------------------------------------------------------------------
     Structured Legal/SOP Numbering & Cascading Sub-Alignment Formatter
     ------------------------------------------------------------------------ */
  function formatStructuredText(text) {
    const rawLines = String(text ?? "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (rawLines.length === 0) return "";

    let lastAlpha = "";
    let level2Type = ""; // "alpha" | "numParen"
    let level3Type = ""; // "roman" | "numParen" | "alphaParen"
    let inNumberedList = false;

    const htmlParts = rawLines.map((line, idx) => {
      const nextLine = rawLines[idx + 1] || "";

      // Special note line (Catatan jam layanan)
      if (/^catatan\s+jam\s+layanan\s*:/i.test(line)) {
        const idxColon = line.indexOf(":");
        const head = line.slice(0, idxColon + 1);
        const rest = line.slice(idxColon + 1).trim();
        return `<div class="sp-note"><strong>${escapeHtml(head)}</strong> ${escapeHtml(rest)}</div>`;
      }

      // Level 1: 1. / 2. / 3.
      let m = line.match(/^(\d+\.)\s+(.*)$/);
      if (m) {
        inNumberedList = true;
        lastAlpha = "";
        level2Type = "";
        level3Type = "";
        return `<div class="sp-item sp-lvl-1"><span class="sp-marker">${escapeHtml(m[1])}</span><span class="sp-body">${escapeHtml(m[2])}</span></div>`;
      }

      // Roman sub-numbering (i., ii., iii., iv., v., vi.)
      m = line.match(/^(i{1,3}|iv|vi{0,3})\.\s+(.*)$/i);
      if (m) {
        const tok = m[1].toLowerCase();
        const isRoman =
          tok !== "i" ||
          (lastAlpha !== "h" && /^ii\.\s+/i.test(nextLine));
        if (isRoman) {
          level3Type = "roman";
          return `<div class="sp-item sp-lvl-3"><span class="sp-marker">${escapeHtml(m[1])}.</span><span class="sp-body">${escapeHtml(m[2])}</span></div>`;
        }
      }

      // Level 2: a. / b. / c.
      m = line.match(/^([a-z])\.\s+(.*)$/);
      if (m) {
        lastAlpha = m[1];
        level2Type = "alpha";
        level3Type = "";
        return `<div class="sp-item sp-lvl-2"><span class="sp-marker">${escapeHtml(m[1])}.</span><span class="sp-body">${escapeHtml(m[2])}</span></div>`;
      }

      // Sub-numbering: 1) / 2)
      m = line.match(/^(\d+\))\s+(.*)$/);
      if (m) {
        const cls = level2Type === "alpha" ? "sp-lvl-3" : inNumberedList ? "sp-lvl-2" : "sp-lvl-1";
        if (level2Type === "alpha") level3Type = "numParen";
        else level2Type = "numParen";
        return `<div class="sp-item ${cls}"><span class="sp-marker">${escapeHtml(m[1])}</span><span class="sp-body">${escapeHtml(m[2])}</span></div>`;
      }

      // Sub-numbering: a) / b)
      m = line.match(/^([a-z]\))\s+(.*)$/);
      if (m) {
        let cls = "sp-lvl-2";
        if (level3Type === "numParen") cls = "sp-lvl-4";
        else if (level2Type === "alpha" || level2Type === "numParen") cls = "sp-lvl-3";
        return `<div class="sp-item ${cls}"><span class="sp-marker">${escapeHtml(m[1])}</span><span class="sp-body">${escapeHtml(m[2])}</span></div>`;
      }

      // Dash / bullet: - / – / •
      m = line.match(/^[-–•]\s+(.*)$/);
      if (m) {
        let cls = "sp-lvl-1";
        if (level3Type) cls = "sp-lvl-4";
        else if (level2Type) cls = "sp-lvl-3";
        else if (inNumberedList) cls = "sp-lvl-2";
        return `<div class="sp-item ${cls}"><span class="sp-marker">–</span><span class="sp-body">${escapeHtml(m[1])}</span></div>`;
      }

      // Plain continuation or standalone paragraph
      if (inNumberedList) {
        return `<div class="sp-cont-1">${escapeHtml(line)}</div>`;
      }
      return `<p class="sp-para">${escapeHtml(line)}</p>`;
    });

    return `<div class="sp-doc">${htmlParts.join("")}</div>`;
  }

  /* ------------------------------------------------------------------------
     Modern Web Guidance: Top-Layer Exit Animation & Light Dismiss Fallbacks
     ------------------------------------------------------------------------ */
  let supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
      return false;
    }
    const probe = document.createElement("div");
    probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = "none";
    supportsDisplayTransition = getComputedStyle(probe).display === "block";
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay();
  }

  async function closeTopLayer(dialog, returnValue) {
    if (!dialog || !dialog.open) return;
    if (!supportsTopLayerExit()) {
      dialog.setAttribute("data-closing", "");
      const animations = dialog.getAnimations ? dialog.getAnimations({ subtree: true }) : [];
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 400)),
        ]);
      }
      if (!dialog.hasAttribute("data-closing")) return;
      dialog.removeAttribute("data-closing");
    }
    dialog.close(returnValue);
  }

  function setupDialogFallbacks() {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    for (const dialog of $$("dialog")) {
      dialog.addEventListener("cancel", (event) => {
        if (!supportsTopLayerExit()) {
          event.preventDefault();
          closeTopLayer(dialog);
        }
      });

      if (!("closedBy" in HTMLDialogElement.prototype) && dialog.getAttribute("closedby") === "any") {
        let pressedOutside = false;
        dialog.addEventListener("pointerdown", (e) => {
          pressedOutside = outside(e, dialog);
        });
        dialog.addEventListener("pointerup", (e) => {
          if (pressedOutside && outside(e, dialog)) {
            closeTopLayer(dialog);
          }
        });
      }
    }
  }

  /* ------------------------------------------------------------------------
     Dark Mode Toggle (2-State System / Override)
     ------------------------------------------------------------------------ */
  function setupThemeToggle() {
    const meta = document.querySelector('meta[name="color-scheme"]');
    const btns = ["#theme-toggle", "#btn-embed-theme"].map((s) => $(s)).filter(Boolean);
    if (!meta || btns.length === 0) return;

    const getSystemDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;
    const getRenderedDark = () => {
      if (meta.content === "dark") return true;
      if (meta.content === "light") return false;
      return getSystemDark();
    };

    const handleToggle = () => {
      const targetDark = !getRenderedDark();
      const target = targetDark ? "dark" : "light";
      const systemIsDark = getSystemDark();

      try {
        if (targetDark === systemIsDark) {
          localStorage.removeItem("color-scheme");
          meta.content = "light dark";
        } else {
          localStorage.setItem("color-scheme", target);
          meta.content = target;
        }
      } catch {
        meta.content = target;
      }
    };

    btns.forEach((btn) => btn.addEventListener("click", handleToggle));

    window.addEventListener("storage", (e) => {
      if (e.key === "color-scheme") {
        meta.content = e.newValue === "light" || e.newValue === "dark" ? e.newValue : "light dark";
      }
    });
  }

  /* ------------------------------------------------------------------------
     URL State Sync
     ------------------------------------------------------------------------ */
  function syncUrl() {
    const params = new URLSearchParams();
    if (document.documentElement.classList.contains("is-embed")) params.set("embed", "1");
    if (state.tab !== "layanan") params.set("tab", state.tab);
    if (state.cluster !== "all") params.set("cluster", state.cluster);
    if (state.unit !== "all") params.set("unit", state.unit);
    if (state.status !== "all") params.set("status", state.status);
    if (state.q.trim()) params.set("q", state.q.trim());
    if (state.activeServiceNo) params.set("service", String(state.activeServiceNo));

    const qs = params.toString();
    const targetUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    try {
      history.replaceState(null, "", targetUrl);
    } catch {
      // Ignore in restricted environments
    }
  }

  function hydrateFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (tab && ["layanan", "masukan", "info"].includes(tab)) {
      state.tab = tab;
    }
    if (params.get("cluster")) state.cluster = params.get("cluster");
    if (params.get("unit")) state.unit = params.get("unit");
    if (params.get("status")) state.status = params.get("status");
    if (params.get("q")) state.q = params.get("q");
    const svc = parseInt(params.get("service") || "", 10);
    if (svc >= 1 && svc <= 60) state.activeServiceNo = svc;
  }

  /* ------------------------------------------------------------------------
     Tabs Controller (3 Tabs)
     ------------------------------------------------------------------------ */
  const TAB_MAP = {
    layanan: { tabId: "tab-layanan", panelId: "panel-layanan" },
    masukan: { tabId: "tab-masukan", panelId: "panel-masukan" },
    info: { tabId: "tab-info", panelId: "panel-info" },
  };

  function selectTab(tabKey, { focusTab = false, scrollIntoView = false } = {}) {
    if (!TAB_MAP[tabKey]) return;
    state.tab = tabKey;

    for (const [key, ids] of Object.entries(TAB_MAP)) {
      const tabBtn = document.getElementById(ids.tabId);
      const panel = document.getElementById(ids.panelId);
      const isSelected = key === tabKey;

      tabBtn.setAttribute("aria-selected", isSelected ? "true" : "false");
      tabBtn.toggleAttribute("focusgroupstart", isSelected);

      if (isSelected) {
        panel.removeAttribute("hidden");
        panel.setAttribute("tabindex", "0");
      } else {
        panel.setAttribute("hidden", "until-found");
        panel.removeAttribute("tabindex");
      }
    }

    const activeBtn = document.getElementById(TAB_MAP[tabKey].tabId);
    if (scrollIntoView && activeBtn) {
      activeBtn.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    if (focusTab && activeBtn) {
      activeBtn.focus();
    }
    syncUrl();
  }

  function setupTabs() {
    const tabs = $$('[role="tab"]');
    tabs.forEach((btn, idx) => {
      btn.addEventListener("click", () => selectTab(btn.dataset.tab, { scrollIntoView: true }));
      btn.addEventListener("keydown", (e) => {
        let nextIdx = null;
        if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
        else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
        else if (e.key === "Home") nextIdx = 0;
        else if (e.key === "End") nextIdx = tabs.length - 1;
        if (nextIdx !== null) {
          e.preventDefault();
          selectTab(tabs[nextIdx].dataset.tab, { focusTab: true, scrollIntoView: true });
        }
      });
    });

    for (const [key, ids] of Object.entries(TAB_MAP)) {
      const panel = document.getElementById(ids.panelId);
      panel.addEventListener("beforematch", () => selectTab(key, { scrollIntoView: true }));
    }
  }

  /* ------------------------------------------------------------------------
     Populate Selectors & Info Tab
     ------------------------------------------------------------------------ */
  function renderInitialStaticData() {
    const clusterOpts = DATA.clusters
      .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.label)} (${c.count})</option>`)
      .join("");
    $("#filter-cluster").insertAdjacentHTML("beforeend", clusterOpts);

    const unitOptions = DATA.units
      .map((u) => `<option value="${escapeHtml(u.name)}">${escapeHtml(u.short)} (${u.count})</option>`)
      .join("");
    $("#filter-unit").insertAdjacentHTML("beforeend", unitOptions);

    const fkpSelect = $("#fkp-layanan");
    const svcOpts = DATA.services
      .map((s) => `<option value="${s.no}">${s.kode} — ${escapeHtml(s.nama)} (${escapeHtml(s.unit_short)})</option>`)
      .join("");
    fkpSelect.insertAdjacentHTML("beforeend", svcOpts);

    $("#official-channels-list").innerHTML = DATA.channels_official
      .map(
        (ch, i) => `
          <div class="channel-row">
            <div>
              <div class="channel-row-title">${escapeHtml(ch.nama)} <span class="meta-pill">${escapeHtml(ch.tipe)}</span></div>
              <div class="channel-row-detail">${escapeHtml(ch.detail)}</div>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-copy-channel="${i}">Salin</button>
          </div>
        `
      )
      .join("");

    $("#diktum-list").innerHTML = DATA.diktum
      .map(
        (d) => `
          <div class="diktum-item">
            <strong>${escapeHtml(d.label)}</strong>
            <p>${escapeHtml(d.isi)}</p>
          </div>
        `
      )
      .join("");
  }

  /* ------------------------------------------------------------------------
     Expandable Table Filtering, Sorting & Rendering
     ------------------------------------------------------------------------ */
  function getFilteredRows() {
    const nq = normalizeText(state.q.trim());
    const rows = DATA.services.filter((s) => {
      if (state.cluster !== "all" && s.klaster_id !== state.cluster) return false;
      if (state.unit !== "all" && s.unit !== state.unit) return false;
      if (state.status !== "all" && s.status_code !== state.status) return false;
      if (nq) {
        const h = normalizeText(
          `${s.kode} ${s.no} ${s.nama} ${s.kategori} ${s.unit} ${s.unit_short} ${s.sla_short} ${s.kanal.join(" ")} ${s.service_delivery.persyaratan} ${s.service_delivery.produk} ${s.komparasi.sumber_kep}`
        );
        if (!h.includes(nq)) return false;
      }
      return true;
    });

    const dir = state.sortDir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (state.sortKey === "no") return (a.no - b.no) * dir;
      if (state.sortKey === "nama") return a.nama.localeCompare(b.nama, "id") * dir;
      if (state.sortKey === "unit") return a.unit_short.localeCompare(b.unit_short, "id") * dir;
      if (state.sortKey === "status") return a.status_public.localeCompare(b.status_public, "id") * dir;
      return 0;
    });
    return rows;
  }

  function buildExpandRowHtml(s) {
    const isUnggulan = s.status_code === "unggulan";
    const sd = s.service_delivery;
    const km = s.komparasi;
    const channelsHtml = s.kanal.map((k) => `<span class="channel-chip">${escapeHtml(k)}</span>`).join("");

    return `
      <tr class="expand-row" data-expand-for="${s.no}">
        <td colspan="5">
          <div class="expand-drawer ${isUnggulan ? "is-unggulan" : ""}">
            <div class="expand-facts">
              <div>
                <span class="fact-item-label">Jangka Waktu Lengkap</span>
                <div class="fact-item-val">${formatStructuredText(km.waktu_bontang_clean || km.waktu_bontang)}</div>
              </div>
              <div>
                <span class="fact-item-label">Mulai Hitung → Output Selesai</span>
                <span class="fact-item-val">${escapeHtml(km.waktu_mulai)} → <strong>${escapeHtml(km.waktu_selesai)}</strong></span>
              </div>
              <div>
                <span class="fact-item-label">Biaya &amp; Produk Layanan</span>
                <span class="fact-item-val"><strong>Rp 0</strong> (Bebas Biaya) · ${escapeHtml(sd.produk.split("\n")[0].replace(/^\d+\.\s*/, ""))}</span>
              </div>
            </div>

            <div class="expand-cols">
              <div class="expand-box">
                <h4>1. Persyaratan Pelayanan</h4>
                ${formatStructuredText(sd.persyaratan)}
              </div>
              <div class="expand-box">
                <h4>2. Sistem, Mekanisme &amp; Prosedur</h4>
                ${formatStructuredText(sd.prosedur)}
              </div>
            </div>

            <div class="expand-footer">
              <div class="expand-channels">
                <span class="meta-pill">${escapeHtml(s.unit)}</span>
                ${channelsHtml}
              </div>
              <div class="dialog-action-group">
                <button type="button" class="btn btn-secondary btn-sm" data-open-service="${s.no}">Buka 14 Komponen &amp; Cetak</button>
                <button type="button" class="btn btn-primary btn-sm" data-feedback-for="${s.no}">Beri Masukan untuk Layanan Ini</button>
              </div>
            </div>
          </div>
        </td>
      </tr>
    `;
  }

  function updateExpandAllButton(rows) {
    const btn = $("#btn-toggle-expand-all");
    if (!btn) return;
    if (rows.length === 0) {
      btn.disabled = true;
      btn.textContent = "Buka Semua";
      return;
    }
    btn.disabled = false;
    const allExpanded = rows.every((s) => state.expandedRows.has(s.no));
    btn.textContent = allExpanded ? "Kecilkan Semua" : "Buka Semua";
  }

  function renderTable() {
    $$("[data-status-filter]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.statusFilter === state.status);
    });
    $("#filter-cluster").value = state.cluster;
    $("#filter-unit").value = state.unit;
    if ($("#table-search").value !== state.q) $("#table-search").value = state.q;

    const hasActiveFilter =
      state.cluster !== "all" ||
      state.unit !== "all" ||
      state.status !== "all" ||
      state.q.trim() !== "";
    $("#btn-reset-filters").hidden = !hasActiveFilter;

    $$(".sort-btn").forEach((btn) => {
      const key = btn.dataset.sort;
      const ind = btn.querySelector(".sort-ind");
      if (key === state.sortKey) {
        btn.setAttribute("aria-sort", state.sortDir === "asc" ? "ascending" : "descending");
        if (ind) ind.textContent = state.sortDir === "asc" ? "↑" : "↓";
      } else {
        btn.setAttribute("aria-sort", "none");
        if (ind) ind.textContent = "↕";
      }
    });

    const rows = getFilteredRows();
    $("#table-count").textContent = `Menampilkan ${rows.length} dari ${DATA.stats.total} layanan · Klik baris untuk buka/kecilkan ringkasan`;
    updateExpandAllButton(rows);

    const tbody = $("#services-tbody");
    const wrapper = $(".table-wrapper");
    if (rows.length === 0) {
      tbody.innerHTML = "";
      wrapper.hidden = true;
      $("#table-empty").hidden = false;
      return;
    }

    wrapper.hidden = false;
    $("#table-empty").hidden = true;

    tbody.innerHTML = rows
      .map((s) => {
        const expanded = state.expandedRows.has(s.no);
        const mainRow = `
          <tr class="service-row ${expanded ? "is-expanded" : ""}" data-service-row="${s.no}">
            <th scope="row">
              <div class="row-no-cell">
                <button type="button" class="expand-toggle" data-toggle-row="${s.no}" aria-expanded="${expanded ? "true" : "false"}" aria-label="${expanded ? "Kecilkan" : "Buka"} ringkasan ${escapeHtml(s.kode)} ${escapeHtml(s.nama)}">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
                </button>
                <span class="code-badge">${escapeHtml(s.kode)}</span>
              </div>
            </th>
            <td>
              <div class="td-title">${escapeHtml(s.nama)}</div>
              <div class="td-sub">${s.status_code === "unggulan" ? `<span class="inline-unggulan-tag">★ Unggulan</span> · ` : ""}${escapeHtml(s.kategori)} · ${escapeHtml(s.unit_short)}</div>
            </td>
            <td class="hide-mobile-col">${escapeHtml(s.unit_short)}</td>
            <td>
              <div class="td-sla-wrap">
                <span class="sla-main-text tabular-nums">${escapeHtml(s.sla_short)}</span>
                ${statusBadgeHtml(s)}
              </div>
            </td>
            <td>
              <div class="row-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-open-service="${s.no}">Detail</button>
                <button type="button" class="btn btn-ghost btn-sm hide-sm" data-feedback-for="${s.no}">Masukan</button>
              </div>
            </td>
          </tr>
        `;
        return expanded ? mainRow + buildExpandRowHtml(s) : mainRow;
      })
      .join("");
  }

  function toggleSingleRow(no) {
    const num = Number(no);
    const service = DATA.services.find((s) => s.no === num);
    if (!service) return;

    const tbody = $("#services-tbody");
    const mainRow = tbody.querySelector(`tr[data-service-row="${num}"]`);
    const toggleBtn = mainRow?.querySelector(`[data-toggle-row="${num}"]`);
    const existingExpand = tbody.querySelector(`tr[data-expand-for="${num}"]`);

    if (state.expandedRows.has(num)) {
      state.expandedRows.delete(num);
      mainRow?.classList.remove("is-expanded");
      if (toggleBtn) toggleBtn.setAttribute("aria-expanded", "false");
      existingExpand?.remove();
    } else {
      state.expandedRows.add(num);
      mainRow?.classList.add("is-expanded");
      if (toggleBtn) toggleBtn.setAttribute("aria-expanded", "true");
      if (mainRow && !existingExpand) {
        mainRow.insertAdjacentHTML("afterend", buildExpandRowHtml(service));
      }
    }
    updateExpandAllButton(getFilteredRows());
  }

  function resetAllFilters() {
    state.cluster = "all";
    state.unit = "all";
    state.status = "all";
    state.q = "";
    renderTable();
    syncUrl();
  }

  /* ------------------------------------------------------------------------
     Service Detail Modal (14 Components Lampiran II)
     ------------------------------------------------------------------------ */
  function openServiceDetail(no) {
    const service = DATA.services.find((s) => s.no === Number(no));
    if (!service) return;

    state.activeServiceNo = service.no;
    syncUrl();

    $("#detail-code").textContent = service.kode;
    $("#detail-status").outerHTML = `<span id="detail-status">${statusBadgeHtml(service)}</span>`;
    $("#detail-title").textContent = service.nama;
    const submetaEl = $("#detail-submeta");
    if (submetaEl) {
      submetaEl.textContent = `${service.unit_short} · ${service.kategori}`;
      submetaEl.title = `${service.unit} — ${service.kategori}`;
    }

    const sd = service.service_delivery;
    const mfg = service.manufacturing;
    const km = service.komparasi;

    const chevronSvg = `<svg class="comp-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>`;
    const renderDetailItem = (title, content, { open = false, full = false } = {}) => `
      <details class="comp-details ${full ? "comp-card-full" : ""}" ${open ? "open" : ""}>
        <summary>
          <span>${escapeHtml(title)}</span>
          ${chevronSvg}
        </summary>
        <div class="comp-details-body">
          ${formatStructuredText(content)}
        </div>
      </details>
    `;

    $("#detail-body").innerHTML = `
      <section class="sla-compare-panel" aria-label="Ringkasan norma waktu dan alur layanan">
        <div class="sla-col sla-col-bontang">
          <div class="sla-col-label">Norma Waktu Layanan</div>
          <div class="sla-col-text">${formatStructuredText(km.waktu_bontang_clean || km.waktu_bontang)}</div>
        </div>
        <div class="sla-col">
          <div class="sla-col-label">Biaya &amp; Klasifikasi</div>
          <div class="sla-col-text"><strong>Rp 0 (Tidak dipungut biaya pelayanan)</strong><br>${escapeHtml(service.status_public)} · ${escapeHtml(km.sumber_kep)}</div>
        </div>
        <div class="sla-flow-meta">
          <div><strong>Mulai Hitung:</strong> ${escapeHtml(km.waktu_mulai)}</div>
          <div><strong>Output Selesai:</strong> ${escapeHtml(km.waktu_selesai)}</div>
          <div><strong>Kanal Tersedia:</strong> ${escapeHtml(service.kanal.join(", "))}</div>
        </div>
      </section>

      <div class="detail-toolbar-row">
        <span class="td-sub">Klik judul komponen untuk membuka atau menyembunyikan uraian</span>
        <button type="button" id="btn-toggle-all-comp" class="btn btn-secondary btn-sm">Buka Semua 14 Komponen</button>
      </div>

      <section aria-labelledby="sd-heading" data-comp-group="sd">
        <div class="comp-section-head">
          <h2 id="sd-heading" class="comp-section-title">A. Komponen Penyampaian Layanan (Service Delivery — 1 s.d. 6)</h2>
          <button type="button" id="btn-toggle-sd" class="btn btn-ghost btn-sm">Tutup Semua</button>
        </div>
        <div class="comp-grid">
          ${renderDetailItem("1. Persyaratan Pelayanan", sd.persyaratan, { open: true, full: true })}
          ${renderDetailItem("2. Sistem, Mekanisme, dan Prosedur", sd.prosedur, { open: true, full: true })}
          ${renderDetailItem("3. Jangka Waktu Penyelesaian", sd.jangka_waktu, { open: true })}
          ${renderDetailItem("4. Biaya / Tarif", sd.biaya, { open: true })}
          ${renderDetailItem("5. Produk Pelayanan", sd.produk, { open: true })}
          ${renderDetailItem("6. Penanganan Pengaduan, Saran, dan Masukan", sd.pengaduan, { open: true })}
        </div>
      </section>

      <section aria-labelledby="mfg-heading" data-comp-group="mfg">
        <div class="comp-section-head">
          <h2 id="mfg-heading" class="comp-section-title">B. Komponen Pengelolaan Internal (Manufacturing — 7 s.d. 14)</h2>
          <button type="button" id="btn-toggle-mfg" class="btn btn-ghost btn-sm">Buka Semua</button>
        </div>
        <div class="comp-grid">
          ${renderDetailItem("7. Dasar Hukum", mfg.dasar_hukum, { full: true })}
          ${renderDetailItem("8. Sarana, Prasarana, dan/atau Fasilitas (Termasuk Ramah Kelompok Rentan)", mfg.sarana, { full: true })}
          ${renderDetailItem("9. Kompetensi Pelaksana", mfg.kompetensi)}
          ${renderDetailItem("10. Pengawasan Internal", mfg.pengawasan)}
          ${renderDetailItem("11. Jumlah Pelaksana", mfg.jumlah_pelaksana)}
          ${renderDetailItem("12. Jaminan Pelayanan", mfg.jaminan_pelayanan)}
          ${renderDetailItem("13. Jaminan Keamanan dan Keselamatan Pelayanan", mfg.jaminan_keamanan)}
          ${renderDetailItem("14. Evaluasi Kinerja Pelaksana", mfg.evaluasi)}
        </div>
      </section>
    `;

    $("#btn-prev-service").disabled = service.no <= 1;
    $("#btn-next-service").disabled = service.no >= DATA.services.length;

    const syncDetailToggleLabels = () => {
      const detailBody = $("#detail-body");
      const sdItems = $$('[data-comp-group="sd"] .comp-details', detailBody);
      const mfgItems = $$('[data-comp-group="mfg"] .comp-details', detailBody);
      const allItems = [...sdItems, ...mfgItems];

      const btnSd = $("#btn-toggle-sd");
      const btnMfg = $("#btn-toggle-mfg");
      const btnAll = $("#btn-toggle-all-comp");

      if (btnSd) btnSd.textContent = sdItems.every((d) => d.open) ? "Tutup Semua" : "Buka Semua";
      if (btnMfg) btnMfg.textContent = mfgItems.every((d) => d.open) ? "Tutup Semua" : "Buka Semua";
      if (btnAll) btnAll.textContent = allItems.every((d) => d.open) ? "Tutup Semua 14 Komponen" : "Buka Semua 14 Komponen";
    };

    $("#btn-toggle-sd")?.addEventListener("click", () => {
      const items = $$('[data-comp-group="sd"] .comp-details', $("#detail-body"));
      const shouldOpen = items.some((d) => !d.open);
      items.forEach((d) => (d.open = shouldOpen));
      syncDetailToggleLabels();
    });

    $("#btn-toggle-mfg")?.addEventListener("click", () => {
      const items = $$('[data-comp-group="mfg"] .comp-details', $("#detail-body"));
      const shouldOpen = items.some((d) => !d.open);
      items.forEach((d) => (d.open = shouldOpen));
      syncDetailToggleLabels();
    });

    $("#btn-toggle-all-comp")?.addEventListener("click", () => {
      const items = $$(".comp-details", $("#detail-body"));
      const shouldOpen = items.some((d) => !d.open);
      items.forEach((d) => (d.open = shouldOpen));
      syncDetailToggleLabels();
    });

    $$(".comp-details", $("#detail-body")).forEach((d) => {
      d.addEventListener("toggle", syncDetailToggleLabels);
    });

    const dialog = $("#service-detail-dialog");
    if (!dialog.open) {
      dialog.showModal();
    }
    $("#detail-body").scrollTop = 0;
  }

  /* ------------------------------------------------------------------------
     Quick Search Palette (Ctrl+K)
     ------------------------------------------------------------------------ */
  function renderPaletteResults(query) {
    const nq = normalizeText(query.trim());
    const matches = nq
      ? DATA.services
          .filter((s) =>
            normalizeText(`${s.kode} ${s.nama} ${s.kategori} ${s.unit_short} ${s.sla_short}`).includes(nq)
          )
          .slice(0, 12)
      : DATA.services.slice(0, 10);

    state.paletteIndex = 0;
    const container = $("#palette-results");
    if (matches.length === 0) {
      container.innerHTML = `<div class="palette-empty">Tidak ditemukan layanan untuk "${escapeHtml(query)}".</div>`;
      return;
    }

    container.innerHTML = matches
      .map(
        (s, idx) => `
          <button type="button" class="palette-item ${idx === 0 ? "is-selected" : ""}" role="option" data-palette-no="${s.no}">
            <span class="palette-item-main">
              <span class="code-badge">${escapeHtml(s.kode)}</span>
              <span class="palette-item-title">${escapeHtml(s.nama)}</span>
            </span>
            <span class="meta-pill">${escapeHtml(s.sla_short)}</span>
          </button>
        `
      )
      .join("");
  }

  function setupPalette() {
    const dialog = $("#search-palette-dialog");
    const input = $("#palette-input");
    const results = $("#palette-results");

    const openPalette = () => {
      input.value = "";
      renderPaletteResults("");
      if (!dialog.open) dialog.showModal();
      input.focus();
    };

    $("#btn-open-palette").addEventListener("click", openPalette);
    $("#btn-embed-palette")?.addEventListener("click", openPalette);
    $("#btn-close-palette").addEventListener("click", () => closeTopLayer(dialog));

    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openPalette();
      }
    });

    input.addEventListener("input", () => renderPaletteResults(input.value));

    input.addEventListener("keydown", (e) => {
      const items = $$(".palette-item", results);
      if (items.length === 0) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        state.paletteIndex = (state.paletteIndex + 1) % items.length;
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        state.paletteIndex = (state.paletteIndex - 1 + items.length) % items.length;
      } else if (e.key === "Enter") {
        e.preventDefault();
        const no = items[state.paletteIndex]?.dataset.paletteNo;
        if (no) {
          closeTopLayer(dialog);
          openServiceDetail(no);
        }
        return;
      }
      items.forEach((el, i) => el.classList.toggle("is-selected", i === state.paletteIndex));
      items[state.paletteIndex]?.scrollIntoView({ block: "nearest" });
    });

    results.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-palette-no]");
      if (btn) {
        closeTopLayer(dialog);
        openServiceDetail(btn.dataset.paletteNo);
      }
    });
  }

  /* ------------------------------------------------------------------------
     Feedback Form Validation & Ledger
     ------------------------------------------------------------------------ */
  function setupAccessibleFormValidation(form) {
    const linkError = (el, shown) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const ids = (el.getAttribute("aria-describedby") || "")
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) el.setAttribute("aria-describedby", ids.join(" "));
      else el.removeAttribute("aria-describedby");
    };

    const announcer = document.createElement("div");
    announcer.setAttribute("aria-live", "polite");
    announcer.classList.add("visually-hidden");
    document.body.append(announcer);

    let announceTimer;
    let announcedField;
    const flagged = new WeakSet();
    const announced = new WeakSet();
    const dirtyState = new WeakMap();
    const supportsUserInvalid = window.CSS?.supports?.("selector(:user-invalid)");

    const spokenText = (node) => {
      const copy = node.cloneNode(true);
      copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
      copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => n.replaceWith(`${n.getAttribute("aria-label")}: `));
      return copy.textContent.replace(/\s+/g, " ").trim();
    };

    const announceError = (el) => {
      const error = document.getElementById(el.dataset.error);
      if (!error) return;
      const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : "";
      clearTimeout(announceTimer);
      announcer.textContent = "";
      announcedField = el;
      announceTimer = setTimeout(() => {
        announcer.textContent = label + spokenText(error);
      }, 450);
    };

    const syncAria = (el, announce = false) => {
      if (!el.matches?.("input, select, textarea") || !el.dataset?.error) return;
      let invalid = false;
      if (supportsUserInvalid) {
        invalid = el.matches(":user-invalid");
      } else {
        const st = dirtyState.get(el);
        invalid = Boolean(st?.hasBlurred && !el.validity.valid);
        if (st?.hasBlurred) {
          el.classList.toggle("user-invalid-fallback", !el.validity.valid);
          el.classList.toggle("user-valid-fallback", el.validity.valid);
        }
      }

      if (invalid) {
        if (announce && !announced.has(el)) {
          announceError(el);
          announced.add(el);
        }
        el.setAttribute("aria-invalid", "true");
        linkError(el, true);
        flagged.add(el);
      } else if (flagged.has(el) || el.getAttribute("aria-invalid") !== "true") {
        el.setAttribute("aria-invalid", "false");
        linkError(el, false);
        flagged.delete(el);
        announced.delete(el);
        if (announcedField === el) {
          clearTimeout(announceTimer);
          announcer.textContent = "";
        }
      }
    };

    $$("input, select, textarea", form).forEach((el) => {
      if (el.dataset?.error) el.setAttribute("aria-invalid", "false");
    });

    form.addEventListener(
      "blur",
      (e) => {
        const st = dirtyState.get(e.target) || { hasInteracted: false, hasBlurred: false };
        st.hasBlurred = true;
        dirtyState.set(e.target, st);
        syncAria(e.target, true);
      },
      true
    );

    form.addEventListener("input", (e) => {
      const st = dirtyState.get(e.target) || { hasInteracted: false, hasBlurred: false };
      st.hasInteracted = true;
      dirtyState.set(e.target, st);
      if (e.target.hasAttribute("aria-invalid")) syncAria(e.target, false);
    });

    form.addEventListener(
      "change",
      (e) => {
        const st = dirtyState.get(e.target) || { hasInteracted: false, hasBlurred: false };
        st.hasInteracted = true;
        st.hasBlurred = true;
        dirtyState.set(e.target, st);
        syncAria(e.target, true);
      },
      true
    );

    form.addEventListener(
      "invalid",
      (e) => {
        dirtyState.set(e.target, { hasInteracted: true, hasBlurred: true });
        announced.add(e.target);
        syncAria(e.target, false);
      },
      true
    );

    form.addEventListener("reset", () => {
      setTimeout(() => {
        $$("input, select, textarea", form).forEach((el) => {
          dirtyState.delete(el);
          el.classList.remove("user-invalid-fallback", "user-valid-fallback");
          syncAria(el, false);
        });
      });
    });
  }

  function buildHandoffText(item) {
    return [
      `[MASUKAN STANDAR PELAYANAN 2026 - KPPBC TMP C BONTANG]`,
      `Referensi: ${item.ticket}`,
      `Nama: ${item.nama}`,
      `Instansi: ${item.instansi}`,
      `Kategori Pengguna: ${item.unsur}`,
      `Kontak: ${item.kontak || "-"}`,
      `Layanan: ${item.layanan_label}`,
      `Kategori: ${item.jenis}`,
      `Komponen: ${(item.komponen || []).join(", ") || "-"}`,
      `Skor Kejelasan: ${item.rating}/5`,
      `Uraian: ${item.uraian}`,
    ].join("\n");
  }

  function downloadCsv(filename, rows) {
    const csvCell = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const csvContent = "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function setupFeedbackFlow() {
    const form = $("#feedback-form");
    const uraian = $("#fkp-uraian");
    const counter = $("#fkp-char-count");

    setupAccessibleFormValidation(form);

    uraian.addEventListener("input", () => {
      counter.textContent = `${uraian.value.length} / 1000`;
    });

    form.addEventListener("reset", () => {
      setTimeout(() => {
        counter.textContent = "0 / 1000";
      });
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!form.checkValidity()) {
        const firstInvalid = form.querySelector(":invalid");
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      const fd = new FormData(form);
      const layananVal = String(fd.get("layanan") || "UMUM");
      const svcObj = layananVal !== "UMUM" ? DATA.services.find((s) => s.no === Number(layananVal)) : null;
      const layananLabel = svcObj ? `${svcObj.kode} — ${svcObj.nama}` : "Umum (Seluruh Standar Pelayanan)";

      feedbackSeq += 1;
      const now = new Date();
      const timeCode = `${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
      const ticket = `MSK-BTG-2026-${timeCode}-${String(feedbackSeq).padStart(2, "0")}`;

      const item = {
        ticket,
        nama: String(fd.get("nama") || "").trim(),
        instansi: String(fd.get("instansi") || "").trim(),
        unsur: String(fd.get("unsur") || "").trim(),
        kontak: String(fd.get("kontak") || "").trim(),
        layanan_no: layananVal,
        layanan_label: layananLabel,
        jenis: String(fd.get("jenis") || "").trim(),
        komponen: fd.getAll("komponen").map(String),
        rating: Number(fd.get("rating") || 5),
        uraian: String(fd.get("uraian") || "").trim(),
      };

      const msgText = buildHandoffText(item);
      const waUrl = buildWhatsAppUrl(msgText);
      lastHandoffText = msgText;
      window.open(waUrl, "_blank", "noopener");
      $("#last-ticket-code").textContent = ticket;
      $("#btn-send-wa").href = waUrl;
      $("#fkp-success-banner").hidden = false;

      form.reset();
      showToast(`Masukan ${ticket} siap dikirim di WhatsApp.`);
    });

    $("#btn-copy-last").addEventListener("click", () => {
      if (lastHandoffText) copyText(lastHandoffText, "Teks masukan disalin ke clipboard.");
    });
  }

  /* ------------------------------------------------------------------------
     Global Event Wiring
     ------------------------------------------------------------------------ */
  function jumpToFeedback(serviceNo) {
    selectTab("masukan", { scrollIntoView: true });
    if (serviceNo) {
      $("#fkp-layanan").value = String(serviceNo);
    }
    $("#fkp-nama").focus();
  }

  function setupEvents() {
    $("#btn-jump-feedback").addEventListener("click", () => jumpToFeedback(null));
    $("#btn-embed-feedback")?.addEventListener("click", () => jumpToFeedback(null));

    $$("[data-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = btn.dataset.action;
        if (act === "filter-all") {
          selectTab("layanan");
          resetAllFilters();
        } else if (act === "filter-unggulan") {
          selectTab("layanan");
          state.status = "unggulan";
          renderTable();
          syncUrl();
        }
      });
    });

    let searchDebounce;
    $("#table-search").addEventListener("input", (e) => {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        state.q = e.target.value;
        renderTable();
        syncUrl();
      }, 120);
    });

    $$("[data-status-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.status = btn.dataset.statusFilter;
        renderTable();
        syncUrl();
      });
    });

    $("#filter-cluster").addEventListener("change", (e) => {
      state.cluster = e.target.value;
      renderTable();
      syncUrl();
    });

    $("#filter-unit").addEventListener("change", (e) => {
      state.unit = e.target.value;
      renderTable();
      syncUrl();
    });

    $$(".sort-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.sort;
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
        } else {
          state.sortKey = key;
          state.sortDir = "asc";
        }
        renderTable();
      });
    });

    $("#btn-toggle-expand-all").addEventListener("click", () => {
      const rows = getFilteredRows();
      const allExpanded = rows.length > 0 && rows.every((s) => state.expandedRows.has(s.no));
      if (allExpanded) {
        rows.forEach((s) => state.expandedRows.delete(s.no));
      } else {
        rows.forEach((s) => state.expandedRows.add(s.no));
      }
      renderTable();
    });

    $("#btn-export-csv").addEventListener("click", () => {
      const rows = getFilteredRows();
      const header = ["No", "Unit Penyelenggara", "Kategori", "Produk Pelayanan", "Jangka Waktu Layanan", "Klasifikasi", "Mulai Hitung", "Output Selesai", "Dasar Acuan"];
      const body = rows.map((s) => [
        s.kode,
        s.unit,
        s.kategori,
        s.nama,
        s.komparasi.waktu_bontang_clean || s.komparasi.waktu_bontang,
        s.status_public,
        s.komparasi.waktu_mulai,
        s.komparasi.waktu_selesai,
        s.komparasi.sumber_kep,
      ]);
      downloadCsv("Standar-Pelayanan-KPPBC-Bontang-2026.csv", [header, ...body]);
      showToast("Daftar standar layanan CSV berhasil diunduh.");
    });

    $("#btn-reset-filters").addEventListener("click", resetAllFilters);
    $("#btn-empty-reset").addEventListener("click", resetAllFilters);

    // Table row click (expand/collapse) & action buttons
    $("#services-tbody").addEventListener("click", (e) => {
      if (e.target.closest("[data-open-service]") || e.target.closest("[data-feedback-for]")) {
        return; // handled below
      }
      const toggleBtn = e.target.closest("[data-toggle-row]");
      if (toggleBtn) {
        toggleSingleRow(toggleBtn.dataset.toggleRow);
        return;
      }
      const mainRow = e.target.closest("tr[data-service-row]");
      if (mainRow) {
        toggleSingleRow(mainRow.dataset.serviceRow);
      }
    });

    document.addEventListener("click", (e) => {
      const openBtn = e.target.closest("[data-open-service]");
      if (openBtn) {
        openServiceDetail(openBtn.dataset.openService);
        return;
      }
      const fbBtn = e.target.closest("[data-feedback-for]");
      if (fbBtn) {
        jumpToFeedback(fbBtn.dataset.feedbackFor);
        return;
      }
      const copyCh = e.target.closest("[data-copy-channel]");
      if (copyCh) {
        const ch = DATA.channels_official[Number(copyCh.dataset.copyChannel)];
        if (ch) copyText(ch.copy, `${ch.nama} disalin.`);
      }
    });

    const detailDialog = $("#service-detail-dialog");
    $("#btn-close-detail").addEventListener("click", () => closeTopLayer(detailDialog));
    detailDialog.addEventListener("close", () => {
      state.activeServiceNo = null;
      syncUrl();
    });

    $("#btn-prev-service").addEventListener("click", () => {
      if (state.activeServiceNo > 1) openServiceDetail(state.activeServiceNo - 1);
    });
    $("#btn-next-service").addEventListener("click", () => {
      if (state.activeServiceNo < DATA.services.length) openServiceDetail(state.activeServiceNo + 1);
    });
    $("#btn-print-service").addEventListener("click", () => window.print());
    $("#btn-copy-service").addEventListener("click", () => {
      const s = DATA.services.find((x) => x.no === state.activeServiceNo);
      if (!s) return;
      const summary = [
        `${s.kode} ${s.nama}`,
        `Unit: ${s.unit} | Kategori: ${s.kategori}`,
        `Klasifikasi: ${s.status_public}`,
        `Jangka Waktu Layanan: ${s.komparasi.waktu_bontang_clean || s.komparasi.waktu_bontang}`,
        `Biaya: ${s.service_delivery.biaya}`,
        `Persyaratan:\n${s.service_delivery.persyaratan}`,
        `Produk: ${s.service_delivery.produk}`,
      ].join("\n\n");
      copyText(summary, `Ringkasan ${s.kode} disalin ke clipboard.`);
    });
    $("#btn-feedback-service").addEventListener("click", () => {
      const no = state.activeServiceNo;
      closeTopLayer(detailDialog);
      jumpToFeedback(no);
    });
  }

  function init() {
    hydrateFromUrl();
    setupThemeToggle();
    setupDialogFallbacks();
    renderInitialStaticData();
    setupTabs();
    setupPalette();
    setupFeedbackFlow();
    setupEvents();

    selectTab(state.tab);
    renderTable();

    if (state.activeServiceNo) {
      openServiceDetail(state.activeServiceNo);
    }

    if (window.self !== window.top && "ResizeObserver" in window) {
      const notifyHeight = () => {
        window.parent.postMessage(
          { type: "SP_BONTANG_HEIGHT", height: document.documentElement.scrollHeight },
          "*"
        );
      };
      new ResizeObserver(notifyHeight).observe(document.body);
      notifyHeight();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
