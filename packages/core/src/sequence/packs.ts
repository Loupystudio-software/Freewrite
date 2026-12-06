import type { SequencerCommandInfo, SequencerParam } from "./commands.js";
import type { CustomSequencerCommand, SequencerSettings } from "../models/sequencerSettings.js";

/**
 * Third-party sequencer command packs: commands that DS4U integrations
 * register in the game. Turning a pack on in a project lists its commands in
 * the point-and-click sequence editor. Signatures follow the DS4U manual's
 * integration pages.
 */
export interface SequencerPack {
  id: string;
  name: string;
  description: string;
  docsUrl: string;
  commands: SequencerCommandInfo[];
}

const DOCS = "https://www.pixelcrushers.com/dialogue_system/manual2x/html/";
const subject = (def = "speaker", name = "Subject"): SequencerParam => ({ name, type: "subject", optional: true, default: def });
const opt = (p: SequencerParam): SequencerParam => ({ ...p, optional: true });
const nowait: SequencerParam = { name: "Wait", type: "choice", optional: true, options: ["nowait"] };

const CINEMACHINE: SequencerPack = {
  id: "cinemachine",
  name: "Cinemachine",
  description: "Virtual camera priority, targets and 2D zoom (DS4U's Cinemachine support, needs USE_CINEMACHINE).",
  docsUrl: `${DOCS}cutscene_sequences.html#timelineAndCinemachine`,
  commands: [
    {
      name: "CinemachinePriority",
      group: "Cinemachine",
      description: "Sets a virtual camera's priority (all or except:Name for many). cut skips the blend.",
      params: [
        { name: "Virtual camera", type: "object", options: ["all"] },
        opt({ name: "Priority", type: "number", default: "999" }),
        opt({ name: "Blend", type: "choice", options: ["cut"] }),
      ],
    },
    {
      name: "CinemachineTarget",
      group: "Cinemachine",
      description: "Sets what a virtual camera looks at and/or follows.",
      params: [
        { name: "Virtual camera", type: "object" },
        subject("speaker", "Target"),
        opt({ name: "Mode", type: "choice", default: "both", options: ["look", "follow", "both"] }),
      ],
    },
    {
      name: "CinemachineZoom",
      group: "Cinemachine",
      description: "Changes a 2D virtual camera's orthographic size.",
      params: [{ name: "Virtual camera", type: "object" }, { name: "Size", type: "number" }, opt({ name: "Duration", type: "duration", default: "0" })],
    },
  ],
};

const ADVENTURE_CREATOR: SequencerPack = {
  id: "adventure-creator",
  name: "Adventure Creator",
  description: "Run Adventure Creator cutscenes and action lists, hand over the camera, play AC speech.",
  docsUrl: `${DOCS}adventure_creator.html`,
  commands: [
    {
      name: "AC",
      group: "Adventure Creator",
      description: "Plays a Cutscene or ActionList and waits for it, unless nowait.",
      params: [{ name: "Cutscene", type: "object" }, nowait, opt({ name: "Start step", type: "number", default: "0" })],
    },
    {
      name: "ACCam",
      group: "Adventure Creator",
      description: "on/off gives or takes the camera from AC, idle waits for it to stop; a name cuts to that AC camera.",
      params: [{ name: "Camera", type: "object", options: ["on", "off", "idle"] }, opt({ name: "Smooth time", type: "number", default: "0" })],
    },
    {
      name: "ACSpeech",
      group: "Adventure Creator",
      description: "Plays the line through AC's lipsync and subtitles (line ID like Player42).",
      params: [{ name: "Line ID", type: "text" }, nowait],
    },
  ],
};

const OPSIVE: SequencerPack = {
  id: "opsive-ucc",
  name: "Opsive Character Controllers",
  description: "Turn Ultimate Character Controller characters toward a target.",
  docsUrl: `${DOCS}ucc.html`,
  commands: [
    {
      name: "uccLookAt",
      group: "Opsive",
      description: "Rotates the subject toward the target (Y axis only unless allAxes).",
      params: [
        { name: "Target", type: "subject" },
        subject(),
        opt({ name: "Duration", type: "duration", default: "0" }),
        opt({ name: "Axes", type: "choice", options: ["allAxes"] }),
      ],
    },
  ],
};

