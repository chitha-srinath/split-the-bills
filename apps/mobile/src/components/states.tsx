import { useQueryClient } from "@tanstack/react-query";
import { addNetworkStateListener } from "expo-network";
import { useRouter } from "expo-router";
import {
  CircleAlert,
  CircleCheck,
  CloudOff,
  Lock,
  RefreshCw,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { dismissToast, showToast, toast } from "../lib/toast";
import { dark, useColors } from "../theme";
import { Button, Card, IconTile, T, Title } from "./ui";

/** After a few seconds it says why: the free server is waking up, which is not "no internet". */
export function Loading({ label }: { label: string }) {
  const c = useColors();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ flex: 1, minHeight: 240, alignItems: "center", justifyContent: "center", gap: 12 }}
    >
      <ActivityIndicator size="large" color={c.primary} />
      <T color="mutedForeground" center>
        {slow ? "Waking up Splinzu. This can take a minute." : label}
      </T>
    </View>
  );
}

/** Says what failed and offers the one fix the user has. */
export function ErrorState({
  title,
  onRetry,
  retrying,
}: {
  title: string;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <Card tone="card" style={{ alignItems: "center", padding: 24 }}>
      <IconTile icon={CloudOff} color="destructive" />
      <Title center accessibilityLiveRegion="assertive">
        {title}
      </Title>
      <T color="mutedForeground" center>
        Check your connection and try again. Nothing you saved was lost.
      </T>
      <Button
        kind="primary"
        icon={RefreshCw}
        label={retrying ? "Retrying…" : "Try again"}
        busy={retrying}
        onPress={onRetry}
      />
    </Card>
  );
}

/** An empty screen as an invitation to act. */
export function EmptyState({
  icon,
  title,
  body,
  children,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <Card tone="card" style={{ alignItems: "center", padding: 24, paddingVertical: 40 }}>
      <IconTile icon={icon} size={64} />
      <Title center>{title}</Title>
      <T color="mutedForeground" center>
        {body}
      </T>
      <View style={{ alignSelf: "stretch", gap: 8 }}>{children}</View>
    </Card>
  );
}

/** For a 404: trying again won't help, so it offers the way back instead. */
export function NoAccess({ title, body }: { title: string; body: string }) {
  const router = useRouter();
  return (
    <EmptyState icon={Lock} title={title} body={body}>
      <Button kind="primary" label="All groups" onPress={() => router.dismissTo("/groups")} />
    </EmptyState>
  );
}

export const GroupNoAccess = () => (
  <NoAccess
    title="Can't open this group"
    body="You no longer have access to this group, or it doesn't exist."
  />
);

/** Both toasts sit on a dark surface in either theme, like the website's. */
function ToastBar({
  icon: Icon,
  tone,
  message,
  action,
  onDismiss,
}: {
  icon: LucideIcon;
  tone: "success" | "warning" | "destructive";
  message: string;
  action?: { label: string; onClick: () => void };
  onDismiss: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityLiveRegion="assertive"
      style={{
        position: "absolute",
        left: 16,
        right: 16,
        bottom: insets.bottom + 140,
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        padding: 12,
        borderRadius: 20,
        borderLeftWidth: 4,
        borderLeftColor: dark[tone],
        backgroundColor: dark.containerHighest,
        elevation: 6,
      }}
    >
      <Icon size={20} color={dark[tone]} />
      <T style={{ flex: 1, color: dark.foreground }}>{message}</T>
      {action && (
        <Pressable
          accessibilityRole="button"
          onPress={action.onClick}
          hitSlop={8}
          style={{ minHeight: 40, justifyContent: "center", paddingHorizontal: 8 }}
        >
          <T weight="600" style={{ color: dark.primary }}>
            {action.label}
          </T>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
        onPress={onDismiss}
        hitSlop={12}
      >
        <X size={18} color={dark.foreground} />
      </Pressable>
    </View>
  );
}

/** What just happened, or "No internet" for as long as there is none. */
export function Toasts() {
  const client = useQueryClient();
  const current = toast.use();
  const [offline, setOffline] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let wasOffline = false;
    const listener = addNetworkStateListener(({ isConnected }) => {
      const now = isConnected === false;
      if (now === wasOffline) return;
      wasOffline = now;
      setOffline(now);
      setHidden(false);
      if (now) return;
      void client.refetchQueries({ type: "active" }).then(() => showToast("Back online"));
    });
    return () => listener.remove();
  }, [client]);
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(dismissToast, current.action || current.failed ? 8000 : 3000);
    return () => clearTimeout(timer);
  }, [current]);
  if (current)
    return (
      <ToastBar
        icon={current.failed ? CircleAlert : CircleCheck}
        tone={current.failed ? "destructive" : "success"}
        message={current.message}
        action={
          current.action && {
            label: current.action.label,
            onClick: () => {
              dismissToast();
              current.action?.onClick();
            },
          }
        }
        onDismiss={dismissToast}
      />
    );
  if (offline && !hidden)
    return (
      <ToastBar
        icon={WifiOff}
        tone="warning"
        message="No internet. You can look around, but nothing can be saved until you're back online."
        onDismiss={() => setHidden(true)}
      />
    );
  return null;
}
