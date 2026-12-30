// One CSV per language, in the layout of DS4U's Localization Export (issue #194).
const path = require("path");
const fs = require("fs");
const assert = require("assert");
const core = require(path.join(__dirname, "../packages/core/dist/index.js"));

let passed = 0;
function run(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}
const example = () => core.deserialize(fs.readFileSync(path.join(__dirname, "../fixtures/example-project.json"), "utf8")).project;
const file = (lines) => "\uFEFF" + lines.map((l) => l + "\r\n").join("");
const DIALOGUE = "Conversation ID,Entry ID,Actor,Original Text,Translated Text [fr],Original Menu,Translated Menu [fr],Description";
const ACTORS = "Name, Display Name, Translated Display Name";

/** One conversation: START, a line of two rows with quotes, and a menu answer. */
function project() {
  const p = example();
  const [okami, meow] = p.actors;
  Object.assign(okami, { name: "Okami", fields: [{ title: "Display Name", type: "Text", value: "Okami, the wolf" }] });
  Object.assign(meow, { name: "Meow", fields: [] });
  p.actors = [okami, meow];
  const c = p.conversations[0];
  const [start, line, answer] = [c.entries.find((e) => e.kind === "start"), ...c.entries.filter((e) => e.kind === "entry")];
  const blank = { menuText: "", dialogueText: "", description: "", fields: [], actorId: null };
  Object.assign(start, blank, { externalId: 0 });
  Object.assign(line, blank, { externalId: 1, actorId: meow.id, dialogueText: 'Hey, "you"!\nStop.' });
  Object.assign(answer, blank, { externalId: 2, actorId: okami.id, menuText: "Run", description: "Shy" });
  Object.assign(c, { title: "Harbor", externalId: 4, actorId: okami.id, entries: [answer, start, line], links: [] });
  p.conversations = [c];
  p.localization = { mainLanguage: "English", languages: [{ code: "fr", name: "French" }] };
  return p;
}
const entry = (p, id) => p.conversations[0].entries.find((e) => e.externalId === id);
const field = (r, title) => r.fields.find((f) => f.title === title);
const apply = (p, text, canEdit) => core.applyLocalizationFile(p, core.readLocalizationCsv(text), canEdit);
const filled = (translated, menu = "") => file(["fr", DIALOGUE, "4,0,Okami,,,,,", `4,1,Meow,"Hey, ""you""!\\nStop.",${translated},,,`, `4,2,Okami,,,Run,${menu},Shy`]);

console.log("Localization CSV");

run("the files are laid out like DS4U's", () => {
  const files = core.exportLocalizationCsv(project(), "fr");
  assert.deepEqual(files.map((f) => f.name), ["Dialogue_fr.csv", "Actors_fr.csv"]);
  assert.equal(files[0].content, filled(""));
  assert.equal(files[1].content, file(["fr", ACTORS, 'Okami, "Okami, the wolf", ', "Meow, , "]));
});

run("filled files are read into the right texts and exported again", () => {
  let p = project();
  const d = apply(p, filled("Hé !\\nArrête.", "Fuir"));
  assert.deepEqual(d.report, { added: 2, replaced: 0, same: 0, empty: 0, outdated: 0, skipped: [] });
  assert.equal(field(entry(d.project, 1), "fr").value, "Hé !\nArrête.");
  assert.equal(field(entry(d.project, 1), "fr").type, "Localization");
  assert.equal(field(entry(d.project, 2), "Menu Text fr").value, "Fuir");
  assert.equal(entry(p, 1).fields.length, 0, "the project given is not changed");
  const a = apply(d.project, file(["fr", ACTORS, 'Okami, "Okami, the wolf", "Okami, le loup"', "Meow, , Miaou"]));
  assert.deepEqual(a.project.actors.map((x) => field(x, "Display Name fr").value), ["Okami, le loup", "Miaou"]);
  const again = core.exportLocalizationCsv(a.project, "fr");
  assert.equal(again[0].content, filled("Hé !\\nArrête.", "Fuir"));
  const back = apply(a.project, again[0].content);
  assert.equal(back.project, a.project, "importing what is there changes nothing");
  assert.equal(back.report.same, 2);
});

