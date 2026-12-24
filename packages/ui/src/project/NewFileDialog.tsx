import { useEffect, useMemo, useState } from "react";
import {
  APPEARANCE_TEMPLATES,
  contentTemplatesForPreset,
  defaultTitle,
  sanitizeTitle,
  type DocMeta,
  type Kind,
  type Preset
} from "@drawit/core";
import { DocThumb, TemplatePreview, flowThumb } from "./DocThumb";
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
  { preset: "er", kind: "datamodel", name: "ER 图", desc: "实体与关系基数（后续开放）", enabled: false },
  { preset: "database", kind: "datamodel", name: "数据库图", desc: "表结构与索引（后续开放）", enabled: false },
  { preset: "mindmap", kind: "tree", name: "思维导图", desc: "发散与层级梳理（后续开放）", enabled: false }
];

function dirOf(relPath: string): string {
  const index = relPath.lastIndexOf("/");
  return index === -1 ? "" : relPath.slice(0, index);
}

interface NewFileDialogProps {
  folderRel: string;
  docs: DocMeta[];
  readOnly: boolean;
  dark: boolean;
  onClose: () => void;
  onSubmit: (input: NewDocInput) => Promise<void>;
}

export function NewFileDialog({
  folderRel,
  docs,
  readOnly,
  dark,
  onClose,
  onSubmit
}: NewFileDialogProps): JSX.Element {
  const [preset, setPreset] = useState<Preset>("flowchart");
  const [starterId, setStarterId] = useState<string>("blank");
  const [templateId, setTemplateId] = useState<string>("default");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const starters = useMemo(() => contentTemplatesForPreset(preset), [preset]);
  const count = useMemo(
    () => docs.filter((doc) => doc.preset === preset && dirOf(doc.relPath) === folderRel).length,
    [docs, folderRel, preset]
  );

  useEffect(() => {
    setTitle(defaultTitle(preset, count + 1));
    setStarterId("blank");
  }, [preset, count]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async () => {
    if (busy || readOnly) return;
    const option = KIND_OPTIONS.find((item) => item.preset === preset);
    if (!option) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        title: sanitizeTitle(title),
        kind: option.kind,
        preset,
        templateId,
        contentTemplateId: starterId === "blank" ? undefined : starterId
      });
    } catch (caught) {
      setError((caught as Error).message);
      setBusy(false);
    }
  };

  const [step, setStep] = useState(0);
  const steps = ["类型", "结构", "外观", "文件名"];

  return (
    <div className="overlay">
      <div className="modal wizard" role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>新建文件</h2>
          <button type="button" className="close" onClick={onClose} aria-label="关闭">
            <IconClose />
          </button>
        </div>

        <div className="wizard-steps">
          {steps.map((label, index) => (
            <button
              key={label}
              type="button"
              className={`wizard-step ${index === step ? "on" : ""} ${index < step ? "done" : ""}`}
              onClick={() => setStep(index)}
            >
              <span className="wizard-num">{index + 1}</span>
              {label}
            </button>
          ))}
        </div>

        <div className="wizard-body">
          {step === 0 ? (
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
          ) : null}

          {step === 1 ? (
            <div className="starter-grid">
              <button
                type="button"
                className={`starter ${starterId === "blank" ? "on" : ""}`}
                onClick={() => setStarterId("blank")}
              >
                <svg viewBox="0 0 60 32">
                  <rect x="6" y="6" width="48" height="20" rx="3" fill="none" stroke="currentColor" strokeWidth="1.2" strokeDasharray="3 3" opacity=".6" />
                </svg>
                空白画布
              </button>
              {starters.map((starter) => (
                <button
                  key={starter.id}
                  type="button"
                  className={`starter ${starterId === starter.id ? "on" : ""}`}
                  onClick={() => setStarterId(starter.id)}
                >
                  {flowThumb(
                    starter.id === "starter-layers"
                      ? "architecture"
                      : starter.id === "starter-deploy"
                        ? "deploy"
                        : "flowchart"
                  )}
                  {starter.name}
                </button>
              ))}
            </div>
          ) : null}

          {step === 2 ? (
            <div className="skin-grid">
              {APPEARANCE_TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  className={`tpl ${template.id === templateId ? "on" : ""}`}
                  onClick={() => setTemplateId(template.id)}
                >
                  <div className="tpl-preview">
                    <TemplatePreview templateId={template.id} dark={dark} />
                  </div>
                  <div className="tpl-name">{template.name}</div>
                  <div className="tpl-desc">{template.desc}</div>
                </button>
              ))}
            </div>
          ) : null}

          {step === 3 ? (
            <>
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
              <div className="wizard-summary">
                {KIND_OPTIONS.find((item) => item.preset === preset)?.name} ·{" "}
                {starterId === "blank"
                  ? "空白画布"
                  : starters.find((item) => item.id === starterId)?.name} ·{" "}
                {APPEARANCE_TEMPLATES.find((item) => item.id === templateId)?.name}
              </div>
            </>
          ) : null}
        </div>

        {error ? (
          <div className="error-banner" style={{ margin: "0 0 10px" }}>
            {error}
          </div>
        ) : null}

        <div className="modal-foot">
          <span className="hint">
            {readOnly ? "当前项目不可写，无法新建文件" : "创建后可在编辑器里随时换模板，不影响已有内容"}
          </span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          {step > 0 ? (
            <button type="button" className="btn" onClick={() => setStep(step - 1)}>
              上一步
            </button>
          ) : null}
          {step < steps.length - 1 ? (
            <button type="button" className="btn primary" onClick={() => setStep(step + 1)}>
              下一步
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={busy || readOnly || !title.trim()}
              onClick={() => void submit()}
            >
              创建并打开
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
