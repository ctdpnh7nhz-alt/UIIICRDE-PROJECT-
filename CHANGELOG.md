# Changelog

All notable changes are recorded here. The format follows Keep a Changelog and the project uses semantic
versioning for the engine and dossier schema (`verumseal/1`).

## [4.1.0] — 2026-11-28 — OBSIDIAN

### Added

- Six working OSINT modules, bringing the catalogue to 61 (35 FUNCTIONAL / 21 PARTIAL / 5 LOCKED):
  **SignalGrep** (56, indicators), **MeshTrace** (57, username footprint), **DomainLens** (58, DNS/RDAP/CT),
  **MapWeave** (59, dated satellite comparison), **DossierParse** (60, PDF text and metadata) and
  **ContactWeave** (61, email/phone pivots). Network access stays behind `allow_external_transmission`.
- In-tree DEFLATE (zlib) decoder and PDF text-layer extractor: uploaded PDFs are read locally, with page
  count, Info dictionary and honest reporting for scanned documents.
- `POST /api/v1/cases/{id}/sweep` for a local two-module pass that works without any gateway credential.
- `osint_lookup` agent tool and PDF text injected into evidence context.
- Geospatial view with ten provider deep links (Google Maps satellite/street, Google Earth historical,
  OpenStreetMap, Esri, Bing, Yandex, Sentinel Hub, NASA Worldview, Copernicus) and two dated frames with
  SHA-256 binding when live retrieval is enabled.
- Write-only credential settings: `GET /api/v1/settings/gateway` exposes only `configured`, plus
  `PUT`/`DELETE` and an explicit `POST /settings/gateway/test`. No key or provider model name reaches the UI.
- Chat-first interface rewritten around five views: workspace, evidence, geospatial, report and settings.
  The module matrix, model selector and raw JSON panels are gone.

### Changed

- Binary evidence upload now preserves the analyst-facing filename and content type; magic detection wins
  over generic browser headers, so PDFs and images are classified correctly.
- Findings are deduplicated at the ledger boundary; repeated sweeps no longer clone rows.
- Indicator values are de-duplicated, and overlapping base58 scans no longer emit a Bitcoin address twice.
- README, MODULES, API, BUILD, GOVERNANCE and release tooling moved to 4.1.0 / 61 modules / 44 tests.

### Fixed

- Staged binary uploads no longer stored a random staging name as `original_name`, which previously hid text
  evidence from the analyser.
- Tier pills no longer stretch across finding and evidence rows; custody events show actor, UTC time and
  detail; timestamps are rendered in UTC.

## [4.1.0] — 2026-11-28 — OBSIDIAN

### Added

- Hermetic C++20 core: JSON, crypto (SHA-256, BLAKE3, MD5, MurmurHash3, HMAC, ChaCha20, base64), streaming
  dual hasher, DSP/FFT, image decoding, EXIF/GPS, dHash, Hough, texture, thread pool.
- `ForensicDatabase`: WAL-mode SQLite 3.50.4 schema, case/evidence/finding/custody/review/audit/sandbox
  tables, append-only hash-chained custody ledger, `trg_invalidate_reviews_on_new_evidence`.
- `EvidenceIngestor`: 128 MiB ceiling, dual digest, dedupe by SHA-256, atomic read-only content-addressed
  blobs.
- 55 intelligence modules across GEOINT, MASINT, SOCMINT, FININT, CYBINT, HARDINT and LEGAL, with exact
  counts 29 FUNCTIONAL / 21 PARTIAL / 5 LOCKED.
- `GovernanceEnforcer` hard lock on modules 17, 22, 35, 43, 46 at registry, IPC and REST layers.
- `SecretVault`: DPAPI (Windows) and ChaCha20 + HMAC-SHA256 with a 0600 key file (POSIX); write-only API.
- `CaseSandbox`: allowlisted forensic tools, path canonicalisation, metacharacter rejection, timeout and
  process-tree termination with Win32 Job Objects / POSIX process groups.
- `AiOrchestrator`: deterministic planner, dual-pass verification, local Ollama default, opt-in external
  providers, untrusted-evidence wrapping and forged-tag neutralisation.
- Deterministic PDF writer and `VerumSeal` dossier with dual-hash seal manifest.
- Authenticated loopback API (13 route groups, 256-bit per-launch token) and headless CLI with
  `--self-check-governance`.
- Win32 + WebView2 desktop shell with dark titlebar, Mica backdrop, virtual local origin and in-process IPC.
- Obsidian Glass UI: five views, Ctrl+1…5, Ctrl+K palette, evidence dropzone, module matrix with 423 modal,
  custody timeline, sandbox terminal, vault and egress kill switch.
- `AgentOrchestrator`: Venice AI function-calling investigator with reasoning effort, web search,
  web scraping, citations, thinking traces and eight tools; locked modules blocked at the tool boundary.
- `VeniceClient` and `CurlCliHttpClient`: HTTPS through the system curl binary with a private config file
  (keys never on argv), verified against the live Venice model catalogue.
- `EphemeralSandbox`: throwaway Docker/Podman container with tmpfs, read-only root, no host mounts and no
  host fallback; returns `EPHEMERAL_SANDBOX_UNAVAILABLE` when no runtime exists.
- One-command installers (`install.sh`, `install.ps1`), tagged release workflow, expanded Ethical Source
  licence v1.1, and UI screenshots in `docs/screenshots`.
- Six GoogleTest suites (37 tests) and a CLI governance self-check registered with CTest.
- Windows and Linux CI workflows, CMake presets, vcpkg manifest, NSIS installer script and release packaging.

### Security

- Locked modules produce no findings and never enter the planner.
- Uncited `EXTERNAL_RECORD` findings are downgraded to `MODEL_HYPOTHESIS`.
- Evidence sanitisation neutralises forged `<system>`, `<assistant>`, `<tool>` tags and instruction prefixes.
- UI enforces a strict CSP with no remote origins.

### Known limits

- PARTIAL modules implement their documented local analysis; regional corpora and ONNX classifiers are the
  v4.x upgrade path.
- HTTPS adapters require the optional libcurl build; local Ollama over HTTP is the default transport.
- The desktop target requires MSVC and the WebView2 SDK and is not built on Linux.
