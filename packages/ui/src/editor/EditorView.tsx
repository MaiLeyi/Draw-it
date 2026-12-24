import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  DocSession,
  groupNodes,
  moveNodes,
  nodeSize,
  ungroup,
  type DiagramDoc
} from "@drawit/core";
import { runLayout } from "@drawit/layout";
import {
  buildExportSvg,
  Canvas,
  exportDocPng,
  templateStyle,
  type CanvasHandle,
  type Selection
} from "@drawit/renderer";
import {
  IconBack,
  IconExport,
  IconLayout,
  IconLink,
  IconCursor,
  IconRedo,
  IconTextTool,
  IconUndo,
  IconMoon,
  IconSun
} from "../icons";
import { Palette } from "./Palette";
import { Inspector } from "./Inspector";

type SaveState = "idle" | "saving" | "saved" | "error";
type Tool = "select" | "edge" | "text";

export interface EditorViewProps {
  doc: DiagramDoc;
  projectName: string;
  relPath: string;
  dark: boolean;
  readOnly: boolean;
  onBack: () => void;
  onToggleTheme: () => void;
  onNewFile: () => void;
  onSave: (doc: DiagramDoc) => Promise<void>;
  onThumbnail?: (svg: string) => void;
  onExportPng: (dataUrl: string, title: string) => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
}

const ZOOM_KEY = navigator.userAgent.includes("Mac") ? "Meta" : "Control";

