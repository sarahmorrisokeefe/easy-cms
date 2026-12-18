import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { magicLink } from "better-auth/plugins/magic-link";
import { jwt } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { eq } from "drizzle-orm";
import { Resend } from "resend";
import type { CmsConfig } from "./config";
import { rolesOf } from "./config";
import { schema, type DB } from "./db/client";
import { SignInEmail } from "./email";
import { brandOf } from "./brand";

export const siteUrl = () => (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

export function createAuth(config: CmsConfig, db: DB) {
  const SITE_URL = siteUrl();
  const MCP_RESOURCE = `${SITE_URL}/mcp`;
  const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
  const from = config.emailFrom ?? process.env.AUTH_EMAIL_FROM;
  const brand = brandOf(config);
  const defaultRole = Object.keys(rolesOf(config))[0];

  const auth = betterAuth({
    baseURL: SITE_URL,
    // The JWT plugin signs MCP access tokens; its own /token route isn't needed.
    disabledPaths: ["/token"],
    database: drizzleAdapter(db, { provider: "pg", schema }),
    user: { additionalFields: { role: { type: "string", input: false, defaultValue: defaultRole } } },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    plugins: [
      magicLink({
        // Only people already on the admin list can sign in.
        disableSignUp: true,
        expiresIn: 60 * 15,
        storeToken: "hashed",
        sendMagicLink: async ({ email, url: verifyUrl }) => {
          // Send people to a confirm page first: mail scanners open links but don't press buttons.
          const url = `${SITE_URL}/login/confirm${new URL(verifyUrl).search}`;
          if (!resend) {
            console.info(`\n[sign-in] No RESEND_API_KEY, so here is the link for ${email}:\n${url}\n`);
            return;
          }
          if (!from) throw new Error("Set AUTH_EMAIL_FROM (or emailFrom in the CMS config) to send sign-in emails.");
          const [person] = await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.email, email));
          const firstName = person?.name.split(/[\s_]+/)[0];
          const connecting = new URL(url).searchParams.get("callbackURL")?.startsWith("/api/auth/oauth2/authorize") ?? false;
          const { error } = await resend.emails.send({
            from,
            to: email,
            subject: connecting ? `Finish connecting your AI assistant to ${config.name}` : `Your ${config.name} sign-in link`,
            react: config.signInEmail
              ? config.signInEmail({ url, siteUrl: SITE_URL, firstName, connecting })
              : SignInEmail({ url, siteName: config.name, siteUrl: SITE_URL, logo: brand.logo, accent: brand.accent, accentText: brand.accentText, dark: brand.dark, firstName, connecting }),
            text: `${firstName ? `Hi ${firstName}, use` : "Use"} this link to sign in to the ${config.name} admin. It works once and expires in 15 minutes.\n\n${url}\n\nIf you didn't ask for this, you can ignore it.`,
          });
          if (error) throw new Error(`Could not send sign-in email: ${error.message}`);
        },
      }),
      // Lets ChatGPT and other AI assistants connect over MCP: they send the
      // person to /login, then /consent, and get a token for MCP_RESOURCE.
      // With ai.enabled false, /mcp answers 404 so nothing can connect.
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: MCP_RESOURCE,
        // Clients identify themselves with a metadata URL (CIMD, preferred) or by
        // registering (DCR fallback). Either way, only an admin who signs in and
        // approves on /consent can hand out access.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
      }),
      cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
      nextCookies(),
    ],
  });

  return { auth, MCP_RESOURCE, SITE_URL };
}

export type Auth = ReturnType<typeof createAuth>["auth"];
