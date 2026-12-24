import { useEffect, useMemo, useState } from "react";
import {
  defaultTitle,
  sanitizeTitle,
  type DocMeta,
  type Kind,
  type Preset
} from "@drawit/core";
import { DocThumb } from "./DocThumb";
import { IconClose } from "../icons";

export interface NewDocInput {
  title: string;
  kind: Kind;
  preset: Preset;
  templateId: string;
  colorSchemeId?: string;
  contentTemplateId?: string;
}

interface KindOption {
  preset: Preset;
  kind: Kind;
  name: string;
  desc: string;
  enabled: boolean;
}

const KIND_OPTIONS: KindOption[] = [
  { preset: "flowchart", kind: "generic", name: "流程图", desc: "步骤、分支与审批", enabled: true },
  { preset: "architecture", kind: "generic", name: "架构图", desc: "模块与依赖关系", enabled: true },
  { preset: "deploy", kind: "generic", name: "部署图", desc: "节点与环境拓扑", enabled: true },
  { preset: "er", kind: "datamodel", name: "ER 图", desc: "实体、字段与关系基数", enabled: true },
  { preset: "database", kind: "datamodel", name: "数据库图", desc: "表结构、索引与表选项", enabled: true },
  { preset: "mindmap", kind: "tree", name: "思维导图", desc: "发散与层级梳理（后续开放）", enabled: false }
];

const LAST_PRESET_KEY = "drawit-last-preset";

/** 新建对话框与「新建文件」主按钮共用上次选择的类型 */
export function lastUsedPreset(): Preset {
  const saved = window.sessionStorage.getItem(LAST_PRESET_KEY);
  const option = KIND_OPTIONS.find((item) => item.preset === saved && item.enabled);
  return option?.preset ?? "flowchart";
}

function initialPreset(preferred?: Preset): Preset {
  const option = KIND_OPTIONS.find((item) => item.preset === preferred && item.enabled);
  return option?.preset ?? lastUsedPreset();
}

function dirOf(relPath: string): string {
  const index = relPath.lastIndexOf("/");
  return index === -1 ? "" : relPath.slice(0, index);
}

interface NewFileDialogProps {
  folderRel: string;
  docs: DocMeta[];
  readOnly: boolean;
  initialPreset?: Preset;
  onClose: () => void;
  onSubmit: (input: NewDocInput) => Promise<void>;
}

export function NewFileDialog({
  folderRel,
  docs,
  readOnly,
  initialPreset: preferredPreset,
  onClose,
  onSubmit
}: NewFileDialogProps): JSX.Element {
  const [preset, setPreset] = useState<Preset>(() => initialPreset(preferredPreset));
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.sessionStorage.setItem(LAST_PRESET_KEY, preset);
  }, [preset]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const count = useMemo(
    () => docs.filter((doc) => doc.preset === preset && dirOf(doc.relPath) === folderRel).length,
    [docs, folderRel, preset]
  );

  useEffect(() => {
    setTitle(defaultTitle(preset, count + 1));
  }, [preset, count]);

  const submit = async () => {
    if (busy || readOnly || !title.trim()) return;
    const option = KIND_OPTIONS.find((item) => item.preset === preset);
    if (!option) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        title: sanitizeTitle(title),
        kind: option.kind,
        preset,
        templateId: "default",
        colorSchemeId: "default"
      });
    } catch (caught) {
      setError((caught as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal wizard" role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>新建文件</h2>
          <button type="button" className="close" onClick={onClose} aria-label="关闭">
            <IconClose />
          </button>
        </div>

        <div className="wizard-body">
          <div className="kind-grid">
            {KIND_OPTIONS.map((option) => (
              <button
                key={option.preset}
                type="button"
                className={`kind ${option.preset === preset ? "on" : ""}`}
                disabled={!option.enabled}
                title={option.enabled ? option.desc : "后续开放"}
                onClick={() => setPreset(option.preset)}
              >
                <DocThumb preset={option.preset} accent="var(--brand)" />
                <span className="kind-name">{option.name}</span>
                <span className="kind-desc">{option.desc}</span>
              </button>
            ))}
          </div>
          <div className="step-label">文件名</div>
          <div className="field-row">
            <input
              className="name-input"
              value={title}
              autoFocus
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void submit();
              }}
            />
            <span className="ext">.draw.json</span>
          </div>
        </div>

        {error ? (
          <div className="error-banner" style={{ margin: "0 0 10px" }}>
            {error}
          </div>
        ) : null}

        <div className="modal-foot">
          <span className="hint">
            {readOnly
              ? "当前项目不可写，无法新建文件"
              : "创建后可在编辑器顶栏通过「从模板引入」添加起步内容"}
          </span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || readOnly || !title.trim()}
            onClick={() => void submit()}
          >
            创建并打开
          </button>
        </div>
      </div>
    </div>
  );
}
