import { APP_NAME } from "@bill-splitter/core";
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Link,
  Preview,
  Section,
  Text,
  render,
} from "@react-email/components";

// Design tokens from the Stitch screens "Email: Added to Group" / "Email: Invited to Bill Splitter".
const c = {
  primary: "#9B2F00",
  surface: "#FCF9F3",
  card: "#FFFFFF",
  low: "#F6F3ED",
  variant: "#FFDBD0",
  onSurface: "#1C1C18",
  onVariant: "#59413A",
  outline: "#EDDAD3",
};
const body = "Rubik, 'Helvetica Neue', Arial, sans-serif";
const headline = "'Plus Jakarta Sans', 'Helvetica Neue', Arial, sans-serif";

export interface TabbyEmailProps {
  preview: string;
  /** Recipient's name for "Hi …,"; omitted when unknown (invites, sign-up). */
  name?: string | null;
  /** Bold lead-in (usually who did it), followed by `message`. */
  actor?: string;
  message: string;
  /** Shows the group card when set. */
  group?: string | null;
  action: string;
  url: string;
  footer: string;
  /** Footer link, e.g. to turn notifications off. */
  footerLink?: { label: string; url: string };
}

const initials = (text: string) =>
  text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");

export function TabbyEmail({
  preview,
  name,
  actor,
  message,
  group,
  action,
  url,
  footer,
  footerLink,
}: TabbyEmailProps) {
  const firstName = name?.trim().split(/\s+/)[0];
  return (
    <Html lang="en">
      <Head />
      <Preview>{preview}</Preview>
      <Body
        style={{
          backgroundColor: c.surface,
          fontFamily: body,
          color: c.onSurface,
          margin: 0,
          padding: "16px",
        }}
      >
        <Container
          style={{
            maxWidth: "600px",
            backgroundColor: c.card,
            border: `1px solid ${c.outline}`,
            borderRadius: "24px",
            overflow: "hidden",
          }}
        >
          <Section style={{ padding: "24px 24px 12px" }}>
            <table role="presentation" cellPadding={0} cellSpacing={0}>
              <tbody>
                <tr>
                  <td
                    style={{
                      width: "36px",
                      height: "36px",
                      borderRadius: "999px",
                      backgroundColor: c.primary,
                      color: "#FFFFFF",
                      textAlign: "center",
                      fontFamily: headline,
                      fontWeight: 800,
                      fontSize: "16px",
                    }}
                  >
                    {APP_NAME[0]}
                  </td>
                  <td
                    style={{
                      paddingLeft: "8px",
                      fontFamily: headline,
                      fontWeight: 700,
                      fontSize: "20px",
                    }}
                  >
                    {APP_NAME}
                  </td>
                </tr>
              </tbody>
            </table>
          </Section>

          <Section style={{ padding: "0 24px 24px" }}>
            {firstName && (
              <Heading
                as="h1"
                style={{
                  fontFamily: headline,
                  fontSize: "20px",
                  lineHeight: "26px",
                  fontWeight: 700,
                  margin: "0 0 4px",
                }}
              >
                Hi {firstName},
              </Heading>
            )}
            <Text
              style={{
                fontSize: "16px",
                lineHeight: "24px",
                color: c.onVariant,
                margin: "0 0 16px",
              }}
            >
              {actor && <strong style={{ color: c.onSurface }}>{actor}</strong>}
              {actor && " "}
              {message}
            </Text>

            {group && (
              <Section
                style={{
                  backgroundColor: c.low,
                  border: `1px solid ${c.outline}`,
                  borderRadius: "16px",
                  padding: "16px",
                  marginBottom: "16px",
                }}
              >
                <table role="presentation" cellPadding={0} cellSpacing={0}>
                  <tbody>
                    <tr>
                      <td
                        style={{
                          width: "40px",
                          height: "40px",
                          borderRadius: "16px",
                          backgroundColor: c.variant,
                          color: c.onVariant,
                          textAlign: "center",
                          fontWeight: 600,
                          fontSize: "14px",
                        }}
                      >
                        {initials(group)}
                      </td>
                      <td
                        style={{
                          paddingLeft: "12px",
                          fontFamily: headline,
                          fontSize: "16px",
                          fontWeight: 600,
                        }}
                      >
                        {group}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </Section>
            )}

            <Button
              href={url}
              style={{
                backgroundColor: c.primary,
                color: "#FFFFFF",
                borderRadius: "999px",
                padding: "12px 24px",
                fontSize: "14px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              {action}
            </Button>
          </Section>

          <Section
            style={{
              backgroundColor: c.low,
              borderTop: `1px solid ${c.outline}`,
              padding: "12px 24px",
            }}
          >
            <Text style={{ fontSize: "12px", lineHeight: "16px", color: c.onVariant, margin: 0 }}>
              {footer}
              {footerLink && (
                <>
                  {" "}
                  <Link
                    href={footerLink.url}
                    style={{ color: c.primary, textDecoration: "underline" }}
                  >
                    {footerLink.label}
                  </Link>
                </>
              )}
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export const renderEmail = (props: TabbyEmailProps) => render(<TabbyEmail {...props} />);
