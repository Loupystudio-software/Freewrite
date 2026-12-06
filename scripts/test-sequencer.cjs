// Point-and-click sequences: DS4U sequencer commands, third-party packs,
// parsing and writing sequences, and project sequencer settings.
const path = require("path");
const assert = require("assert");

const core = require(path.join(__dirname, "../packages/core/dist/index.js"));
const {
  BUILTIN_SEQUENCER_COMMANDS,
  SEQUENCER_PACKS,
  projectSequencerCommands,
  findSequencerCommand,
  parseSequence,
  generateSequence,
  appendSequence,
  checkSequence,
  migrateProjectToEntryModel,
  LegacyProjectSchema,
  initYDocFromProject,
  extractProjectFromYDoc,
  syncProjectGlobalsToYDoc,
} = core;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log("  ok -", name);
}

// DS4U 2.x editor menu, "All Sequencer Commands", plus OpenPanel and
// SequencerMessage from the command reference.
const DS4U_ALL = `Animation AnimatorBool AnimatorController AnimatorFloat AnimatorInt AnimatorLayer AnimatorPlay AnimatorPlayWait
AnimatorTrigger Audio AudioStop AudioWait AudioWaitOnce AudioWWW Camera CinemachinePriority CinemachineTarget CinemachineZoom
ClearSubtitleText Continue Delay DOF Fade GotoEntry HidePanel LiveCamera LoadLevel LookAt MoveTo NavMeshAgent None QTE
RandomizeNextEntry SendMessage SendMessageUpwards SetActive SetContinueMode SetDialoguePanel SetEnabled SetMenuPanel SetPanel
SetPortrait SetTimeout SetVariable ShowAlert StopConversation SwitchCamera TextInput Timeline UpdateTracker Voice VSEvent
WaitForMessage Zoom2D OpenPanel SequencerMessage`.split(/\s+/);

const withCinemachine = [...BUILTIN_SEQUENCER_COMMANDS, ...projectSequencerCommands({ enabledPacks: ["cinemachine"] })];

test("every DS4U sequencer command is offered (Cinemachine through its pack)", () => {
  const names = withCinemachine.map((c) => c.name);
  for (const n of DS4U_ALL) assert.ok(names.includes(n), `${n} missing`);
  assert.ok(!BUILTIN_SEQUENCER_COMMANDS.some((c) => c.name.startsWith("Cinemachine")), "Cinemachine is a pack");
});

test("commands are unique, and required parameters come before optional ones", () => {
  const all = [...BUILTIN_SEQUENCER_COMMANDS, ...SEQUENCER_PACKS.flatMap((p) => p.commands)];
  const seen = new Set();
  for (const c of all) {
    assert.ok(!seen.has(c.name), `${c.name} twice`);
    seen.add(c.name);
    let optional = false;
    c.params.forEach((p, i) => {
      if (p.optional || p.repeat) optional = true;
      else assert.ok(!optional || c.name === "MAStopTransformSound", `${c.name}: required ${p.name} after an optional one`);
      if (p.repeat) assert.strictEqual(i, c.params.length - 1, `${c.name}: repeated param not last`);
    });
  }
});

test("packs only add their commands once turned on", () => {
  assert.ok(SEQUENCER_PACKS.some((p) => p.id === "cinemachine"));
  assert.strictEqual(projectSequencerCommands({}).length, 0);
  const ac = projectSequencerCommands({ enabledPacks: ["adventure-creator"] }).map((c) => c.name);
  assert.deepStrictEqual(ac, ["AC", "ACCam", "ACSpeech"]);
  const custom = projectSequencerCommands({
    customCommands: [{ id: "x", name: "Shake", group: "Game", description: "", params: [{ name: "Strength", type: "number", optional: true }] }],
  });
  assert.strictEqual(custom[0].name, "Shake");
  assert.strictEqual(custom[0].group, "Game");
});

test("sequences parse into rows and write back unchanged", () => {
  for (const src of [
    "Camera(Closeup, speaker, 2); Delay({{end}})",
    "AnimatorPlay(Wave)@1",
    "required AudioWait(entrytag)@2->Message(Done)",
    "AnimatorTrigger(Jump)@Message(Done)",
    "{{default}}",
    "Fade(out, 1, #ff0000)@{{end}}",
    "SetVariable(Mood, [var=Next])",
  ]) {
    assert.strictEqual(generateSequence(parseSequence(src), withCinemachine), src);
  }
  const rows = parseSequence("required AudioWait(entrytag, listener)@2.5->Message(Done)");
  assert.deepStrictEqual(rows[0], {
    kind: "command",
    required: true,
    name: "AudioWait",
    args: ["entrytag", "listener"],
    at: { kind: "time", value: "2.5" },
    send: "Done",
  });
});

