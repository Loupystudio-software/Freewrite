/**
 * Sequencer commands offered by the point-and-click sequence editor. The
 * built-ins are DS4U's own commands (Sequencer Command Reference, manual
 * 2.x); parameters follow its signatures, optional ones last.
 */

export type SequencerParamType =
  /** Free text. */
  | "text"
  | "number"
  /** Seconds, or {{end}} for the subtitle's length. */
  | "duration"
  | "boolean"
  /** speaker, listener, or a GameObject / actor name. */
  | "subject"
  /** A GameObject name in the scene. */
  | "object"
  /** An audio clip path in Resources, or entrytag. */
  | "audio"
  /** A camera angle: default, original or a child of the camera angle prefab. */
  | "angle"
  /** An actor name from the project. */
  | "actor"
  /** A Lua variable name. */
  | "variable"
  /** A dialogue entry ID. */
  | "entry"
  /** A sequencer message. */
  | "message"
  /** One of a fixed list (options). */
  | "choice";

export interface SequencerParam {
  name: string;
  type: SequencerParamType;
  optional?: boolean;
  /** Written in place of an empty optional parameter when a later one is set. */
  default?: string;
  /** Values the editor suggests; "choice" params offer only these (plus what's typed). */
  options?: string[];
  /** The last parameter can be repeated (Animation, AudioWait, WaitForMessage…). */
  repeat?: boolean;
  description?: string;
}

export interface SequencerCommandInfo {
  name: string;
  /** Submenu in the command picker ("Camera", "Cinemachine"…). */
  group: string;
  description: string;
  params: SequencerParam[];
}

const subject = (def = "speaker", name = "Subject"): SequencerParam => ({
  name,
  type: "subject",
  optional: true,
  default: def,
});
const opt = (p: SequencerParam): SequencerParam => ({ ...p, optional: true });
const duration = (name = "Duration", def = "0"): SequencerParam => ({ name, type: "duration", optional: true, default: def });

export const CONTINUE_MODES = [
  "true",
  "false",
  "original",
  "Never",
  "Always",
  "Optional",
  "OptionalBeforeResponseMenu",
  "NotBeforeResponseMenu",
  "OptionalBeforePCAutoresponseOrEndOfConversation",
  "NotBeforePCAutoresponseOrEndOfConversation",
];

