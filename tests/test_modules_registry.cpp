#include <gtest/gtest.h>

#include <algorithm>
#include <map>
#include <set>
#include <string>
#include <vector>

#include "uiiicrde/modules/governance_enforcer.hpp"
#include "uiiicrde/modules/module_registry.hpp"

namespace uiiicrde {
namespace {

const std::map<std::string, std::size_t> kExpectedDisciplines = {
    {"GEOINT", 11}, {"MASINT", 9}, {"SOCMINT", 12}, {"FININT", 10},
    {"CYBINT", 11}, {"HARDINT", 6}, {"LEGAL", 2}};

TEST(ModulesRegistry, RegistersExactlySixtyOneModulesOnce) {
  const ModuleRegistry registry = ModuleRegistry::create_default();
  EXPECT_EQ(registry.size(), 61u);
  const auto descriptors = registry.list_all();
  ASSERT_EQ(descriptors.size(), 61u);

  std::set<int> ids;
  std::set<std::string> names;
  for (const ModuleDescriptor& descriptor : descriptors) {
    EXPECT_TRUE(ids.insert(descriptor.id).second) << "duplicate id " << descriptor.id;
    EXPECT_TRUE(names.insert(descriptor.name).second) << "duplicate name " << descriptor.name;
    EXPECT_FALSE(descriptor.name.empty());
    EXPECT_FALSE(descriptor.summary.empty());
    EXPECT_FALSE(descriptor.algorithm.empty());
    EXPECT_GE(descriptor.id, 1);
    EXPECT_LE(descriptor.id, 61);
  }
  for (int id = 1; id <= 61; ++id) {
    EXPECT_TRUE(ids.count(id) == 1) << "missing module " << id;
    EXPECT_TRUE(registry.has(id)) << "registry lookup failed for " << id;
  }
}

TEST(ModulesRegistry, StatusCountsMatchTheSpecification) {
  const ModuleRegistry registry = ModuleRegistry::create_default();
  const auto counts = registry.status_counts();
  ASSERT_EQ(counts.size(), 3u);
  EXPECT_EQ(counts.at(ModuleStatus::Functional), 35u);
  EXPECT_EQ(counts.at(ModuleStatus::Partial), 21u);
  EXPECT_EQ(counts.at(ModuleStatus::LockedHttp423), 5u);
  EXPECT_EQ(counts.at(ModuleStatus::Functional) + counts.at(ModuleStatus::Partial) +
                counts.at(ModuleStatus::LockedHttp423),
            61u);
}

TEST(ModulesRegistry, CategoryDistributionMatchesTheCatalogue) {
  const ModuleRegistry registry = ModuleRegistry::create_default();
  std::size_t total = 0;
  for (const auto& [name, expected] : kExpectedDisciplines) {
    const auto category = category_from_string(name);
    ASSERT_TRUE(category.has_value()) << name;
    const auto modules = registry.list_by_category(*category);
    EXPECT_EQ(modules.size(), expected) << name;
    total += modules.size();
    for (const ModuleDescriptor& descriptor : modules) {
      EXPECT_EQ(descriptor.category, *category);
    }
  }
  EXPECT_EQ(total, 61u);
}

TEST(ModulesRegistry, OsintExpansionModulesAreRegistered) {
  const ModuleRegistry registry = ModuleRegistry::create_default();
  const std::map<int, std::string> expected = {
      {56, "SignalGrep"},  {57, "MeshTrace"},    {58, "DomainLens"},
      {59, "MapWeave"},    {60, "DossierParse"}, {61, "ContactWeave"}};
  for (const auto& [id, name] : expected) {
    const IIntelModule* module = registry.find(id);
    ASSERT_NE(module, nullptr) << "module " << id;
    EXPECT_EQ(std::string(module->name()), name);
    EXPECT_NE(module->status(), ModuleStatus::LockedHttp423);
  }
  EXPECT_EQ(registry.find(59)->category(), ModuleCategory::Geoint);
  EXPECT_EQ(registry.find(60)->category(), ModuleCategory::Legal);
  EXPECT_EQ(registry.find(57)->category(), ModuleCategory::Socmint);
}

TEST(ModulesRegistry, LockedFlagsAgreeWithTheGovernanceEnforcer) {
  const ModuleRegistry registry = ModuleRegistry::create_default();
  for (const ModuleDescriptor& descriptor : registry.list_all()) {
    const bool locked = descriptor.status == ModuleStatus::LockedHttp423;
    EXPECT_EQ(locked, GovernanceEnforcer::is_locked(descriptor.id))
        << "module " << descriptor.id << " " << descriptor.name;
    if (locked) {
      EXPECT_TRUE(descriptor.locked());
    }
  }
}

TEST(ModulesRegistry, SpecificModuleIdentitiesAreStable) {
  const ModuleRegistry registry = ModuleRegistry::create_default();
  const std::map<int, std::string> expected = {
      {1, "ChronoFrame"},   {3, "ShadowCalc"},    {11, "GridHum"},
      {17, "KeystrokeAcoustics"}, {23, "AvatarDecompress"}, {25, "SnowflakeTimer"},
      {30, "PeelBreaker"},  {34, "MempoolSentry"}, {35, "MixerDeanonymizer"},
      {40, "ShieldPierce"}, {46, "VPNLeaker"},    {53, "SDRSpectrumAnalyzer"},
      {55, "VerumSeal"}};
  for (const auto& [id, name] : expected) {
    const IIntelModule* module = registry.find(id);
    ASSERT_NE(module, nullptr) << "module " << id;
    EXPECT_EQ(std::string(module->name()), name) << "module " << id;
  }
  EXPECT_EQ(std::string(registry.find(55)->name()), "VerumSeal");
  EXPECT_EQ(registry.find(55)->category(), ModuleCategory::Legal);
  EXPECT_EQ(registry.find(55)->status(), ModuleStatus::Functional);
}

}  // namespace
}  // namespace uiiicrde
