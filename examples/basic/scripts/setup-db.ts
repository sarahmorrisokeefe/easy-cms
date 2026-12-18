// Runs before `next build` (and with `pnpm db:setup` locally): creates the
// tables, adds the people in ADMINS, and fills an empty database with starter content.
import { setupDatabase } from "easy-cms/setup";
import { fromLocalInput } from "easy-cms";
import config from "../cms.config";

await setupDatabase(config, {
  seed: async (content, actor) => {
    const tz = config.timezone;
    await content.create(actor, "events", {
      title: "Spring Concert",
      startsAt: fromLocalInput("2027-05-08T19:00", tz),
      endsAt: fromLocalInput("2027-05-08T21:00", tz),
      location: "Main Hall",
      groups: ["youth", "adult"],
      details: "Doors open at 6:30. Free for students.",
    });
    await content.create(actor, "events", {
      title: "Thursday rehearsal",
      startsAt: fromLocalInput("2027-04-29T18:30", tz),
      location: "Room 104",
      groups: ["adult"],
    });
    await content.create(actor, "staff", { name: "Alex Rivera", title: "Artistic director", bio: "Alex has led the choir since 2019." });
    await content.create(actor, "faqs", { question: "Do I need to audition?", answer: "Not for the youth or adult choirs. The chamber ensemble holds auditions each fall." });
    await content.setSingleton(actor, "banner", { enabled: true, message: "Spring Concert tickets are free this year.", tone: "info", linkHref: "/#events" });
    await content.setSingleton(actor, "contact", { email: "hello@example.com", address: "12 River Rd", links: [{ label: "Instagram", href: "https://instagram.com" }] });
  },
});
