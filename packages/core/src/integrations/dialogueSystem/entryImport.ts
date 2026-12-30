import type { EntryProject } from "../../models/entry.js";

export interface EntryImportResult {
  project: EntryProject;
  warnings: string[];
}
