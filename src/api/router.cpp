#include "uiiicrde/api/router.hpp"

#include <algorithm>
#include <cstdlib>
#include <fstream>
#include <thread>

#include "uiiicrde/core/crypto.hpp"
#include "uiiicrde/core/paths.hpp"
#include "uiiicrde/modules/governance_enforcer.hpp"
#include "uiiicrde/orchestrator/agent.hpp"
#include "uiiicrde/orchestrator/ai_orchestrator.hpp"
#include "uiiicrde/sandbox/case_sandbox.hpp"
#include "uiiicrde/vault/auth_manager.hpp"

namespace uiiicrde {
namespace {

std::vector<std::string> split_path(const std::string& path) {
  std::vector<std::string> segments;
  std::string current;
  for (const char c : path) {
    if (c == '/') {
      if (!current.empty()) segments.push_back(current);
      current.clear();
    } else {
      current.push_back(c);
    }
  }
  if (!current.empty()) segments.push_back(current);
  return segments;
}

std::string content_type_for(const std::filesystem::path& path) {
  const std::string extension = [&] {
    std::string value = path.extension().string();
    std::transform(value.begin(), value.end(), value.begin(),
                   [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    return value;
  }();
  if (extension == ".html" || extension == ".htm") return "text/html; charset=utf-8";
  if (extension == ".css") return "text/css; charset=utf-8";
  if (extension == ".js") return "text/javascript; charset=utf-8";
  if (extension == ".json") return "application/json; charset=utf-8";
  if (extension == ".svg") return "image/svg+xml";
  if (extension == ".woff2") return "font/woff2";
  if (extension == ".woff") return "font/woff";
  if (extension == ".png") return "image/png";
  if (extension == ".jpg" || extension == ".jpeg") return "image/jpeg";
  if (extension == ".ico") return "image/x-icon";
  return "application/octet-stream";
}

}  // namespace

ApiRouter::ApiRouter(ForensicDatabase& database, ModuleRegistry& registry,
                     EvidenceIngestor& ingestor, SecretVault& vault,
                     std::filesystem::path ui_root)
    : database_(database),
      registry_(registry),
      ingestor_(ingestor),
      vault_(vault),
      ui_root_(std::move(ui_root)),
      started_millis_(unix_millis_now()) {}

ExecutionPolicy ApiRouter::policy_from_json(const Json& json) {
  ExecutionPolicy policy;
  policy.allow_external_transmission = json.at("allow_external_transmission").as_bool(false);
  policy.permit_warrant_unlock = json.at("permit_warrant_unlock").as_bool(false);
  policy.warrant_bundle_sha256 = json.at("warrant_bundle_sha256").as_string_or("");
  policy.founder_signature = json.at("founder_signature").as_string_or("");
  policy.founder_signature_secondary = json.at("founder_signature_secondary").as_string_or("");
  policy.authorized_by = json.at("authorized_by").as_string_or("analyst");
  policy.notes = json.at("notes").as_string_or("");
  return policy;
}

HttpResponseData ApiRouter::handle(const HttpRequest& request) {
  if (request.path.rfind("/api/", 0) == 0) {
    const std::string token = request.header("X-UIIICRDE-Token");
    if (!AuthManager::instance().verify(token)) {
      return HttpResponseData::error(401, "UNAUTHORIZED",
                                     "missing or invalid X-UIIICRDE-Token bearer token");
    }
    return handle_api(request);
  }
  if (request.method != "GET") {
    return HttpResponseData::error(405, "METHOD_NOT_ALLOWED", "static layer is read-only");
  }
  return handle_static(request);
}

HttpResponseData ApiRouter::handle_static(const HttpRequest& request) {
  std::string relative = request.path == "/" ? "index.html" : request.path;
  if (!relative.empty() && relative.front() == '/') relative.erase(0, 1);
  if (relative.find("..") != std::string::npos) {
    return HttpResponseData::error(400, "PATH_REJECTED", "path traversal rejected");
  }
  const std::filesystem::path candidate = ui_root_ / relative;
  if (!paths::is_within(ui_root_, candidate)) {
    return HttpResponseData::error(403, "PATH_OUTSIDE_UI", "path outside the UI root");
  }
  std::ifstream input(candidate, std::ios::binary);
  if (!input) {
    return HttpResponseData::error(404, "UI_FILE_NOT_FOUND", "no such UI asset: " + relative);
  }
  std::string content((std::istreambuf_iterator<char>(input)), std::istreambuf_iterator<char>());
  return HttpResponseData::file(content, content_type_for(candidate));
}

HttpResponseData ApiRouter::health() {
  Json body = Json::object();
  body["success"] = true;
  body["product"] = kProductName;
  body["version"] = kProductVersion;
  body["codename"] = kProductCodename;
  body["uptime_ms"] = unix_millis_now() - started_millis_;
  body["hardware_threads"] = static_cast<std::int64_t>(std::thread::hardware_concurrency());
  body["modules_registered"] = static_cast<std::int64_t>(registry_.size());
  body["locked_modules"] = Json::array();
  for (const int module_id : GovernanceEnforcer::locked_module_ids()) {
    body["locked_modules"].push_back(module_id);
  }
  body["local_only"] = true;
  body["storage_root"] = paths::storage_root().generic_string();
  body["vault_backend"] = vault_.using_dpapi() ? "windows-dpapi" : "chacha20-hmac";
  body["sqlite"] = "3.50.4-amalgamation";
  body["dossier_schema"] = kDossierSchemaVersion;
  return HttpResponseData::json(200, body);
}

bool ApiRouter::case_exists(const std::string& case_id) const {
  return database_.get_case(case_id).has_value();
}

std::vector<EvidenceRef> ApiRouter::evidence_refs(const std::string& case_id) const {
  std::vector<EvidenceRef> refs;
  for (const EvidenceRecord& record : database_.list_evidence(case_id)) {
    refs.push_back(record.to_ref());
  }
  return refs;
}

void ApiRouter::persist_findings(const std::string& case_id, const ModuleResult& result) {
  for (const Finding& finding : result.findings) {
    database_.insert_finding(case_id, 0, result.module_id, result.module_name,
                             std::string(to_string(finding.tier)), finding.title, finding.value,
                             finding.confidence,
                             finding.source.has_value() ? finding.source->url : "",
                             finding.source.has_value() ? finding.source->retrieved_utc : "");
  }
}

HttpResponseData ApiRouter::create_case(const Json& body) {
  const std::string title = body.at("title").as_string_or("");
  if (title.empty() || title.size() > 200) {
    return HttpResponseData::error(400, "CASE_TITLE_INVALID",
                                   "title is required and must be <= 200 characters");
  }
  const std::string case_id = database_.create_case(
      title, body.at("summary").as_string_or(""),
      body.at("created_by").as_string_or("analyst"),
      body.at("classification").as_string_or("UNCLASSIFIED"));
  if (case_id.empty()) {
    return HttpResponseData::error(500, "CASE_CREATE_FAILED", database_.last_error());
  }
  database_.log_audit(body.at("created_by").as_string_or("analyst"), "CASE_CREATE", case_id);
  const auto record = database_.get_case(case_id);
  Json response = Json::object();
  response["success"] = true;
  response["case"] = record.has_value() ? record->to_json() : Json::object();
  return HttpResponseData::json(201, response);
}

HttpResponseData ApiRouter::list_cases() {
  Json array = Json::array();
  for (const CaseRecord& record : database_.list_cases()) array.push_back(record.to_json());
  Json body = Json::object();
  body["success"] = true;
  body["cases"] = array;
  body["count"] = static_cast<std::int64_t>(array.size());
  return HttpResponseData::json(200, body);
}

HttpResponseData ApiRouter::ingest_evidence(const std::string& case_id,
                                            const HttpRequest& request) {
  if (!case_exists(case_id)) {
    return HttpResponseData::error(404, "CASE_NOT_FOUND", "no case with id " + case_id);
  }
  const Json body = request.json_body();
  std::filesystem::path source;
  std::filesystem::path temporary;
  if (body.at("path").is_string()) {
    source = body.at("path").as_string();
  } else if (!request.body.empty() && !request.header("X-UIIICRDE-Filename").empty()) {
    std::string error;
    const std::filesystem::path staging =
        paths::storage_root() / "incoming" / crypto::random_token_hex(8);
    if (!paths::ensure_directory(staging.parent_path(), &error)) {
      return HttpResponseData::error(500, "STAGING_FAILED", error);
    }
    temporary = staging;
    std::ofstream output(temporary, std::ios::binary | std::ios::trunc);
    if (!output) {
      return HttpResponseData::error(500, "STAGING_FAILED", "cannot stage uploaded evidence");
    }
    output.write(request.body.data(), static_cast<std::streamsize>(request.body.size()));
    source = temporary;
  } else {
    return HttpResponseData::error(400, "EVIDENCE_SOURCE_REQUIRED",
                                   "supply {\"path\":\"...\"} or a binary body with "
                                   "X-UIIICRDE-Filename");
  }
  const auto result = ingestor_.ingest(case_id, source, body.at("actor").as_string_or("analyst"),
                                       body.at("media_type").as_string_or(""),
                                       body.at("notes").as_string_or(""));
  if (!temporary.empty()) {
    std::error_code ec;
    std::filesystem::remove(temporary, ec);
  }
  if (!result.ok) {
    return HttpResponseData::error(static_cast<int>(result.http_status), result.error.code,
                                   result.error.message);
  }
  Json response = Json::object();
  response["success"] = true;
  response["duplicate"] = result.duplicate;
  response["evidence"] = result.record.to_json();
  response["has_valid_human_review"] = database_.has_valid_human_review(case_id);
  return HttpResponseData::json(static_cast<int>(result.http_status), response);
}

HttpResponseData ApiRouter::custody(const std::string& case_id) {
  if (!case_exists(case_id)) {
    return HttpResponseData::error(404, "CASE_NOT_FOUND", "no case with id " + case_id);
  }
  std::string error;
  const bool chain_ok = database_.verify_custody_chain(case_id, &error);
  Json events = Json::array();
  for (const CustodyEvent& event : database_.custody_ledger(case_id)) {
    events.push_back(event.to_json());
  }
  Json body = Json::object();
  body["success"] = true;
  body["case_id"] = case_id;
  body["chain_valid"] = chain_ok;
  body["chain_error"] = error;
  body["events"] = events;
  Json evidence = Json::array();
  for (const EvidenceRecord& record : database_.list_evidence(case_id)) {
    evidence.push_back(record.to_json());
  }
  body["evidence"] = evidence;
  body["has_valid_human_review"] = database_.has_valid_human_review(case_id);
  body["evidence_digest"] = database_.current_evidence_digest(case_id);
  return HttpResponseData::json(200, body);
}

HttpResponseData ApiRouter::review(const std::string& case_id, const Json& body) {
  if (!case_exists(case_id)) {
    return HttpResponseData::error(404, "CASE_NOT_FOUND", "no case with id " + case_id);
  }
  const std::string reviewer = body.at("reviewer").as_string_or("");
  const std::string statement = body.at("statement").as_string_or("");
  if (reviewer.empty() || statement.empty()) {
    return HttpResponseData::error(400, "REVIEW_FIELDS_REQUIRED",
                                   "reviewer and statement are required");
  }
  if (database_.list_evidence(case_id).empty()) {
    return HttpResponseData::error(409, "REVIEW_NO_EVIDENCE",
                                   "cannot sign off a case with no evidence");
  }
  const std::int64_t id = database_.record_human_review(case_id, reviewer, statement);
  if (id == 0) {
    return HttpResponseData::error(500, "REVIEW_PERSIST_FAILED", database_.last_error());
  }
  database_.append_custody_event(case_id, 0, "HUMAN_REVIEW", reviewer, statement);
  database_.log_audit(reviewer, "HUMAN_REVIEW", "review " + std::to_string(id));
  const auto review_record = database_.latest_human_review(case_id);
  Json response = Json::object();
  response["success"] = true;
  response["review"] = review_record.has_value() ? review_record->to_json() : Json::object();
  return HttpResponseData::json(201, response);
}

HttpResponseData ApiRouter::modules() const {
  Json array = Json::array();
  for (const ModuleDescriptor& descriptor : registry_.list_all()) {
    array.push_back(descriptor.to_json());
  }
  const auto counts = registry_.status_counts();
  Json body = Json::object();
  body["success"] = true;
  body["modules"] = array;
  body["count"] = static_cast<std::int64_t>(array.size());
  body["status_counts"] = Json::object();
  body["status_counts"]["FUNCTIONAL"] =
      static_cast<std::int64_t>(counts.at(ModuleStatus::Functional));
  body["status_counts"]["PARTIAL"] = static_cast<std::int64_t>(counts.at(ModuleStatus::Partial));
  body["status_counts"]["LOCKED_HTTP_423"] =
      static_cast<std::int64_t>(counts.at(ModuleStatus::LockedHttp423));
  return HttpResponseData::json(200, body);
}

HttpResponseData ApiRouter::run_module(int module_id, const Json& body) {
  const std::string case_id = body.at("case_id").as_string_or("");
  if (!case_id.empty() && !case_exists(case_id)) {
    return HttpResponseData::error(404, "CASE_NOT_FOUND", "no case with id " + case_id);
  }
  ModuleContext context;
  context.case_id = case_id;
  context.params = body.at("params");
  context.policy = policy_from_json(body.at("policy"));
  context.actor = context.policy.authorized_by.empty() ? "analyst" : context.policy.authorized_by;
  context.database = &database_;
  if (!case_id.empty()) {
    context.evidence = evidence_refs(case_id);
    context.workspace = paths::case_workspace(case_id);
  }
  const SecretVault* vault = &vault_;
  context.secret_lookup = [vault](const std::string& name) {
    std::string error;
    return vault->load_secret(name, &error);
  };
  const ModuleResult result = registry_.dispatch(module_id, context);
  if (!case_id.empty() && result.success) {
    persist_findings(case_id, result);
    database_.append_custody_event(case_id, 0, "MODULE_EXECUTED", context.actor,
                                   "module=" + std::to_string(module_id) + " name=" +
                                       result.module_name);
  }
  database_.log_audit(context.actor, "MODULE_RUN", std::to_string(module_id),
                      context.policy.allow_external_transmission ? "external-opt-in" : "local-only",
                      crypto::to_hex(crypto::sha256(body.dump())));
  Json response = Json::object();
  response["success"] = result.success;
  response["result"] = result.to_json();
  if (!result.error.ok()) response["error"] = result.error.to_json();
  return HttpResponseData::json(static_cast<int>(result.http_status), response);
}

HttpResponseData ApiRouter::orchestrate(const Json& body) {
  const std::string case_id = body.at("case_id").as_string_or("");
  const std::string prompt = body.at("prompt").as_string_or("");
  if (case_id.empty() || prompt.empty()) {
    return HttpResponseData::error(400, "ORCHESTRATOR_INPUT_REQUIRED",
                                   "case_id and prompt are required");
  }
  if (!case_exists(case_id)) {
    return HttpResponseData::error(404, "CASE_NOT_FOUND", "no case with id " + case_id);
  }
  ExecutionPolicy policy = policy_from_json(body.at("policy"));
  if (!body.at("policy").is_object() && body.at("allow_external_transmission").is_bool()) {
    policy.allow_external_transmission = body.at("allow_external_transmission").as_bool();
  }
  AiOrchestrator orchestrator(registry_, &database_, &vault_, default_http_client());
  OrchestratorReport report =
      orchestrator.run(case_id, prompt, policy, evidence_refs(case_id),
                       body.at("use_llm").as_bool(true), body.at("llm"));
  Json response = Json::object();
  response["success"] = report.ok;
  response["report"] = report.to_json();
  if (!report.error.ok()) response["error"] = report.error.to_json();
  return HttpResponseData::json(static_cast<int>(report.http_status), response);
}

HttpResponseData ApiRouter::agent_tools() const {
  Json tools = Json::array();
  for (const VeniceTool& tool : AgentOrchestrator::tools()) {
    Json item = Json::object();
    item["name"] = tool.name;
    item["description"] = tool.description;
    item["parameters"] = tool.parameters;
    tools.push_back(item);
  }
  Json body = Json::object();
  body["success"] = true;
  body["provider"] = "venice-ai";
  body["model"] = VeniceClient::default_model();
  body["tools"] = tools;
  return HttpResponseData::json(200, body);
}

HttpResponseData ApiRouter::agent_run(const Json& body) {
  const std::string case_id = body.at("case_id").as_string_or("");
  const std::string prompt = body.at("prompt").as_string_or("");
  if (case_id.empty() || prompt.empty()) {
    return HttpResponseData::error(400, "AGENT_INPUT_REQUIRED",
                                   "case_id and prompt are required");
  }
  if (!case_exists(case_id)) {
    return HttpResponseData::error(404, "CASE_NOT_FOUND", "no case with id " + case_id);
  }
  ExecutionPolicy policy = policy_from_json(body.at("policy"));
  if (!body.at("policy").is_object() && body.at("allow_external_transmission").is_bool()) {
    policy.allow_external_transmission = body.at("allow_external_transmission").as_bool();
  }
  if (policy.authorized_by.empty()) policy.authorized_by = "ui-analyst";
  AgentOrchestrator agent(registry_, &database_, &vault_, default_http_client());
  const AgentReport report =
      agent.run(case_id, prompt, policy, evidence_refs(case_id), body.at("options"));
  Json response = Json::object();
  response["success"] = report.ok;
  response["report"] = report.to_json();
  if (!report.error.ok()) response["error"] = report.error.to_json();
  return HttpResponseData::json(static_cast<int>(report.http_status), response);
}

HttpResponseData ApiRouter::sandbox_exec(const Json& body) {
  const std::string case_id = body.at("case_id").as_string_or("");
  if (!case_exists(case_id)) {
    return HttpResponseData::error(404, "CASE_NOT_FOUND", "no case with id " + case_id);
  }
  std::vector<std::string> argv;
  for (const Json& item : body.at("argv").items()) {
    if (item.is_string()) argv.push_back(item.as_string());
  }
  if (argv.empty()) {
    return HttpResponseData::error(400, "SANDBOX_ARGV_REQUIRED", "argv array is required");
  }
  const int timeout_ms = static_cast<int>(body.at("timeout_ms").as_int64(10000));
  CaseSandbox sandbox(paths::case_workspace(case_id));
  const SandboxResult result = sandbox.execute(argv, timeout_ms);
  Json argv_json = Json::array();
  for (const std::string& argument : argv) argv_json.push_back(argument);
  database_.record_sandbox_exec(case_id, body.at("actor").as_string_or("analyst"), argv.front(),
                                argv_json.dump(), result.exit_code, result.duration_ms,
                                result.timed_out, result.stdout_sha256, result.stderr_sha256);
  database_.log_audit(body.at("actor").as_string_or("analyst"), "SANDBOX_EXEC", argv.front(),
                      "case-workspace", result.stdout_sha256);
  Json response = Json::object();
  response["success"] = result.ok;
  response["result"] = result.to_json();
  return HttpResponseData::json(static_cast<int>(result.http_status), response);
}

HttpResponseData ApiRouter::store_secret(const Json& body) {
  const std::string name = body.at("name").as_string_or("");
  const std::string value = body.at("value").as_string_or("");
  if (!SecretVault::is_valid_secret_name(name) || value.empty()) {
    return HttpResponseData::error(400, "SECRET_INVALID",
                                   "name must match [A-Za-z0-9_.-]{1,64} and value must be "
                                   "non-empty");
  }
  std::string error;
  if (!vault_.store_secret(name, value, &error)) {
    return HttpResponseData::error(400, "SECRET_STORE_FAILED", error);
  }
  database_.log_audit(body.at("actor").as_string_or("analyst"), "VAULT_STORE", name, "vault",
                      crypto::to_hex(crypto::sha256("stored:" + name)));
  HttpResponseData response;
  response.status = 204;
  return response;
}

HttpResponseData ApiRouter::list_secrets() const {
  Json names = Json::array();
  for (const std::string& name : vault_.list_secret_names()) names.push_back(name);
  Json body = Json::object();
  body["success"] = true;
  body["names"] = names;
  body["backend"] = vault_.using_dpapi() ? "windows-dpapi" : "chacha20-hmac";
  return HttpResponseData::json(200, body);
}

HttpResponseData ApiRouter::dossier(const std::string& case_id, const Json& body) {
  if (!case_exists(case_id)) {
    return HttpResponseData::error(404, "CASE_NOT_FOUND", "no case with id " + case_id);
  }
  ModuleContext context;
  context.case_id = case_id;
  context.evidence = evidence_refs(case_id);
  context.policy = policy_from_json(body.at("policy"));
  context.actor = body.at("actor").as_string_or("analyst");
  context.database = &database_;
  context.workspace = paths::case_workspace(case_id);
  const ModuleResult result = registry_.dispatch(55, context);
  Json response = Json::object();
  response["success"] = result.success;
  response["result"] = result.to_json();
  if (!result.error.ok()) response["error"] = result.error.to_json();
  const int status = result.success ? static_cast<int>(HttpStatus::Created)
                                    : static_cast<int>(result.http_status);
  return HttpResponseData::json(status, response);
}

HttpResponseData ApiRouter::findings(const std::string& case_id) const {
  if (!case_exists(case_id)) {
    return HttpResponseData::error(404, "CASE_NOT_FOUND", "no case with id " + case_id);
  }
  Json array = Json::array();
  for (const FindingRecord& record : database_.list_findings(case_id)) {
    array.push_back(record.to_json());
  }
  Json body = Json::object();
  body["success"] = true;
  body["findings"] = array;
  body["count"] = static_cast<std::int64_t>(array.size());
  return HttpResponseData::json(200, body);
}

HttpResponseData ApiRouter::audit(const HttpRequest& request) const {
  const std::int64_t limit = std::max<std::int64_t>(1, std::min<std::int64_t>(
      500, std::strtoll(request.query_value("limit").c_str(), nullptr, 10) == 0
               ? 100
               : std::strtoll(request.query_value("limit").c_str(), nullptr, 10)));
  Json array = Json::array();
  for (const Json& entry : database_.audit_entries(static_cast<std::size_t>(limit))) {
    array.push_back(entry);
  }
  Json body = Json::object();
  body["success"] = true;
  body["entries"] = array;
  return HttpResponseData::json(200, body);
}

HttpResponseData ApiRouter::handle_api(const HttpRequest& request) {
  const std::vector<std::string> segments = split_path(request.path);
  if (segments.size() >= 2 && segments[0] == "api" && segments[1] == "v1") {
    if (segments.size() == 3 && segments[2] == "health") return health();
    if (segments.size() == 3 && segments[2] == "modules") return modules();
    if (segments.size() == 3 && segments[2] == "cases") {
      if (request.method == "GET") return list_cases();
      if (request.method == "POST") return create_case(request.json_body());
    }
    if (segments.size() == 3 && segments[2] == "audit") return audit(request);
    if (segments.size() >= 3 && segments[2] == "modules" && segments.size() == 5 &&
        segments[4] == "run" && request.method == "POST") {
      return run_module(std::atoi(segments[3].c_str()), request.json_body());
    }
    if (segments.size() >= 4 && segments[2] == "cases") {
      const std::string& case_id = segments[3];
      if (segments.size() == 4 && request.method == "GET") {
        const auto record = database_.get_case(case_id);
        if (!record.has_value()) {
          return HttpResponseData::error(404, "CASE_NOT_FOUND", "no case with id " + case_id);
        }
        Json body = Json::object();
        body["success"] = true;
        body["case"] = record->to_json();
        return HttpResponseData::json(200, body);
      }
      if (segments.size() == 5 && segments[4] == "evidence") {
        return ingest_evidence(case_id, request);
      }
      if (segments.size() == 5 && segments[4] == "custody") return custody(case_id);
      if (segments.size() == 5 && segments[4] == "review") {
        return review(case_id, request.json_body());
      }
      if (segments.size() == 5 && segments[4] == "dossier") {
        return dossier(case_id, request.json_body());
      }
      if (segments.size() == 5 && segments[4] == "findings") return findings(case_id);
    }
    if (segments.size() == 4 && segments[2] == "orchestrator" && segments[3] == "run") {
      return orchestrate(request.json_body());
    }
    if (segments.size() >= 3 && segments[2] == "agent") {
      if (segments.size() == 4 && segments[3] == "tools") return agent_tools();
      if (segments.size() == 4 && segments[3] == "run" && request.method == "POST") {
        return agent_run(request.json_body());
      }
    }
    if (segments.size() == 4 && segments[2] == "sandbox" && segments[3] == "exec") {
      return sandbox_exec(request.json_body());
    }
    if (segments.size() == 4 && segments[2] == "vault" && segments[3] == "secrets") {
      if (request.method == "GET") return list_secrets();
      if (request.method == "POST") return store_secret(request.json_body());
    }
  }
  return HttpResponseData::error(404, "ROUTE_NOT_FOUND", "no API route matches " + request.path);
}

}  // namespace uiiicrde
