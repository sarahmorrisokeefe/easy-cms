import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { authorizeUrl, verifiedOAuthQuery } from "../../oauth-flow";
import type { FormState } from "../actions";
import type { Internal } from "../index";
import { brandStyle } from "./admin";
import { ActionForm, LoginForm } from "./client";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;
type SearchParams = Record<string, string | string[] | undefined>;

export type ScreenProps = {
  searchParams: Promise<SearchParams>;
  /** Your site's "use server" wrapper around cms.handleAction. */
  action: Action;
};

/** The centered card that sign-in, confirm, and consent share. */
function Shell({ cms, children, back = true }: { cms: Internal; children: React.ReactNode; back?: boolean }) {
  return (
    <div className="ecms ecms-screen" style={brandStyle(cms)}>
      <div className="ecms-screen-inner">
        <Link href="/" className="ecms-brand ecms-brand-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {cms.brand.logo && <img src={cms.brand.logo} alt="" />}
          <span>{cms.config.name}</span>
        </Link>
        <div className="ecms-card ecms-screen-card">{children}</div>
        {back && (
          <Link href="/" className="ecms-back">
            ← Back to the site
          </Link>
        )}
      </div>
    </div>
  );
}

/* ---------- /login ---------- */

export function LoginScreen({ cms, searchParams, action }: ScreenProps & { cms: Internal }) {
  return (
    <Shell cms={cms}>
      <Suspense fallback={<div style={{ height: 260 }} />}>
        <LoginBody cms={cms} searchParams={searchParams} action={action} />
      </Suspense>
    </Shell>
  );
}

async function LoginBody({ cms, searchParams, action }: ScreenProps & { cms: Internal }) {
  const params = await searchParams;
  // An AI assistant is connecting: after sign-in, pick the request back up.
  const oauth = await verifiedOAuthQuery(cms.auth, params);
  return <LoginForm action={action} next={oauth ? authorizeUrl(oauth) : undefined} linkError={typeof params.error === "string"} note={cms.config.signInNote} siteName={cms.config.name} />;
}

/* ---------- /login/confirm ---------- */

/*
 * The sign-in email links here, not straight to the one-time verify URL.
 * School and work mail scanners open every link in an email to check it, which
 * used up the link before the person clicked it. Scanners load pages but
 * don't submit forms, so the token is only spent when a person presses the button.
 */
const PASS_THROUGH = ["token", "callbackURL", "errorCallbackURL"] as const;

export function ConfirmScreen({ cms, searchParams }: ScreenProps & { cms: Internal }) {
  return (
    <Shell cms={cms} back={false}>
      <Suspense fallback={<div style={{ height: 200 }} />}>
        <ConfirmBody cms={cms} searchParams={searchParams} />
      </Suspense>
    </Shell>
  );
}

async function ConfirmBody({ cms, searchParams }: { cms: Internal; searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const value = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");
  // Only same-site paths, never somewhere else.
  const local = (v: string) => (v.startsWith("/") && !v.startsWith("//") ? v : "");
  const fields = {
    token: value("token"),
    callbackURL: local(value("callbackURL")) || "/admin",
    errorCallbackURL: local(value("errorCallbackURL")) || "/login?error=link",
  };
  const connecting = fields.callbackURL.startsWith("/api/auth/oauth2/authorize");

  if (!fields.token) {
    return (
      <>
        <h1>Link not complete</h1>
        <p className="ecms-muted">This sign-in link is missing a piece. Ask for a new one.</p>
        <Link href="/login" className="ecms-btn ecms-btn-accent ecms-block">
          Get a new link
        </Link>
      </>
    );
  }

  return (
    <form method="get" action="/api/auth/magic-link/verify" className="ecms-form">
      {PASS_THROUGH.map((k) => (
        <input key={k} type="hidden" name={k} value={fields[k]} />
      ))}
      <h1>{connecting ? "Finish connecting" : "Finish signing in"}</h1>
      <p className="ecms-muted">
        {connecting ? "Press the button to sign in. You'll then choose whether to let your AI assistant work on the site." : `Press the button to sign in to the ${cms.config.name} dashboard.`}
      </p>
      <button type="submit" className="ecms-btn ecms-btn-accent ecms-block">
        Sign in
      </button>
      <p className="ecms-muted ecms-small">This extra step keeps email scanners from using up your link.</p>
    </form>
  );
}

/* ---------- /consent ---------- */

const host = (u?: string | null) => {
  try {
    return u ? new URL(u).host : null;
  } catch {
    return null;
  }
};

export function ConsentScreen({ cms, searchParams, action }: ScreenProps & { cms: Internal }) {
  return (
    <Shell cms={cms} back={false}>
      <Suspense fallback={<div style={{ height: 260 }} />}>
        <ConsentBody cms={cms} searchParams={searchParams} action={action} />
      </Suspense>
    </Shell>
  );
}

async function ConsentBody({ cms, searchParams, action }: ScreenProps & { cms: Internal }) {
  const signed = await verifiedOAuthQuery(cms.auth, await searchParams);
  if (!signed) {
    return (
      <>
        <h1>That link expired</h1>
        <p className="ecms-muted">Go back to your AI assistant and start connecting again.</p>
      </>
    );
  }

  const admin = await cms.getAdmin();
  if (!admin) redirect("/login");

  const clientId = signed.get("client_id") ?? "";
  const client = await cms.auth.api.getOAuthClientPublic({ query: { client_id: clientId }, headers: await headers() }).catch(() => null);
  // Names come from the assistant itself, so also show where it sends you back to.
  const name = client?.client_name || host(clientId) || "An AI assistant";
  const returnsTo = host(signed.get("redirect_uri"));
  const sections = Object.values(cms.config.content)
    .map((c) => c.label.toLowerCase())
    .join(", ");

  return (
    <ActionForm
      action={action}
      op="consent"
      hidden={{ oauth_query: signed.toString() }}
      submitName="accept"
      submitValue="yes"
      submitLabel="Allow"
      pendingLabel="One moment…"
      buttonClass="ecms-btn ecms-btn-accent"
      extraButtons={
        <button type="submit" name="accept" value="no" className="ecms-btn ecms-btn-outline">
          Don&apos;t allow
        </button>
      }
    >
      <h1>Connect {name}?</h1>
      <p>
        {name} wants to edit the {cms.config.name} website as <b>{admin.name}</b>.
      </p>
      <ul className="ecms-bullets">
        <li>Read and change: {sections}</li>
        <li>Every change shows up under Recent changes on your dashboard, marked as made with AI</li>
        <li>It can&apos;t add or remove people who sign in, or upload photos</li>
      </ul>
      {returnsTo && (
        <p className="ecms-muted ecms-small">
          {isLoopback(returnsTo)
            ? "After you choose, you'll go back to the app on this computer."
            : <>After you choose, you&apos;ll go back to {returnsTo}.</>}
        </p>
      )}
      <p className="ecms-muted ecms-small">You can disconnect it any time under AI assistant in the dashboard.</p>
    </ActionForm>
  );
}

/** Desktop apps finish signing in through a page on the same computer, like 127.0.0.1:53682. */
function isLoopback(host: string) {
  const name = host.replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  return name === "localhost" || name === "::1" || /^127\./.test(name);
}
