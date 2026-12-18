import { Body, Button, Container, Head, Heading, Hr, Html, Img, Link, Preview, Section, Text } from "@react-email/components";

export type SignInEmailProps = {
  url: string;
  siteName: string;
  /** Absolute site address, for the logo and footer. */
  siteUrl: string;
  logo?: string;
  accent: string;
  accentText: string;
  dark: string;
  firstName?: string;
  /** True when an AI assistant is being connected, not a plain sign-in. */
  connecting?: boolean;
};

const ink = "#1a1c1f";
const muted = "#5f6368";
const line = "#e3e5e8";
const paper = "#f6f7f8";
const sans = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";

export function SignInEmail({ url, siteName, siteUrl, logo, accent, accentText, dark, firstName, connecting }: SignInEmailProps) {
  const logoUrl = logo ? new URL(logo, siteUrl).toString() : null;
  return (
    <Html lang="en">
      <Head />
      <Preview>{connecting ? `Finish connecting your AI assistant to ${siteName}` : `Your link to sign in to the ${siteName} admin`}</Preview>
      <Body style={{ backgroundColor: paper, margin: 0, padding: "32px 12px", fontFamily: sans, color: ink }}>
        <Container style={{ maxWidth: 520, margin: "0 auto", backgroundColor: "#ffffff", borderRadius: 12, overflow: "hidden", border: `1px solid ${line}` }}>
          <Section style={{ backgroundColor: dark, borderTop: `6px solid ${accent}`, padding: "20px 32px" }}>
            <table role="presentation" cellPadding={0} cellSpacing={0} style={{ borderCollapse: "collapse" }}>
              <tbody>
                <tr>
                  {logoUrl && (
                    <td style={{ verticalAlign: "middle", paddingRight: 12 }}>
                      <Img src={logoUrl} width="40" height="40" alt="" style={{ display: "block", objectFit: "contain" }} />
                    </td>
                  )}
                  <td style={{ verticalAlign: "middle", color: "#ffffff", fontWeight: 700, fontSize: 20 }}>{siteName}</td>
                </tr>
              </tbody>
            </table>
          </Section>
          <Section style={{ padding: "28px 32px 8px" }}>
            <Heading as="h1" style={{ fontSize: 26, lineHeight: "32px", color: dark, margin: "0 0 12px" }}>
              {connecting ? "Finish connecting" : "Sign in to the admin"}
            </Heading>
            <Text style={{ fontSize: 17, lineHeight: "26px", margin: "0 0 22px" }}>
              {firstName ? `Hi ${firstName}, ` : ""}
              {connecting
                ? "press the button to sign in. You'll then be asked to allow your AI assistant to edit the site."
                : `press the button to sign in to the ${siteName} dashboard.`}
            </Text>
            <Button
              href={url}
              style={{ backgroundColor: accent, color: accentText, fontWeight: 700, fontSize: 17, textDecoration: "none", borderRadius: 6, padding: "13px 26px", display: "inline-block" }}
            >
              Sign in
            </Button>
            <Text style={{ fontSize: 15, lineHeight: "22px", color: muted, margin: "20px 0 0" }}>
              The link works once and expires in 15 minutes.{connecting ? " Open it in the same browser you started connecting from." : ""}
            </Text>
          </Section>
          <Section style={{ padding: "8px 32px 26px" }}>
            <Hr style={{ borderColor: line, margin: "16px 0" }} />
            <Text style={{ fontSize: 13, lineHeight: "20px", color: muted, margin: 0 }}>
              Button not working? Paste this into your browser:
              <br />
              <Link href={url} style={{ color: muted, wordBreak: "break-all" }}>
                {url}
              </Link>
            </Text>
          </Section>
        </Container>
        <Container style={{ maxWidth: 520, margin: "0 auto", padding: "16px 32px 0" }}>
          <Text style={{ fontSize: 12, lineHeight: "18px", color: muted, margin: 0, textAlign: "center" }}>
            Didn&apos;t ask for this? You can ignore it. Only people on the admin list can sign in.
            <br />
            <Link href={siteUrl} style={{ color: muted }}>
              {siteUrl.replace(/^https?:\/\//, "")}
            </Link>
          </Text>
        </Container>
      </Body>
    </Html>
  );
}
