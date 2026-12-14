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

// Design tokens from the Stitch "Email: …" screens.
const c = {
  primary: "#9B2F00",
  surface: "#FCF9F3",
  card: "#FFFFFF",
  low: "#F6F3ED",
  variant: "#FFDBD0",
  onSurface: "#1C1C18",
  onVariant: "#59413A",
  outline: "#EDDAD3",
  positive: "#006A4E",
};
const body = "Rubik, 'Helvetica Neue', Arial, sans-serif";
const headline = "'Plus Jakarta Sans', 'Helvetica Neue', Arial, sans-serif";

/** The summary card under the message: a bill, a group, a device or a link. */
export interface EmailCard {
  title: string;
  subtitle?: string;
  /** Text in the rounded tile on the left; defaults to the title's initials. */
  mark?: string;
  /** Right-hand figure, e.g. "₹1,200"; `was` shows a struck-out old value before it. */
  amount?: string;
  was?: string;
  tone?: "positive" | "negative";
  /** Small pill on the right, e.g. "Updated". */
  badge?: string;
}

export interface TabbyEmailProps {
  preview: string;
  /** Recipient's name for "Hi …,"; omitted when unknown (invites, sign-up). */
  name?: string | null;
  /** Title in place of "Hi …," (e.g. "Password updated"). */
  heading?: string;
  /** Bold lead-in (usually who did it), followed by `message`. */
  actor?: string;
  message: string;
  /** Shorthand for a card with just the group's name. */
  group?: string | null;
  card?: EmailCard;
  /** A one-time code shown large, with a caption such as its expiry. */
  code?: { value: string; caption: string };
  action?: string;
  url?: string;
  /** A text link beside the button. */
  secondaryLink?: { label: string; url: string };
  /** Small print under the button. */
  note?: string;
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
  heading,
  group,
  card: cardProp,
  code,
  action,
  url,
  secondaryLink,
  note,
  footer,
  footerLink,
}: TabbyEmailProps) {
  const firstName = name?.trim().split(/\s+/)[0];
  const title = heading ?? (firstName ? `Hi ${firstName},` : null);
  const card = cardProp ?? (group ? { title: group } : null);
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
            {title && (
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
                {title}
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

            {card && <DetailCard card={card} />}

            {code && (
              <Section
                style={{
                  backgroundColor: c.low,
                  border: `1px solid ${c.outline}`,
                  borderRadius: "16px",
                  padding: "20px 16px",
                  marginBottom: "16px",
                  textAlign: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: "11px",
                    letterSpacing: "1px",
                    fontWeight: 600,
                    color: c.onVariant,
                    margin: 0,
                  }}
                >
                  VERIFICATION CODE
                </Text>
                <Text
                  style={{
                    fontFamily: "'JetBrains Mono', 'Courier New', monospace",
                    fontSize: "32px",
                    lineHeight: "40px",
                    fontWeight: 700,
                    letterSpacing: "6px",
                    margin: "4px 0",
                  }}
                >
                  {code.value}
                </Text>
                <Text style={{ fontSize: "12px", color: c.onVariant, margin: 0 }}>
                  {code.caption}
                </Text>
              </Section>
            )}

            {action && url && (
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
            )}
            {secondaryLink && (
              <Link
                href={secondaryLink.url}
                style={{
                  marginLeft: action ? "16px" : 0,
                  color: c.primary,
                  fontSize: "14px",
                  fontWeight: 600,
                  textDecoration: "underline",
                }}
              >
                {secondaryLink.label}
              </Link>
            )}
            {note && (
              <Text
                style={{
                  fontSize: "13px",
                  lineHeight: "20px",
                  color: c.onVariant,
                  margin: action ? "16px 0 0" : 0,
                }}
              >
                {note}
              </Text>
            )}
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

function DetailCard({ card }: { card: EmailCard }) {
  const amountColor =
    card.tone === "positive" ? c.positive : card.tone === "negative" ? c.primary : c.onSurface;
  return (
    <Section
      style={{
        backgroundColor: c.low,
        border: `1px solid ${c.outline}`,
        borderRadius: "16px",
        padding: "16px",
        marginBottom: "16px",
      }}
    >
      <table role="presentation" cellPadding={0} cellSpacing={0} width="100%">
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
              {card.mark ?? initials(card.title)}
            </td>
            <td style={{ paddingLeft: "12px" }}>
              <div style={{ fontFamily: headline, fontSize: "16px", fontWeight: 600 }}>
                {card.title}
              </div>
              {card.subtitle && (
                <div style={{ fontSize: "12px", fontWeight: 500, color: c.onVariant }}>
                  {card.subtitle}
                </div>
              )}
            </td>
            {(card.amount || card.badge) && (
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                {card.badge && (
                  <span
                    style={{
                      backgroundColor: c.variant,
                      borderRadius: "999px",
                      padding: "4px 10px",
                      fontSize: "12px",
                      fontWeight: 600,
                      color: c.onVariant,
                    }}
                  >
                    {card.badge}
                  </span>
                )}
                {card.amount && (
                  <div
                    style={{
                      fontFamily: "'JetBrains Mono', 'Courier New', monospace",
                      fontSize: "18px",
                      fontWeight: 700,
                      color: amountColor,
                    }}
                  >
                    {card.was && (
                      <span
                        style={{
                          fontSize: "13px",
                          fontWeight: 400,
                          color: c.onVariant,
                          textDecoration: "line-through",
                          marginRight: "6px",
                        }}
                      >
                        {card.was}
                      </span>
                    )}
                    {card.amount}
                  </div>
                )}
              </td>
            )}
          </tr>
        </tbody>
      </table>
    </Section>
  );
}

export const renderEmail = (props: TabbyEmailProps) => render(<TabbyEmail {...props} />);
