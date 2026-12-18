import { collection, defineCms, field, singleton } from "easy-cms";

/**
 * Everything the admin can edit on this site. Add a field here and it shows
 * up in the admin, in validation, and in the AI assistant's tools. No
 * migration needed.
 */
export default defineCms({
  name: "Riverside Choir",
  timezone: "America/New_York",
  brand: { logo: "/logo.svg", accent: "#e0a526", accentText: "#1b1a17", dark: "#1f2a44" },
  roles: {
    director: { label: "Director", manageUsers: true },
    volunteer: { label: "Volunteer" },
  },
  signInNote: "Only directors and volunteers can sign in.",
  ai: { instructions: "Families read this site to find rehearsals and concerts, so keep wording short and friendly." },

  content: {
    events: collection({
      label: "Events",
      singular: "event",
      description: "Concerts and rehearsals on the calendar.",
      orderBy: { field: "startsAt" },
      fields: {
        title: field.text({ label: "Event name", required: true, max: 120, placeholder: "Spring Concert" }),
        startsAt: field.datetime({ label: "Starts", required: true, row: "when" }),
        endsAt: field.datetime({ label: "Ends", row: "when" }),
        location: field.text({ label: "Where", placeholder: "Main Hall", row: "where" }),
        address: field.text({ label: "Street address", hint: "for the map link", row: "where" }),
        groups: field.multiSelect({ label: "Which groups?", options: { youth: "Youth choir", adult: "Adult choir", ensemble: "Chamber ensemble" } }),
        details: field.textarea({ label: "Details for families", max: 2000 }),
      },
    }),
    staff: collection({
      label: "Staff",
      singular: "staff member",
      description: "Shown on the home page under “Who we are.”",
      fields: {
        name: field.text({ label: "Name", required: true, row: "who" }),
        title: field.text({ label: "Title", placeholder: "Artistic director", row: "who" }),
        bio: field.textarea({ label: "Bio", max: 1500 }),
        email: field.email({ label: "Email" }),
        photo: field.image({ label: "Headshot" }),
      },
      summary: (s) => s.title,
    }),
    faqs: collection({
      label: "FAQ",
      singular: "question",
      fields: {
        question: field.text({ label: "Question", required: true }),
        answer: field.textarea({ label: "Answer", required: true }),
      },
    }),
    banner: singleton({
      label: "Banner",
      description: "A short alert across the top of every page.",
      fields: {
        enabled: field.boolean({ label: "Show the banner" }),
        message: field.text({ label: "Message", max: 240, placeholder: "Rehearsal moved to 6 PM." }),
        tone: field.select({ label: "Style", options: { info: "News (blue)", warning: "Heads up (yellow)", urgent: "Important (red)" }, default: "info", row: "link" }),
        linkHref: field.url({ label: "Link goes to", placeholder: "/#events", row: "link" }),
      },
    }),
    contact: singleton({
      label: "Contact info",
      editableBy: ["director"],
      fields: {
        email: field.email({ label: "Choir email", required: true }),
        address: field.text({ label: "Mailing address" }),
        links: field.links({ label: "Social links" }),
      },
    }),
  },
});
