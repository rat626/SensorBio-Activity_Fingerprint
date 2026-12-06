"use client";

import { useEffect, useState, type ReactNode } from "react";

interface Props {
  /** Lets a link such as /me#clock open this section. */
  id?: string;
  title: string;
  /** One line saying what is inside, shown while it is closed and open. */
  hint?: ReactNode;
  children: ReactNode;
}

/**
 * A section of detail that starts closed, so the page leads with what matters. What is
 * inside is only drawn once it is opened: the charts measure themselves when they appear.
 */
export default function Fold({ id, title, hint, children }: Props) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (id && window.location.hash === `#${id}`) setOpen(true);
  }, [id]);
  return (
    <details className="fold" id={id} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="fold-text">
          <span className="fold-title">{title}</span>
          {hint && <span className="fold-hint">{hint}</span>}
        </span>
        <span className="fold-cue" aria-hidden="true">
          {open ? "Hide" : "Show"}
        </span>
      </summary>
      {open && <div className="fold-body">{children}</div>}
    </details>
  );
}
