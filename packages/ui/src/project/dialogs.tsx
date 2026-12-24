import { useEffect, useRef, useState } from "react";
import { IconClose } from "../icons";

interface PromptDialogProps {
  title: string;
  label: string;
  initial?: string;
  confirmText?: string;
  onCancel: () => void;
  onSubmit: (value: string) => Promise<void>;
}

export function PromptDialog({
  title,
  label,
  initial = "",
  confirmText = "确定",
  onCancel,
  onSubmit
}: PromptDialogProps): JSX.Element {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, []);

  const submit = async () => {
    if (!value.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(value.trim());
    } catch (caught) {
      setError((caught as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onPointerDown={(event) => event.target === event.currentTarget && onCancel()}>
      <div className="modal narrow" role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="close" onClick={onCancel} aria-label="关闭">
            <IconClose />
          </button>
        </div>
        <div className="field" style={{ marginTop: 16 }}>
          <div className="f-label">{label}</div>
          <input
            ref={inputRef}
            className="name-input"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void submit();
              if (event.key === "Escape") onCancel();
            }}
          />
        </div>
        {error ? <div className="error-banner" style={{ margin: 0 }}>{error}</div> : null}
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" onClick={onCancel}>
            取消
          </button>
          <button type="button" className="btn primary" disabled={busy || !value.trim()} onClick={() => void submit()}>
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmText?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export function ConfirmDialog({
  title,
  message,
  confirmText = "删除",
  danger = true,
  onCancel,
  onConfirm
}: ConfirmDialogProps): JSX.Element {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } catch (caught) {
      setError((caught as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal narrow" role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{title}</h2>
        </div>
        <p className="note">{message}</p>
        {error ? <div className="error-banner" style={{ margin: "12px 0 0" }}>{error}</div> : null}
        <div className="modal-foot">
          <span className="spacer" />
          <button type="button" className="btn" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="btn primary"
            style={danger ? { background: "#e5484d", color: "#fff" } : undefined}
            disabled={busy}
            onClick={() => void confirm()}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