export const BUILTIN_SEQUENCER_COMMANDS: SequencerCommandInfo[] = [
  // Animation
  {
    name: "Animation",
    group: "Animation",
    description: "Cross-fades legacy animations on the subject, one after another.",
    params: [{ name: "Animation", type: "text" }, subject(), { name: "Then", type: "text", optional: true, repeat: true }],
  },
  {
    name: "AnimatorBool",
    group: "Animation",
    description: "Sets a Bool parameter on the subject's Animator.",
    params: [{ name: "Parameter", type: "text" }, { name: "Value", type: "boolean", optional: true, default: "true" }, subject()],
  },
  {
    name: "AnimatorController",
    group: "Animation",
    description: "Swaps the subject's Animator controller (from Resources).",
    params: [{ name: "Controller", type: "text" }, subject()],
  },
  {
    name: "AnimatorFloat",
    group: "Animation",
    description: "Sets a Float parameter, easing over the duration.",
    params: [{ name: "Parameter", type: "text" }, { name: "Value", type: "number", optional: true, default: "1" }, subject(), duration()],
  },
  {
    name: "AnimatorInt",
    group: "Animation",
    description: "Sets an Int parameter on the subject's Animator.",
    params: [{ name: "Parameter", type: "text" }, { name: "Value", type: "number", optional: true, default: "1" }, subject()],
  },
  {
    name: "AnimatorLayer",
    group: "Animation",
    description: "Sets the weight of an Animator layer, easing over the duration.",
    params: [{ name: "Layer index", type: "number" }, { name: "Weight", type: "number", optional: true, default: "1" }, subject(), duration()],
  },
  {
    name: "AnimatorPlay",
    group: "Animation",
    description: "Plays an Animator state without waiting for it.",
    params: [{ name: "State", type: "text" }, subject(), duration("Crossfade"), opt({ name: "Layer", type: "number", default: "-1" })],
  },
  {
    name: "AnimatorPlayWait",
    group: "Animation",
    description: "Plays an Animator state and waits until it ends.",
    params: [{ name: "State", type: "text" }, subject(), duration("Crossfade"), opt({ name: "Layer", type: "number", default: "-1" })],
  },
  {
    name: "AnimatorTrigger",
    group: "Animation",
    description: "Sets a Trigger parameter, optionally resetting another.",
    params: [{ name: "Trigger", type: "text" }, subject(), opt({ name: "Reset trigger", type: "text" })],
  },
  // Audio
  {
    name: "Audio",
    group: "Audio",
    description: "Plays an audio clip without waiting for it.",
    params: [{ name: "Clip", type: "audio" }, subject(), opt({ name: "Mode", type: "choice", options: ["oneshot"] })],
  },
  {
    name: "AudioStop",
    group: "Audio",
    description: "Stops the subject's audio source.",
    params: [subject()],
  },
  {
    name: "AudioWait",
    group: "Audio",
    description: "Plays audio clips in order and waits until they end.",
    params: [{ name: "Clip", type: "audio" }, subject(), { name: "Then", type: "audio", optional: true, repeat: true }],
  },
  {
    name: "AudioWaitOnce",
    group: "Audio",
    description: "Like AudioWait, but only the first time the entry plays.",
    params: [{ name: "Clip", type: "audio" }, subject(), { name: "Then", type: "audio", optional: true, repeat: true }],
  },
  {
    name: "AudioWWW",
    group: "Audio",
    description: "Plays audio from URLs and waits until it ends (deprecated in Unity).",
    params: [{ name: "URL", type: "text" }, subject(), { name: "Then", type: "text", optional: true, repeat: true }],
  },
  {
    name: "Voice",
    group: "Audio",
    description: "Plays a voiceover with a legacy animation and waits for both.",
    params: [
      { name: "Clip", type: "audio" },
      { name: "Animation", type: "text" },
      opt({ name: "Final animation", type: "text" }),
      subject(),
    ],
  },
  // Camera
  {
    name: "Camera",
    group: "Camera",
    description: "Moves the sequencer camera to an angle on the subject.",
    params: [{ name: "Angle", type: "angle" }, subject(), duration("Move time")],
  },
  {
    name: "LiveCamera",
    group: "Camera",
    description: "Like Camera, but keeps following the subject.",
    params: [{ name: "Angle", type: "angle" }, subject(), duration("Move time")],
  },
  {
    name: "SwitchCamera",
    group: "Camera",
    description: "Switches the sequencer to another camera, or back to the original.",
    params: [opt({ name: "Camera", type: "object", options: ["original"] })],
  },
  {
    name: "DOF",
    group: "Camera",
    description: "Focuses depth of field on the subject, or turns it off.",
    params: [
      { name: "Focus on", type: "subject", options: ["off"] },
      duration(),
      opt({ name: "Volume", type: "object" }),
    ],
  },
  {
    name: "Zoom2D",
    group: "Camera",
    description: "Zooms a 2D orthographic camera on the subject.",
    params: [subject(), opt({ name: "Size", type: "number", default: "16" }), duration()],
  },
  {
    name: "Fade",
    group: "Camera",
    description: "Fades the screen in or out.",
    params: [
      { name: "Mode", type: "choice", options: ["in", "out", "stay", "unstay"] },
      duration("Duration", "1"),
      opt({ name: "Color", type: "text", default: "#000000", options: ["#000000", "#ffffff"] }),
    ],
  },
  // Conversation flow
  {
    name: "Delay",
    group: "Conversation",
    description: "Waits. Delay({{end}}) waits as long as the subtitle needs to be read.",
    params: [{ name: "Seconds", type: "duration" }],
  },
  {
    name: "None",
    group: "Conversation",
    description: "Does nothing and takes no time.",
    params: [],
  },
  {
    name: "Continue",
    group: "Conversation",
    description: "Simulates a click on the continue button.",
    params: [opt({ name: "Conversations", type: "choice", options: ["all"] })],
  },
  {
    name: "SetContinueMode",
    group: "Conversation",
    description: "Turns the continue button on or off for now, or back to its original mode.",
    params: [{ name: "Mode", type: "choice", options: CONTINUE_MODES }],
  },
  {
    name: "GotoEntry",
    group: "Conversation",
    description: "Jumps to a dialogue entry.",
    params: [{ name: "Entry ID", type: "entry" }, opt({ name: "Conversation", type: "text" })],
  },
  {
    name: "RandomizeNextEntry",
    group: "Conversation",
    description: "Picks the next NPC entry at random instead of the first valid one.",
    params: [opt({ name: "Repeats", type: "choice", options: ["norepeat"] })],
  },
  {
    name: "StopConversation",
    group: "Conversation",
    description: "Ends the conversation.",
    params: [],
  },
  {
    name: "SetTimeout",
    group: "Conversation",
    description: "Sets the response menu timeout in seconds (0 turns it off).",
    params: [{ name: "Seconds", type: "number" }],
  },
  {
    name: "QTE",
    group: "Conversation",
    description: "Shows a quick time event. Hitting it sets the variable to the value.",
    params: [
      { name: "Indicator index", type: "number" },
      { name: "Duration", type: "number" },
      { name: "Variable", type: "variable" },
      { name: "Value", type: "text" },
    ],
  },
  {
    name: "TextInput",
    group: "Conversation",
    description: "Asks the player for text and stores it in a variable.",
    params: [
      { name: "Text field UI", type: "object" },
      { name: "Label", type: "text" },
      { name: "Variable", type: "variable" },
      opt({ name: "Max length", type: "number", default: "0" }),
      opt({ name: "Clear", type: "choice", options: ["clear"] }),
    ],
  },
  {
    name: "LoadLevel",
    group: "Conversation",
    description: "Loads a scene, optionally at a spawnpoint or additively.",
    params: [
      { name: "Scene", type: "text" },
      opt({ name: "Spawnpoint", type: "object", default: "" }),
      opt({ name: "Mode", type: "choice", options: ["additive"] }),
    ],
  },
  // Dialogue UI
  {
    name: "ClearSubtitleText",
    group: "Dialogue UI",
    description: "Clears a subtitle panel's text, or every panel's.",
    params: [{ name: "Panel", type: "choice", options: ["all", "0", "1", "2", "3"] }],
  },
  {
    name: "HidePanel",
    group: "Dialogue UI",
    description: "Hides a subtitle panel, or only its portrait.",
    params: [
      { name: "Panel", type: "choice", options: ["0", "1", "2", "3"] },
      opt({ name: "Part", type: "choice", options: ["portrait", "portraitimage"] }),
      opt({ name: "Timing", type: "choice", options: ["immediate"] }),
    ],
  },
  {
    name: "OpenPanel",
    group: "Dialogue UI",
    description: "Opens, closes, focuses or unfocuses a subtitle panel.",
    params: [
      { name: "Panel", type: "choice", options: ["0", "1", "2", "3"] },
      opt({ name: "State", type: "choice", default: "open", options: ["open", "close", "focus", "unfocus", "portrait", "portraitimage"] }),
    ],
  },
  {
    name: "SetDialoguePanel",
    group: "Dialogue UI",
    description: "Shows or hides the whole dialogue UI.",
    params: [{ name: "Show", type: "boolean" }, opt({ name: "Timing", type: "choice", options: ["immediate"] })],
  },
  {
    name: "SetPanel",
    group: "Dialogue UI",
    description: "Changes which subtitle panel an actor uses.",
    params: [
      { name: "Actor", type: "actor" },
      { name: "Panel", type: "choice", options: ["default", "bark", "0", "1", "2", "3"] },
      opt({ name: "Timing", type: "choice", options: ["immediate"] }),
    ],
  },
  {
    name: "SetMenuPanel",
    group: "Dialogue UI",
    description: "Changes which response menu panel an actor uses.",
    params: [{ name: "Actor", type: "actor" }, { name: "Panel", type: "choice", options: ["default", "0", "1", "2"] }],
  },
  {
    name: "SetPortrait",
    group: "Dialogue UI",
    description: "Changes an actor's portrait: default, pic=# or a texture name.",
    params: [{ name: "Actor", type: "actor" }, { name: "Portrait", type: "choice", options: ["default", "pic=1", "pic=2", "pic=3"] }],
  },
  {
    name: "ShowAlert",
    group: "Dialogue UI",
    description: "Shows the Alert variable's text as an alert.",
    params: [opt({ name: "Duration", type: "number" })],
  },
  {
    name: "UpdateTracker",
    group: "Dialogue UI",
    description: "Refreshes the quest tracker HUD.",
    params: [],
  },
  // GameObjects
  {
    name: "SetActive",
    group: "GameObjects",
    description: "Activates or deactivates a GameObject (tag=Tag for every object with a tag).",
    params: [{ name: "GameObject", type: "object" }, opt({ name: "Value", type: "choice", default: "true", options: ["true", "false", "flip"] })],
  },
  {
    name: "SetEnabled",
    group: "GameObjects",
    description: "Enables or disables a component on the subject.",
    params: [
      { name: "Component", type: "text" },
      opt({ name: "Value", type: "choice", default: "true", options: ["true", "false", "flip"] }),
      subject(),
    ],
  },
  {
    name: "MoveTo",
    group: "GameObjects",
    description: "Moves the subject to a target's position and rotation.",
    params: [{ name: "Target", type: "object" }, subject(), duration()],
  },
  {
    name: "LookAt",
    group: "GameObjects",
    description: "Turns the subject to face a target.",
    params: [
      opt({ name: "Target", type: "subject", default: "listener" }),
      subject(),
      duration(),
      opt({ name: "Axes", type: "choice", options: ["allAxes"] }),
    ],
  },
  {
    name: "NavMeshAgent",
    group: "GameObjects",
    description: "Sends the subject's NavMeshAgent to a destination, or stops it.",
    params: [{ name: "Destination", type: "object", options: ["stop"] }, subject()],
  },
  {
    name: "Timeline",
    group: "GameObjects",
    description: "Plays, pauses, resumes, stops or sets the speed of a Timeline.",
    params: [
      { name: "Mode", type: "choice", options: ["play", "pause", "resume", "stop", "speed"] },
      { name: "Timeline", type: "object" },
      { name: "Options", type: "text", optional: true, repeat: true, options: ["nowait", "nostop"] },
    ],
  },
  // Messages
  {
    name: "SendMessage",
    group: "Messages",
    description: "Calls a method on the subject's scripts (Unity SendMessage).",
    params: [
      { name: "Method", type: "text" },
      opt({ name: "Argument", type: "text", default: "" }),
      { ...subject(), options: ["everyone"] },
      opt({ name: "Broadcast", type: "choice", options: ["broadcast"] }),
    ],
  },
  {
    name: "SendMessageUpwards",
    group: "Messages",
    description: "Like SendMessage, but also up the subject's parents.",
    params: [{ name: "Method", type: "text" }, opt({ name: "Argument", type: "text", default: "" }), subject()],
  },
  {
    name: "SequencerMessage",
    group: "Messages",
    description: "Sends a message that WaitForMessage or @Message() can wait for.",
    params: [{ name: "Message", type: "message" }],
  },
  {
    name: "WaitForMessage",
    group: "Messages",
    description: "Waits until the sequencer receives one of these messages.",
    params: [{ name: "Message", type: "message" }, { name: "Or", type: "message", optional: true, repeat: true }],
  },
  {
    name: "VSEvent",
    group: "Messages",
    description: "Triggers a Visual Scripting custom event on the subject.",
    params: [{ name: "Event", type: "text" }, subject()],
  },
  // Lua
  {
    name: "SetVariable",
    group: "Lua",
    description: "Sets a Lua variable.",
    params: [{ name: "Variable", type: "variable" }, opt({ name: "Value", type: "text", default: "true" })],
  },
];

export function findSequencerCommand(name: string, commands: SequencerCommandInfo[] = BUILTIN_SEQUENCER_COMMANDS): SequencerCommandInfo | undefined {
  return commands.find((c) => c.name === name) ?? commands.find((c) => c.name.toLowerCase() === name.toLowerCase());
}
