import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  APPEARANCE_TEMPLATES,
  applyImport,
  cloneDoc,
  cloneValue,
  COLOR_SCHEMES,
  createDoc,
  DocSession,
  docDefaultSchema,
  docDialect,
  docViewMode,
  entityNodes,
  groupNodes,
  instantiateContentTemplate,
  isEntityNode,
  moveNodes,
  nodeSize,
  setColorScheme,
  setNodeColorScheme,
  setTemplate,
  schemeColors,
  uid,
  ungroup,
  type ContentTemplate,
  type DiagramDoc,
  type ImportedEntity,
  type RecentProject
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
  IconSearch,
  IconTextTool,
  IconUndo,
  IconMoon,
  IconSun
} from "../icons";
import { Palette } from "./Palette";
import { Inspector } from "./Inspector";
import { ImportDdlDialog, type ImportApplyOptions } from "./ImportDdlDialog";
import { ExportDdlDialog } from "./ExportDdlDialog";
import { EntitySearch } from "./EntitySearch";
import { FkMappingEditor } from "./EntityInspector";
import { TemplateImportDialog } from "./TemplateImportDialog";
import { TemplatePreview } from "../project/DocThumb";
import { ProjectSwitcher } from "../project/ProjectSwitcher";

type SaveState = "idle" | "saving" | "saved" | "error";
type Tool = "select" | "edge" | "text";

