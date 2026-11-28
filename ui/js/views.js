/* UIIICRDE v4.0 — view renderers. All text is escaped; evidence content is never
   injected as markup. */
(function (global) {
  "use strict";

  const Bridge = global.UIIICRDE.Bridge;
  const Store = global.UIIICRDE.Store;

  function esc(value) {
    return String(value === undefined || value === null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function bytes(value) {
    const size = Number(value || 0);
    if (size < 1024) return size + " B";
    if (size < 1048576) return (size / 1024).toFixed(1) + " KiB";
    if (size < 1073741824) return (size / 1048576).toFixed(2) + " MiB";
    return (size / 1073741824).toFixed(2) + " GiB";
  }

  function stamp(value) {
    if (!value) return "—";
    return String(value).replace("T", " ").replace("Z", "Z");
  }

  function tierClass(tier) {
    return tier === "DIRECT_OBSERVATION" ? "pill-direct"
      : tier === "EXTERNAL_RECORD" ? "pill-external" : "pill-hypothesis";
  }

  function statusPill(status) {
    if (status === "FUNCTIONAL") return '<span class="pill pill-ok">FUNCTIONAL</span>';
    if (status === "PARTIAL") return '<span class="pill pill-warn">PARTIAL</span>';
    return '<span class="pill pill-locked">LOCKED · 423</span>';
  }

  function emptyState(mark, title, detail) {
    return '<div class="empty"><div class="empty-mark">' + esc(mark) + "</div><h3>" + esc(title) +
      "</h3><p class='small'>" + esc(detail) + "</p></div>";
  }

  function caseSummaryHtml(record) {
    if (!record) {
      return '<p class="muted small">No case selected. Create a case to begin an evidence chain.</p>';
    }
    return '<div class="case-summary">' +
      '<div class="case-summary-row"><span>Case id</span><span>' + esc(record.id) + "</span></div>" +
      '<div class="case-summary-row"><span>Classification</span><span>' + esc(record.classification) + "</span></div>" +
      '<div class="case-summary-row"><span>Evidence items</span><span>' + esc(record.evidence_count) + "</span></div>" +
      '<div class="case-summary-row"><span>Review status</span><span>' +
      (record.has_valid_human_review ? "VALID" : "INVALIDATED") + "</span></div>" +
      '<div class="case-summary-row"><span>Opened</span><span>' + esc(stamp(record.created_utc)) + "</span></div>" +
      "</div>";
  }

  /* ---------------- Ctrl+1 · Intake ---------------- */
  function renderIntake() {
    const state = Store.state;
    const record = state.activeCase || Store.activeCase;
    const groups = { DIRECT_OBSERVATION: [], EXTERNAL_RECORD: [], MODEL_HYPOTHESIS: [] };
    for (const finding of state.findings) {
      const bucket = groups[finding.tier] || groups.MODEL_HYPOTHESIS;
      if (bucket.length < 40) bucket.push(finding);
    }
    const column = (tier, label, extra) =>
      '<div class="epistemic-column ' + extra + '"><div class="epistemic-column-head"><span>' + label +
      '</span><span class="count">' + groups[tier].length + "</span></div>" +
      '<div class="epistemic-list">' +
      (groups[tier].length
        ? groups[tier].map((finding) =>
            '<div class="epistemic-entry"><div class="t">' + esc(finding.title) + "</div>" +
            '<div class="v">' + esc(finding.value).slice(0, 220) + "</div>" +
            '<div class="tiny muted">M' + esc(finding.module_id) + " · " + esc(finding.module_name) + "</div></div>").join("")
        : '<p class="hint" style="padding:8px">No findings in this tier.</p>') +
      "</div></div>";

    return '<section class="view" id="view-intake">' +
      '<div class="view-head"><div><span class="eyebrow">Case intake · command center</span>' +
      "<h1>Open a case, ingest evidence, dispatch intelligence.</h1>" +
      "<p>Every artefact is capped at 128 MiB, dual-hashed with SHA-256 and BLAKE3, and appended to the " +
      "custody ledger before any module reads it. New evidence invalidates prior human sign-off automatically.</p></div>" +
      '<div class="view-actions"><button class="btn" id="intake-refresh">Refresh</button>' +
      '<button class="btn btn-primary" id="intake-new">New case</button></div></div>' +

      '<div class="intake-hero">' +
      '<div class="panel"><div class="panel-head"><h2>Evidence intake</h2>' +
      '<span class="pill pill-ghost">' + esc(state.activeCaseId ? "case " + state.activeCaseId.slice(0, 8) : "no case") + "</span></div>" +
      '<div class="panel-body">' +
      '<div class="dropzone" id="dropzone" tabindex="0" role="button" aria-label="Drop evidence files">' +
      "<h3>Drop evidence files</h3><p>JPEG, PNG, WAV, PDF, TXT, PE/ELF, CSV, JSON, ZIP snapshots</p>" +
      '<p class="dropzone-limit">limit 134,217,728 bytes · SHA-256 + BLAKE3 computed locally</p>' +
      '<input type="file" id="file-input" multiple hidden /></div>' +
      '<div class="ingest-list" id="ingest-list"></div>' +
      '<div class="divider"></div>' +
      '<div class="row" style="gap:8px"><input class="input mono" id="path-input" placeholder="…or ingest a local path" style="flex:1" />' +
      '<button class="btn" id="path-ingest">Ingest path</button></div>' +
      '<p class="hint" style="margin-top:8px">Evidence blobs are written read-only by content digest under the local storage root. Nothing leaves this machine.</p>' +
      "</div></div>" +

      '<div class="panel"><div class="panel-head"><h2>Case posture</h2><span class="pill pill-ghost">' +
      esc(record ? record.status : "—") + "</span></div>" +
      '<div class="panel-body">' + caseSummaryHtml(record) +
      '<div class="divider"></div>' +
      '<div class="stack"><span class="eyebrow">Case summary prompt</span>' +
      '<div class="prompt-bar"><textarea id="prompt-input" placeholder="e.g. Extract EXIF and solar shadow geometry from the uploaded photo, decode the linked Discord snowflake, and draft a VerumSeal dossier."></textarea></div>' +
      '<label class="switch tiny muted"><input type="checkbox" id="external-toggle"' +
      (state.allowExternal ? " checked" : "") + ' /><span class="switch-track"></span>Allow external transmission</label>' +
      '<div class="agent-actions"><button class="btn" id="agent-run">AI investigator</button>' +
      '<button class="btn btn-primary" id="orchestrate-run">Run orchestrator</button></div>' +
      '<p class="hint">Venice AI plans, calls tools and reads evidence. The deterministic orchestrator plans, dispatches, then audits.</p>' +
      '<p class="hint mono">' + esc(state.agentSettings.model) + " · " +
      esc(state.agentSettings.reasoning_effort) + " reasoning · web " + esc(state.agentSettings.web_search) + "</p></div>" +
      "</div></div></div>" +

      '<div class="panel"><div class="panel-head"><h2>Epistemic feed</h2>' +
      '<div class="row"><span class="pill pill-direct">direct</span><span class="pill pill-external">external</span>' +
      '<span class="pill pill-hypothesis">hypothesis</span></div></div>' +
      '<div class="panel-body flush"><div class="epistemic-columns">' +
      column("DIRECT_OBSERVATION", "Direct observation", "direct") +
      column("EXTERNAL_RECORD", "External record", "external") +
      column("MODEL_HYPOTHESIS", "Model hypothesis", "hypothesis") +
      "</div></div></div>" +
      "</section>";
  }

  function bindIntake(root) {
    const dropzone = root.querySelector("#dropzone");
    const fileInput = root.querySelector("#file-input");
    if (dropzone) {
      dropzone.addEventListener("click", () => fileInput && fileInput.click());
      dropzone.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); fileInput.click(); }
      });
      for (const type of ["dragenter", "dragover"]) {
        dropzone.addEventListener(type, (event) => { event.preventDefault(); dropzone.classList.add("dragover"); });
      }
      for (const type of ["dragleave", "drop"]) {
        dropzone.addEventListener(type, (event) => { event.preventDefault(); dropzone.classList.remove("dragover"); });
      }
      dropzone.addEventListener("drop", (event) => {
        const files = Array.from(event.dataTransfer.files || []);
        global.UIIICRDE.App.ingestFiles(files);
      });
    }
    if (fileInput) {
      fileInput.addEventListener("change", () => {
        global.UIIICRDE.App.ingestFiles(Array.from(fileInput.files || []));
        fileInput.value = "";
      });
    }
    const pathButton = root.querySelector("#path-ingest");
    if (pathButton) {
      pathButton.addEventListener("click", () => {
        const input = root.querySelector("#path-input");
        global.UIIICRDE.App.ingestPath(input.value.trim());
      });
    }
    const prompt = root.querySelector("#prompt-input");
    const run = root.querySelector("#orchestrate-run");
    if (run) {
      run.addEventListener("click", () => global.UIIICRDE.App.runOrchestrator(prompt.value.trim(), root));
    }
    const agent = root.querySelector("#agent-run");
    if (agent) {
      agent.addEventListener("click", () => global.UIIICRDE.App.investigate(prompt.value.trim(), root));
    }
    const external = root.querySelector("#external-toggle");
    if (external) {
      external.addEventListener("change", () => {
        Store.state.allowExternal = external.checked;
        global.UIIICRDE.App.toast(external.checked ? "External transmission enabled for this session"
          : "External transmission disabled", external.checked ? "warn" : "ok");
      });
    }
    root.querySelector("#intake-new")?.addEventListener("click", () => global.UIIICRDE.App.newCaseModal());
    root.querySelector("#intake-refresh")?.addEventListener("click", () => global.UIIICRDE.App.refreshAll());
  }

  /* ---------------- Ctrl+2 · Modules ---------------- */
  function renderModules() {
    const state = Store.state;
    const disciplines = ["ALL", "GEOINT", "MASINT", "SOCMINT", "FININT", "CYBINT", "HARDINT", "LEGAL"];
    const statuses = ["ALL", "FUNCTIONAL", "PARTIAL", "LOCKED"];
    const visible = state.modules.filter((module) => {
      const disciplineMatch = state.moduleFilter.discipline === "ALL" || module.category === state.moduleFilter.discipline;
      const statusMatch = state.moduleFilter.status === "ALL" ||
        (state.moduleFilter.status === "LOCKED" ? module.status === "LOCKED_HTTP_423" : module.status === state.moduleFilter.status);
      return disciplineMatch && statusMatch;
    });
    const card = (module) => {
      const locked = module.status === "LOCKED_HTTP_423";
      return '<button class="module-card' + (locked ? " locked" : "") + '" data-module="' + module.id + '" type="button">' +
        '<div class="module-card-head"><span class="module-id">M' + String(module.id).padStart(2, "0") + "</span>" +
        statusPill(module.status) + "</div>" +
        '<span class="module-name">' + esc(module.name) + "</span>" +
        '<span class="module-desc">' + esc(module.summary || module.description || "") + "</span>" +
        '<span class="module-foot"><span class="pill pill-ghost">' + esc(module.category) + "</span>" +
        (module.requires_network ? '<span class="pill pill-ghost">net · opt-in</span>' : "") +
        (locked ? '<span class="pill pill-locked">governance</span>' : "") + "</span></button>";
    };
    return '<section class="view" id="view-modules">' +
      '<div class="view-head"><div><span class="eyebrow">55-module intelligence matrix</span>' +
      "<h1>Seven disciplines, one governed bus.</h1>" +
      "<p>Modules 17, 22, 35, 43 and 46 are compiled as locked and return HTTP 423 at the registry, IPC and API " +
      "boundaries. There is no bypass flag, environment variable or prompt that can unlock them.</p></div>" +
      '<div class="view-actions"><button class="btn" id="modules-refresh">Refresh</button></div></div>' +
      '<div class="matrix-toolbar">' +
      '<div class="filters" id="discipline-filters">' +
      disciplines.map((item) => '<button class="filter" data-discipline="' + item + '" aria-pressed="' +
        (state.moduleFilter.discipline === item) + '">' + item + "</button>").join("") + "</div>" +
      '<div class="row-between"><div class="filters" id="status-filters">' +
      statuses.map((item) => '<button class="filter" data-status="' + item + '" aria-pressed="' +
        (state.moduleFilter.status === item) + '">' + item + "</button>").join("") + "</div>" +
      '<div class="matrix-counts"><span>functional <b>' + esc(state.statusCounts.FUNCTIONAL ?? 0) + "</b></span>" +
      "<span>partial <b>" + esc(state.statusCounts.PARTIAL ?? 0) + "</b></span>" +
      "<span>locked <b>" + esc(state.statusCounts.LOCKED_HTTP_423 ?? 0) + "</b></span>" +
      "<span>total <b>" + esc(state.modules.length) + "</b></span></div></div></div>" +
      (visible.length ? '<div class="module-grid">' + visible.map(card).join("") + "</div>"
        : emptyState("000", "No modules match", "Relax the discipline or status filters.")) +
      "</section>";
  }

  function bindModules(root) {
    root.querySelectorAll("[data-discipline]").forEach((button) => {
      button.addEventListener("click", () => {
        Store.state.moduleFilter.discipline = button.dataset.discipline;
        global.UIIICRDE.App.renderCurrentView();
      });
    });
    root.querySelectorAll("[data-status]").forEach((button) => {
      button.addEventListener("click", () => {
        Store.state.moduleFilter.status = button.dataset.status;
        global.UIIICRDE.App.renderCurrentView();
      });
    });
    root.querySelectorAll("[data-module]").forEach((button) => {
      button.addEventListener("click", () => global.UIIICRDE.App.openModule(Number(button.dataset.module)));
    });
    root.querySelector("#modules-refresh")?.addEventListener("click", () => global.UIIICRDE.App.loadModules());
  }

  /* ---------------- Ctrl+3 · Custody ---------------- */
  function renderCustody() {
    const state = Store.state;
    const caseId = state.activeCaseId;
    if (!caseId) {
      return '<section class="view" id="view-custody"><div class="view-head"><div><span class="eyebrow">Custody &amp; evidence</span>' +
        "<h1>Chain of custody</h1></div></div>" +
        emptyState("—", "No active case", "Create or select a case to inspect its evidence ledger.") + "</section>";
    }
    const evidence = state.evidence || [];
    const rows = evidence.map((item, index) =>
      '<tr data-evidence="' + index + '"' + (state.selectedEvidence === index ? ' class="selected"' : "") + ">" +
      '<td><div class="evidence-name"><strong>' + esc(item.original_name) + "</strong><span>" + esc(item.media_type || "application/octet-stream") + "</span></div></td>" +
      '<td class="mono right nowrap">' + esc(bytes(item.byte_size)) + "</td>" +
      '<td><div class="hashline"><b>SHA</b><code title="' + esc(item.sha256) + '">' + esc(item.sha256.slice(0, 18)) + "…</code></div>" +
      '<div class="hashline"><b>B3</b><code title="' + esc(item.blake3) + '">' + esc(item.blake3.slice(0, 18)) + "…</code></div></td>" +
      '<td class="mono tiny">' + esc(stamp(item.ingested_utc)) + "</td></tr>").join("");

    const events = state.custody.length ? state.custody.map((event) =>
      '<div class="timeline-item"><div class="timeline-dot ' + (event.event_type === "HUMAN_REVIEW" ? "ok" : "") + '"></div>' +
      '<div><div class="timeline-title">' + esc(event.event_type.replace(/_/g, " ")) +
      ' <span class="muted tiny">· ' + esc(event.actor) + "</span></div>" +
      '<div class="timeline-meta">#' + esc(event.seq) + " · " + esc(stamp(event.recorded_utc)) + "</div>" +
      (event.detail ? '<div class="tiny muted" style="margin-top:2px">' + esc(event.detail) + "</div>" : "") +
      '<div class="hashline" style="margin-top:3px"><b>EVT</b><code title="' + esc(event.event_hash) + '">' + esc(event.event_hash.slice(0, 24)) + "…</code></div>" +
      "</div></div>").join("")
      : '<p class="hint">No custody events yet.</p>';

    return '<section class="view" id="view-custody">' +
      '<div class="view-head"><div><span class="eyebrow">Custody &amp; evidence inspector</span>' +
      "<h1>Evidence inventory and append-only ledger.</h1>" +
      "<p>Every ingest is chained: each event hash covers the previous event. Any new evidence flips prior human reviews to invalid through a SQLite trigger.</p></div>" +
      '<div class="view-actions"><button class="btn" id="custody-refresh">Refresh</button>' +
      '<button class="btn btn-primary" id="dossier-export"' + (evidence.length ? "" : " disabled") + ">Export VerumSeal</button></div></div>" +

      (state.hasValidReview
        ? '<div class="banner banner-ok"><span class="banner-icon">✓</span><div><strong>Human review valid.</strong> The signed evidence digest matches the current evidence set.</div></div>'
        : '<div class="banner banner-danger"><span class="banner-icon">!</span><div><strong>Review invalidated or absent.</strong> New evidence arrived after the last analyst sign-off — re-review before any dossier is treated as court-ready.</div></div>') +

      '<div class="custody-grid">' +
      '<div class="panel"><div class="panel-head"><h2>Evidence</h2><span class="pill pill-ghost">' + evidence.length + " items</span></div>" +
      '<div class="panel-body flush"><div class="table-wrap">' +
      (evidence.length
        ? '<table class="data"><thead><tr><th>Artefact</th><th class="right">Size</th><th>Dual digest</th><th>Ingested (UTC)</th></tr></thead><tbody>' + rows + "</tbody></table>"
        : emptyState("000", "No evidence", "Drop files in the Intake view to build the custody chain.")) +
      "</div></div></div>" +

      '<div class="panel"><div class="panel-head"><h2>Custody ledger</h2>' +
      (state.chainValid === null ? "" : state.chainValid
        ? '<span class="pill pill-ok">CHAIN VALID</span>'
        : '<span class="pill pill-danger">CHAIN BROKEN</span>') + "</div>" +
      '<div class="panel-body"><div class="timeline">' + events + "</div>" +
      '<div class="divider"></div>' +
      '<div class="review-stamp ' + (state.hasValidReview ? "valid" : "invalid") + '">' +
      '<div><div class="tiny muted">Human review</div><strong class="small">' +
      (state.hasValidReview ? "Signed off" : "Action required") + "</strong></div>" +
      '<button class="btn btn-sm" id="review-sign">Record review</button></div></div></div></div>' +
      "</section>";
  }

  function bindCustody(root) {
    root.querySelectorAll("[data-evidence]").forEach((row) => {
      row.addEventListener("click", () => {
        Store.state.selectedEvidence = Number(row.dataset.evidence);
        global.UIIICRDE.App.inspectEvidence(Store.state.evidence[Store.state.selectedEvidence]);
        global.UIIICRDE.App.renderCurrentView();
      });
    });
    root.querySelector("#review-sign")?.addEventListener("click", () => global.UIIICRDE.App.reviewModal());
    root.querySelector("#dossier-export")?.addEventListener("click", () => global.UIIICRDE.App.exportDossier());
    root.querySelector("#custody-refresh")?.addEventListener("click", () => global.UIIICRDE.App.loadCaseDetail());
  }

  /* ---------------- Ctrl+4 · Sandbox ---------------- */
  function renderSandbox() {
    const state = Store.state;
    const presets = ["sha256sum", "strings", "nslookup", "whois", "openssl version"];
    return '<section class="view" id="view-sandbox">' +
      '<div class="view-head"><div><span class="eyebrow">Case-scoped sandbox terminal</span>' +
      "<h1>Allowlisted tooling, anchored to the case workspace.</h1>" +
      "<p>No shell is ever invoked. Arguments are validated, path escapes and metacharacters are rejected, " +
      "and every execution is hashed into the audit and sandbox ledgers.</p></div>" +
      '<div class="view-actions"><span class="pill pill-ghost">' + esc(state.activeCaseId ? "case " + state.activeCaseId.slice(0, 8) : "no case") + "</span></div></div>" +
      '<div class="panel"><div class="panel-head"><h2>Execution</h2>' +
      '<div class="row"><span class="pill pill-ok">allowlist active</span><span class="pill pill-ghost">timeout 10s</span></div></div>' +
      '<div class="terminal"><div class="terminal-head"><span>uiiicrde sandbox · ' + esc(state.activeCaseId ? state.activeCaseId : "unbound") + "</span>" +
      '<span>argv · no shell · job-object contained</span></div>' +
      '<pre class="terminal-body" id="terminal-body">UIIICRDE sandbox ready. Allowed tools: exiftool, tshark, ffmpeg, ffprobe, openssl, certutil, nslookup, whois, strings, sha256sum.\nType a command and press Enter. Try: sha256sum --version</pre>' +
      '<div class="terminal-input-row"><span class="prompt">$</span>' +
      '<input id="sandbox-input" type="text" placeholder="sha256sum --version" autocomplete="off" spellcheck="false" /></div></div>' +
      '<div class="panel-body"><div class="filters">' + presets.map((preset) =>
        '<button class="filter" data-preset="' + esc(preset) + '">' + esc(preset) + "</button>").join("") + "</div></div></div>" +
      '<div class="panel"><div class="panel-head"><h2>Sandbox policy</h2></div><div class="panel-body">' +
      '<div class="invariant-list">' +
      '<div class="invariant"><span class="invariant-num">01</span><div><strong>Working directory</strong><p>Weakly canonicalized case workspace; any argument resolving outside it is rejected.</p></div><span class="pill pill-ok">enforced</span></div>' +
      '<div class="invariant"><span class="invariant-num">02</span><div><strong>Shell metacharacters</strong><p>&amp; | ; ` $ ( ) &gt; &lt; and newlines are refused before process creation.</p></div><span class="pill pill-ok">enforced</span></div>' +
      '<div class="invariant"><span class="invariant-num">03</span><div><strong>Process containment</strong><p>Win32 Job Object (kill-on-close) or POSIX process group with SIGKILL on timeout.</p></div><span class="pill pill-ok">enforced</span></div>' +
      '<div class="invariant"><span class="invariant-num">04</span><div><strong>Audit trail</strong><p>Exit code, duration, timeout flag and stdout/stderr SHA-256 are persisted per execution.</p></div><span class="pill pill-ok">enforced</span></div>' +
      "</div></div></div></section>";
  }

  function bindSandbox(root) {
    const input = root.querySelector("#sandbox-input");
    if (input) {
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && input.value.trim()) {
          global.UIIICRDE.App.runSandbox(input.value.trim());
          input.value = "";
        }
      });
    }
    root.querySelectorAll("[data-preset]").forEach((button) => {
      button.addEventListener("click", () => {
        if (input) { input.value = button.dataset.preset; input.focus(); }
      });
    });
  }

  /* ---------------- Ctrl+5 · Vault & governance ---------------- */
  function renderVault() {
    const state = Store.state;
    const health = state.health || {};
    const providers = [
      ["VENICE_API_KEY", "Venice.ai", "primary reasoning model"],
      ["OPENROUTER_API_KEY", "OpenRouter", "multi-model routing"],
      ["GEMINI_API_KEY", "Google Gemini", "long-context analysis"],
      ["SEVENAPI_API_KEY", "7API", "provider fallback"],
      ["HIBP_API_KEY", "Have I Been Pwned", "breach metadata v3"]
    ];
    return '<section class="view" id="view-vault">' +
      '<div class="view-head"><div><span class="eyebrow">Vault, models &amp; governance</span>' +
      "<h1>Credentials sealed at rest. Egress off by default.</h1>" +
      "<p>Keys are encrypted with Windows DPAPI on Windows and ChaCha20 + HMAC-SHA256 with a 0600 key file on Linux. " +
      "Values are write-only: the API returns names only and the UI never receives plaintext back.</p></div></div>" +

      '<div class="killswitch' + (state.allowExternal ? " armed" : "") + '" id="killswitch">' +
      "<div><h3>External network transmission</h3><p>" +
      (state.allowExternal
        ? "Armed for this session. Every outbound request must still be explicitly opted in per run and is audited with its destination domain and payload hash."
        : "Local only. Modules marked opt-in return HTTP 403 rather than transmit, and the orchestrator stays on local Ollama.") +
      "</p></div>" +
      '<label class="switch"><input type="checkbox" id="killswitch-toggle"' + (state.allowExternal ? " checked" : "") +
      ' /><span class="switch-track"></span></label></div>' +

      '<div class="panel"><div class="panel-head"><h2>AI investigator · Venice</h2>' +
      '<span class="pill pill-ghost">tool calling</span></div><div class="panel-body">' +
      '<div class="form-grid">' +
      '<label class="field"><span>Model id</span><input class="mono" id="agent-model" value="' + esc(state.agentSettings.model) + '" /></label>' +
      '<label class="field"><span>Reasoning effort</span><select id="agent-reasoning">' +
      ["minimal", "low", "medium", "high", "xhigh", "max"].map((value) =>
        '<option' + (state.agentSettings.reasoning_effort === value ? " selected" : "") + ">" + value + "</option>").join("") +
      "</select></label></div>" +
      '<div class="row wrap" style="gap:16px;margin-top:10px">' +
      '<label class="switch small"><input type="checkbox" id="agent-web"' + (state.agentSettings.web_search !== "off" ? " checked" : "") + ' /><span class="switch-track"></span>Venice web search</label>' +
      '<label class="switch small"><input type="checkbox" id="agent-scrape"' + (state.agentSettings.web_scraping ? " checked" : "") + ' /><span class="switch-track"></span>Scrape URLs in prompt</label>' +
      '<label class="switch small"><input type="checkbox" id="agent-citations"' + (state.agentSettings.citations ? " checked" : "") + ' /><span class="switch-track"></span>Source citations</label>' +
      '<label class="switch small"><input type="checkbox" id="agent-thinking"' + (state.agentSettings.thinking ? " checked" : "") + ' /><span class="switch-track"></span>Thinking mode</label></div>' +
      '<div class="row-between" style="margin-top:10px"><p class="hint">Reasoning runs at the selected effort; thinking is shown in the inspector. ' +
      'The E2EE Abliterated model disables web search by design.</p>' +
      '<button class="btn btn-primary" id="agent-save">Save model settings</button></div>' +
      "</div></div>" +

      '<div class="vault-grid">' +
      '<div class="panel"><div class="panel-head"><h2>Provider credentials</h2>' +
      '<span class="pill pill-ghost">' + esc(health.vault_backend || "vault") + "</span></div>" +
      '<div class="panel-body"><div class="provider-list">' +
      providers.map(([key, label, note]) =>
        '<div class="provider"><div><strong>' + esc(label) + '</strong><span> ' + esc(note) + "</span>" +
        '<div class="secret-name">' + esc(key) + "</div></div>" +
        (state.secrets.includes(key) ? '<span class="pill pill-ok">stored</span>'
          : '<button class="btn btn-sm" data-secret="' + esc(key) + '">Add key</button>') + "</div>").join("") +
      "</div>" +
      '<div class="divider"></div>' +
      '<div class="stack"><span class="eyebrow">Store a secret</span>' +
      '<div class="row" style="gap:8px"><input class="input mono" id="secret-name" placeholder="SECRET_NAME" style="flex:1" />' +
      '<input class="input" id="secret-value" type="password" placeholder="value" style="flex:1.2" autocomplete="off" />' +
      '<button class="btn btn-primary" id="secret-store">Seal</button></div>' +
      '<p class="hint">The value is posted once over the authenticated channel, encrypted immediately, and never echoed to the DOM.</p>' +
      "</div></div></div>" +

      '<div class="panel"><div class="panel-head"><h2>Engine &amp; model runtime</h2></div><div class="panel-body">' +
      '<dl class="kv">' +
      "<dt>Product</dt><dd>" + esc(health.product || "UIIICRDE") + " " + esc(health.version || "4.0.0") + "</dd>" +
      "<dt>Codename</dt><dd>" + esc(health.codename || "OBSIDIAN") + "</dd>" +
      "<dt>Modules</dt><dd>" + esc(health.modules_registered ?? 55) + " registered</dd>" +
      "<dt>Hardware threads</dt><dd>" + esc(health.hardware_threads ?? "—") + "</dd>" +
      "<dt>SQLite</dt><dd>" + esc(health.sqlite || "3.50.4") + "</dd>" +
      "<dt>Storage root</dt><dd>" + esc(health.storage_root || "—") + "</dd>" +
      "<dt>Local LLM</dt><dd>Ollama 127.0.0.1:11434 (default)</dd>" +
      "<dt>Egress</dt><dd>" + (health.local_only ? "local-only enforced" : "—") + "</dd>" +
      "</dl>" +
      '<div class="divider"></div>' +
      '<div class="stack"><span class="eyebrow">Governance invariants</span><div class="invariant-list">' +
      '<div class="invariant"><span class="invariant-num">01</span><div><strong>HTTP 423 hard lock</strong><p>Modules 17, 22, 35, 43, 46 never execute without a verified warrant bundle.</p></div><span class="pill pill-locked">on</span></div>' +
      '<div class="invariant"><span class="invariant-num">02</span><div><strong>Local-first, zero telemetry</strong><p>No analytics, no crash reporting, no background phone-home.</p></div><span class="pill pill-ok">on</span></div>' +
      '<div class="invariant"><span class="invariant-num">03</span><div><strong>Epistemic separation</strong><p>Direct observation, external record and model hypothesis never merge.</p></div><span class="pill pill-ok">on</span></div>' +
      '<div class="invariant"><span class="invariant-num">04</span><div><strong>128 MiB + dual hash + chain</strong><p>Evidence is capped, dual-digested and append-only.</p></div><span class="pill pill-ok">on</span></div>' +
      '<div class="invariant"><span class="invariant-num">05</span><div><strong>Untrusted evidence isolation</strong><p>Evidence text is nonce-wrapped before any model sees it.</p></div><span class="pill pill-ok">on</span></div>' +
      "</div></div></div></div></div></section>";
  }

  function bindVault(root) {
    root.querySelectorAll("[data-secret]").forEach((button) => {
      button.addEventListener("click", () => {
        const nameInput = root.querySelector("#secret-name");
        if (nameInput) { nameInput.value = button.dataset.secret; nameInput.focus(); }
      });
    });
    root.querySelector("#secret-store")?.addEventListener("click", () => {
      const name = root.querySelector("#secret-name").value.trim();
      const value = root.querySelector("#secret-value").value;
      global.UIIICRDE.App.storeSecret(name, value);
    });
    root.querySelector("#agent-save")?.addEventListener("click", () => {
      global.UIIICRDE.App.saveAgentSettings(root);
    });
    root.querySelector("#killswitch-toggle")?.addEventListener("change", (event) => {
      Store.state.allowExternal = event.target.checked;
      global.UIIICRDE.App.toast(event.target.checked
        ? "External transmission armed for this session — every request is audited"
        : "External transmission disabled — local only", event.target.checked ? "warn" : "ok");
      global.UIIICRDE.App.renderCurrentView();
    });
  }

  global.UIIICRDE = global.UIIICRDE || {};
  global.UIIICRDE.Views = {
    intake: { render: renderIntake, bind: bindIntake },
    modules: { render: renderModules, bind: bindModules },
    custody: { render: renderCustody, bind: bindCustody },
    sandbox: { render: renderSandbox, bind: bindSandbox },
    vault: { render: renderVault, bind: bindVault }
  };
  global.UIIICRDE.escapeHtml = esc;
  global.UIIICRDE.formatBytes = bytes;
  global.UIIICRDE.formatStamp = stamp;
  global.UIIICRDE.tierClass = tierClass;
})(window);
