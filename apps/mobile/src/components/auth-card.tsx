import { useRouter } from "expo-router";
import { ArrowLeft, type LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";
import { tint, useColors } from "../theme";
import { ThemeButton } from "./header";
import { Button, Card, IconTile, Row, Screen, T, Title } from "./ui";

/** The card shared by the email-code and forgot-password pages. */
export function AuthCard({
  icon,
  title,
  description,
  footer,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  /** Two links under the form. */
  footer: ReactNode;
  children: ReactNode;
}) {
  const c = useColors();
  const router = useRouter();
  return (
    <Screen top>
      <Row between>
        <Button small icon={ArrowLeft} label="Back" onPress={() => router.dismissTo("/auth")} />
        <ThemeButton />
      </Row>
      <View style={{ flex: 1, justifyContent: "center" }}>
        <Card tone="card" style={{ padding: 24, gap: 16 }}>
          <IconTile icon={icon} tone="surfaceVariant" />
          <View style={{ gap: 4 }}>
            <Title size={24}>{title}</Title>
            <T color="mutedForeground">{description}</T>
          </View>
          {children}
          <Row
            between
            wrap
            style={{ borderTopWidth: 1, borderTopColor: tint(c.border, 0.4), paddingTop: 4 }}
          >
            {footer}
          </Row>
        </Card>
      </View>
    </Screen>
  );
}
