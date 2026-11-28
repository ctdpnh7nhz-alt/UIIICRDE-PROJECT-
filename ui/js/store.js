/* UIIICRDE v4.0 — client state. Local-only: no persistence beyond the active case id. */
(function (global) {
  "use strict";

  const LAST_CASE_KEY = "uiiicrde.active.case";

  const Store = {
    state: {
      health: null,
      cases: [],
      modules: [],
      statusCounts: {},
      activeCaseId: "",
      activeCase: null,
      evidence: [],
      custody: [],
      findings: [],
      chainValid: null,
      hasValidReview: false,
      secrets: [],
      moduleFilter: { discipline: "ALL", status: "ALL" },
      allowExternal: false,
      agentSettings: {
        model: "e2ee-deepseek-v4-1-flash-1017-abliterated",
        reasoning_effort: "high",
        web_search: "auto",
        web_scraping: true,
        citations: true,
        thinking: true,
        max_steps: 12
      },
      busy: false
    },
    listeners: [],

    subscribe(listener) {
      this.listeners.push(listener);
      return () => {
        this.listeners = this.listeners.filter((item) => item !== listener);
      };
    },

    emit() {
      for (const listener of this.listeners) {
        try { listener(this.state); } catch (error) { console.error("store listener failed", error); }
      }
    },

    get activeCase() {
      return this.state.cases.find((item) => item.id === this.state.activeCaseId) || null;
    },

    initialize() {
      try { this.state.activeCaseId = sessionStorage.getItem(LAST_CASE_KEY) || ""; } catch (_) { /* ignore */ }
      try {
        const saved = JSON.parse(localStorage.getItem("uiiicrde.agent.settings") || "null");
        if (saved && typeof saved === "object") {
          this.state.agentSettings = Object.assign({}, this.state.agentSettings, saved);
        }
      } catch (_) { /* ignore */ }
    },

    saveAgentSettings(settings) {
      this.state.agentSettings = Object.assign({}, this.state.agentSettings, settings);
      try { localStorage.setItem("uiiicrde.agent.settings", JSON.stringify(this.state.agentSettings)); } catch (_) { /* ignore */ }
      this.emit();
    },

    setActiveCase(caseId) {
      this.state.activeCaseId = caseId;
      try {
        if (caseId) sessionStorage.setItem(LAST_CASE_KEY, caseId);
        else sessionStorage.removeItem(LAST_CASE_KEY);
      } catch (_) { /* ignore */ }
      this.emit();
    },

    async loadHealth() {
      this.state.health = await global.UIIICRDE.Bridge.health();
      this.emit();
      return this.state.health;
    },

    async loadCases() {
      const payload = await global.UIIICRDE.Bridge.listCases();
      this.state.cases = payload.cases || [];
      if (this.state.activeCaseId && !this.state.cases.some((c) => c.id === this.state.activeCaseId)) {
        this.state.activeCaseId = this.state.cases.length ? this.state.cases[0].id : "";
      }
      if (!this.state.activeCaseId && this.state.cases.length) {
        this.state.activeCaseId = this.state.cases[0].id;
      }
      this.emit();
      return this.state.cases;
    },

    async loadModules() {
      const payload = await global.UIIICRDE.Bridge.modules();
      this.state.modules = payload.modules || [];
      this.state.statusCounts = payload.status_counts || {};
      this.emit();
      return this.state.modules;
    },

    async loadCaseDetail(caseId) {
      const id = caseId || this.state.activeCaseId;
      if (!id) {
        this.state.evidence = [];
        this.state.custody = [];
        this.state.findings = [];
        this.state.chainValid = null;
        this.state.hasValidReview = false;
        this.emit();
        return;
      }
      const [custody, findings] = await Promise.all([
        global.UIIICRDE.Bridge.custody(id),
        global.UIIICRDE.Bridge.findings(id)
      ]);
      this.state.activeCase = this.state.cases.find((item) => item.id === id) || null;
      this.state.evidence = custody.evidence || [];
      this.state.custody = custody.events || [];
      this.state.chainValid = Boolean(custody.chain_valid);
      this.state.hasValidReview = Boolean(custody.has_valid_human_review);
      this.state.findings = findings.findings || [];
      this.emit();
    },

    async loadSecrets() {
      const payload = await global.UIIICRDE.Bridge.listSecrets();
      this.state.secrets = payload.names || [];
      this.emit();
      return this.state.secrets;
    }
  };

  global.UIIICRDE = global.UIIICRDE || {};
  global.UIIICRDE.Store = Store;
})(window);
