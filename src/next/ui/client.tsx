"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { FormState } from "../actions";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

/** A form that posts to the CMS action and shows the result next to the button. */
export function ActionForm({
  action,
  op,
  hidden = {},
  submitLabel = "Save",
  pendingLabel = "Saving…",
  buttonClass = "ecms-btn ecms-btn-dark",
  confirm: confirmText,
  children,
  className = "ecms-form",
  extraButtons,
  submitName,
  submitValue,
}: {
  action: Action;
  op: string;
  hidden?: Record<string, string | number | undefined>;
  submitLabel?: React.ReactNode;
  pendingLabel?: string;
  buttonClass?: string;
  /** Ask before submitting, like "Delete this event? This can't be undone." */
  confirm?: string;
  children?: React.ReactNode;
  className?: string;
  extraButtons?: React.ReactNode;
  /** Name and value the main button sends, for forms with more than one button. */
  submitName?: string;
  submitValue?: string;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});
  const formRef = useRef<HTMLFormElement>(null);
  // After a successful save, show the saved values (and clear "add" forms).
  // After an error, keep what the person typed so they can fix it.
  useEffect(() => {
    if (state.message && !state.error) formRef.current?.reset();
  }, [state]);
  return (
    <form
      ref={formRef}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (confirmText && !window.confirm(confirmText)) return;
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
        const form = new FormData(e.currentTarget, submitter);
        startTransition(() => formAction(form));
      }}
    >
      <input type="hidden" name="_op" value={op} />
      {Object.entries(hidden).map(([k, v]) => (v === undefined ? null : <input key={k} type="hidden" name={k} value={v} />))}
      {children}
      <div className="ecms-actions">
        <button type="submit" disabled={pending} className={buttonClass} name={submitName} value={submitValue}>
          {pending ? pendingLabel : submitLabel}
        </button>
        {extraButtons}
        <span role="status" className={state.error ? "ecms-error" : "ecms-success"}>
          {state.error ?? state.message}
        </span>
      </div>
    </form>
  );
}

/** A small "Delete" link that asks first. */
export function DeleteForm({ action, op = "delete", hidden, label, children = "Delete" }: { action: Action; op?: string; hidden: Record<string, string | number>; label: string; children?: React.ReactNode }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});
  return (
    <form
      action={formAction}
      className="ecms-inline"
      onSubmit={(e) => {
        if (!window.confirm(`${label} This can't be undone.`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="_op" value={op} />
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button type="submit" disabled={pending} className="ecms-link-danger">
        {children}
      </button>
      {state.error && <span className="ecms-error"> {state.error}</span>}
    </form>
  );
}

const MAX = 1600;

/** Shrinks a phone photo to at most 1600px and re-encodes it as JPEG. */
async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  if (!blob) return file;
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
}

export function PhotoInput({ name, current, label }: { name: string; current?: string | null; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(current ?? null);
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState(false);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const small = await shrink(file);
      const dt = new DataTransfer();
      dt.items.add(small);
      e.target.files = dt.files;
      setPreview(URL.createObjectURL(small));
      setRemoved(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ecms-photo">
      <div className="ecms-photo-preview">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {preview && !removed ? <img src={preview} alt="" /> : "No photo"}
      </div>
      <div className="ecms-photo-controls">
        <span className="ecms-label-text">{label}</span>
        <input ref={input} type="file" name={name} accept="image/jpeg,image/png,image/webp" onChange={onPick} />
        {busy && <span className="ecms-muted">Getting the photo ready…</span>}
        {current && (
          <label className="ecms-check ecms-muted">
            <input type="checkbox" name={`${name}__remove`} checked={removed} onChange={(e) => setRemoved(e.target.checked)} /> Remove photo
          </label>
        )}
      </div>
    </div>
  );
}

export type NavLink = { href: string; label: string };

export function AdminNav({ links }: { links: NavLink[] }) {
  return <AdminNavLinks links={links} pathname={usePathname()} />;
}

/** Also the loading fallback, with no link marked as current. */
export function AdminNavLinks({ links, pathname }: { links: NavLink[]; pathname: string }) {
  return (
    <nav aria-label="Admin" className="ecms-nav">
      {links.map((l) => {
        const active = l.href === "/admin" ? pathname === "/admin" : pathname.startsWith(l.href);
        return (
          <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined}>
            {l.label}
          </Link>
        );
      })}
      <Link href="/">View site ↗</Link>
    </nav>
  );
}

export function LoginForm({ action, next, linkError, note, siteName }: { action: Action; next?: string; linkError?: boolean; note?: string; siteName: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});

  if (state.sentTo) {
    return (
      <div role="status">
        <h1>Check your email</h1>
        <p>
          If <b>{state.sentTo}</b> is on the admin list, a sign-in link is on its way. It works for 15 minutes.
        </p>
        {next && <p>Open the link in this same browser to finish connecting your AI assistant.</p>}
        <p className="ecms-muted ecms-small">Didn&apos;t get it? Check spam, or ask whoever runs the site to confirm your email is on the list.</p>
      </div>
    );
  }

  return (
    <form action={formAction} className="ecms-form">
      <input type="hidden" name="_op" value="login" />
      {next && <input type="hidden" name="next" value={next} />}
      <h1>Sign in to {siteName}</h1>
      <p className="ecms-muted">
        {next ? "Sign in to connect your AI assistant to the site. " : ""}We&apos;ll email you a link. No password to remember.
      </p>
      {linkError && (
        <p role="alert" className="ecms-error">
          That link expired or was already used. Ask for a new one.
        </p>
      )}
      <label className="ecms-field">
        <span className="ecms-label-text">Email address</span>
        <input name="email" type="email" required autoComplete="email" className="ecms-input" />
      </label>
      <button type="submit" disabled={pending} className="ecms-btn ecms-btn-accent">
        {pending ? "Sending…" : "Email me a sign-in link"}
      </button>
      {state.error && (
        <p role="alert" className="ecms-error">
          {state.error}
        </p>
      )}
      {note && <p className="ecms-muted ecms-small">{note}</p>}
    </form>
  );
}
