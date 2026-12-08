// Music sections (#115): music written in ABC notation (https://abcnotation.com),
// drawn and played with abcjs (MIT). abcjs is loaded on first use, so it stays
// out of the main bundle.

/** What a new Music section starts with: a short tune showing the header fields. */
export const MUSIC_TEMPLATE = `X:1
T:Harbor Theme
C:Composer
M:4/4
L:1/8
Q:1/4=100
K:D
|: "D"A2 FA "G"B2 dB | "D"A2 FA "A"E4 |
"D"A2 FA "G"B2 d2 | "A"c2 Bc "D"d4 :|`;

/** Where the guide button points. */
export const ABC_GUIDE_URL = "https://abcnotation.com/learn";

export type AbcModule = typeof import("abcjs");

let loading: Promise<AbcModule> | null = null;

/** Loads abcjs once. */
export function loadAbc(): Promise<AbcModule> {
  if (!loading) {
    loading = import("abcjs").then((mod) => ((mod as unknown as { default?: AbcModule }).default ?? mod) as AbcModule);
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

/** abcjs warnings are small HTML snippets: keep their text. */
export function plainWarning(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** The tune's title (T: field), if it has one. */
export function abcTitle(abc: string): string | null {
  const m = /^T:\s*(.+)$/m.exec(abc);
  return m ? m[1].trim() || null : null;
}
