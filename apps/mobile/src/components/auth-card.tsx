import { useRouter } from "expo-router";
import { ArrowLeft, type LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { ThemeButton } from "./header";
import { Button, Card, IconTile, Row, Screen, T, Title } from "./ui";

/** The card shared by the email-code and forgot-password pages. */
export function AuthCard({
  icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <Screen top>
      <Row between>
        <Button small icon={ArrowLeft} label="Back" onPress={() => router.dismissTo("/auth")} />
        <ThemeButton />
      </Row>
      <Card tone="card" style={{ padding: 24, gap: 16 }}>
        <IconTile icon={icon} tone="surfaceVariant" />
        <Title size={24}>{title}</Title>
        <T color="mutedForeground">{description}</T>
        {children}
      </Card>
    </Screen>
  );
}