run("empty cells keep the translation, different ones replace it", () => {
  const p = apply(project(), filled("Un", "Fuir")).project;
  const { project: next, report } = apply(p, filled("Deux"));
  assert.equal(field(entry(next, 1), "fr").value, "Deux");
  assert.equal(field(entry(next, 2), "Menu Text fr").value, "Fuir");
  assert.deepEqual([report.added, report.replaced, report.empty], [0, 1, 1]);
});

run("a translation of an original that has changed since is outdated", () => {
  const p = project();
  entry(p, 1).dialogueText = "Come in.";
  const { project: next, report } = apply(p, filled("Arrête."));
  assert.equal(report.outdated, 1);
  const e = entry(next, 1);
  assert.deepEqual(core.getTranslation(e.fields, { base: "", original: e.dialogueText }, "fr"), { text: "Arrête.", outdated: true, source: 'Hey, "you"!\nStop.' });
  // Sent out and back untouched, it stays outdated.
  const back = apply(next, core.exportLocalizationCsv(next, "fr")[0].content).project;
  assert.equal(core.getTranslation(entry(back, 1).fields, { base: "", original: "Come in." }, "fr").outdated, true);
});

run("rows that lead nowhere, and locked conversations, are reported", () => {
  const text = file(["fr", DIALOGUE, "4,9,,Hi,Salut,,,", "7,1,,Hi,Salut,,,", "7,2,,Hi,,,,", ",,,Hi,Salut,,,"]);
  const r = apply(project(), text).report;
  assert.equal(r.skipped.length, 3, "rows without a translation don't matter");
  assert.match(r.skipped[0], /^Row 3: "Harbor" has no entry 9/);
  assert.equal(apply(project(), file(["fr", ACTORS, "Friday, , Vendredi"])).report.skipped.length, 1);
  const p = project();
  const locked = apply(p, filled("Un"), () => false);
  assert.equal(locked.project, p);
  assert.match(locked.report.skipped[0], /locked/);
});

run("a new language is added to the project, once it has a translation", () => {
  const ja = (t) => filled(t).replace("fr", "ja").replaceAll("[fr]", "[ja]");
  assert.deepEqual(apply(project(), ja("止まれ")).project.localization.languages.map((l) => [l.code, l.name]), [["fr", "French"], ["ja", "Japanese"]]);
  assert.equal(apply(project(), ja("")).project.localization.languages.length, 1);
  assert.ok(field(entry(apply(project(), filled("Un").replace("fr", "FR")).project, 1), "fr"), "the project's spelling of the code is kept");
});

run("files saved by a spreadsheet and files with conversation titles are read", () => {
  const semicolons = ["fr;;;;;;;", DIALOGUE.replaceAll(",", ";"), '4;1;Meow;"Hey, ""you""!\\nStop.";"Un; deux";;;'].join("\n");
  const { project: p, report } = apply(project(), semicolons);
  assert.equal(field(entry(p, 1), "fr").value, "Un; deux");
  assert.equal(report.outdated, 0);
  const titled = file(["fr", DIALOGUE.replace("Conversation ID", "Conversation Title"), "Harbor,1,Meow,,Un,,,"]);
  assert.equal(field(entry(apply(project(), titled).project, 1), "fr").value, "Un");
});

run("other files are not taken for language files", () => {
  assert.equal(core.readLocalizationCsv(core.exportEntryProjectToDialogueSystemCSV(project()).content), null);
  for (const text of ["", "fr", "fr\r\nName,Age\r\n", "a,b\nc,d\n"]) assert.equal(core.readLocalizationCsv(text), null, text);
});

