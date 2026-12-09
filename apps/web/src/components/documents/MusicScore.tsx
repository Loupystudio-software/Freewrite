import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Music, Play, Square } from "lucide-react";
import type { TuneObject } from "abcjs";
import { loadAbc, plainWarning, type AbcModule } from "../../features/music/abc";
import { toast } from "../../stores/feedbackStore";

interface MusicScoreProps {
  abc: string;
}

/** Drawn score of an ABC tune (#115), with playback. Redraws shortly after typing stops. */
export function MusicScore({ abc }: MusicScoreProps) {
  const paperRef = useRef<HTMLDivElement>(null);
  const [lib, setLib] = useState<AbcModule | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [hasNotes, setHasNotes] = useState(false);
  const [playState, setPlayState] = useState<"idle" | "loading" | "playing">("idle");
  const tuneRef = useRef<TuneObject | null>(null);
  const playback = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    let live = true;
    loadAbc().then(
      (mod) => live && setLib(mod),
      () => live && setLoadError(true)
    );
    return () => {
      live = false;
    };
  }, []);

  const stop = () => {
    playback.current?.stop();
    playback.current = null;
    setPlayState("idle");
  };

  // Stop playing when the section goes away.
  useEffect(() => () => playback.current?.stop(), []);

  useEffect(() => {
    if (!lib || !paperRef.current) return;
    const el = paperRef.current;
    const timer = window.setTimeout(() => {
      const tunes = lib.renderAbc(el, abc, {
        responsive: "resize",
        add_classes: true,
        foregroundColor: "currentColor",
        paddingtop: 8,
        paddingbottom: 8,
        paddingleft: 8,
        paddingright: 8,
      });
      const tune = tunes[0] ?? null;
      tuneRef.current = tune;
      setWarnings((tune?.warnings ?? []).map(plainWarning).slice(0, 4));
      setHasNotes(!!tune && tune.lines.some((l) => !!l.staff));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [lib, abc]);

  // Editing the tune ends playback of the old one.
  useEffect(() => {
    if (playback.current) stop();
  }, [abc]);

  const play = async () => {
    if (!lib || !tuneRef.current) return;
    if (!lib.synth.supportsAudio()) {
      toast("This browser can't play audio.", "error");
      return;
    }
    setPlayState("loading");
    const tune = tuneRef.current;
    const synth = new lib.synth.CreateSynth();
    const marked = new Set<Element>();
    const unmark = () => {
      marked.forEach((n) => n.classList.remove("fw-abc-playing"));
      marked.clear();
    };
    const timing = new lib.TimingCallbacks(tune, {
      eventCallback: (ev) => {
        unmark();
        if (!ev) return undefined;
        for (const group of ev.elements ?? []) {
          for (const n of group as unknown as Element[]) {
            n.classList.add("fw-abc-playing");
            marked.add(n);
          }
        }
        return undefined;
      },
    });
    let stopped = false;
    playback.current = {
      stop: () => {
        stopped = true;
        try {
          synth.stop();
        } catch {
          /* not started */
        }
        timing.stop();
        unmark();
      },
    };
    try {
      await synth.init({
        visualObj: tune,
        onEnded: () => {
          timing.stop();
          unmark();
          playback.current = null;
          setPlayState("idle");
        },
      });
      await synth.prime();
      if (stopped) return;
      synth.start();
      timing.start();
      setPlayState("playing");
    } catch {
      playback.current = null;
      setPlayState("idle");
      unmark();
      // abcjs fetches instrument samples online on first play.
      toast("Couldn't load the instrument sounds. Playing needs an internet connection the first time.", "error");
    }
  };

  if (loadError) {
    return <div className="text-[11px] text-fw-error">The score viewer failed to load.</div>;
  }

  return (
    <div className="fw-abc relative">
      {!lib && (
        <div className="flex items-center gap-2 py-6 text-[11px] text-fw-muted">
          <Loader2 size={13} className="animate-spin" /> Loading the score viewer...
        </div>
      )}
      {lib && hasNotes && (
        <div className="flex justify-end">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (playState === "idle") void play();
            else stop();
          }}
          className="inline-flex items-center gap-1 rounded border border-fw-border bg-fw-panel px-2 py-1 text-[11px] text-fw-muted hover:border-fw-accent hover:text-fw-text"
          title={playState === "idle" ? "Play the tune" : "Stop"}
        >
          {playState === "loading" ? (
            <Loader2 size={11} className="animate-spin" />
          ) : playState === "playing" ? (
            <Square size={11} />
          ) : (
            <Play size={11} />
          )}
          {playState === "idle" ? "Play" : "Stop"}
        </button>
        </div>
      )}
      {lib && !abc.trim() && (
        <div className="flex items-center gap-2 py-6 text-[11px] text-fw-muted">
          <Music size={13} /> Write a tune in ABC notation to see its score.
        </div>
      )}
      <div ref={paperRef} className="fw-abc-paper mx-auto max-w-3xl text-fw-text" />
      {warnings.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-[10px] text-amber-300/90">
          {warnings.map((w, i) => (
            <li key={i} className="flex items-start gap-1">
              <AlertTriangle size={10} className="mt-0.5 shrink-0" />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
