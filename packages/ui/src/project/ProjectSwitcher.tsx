import { useEffect, useRef, useState } from "react";
import type { RecentProject } from "@drawit/core";
import { IconChevron, IconFolder, IconPlus } from "../icons";

export interface ProjectSwitcherProps {
  name: string;
  path?: string;
  recent: RecentProject[];
  onSwitch: (path: string) => void;
  onOpenOther: () => void;
  onNew: () => void;
}

/**
 * 左上角项目切换入口，交互参考 IDEA 的项目下拉：
 * 点击项目名展开最近项目、打开其他项目、新建项目。
 */
export function ProjectSwitcher(props: ProjectSwitcherProps): JSX.Element {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const initial = (props.name || "D").slice(0, 1).toUpperCase();
  const others = props.recent.filter((item) => item.path !== props.path);

  return (
    <div className="pswitch" ref={rootRef}>
      <button
        type="button"
        className={`pswitch-trigger ${open ? "open" : ""}`}
        title={props.path ?? props.name}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="pswitch-mark">{initial}</span>
        <span className="pswitch-name">{props.name}</span>
        <IconChevron size={12} className="pswitch-caret" />
      </button>

      {open ? (
        <div className="pswitch-menu">
          <div className="pswitch-current">
            <span className="pswitch-label">当前项目</span>
            <span className="pswitch-path">{props.path ?? props.name}</span>
          </div>

          <div className="pswitch-label pswitch-group">最近项目</div>
          {others.length === 0 ? (
            <div className="pswitch-empty">没有其他最近项目</div>
          ) : (
            <ul className="pswitch-list">
              {others.map((item) => (
                <li key={item.path}>
                  <button
                    type="button"
                    title={item.path}
                    onClick={() => {
                      setOpen(false);
                      props.onSwitch(item.path);
                    }}
                  >
                    <IconFolder size={14} />
                    <span className="pswitch-item-name">{item.name}</span>
                    <span className="pswitch-item-path">{item.path}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="pswitch-sep" />
          <button
            type="button"
            className="pswitch-action"
            onClick={() => {
              setOpen(false);
              props.onOpenOther();
            }}
          >
            <IconFolder size={14} />
            打开其他项目…
          </button>
          <button
            type="button"
            className="pswitch-action"
            onClick={() => {
              setOpen(false);
              props.onNew();
            }}
          >
            <IconPlus size={14} />
            新建项目…
          </button>
        </div>
      ) : null}
    </div>
  );
}
