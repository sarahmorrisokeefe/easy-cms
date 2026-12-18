import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { asc, desc, eq } from "drizzle-orm";
import type { CollectionConfig, SingletonConfig } from "../../config";
import { rolesOf } from "../../config";
import { toFormValue, type AnyField, type Fields } from "../../fields";
import { ago } from "../../dates";
import { schema as s } from "../../db/client";
import type { Item } from "../../content";
import type { FormState } from "../actions";
import type { Internal } from "../index";
import { ActionForm, AdminNav, AdminNavLinks, DeleteForm, PhotoInput } from "./client";

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

export type AdminPageProps = {
  params: Promise<{ path?: string[] }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
  /** Your site's "use server" wrapper around cms.handleAction. */
  action: Action;
};

export function brandStyle(cms: Internal) {
  return { "--ecms-accent": cms.brand.accent, "--ecms-accent-text": cms.brand.accentText, "--ecms-dark": cms.brand.dark } as React.CSSProperties;
}

export function AdminRoot({ cms, params, action }: AdminPageProps & { cms: Internal }) {
  const { config } = cms;
  const links = [
    { href: "/admin", label: "Dashboard" },
    ...Object.entries(config.content).map(([key, c]) => ({ href: `/admin/${key}`, label: c.label })),
    ...(config.ai?.enabled === false ? [] : [{ href: "/admin/ai", label: "AI assistant" }]),
    { href: "/admin/settings", label: "People" },
  ];
  return (
    <div className="ecms ecms-admin" style={brandStyle(cms)}>
      <aside className="ecms-sidebar">
        <Link href="/admin" className="ecms-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {cms.brand.logo && <img src={cms.brand.logo} alt="" />}
          <span>
            {config.name}
            <small>Admin</small>
          </span>
        </Link>
        <Suspense fallback={<AdminNavLinks links={links} pathname="" />}>
          <AdminNav links={links} />
        </Suspense>
        <div className="ecms-user">
          <Suspense>
            <UserChip cms={cms} action={action} />
          </Suspense>
        </div>
      </aside>
      <main className="ecms-main">
        <Suspense fallback={<p className="ecms-muted">Loading…</p>}>
          <Route cms={cms} params={params} action={action} />
        </Suspense>
      </main>
    </div>
  );
}

async function UserChip({ cms, action }: { cms: Internal; action: Action }) {
  const admin = await cms.getAdmin();
  if (!admin) return null;
  return (
    <div>
      <div className="ecms-signed-in">
        Signed in as <b>{admin.name}</b>
      </div>
      <ActionForm action={action} op="logout" submitLabel="Sign out" pendingLabel="Signing out…" buttonClass="ecms-link-light" className="" />
    </div>
  );
}

async function Route({ cms, params, action }: { cms: Internal; params: AdminPageProps["params"]; action: Action }) {
  const admin = await cms.requireAdmin();
  const path = (await params).path ?? [];
  if (path.length === 0) return <Dashboard cms={cms} />;
  if (path.length > 1) notFound();
  const [key] = path;
  if (key === "settings") return <People cms={cms} action={action} />;
  if (key === "ai" && cms.config.ai?.enabled !== false) return <AiPage cms={cms} action={action} />;
  const c = cms.config.content[key];
  if (!c) notFound();
  const canEdit = cms.content.canEdit(admin.role, key);
  if (c.kind === "singleton") return <SingletonPage cms={cms} name={key} c={c} action={action} canEdit={canEdit} />;
  return <CollectionPage cms={cms} name={key} c={c} action={action} canEdit={canEdit} />;
}

/* ---------- Shared bits ---------- */

export function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="ecms-card ecms-panel">
      <div className="ecms-panel-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Header({ title, intro }: { title: string; intro?: string }) {
  return (
    <div className="ecms-header">
      <h1>{title}</h1>
      {intro && <p className="ecms-muted">{intro}</p>}
    </div>
  );
}

function ReadOnlyNote({ cms, c }: { cms: Internal; c: { editableBy?: string[] } }) {
  const roles = rolesOf(cms.config);
  const who = c.editableBy?.map((r) => roles[r]?.label ?? r).join(" or ");
  return <p className="ecms-note">You can look, but only people with the {who} role can change this.</p>;
}

const article = (w: string) => (/^[aeiou]/i.test(w) ? `an ${w}` : `a ${w}`);

/* ---------- Fields ---------- */