const FEEL: SequencerPack = {
  id: "feel",
  name: "Feel",
  description: "Play, stop, reset or revert MMF_Player feedbacks.",
  docsUrl: `${DOCS}feel.html`,
  commands: [
    {
      name: "MMF",
      group: "Feel",
      description: "Controls the subject's MMF_Player. A number plays it that many times.",
      params: [{ name: "Action", type: "choice", options: ["play", "stop", "reset", "revert"] }, subject()],
    },
  ],
};

const FMOD: SequencerPack = {
  id: "fmod",
  name: "FMOD",
  description: "Play FMOD voiceover through a programmer instrument.",
  docsUrl: `${DOCS}fmod.html`,
  commands: [
    {
      name: "FMODWait",
      group: "FMOD",
      description: "Plays an FMOD sample or streaming asset and waits until it ends.",
      params: [{ name: "Event", type: "audio" }, opt({ name: "Event path", type: "text", default: "event:/Dialogue/Dialogue" })],
    },
  ],
};

const WWISE: SequencerPack = {
  id: "wwise",
  name: "Wwise",
  description: "Post Wwise events from sequences.",
  docsUrl: `${DOCS}wwise.html`,
  commands: [
    {
      name: "Wwise",
      group: "Wwise",
      description: "Posts a Wwise event on a GameObject (speaker by default). nostop lets it keep playing.",
      params: [{ name: "Event", type: "text" }, subject("speaker", "GameObject"), opt({ name: "Stop", type: "choice", options: ["nostop"] })],
    },
  ],
};

const bus = (name: string, description: string, extra: SequencerParam[] = []): SequencerCommandInfo => ({
  name,
  group: "Master Audio.Bus",
  description,
  params: [{ name: "Bus", type: "text" }, ...extra],
});
const group = (name: string, description: string, extra: SequencerParam[] = []): SequencerCommandInfo => ({
  name,
  group: "Master Audio.Sound group",
  description,
  params: [{ name: "Sound group", type: "text" }, ...extra],
});
const plain = (name: string, sub: string, description: string, params: SequencerParam[] = []): SequencerCommandInfo => ({
  name,
  group: `Master Audio.${sub}`,
  description,
  params,
});
const controller = opt({ name: "Playlist controller", type: "object" });
const vol = (name = "Volume"): SequencerParam => ({ name, type: "number" });
const fade: SequencerParam = { name: "Fade time", type: "number" };

