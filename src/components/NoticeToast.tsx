import { useEffect } from "react";
import { useStore } from "../store";

/** A short message in the corner with optional buttons; goes away on its own. */
export function NoticeToast() {
  const notice = useStore((s) => s.notice);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => {
      if (useStore.getState().notice === notice) useStore.getState().setNotice(null);
    }, 12000);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  const dismiss = () => useStore.getState().setNotice(null);
  return (
    <div className="notice-toast" role="status">
      <div className="notice-text">
        <span>{notice.text}</span>
        {notice.detail && <span className="notice-detail">{notice.detail}</span>}
      </div>
      {notice.actions?.map((a) => (
        <button
          key={a.label}
          className="notice-btn"
          onClick={() => {
            a.run();
            dismiss();
          }}
        >
          {a.label}
        </button>
      ))}
      <button className="notice-close" aria-label="Dismiss" onClick={dismiss}>
        ×
      </button>
    </div>
  );
}
