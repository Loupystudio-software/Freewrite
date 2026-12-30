import React, { useState } from "react";
import {
  exportEntryProjectToDialogueSystemCSV,
  importEntryProjectFromDialogueSystemCSV,
  exportEntryProjectToChatMapperXML,
  importEntryProjectFromChatMapperXML,
  exportEntryProjectToDS4UAsset,
  importEntryProjectFromDS4UAsset,
  type EntryExportResult,
  readLocalizationCsv,
  type Project,
} from "@freewrite/core";
import { confirmReplaceProject } from "../../features/project/replaceProject";
import { useProjectStore } from "../../stores/projectStore";
import { downloadProjectFile } from "../../features/storage/fileSystemAccess";
import {
  FileText,
  FileCode,
  Download,
  Upload,
  X,
  CheckCircle,
  AlertTriangle,
  FolderArchive,
  Database,
  Lock,
  Palette,
  Globe,
  Languages,
} from "lucide-react";
import { useModalSound } from "../../features/audio/useModalSound";
import { toast } from "../../stores/feedbackStore";
import {
  guardProjectFiles,
  projectFilesDeniedMessage,
  useCanUseProjectFiles,
} from "../../features/collaboration/fileAccess";
import { useShallow } from "zustand/react/shallow";
import { MoodboardFilesTab } from "./MoodboardFilesTab";
import { HtmlExportTab } from "./HtmlExportTab";
import { LanguageFilesTab } from "./LanguageFilesTab";
import { readLanguageFile, type PickedFile } from "../../features/translation/languageFiles";

/**
 * Exports carry every DS4U entry field: groups, Passthrough, link priorities
 * and links between conversations. Notes are left out.
 */
function exportViaEntries(project: Project, run: (p: Project) => EntryExportResult): string {
  const { content, warnings } = run(project);
  if (warnings.length) toast(`Exported with ${warnings.length} warning(s): ${warnings[0]}`, "warning");
  return content;
}

interface Props {
  onClose: () => void;
  defaultTab?: ImportExportTab;
}

export type ImportExportTab = "import" | "export" | "languages" | "html" | "moodboards";

