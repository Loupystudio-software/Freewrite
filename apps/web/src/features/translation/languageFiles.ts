import {
  applyLocalizationFile,
  exportLocalizationCsv,
  readLocalizationCsv,
  withConversationIds,
  writeZip,
  type LocalizationFile,
  type LocalizationReport,
  type Project,
} from "@freewrite/core";
import { useProjectStore } from "../../stores/projectStore";
import { collaborationManager } from "../collaboration/collaborationManager";
import { writeProject } from "../collaboration/writeProject";
import { downloadBlob } from "../moodboardFiles/moodboardFiles";

/** Downloads the files of these languages in one zip, laid out like DS4U's Localization Export. */
export function exportLanguageFiles(codes: string[]): void {
  const before = useProjectStore.getState().project;
  if (!before || !codes.length) return;
  // The files name conversations by ID: from now on each keeps the one it has there.
  const project = withConversationIds(before);
  if (project !== before) writeProject(before, project);
  const encoder = new TextEncoder();
  const files = codes.flatMap((code) => exportLocalizationCsv(project, code)).map((f) => ({ name: f.name, data: encoder.encode(f.content) }));
  const name = project.project.name.replace(/[\s\\/:*?"<>|]+/g, "_") || "Project";
  downloadBlob(new Blob([writeZip(files) as BlobPart], { type: "application/zip" }), `${name}_${codes.length === 1 ? codes[0] : "languages"}.zip`);
}

export interface PickedFile {
  name: string;
  file?: LocalizationFile;
  /** Why it can't be imported. */
  problem?: string;
}

export async function readLanguageFile(file: File): Promise<PickedFile> {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    // Read as something else, accents and Japanese would come out wrong.
    return { name: file.name, problem: 'It isn\'t saved as UTF-8. In Excel, save it as "CSV UTF-8".' };
  }
  const found = readLocalizationCsv(text);
  if (!found) return { name: file.name, problem: "It isn't a language file, like Dialogue_fr.csv or Actors_fr.csv." };
  if (found.kind === "quests") return { name: file.name, problem: "Quest files can't be imported yet." };
  return { name: file.name, file: found };
}

/** The project with every readable file applied, and what each one did. */
export function applyLanguageFiles(project: Project, files: PickedFile[]): { project: Project; reports: (LocalizationReport | null)[] } {
  const reports = files.map(({ file }) => {
    if (!file) return null;
    const result = applyLocalizationFile(project, file, (id) => collaborationManager.canEditFile(id));
    project = result.project;
    return result.report;
  });
  return { project, reports };
}

/** Writes the files into the open project; returns how many translations changed. */
export function importLanguageFiles(files: PickedFile[]): number {
  const before = useProjectStore.getState().project;
  if (!before) return 0;
  const { project, reports } = applyLanguageFiles(before, files);
  if (project !== before) writeProject(before, project);
  return reports.reduce((n, r) => n + (r ? r.added + r.replaced : 0), 0);
}