export function EditorView(props: EditorViewProps): JSX.Element {
  const { doc: initialDoc, dark, readOnly } = props;
  const session = useMemo(() => new DocSession(initialDoc), [initialDoc.id]);
  const canvasRef = useRef<CanvasHandle | null>(null);
  const [selection, setSelection] = useState<Selection>({ nodes: [], edges: [] });
  const [tool, setTool] = useState<Tool>("select");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportScope, setExportScope] = useState<"all" | "selection">("all");
  const [exportTransparent, setExportTransparent] = useState(false);
  const savingRef = useRef(false);
  const viewportDirtyRef = useRef(false);
  const onSaveRef = useRef(props.onSave);
  onSaveRef.current = props.onSave;

  const subscribe = useCallback((listener: () => void) => session.subscribe(listener), [session]);
  const doc = useSyncExternalStore(subscribe, () => session.doc);
  const dirty = useSyncExternalStore(subscribe, () => session.isDirty);
  const canUndo = useSyncExternalStore(subscribe, () => session.canUndo);
  const canRedo = useSyncExternalStore(subscribe, () => session.canRedo);

  const notify = useCallback((text: string, error = false) => {
    setToast({ text, error });
    window.setTimeout(() => setToast(null), 2200);
  }, []);

  const save = useCallback(async () => {
    if (readOnly || savingRef.current) return;
    const hasChanges = session.isDirty || viewportDirtyRef.current;
    if (!hasChanges) {
      setSaveState("saved");
      return;
    }
    savingRef.current = true;
    setSaveState("saving");
    try {
      await onSaveRef.current(session.doc);
      session.markSaved();
      viewportDirtyRef.current = false;
      setSaveState("saved");
      try {
        props.onThumbnail?.(buildExportSvg(session.doc, { dark }).svg);
      } catch {
        // 缩略图失败不影响保存
      }
    } catch {
      setSaveState("error");
    } finally {
      savingRef.current = false;
    }
  }, [readOnly, session, dark, props.onThumbnail]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (session.isDirty || viewportDirtyRef.current) void save();
    }, 30_000);
    const onBlur = () => {
      if (session.isDirty || viewportDirtyRef.current) void save();
    };
    window.addEventListener("blur", onBlur);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("blur", onBlur);
    };
  }, [save, session]);

  const onDirtyChangeRef = useRef(props.onDirtyChange);
  onDirtyChangeRef.current = props.onDirtyChange;
  useEffect(() => {
    onDirtyChangeRef.current(dirty);
  }, [dirty]);

  const commit = useCallback(
    (recipe: Parameters<DocSession["commit"]>[0], options?: Parameters<DocSession["commit"]>[1]) => {
      if (readOnly) return;
      session.commit(recipe, options);
    },
    [readOnly, session]
  );

  const doLayout = useCallback(async () => {
    if (layoutBusy || readOnly) return;
    setLayoutBusy(true);
    try {
      const result = await runLayout({
        nodes: doc.structure.nodes.map((node) => ({ id: node.id, ...nodeSize(node) })),
        edges: doc.structure.edges.map((edge) => ({ from: edge.from.node, to: edge.to.node })),
        pinned: doc.layout.pinned,
        positions: doc.layout.positions
      });
      session.commit((draft) => {
        for (const [id, position] of Object.entries(result.positions)) {
          if (draft.layout.pinned.includes(id)) continue;
          draft.layout.positions[id] = { x: Math.round(position.x), y: Math.round(position.y) };
        }
        draft.layout.algorithm = "layered";
      });
      canvasRef.current?.fitView();
    } catch (caught) {
      notify(`自动布局失败：${(caught as Error).message}`, true);
    } finally {
      setLayoutBusy(false);
    }
  }, [doc, layoutBusy, notify, readOnly, session]);

  const doExport = useCallback(
    async (scope: "all" | "selection" = "all", transparent = false) => {
      try {
        const useSelection = scope === "selection" && selection.nodes.length > 0;
        const result = await exportDocPng(doc, {
          dark,
          transparent,
          selection: useSelection ? selection.nodes : undefined
        });
        await props.onExportPng(result.dataUrl, doc.title);
        notify("已导出 PNG");
      } catch (caught) {
        notify(`导出失败：${(caught as Error).message}`, true);
      }
    },
    [dark, doc, notify, props.onExportPng, selection.nodes]
  );

  const handleBack = useCallback(async () => {
    await save();
    props.onBack();
  }, [props, save]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const canvas = canvasRef.current;

      if (mod && key === "s") {
        event.preventDefault();
        void save();
        return;
      }
      if (mod && key === "z") {
        event.preventDefault();
        if (event.shiftKey) session.redo();
        else session.undo();
        return;
      }
      if (mod && key === "y") {
        event.preventDefault();
        session.redo();
        return;
      }
      if (mod && key === "n") {
        event.preventDefault();
        void handleBack().then(() => props.onNewFile());
        return;
      }
      if (mod && key === "e") {
        event.preventDefault();
        setExportOpen(true);
        return;
      }
      if (mod && event.shiftKey && key === "l") {
        event.preventDefault();
        void doLayout();
        return;
      }
      if (mod && key === "a") {
        event.preventDefault();
        canvas?.selectAll();
        return;
      }
      if (mod && key === "c") {
        canvas?.copySelection();
        return;
      }
      if (mod && key === "x") {
        canvas?.cutSelection();
        return;
      }
      if (mod && key === "v") {
        canvas?.paste();
        return;
      }
      if (mod && key === "d") {
        event.preventDefault();
        canvas?.duplicateSelection();
        return;
      }
      if (mod && key === "g") {
        event.preventDefault();
        if (event.shiftKey) {
          const groupIds = doc.structure.groups
            .filter((group) => group.members.some((member) => selection.nodes.includes(member)))
            .map((group) => group.id);
          if (groupIds.length > 0) session.commit((draft) => ungroup(draft, groupIds));
        } else if (selection.nodes.length >= 2) {
          session.commit((draft) => groupNodes(draft, selection.nodes));
        }
        return;
      }
      if (mod && key === "0") {
        event.preventDefault();
        canvas?.fitView();
        return;
      }
      if (mod && (event.key === "=" || event.key === "+")) {
        event.preventDefault();
        canvas?.zoomIn();
        return;
      }
      if (mod && event.key === "-") {
        event.preventDefault();
        canvas?.zoomOut();
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        canvas?.deleteSelection();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        canvas?.editSelectedText();
        return;
      }
      if (event.key === "Escape") {
        if (exportOpen) {
          setExportOpen(false);
          return;
        }
        canvas?.clearSelection();
        return;
      }
      if (event.key.startsWith("Arrow") && selection.nodes.length > 0) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const delta = {
          x: event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0,
          y: event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0
        };
        if (delta.x === 0 && delta.y === 0) return;
        const positions: Record<string, { x: number; y: number }> = {};
        for (const id of selection.nodes) {
          const current = doc.layout.positions[id] ?? { x: 0, y: 0 };
          positions[id] = { x: current.x + delta.x, y: current.y + delta.y };
        }
        session.commit((draft) => moveNodes(draft, positions, { pin: true }));
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [doLayout, doc, exportOpen, handleBack, props, save, selection.nodes, session]);

  useEffect(() => {
    const handler = (event: Event) => {
      const command = (event as CustomEvent<string>).detail;
      switch (command) {
        case "save":
          void save();
          break;
        case "undo":
          session.undo();
          break;
        case "redo":
          session.redo();
          break;
        case "export":
          setExportOpen(true);
          break;
        case "layout":
          void doLayout();
          break;
        case "new-file":
          void handleBack().then(() => props.onNewFile());
          break;
        case "back-to-project":
          void handleBack();
          break;
        default:
          break;
      }
    };
    window.addEventListener("drawit-menu", handler);
    return () => window.removeEventListener("drawit-menu", handler);
  }, [doLayout, handleBack, props, save, session]);

  const saveLabel = (() => {
    if (readOnly) return "只读";
    if (saveState === "saving") return "保存中…";
    if (saveState === "error") return "保存失败";
    if (saveState === "saved" && !dirty) return "已保存";
    return dirty ? "未保存" : "";
  })();

  return (
    <div className="app">
      <header className="topbar">
        <button
          type="button"
          className="tool"
          title="返回项目"
          onClick={() => void handleBack()}
        >
          <IconBack />
        </button>
        <div className="brand" style={{ marginLeft: 2 }}>
          <span className="brand-mark">
            <svg viewBox="0 0 18 18">
              <path d="M3 14V6l6-3 6 3v8" />
              <path d="M7 14v-4h4v4" />
            </svg>
          </span>
          <span className="brand-name">DrawIt</span>
        </div>

        <div className="doctitle">
          <span>{doc.title}</span>
          {dirty ? <span className="dirty" title="有未保存的修改" /> : null}
          <span className="muted">· {props.projectName}</span>
          {saveLabel ? (
            <span className={`save-state ${saveState === "error" ? "error" : ""}`}>{saveLabel}</span>
          ) : null}
        </div>

        <div className="tools">
          <button
            type="button"
            className={`tool ${tool === "select" ? "on" : ""}`}
            title="选择"
            onClick={() => setTool("select")}
          >
            <IconCursor />
          </button>
          <button
            type="button"
            className={`tool ${tool === "edge" ? "on" : ""}`}
            title="连线"
            onClick={() => setTool("edge")}
          >
            <IconLink />
          </button>
          <button
            type="button"
            className={`tool ${tool === "text" ? "on" : ""}`}
            title="文本"
            onClick={() => setTool("text")}
          >
            <IconTextTool />
          </button>
          <span className="tool-sep" />
          <button
            type="button"
            className="tool"
            title="撤销（Cmd/Ctrl+Z）"
            disabled={!canUndo}
            onClick={() => session.undo()}
          >
            <IconUndo />
          </button>
          <button
            type="button"
            className="tool"
            title="重做（Cmd/Ctrl+Shift+Z）"
            disabled={!canRedo}
            onClick={() => session.redo()}
          >
            <IconRedo />
          </button>
        </div>

        <div className="topright">
          <button
            type="button"
            className="btn"
            title="自动布局（Cmd/Ctrl+Shift+L）"
            disabled={layoutBusy || readOnly}
            onClick={() => void doLayout()}
          >
            <IconLayout />
            {layoutBusy ? "布局中…" : "自动布局"}
          </button>
          <button type="button" className="btn" onClick={props.onToggleTheme}>
            {dark ? <IconSun /> : <IconMoon />}
            {dark ? "浅色" : "深色"}
          </button>
          <div className="export-wrap">
            <button
              type="button"
              className="btn primary"
              onClick={() => setExportOpen((value) => !value)}
            >
              <IconExport />
              导出 PNG
            </button>
            {exportOpen ? (
              <div className="export-pop">
                <div className="pop-title">导出 PNG</div>
                <div className="pop-label">范围</div>
                <div className="seg">
                  <button
                    type="button"
                    className={exportScope === "all" ? "on" : ""}
                    onClick={() => setExportScope("all")}
                  >
                    全部
                  </button>
                  <button
                    type="button"
                    className={exportScope === "selection" ? "on" : ""}
                    disabled={selection.nodes.length === 0}
                    onClick={() => setExportScope("selection")}
                  >
                    仅选区（{selection.nodes.length}）
                  </button>
                </div>
                <label className="pop-check">
                  <input
                    type="checkbox"
                    checked={exportTransparent}
                    onChange={(event) => setExportTransparent(event.target.checked)}
                  />
                  透明背景
                </label>
                <div className="pop-actions">
                  <button type="button" className="btn" onClick={() => setExportOpen(false)}>
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      setExportOpen(false);
                      void doExport(exportScope, exportTransparent);
                    }}
                  >
                    导出
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {readOnly ? (
        <div className="error-banner" style={{ margin: "10px 16px 0" }}>
          文件已被移除或不可写，当前为只读模式，编辑不会写回磁盘。
        </div>
      ) : null}

      <div className="editor">
        <Palette
          tool={tool}
          onToolChange={setTool}
          onAddShape={(type) => {
            canvasRef.current?.addShapeAtCenter(type);
            setTool("select");
          }}
        />
        <Canvas
          key={doc.id}
          ref={canvasRef}
          doc={doc}
          tool={tool}
          zoomKey={ZOOM_KEY}
          style={templateStyle(doc.templateId, dark)}
          onCommit={commit}
          onViewportChange={(viewport) => {
            viewportDirtyRef.current = true;
            session.updateViewport(viewport);
          }}
          onSelectionChange={setSelection}
        />
        <Inspector
          doc={doc}
          selection={selection}
          dark={dark}
          onCommit={commit}
          onDeleteSelection={() => canvasRef.current?.deleteSelection()}
          onDuplicateSelection={() => canvasRef.current?.duplicateSelection()}
        />
      </div>

      {toast ? <div className={`toast ${toast.error ? "error" : ""}`}>{toast.text}</div> : null}
    </div>
  );
}
