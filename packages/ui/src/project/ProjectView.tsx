import { Fragment, useEffect, useMemo, useState } from "react";
import {
  getAppearanceTemplate,
  PRESET_LABELS,
  type DocMeta,
  type DocNode,
  type FolderNode,
  type ProjectSnapshot,
  type RecentProject,
  type TreeNode
} from "@drawit/core";
import {
  IconChevron,
  IconFile,
  IconFolder,
  IconGrid,
  IconList,
  IconMoon,
  IconPlus,
  IconSun
} from "../icons";
import { DocThumb } from "./DocThumb";
import { NewFileDialog, lastUsedPreset, presetInfo, type NewDocInput } from "./NewFileDialog";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { ConfirmDialog, PromptDialog } from "./dialogs";

export interface ProjectViewProps {
  snapshot: ProjectSnapshot;
  dark: boolean;
  folderRel: string;
  newFileSignal?: number;
  onNewFileConsumed?: () => void;
  onSelectFolder: (relPath: string) => void;
  onOpenDoc: (relPath: string) => void;
  loadThumb?: (relPath: string) => Promise<string | null>;
  onToggleTheme: () => void;
  onCreateDoc: (input: NewDocInput) => Promise<void>;
  onCreateFolder: (dirRel: string, name: string) => Promise<void>;
  onRename: (relPath: string, name: string) => Promise<void>;
  onDelete: (relPath: string) => Promise<void>;
  onReveal: (relPath: string) => void;
  onOpenProject: () => void;
  recent?: RecentProject[];
  onSwitchProject?: (path: string) => void;
  onNewProject?: () => void;
}

function findFolder(node: TreeNode, relPath: string): FolderNode | null {
  if (node.type !== "folder") return null;
  if (node.relPath === relPath) return node;
  for (const child of node.children) {
    const hit = findFolder(child, relPath);
    if (hit) return hit;
  }
  return null;
}

