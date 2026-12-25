import { useEffect } from "react";
import {
  contentTemplatesForPreset,
  PRESET_LABELS,
  type ContentTemplate,
  type Preset
} from "@drawit/core";
import { flowThumb } from "../project/DocThumb";
import { IconClose } from "../icons";

interface TemplateImportDialogProps {
  preset: Preset;
  onClose: () => void;
  onApply: (template: ContentTemplate) => void;
}

export function TemplateImportDialog({
  preset,
  onClose,
  onApply
}: TemplateImportDialogProps): JSX.Element {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const templates = contentTemplatesForPreset(preset);

  return (
    <div className="overlay" onClick={onClose}>
      <div
        className="modal template-import"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <h2>从模板引入</h2>
          <button type="button" className="close" onClick={onClose} aria-label="关闭">
            <IconClose />
          </button>
        </div>
        <div className="note">
          模板会作为新内容合并进当前文件，已有节点不受影响；引入后可用 Cmd/Ctrl+Z 撤销。
        </div>
        <div className="starter-grid">
          {templates.map((template) => (
            <button
              key={template.id}
              type="button"
              className="starter"
              onClick={() => onApply(template)}
            >
              {flowThumb(
                template.preset === "architecture"
                  ? "architecture"
                  : template.preset === "deploy"
                    ? "deploy"
                    : "flowchart"
              )}
              {template.name}
              <span className="starter-meta">{PRESET_LABELS[template.preset]}</span>
            </button>
          ))}
        </div>
        {templates.length === 0 ? (
          <div className="note">当前图类型暂无可用模板。</div>
        ) : null}
        <div className="modal-foot">
          <span className="hint">内容模板只用于生成起步结构，引入后与模板完全解耦。</span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
        </div>
      </div>
    </div>
  );
}
