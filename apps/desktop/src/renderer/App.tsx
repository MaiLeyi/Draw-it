import { useCallback, useEffect, useRef, useState } from "react";
import {
  createDoc as createDocModel,
  instantiateContentTemplate,
  type DiagramDoc,
  type ProjectSnapshot,
  type RecentProject,
  type Structure
} from "@drawit/core";
import { NewProjectDialog, EditorView, ProjectView, type NewDocInput } from "@drawit/ui";
import { IconFolder, IconMoon, IconPlus, IconSun } from "@drawit/ui";

const EMPTY_STRUCTURE: Structure = { nodes: [], edges: [], groups: [] };

export function App(): JSX.Element {
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [snapshot, setSnapshot] = useState<ProjectSnapshot | null>(null);
  const [folderRel, setFolderRel] = useState("");
  const [opened, setOpened] = useState<{ relPath: string; doc: DiagramDoc } | null>(null);
  const [missing, setMissing] = useState(false);
  const [newFileSignal, setNewFileSignal] = useState(0);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [defaultDir, setDefaultDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    window.localStorage.getItem("drawit-theme") === "dark" ? "dark" : "light"
  );

  const openedRef = useRef(opened);
  openedRef.current = opened;

  const notify = useCallback((text: string, error = false) => {
    setToast({ text, error });
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    document.body.dataset.theme = theme;
    window.localStorage.setItem("drawit-theme", theme);
  }, [theme]);

  useEffect(() => {
    void window.api.getRecent().then(setRecent);
    void window.api.documentsDir().then(setDefaultDir).catch(() => setDefaultDir(""));
  }, []);

  useEffect(() => {
    const offChanged = window.api.onProjectChanged((next) => {
      setSnapshot(next);
      const current = openedRef.current;
      if (current) {
        setMissing(!next.docs.some((doc) => doc.relPath === current.relPath));
      }
    });
    const offUnavailable = window.api.onProjectUnavailable(({ reason }) => {
      setSnapshot(null);
      setOpened(null);
      setFolderRel("");
      setMissing(false);
      notify(reason, true);
      void window.api.getRecent().then(setRecent);
    });
    const offMenu = window.api.onMenuCommand((command) => {
      if (command === "new-file" && !openedRef.current && snapshot) {
        setNewFileSignal((value) => value + 1);
        return;
      }
      window.dispatchEvent(new CustomEvent("drawit-menu", { detail: command }));
    });
    return () => {
      offChanged();
      offUnavailable();
      offMenu();
    };
  }, [notify, snapshot]);

  const openProjectPath = useCallback(
    async (target: string) => {
      setBusy(true);
      try {
        const result = await window.api.openProject(target);
        if (!result.ok || !result.data) throw new Error(result.error ?? "打开项目失败");
        setSnapshot(result.data);
        setFolderRel("");
        setOpened(null);
        setMissing(false);
        setRecent(await window.api.getRecent());
      } catch (caught) {
        notify((caught as Error).message, true);
      } finally {
        setBusy(false);
      }
    },
    [notify]
  );

  const pickProject = useCallback(async () => {
    const result = await window.api.pickProject();
    if (!result.ok || !result.data) {
      if (result.error && result.error !== "cancelled") notify(result.error, true);
      return;
    }
    setSnapshot(result.data);
    setFolderRel("");
    setOpened(null);
    setMissing(false);
    setRecent(await window.api.getRecent());
  }, [notify]);

  const createProject = useCallback(
    async (name: string, parent: string) => {
      const result = await window.api.createProject(name, parent);
      if (!result.ok || !result.data) throw new Error(result.error ?? "新建项目失败");
      setSnapshot(result.data);
      setFolderRel("");
      setOpened(null);
      setMissing(false);
      setNewProjectOpen(false);
      setRecent(await window.api.getRecent());
    },
    []
  );

  const openDoc = useCallback(
    async (relPath: string) => {
      const result = await window.api.readDoc(relPath);
      if (!result.ok || !result.data) {
        notify(result.error ?? "打开文档失败", true);
        return;
      }
      setOpened({ relPath, doc: result.data });
      setMissing(false);
    },
    [notify]
  );

  const handleCreateDoc = useCallback(
    async (input: NewDocInput) => {
      const built = input.contentTemplateId
        ? instantiateContentTemplate(input.contentTemplateId)
        : { structure: EMPTY_STRUCTURE, positions: {} };
      const model = createDocModel({
        title: input.title,
        kind: input.kind,
        preset: input.preset,
        templateId: input.templateId,
        colorSchemeId: input.colorSchemeId,
        contentTemplateId: input.contentTemplateId,
        structure: built.structure,
        positions: built.positions
      });
      const result = await window.api.createDoc({
        dirRel: folderRel,
        title: input.title,
        doc: model
      });
      if (!result.ok || !result.data) throw new Error(result.error ?? "创建文件失败");
      const refresh = await window.api.refreshProject();
      if (refresh.ok && refresh.data) setSnapshot(refresh.data);
      setOpened({ relPath: result.data.relPath, doc: result.data.doc });
      setMissing(false);
      setRecent(await window.api.getRecent());
    },
    [folderRel]
  );

  const handleCreateImportedDoc = useCallback(
    async (doc: DiagramDoc, title: string) => {
      const result = await window.api.createDoc({ dirRel: folderRel, title, doc });
      if (!result.ok || !result.data) throw new Error(result.error ?? "创建文件失败");
      const refresh = await window.api.refreshProject();
      if (refresh.ok && refresh.data) setSnapshot(refresh.data);
      setOpened({ relPath: result.data.relPath, doc: result.data.doc });
      setMissing(false);
      setRecent(await window.api.getRecent());
    },
    [folderRel]
  );

  const handleCreateFolder = useCallback(    async (dirRel: string, name: string) => {
      const result = await window.api.createFolder(dirRel, name);
      if (!result.ok || !result.data) throw new Error(result.error ?? "新建文件夹失败");
      setSnapshot(result.data);
    },
    []
  );

  const handleRename = useCallback(async (relPath: string, name: string) => {
    const result = await window.api.renameEntry({ relPath, name });
    if (!result.ok || !result.data) throw new Error(result.error ?? "重命名失败");
    setSnapshot(result.data);
  }, []);

  const handleDelete = useCallback(async (relPath: string) => {
    const result = await window.api.deleteEntry(relPath);
    if (!result.ok || !result.data) throw new Error(result.error ?? "删除失败");
    setSnapshot(result.data);
  }, []);

  const handleReveal = useCallback((relPath: string) => {
    void window.api.revealEntry(relPath);
  }, []);

  const handleSave = useCallback(
    async (doc: DiagramDoc) => {
      const current = openedRef.current;
      if (!current) return;
      const result = await window.api.saveDoc({ relPath: current.relPath, doc });
      if (!result.ok) throw new Error(result.error ?? "保存失败");
      void window.api.refreshProject().then((refresh) => {
        if (refresh.ok && refresh.data) setSnapshot(refresh.data);
      });
    },
    []
  );

  const handleExport = useCallback(async (dataUrl: string, title: string) => {
    const result = await window.api.exportPng({ dataUrl, defaultName: title });
    if (!result.ok) throw new Error(result.error ?? "导出失败");
  }, []);

  const handleExportSql = useCallback(async (sql: string, title: string) => {
    const result = await window.api.exportSql({ content: sql, defaultName: title });
    if (!result.ok) throw new Error(result.error ?? "导出失败");
    return result.data;
  }, []);

  const handleThumbnail = useCallback((svg: string) => {
    const current = openedRef.current;
    if (!current) return;
    void window.api.saveThumb(current.relPath, svg);
  }, []);

  const loadThumb = useCallback(async (relPath: string) => {
    const result = await window.api.readThumb(relPath);
    return result.ok ? result.data ?? null : null;
  }, []);

  const readOnly = Boolean(opened && (missing || (snapshot && !snapshot.writable)));

  return (
    <>
      {snapshot && opened ? (
        <EditorView
          key={opened.relPath}
          doc={opened.doc}
          projectName={snapshot.name}
          projectPath={snapshot.root}
          recent={recent}
          relPath={opened.relPath}
          dark={theme === "dark"}
          readOnly={readOnly}
          onBack={() => setOpened(null)}
          onToggleTheme={() => setTheme((value) => (value === "dark" ? "light" : "dark"))}
          onSwitchProject={(path) => void openProjectPath(path)}
          onOpenProject={() => void pickProject()}
          onNewProject={() => setNewProjectOpen(true)}
          onNewFile={() => {
            setOpened(null);
            setNewFileSignal((value) => value + 1);
          }}
          onSave={handleSave}
          onThumbnail={handleThumbnail}
          onExportPng={handleExport}
          onExportSql={handleExportSql}
          onRevealSql={(filePath) => void window.api.revealFile({ filePath })}
          onCreateImportedDoc={handleCreateImportedDoc}
          onDirtyChange={(dirty) => void window.api.setDirty(dirty)}
        />
      ) : snapshot ? (
        <ProjectView
          snapshot={snapshot}
          dark={theme === "dark"}
          folderRel={folderRel}
          recent={recent}
          newFileSignal={newFileSignal}
          onSwitchProject={(path) => void openProjectPath(path)}
          onNewProject={() => setNewProjectOpen(true)}
          onNewFileConsumed={() => setNewFileSignal(0)}
          onSelectFolder={setFolderRel}
          onOpenDoc={(relPath) => void openDoc(relPath)}
          loadThumb={loadThumb}
          onToggleTheme={() => setTheme((value) => (value === "dark" ? "light" : "dark"))}
          onCreateDoc={handleCreateDoc}
          onCreateFolder={handleCreateFolder}
          onRename={handleRename}
          onDelete={handleDelete}
          onReveal={handleReveal}
          onOpenProject={() => void pickProject()}
        />
      ) : (
        <div className="app">
          <header className="topbar">
            <div className="brand">
              <span className="brand-mark">
                <svg viewBox="0 0 18 18">
                  <path d="M3 14V6l6-3 6 3v8" />
                  <path d="M7 14v-4h4v4" />
                </svg>
              </span>
              <span className="brand-name">DrawIt</span>
            </div>
            <div className="topright">
              <button
                type="button"
                className="btn"
                onClick={() => setTheme((value) => (value === "dark" ? "light" : "dark"))}
              >
                {theme === "dark" ? <IconSun /> : <IconMoon />}
                {theme === "dark" ? "浅色" : "深色"}
              </button>
            </div>
          </header>
          <div className="welcome">
            <div className="welcome-card">
              <div className="welcome-head">
                <span className="brand-mark">
                  <svg viewBox="0 0 18 18">
                    <path d="M3 14V6l6-3 6 3v8" />
                    <path d="M7 14v-4h4v4" />
                  </svg>
                </span>
                <div className="welcome-title">DrawIt</div>
              </div>
              <p className="welcome-sub">
                打开一个普通文件夹作为项目。每张图都是一个可读的 JSON 文件，能用 Git 管、能放网盘、也能被外部编辑器打开。
              </p>
              <div className="welcome-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy}
                  onClick={() => void pickProject()}
                >
                  <IconFolder />
                  打开文件夹
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => setNewProjectOpen(true)}
                >
                  <IconPlus />
                  新建项目
                </button>
              </div>

              <div className="recent-title">最近项目</div>
              {recent.length === 0 ? (
                <div className="welcome-empty">还没有最近项目</div>
              ) : (
                <ul className="recent-list">
                  {recent.map((item) => (
                    <li key={item.path} className="recent-item">
                      <button
                        type="button"
                        className="open"
                        title={item.path}
                        onClick={() => void openProjectPath(item.path)}
                      >
                        <IconFolder size={15} />
                        <span className="name">{item.name}</span>
                        <span className="path">{item.path}</span>
                      </button>
                      <button
                        type="button"
                        className="remove"
                        title="从最近项目中移除"
                        onClick={async () => {
                          const next = await window.api.removeRecent(item.path);
                          setRecent(next);
                        }}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="modal-foot" style={{ marginTop: 22 }}>
                <span className="hint">不会自动打开上次项目，避免误入大型目录</span>
                <span className="spacer" />
                <button type="button" className="btn" onClick={() => void pickProject()}>
                  <IconPlus />
                  选择项目
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {toast ? <div className={`toast ${toast.error ? "error" : ""}`}>{toast.text}</div> : null}
      {newProjectOpen ? (
        <NewProjectDialog
          defaultParent={defaultDir}
          onPickParent={async () => {
            const result = await window.api.pickDirectory(defaultDir || undefined);
            return result.ok ? result.data ?? null : null;
          }}
          onCreate={createProject}
          onClose={() => setNewProjectOpen(false)}
        />
      ) : null}
    </>
  );
}
