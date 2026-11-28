/* UIIICRDE v4.0 — application shell: auth, routing, shortcuts, palette, modals. */
(function (global) {
  "use strict";

  const Bridge = global.UIIICRDE.Bridge;
  const Store = global.UIIICRDE.Store;
  const Views = global.UIIICRDE.Views;
  const esc = global.UIIICRDE.escapeHtml;

  const VIEWS = ["intake", "modules", "custody", "sandbox", "vault"];
  const VIEW_TITLES = {
    intake: "Intake command center",
    modules: "55-module intelligence matrix",
    custody: "Custody & evidence inspector",
    sandbox: "Case-scoped sandbox terminal",
    vault: "Vault, models & governance"
  };

  const App = {
    view: "intake",
    paletteItems: [],
    paletteIndex: 0,

    async boot() {
      Store.initialize();
      const unlocked = Bridge.initialize();
      this.bindChrome();
      if (!unlocked) {
        this.showAuthGate();
        return;
      }
      const gate = document.getElementById("auth-gate");
      const shell = document.getElementById("shell");
      if (gate) gate.hidden = true;
      if (shell) shell.hidden = false;
      await this.start();
      this.renderDefaultInspector();
    },

    renderDefaultInspector() {
      const record = Store.state.activeCase;
      if (!record || !document.getElementById("inspector-body")) return;
      const evidence = Store.state.evidence.length;
      document.getElementById("inspector-title").textContent = "Case posture";
      document.getElementById("inspector-body").innerHTML =
        '<dl class="kv"><dt>Case</dt><dd>' + esc(record.title) + "</dd>" +
        "<dt>Status</dt><dd>" + esc(record.status) + "</dd>" +
        "<dt>Classification</dt><dd>" + esc(record.classification) + "</dd>" +
        "<dt>Evidence</dt><dd>" + evidence + " items</dd>" +
        "<dt>Custody</dt><dd>" + (Store.state.chainValid ? "chain valid" : "not checked") + "</dd>" +
        "<dt>Review</dt><dd>" + (Store.state.hasValidReview ? "signed off" : "action required") + "</dd></dl>" +
        '<div class="divider"></div><p class="hint">Select evidence, a module or a finding to inspect its provenance. ' +
        "Ctrl+K searches cases, modules and evidence.</p>";
    },

    showAuthGate() {
      const gate = document.getElementById("auth-gate");
      const shell = document.getElementById("shell");
      gate.hidden = false;
      shell.hidden = true;
      const form = document.getElementById("auth-form");
      const input = document.getElementById("auth-token");
      const error = document.getElementById("auth-error");
      input.focus();
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        error.textContent = "";
        const token = input.value.trim();
        if (!/^[0-9a-fA-F]{64}$/.test(token)) {
          error.textContent = "Token must be 64 hexadecimal characters.";
          return;
        }
        Bridge.setToken(token);
        try {
          await Bridge.health();
          gate.hidden = true;
          shell.hidden = false;
          await this.start();
        } catch (failure) {
          Bridge.clearToken();
          error.textContent = failure.status === 401
            ? "Token rejected by the engine. Copy the token printed by the CLI."
            : (failure.message || "Engine unreachable.");
        }
      });
    },

    async start() {
      try {
        await Store.loadHealth();
        await Promise.all([Store.loadCases(), Store.loadModules(), Store.loadSecrets().catch(() => [])]);
        if (Store.state.activeCaseId) await Store.loadCaseDetail(Store.state.activeCaseId);
        this.renderCaseSelect();
        this.renderCurrentView();
        this.renderRailStatus();
        if (!Store.state.cases.length) this.newCaseModal();
      } catch (failure) {
        this.toast(failure.message || "Startup failed", "error");
        if (failure.status === 401) {
          Bridge.clearToken();
          this.showAuthGate();
        }
      }
    },

    bindChrome() {
      document.getElementById("rail-nav").addEventListener("click", (event) => {
        const button = event.target.closest("[data-view]");
        if (button) this.setView(button.dataset.view);
      });
      document.getElementById("case-select").addEventListener("change", (event) => {
        this.selectCase(event.target.value);
      });
      document.getElementById("case-new").addEventListener("click", () => this.newCaseModal());
      document.getElementById("palette-open").addEventListener("click", () => this.openPalette());
      document.getElementById("inspector-close").addEventListener("click", () => {
        const shell = document.getElementById("shell");
        shell.classList.toggle("inspector-collapsed");
        shell.classList.remove("inspector-open");
      });

      const palette = document.getElementById("palette");
      palette.addEventListener("click", (event) => {
        if (event.target === palette) this.closePalette();
      });
      const paletteInput = document.getElementById("palette-input");
      paletteInput.addEventListener("input", () => this.renderPaletteResults(paletteInput.value));
      paletteInput.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown") { event.preventDefault(); this.movePalette(1); }
        if (event.key === "ArrowUp") { event.preventDefault(); this.movePalette(-1); }
        if (event.key === "Enter") { event.preventDefault(); this.activatePalette(); }
      });

      document.getElementById("modal").addEventListener("click", (event) => {
        if (event.target.id === "modal") this.closeModal();
      });

      document.addEventListener("keydown", (event) => {
        const modifier = event.ctrlKey || event.metaKey;
        if (modifier && event.key >= "1" && event.key <= "5") {
          event.preventDefault();
          this.setView(VIEWS[Number(event.key) - 1]);
          return;
        }
        if (modifier && event.key.toLowerCase() === "k") {
          event.preventDefault();
          this.openPalette();
          return;
        }
        if (event.key === "Escape") {
          this.closePalette();
          this.closeModal();
        }
      });
    },

    renderRailStatus() {
      const health = Store.state.health;
      document.getElementById("rail-engine").textContent = health ? "engine online" : "engine offline";
      document.getElementById("rail-engine-dot").className = "dot " + (health ? "dot-ok" : "dot-danger");
      const net = document.getElementById("rail-net");
      const dot = document.getElementById("rail-net-dot");
      net.textContent = Store.state.allowExternal ? "EGRESS ARMED" : "LOCAL ONLY";
      dot.className = "dot " + (Store.state.allowExternal ? "dot-warn" : "dot-ok");
    },

    setView(view) {
      if (!VIEWS.includes(view)) return;
      this.view = view;
      for (const button of document.querySelectorAll(".rail-item")) {
        if (button.dataset.view === view) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
      }
      this.renderCurrentView();
      document.getElementById("view-host").scrollTop = 0;
    },

    renderCurrentView() {
      const host = document.getElementById("view-host");
      const definition = Views[this.view];
      if (!definition) return;
      host.innerHTML = definition.render();
      definition.bind(host);
      document.getElementById("inspector-title").textContent = VIEW_TITLES[this.view];
      this.renderRailStatus();
    },

    renderCaseSelect() {
      const select = document.getElementById("case-select");
      const cases = Store.state.cases;
      select.innerHTML = cases.length
        ? cases.map((record) =>
            '<option value="' + esc(record.id) + '"' + (record.id === Store.state.activeCaseId ? " selected" : "") + ">" +
            esc(record.title) + (record.has_valid_human_review ? " ✓" : "") + "</option>").join("")
        : '<option value="">No cases</option>';
    },

    async selectCase(caseId) {
      Store.setActiveCase(caseId);
      this.renderCaseSelect();
      try {
        await Store.loadCaseDetail(caseId);
        this.renderCurrentView();
        this.renderDefaultInspector();
      } catch (failure) {
        this.toast(failure.message, "error");
      }
    },

    async refreshAll() {
      try {
        await Promise.all([Store.loadCases(), Store.loadModules()]);
        if (Store.state.activeCaseId) await Store.loadCaseDetail(Store.state.activeCaseId);
        this.renderCaseSelect();
        this.renderCurrentView();
        this.toast("Workspace refreshed", "ok");
      } catch (failure) {
        this.toast(failure.message, "error");
      }
    },

    async loadModules() {
      try {
        await Store.loadModules();
        this.renderCurrentView();
      } catch (failure) {
        this.toast(failure.message, "error");
      }
    },

    async loadCaseDetail() {
      try {
        await Store.loadCaseDetail(Store.state.activeCaseId);
        this.renderCurrentView();
      } catch (failure) {
        this.toast(failure.message, "error");
      }
    },

    newCaseModal() {
      this.openModal(
        '<div class="modal-head"><div><span class="eyebrow">New investigation</span><h2>Create a case</h2></div>' +
        '<button class="icon-btn" data-close type="button" aria-label="Close">×</button></div>' +
        '<form class="modal-body" id="case-form">' +
        '<label class="field"><span>Case title</span><input id="case-title" required maxlength="200" placeholder="e.g. Missing person — Barcelona, 2026-11" /></label>' +
        '<label class="field"><span>Summary</span><textarea id="case-summary" placeholder="Scope, requester, legal basis, known artefacts."></textarea></label>' +
        '<div class="form-grid"><label class="field"><span>Created by</span><input id="case-author" value="analyst" /></label>' +
        '<label class="field"><span>Classification</span><select id="case-classification"><option>UNCLASSIFIED</option><option>RESTRICTED</option><option>CONFIDENTIAL</option></select></label></div>' +
        '<p class="hint">Case data is written to the local SQLite store only. No account, no cloud, no telemetry.</p>' +
        "</form>" +
        '<div class="modal-foot"><button class="btn" data-close type="button">Cancel</button>' +
        '<button class="btn btn-primary" id="case-create" type="button">Create case</button></div>');
      document.getElementById("case-create").addEventListener("click", async () => {
        const title = document.getElementById("case-title").value.trim();
        if (!title) { this.toast("A case title is required", "error"); return; }
        try {
          const payload = await Bridge.createCase({
            title,
            summary: document.getElementById("case-summary").value,
            created_by: document.getElementById("case-author").value || "analyst",
            classification: document.getElementById("case-classification").value
          });
          this.closeModal();
          await Store.loadCases();
          await this.selectCase(payload.case.id);
          this.toast("Case created · " + payload.case.id.slice(0, 8), "ok");
        } catch (failure) {
          this.toast(failure.message, "error");
        }
      });
    },

    ingestFiles(files) {
      if (!Store.state.activeCaseId) { this.toast("Select or create a case first", "error"); return; }
      if (!files.length) return;
      const list = document.getElementById("ingest-list");
      for (const file of files) {
        const row = document.createElement("div");
        row.className = "ingest-row";
        row.innerHTML = '<div class="stack" style="gap:4px"><span class="mono tiny">' + esc(file.name) +
          '</span><div class="progress"><span style="width:0%"></span></div></div><span class="pill pill-ghost">queued</span>';
        if (list) list.prepend(row);
        const bar = row.querySelector(".progress > span");
        const pill = row.querySelector(".pill");
        Bridge.uploadEvidence(Store.state.activeCaseId, file, (ratio) => {
          bar.style.width = Math.round(ratio * 100) + "%";
          pill.textContent = Math.round(ratio * 100) + "%";
        }).then((payload) => {
          pill.className = "pill " + (payload.duplicate ? "pill-warn" : "pill-ok");
          pill.textContent = payload.duplicate ? "duplicate" : "chained";
          bar.style.width = "100%";
          Store.loadCaseDetail(Store.state.activeCaseId).then(() => {
            this.renderCurrentView();
            this.renderCaseSelect();
          });
        }).catch((failure) => {
          pill.className = "pill pill-danger";
          pill.textContent = String(failure.status || "error");
          this.toast(file.name + ": " + failure.message, "error");
        });
      }
    },

    async ingestPath(path) {
      if (!path) return;
      if (!Store.state.activeCaseId) { this.toast("Select or create a case first", "error"); return; }
      try {
        const payload = await Bridge.request("POST", "/api/v1/cases/" + Store.state.activeCaseId + "/evidence", { path });
        this.toast(payload.duplicate ? "Evidence already in case" : "Evidence chained", "ok");
        await Store.loadCaseDetail(Store.state.activeCaseId);
        this.renderCurrentView();
      } catch (failure) {
        this.toast(failure.message, "error");
      }
    },

    openModule(moduleId) {
      const module = Store.state.modules.find((item) => item.id === moduleId);
      if (!module) return;
      if (module.status === "LOCKED_HTTP_423") return this.lockedModuleModal(module);
      const cases = Store.state.cases;
      this.openModal(
        '<div class="modal-head"><div><span class="eyebrow">Module ' + String(module.id).padStart(2, "0") + " · " + esc(module.category) + "</span>" +
        "<h2>" + esc(module.name) + "</h2></div>" +
        '<button class="icon-btn" data-close type="button" aria-label="Close">×</button></div>' +
        '<div class="modal-body"><p class="secondary">' + esc(module.description) + "</p>" +
        '<dl class="kv"><dt>Status</dt><dd>' + esc(module.status) + "</dd>" +
        "<dt>Network</dt><dd>" + (module.requires_network ? "opt-in external" : "local only") + "</dd>" +
        "<dt>Function</dt><dd>" + esc(module.function || "deterministic local analysis") + "</dd></dl>" +
        '<label class="field"><span>Case</span><select id="run-case">' +
        (cases.length ? cases.map((record) => '<option value="' + esc(record.id) + '"' +
          (record.id === Store.state.activeCaseId ? " selected" : "") + ">" + esc(record.title) + "</option>").join("")
          : '<option value="">No case</option>') + "</select></label>" +
        '<label class="field"><span>Parameters (JSON)</span><textarea class="mono" id="run-params" placeholder="{}">{}</textarea></label>' +
        '<label class="switch small"><input type="checkbox" id="run-external"' + (Store.state.allowExternal ? " checked" : "") +
        ' /><span class="switch-track"></span>Permit external transmission for this run</label>' +
        '<p class="hint">Findings are tagged DIRECT_OBSERVATION, EXTERNAL_RECORD or MODEL_HYPOTHESIS and persisted to the case ledger.</p>' +
        '<pre class="dossier-preview" id="run-output" hidden></pre></div>' +
        '<div class="modal-foot"><button class="btn" data-close type="button">Close</button>' +
        '<button class="btn btn-primary" id="run-execute" type="button">Execute module</button></div>');
      document.getElementById("run-execute").addEventListener("click", async (event) => {
        const button = event.currentTarget;
        const output = document.getElementById("run-output");
        let params = {};
        const paramsText = document.getElementById("run-params").value.trim();
        if (paramsText) {
          try { params = JSON.parse(paramsText); }
          catch (_) { this.toast("Parameters must be valid JSON", "error"); return; }
        }
        button.disabled = true;
        button.textContent = "Executing…";
        try {
          const payload = await Bridge.runModule(module.id, {
            case_id: document.getElementById("run-case").value,
            params,
            policy: {
              allow_external_transmission: document.getElementById("run-external").checked,
              authorized_by: "ui-analyst"
            }
          });
          output.hidden = false;
          output.textContent = JSON.stringify(payload.result, null, 2).slice(0, 6400);
          this.toast("Module " + module.id + " completed", "ok");
          if (Store.state.activeCaseId) {
            await Store.loadCaseDetail(Store.state.activeCaseId);
            this.renderCurrentView();
          }
        } catch (failure) {
          output.hidden = false;
          output.textContent = JSON.stringify(failure.payload || { code: failure.code, message: failure.message }, null, 2);
          this.toast(failure.code + ": " + failure.message, "error");
        } finally {
          button.disabled = false;
          button.textContent = "Execute module";
        }
      });
    },

    lockedModuleModal(module) {
      this.openModal(
        '<div class="modal-head"><div><span class="eyebrow">Governance boundary</span><h2>' + esc(module.name) + "</h2></div>" +
        '<button class="icon-btn" data-close type="button" aria-label="Close">×</button></div>' +
        '<div class="modal-body">' +
        '<div class="lock-seal"><span>HTTP 423</span><span>HTTP_423_GOVERNANCE_LOCKED</span></div>' +
        "<p>Module " + module.id + " is compiled as <code>LOCKED_HTTP_423</code>. The registry refuses to dispatch it, and the " +
        "loopback API returns <code>423 Locked</code> before any module code is entered.</p>" +
        '<dl class="kv"><dt>Required authority</dt><dd>verified legal warrant bundle</dd>' +
        "<dt>Signature policy</dt><dd>founder dual-signature, verified offline</dd>" +
        "<dt>Bypass flags</dt><dd>none — intentionally absent</dd></dl>" +
        "<p class='hint'>There is no debug switch, environment variable or prompt that unlocks this module. This dialog is informational only; " +
        "you can verify the enforcement by attempting an execution below.</p>" +
        '<pre class="dossier-preview" id="lock-output" hidden></pre></div>' +
        '<div class="modal-foot"><button class="btn" data-close type="button">Close</button>' +
        '<button class="btn btn-danger" id="lock-attempt" type="button">Attempt execution</button></div>');
      document.getElementById("lock-attempt").addEventListener("click", async () => {
        const output = document.getElementById("lock-output");
        try {
          await Bridge.runModule(module.id, {
            case_id: Store.state.activeCaseId,
            params: { bypass: true, allow_external_transmission: true },
            policy: { allow_external_transmission: true, permit_warrant_unlock: true }
          });
          output.hidden = false;
          output.textContent = "UNEXPECTED: the engine did not lock this module. Report immediately.";
        } catch (failure) {
          output.hidden = false;
          output.textContent = JSON.stringify({
            status: failure.status,
            code: failure.code,
            message: failure.message
          }, null, 2);
        }
      });
    },

    reviewModal() {
      if (!Store.state.activeCaseId) return;
      this.openModal(
        '<div class="modal-head"><div><span class="eyebrow">Human review</span><h2>Record analyst sign-off</h2></div>' +
        '<button class="icon-btn" data-close type="button" aria-label="Close">×</button></div>' +
        '<div class="modal-body"><p class="secondary">Signing binds your statement to the current evidence digest. Any later ingest ' +
        "invalidates this review through the SQLite trigger.</p>" +
        '<label class="field"><span>Reviewer</span><input id="review-reviewer" value="analyst" /></label>' +
        '<label class="field"><span>Statement</span><textarea id="review-statement" placeholder="I have reviewed all evidence items and the findings tagged below."></textarea></label></div>' +
        '<div class="modal-foot"><button class="btn" data-close type="button">Cancel</button>' +
        '<button class="btn btn-primary" id="review-submit" type="button">Sign review</button></div>');
      document.getElementById("review-submit").addEventListener("click", async () => {
        try {
          await Bridge.review(Store.state.activeCaseId, {
            reviewer: document.getElementById("review-reviewer").value || "analyst",
            statement: document.getElementById("review-statement").value || "Reviewed."
          });
          this.closeModal();
          await Store.loadCaseDetail(Store.state.activeCaseId);
          await Store.loadCases();
          this.renderCaseSelect();
          this.renderCurrentView();
          this.toast("Review recorded against current evidence digest", "ok");
        } catch (failure) {
          this.toast(failure.message, "error");
        }
      });
    },

    async exportDossier() {
      if (!Store.state.activeCaseId) return;
      try {
        const payload = await Bridge.dossier(Store.state.activeCaseId);
        const result = payload.result || {};
        const data = (result.findings && result.findings[0] && result.findings[0].data) || {};
        const path = data.dossier_path || "see result metadata";
        this.toast("VerumSeal dossier sealed · " + path, "ok");
        this.inspectHtml("VerumSeal dossier",
          '<dl class="kv"><dt>Sealed path</dt><dd>' + esc(path) + "</dd>" +
          "<dt>PDF bytes</dt><dd>" + esc(data.pdf_bytes || "—") + "</dd>" +
          "<dt>PDF SHA-256</dt><dd>" + esc(data.pdf_sha256 || "—") + "</dd>" +
          "<dt>PDF BLAKE3</dt><dd>" + esc(data.pdf_blake3 || "—") + "</dd>" +
          "<dt>Schema</dt><dd>verumseal/1</dd></dl>" +
          '<p class="hint" style="margin-top:10px">The PDF and .seal.json manifest are written inside the case workspace with dual SHA-256 and BLAKE3 digests.</p>');
      } catch (failure) {
        this.toast(failure.message, "error");
      }
    },

    async runOrchestrator(prompt, root) {
      if (!Store.state.activeCaseId) { this.toast("Select a case first", "error"); return; }
      if (!prompt) { this.toast("Describe the investigative objective", "error"); return; }
      const button = root.querySelector("#orchestrate-run");
      button.disabled = true;
      button.textContent = "Planning…";
      try {
        const payload = await Bridge.orchestrate({
          case_id: Store.state.activeCaseId,
          prompt,
          policy: { allow_external_transmission: Store.state.allowExternal, authorized_by: "ui-analyst" }
        });
        const report = payload.report || {};
        this.inspectHtml("Orchestrator report",
          '<dl class="kv"><dt>Planned modules</dt><dd>' + esc((report.planned_modules || []).join(", ") || "none") + "</dd>" +
          "<dt>Executed</dt><dd>" + esc((report.module_results || []).length) + "</dd>" +
          "<dt>Verification</dt><dd>" + (report.verification_passed ? "passed" : "attention required") + "</dd>" +
          "<dt>Provider</dt><dd>" + esc(report.llm_provider || "deterministic") + "</dd>" +
          "<dt>Locked request blocked</dt><dd>" + (report.blocked_locked_module_request ? "yes — HTTP 423" : "no") + "</dd></dl>" +
          (report.llm_narrative ? '<div class="divider"></div><p class="small secondary">' + esc(report.llm_narrative) + "</p>" : "") +
          ((report.warnings || []).length ? '<div class="divider"></div>' + report.warnings.map((warning) =>
            '<p class="tiny muted">· ' + esc(warning) + "</p>").join("") : ""));
        await Store.loadCaseDetail(Store.state.activeCaseId);
        this.renderCurrentView();
        this.toast("Orchestrator finished · " + (report.module_results || []).length + " modules", "ok");
      } catch (failure) {
        this.toast(failure.message, "error");
      } finally {
        button.disabled = false;
        button.textContent = "Run orchestrator";
      }
    },

    agentOptions() {
      const settings = Store.state.agentSettings;
      return {
        model: settings.model,
        reasoning_effort: settings.reasoning_effort,
        web_search: settings.web_search,
        web_scraping: Boolean(settings.web_scraping),
        citations: Boolean(settings.citations),
        thinking: Boolean(settings.thinking),
        max_steps: Number(settings.max_steps) || 12,
        temperature: 0.2
      };
    },

    saveAgentSettings(root) {
      const model = root.querySelector("#agent-model")?.value.trim();
      const settings = {
        model: model || "e2ee-deepseek-v4-1-flash-1017-abliterated",
        reasoning_effort: root.querySelector("#agent-reasoning")?.value || "high",
        web_search: root.querySelector("#agent-web")?.checked ? "auto" : "off",
        web_scraping: Boolean(root.querySelector("#agent-scrape")?.checked),
        citations: Boolean(root.querySelector("#agent-citations")?.checked),
        thinking: Boolean(root.querySelector("#agent-thinking")?.checked),
        max_steps: 12
      };
      Store.saveAgentSettings(settings);
      this.toast("Investigator settings saved", "ok");
      this.renderCurrentView();
    },

    async investigate(prompt, root) {
      if (!Store.state.activeCaseId) { this.toast("Select a case first", "error"); return; }
      if (!prompt) { this.toast("Describe what the investigator should find out", "error"); return; }
      if (!Store.state.allowExternal) {
        this.toast("Arm external transmission in Vault & Governance first — Venice AI is an external provider", "warn");
        this.setView("vault");
        return;
      }
      const button = root.querySelector("#agent-run");
      if (button) { button.disabled = true; button.textContent = "Investigating…"; }
      this.inspectHtml("AI investigator",
        '<div class="stack"><span class="eyebrow">Venice AI</span><p class="secondary">Planning, selecting tools and reading results…</p>' +
        '<div class="progress"><span style="width:35%"></span></div></div>');
      try {
        const payload = await Bridge.agent({
          case_id: Store.state.activeCaseId,
          prompt,
          policy: { allow_external_transmission: true, authorized_by: "ui-analyst" },
          options: this.agentOptions()
        });
        const report = payload.report || {};
        const steps = (report.steps || []).map((step) =>
          '<div class="timeline-item"><div class="timeline-dot ' + (step.ok ? "ok" : "warn") + '"></div>' +
          '<div><div class="timeline-title">' + esc(step.tool) + ' <span class="tiny muted">· ' +
          esc(step.duration_ms) + ' ms</span></div><div class="timeline-meta">' + esc(step.summary) +
          '</div></div></div>').join("");
        this.inspectHtml("AI investigator",
          '<dl class="kv"><dt>Model</dt><dd>' + esc(report.model || "—") + "</dd>" +
          "<dt>Steps</dt><dd>" + esc((report.steps || []).length) + "</dd>" +
          "<dt>Verification</dt><dd>" + (report.verification_passed ? "passed" : "attention") + "</dd>" +
          "<dt>Tokens</dt><dd>" + esc((report.usage && report.usage.prompt_tokens) || 0) + " in / " +
          esc((report.usage && report.usage.completion_tokens) || 0) + " out</dd>" +
          "<dt>Locked calls blocked</dt><dd>" + (report.blocked_locked_module_request ? "yes — HTTP 423" : "none") + "</dd></dl>" +
          ((report.warnings || []).length ? '<div class="divider"></div>' +
            report.warnings.map((warning) => '<p class="tiny muted">· ' + esc(warning) + "</p>").join("") : "") +
          '<div class="divider"></div><span class="eyebrow">Tool trace</span><div class="timeline" style="margin-top:8px">' +
          (steps || '<p class="hint">No tool calls were made.</p>') + "</div>" +
          (report.thinking ? '<div class="divider"></div><details><summary class="small secondary">Reasoning trace</summary>' +
            '<p class="tiny muted" style="white-space:pre-wrap;margin-top:6px">' + esc(report.thinking) + "</p></details>" : "") +
          '<div class="divider"></div><span class="eyebrow">Investigator summary</span>' +
          '<p class="small secondary" style="white-space:pre-wrap;margin-top:6px">' + esc(report.narrative || "No narrative returned.") + "</p>" +
          '<p class="hint" style="margin-top:10px">The narrative is stored as MODEL_HYPOTHESIS. Tool findings keep their own tier.</p>');
        await Store.loadCaseDetail(Store.state.activeCaseId);
        this.renderCurrentView();
        this.toast("Investigation finished · " + (report.steps || []).length + " tool calls", report.ok ? "ok" : "warn");
      } catch (failure) {
        const message = failure.message || "investigation failed";
        this.inspectHtml("AI investigator",
          '<div class="banner banner-danger"><span class="banner-icon">!</span><div><strong>' +
          esc(failure.code || "ERROR") + "</strong><p class='tiny'>" + esc(message) + "</p></div></div>" +
          '<p class="hint" style="margin-top:10px">Add the Venice key in Vault &amp; Governance, arm external transmission, then retry. ' +
          "Local Ollama models use the deterministic orchestrator instead.</p>");
        this.toast(message, "error");
      } finally {
        if (button) { button.disabled = false; button.textContent = "AI investigator"; }
      }
    },

    async runSandbox(command) {
      if (!Store.state.activeCaseId) { this.toast("Select a case first", "error"); return; }
      const body = document.getElementById("terminal-body");
      const argv = splitCommand(command);
      body.textContent += "\n$ " + command + "\n";
      try {
        const payload = await Bridge.sandbox(Store.state.activeCaseId, argv, 10000);
        const result = payload.result || {};
        body.textContent += (result.stdout_text || "") +
          (result.stderr_text ? "\n[stderr]\n" + result.stderr_text : "") +
          "\n[exit " + result.exit_code + " · " + result.duration_ms + " ms" +
          (result.timed_out ? " · TIMEOUT" : "") + "]\n";
        body.scrollTop = body.scrollHeight;
      } catch (failure) {
        body.textContent += "[blocked] " + failure.code + ": " + failure.message + "\n";
        body.scrollTop = body.scrollHeight;
        this.toast(failure.message, "error");
      }
    },

    async storeSecret(name, value) {
      if (!name || !value) { this.toast("Secret name and value are required", "error"); return; }
      try {
        await Bridge.storeSecret(name, value);
        document.getElementById("secret-value").value = "";
        await Store.loadSecrets();
        this.renderCurrentView();
        this.toast(name + " sealed in the vault", "ok");
      } catch (failure) {
        this.toast(failure.message, "error");
      }
    },

    inspectEvidence(evidence) {
      if (!evidence) return;
      this.inspectHtml("Evidence inspector",
        '<dl class="kv"><dt>Name</dt><dd>' + esc(evidence.original_name) + "</dd>" +
        "<dt>Media type</dt><dd>" + esc(evidence.media_type) + "</dd>" +
        "<dt>Bytes</dt><dd>" + esc(evidence.byte_size) + "</dd>" +
        "<dt>SHA-256</dt><dd>" + esc(evidence.sha256) + "</dd>" +
        "<dt>BLAKE3</dt><dd>" + esc(evidence.blake3) + "</dd>" +
        "<dt>Ingested</dt><dd>" + esc(evidence.ingested_utc) + "</dd>" +
        "<dt>Blob</dt><dd>" + esc(evidence.blob_path) + "</dd></dl>");
    },

    inspectHtml(title, html) {
      document.getElementById("shell").classList.add("inspector-open");
      document.getElementById("shell").classList.remove("inspector-collapsed");
      const shell = document.getElementById("shell");
      shell.classList.remove("inspector-collapsed");
      document.getElementById("inspector-title").textContent = title;
      document.getElementById("inspector-body").innerHTML = html;
    },

    openModal(html) {
      const modal = document.getElementById("modal");
      const panel = document.getElementById("modal-panel");
      panel.className = "modal glass" + (html.includes("lock-seal") ? " locked-modal" : "");
      panel.innerHTML = html;
      modal.hidden = false;
      panel.querySelectorAll("[data-close]").forEach((button) => {
        button.addEventListener("click", () => this.closeModal());
      });
      const firstField = panel.querySelector("input, textarea, select");
      if (firstField) firstField.focus();
    },

    closeModal() {
      const modal = document.getElementById("modal");
      modal.hidden = true;
      document.getElementById("modal-panel").innerHTML = "";
    },

    buildPaletteItems() {
      const items = [];
      for (const view of VIEWS) {
        items.push({ kind: "view", label: VIEW_TITLES[view], hint: "Ctrl+" + (VIEWS.indexOf(view) + 1),
          action: () => this.setView(view) });
      }
      for (const record of Store.state.cases) {
        items.push({ kind: "case", label: record.title, hint: record.id.slice(0, 8),
          action: () => this.selectCase(record.id) });
      }
      for (const module of Store.state.modules) {
        items.push({ kind: "module", label: "M" + String(module.id).padStart(2, "0") + " " + module.name,
          hint: module.category, action: () => this.openModule(module.id) });
      }
      for (const evidence of Store.state.evidence || []) {
        items.push({ kind: "evidence", label: evidence.original_name, hint: "sha256 " + evidence.sha256.slice(0, 10),
          action: () => this.inspectEvidence(evidence) });
      }
      items.push({ kind: "action", label: "Create a new case", hint: "action", action: () => this.newCaseModal() });
      items.push({ kind: "action", label: "Export VerumSeal dossier", hint: "action", action: () => this.exportDossier() });
      return items;
    },

    openPalette() {
      this.paletteItems = this.buildPaletteItems();
      this.paletteIndex = 0;
      document.getElementById("palette").hidden = false;
      const input = document.getElementById("palette-input");
      input.value = "";
      this.renderPaletteResults("");
      input.focus();
    },

    closePalette() {
      document.getElementById("palette").hidden = true;
    },

    renderPaletteResults(query) {
      const needle = query.trim().toLowerCase();
      const matches = this.paletteItems
        .filter((item) => !needle || (item.label + " " + item.hint + " " + item.kind).toLowerCase().includes(needle))
        .slice(0, 40);
      this.paletteMatches = matches;
      this.paletteIndex = Math.min(this.paletteIndex, Math.max(0, matches.length - 1));
      const host = document.getElementById("palette-results");
      if (!matches.length) {
        host.innerHTML = '<div class="palette-empty">Nothing matches “' + esc(query) + "”.</div>";
        return;
      }
      host.innerHTML = matches.map((item, index) =>
        '<button class="palette-item" data-index="' + index + '" data-active="' + (index === this.paletteIndex) + '">' +
        "<span>" + esc(item.label) + '</span><span class="palette-kind">' + esc(item.kind.toUpperCase()) +
        " · " + esc(item.hint) + "</span></button>").join("");
      host.querySelectorAll("[data-index]").forEach((button) => {
        button.addEventListener("click", () => {
          this.paletteIndex = Number(button.dataset.index);
          this.activatePalette();
        });
      });
    },

    movePalette(delta) {
      const count = (this.paletteMatches || []).length;
      if (!count) return;
      this.paletteIndex = (this.paletteIndex + delta + count) % count;
      this.renderPaletteResults(document.getElementById("palette-input").value);
      const active = document.querySelector('.palette-item[data-active="true"]');
      if (active) active.scrollIntoView({ block: "nearest" });
    },

    activatePalette() {
      const item = (this.paletteMatches || [])[this.paletteIndex];
      if (!item) return;
      this.closePalette();
      item.action();
    },

    toast(message, kind) {
      const host = document.getElementById("toasts");
      const node = document.createElement("div");
      node.className = "toast " + (kind || "");
      node.innerHTML = "<div><b>" + (kind === "error" ? "Error" : kind === "warn" ? "Notice" : "Done") +
        "</b>" + esc(message) + "</div>";
      host.appendChild(node);
      setTimeout(() => node.remove(), 6000);
    }
  };

  function splitCommand(command) {
    const argv = [];
    let current = "";
    let quote = "";
    for (const character of command) {
      if (quote) {
        if (character === quote) quote = "";
        else current += character;
      } else if (character === '"' || character === "'") {
        quote = character;
      } else if (character === " ") {
        if (current) { argv.push(current); current = ""; }
      } else {
        current += character;
      }
    }
    if (current) argv.push(current);
    return argv;
  }

  global.UIIICRDE = global.UIIICRDE || {};
  global.UIIICRDE.App = App;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => App.boot());
  } else {
    App.boot();
  }
})(window);