run("conversations keep the ID they were exported with", () => {
  const p = project();
  assert.equal(core.withConversationIds(p), p);
  const first = JSON.parse(JSON.stringify(p.conversations[0]));
  Object.assign(first, { id: "11111111-1111-4111-8111-111111111111", title: "Intro", externalId: null });
  first.entries.forEach((e, i) => (e.id = `22222222-2222-4222-8222-22222222222${i}`));
  p.conversations = [first, { ...p.conversations[0], externalId: null }];
  const pinned = core.withConversationIds(p);
  assert.deepEqual(pinned.conversations.map((c) => c.externalId), [1, 2]);
  const text = core.exportLocalizationCsv(pinned, "fr")[0].content.replace(/^(2,1,.*Stop\."),/m, "$1,Arrête.");
  const left = { ...pinned, conversations: [pinned.conversations[1]] };
  assert.equal(field(entry(apply(left, text).project, 1), "fr").value, "Arrête.");
});

run("two actors with one name each get their own row", () => {
  const p = project();
  p.actors[1].name = "Okami";
  const r = apply(p, file(["fr", ACTORS, "Okami, , Un", "Okami, , Deux"])).project;
  assert.deepEqual(r.actors.map((a) => field(a, "Display Name fr").value), ["Un", "Deux"]);
});

const QUESTS =
  "Name,Display Name,Translated Display Name [fr],Group,Translated Group [fr],Description,Translated Description [fr],Success Description,Translated Success Description [fr],Failure Description,Translated Failure Description [fr],Entry 1,Translated Entry [1],Entry 2,Translated Entry [2]";
/** Two quests, one without a Display Name, and an item, which has no file. */
function withQuests() {
  const p = project();
  const item = (n, name, more) => core.ItemSchema.parse({ id: `33333333-3333-4333-8333-33333333333${n}`, name, ...more });
  const text = (title, value) => ({ title, type: "Text", value });
  p.items = [
    item(1, "Main/Lantern", { description: "Find it, quick.", successDescription: "Found.", fields: [text("Display Name", "The Lantern"), text("Group", "Main"), text("Entry Count", "2"), text("Entry 1", "Ask Meow"), text("Entry 2", "")] }),
    item(2, "Lantern", { isItem: true, description: "Shiny" }),
    item(3, "Side/Nap", { failureDescription: "Awake." }),
  ];
  return p;
}

run("quests are laid out like DS4U's, and read back", () => {
  assert.equal(core.exportLocalizationCsv(project(), "fr").length, 2, "no quest, no file");
  const p = withQuests();
  const blank = file(["fr", QUESTS, 'Main/Lantern,The Lantern,,Main,,"Find it, quick.",,Found.,,,,Ask Meow,,,', "Side/Nap,,,,,,,,,Awake.,,,,,"]);
  const [, , quests] = core.exportLocalizationCsv(p, "fr");
  assert.equal(quests.name, "Quests_fr.csv");
  assert.equal(quests.content, blank);
  const full = file(["fr", QUESTS, 'Main/Lantern,The Lantern,La Lanterne,Main,Principale,"Find it, quick.",Trouve-la.,Found.,Trouvée.,,,Ask Meow,Demande à Meow,,', "Side/Nap,,Sieste,,,,,,,Awake.,Réveil.,,,,"]);
  const { project: next, report } = apply(p, full);
  assert.deepEqual([report.added, report.outdated, report.skipped], [7, 0, []]);
  const [quest, item, nap] = next.items;
  assert.equal(field(quest, "Display Name fr").value, "La Lanterne");
  assert.equal(field(quest, "Group fr").value, "Principale");
  assert.equal(field(quest, "Entry 1 fr").value, "Demande à Meow");
  assert.equal(field(nap, "Name fr").value, "Sieste", "without a Display Name, its name is what the app translates");
  assert.equal(item, p.items[1]);
  assert.equal(core.exportLocalizationCsv(next, "fr")[2].content, full);
  assert.equal(apply(next, full).project, next);
});

run("a translation of a quest entry that is gone is reported", () => {
  const { report } = apply(withQuests(), file(["fr", QUESTS, "Side/Nap,,,,,,,,,,,Snore,Ronfle,,", "Gone,,Parti,,,,,,,,,,,,"]));
  assert.deepEqual(report.skipped, ['Row 3: "Side/Nap" has no Entry 1', 'Row 4: no quest is named "Gone"']);
});

run("Windows line breaks are written like DS4U's and are no change", () => {
  const p = project();
  entry(p, 1).dialogueText = "One\r\nTwo";
  const text = core.exportLocalizationCsv(p, "fr")[0].content;
  assert.ok(text.includes(",One\\r\\nTwo,"));
  const { project: next, report } = apply(p, text.replace("One\\r\\nTwo,", "One\\r\\nTwo,Un\\r\\nDeux"));
  assert.equal(report.outdated, 0);
  assert.equal(field(entry(next, 1), "fr").value, "Un\nDeux");
});

console.log(`${passed} passed`);