function formatRelative(iso: string): string {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "未知时间";
  const diff = Date.now() - time;
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return "刚刚";
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`;
  if (diff < 2 * day) return "昨天";
  if (diff < 30 * day) return `${Math.floor(diff / day)} 天前`;
  return new Date(time).toLocaleDateString("zh-CN");
}

interface MenuState {
  x: number;
  y: number;
  node: TreeNode;
}

interface PromptState {
  mode: "folder" | "rename";
  target?: TreeNode;
  dirRel?: string;
}

export function ProjectView(props: ProjectViewProps): JSX.Element {
  const { snapshot, dark, folderRel, onOpenDoc, onSelectFolder, onToggleTheme } = props;
  const readOnly = !snapshot.writable;
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([""]));
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [newFileFolder, setNewFileFolder] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<TreeNode | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  useEffect(() => {
    const load = props.loadThumb;
    if (!load) return;
    let alive = true;
    const paths = snapshot.docs.map((doc) => doc.relPath);
    void Promise.all(
      paths.map(async (relPath) => [relPath, await load(relPath)] as const)
    ).then((entries) => {
      if (!alive) return;
      const next: Record<string, string> = {};
      for (const [relPath, url] of entries) {
        if (url) next[relPath] = url;
      }
      setThumbs(next);
    });
    return () => {
      alive = false;
    };
  }, [snapshot.scannedAt, props.loadThumb]);

  const root = snapshot.tree.type === "folder" ? snapshot.tree : null;
  const folder = useMemo(() => (root ? findFolder(root, folderRel) ?? root : null), [root, folderRel]);

  useEffect(() => {
    setExpanded((previous) => {
      const next = new Set(previous);
      const parts = folderRel.split("/").filter(Boolean);
      let prefix = "";
      next.add("");
      for (const part of parts) {
        prefix = prefix ? `${prefix}/${part}` : part;
        next.add(prefix);
      }
      return next;
    });
  }, [folderRel]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("blur", close);
    };
  }, [menu]);

  const quickCreate = async () => {
    if (readOnly) return;
    const preset = lastUsedPreset();
    const info = presetInfo(preset);
    const base = `未命名${info.name}`;
    const titles = new Set(props.snapshot.docs.map((item) => item.title));
    let title = base;
    let index = 2;
    while (titles.has(title)) {
      title = `${base} ${index}`;
      index += 1;
    }
    try {
      await props.onCreateDoc({
        title,
        kind: info.kind,
        preset,
        templateId: "default",
        colorSchemeId: "default"
      });
    } catch (error) {
      console.error(error);
    }
  };

  useEffect(() => {
    if (props.newFileSignal && props.newFileSignal > 0) {
      if (!readOnly) void quickCreate();
      props.onNewFileConsumed?.();
    }
    // 由外部信号驱动，只响应信号变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.newFileSignal]);

  const docs = useMemo(
    () =>
      (folder?.children ?? [])
        .filter((child): child is DocNode => child.type === "doc")
        .slice()
        .sort((a, b) => b.doc.updatedAt.localeCompare(a.doc.updatedAt)),
    [folder]
  );

  const openMenu = (event: React.MouseEvent, node: TreeNode) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ x: Math.min(event.clientX, window.innerWidth - 200), y: event.clientY, node });
  };

  const toggleExpand = (relPath: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(relPath)) next.delete(relPath);
      else next.add(relPath);
      return next;
    });
  };

  const renderDocRow = (node: DocNode, depth: number) => (
    <li
      key={node.relPath}
      className="tree-item file"
      style={{ paddingLeft: 8 + depth * 16 }}
      onClick={() => onOpenDoc(node.relPath)}
      onContextMenu={(event) => openMenu(event, node)}
    >
      <span className="tree-caret placeholder" />
      <IconFile className="ico" />
      <span className="label">{node.doc.title}</span>
    </li>
  );

  const renderFolderRow = (node: FolderNode, depth: number) => {
    const open = expanded.has(node.relPath);
    return (
      <Fragment key={node.relPath || "__root"}>
        <li
          className={`tree-item ${node.relPath === folderRel ? "on" : ""}`}
          style={{ paddingLeft: 8 + depth * 16 }}
          onClick={() => {
            onSelectFolder(node.relPath);
            if (!open) toggleExpand(node.relPath);
          }}
          onContextMenu={(event) => openMenu(event, node)}
        >
          {node.children.length > 0 ? (
            <IconChevron
              className={`tree-caret ${open ? "open" : ""}`}
              size={12}
              onClick={(event: React.MouseEvent) => {
                event.stopPropagation();
                toggleExpand(node.relPath);
              }}
            />
          ) : (
            <span className="tree-caret placeholder" />
          )}
          <IconFolder className="ico" />
          <span className="label">{depth === 0 ? snapshot.name : node.name}</span>
          <span className="count">{node.children.length}</span>
        </li>
        {open
          ? node.children.map((child) =>
              child.type === "folder" ? renderFolderRow(child, depth + 1) : renderDocRow(child, depth + 1)
            )
          : null}
      </Fragment>
    );
  };

  const renderCard = (node: DocNode) => {
    const doc = node.doc;
    const template = getAppearanceTemplate(doc.templateId);
    return (
      <button
        key={doc.relPath}
        type="button"
        className="card"
        onClick={() => onOpenDoc(doc.relPath)}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenu({ x: event.clientX, y: event.clientY, node });
        }}
      >
        <div className="thumb">
          {thumbs[doc.relPath] ? (
            <img src={thumbs[doc.relPath]} alt="" />
          ) : (
            <DocThumb preset={doc.preset} accent={template.dot} />
          )}
        </div>
        <div className="card-body">
          <div className="card-title">{doc.title}</div>
          <div className="card-meta">
            <span className="kind-tag">{PRESET_LABELS[doc.preset]}</span>
            <span className="time">{formatRelative(doc.updatedAt)}</span>
            <span className="skin-dot" style={{ background: template.dot }} title={template.name} />
          </div>
        </div>
      </button>
    );
  };

  const menuNode = menu?.node;
  const menuIsFolder = menuNode?.type === "folder";

  return (
    <div className="app">
      <header className="topbar">
        <ProjectSwitcher
          name={snapshot.name}
          path={snapshot.root}
          recent={props.recent ?? []}
          onSwitch={(target) => props.onSwitchProject?.(target)}
          onOpenOther={props.onOpenProject}
          onNew={() => props.onNewProject?.()}
        />

        <div className="project-name">
          {folderRel || "全部"}
          {readOnly ? <span className="readonly-chip">只读</span> : null}
        </div>

        <div className="topright">
          <div className="viewswitch">
            <button type="button" className="on" title="网格">
              <IconGrid />
            </button>
            <button type="button" title="列表（后续开放）" disabled>
              <IconList />
            </button>
          </div>
          <button type="button" className="btn" onClick={onToggleTheme}>
            {dark ? <IconSun /> : <IconMoon />}
            {dark ? "浅色" : "深色"}
          </button>
          <div className="split">
            <button
              type="button"
              className="btn primary split-main"
              disabled={readOnly}
              title={readOnly ? "当前项目不可写" : "立即新建空白流程图"}
              onClick={() => void quickCreate()}
            >
              <IconPlus />
              新建文件
            </button>
            <button
              type="button"
              className="btn primary split-caret"
              disabled={readOnly}
              title="从模板新建"
              onClick={() => setNewFileFolder(folderRel)}
            >
              ▾
            </button>
          </div>
        </div>
      </header>

      <div className="workspace">
        <aside className="sidebar" onContextMenu={(event) => {
          event.preventDefault();
          if (root) setMenu({ x: event.clientX, y: event.clientY, node: root });
        }}>
          <div className="side-label">项目</div>
          <ul className="tree">{root ? renderFolderRow(root, 0) : null}</ul>
          <div className="tree-sep" />
          <div className="side-label">提示</div>
          <div className="note" style={{ margin: "0 8px" }}>
            项目就是一个普通文件夹。在 Finder 里整理后回到这里会自动同步。
          </div>
        </aside>

        <main className="content">
          <div className="content-head">
            <div className="crumb">
              <b>{folderRel ? folderRel.split("/").pop() : snapshot.name}</b>
              <span className="sep">/</span>
              <span>{docs.length} 个文件</span>
            </div>
            <div className="meta">按修改时间排序</div>
          </div>

          <div className="grid-wrap">
            {docs.length === 0 ? (
              <div className="empty-state">
                <h3>这里还没有文件</h3>
                <p>新建一张流程图或架构图，内容会以普通 JSON 文件保存在当前文件夹里。</p>
                <button
                  type="button"
                  className="btn primary"
                  disabled={readOnly}
                  onClick={() => void quickCreate()}
                >
                  <IconPlus />
                  新建文件
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={readOnly}
                  onClick={() => setNewFileFolder(folderRel)}
                >
                  从模板新建…
                </button>
              </div>
            ) : (
              <div className="grid">
                {docs.map((doc) => renderCard(doc))}
                <button
                  type="button"
                  className="card new"
                  disabled={readOnly}
                  onClick={() => void quickCreate()}
                >
                  <IconPlus />
                  <span>新建文件</span>
                </button>
              </div>
            )}
          </div>
        </main>
      </div>

      {menu && menuNode ? (
        <div
          className="context-menu"
          style={{ left: menu.x, top: menu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {menuIsFolder ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setNewFileFolder((menuNode as FolderNode).relPath);
                  setMenu(null);
                }}
              >
                <IconPlus />
                新建文件
              </button>
              <button
                type="button"
                onClick={() => {
                  setPrompt({ mode: "folder", dirRel: (menuNode as FolderNode).relPath });
                  setMenu(null);
                }}
              >
                <IconFolder />
                新建文件夹
              </button>
              {menuNode.relPath !== "" ? <div className="menu-sep" /> : null}
            </>
          ) : null}
          {menuNode.relPath !== "" ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setPrompt({ mode: "rename", target: menuNode });
                  setMenu(null);
                }}
              >
                重命名
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  setConfirmTarget(menuNode);
                  setMenu(null);
                }}
              >
                删除
              </button>
              <div className="menu-sep" />
            </>
          ) : null}
          <button
            type="button"
            onClick={() => {
              props.onReveal(menuNode.relPath);
              setMenu(null);
            }}
          >
            在文件管理器中显示
          </button>
        </div>
      ) : null}

      {newFileFolder !== null ? (
        <NewFileDialog
          folderRel={newFileFolder}
          docs={snapshot.docs}
          readOnly={readOnly}
          dark={dark}
          onClose={() => setNewFileFolder(null)}
          onSubmit={async (input) => {
            await props.onCreateDoc(input);
            setNewFileFolder(null);
          }}
        />
      ) : null}

      {prompt ? (
        <PromptDialog
          title={prompt.mode === "folder" ? "新建文件夹" : "重命名"}
          label={prompt.mode === "folder" ? "文件夹名称" : "新名称"}
          initial={prompt.mode === "rename" && prompt.target ? prompt.target.name : ""}
          confirmText={prompt.mode === "folder" ? "创建" : "重命名"}
          onCancel={() => setPrompt(null)}
          onSubmit={async (value) => {
            if (prompt.mode === "folder") {
              await props.onCreateFolder(prompt.dirRel ?? folderRel, value);
            } else if (prompt.target) {
              await props.onRename(prompt.target.relPath, value);
            }
            setPrompt(null);
          }}
        />
      ) : null}

      {confirmTarget ? (
        <ConfirmDialog
          title="删除"
          message={`确定删除「${confirmTarget.name}」吗？${
            confirmTarget.type === "folder" ? "文件夹内的所有内容都会一起移入回收站。" : "文件会移入回收站。"
          }`}
          onCancel={() => setConfirmTarget(null)}
          onConfirm={async () => {
            await props.onDelete(confirmTarget.relPath);
            setConfirmTarget(null);
          }}
        />
      ) : null}
    </div>
  );
}