export function ImportExportModal({ onClose, defaultTab = "export" }: Props) {
  useModalSound();
  const { project } = useProjectStore(
    useShallow((s) => ({ project: s.project }))
  );
  const [tab, setTab] = useState<ImportExportTab>(defaultTab);

  // Import preview state
  const [importedPreview, setImportedPreview] = useState<{
    project: Project;
    warnings: string[];
    sourceType: "CSV" | "XML" | "Unity .asset";
  } | null>(null);
  const [importError, setImportError] = useState("");
  const [languageFiles, setLanguageFiles] = useState<PickedFile[]>([]);
  // In a collaboration session only the host and managers can import or export (issue #78).
  const canUseFiles = useCanUseProjectFiles();

  const handleExportCSV = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!project || !guardProjectFiles("export", e.currentTarget)) return;
    const csv = exportViaEntries(project, (p) => exportEntryProjectToDialogueSystemCSV(p));
    const fileName = `${project.project.name.replace(/\s+/g, "_")}_DS4U.csv`;
    downloadProjectFile(csv, fileName);
  };

  const handleExportAsset = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!project || !guardProjectFiles("export", e.currentTarget)) return;
    const { content, warnings, fileName } = exportEntryProjectToDS4UAsset(project);
    if (warnings.length) toast(`Exported with ${warnings.length} warning(s): ${warnings[0]}`, "warning");
    downloadProjectFile(content, fileName);
  };
  const fromAsset = project?.metadata.exportSettings?.source === "DS4U_Asset";

  const handleExportXML = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!project || !guardProjectFiles("export", e.currentTarget)) return;
    const xml = exportViaEntries(project, (p) => exportEntryProjectToChatMapperXML(p));
    const fileName = `${project.project.name.replace(/\s+/g, "_")}_ChatMapper.xml`;
    downloadProjectFile(xml, fileName);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportError("");
    const lower = file.name.toLowerCase();
    const isXml = lower.endsWith(".xml");
    const isAsset = lower.endsWith(".asset");

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const text = evt.target?.result as string;
        if (isAsset) {
          const res = importEntryProjectFromDS4UAsset(text);
          setImportedPreview({
            project: res.project,
            warnings: res.warnings,
            sourceType: "Unity .asset",
          });
        } else if (isXml) {
          const res = importEntryProjectFromChatMapperXML(text);
          setImportedPreview({
            project: res.project,
            warnings: res.warnings,
            sourceType: "XML",
          });
        } else if (project && readLocalizationCsv(text)) {
          // A language file goes into the open project instead of replacing it.
          void readLanguageFile(file).then((f) => {
            setLanguageFiles([f]);
            setTab("languages");
          });
        } else {
          const res = importEntryProjectFromDialogueSystemCSV(text);
          setImportedPreview({
            project: res.project,
            warnings: res.warnings,
            sourceType: "CSV",
          });
        }
      } catch (err) {
        setImportError(`Failed to parse file: ${(err as Error).message}`);
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmImport = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!importedPreview || !guardProjectFiles("import", e.currentTarget)) return;
    const { project: imported } = importedPreview;
    if (!(await confirmReplaceProject(imported.project.name || "the import"))) return;
    // A new project without a file: saving asks where, and never overwrites the one that was open.
    useProjectStore.getState().openUnsaved(imported);
    onClose();
  };

  return (
    <div className="fw-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 select-none">
      <div className="fw-modal-panel bg-fw-panel border border-fw-border rounded w-full max-w-2xl shadow-2xl flex flex-col text-xs text-fw-text overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-fw-border">
          <div className="flex items-center gap-2">
            {tab === "moodboards" ? <Palette size={16} className="text-pink-400" /> : <FolderArchive size={16} className="text-fw-accent" />}
            <h2 className="text-sm font-semibold tracking-wide uppercase">
              Export/Import
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-fw-muted hover:text-fw-text rounded transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Tab Selector */}
        <div className="flex border-b border-fw-border bg-fw-bg/40 px-4">
          <button
            onClick={() => setTab("export")}
            className={`py-2 px-4 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
              tab === "export"
                ? "border-fw-accent text-fw-accent"
                : "border-transparent text-fw-muted hover:text-fw-text"
            }`}
          >
            Export dialogues
          </button>
          <button
            onClick={() => setTab("import")}
            className={`py-2 px-4 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
              tab === "import"
                ? "border-fw-accent text-fw-accent"
                : "border-transparent text-fw-muted hover:text-fw-text"
            }`}
          >
            Import dialogues
          </button>
          <button
            onClick={() => setTab("languages")}
            className={`py-2 px-4 text-xs font-medium whitespace-nowrap border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === "languages"
                ? "border-fw-accent text-fw-accent"
                : "border-transparent text-fw-muted hover:text-fw-text"
            }`}
          >
            <Languages size={12} />
            Languages
          </button>
          <button
            onClick={() => setTab("html")}
            className={`py-2 px-4 text-xs font-medium whitespace-nowrap border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === "html"
                ? "border-fw-accent text-fw-accent"
                : "border-transparent text-fw-muted hover:text-fw-text"
            }`}
          >
            <Globe size={12} />
            HTML export
          </button>
          <button
            onClick={() => setTab("moodboards")}
            className={`ml-auto py-2 px-4 text-xs font-medium whitespace-nowrap border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === "moodboards"
                ? "border-pink-400 text-pink-300"
                : "border-transparent text-fw-muted hover:text-fw-text"
            }`}
          >
            <Palette size={12} />
            Moodboards
          </button>
        </div>

        {/* Tab Content */}
        <div className="p-4 space-y-4">
          {!canUseFiles && (
            <div className="fw-pop-in p-2.5 bg-amber-950/30 border border-amber-700/50 text-amber-200 rounded text-[11px] leading-relaxed flex items-start gap-2">
              <Lock size={13} className="shrink-0 mt-0.5 text-amber-400" />
              <span>{projectFilesDeniedMessage(tab === "import" ? "import" : "export")}</span>
            </div>
          )}
          {tab === "moodboards" ? (
            <MoodboardFilesTab />
          ) : tab === "languages" ? (
            <LanguageFilesTab files={languageFiles} onFiles={setLanguageFiles} />
          ) : tab === "html" ? (
            <HtmlExportTab />
          ) : tab === "export" ? (
            <div className="space-y-4">
              <p className="text-fw-muted text-[11px] leading-relaxed">
                Export your Freewrite project as a native Dialogue System database, or in Pixel Crushers' interchange formats.
                Writes every dialogue entry field: actors, group entries, conditions, scripts, sequences, link priorities, links between conversations and canvas positions. Notes stay in Freewrite.
              </p>

              {/* Native database card */}
              <div className="p-3 bg-fw-bg rounded border border-fw-accent/60 flex flex-col space-y-3">
                <div>
                  <div className="flex items-center gap-1.5 font-semibold text-fw-text mb-1">
                    <Database size={15} className="text-fw-accent" />
                    <span>DS4U Database (.asset)</span>
                  </div>
                  <p className="text-[10px] text-fw-muted leading-relaxed">
                    {fromAsset
                      ? "Writes your database back with everything Freewrite kept from it (portraits, node colors, events, localized fields, template). Replace the original file in your Unity project: its .meta stays, so scenes keep their reference."
                      : "A native DS4U database, no import step. Drop it in your Unity project's Assets folder (Unity 6 / Dialogue System 2.x, text serialization)."}
                  </p>
                </div>
                <button
                  onClick={handleExportAsset}
                  disabled={!project}
                  className="flex items-center justify-center gap-1.5 w-full py-1.5 bg-fw-accent hover:bg-fw-accent-hover text-white rounded font-medium text-xs transition-colors"
                >
                  <Download size={13} />
                  <span>Download .asset</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* CSV Export Card */}
                <div className="p-3 bg-fw-bg rounded border border-fw-border flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center gap-1.5 font-semibold text-fw-text mb-1">
                      <FileText size={15} className="text-green-400" />
                      <span>Dialogue System CSV</span>
                    </div>
                    <p className="text-[10px] text-fw-muted leading-relaxed">
                      Official section-based CSV format. Import into Unity via{" "}
                      <span className="font-mono text-fw-text">
                        Tools → Pixel Crushers → Dialogue System → Import → CSV
                      </span>.
                    </p>
                  </div>

                  <button
                    onClick={handleExportCSV}
                    disabled={!project}
                    className="flex items-center justify-center gap-1.5 w-full py-1.5 bg-fw-panel hover:bg-fw-bg border border-fw-border hover:border-fw-text text-fw-text rounded font-medium text-xs transition-colors"
                  >
                    <Download size={13} />
                    <span>Download .CSV</span>
                  </button>
                </div>

                {/* XML Export Card */}
                <div className="p-3 bg-fw-bg rounded border border-fw-border flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center gap-1.5 font-semibold text-fw-text mb-1">
                      <FileCode size={15} className="text-blue-400" />
                      <span>Chat Mapper XML</span>
                    </div>
                    <p className="text-[10px] text-fw-muted leading-relaxed">
                      Standard Chat Mapper XML format. Import into Unity via{" "}
                      <span className="font-mono text-fw-text">
                        Tools → Pixel Crushers → Dialogue System → Import → Chat Mapper
                      </span>.
                    </p>
                  </div>

                  <button
                    onClick={handleExportXML}
                    disabled={!project}
                    className="flex items-center justify-center gap-1.5 w-full py-1.5 bg-fw-panel hover:bg-fw-bg border border-fw-border hover:border-fw-text text-fw-text rounded font-medium text-xs transition-colors"
                  >
                    <Download size={13} />
                    <span>Download .XML</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* Import Tab */
            <div className="space-y-4">
              <p className="text-fw-muted text-[11px] leading-relaxed">
                Open a Dialogue System database: the .asset file itself, or a CSV or Chat Mapper XML export.
                Actors, variables, conversations, dialogue entries and links are rebuilt with their canvas positions.
              </p>

              {!importedPreview ? (
                <div>
                  <label
                    onClick={(e) => {
                      if (!guardProjectFiles("import", e.currentTarget)) e.preventDefault();
                    }}
                    className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-fw-border hover:border-fw-accent rounded cursor-pointer bg-fw-bg transition-colors group">
                    <Upload size={22} className="text-fw-muted group-hover:text-fw-accent mb-2" />
                    <span className="text-xs font-medium text-fw-text mb-0.5">
                      Click to choose or drop an .asset, .csv or .xml file
                    </span>
                    <span className="text-[10px] text-fw-muted">
                      DS4U database (.asset), Pixel Crushers CSV or Chat Mapper XML
                    </span>
                    <input
                      type="file"
                      accept=".asset,.csv,.xml"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>

                  {importError && (
                    <div className="mt-2 p-2 bg-red-950/30 border border-red-800/40 text-red-300 rounded text-xs flex items-center gap-1.5">
                      <AlertTriangle size={13} className="shrink-0" />
                      <span>{importError}</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-fw-bg p-3 rounded border border-fw-border space-y-3">
                  <div className="flex items-center justify-between pb-2 border-b border-fw-border/70">
                    <div className="flex items-center gap-1.5 text-green-400 font-semibold">
                      <CheckCircle size={15} />
                      <span>Ready to Import ({importedPreview.sourceType})</span>
                    </div>
                    <button
                      onClick={() => setImportedPreview(null)}
                      className="text-xs text-fw-muted hover:text-fw-text"
                    >
                      Choose another file
                    </button>
                  </div>

                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-fw-muted">Project Name:</span>
                      <span className="font-semibold text-fw-text">
                        {importedPreview.project.project.name}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-fw-muted">Actors:</span>
                      <span className="text-fw-text">
                        {importedPreview.project.actors.length}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-fw-muted">Conversations:</span>
                      <span className="text-fw-text">
                        {importedPreview.project.conversations.length}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-fw-muted">Dialogue entries:</span>
                      <span className="text-fw-text">
                        {importedPreview.project.conversations.reduce(
                          (acc, c) => acc + c.entries.length - 1,
                          0
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-fw-muted">Links:</span>
                      <span className="text-fw-text">
                        {importedPreview.project.conversations.reduce(
                          (acc, c) => acc + c.links.length,
                          0
                        )}
                      </span>
                    </div>
                  </div>

                  {importedPreview.warnings.length > 0 && (
                    <div className="p-2 bg-amber-950/20 border border-amber-800/40 text-amber-300 rounded text-[10px]">
                      {importedPreview.warnings.join(", ")}
                    </div>
                  )}

                  <button
                    onClick={handleConfirmImport}
                    className="w-full py-2 bg-green-600 hover:bg-green-500 text-white rounded font-medium text-xs transition-colors shadow"
                  >
                    Confirm & Load into Editor
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end px-4 py-2.5 border-t border-fw-border bg-fw-panel">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 bg-fw-panel border border-fw-border hover:border-fw-text text-fw-text rounded text-xs transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