function FieldInputs({ cms, fields, values }: { cms: Internal; fields: Fields; values: Record<string, unknown> | null }) {
  const switches = new Set(Object.values(fields).flatMap((f) => (f.allDayWhen ? [f.allDayWhen] : [])));
  // Fields that share a `row` sit side by side.
  const rows: [string, AnyField][][] = [];
  for (const entry of Object.entries(fields)) {
    const last = rows.at(-1);
    if (entry[1].row && last && last[0][1].row === entry[1].row) last.push(entry);
    else rows.push([entry]);
  }
  return (
    <>
      {rows.map((row) => (
        <div key={row[0][0]} className={cells(row) > 1 ? `ecms-row ecms-row-${Math.min(cells(row), 3)}` : undefined}>
          {row.map(([name, f]) => (
            <FieldInput key={name} name={name} f={f} value={values ? values[name] : null} tz={cms.config.timezone} switches={switches} />
          ))}
        </div>
      ))}
    </>
  );
}

/** A split date and time takes two cells in a row. */
const cells = (row: [string, AnyField][]) => row.reduce((n, [, f]) => n + (f.kind === "datetime" && f.split ? 2 : 1), 0);

function FieldInput({ name, f, value, tz, switches }: { name: string; f: AnyField; value: unknown; tz: string; switches?: Set<string> }) {
  const v = toFormValue(f, value, tz);
  const hint = f.hint ?? (!f.required && !["boolean", "multiSelect", "links"].includes(f.kind) ? "optional" : undefined);
  const label = (
    <span className="ecms-label-text">
      {f.label} {hint && <span className="ecms-hint">{hint}</span>}
    </span>
  );

  if (f.kind === "datetime" && (f.split || f.sameDayAs)) {
    // With allDayWhen, both versions are rendered and CSS shows one, following the checkbox.
    const both = !!f.allDayWhen;
    const timed = both ? "ecms-timed" : undefined;
    const time = (
      <label className={["ecms-field", timed].filter(Boolean).join(" ")}>
        {label}
        <input name={`${name}__time`} type="time" className="ecms-input" defaultValue={v.slice(11, 16)} required={f.required && !both} />
      </label>
    );
    if (f.sameDayAs) {
      if (!both) return time;
      return (
        <>
          {time}
          <label className="ecms-field ecms-allday">
            <span className="ecms-label-text">{f.allDayLabel ?? f.label}</span>
            <input name={`${name}__date`} type="date" className="ecms-input" defaultValue={v.slice(0, 10)} />
          </label>
        </>
      );
    }
    return (
      <>
        <label className="ecms-field">
          <span className="ecms-label-text">
            {both ? (
              <>
                <span className="ecms-timed">{f.dateLabel ?? "Date"}</span>
                <span className="ecms-allday">{f.allDayLabel ?? "First day"}</span>
              </>
            ) : (
              (f.dateLabel ?? "Date")
            )}
          </span>
          <input name={`${name}__date`} type="date" className="ecms-input" defaultValue={v.slice(0, 10)} required={f.required} />
        </label>
        {time}
      </>
    );
  }

  switch (f.kind) {
    case "image":
      return <PhotoInput name={name} current={(value as string | null) ?? null} label={f.label} />;
    case "boolean":
      return (
        <label className="ecms-check">
          <input type="checkbox" name={name} data-ecms-switch={switches?.has(name) ? "" : undefined} defaultChecked={value === true || (value == null && f.default === true)} /> {f.label}
          {f.hint && <span className="ecms-hint"> {f.hint}</span>}
        </label>
      );
    case "multiSelect": {
      const picked = new Set((value as string[] | null) ?? (f.default as string[] | undefined) ?? []);
      return (
        <fieldset className="ecms-field">
          <legend className="ecms-label-text">{f.label}</legend>
          <div className="ecms-pills">
            {Object.entries(f.options!).map(([k, l]) => (
              <label key={k} className="ecms-pill">
                <input type="checkbox" name={name} value={k} defaultChecked={picked.has(k)} /> {l}
              </label>
            ))}
          </div>
        </fieldset>
      );
    }
  }

  let input: React.ReactNode;
  switch (f.kind) {
    case "text":
      input = f.multiline ? (
        <textarea name={name} rows={4} className="ecms-input" defaultValue={v} placeholder={f.placeholder} maxLength={f.max} required={f.required} />
      ) : (
        <input name={name} className="ecms-input" defaultValue={v} placeholder={f.placeholder} maxLength={f.max} required={f.required} />
      );
      break;
    case "email":
      input = <input name={name} type="email" className="ecms-input" defaultValue={v} placeholder={f.placeholder} required={f.required} />;
      break;
    case "url":
      input = <input name={name} inputMode="url" className="ecms-input" defaultValue={v} placeholder={f.placeholder ?? "https://…"} required={f.required} />;
      break;
    case "number":
      input = <input name={name} type="number" className="ecms-input" defaultValue={v} min={f.min} max={f.max} step={f.integer ? 1 : "any"} required={f.required} />;
      break;
    case "select":
      input = (
        <select name={name} className="ecms-input" defaultValue={v} required={f.required}>
          {(!f.required || !v) && <option value="">{f.required ? "Pick one" : "None"}</option>}
          {Object.entries(f.options!).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      );
      break;
    case "date":
      input = <input name={name} type="date" className="ecms-input" defaultValue={v} required={f.required} />;
      break;
    case "datetime":
      input = <input name={name} type="datetime-local" className="ecms-input" defaultValue={v} required={f.required} />;
      break;
    case "links":
      input = <textarea name={name} rows={3} className="ecms-input" defaultValue={v} placeholder={f.placeholder ?? "Label | https://…"} />;
      break;
  }
  return (
    <label className="ecms-field">
      {label}
      {input}
      {f.kind === "links" && <span className="ecms-hint">One per line, as Label | link</span>}
    </label>
  );
}

/* ---------- Pages ---------- */

async function Dashboard({ cms }: { cms: Internal }) {
  const admin = await cms.requireAdmin();
  const collections = Object.entries(cms.config.content).filter(([, c]) => c.kind === "collection") as [string, CollectionConfig][];
  const [counts, activity, people] = await Promise.all([
    Promise.all(collections.slice(0, 3).map(async ([key, c]) => ({ key, c, n: (await cms.content.list(key)).length }))),
    cms.content.recentActivity(10),
    cms.db.select({ id: s.user.id, name: s.user.name, email: s.user.email, role: s.user.role }).from(s.user).orderBy(asc(s.user.createdAt)),
  ]);
  const roles = rolesOf(cms.config);

  return (
    <div className="ecms-stack">
      <div className="ecms-header">
        <div className="ecms-eyebrow">{cms.config.name} admin</div>
        <h1>Hi, {admin.firstName}</h1>
      </div>

      {counts.length > 0 && (
        <div className="ecms-stats">
          {counts.map(({ key, c, n }) => (
            <Link key={key} href={`/admin/${key}`} className="ecms-card ecms-stat">
              <b>{n}</b>
              <span>{n === 1 ? c.singular : c.label.toLowerCase()}</span>
            </Link>
          ))}
        </div>
      )}

      <div className="ecms-grid-2">
        <Panel title="Recent changes">
          {activity.length ? (
            <ul className="ecms-activity">
              {activity.map((a) => (
                <li key={a.id}>
                  <b>{a.actorName}</b> {a.action}
                  {a.via === "ai" && <span className="ecms-muted"> (via AI assistant)</span>}
                  <span className="ecms-muted ecms-small"> · {ago(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ecms-muted">Changes anyone makes will show up here.</p>
          )}
        </Panel>
        <Panel title="Who can sign in" action={<Link href="/admin/settings">Manage →</Link>}>
          <ul className="ecms-list">
            {people.map((p) => (
              <li key={p.id}>
                <span>
                  <b>{p.name}</b> <span className="ecms-muted ecms-small">{roles[p.role]?.label ?? p.role}</span>
                </span>
                <span className="ecms-muted ecms-small ecms-truncate">{p.email}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

function summaryOf(cms: Internal, c: CollectionConfig, item: Item): string | null {
  if (c.summary) return c.summary(item as never) ?? null;
  const dated = Object.entries(c.fields).find(([, f]) => f.kind === "datetime" || f.kind === "date");
  if (!dated) return null;
  const v = item[dated[0]];
  if (v instanceof Date) {
    return new Intl.DateTimeFormat("en-US", { timeZone: cms.config.timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(v);
  }
  if (typeof v === "string" && v) {
    return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${v}T00:00:00Z`));
  }
  return null;
}

async function CollectionPage({ cms, name, c, action, canEdit }: { cms: Internal; name: string; c: CollectionConfig; action: Action; canEdit: boolean }) {
  const items = await cms.content.list(name);
  const manual = !c.orderBy || c.orderBy === "manual";
  const orderInput = (sort?: number) =>
    manual && (
      <label className="ecms-field ecms-order">
        <span className="ecms-label-text">
          Order <span className="ecms-hint">lower shows first</span>
        </span>
        <input name="_sort" type="number" min={0} className="ecms-input" defaultValue={sort} />
      </label>
    );

  const past = c.archived ? items.filter((i) => c.archived!(i as never)) : [];
  const current = c.archived ? items.filter((i) => !c.archived!(i as never)) : items;
  // Most recent first among past items.
  past.reverse();

  const row = (item: Item) => {
    const title = cms.content.titleOf(c, item);
    const sub = summaryOf(cms, c, item);
    return (
      <details key={item.id} className="ecms-card ecms-item">
        <summary>
          <span className="ecms-item-title">
            <b>{title}</b> {sub && <span className="ecms-muted ecms-small">{sub}</span>}
          </span>
          <span className="ecms-open-label">{canEdit ? "Edit" : "View"}</span>
        </summary>
        <div className="ecms-item-body">
          {canEdit ? (
            <ActionForm action={action} op="save" hidden={{ _key: name, _id: item.id }} submitLabel="Save changes">
              <FieldInputs cms={cms} fields={c.fields} values={item} />
              {orderInput(item.sort)}
            </ActionForm>
          ) : (
            <fieldset disabled className="ecms-fieldset">
              <FieldInputs cms={cms} fields={c.fields} values={item} />
            </fieldset>
          )}
          {canEdit && (
            <div className="ecms-item-foot">
              <span className="ecms-muted ecms-small">{item.updatedBy ? `Last edited by ${item.updatedBy}, ${ago(item.updatedAt)}` : null}</span>
              <DeleteForm action={action} hidden={{ _key: name, _id: item.id }} label={`Delete "${title}"?`} />
            </div>
          )}
        </div>
      </details>
    );
  };

  return (
    <div className="ecms-stack">
      <Header title={c.label} intro={c.description} />
      {!canEdit && <ReadOnlyNote cms={cms} c={c} />}
      <div className="ecms-items">
        {current.map(row)}
        {past.length > 0 && (
          <details className="ecms-past">
            <summary>
              Past ({past.length})
            </summary>
            <div className="ecms-items">{past.map(row)}</div>
          </details>
        )}
        {current.length === 0 && <p className="ecms-muted">Nothing here yet.</p>}
        {canEdit && (
          <details className="ecms-card ecms-item ecms-add">
            <summary>+ Add {article(c.singular)}</summary>
            <div className="ecms-item-body">
              <ActionForm action={action} op="save" hidden={{ _key: name }} submitLabel={`Add ${c.singular}`}>
                <FieldInputs cms={cms} fields={c.fields} values={null} />
                {orderInput()}
              </ActionForm>
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

async function SingletonPage({ cms, name, c, action, canEdit }: { cms: Internal; name: string; c: SingletonConfig; action: Action; canEdit: boolean }) {
  const values = await cms.content.getSingleton(name);
  return (
    <div className="ecms-stack">
      <Header title={c.label} intro={c.description} />
      {!canEdit && <ReadOnlyNote cms={cms} c={c} />}
      <div className="ecms-card ecms-panel">
        {canEdit ? (
          <ActionForm action={action} op="save" hidden={{ _key: name }} submitLabel={`Save ${c.label.toLowerCase()}`}>
            <FieldInputs cms={cms} fields={c.fields} values={values} />
          </ActionForm>
        ) : (
          <fieldset disabled className="ecms-fieldset">
            <FieldInputs cms={cms} fields={c.fields} values={values} />
          </fieldset>
        )}
      </div>
    </div>
  );
}

async function People({ cms, action }: { cms: Internal; action: Action }) {
  const me = await cms.requireAdmin();
  const roles = rolesOf(cms.config);
  const people = await cms.db.select({ id: s.user.id, name: s.user.name, email: s.user.email, role: s.user.role }).from(s.user).orderBy(asc(s.user.createdAt));
  const managers = Object.values(roles)
    .filter((r) => r.manageUsers)
    .map((r) => r.label)
    .join(" or ");

  return (
    <div className="ecms-stack">
      <Header title="People" intro="Everyone on this list signs in with a link sent to their email. There are no passwords." />
      <Panel title="Who can sign in">
        {!me.canManageUsers && <p className="ecms-note">Only {managers || "admins"} can add or remove people.</p>}
        <ul className="ecms-list">
          {people.map((p) => (
            <li key={p.id}>
              <span>
                <b>{p.name}</b>{" "}
                <span className="ecms-muted ecms-small">
                  {roles[p.role]?.label ?? p.role} · {p.email}
                </span>
                {p.id === me.id && <span className="ecms-muted ecms-small"> (you)</span>}
              </span>
              {me.canManageUsers && p.id !== me.id && (
                <DeleteForm action={action} op="user.remove" hidden={{ _id: p.id }} label={`Remove ${p.name}'s access?`}>
                  Remove
                </DeleteForm>
              )}
            </li>
          ))}
        </ul>
        {me.canManageUsers && (
          <div className="ecms-subsection">
            <h3>Add someone</h3>
            <ActionForm action={action} op="user.add" submitLabel="Give access">
              <div className={`ecms-row ${Object.keys(roles).length > 1 ? "ecms-row-3" : "ecms-row-2"}`}>
                <label className="ecms-field">
                  <span className="ecms-label-text">Name</span>
                  <input name="name" className="ecms-input" required />
                </label>
                <label className="ecms-field">
                  <span className="ecms-label-text">Email</span>
                  <input name="email" type="email" className="ecms-input" required />
                </label>
                {Object.keys(roles).length > 1 && (
                  <label className="ecms-field">
                    <span className="ecms-label-text">Role</span>
                    <select name="role" className="ecms-input">
                      {Object.entries(roles).map(([k, r]) => (
                        <option key={k} value={k}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </ActionForm>
          </div>
        )}
      </Panel>
    </div>
  );
}

async function AiPage({ cms, action }: { cms: Internal; action: Action }) {
  const me = await cms.requireAdmin();
  const rows = await cms.db
    .select({ id: s.oauthConsent.id, userId: s.oauthConsent.userId, since: s.oauthConsent.createdAt, client: s.oauthClient.name, clientId: s.oauthClient.clientId, person: s.user.name })
    .from(s.oauthConsent)
    .innerJoin(s.oauthClient, eq(s.oauthClient.clientId, s.oauthConsent.clientId))
    .leftJoin(s.user, eq(s.user.id, s.oauthConsent.userId))
    .orderBy(desc(s.oauthConsent.createdAt));
  const visible = me.canManageUsers ? rows : rows.filter((r) => r.userId === me.id);

  return (
    <div className="ecms-stack">
      <Header title="AI assistant" />
      <Panel title="Connect ChatGPT or Claude">
        <p>
          Once connected, you can ask your assistant to make changes, like &ldquo;add the spring concert on May 8 at 7 PM&rdquo;, and it updates the site. It asks you to confirm before it changes anything.
        </p>
        <p>
          You&apos;ll need this address:
          <code className="ecms-code">{cms.mcpResource}</code>
        </p>
        <h3>ChatGPT</h3>
        <ol className="ecms-steps">
          <li>
            Open ChatGPT&apos;s settings and find the option to add a custom connector or MCP server (you may need to turn on developer mode first). You&apos;ll see a screen called <b>Connect to a custom MCP</b>.
          </li>
          <li>
            <b>Name</b>: type <b>{cms.config.name}</b>.
          </li>
          <li>
            <b>Type</b>: choose <b>Streamable HTTP</b>, not STDIO. The form changes to ask for a URL.
          </li>
          <li>
            <b>URL</b>: paste the address above. Leave any token, header, or environment variable boxes empty.
          </li>
          <li>Save. ChatGPT sends you to this site&apos;s sign-in page (if it asks how to authenticate, pick OAuth).</li>
          <li>
            Open the sign-in link from your email in the same browser, then press <b>Allow</b>.
          </li>
        </ol>
        <h3>Claude</h3>
        <ol className="ecms-steps">
          <li>
            Open <b>Settings</b>, then <b>Connectors</b>, and choose to add a custom connector.
          </li>
          <li>
            Name it <b>{cms.config.name}</b>, paste the address above as the URL, and add it.
          </li>
          <li>
            Press <b>Connect</b>, open the sign-in link from your email in the same browser, then press <b>Allow</b>.
          </li>
        </ol>
        <p className="ecms-muted ecms-small">Changes made this way show up under Recent changes on the dashboard, marked as AI.</p>
      </Panel>
      <Panel title="Connected">
        {visible.length ? (
          <ul className="ecms-list">
            {visible.map((r) => (
              <li key={r.id}>
                <span>
                  <b>{r.client || r.clientId}</b>{" "}
                  <span className="ecms-muted ecms-small">
                    for {r.userId === me.id ? "you" : r.person} · since {r.since.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                  </span>
                </span>
                <DeleteForm action={action} op="ai.disconnect" hidden={{ _id: r.id }} label={`Disconnect ${r.client || "this assistant"}?`}>
                  Disconnect
                </DeleteForm>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ecms-muted">Nothing is connected yet.</p>
        )}
      </Panel>
    </div>
  );
}
