// DS4U CSV and Chat Mapper XML round trip of the example project.
// The fixtures in fixtures/ are left untouched: test-entry-ds4u.cjs imports them.
const fs = require("fs");
const path = require("path");

const {
  deserialize,
  validateProject,
  exportEntryProjectToDialogueSystemCSV,
  importEntryProjectFromDialogueSystemCSV,
  exportEntryProjectToChatMapperXML,
  importEntryProjectFromChatMapperXML,
} = require(path.join(process.cwd(), "packages/core/dist/index.js"));

function check(label, project, warnings) {
  const conv = project.conversations[0];
  console.log(`${label}: ${project.actors.length} actors, ${project.conversations.length} conversations,`,
    `${conv?.entries.length} entries and ${conv?.links.length} links in the first, ${project.variables.length} variables`);
  if (warnings.length) console.log("Warnings:", warnings);
  const result = validateProject(project);
  if (!result.valid) {
    console.error("Validation issues:", result.errors);
    process.exit(1);
  }
  const start = conv?.entries.find((e) => e.kind === "start");
  console.log("START position:", start?.position);
}

function runTest() {
  console.log("=== Dialogue System for Unity Integration Test ===");
  const { project } = deserialize(fs.readFileSync("./fixtures/example-project.json", "utf8"));
  console.log("Loaded:", project.project.name);
  const entries = project.conversations[0].entries.length;

  console.log("\n--- CSV export and import ---");
  const csv = exportEntryProjectToDialogueSystemCSV(project);
  const fromCsv = importEntryProjectFromDialogueSystemCSV(csv.content);
  check("CSV", fromCsv.project, [...csv.warnings, ...fromCsv.warnings]);
  if (fromCsv.project.conversations[0].entries.length !== entries) {
    console.error("CSV round trip lost entries");
    process.exit(1);
  }

  console.log("\n--- Chat Mapper XML export and import ---");
  const xml = exportEntryProjectToChatMapperXML(project);
  const fromXml = importEntryProjectFromChatMapperXML(xml.content);
  check("XML", fromXml.project, [...xml.warnings, ...fromXml.warnings]);
  if (fromXml.project.conversations[0].entries.length !== entries) {
    console.error("XML round trip lost entries");
    process.exit(1);
  }

  console.log("\n>>> ALL DS4U INTEGRATION TESTS PASSED CLEANLY! <<<");
}

runTest();