const MASTER_AUDIO: SequencerPack = {
  id: "master-audio",
  name: "Master Audio",
  description: "Buses, sound groups, playlists and ducking in Master Audio.",
  docsUrl: `${DOCS}master_audio.html`,
  commands: [
    group("MAPlaySound", "Plays a sound group, optionally waiting and following the subject.", [
      opt({ name: "Variation", type: "text", default: "" }),
      opt({ name: "Volume", type: "number", default: "1" }),
      opt({ name: "Pitch", type: "number", default: "" }),
      opt({ name: "Wait", type: "choice", default: "false", options: ["true", "false"] }),
      subject(),
      opt({ name: "Follow", type: "choice", options: ["true", "false"] }),
    ]),
    group("MAStopAllOfSound", "Stops every voice of a sound group."),
    group("MAFadeOutAllOfSound", "Fades out every voice of a sound group.", [fade]),
    group("MAFadeGroup", "Fades a sound group to a volume.", [vol("Target volume"), fade]),
    group("MASetGroupVolume", "Sets a sound group's volume.", [vol()]),
    group("MAMuteGroup", "Mutes a sound group."),
    group("MAUnmuteGroup", "Unmutes a sound group."),
    group("MAPauseGroup", "Pauses a sound group."),
    group("MAUnpauseGroup", "Unpauses a sound group."),
    group("MASoloGroup", "Solos a sound group."),
    group("MAUnsoloGroup", "Unsolos a sound group."),
    group("MAVariationChangePitch", "Changes a variation's pitch.", [{ name: "Variation", type: "text" }, { name: "Pitch", type: "number" }]),
    group("MAAddToDucking", "Ducks music while this group plays.", [
      { name: "Rise volume start", type: "number" },
      opt({ name: "Ducked volume", type: "number", default: "" }),
      opt({ name: "Unduck time", type: "number" }),
    ]),
    group("MARemoveFromDucking", "Stops ducking for a sound group."),
    {
      name: "MAStopTransformSound",
      group: "Master Audio.Sound group",
      description: "Stops a sound group playing on the subject.",
      params: [{ name: "Subject", type: "subject" }, { name: "Sound group", type: "text" }],
    },
    plain("MAEnableDucking", "Sound group", "Turns ducking on."),
    plain("MADisableDucking", "Sound group", "Turns ducking off."),
    bus("MAFadeBus", "Fades a bus to a volume.", [vol("Target volume"), fade]),
    bus("MASetBusVolume", "Sets a bus's volume.", [vol("Target volume")]),
    bus("MAMuteBus", "Mutes a bus."),
    bus("MAUnmuteBus", "Unmutes a bus."),
    bus("MAPauseBus", "Pauses a bus."),
    bus("MAUnpauseBus", "Unpauses a bus."),
    bus("MASoloBus", "Solos a bus."),
    bus("MAUnsoloBus", "Unsolos a bus."),
    bus("MAStopBus", "Stops a bus."),
    plain("MAChangePlaylist", "Playlist", "Switches to another playlist.", [{ name: "Playlist", type: "text" }, controller]),
    plain("MAPlaylistClip", "Playlist", "Plays a clip of the playlist.", [{ name: "Clip", type: "text" }, controller]),
    plain("MANextPlaylistClip", "Playlist", "Plays the next playlist clip.", [controller]),
    plain("MARandomPlaylistClip", "Playlist", "Plays a random playlist clip.", [controller]),
    plain("MAFadePlaylist", "Playlist", "Fades the playlist to a volume.", [vol("Target volume"), fade, controller]),
    plain("MASetPlaylistVolume", "Playlist", "Sets the playlist volume.", [vol()]),
    plain("MAPausePlaylist", "Playlist", "Pauses the playlist.", [controller]),
    plain("MAResumePlaylist", "Playlist", "Resumes the playlist.", [controller]),
    plain("MAStopPlaylist", "Playlist", "Stops the playlist.", [controller]),
    plain("MAMutePlaylist", "Playlist", "Mutes the playlist.", [controller]),
    plain("MAUnmutePlaylist", "Playlist", "Unmutes the playlist.", [controller]),
    plain("MAFireCustomEvent", "Master", "Fires a Master Audio custom event.", [{ name: "Custom event", type: "text" }]),
    plain("MASetMasterVolume", "Master", "Sets the master volume.", [vol()]),
    plain("MAMuteEverything", "Master", "Mutes everything."),
    plain("MAUnmuteEverything", "Master", "Unmutes everything."),
    plain("MAPauseEverything", "Master", "Pauses everything."),
    plain("MAUnpauseEverything", "Master", "Unpauses everything."),
    plain("MAStopEverything", "Master", "Stops everything."),
    plain("MAPauseMixer", "Mixer", "Pauses the mixer."),
    plain("MAUnpauseMixer", "Mixer", "Unpauses the mixer."),
    plain("MAStopMixer", "Mixer", "Stops the mixer."),
  ],
};

const onOff: SequencerParam = { name: "On/off", type: "choice", optional: true, default: "on", options: ["on", "off"] };

const SALSA: SequencerPack = {
  id: "salsa",
  name: "SALSA LipSync Suite",
  description: "Lip sync, emotes and eye control with SALSA, Emoter and Eyes.",
  docsUrl: `${DOCS}salsa.html`,
  commands: [
    {
      name: "SALSA",
      group: "SALSA",
      description: "Plays a clip with lip sync (like AudioWait).",
      params: [{ name: "Clip", type: "audio" }, subject(), nowait],
    },
    {
      name: "Emote",
      group: "SALSA",
      description: "Plays an Emoter emote.",
      params: [
        { name: "Emote", type: "text" },
        onOff,
        opt({ name: "Direction", type: "choice", default: "oneway", options: ["oneway", "roundtrip"] }),
        opt({ name: "Duration", type: "number", default: "2" }),
        subject(),
        nowait,
      ],
    },
    {
      name: "EyesAffinity",
      group: "SALSA",
      description: "Sets how much the subject's eyes stay on their target.",
      params: [
        onOff,
        opt({ name: "Percentage", type: "number", default: "0.75" }),
        opt({ name: "Timer min", type: "number", default: "2" }),
        opt({ name: "Timer max", type: "number", default: "5" }),
        subject(),
      ],
    },
    {
      name: "EyesBlink",
      group: "SALSA",
      description: "Blinks with custom timings (empty for the default blink).",
      params: [
        opt({ name: "Close time", type: "number", default: "" }),
        opt({ name: "Hold time", type: "number", default: "" }),
        opt({ name: "Open time", type: "number", default: "" }),
        subject(),
        nowait,
      ],
    },
    {
      name: "EyesLook",
      group: "SALSA",
      description: "Sets what the subject's eyes look at.",
      params: [subject("listener", "Target"), subject()],
    },
    {
      name: "EyesRandom",
      group: "SALSA",
      description: "Turns random head, eye and blink movement on or off.",
      params: [
        opt({ name: "Head", type: "choice", default: "", options: ["on", "off"] }),
        opt({ name: "Eyes", type: "choice", default: "", options: ["on", "off"] }),
        opt({ name: "Blink", type: "choice", default: "", options: ["on", "off"] }),
        subject(),
      ],
    },
    {
      name: "TextSync",
      group: "SALSA",
      description: "Lip syncs the subtitle text with the subject's TextSync component.",
      params: [subject()],
    },
  ],
};

