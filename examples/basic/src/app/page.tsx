import Link from "next/link";
import { cms } from "@/cms";

const when = new Intl.DateTimeFormat("en-US", { timeZone: cms.config.timezone, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });

/*
 * The public site reads content with cms.list / cms.getSingleton. Reads are
 * cached, and saving anything in the admin refreshes them right away.
 */
export default async function Home() {
  const [banner, events, staff, faqs, contact] = await Promise.all([
    cms.getSingleton("banner"),
    cms.list("events"),
    cms.list("staff"),
    cms.list("faqs"),
    cms.getSingleton("contact"),
  ]);

  return (
    <>
      {banner.enabled && banner.message && (
        <div className={`banner banner-${banner.tone ?? "info"}`}>
          {banner.message}
          {banner.linkHref && <a href={banner.linkHref}>Details →</a>}
        </div>
      )}
      <main className="site">
        <h1>Riverside Choir</h1>
        <p className="muted">An example site built on easy-cms.</p>

        <h2 id="events">Coming up</h2>
        {events.map((e) => (
          <div key={e.id} className="event">
            <b>{e.title}</b>
            <span className="muted">
              {when.format(e.startsAt)}
              {e.location ? ` · ${e.location}` : ""}
            </span>
            {e.details && <p>{e.details}</p>}
          </div>
        ))}

        <h2>Who we are</h2>
        {staff.map((p) => (
          <div key={p.id} className="person">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.photo && <img src={p.photo} alt="" />}
            <div>
              <b>{p.name}</b>
              <span className="muted">{p.title}</span>
              {p.bio && <p>{p.bio}</p>}
            </div>
          </div>
        ))}

        <h2>Questions</h2>
        {faqs.map((f) => (
          <div key={f.id} className="event">
            <b>{f.question}</b>
            <p>{f.answer}</p>
          </div>
        ))}

        <footer>
          {contact.email} {contact.address && `· ${contact.address}`}
          {contact.links.map((l) => (
            <span key={l.href}>
              {" "}
              · <a href={l.href}>{l.label}</a>
            </span>
          ))}
          {" · "}
          <Link href="/admin">Admin</Link>
        </footer>
      </main>
    </>
  );
}
