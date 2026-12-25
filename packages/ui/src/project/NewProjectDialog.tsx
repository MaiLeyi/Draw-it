import { useEffect, useState } from "react";

export interface NewProjectDialogProps {
  defaultParent: string;
  onPickParent: () => Promise<string | null>;
  onCreate: (name: string, parent: string) => Promise<void>;
  onClose: () => void;
}

const INVALID = /[\\/:*?"<>|]/;

export function NewProjectDialog(props: NewProjectDialogProps): JSX.Element {
  const [name, setName] = useState("");
  const [parent, setParent] = useState(props.defaultParent);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    if (INVALID.test(trimmed)) {
      setError("名称不能包含 \\ / : * ? \" < > | 等字符");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await props.onCreate(trimmed, parent);
    } catch (caught) {
      setError((caught as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal narrow" role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>新建项目</h2>
          <button type="button" className="close" onClick={props.onClose} aria-label="关闭">
            ×
          </button>
        </div>

        <div className="field-label">项目名称</div>
        <input
          className="name-input"
          autoFocus
          value={name}
          placeholder="例如：产品流程图"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void submit();
          }}
        />

        <div className="field-label" style={{ marginTop: 14 }}>
          存放位置
        </div>
        <div className="folder-row">
          <span className="folder-path" title={parent}>
            {parent || "文稿（默认）"}
          </span>
          <button
            type="button"
            className="btn small"
            onClick={async () => {
              const picked = await props.onPickParent();
              if (picked) setParent(picked);
            }}
          >
            选择…
          </button>
        </div>

        {error ? (
          <div className="error-banner" style={{ marginTop: 12 }}>
            {error}
          </div>
        ) : (
          <p className="note">会创建一个同名文件夹作为项目目录，之后可以随时在 Finder 里搬运。</p>
        )}

        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" onClick={props.onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || !name.trim()}
            onClick={() => void submit()}
          >
            创建
          </button>
        </div>
      </div>
    </div>
  );
}