const LIPSYNC: SequencerPack = {
  id: "lipsync",
  name: "LipSync Pro (Rogo Digital)",
  description: "LipSync data, emotions and eye control.",
  docsUrl: `${DOCS}lip_sync.html`,
  commands: [
    {
      name: "LipSync",
      group: "LipSync",
      description: "Plays a LipSync Data file from Resources.",
      params: [{ name: "LipSync data", type: "audio" }, subject(), nowait],
    },
    {
      name: "SetEmotion",
      group: "LipSync",
      description: "Blends the subject into an emotion.",
      params: [{ name: "Emotion", type: "text" }, opt({ name: "Blend time", type: "number", default: "0.3" }), subject()],
    },
    {
      name: "EyeControl",
      group: "LipSync",
      description: "Sets the subject's eye controller target (or tag:Tag).",
      params: [subject("listener", "Target"), opt({ name: "Look amount", type: "number", default: "1" }), subject()],
    },
  ],
};

const FACEFX: SequencerPack = {
  id: "facefx",
  name: "FaceFX",
  description: "FaceFX facial animation with its audio.",
  docsUrl: `${DOCS}facefx.html`,
  commands: [
    {
      name: "FaceFX",
      group: "FaceFX",
      description: "Plays a FaceFX animation with its audio clip.",
      params: [{ name: "Animation", type: "text" }, { name: "Audio", type: "audio" }, subject()],
    },
  ],
};

const PLAYMAKER: SequencerPack = {
  id: "playmaker",
  name: "PlayMaker",
  description: "Send events to PlayMaker FSMs.",
  docsUrl: `${DOCS}play_maker2.html`,
  commands: [
    {
      name: "FSMEvent",
      group: "PlayMaker",
      description: "Sends an event to the subject's FSMs (all = every FSM in the scene).",
      params: [{ name: "Event", type: "text" }, { ...subject(), options: ["all"] }, opt({ name: "FSM", type: "text" })],
    },
  ],
};

const cutsceneMode = (extra: string[] = []): SequencerParam => ({
  name: "Mode",
  type: "choice",
  optional: true,
  default: "cache",
  options: ["cache", "once", "nowait", ...extra],
});

const SLATE: SequencerPack = {
  id: "slate",
  name: "SLATE Cinematic Sequencer",
  description: "Play SLATE cutscenes with conversation actors.",
  docsUrl: `${DOCS}slate.html`,
  commands: [
    {
      name: "SLATE",
      group: "SLATE",
      description: "Plays a SLATE cutscene, binding actors to its groups in order.",
      params: [{ name: "Cutscene", type: "object" }, cutsceneMode(["pause", "resume"]), { name: "Actor", type: "subject", optional: true, repeat: true }],
    },
  ],
};

const CINEMA_DIRECTOR: SequencerPack = {
  id: "cinema-director",
  name: "Cinema Director",
  description: "Play Cinema Director cutscenes.",
  docsUrl: `${DOCS}cinema_director.html`,
  commands: [
    {
      name: "Cinema",
      group: "Cinema Director",
      description: "Plays a Cinema Director cutscene; follow with group, actor pairs.",
      params: [{ name: "Cutscene", type: "object" }, cutsceneMode(), { name: "Group, actor", type: "text", optional: true, repeat: true }],
    },
  ],
};