test("comments and broken commands are kept as typed", () => {
  const src = "Camera(Wide); // establishing shot\nFoo(;\nDelay(2)";
  const rows = parseSequence(src);
  assert.deepStrictEqual(rows.map((r) => r.kind), ["command", "raw", "raw", "command"]);
  const out = generateSequence(rows);
  assert.ok(out.includes("// establishing shot"));
  assert.ok(out.includes("Foo("));
});

test("empty optional parameters get their default when a later one is set", () => {
  const rows = parseSequence("AnimatorFloat(Speed, , listener)");
  assert.strictEqual(generateSequence(rows, withCinemachine), "AnimatorFloat(Speed, 1, listener)");
  rows[0].args = ["Speed", "", "", ""];
  assert.strictEqual(generateSequence(rows, withCinemachine), "AnimatorFloat(Speed)");
});

test("long sequences get one command per line", () => {
  const out = generateSequence(parseSequence("Camera(Wide); AudioWait(entrytag); Delay({{end}})"));
  assert.strictEqual(out, "Camera(Wide);\nAudioWait(entrytag);\nDelay({{end}})");
  assert.strictEqual(appendSequence("Camera(Wide)", "Delay(1)"), "Camera(Wide);\nDelay(1)");
  assert.strictEqual(appendSequence("// note", "Delay(1)"), "// note\nDelay(1)");
  assert.strictEqual(appendSequence("", "Delay(1)"), "Delay(1)");
});

test("the checker flags broken syntax, unknown commands, missing parameters and shortcuts", () => {
  assert.ok(checkSequence("Camera(Closeup); Delay({{end}})", withCinemachine).ok);
  assert.strictEqual(checkSequence("Camera(Closeup); Delay({{end}})", withCinemachine).issues.length, 0);
  const broken = checkSequence("Delay(2", withCinemachine);
  assert.ok(!broken.ok);
  assert.ok(!checkSequence("Delay", withCinemachine).ok);
  const unknown = checkSequence("AC(Intro)", BUILTIN_SEQUENCER_COMMANDS);
  assert.ok(unknown.ok);
  assert.strictEqual(unknown.issues[0].severity, "warning");
  assert.strictEqual(checkSequence("AC(Intro)", [...BUILTIN_SEQUENCER_COMMANDS, ...projectSequencerCommands({ enabledPacks: ["adventure-creator"] })]).issues.length, 0);
  assert.match(checkSequence("MoveTo()", BUILTIN_SEQUENCER_COMMANDS).issues[0].message, /needs Target/);
  assert.match(checkSequence("camera(Wide)", BUILTIN_SEQUENCER_COMMANDS).issues[0].message, /case-sensitive/);
  assert.match(checkSequence("required Continue()", BUILTIN_SEQUENCER_COMMANDS).issues[0].message, /required/);
  assert.strictEqual(checkSequence("{{default}}; {{intro}}", BUILTIN_SEQUENCER_COMMANDS, ["intro"]).issues.length, 0);
  assert.strictEqual(checkSequence("{{outro}}", BUILTIN_SEQUENCER_COMMANDS, ["intro"]).issues[0].severity, "warning");
});

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = new Date().toISOString();

test("projects default to no sequencer settings and keep them through the shared document", () => {
  const base = {
    format: "freewrite",
    schemaVersion: "1.0.0",
    project: { id: id(1), name: "Seq", createdAt: now, updatedAt: now },
    metadata: { applicationVersion: "test" },
  };
  const plain = migrateProjectToEntryModel(LegacyProjectSchema.parse(base)).project;
  assert.deepStrictEqual(plain.sequencer, { enabledPacks: [], customCommands: [], shortcuts: [] });

  const sequencer = {
    enabledPacks: ["cinemachine", "feel"],
    customCommands: [{ id: id(5), name: "Shake", group: "Game", description: "Camera shake", params: [{ name: "Strength", type: "number", optional: true }] }],
    shortcuts: [{ id: id(6), name: "intro", value: "Camera(Wide); Fade(in)", description: "" }],
  };
  const project = migrateProjectToEntryModel(LegacyProjectSchema.parse({ ...base, sequencer })).project;
  assert.deepStrictEqual(project.sequencer, sequencer);
  const doc = initYDocFromProject(project);
  assert.deepStrictEqual(extractProjectFromYDoc(doc).sequencer, sequencer);
  syncProjectGlobalsToYDoc(doc, { ...project, sequencer: { ...sequencer, enabledPacks: ["salsa"] } });
  assert.deepStrictEqual(extractProjectFromYDoc(doc).sequencer.enabledPacks, ["salsa"]);
});

test("findSequencerCommand falls back to a case-insensitive match", () => {
  assert.strictEqual(findSequencerCommand("delay").name, "Delay");
  assert.strictEqual(findSequencerCommand("Nope"), undefined);
});

console.log(`\n${passed} sequencer tests passed.`);
