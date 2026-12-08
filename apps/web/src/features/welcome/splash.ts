// The line above the user's name on the welcome page. A new one each launch.

const RETURNING = [
  "welcome back,",
  "good to see you again,",
  "the story missed you,",
  "ready when you are,",
  "hello again,",
  "your cast is waiting,",
  "the next branch is yours,",
  "back for another chapter,",
  "the page is all yours,",
  "write on,",
  "pull up a chair,",
  "once more, with feeling,",
];

const FIRST_TIME = ["welcome to Freewrite,", "nice to meet you,"];

const LAST_KEY = "fw_last_splash";

/** Picks a line, never the one shown at the previous launch. */
export function pickSplash(firstTime: boolean, random: () => number = Math.random): string {
  const pool = firstTime ? FIRST_TIME : RETURNING;
  let last = "";
  try {
    last = localStorage.getItem(LAST_KEY) ?? "";
  } catch {
    // No storage: any line will do.
  }
  const choices = pool.filter((line) => line !== last);
  const line = choices[Math.floor(random() * choices.length)] ?? pool[0];
  try {
    localStorage.setItem(LAST_KEY, line);
  } catch {
    // Ignore.
  }
  return line;
}

/** Picked once per launch, so it doesn't change when the welcome page comes back. */
let launchSplash: string | null = null;
export function launchSplashLine(firstTime: boolean): string {
  if (launchSplash === null) launchSplash = pickSplash(firstTime);
  return launchSplash;
}