const TEXT_ANIMATOR: SequencerPack = {
  id: "text-animator",
  name: "Text Animator for Unity",
  description: "Skip or hide Text Animator typewriters.",
  docsUrl: `${DOCS}text_animator.html`,
  commands: [
    {
      name: "TextAnimatorContinue",
      group: "Text Animator",
      description: "Shows the whole text at once and continues (all = every conversation).",
      params: [opt({ name: "Conversations", type: "choice", options: ["all"] })],
    },
    {
      name: "TextAnimatorDisappear",
      group: "Text Animator",
      description: "Hides the subtitle text with Text Animator's disappear effect.",
      params: [],
    },
  ],
};

const RT_VOICE: SequencerPack = {
  id: "rt-voice",
  name: "RT-Voice",
  description: "Wait for RT-Voice text-to-speech.",
  docsUrl: `${DOCS}rtvoice.html`,
  commands: [
    {
      name: "RTVoiceWait",
      group: "RT-Voice",
      description: "Waits until RT-Voice finishes speaking on the subject.",
      params: [subject()],
    },
  ],
};

const BEHAVIOR_DESIGNER: SequencerPack = {
  id: "behavior-designer",
  name: "Behavior Designer",
  description: "Start, stop and set variables on behavior trees.",
  docsUrl: `${DOCS}behavior_designer.html`,
  commands: [
    {
      name: "Behavior",
      group: "Behavior Designer",
      description: "Starts, stops, pauses or resumes the subject's behavior trees.",
      params: [
        { name: "Subject", type: "subject" },
        { name: "Action", type: "choice", options: ["start", "stop", "pause", "resume"] },
        opt({ name: "Group", type: "number" }),
      ],
    },
    {
      name: "BehaviorVariable",
      group: "Behavior Designer",
      description: "Sets a shared variable on the subject's behavior tree.",
      params: [{ name: "Subject", type: "subject" }, { name: "Variable", type: "text" }, { name: "Value", type: "text" }],
    },
  ],
};

const CORGI: SequencerPack = {
  id: "corgi",
  name: "Corgi Engine",
  description: "Face characters and permit Corgi abilities.",
  docsUrl: `${DOCS}corgi.html`,
  commands: [
    {
      name: "Face",
      group: "Corgi Engine",
      description: "Flips the subject to face the target (both empty: speaker and listener face each other).",
      params: [subject("listener", "Target"), subject()],
    },
    {
      name: "PermitAbility",
      group: "Corgi Engine",
      description: "Allows or blocks an ability such as CharacterJump.",
      params: [{ name: "Ability", type: "text" }, { name: "Allow", type: "boolean" }, subject()],
    },
  ],
};

const SPINE: SequencerPack = {
  id: "spine",
  name: "Spine",
  description: "Play Spine skeleton animations.",
  docsUrl: `${DOCS}spine.html`,
  commands: [
    {
      name: "SpineAnimation",
      group: "Spine",
      description: "Plays a Spine animation listed in the subject's SpineSequencerReferences.",
      params: [
        { name: "Animation", type: "text" },
        subject(),
        opt({ name: "Track", type: "number", default: "0" }),
        opt({ name: "Loop", type: "boolean", default: "true" }),
      ],
    },
  ],
};

export const SEQUENCER_PACKS: SequencerPack[] = [
  CINEMACHINE,
  ADVENTURE_CREATOR,
  OPSIVE,
  FEEL,
  FMOD,
  WWISE,
  MASTER_AUDIO,
  SALSA,
  LIPSYNC,
  FACEFX,
  PLAYMAKER,
  SLATE,
  CINEMA_DIRECTOR,
  TEXT_ANIMATOR,
  RT_VOICE,
  BEHAVIOR_DESIGNER,
  CORGI,
  SPINE,
];

/** Turns a project's custom command into the shape the editor uses. */
export function customSequencerCommandInfo(cmd: CustomSequencerCommand): SequencerCommandInfo {
  return {
    name: cmd.name,
    group: cmd.group || "Custom",
    description: cmd.description,
    params: cmd.params.map((p, i) => ({ name: p.name || `Argument ${i + 1}`, type: p.type, optional: p.optional })),
  };
}

/** Commands a project adds on top of the built-ins: enabled packs, then its own. */
export function projectSequencerCommands(settings?: Partial<SequencerSettings>): SequencerCommandInfo[] {
  const packs = SEQUENCER_PACKS.filter((p) => settings?.enabledPacks?.includes(p.id)).flatMap((p) => p.commands);
  const custom = (settings?.customCommands ?? []).map(customSequencerCommandInfo);
  return [...packs, ...custom];
}