export interface EditorViewProps {
  doc: DiagramDoc;
  projectName: string;
  projectPath?: string;
  recent?: RecentProject[];
  relPath: string;
  dark: boolean;
  readOnly: boolean;
  onBack: () => void;
  onToggleTheme: () => void;
  onSwitchProject?: (path: string) => void;
  onOpenProject?: () => void;
  onNewProject?: () => void;
  onNewFile: () => void;
  onSave: (doc: DiagramDoc) => Promise<void>;
  onThumbnail?: (svg: string) => void;
  onExportPng: (dataUrl: string, title: string) => Promise<void>;
  onExportSql: (sql: string, title: string) => Promise<string | void>;
  onCreateImportedDoc: (doc: DiagramDoc, title: string) => Promise<void>;
  onRevealSql?: (filePath: string) => void;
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
  const [toast, setToast] = useState<{
    text: string;
    error?: boolean;
    action?: { label: string; onClick: () => void };
  } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportDdlOpen, setExportDdlOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [fkMappingEdgeId, setFkMappingEdgeId] = useState<string | null>(null);
  const [themeOpen, setThemeOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [beautifyScope, setBeautifyScope] = useState<"all" | "selection">("all");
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

  const notify = useCallback(
    (text: string, error = false, action?: { label: string; onClick: () => void }) => {
      setToast({ text, error, action });
      window.setTimeout(() => setToast(null), action ? 6000 : 2200);
    },
    []
  );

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

  const doLayout = useCallback(
    async (force = false) => {
      if (layoutBusy || readOnly) return;
      setLayoutBusy(true);
      try {
        const result = await runLayout({
          nodes: doc.structure.nodes.map((node) => ({ id: node.id, ...nodeSize(node) })),
          edges: doc.structure.edges.map((edge) => ({ from: edge.from.node, to: edge.to.node })),
          pinned: force ? [] : doc.layout.pinned,
          positions: doc.layout.positions
        });
        session.commit((draft) => {
          for (const [id, position] of Object.entries(result.positions)) {
            if (!force && draft.layout.pinned.includes(id)) continue;
            draft.layout.positions[id] = { x: Math.round(position.x), y: Math.round(position.y) };
          }
          draft.layout.algorithm = "layered";
        });
        canvasRef.current?.fitView();
        const pinnedCount = force ? 0 : doc.layout.pinned.length;
        notify(
          `已自动布局 ${doc.structure.nodes.length} 个节点${
            pinnedCount > 0 ? `，${pinnedCount} 个手动固定的节点保持原位` : ""
          }${result.fallback ? "（简化布局）" : ""}`
        );
      } catch (caught) {
        notify(`自动布局失败：${(caught as Error).message}`, true);
      } finally {
        setLayoutBusy(false);
      }
    },
    [doc, layoutBusy, notify, readOnly, session]
  );

  const applyScheme = useCallback(
    (schemeId: string, followDoc = false) => {
      if (readOnly) return;
      const useSelection = beautifyScope === "selection" && selection.nodes.length > 0;
      if (useSelection) {
        commit((draft) =>
          setNodeColorScheme(draft, selection.nodes, followDoc ? null : schemeId)
        );
      } else {
        commit((draft) => setColorScheme(draft, schemeId));
      }
      const name = followDoc
        ? "跟随整图"
        : COLOR_SCHEMES.find((scheme) => scheme.id === schemeId)?.name ?? schemeId;
      notify(`已应用配色：${name}`);
    },
    [beautifyScope, commit, notify, readOnly, selection.nodes]
  );

  const applyTemplate = useCallback(
    (templateId: string) => {
      if (readOnly) return;
      commit((draft) => setTemplate(draft, templateId));
      const name =
        APPEARANCE_TEMPLATES.find((template) => template.id === templateId)?.name ?? templateId;
      notify(`已切换外观主题：${name}`);
    },
    [commit, notify, readOnly]
  );

  const applyContentTemplate = useCallback(
    (template: ContentTemplate) => {
      if (readOnly) return;
      const built = instantiateContentTemplate(template.id);
      if (built.structure.nodes.length === 0) {
        notify("该模板没有可引入的内容", true);
        return;
      }
      const maxX = doc.structure.nodes.reduce(
        (value, node) =>
          Math.max(value, (doc.layout.positions[node.id]?.x ?? 0) + nodeSize(node).w),
        0
      );
      const minX = built.structure.nodes.reduce(
        (value, node) => Math.min(value, built.positions[node.id]?.x ?? 0),
        Number.POSITIVE_INFINITY
      );
      const offsetX =
        doc.structure.nodes.length > 0 ? maxX + 80 - (Number.isFinite(minX) ? minX : 0) : 0;

      commit((draft) => {
        const idMap = new Map<string, string>();
        for (const node of built.structure.nodes) {
          const copy = cloneValue(node);
          const id = uid("n");
          idMap.set(node.id, id);
          copy.id = id;
          draft.structure.nodes.push(copy);
          const position = built.positions[node.id] ?? { x: 0, y: 0 };
          draft.layout.positions[id] = {
            x: Math.round(position.x + offsetX),
            y: Math.round(position.y)
          };
        }
        for (const edge of built.structure.edges) {
          const from = idMap.get(edge.from.node);
          const to = idMap.get(edge.to.node);
          if (!from || !to) continue;
          const copy = cloneValue(edge);
          copy.id = uid("e");
          copy.from = { ...copy.from, node: from };
          copy.to = { ...copy.to, node: to };
          if (copy.waypoints) {
            copy.waypoints = copy.waypoints.map((point) => ({
              x: point.x + offsetX,
              y: point.y
            }));
          }
          draft.structure.edges.push(copy);
        }
        for (const group of built.structure.groups) {
          const members = group.members
            .map((member) => idMap.get(member))
            .filter((member): member is string => Boolean(member));
          if (members.length === 0) continue;
          draft.structure.groups.push({ ...cloneValue(group), id: uid("g"), members });
        }
      });
      setTemplateOpen(false);
      window.requestAnimationFrame(() => canvasRef.current?.fitView());
      notify(`已引入模板：${template.name}`, false, {
        label: "撤销",
        onClick: () => {
          session.undo();
          notify("已撤销模板引入");
        }
      });
    },
    [commit, doc, notify, readOnly, session]
  );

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

  const handleImportApply = useCallback(
    async (options: ImportApplyOptions) => {
      if (readOnly) {
        notify("当前为只读模式，无法导入", true);
        return;
      }
      const input = {
        entities: options.result.tables as ImportedEntity[],
        relations: options.result.relations,
        removeMissing: options.removeMissing,
        removeKeys: options.removeKeys,
        keepLocal: options.keepLocal,
        defaultSchema: docDefaultSchema(session.doc),
        dialect: options.dialect,
        unrecognized: options.dropUnrecognized ? undefined : options.unrecognized,
        dropUnrecognized: options.dropUnrecognized
      };

      // 通用文档：导入后新建数据库图文档，当前文档保持不变
      if (session.doc.kind !== "datamodel") {
        const title = `${session.doc.title} 数据库图`;
        const created = createDoc({
          title,
          kind: "datamodel",
          preset: "database",
          structure: { nodes: [], edges: [], groups: [] },
          positions: {}
        });
        const result = applyImport(created, input);
        if (result.added > 0) {
          const layout = await runLayout({
            nodes: created.structure.nodes.map((node) => ({ id: node.id, ...nodeSize(node) })),
            edges: created.structure.edges.map((edge) => ({
              from: edge.from.node,
              to: edge.to.node
            })),
            pinned: [],
            positions: created.layout.positions
          });
          for (const [id, position] of Object.entries(layout.positions)) {
            created.layout.positions[id] = {
              x: Math.round(position.x),
              y: Math.round(position.y)
            };
          }
        }
        await props.onCreateImportedDoc(created, title);
        setImportOpen(false);
        notify(`已新建数据库图并导入 ${result.added} 张表`);
        return;
      }

      const next = cloneDoc(session.doc);
      const beforeIds = new Set(session.doc.structure.nodes.map((node) => node.id));
      const result = applyImport(next, input);
      if (result.added > 0) {
        const layout = await runLayout({
          nodes: next.structure.nodes.map((node) => ({ id: node.id, ...nodeSize(node) })),
          edges: next.structure.edges.map((edge) => ({ from: edge.from.node, to: edge.to.node })),
          pinned: Array.from(beforeIds),
          positions: next.layout.positions
        });
        for (const [id, position] of Object.entries(layout.positions)) {
          if (!beforeIds.has(id)) {
            next.layout.positions[id] = {
              x: Math.round(position.x),
              y: Math.round(position.y)
            };
          }
        }
      }
      session.commit((draft) => {
        draft.structure = next.structure;
        draft.layout.positions = next.layout.positions;
        draft.meta = next.meta;
      });
      setImportOpen(false);
      window.requestAnimationFrame(() => canvasRef.current?.fitView());
      const parts = [`已导入 新增 ${result.added} · 更新 ${result.updated}`];
      if (result.removed > 0) parts.push(`删除 ${result.removed}`);
      notify(parts.join(" · "), false, {
        label: "撤销",
        onClick: () => {
          session.undo();
          notify("已撤销导入");
        }
      });
    },
    [notify, props.onCreateImportedDoc, readOnly, session]
  );

  const copySql = useCallback(
    (sql: string) => {
      void navigator.clipboard
        ?.writeText(sql)
        .then(() => notify("已复制到剪贴板"))
        .catch(() => notify("复制失败：剪贴板不可用", true));
    },
    [notify]
  );

  const saveSql = useCallback(
    async (sql: string, title: string) => {
      try {
        const filePath = await props.onExportSql(sql, title);
        if (!filePath) {
          notify("已保存 .sql 文件");
          return;
        }
        notify(
          `已保存到 ${filePath}`,
          false,
          props.onRevealSql
            ? { label: "在 Finder 中显示", onClick: () => props.onRevealSql?.(filePath) }
            : undefined
        );
      } catch (caught) {
        const message = (caught as Error).message;
        if (message.includes("已取消")) return;
        notify(`导出失败：${message}`, true);
      }
    },
    [notify, props.onExportSql, props.onRevealSql]
  );

  const switchViewMode = useCallback(
    (mode: "logical" | "physical") => {
      if (readOnly || docViewMode(session.doc) === mode) return;
      session.updateMeta({ viewMode: mode });
    },
    [readOnly, session]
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
      if (target?.closest(".entity-card")) return;
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const canvas = canvasRef.current;

      if (mod && key === "s") {
        event.preventDefault();
        void save();
        return;
      }
      if (mod && key === "f") {
        if (session.doc.kind === "datamodel" && entityNodes(session.doc).length > 0) {
          event.preventDefault();
          setSearchOpen(true);
        }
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
        if (themeOpen) {
          setThemeOpen(false);
          return;
        }
        if (templateOpen) {
          setTemplateOpen(false);
          return;
        }
        if (exportOpen) {
          setExportOpen(false);
          return;
        }
        if (fkMappingEdgeId) {
          setFkMappingEdgeId(null);
          return;
        }
        if (searchOpen) {
          setSearchOpen(false);
          return;
        }
        if (importOpen || exportDdlOpen) {
          setImportOpen(false);
          setExportDdlOpen(false);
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
  }, [
    doLayout,
    doc,
    exportOpen,
    exportDdlOpen,
    fkMappingEdgeId,
    handleBack,
    importOpen,
    props,
    save,
    searchOpen,
    selection.nodes,
    session,
    templateOpen,
    themeOpen
  ]);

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
        case "import-ddl":
          if (!readOnly) setImportOpen(true);
          break;
        case "export-ddl":
          if (session.doc.kind === "datamodel") setExportDdlOpen(true);
          break;
        case "find-table":
          if (session.doc.kind === "datamodel") setSearchOpen(true);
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
        <ProjectSwitcher
          name={props.projectName}
          path={props.projectPath}
          recent={props.recent ?? []}
          onSwitch={(target) => props.onSwitchProject?.(target)}
          onOpenOther={() => props.onOpenProject?.()}
          onNew={() => props.onNewProject?.()}
        />

        <div className="doctitle">
          <span>{doc.title}</span>
          {dirty ? <span className="dirty" title="有未保存的修改" /> : null}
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
          {doc.kind === "datamodel" ? (
            <div className="seg view-mode-switch" title="切换渲染密度，不修改数据">
              <button
                type="button"
                className={docViewMode(doc) === "logical" ? "on" : ""}
                onClick={() => switchViewMode("logical")}
              >
                逻辑
              </button>
              <button
                type="button"
                className={docViewMode(doc) === "physical" ? "on" : ""}
                onClick={() => switchViewMode("physical")}
              >
                物理
              </button>
            </div>
          ) : null}
          {doc.kind === "datamodel" ? (
            <>
              <button
                type="button"
                className="btn"
                title="查找表（Cmd/Ctrl+F）"
                onClick={() => setSearchOpen(true)}
              >
                <IconSearch />
                查找表
              </button>
              <button
                type="button"
                className="btn"
                disabled={readOnly || entityNodes(doc).length === 0}
                title={entityNodes(doc).length === 0 ? "当前文档没有可导出的表" : "导出 DDL"}
                onClick={() => setExportDdlOpen(true)}
              >
                导出 DDL
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="btn"
            disabled={readOnly}
            title={
              doc.kind === "datamodel"
                ? "导入 DDL"
                : "导入 DDL 会新建一个数据库图文档，当前文档不变"
            }
            onClick={() => setImportOpen(true)}
          >
            导入 DDL
          </button>
          {doc.kind !== "datamodel" ? (
            <button
              type="button"
              className="btn"
              disabled={readOnly}
              title="把内容模板合并进当前文件，可撤销"
              onClick={() => setTemplateOpen(true)}
            >
              从模板引入
            </button>
          ) : null}
          <button
            type="button"
            className="btn"
            title="自动布局（Cmd/Ctrl+Shift+L；按住 Option 忽略手动固定）"
            disabled={layoutBusy || readOnly}
            onClick={(event) => void doLayout(event.altKey)}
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
              className="btn"
              disabled={readOnly}
              title="外观模板与配色方案"
              onClick={() => setThemeOpen((value) => !value)}
            >
              主题
            </button>
            {themeOpen ? (
              <div className="export-pop theme-pop">
                <div className="theme-section">
                  外观模板
                  <span className="chip muted">整图</span>
                </div>
                <div className="skin-grid">
                  {APPEARANCE_TEMPLATES.map((template) => (
                    <button
                      key={template.id}
                      type="button"
                      className={`tpl ${template.id === doc.templateId ? "on" : ""}`}
                      title={template.desc}
                      onClick={() => applyTemplate(template.id)}
                    >
                      <div className="tpl-preview">
                        <TemplatePreview templateId={template.id} dark={dark} />
                      </div>
                      <div className="tpl-name">{template.name}</div>
                    </button>
                  ))}
                </div>
                <div className="theme-section">
                  配色方案
                  <span className="chip muted">
                    {beautifyScope === "selection" && selection.nodes.length > 0
                      ? `选中 ${selection.nodes.length} 个节点`
                      : "整图"}
                  </span>
                </div>
                <div className="beautify-scope">
                  <button
                    type="button"
                    className={`seg ${beautifyScope === "all" ? "on" : ""}`}
                    onClick={() => setBeautifyScope("all")}
                  >
                    整图
                  </button>
                  <button
                    type="button"
                    className={`seg ${beautifyScope === "selection" ? "on" : ""}`}
                    onClick={() => setBeautifyScope("selection")}
                  >
                    选中 {selection.nodes.length > 0 ? selection.nodes.length : ""}
                  </button>
                </div>
                <div className="scheme-grid">
                  {COLOR_SCHEMES.map((scheme) => {
                    const colors = schemeColors(scheme.id, dark);
                    const usingSelection =
                      beautifyScope === "selection" && selection.nodes.length > 0;
                    const active = !usingSelection && doc.colorSchemeId === scheme.id;
                    return (
                      <button
                        key={scheme.id}
                        type="button"
                        className={`scheme ${active ? "on" : ""}`}
                        title={scheme.name}
                        onClick={() => applyScheme(scheme.id)}
                      >
                        <svg viewBox="0 0 88 44">
                          <rect x="3" y="5" width="32" height="13" rx="4" fill={colors.fill} stroke={colors.stroke} />
                          <rect x="52" y="26" width="32" height="13" rx="4" fill={colors.fill} stroke={colors.stroke} />
                          <path d="M35 11.5H52V32" fill="none" stroke={colors.line} strokeWidth="1.4" />
                          <polygon points="44,22 49,27 44,32 39,27" fill={colors.fill} stroke={colors.stroke} />
                        </svg>
                        <span>{scheme.name}</span>
                      </button>
                    );
                  })}
                </div>
                {beautifyScope === "selection" && selection.nodes.length > 0 ? (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => applyScheme(doc.colorSchemeId ?? "default", true)}
                  >
                    恢复跟随整图
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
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
          kind={doc.kind}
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
          dark={dark}
          style={templateStyle(doc.templateId, dark)}
          onCommit={commit}
          onViewportChange={(viewport) => {
            viewportDirtyRef.current = true;
            session.updateViewport(viewport);
          }}
          onSelectionChange={setSelection}
          onNotice={notify}
          onImportDdl={() => setImportOpen(true)}
          onFkMapping={(edgeId) => setFkMappingEdgeId(edgeId)}
        />
        <Inspector
          doc={doc}
          selection={selection}
          onCommit={commit}
          onNotice={notify}
          onDeleteSelection={() => canvasRef.current?.deleteSelection()}
          onDuplicateSelection={() => canvasRef.current?.duplicateSelection()}
        />
      </div>

      {toast ? (
        <div className={`toast ${toast.error ? "error" : ""}`}>
          <span>{toast.text}</span>
          {toast.action ? (
            <button type="button" className="toast-action" onClick={toast.action.onClick}>
              {toast.action.label}
            </button>
          ) : null}
        </div>
      ) : null}

      {searchOpen && doc.kind === "datamodel" ? (
        <EntitySearch
          doc={doc}
          onClose={() => setSearchOpen(false)}
          onLocate={(id) => canvasRef.current?.focusNode(id)}
        />
      ) : null}

      {templateOpen ? (
        <TemplateImportDialog
          onClose={() => setTemplateOpen(false)}
          onApply={applyContentTemplate}
        />
      ) : null}

      {importOpen ? (
        <ImportDdlDialog
          doc={doc}
          targetIsNewDoc={doc.kind !== "datamodel"}
          onClose={() => setImportOpen(false)}
          onApply={(options) => void handleImportApply(options)}
        />
      ) : null}

      {exportDdlOpen && doc.kind === "datamodel" ? (
        <ExportDdlDialog
          doc={doc}
          onClose={() => setExportDdlOpen(false)}
          onCopy={copySql}
          onSave={saveSql}
          onLocateNode={(nodeId) => {
            setExportDdlOpen(false);
            canvasRef.current?.focusNode(nodeId);
          }}
          onFkMapping={(edgeId) => {
            setExportDdlOpen(false);
            setFkMappingEdgeId(edgeId);
          }}
        />
      ) : null}

      {fkMappingEdgeId
        ? (() => {
            const edge = doc.structure.edges.find((item) => item.id === fkMappingEdgeId);
            if (!edge) return null;
            return (
              <div className="overlay fk-overlay" onClick={() => setFkMappingEdgeId(null)}>
                <div className="fk-popover" onClick={(event) => event.stopPropagation()}>
                  <div className="modal-head">
                    <h2>外键映射</h2>
                    <span className="spacer" />
                    <button
                      type="button"
                      className="close"
                      onClick={() => setFkMappingEdgeId(null)}
                      aria-label="关闭"
                    >
                      ×
                    </button>
                  </div>
                  <FkMappingEditor doc={doc} edge={edge} onCommit={commit} />
                </div>
              </div>
            );
          })()
        : null}
    </div>
  );
}
