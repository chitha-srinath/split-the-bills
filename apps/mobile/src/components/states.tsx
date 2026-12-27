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
import { ActivityIndicator, Pressable, View, type DimensionValue } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { dismissToast, showToast, toast } from "../lib/toast";
import { dark, tint, useColors } from "../theme";
import { Button, Card, IconTile, Row, T, Title } from "./ui";

function Bone({
  w,
  h,
  onPrimary,
  round = 999,
}: {
  w: DimensionValue;
  h: number;
  onPrimary?: boolean;
  round?: number;
}) {
  const c = useColors();
  return (
    <View
      style={{
        width: w,
        height: h,
        borderRadius: round,
        flexShrink: 1,
        backgroundColor: onPrimary ? tint(c.primaryForeground, 0.25) : c.container,
      }}
    />
  );
}

/** Fades its bones in and out; reanimated keeps them still when the phone reduces motion. */
function Pulse({ children }: { children: ReactNode }) {
  const opacity = useSharedValue(1);
  useEffect(() => {
    opacity.value = withRepeat(withTiming(0.5, { duration: 800 }), -1, true);
  }, [opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View style={[{ gap: 16 }, style]}>{children}</Animated.View>;
}

const GroupBones = () => (
  <Row wrap gap={12}>
    {[0, 1, 2, 3].map((key) => (
      <Card key={key} style={{ flexGrow: 1, flexBasis: "45%", padding: 12 }}>
        <Row between>
          <Bone w={56} h={20} />
          <Bone w={20} h={20} />
        </Row>
        <View style={{ gap: 4 }}>
          <Bone w={112} h={20} round={6} />
          <Bone w={80} h={16} round={6} />
        </View>
        <Row gap={2}>
          <Bone w={28} h={28} />
          <Bone w={28} h={28} />
        </Row>
      </Card>
    ))}
  </Row>
);
const RowBones = () =>
  [0, 1, 2].map((key) => (
    <Card key={key}>
      <Row between>
        <Row>
          <Bone w={40} h={40} />
          <View style={{ gap: 4 }}>
            <Bone w={120} h={16} />
            <Bone w={88} h={12} />
          </View>
        </Row>
        <Bone w={64} h={20} />
      </Row>
    </Card>
  ));

/** The page's own shape while it loads. */
const SHAPES = {
  home: () => (
    <>
      <HomeBones />
      <Row between>
        <Bone w={144} h={24} />
        <Bone w={112} h={28} />
      </Row>
      <GroupBones />
      <Bone w={160} h={24} />
      <RowBones />
    </>
  ),
  groups: () => <GroupBones />,
  rows: () => <RowBones />,
};

function HomeBones() {
  const c = useColors();
  return (
    <Card style={{ backgroundColor: c.primary, borderWidth: 0, padding: 24, gap: 16 }}>
      <Row between>
        <Bone onPrimary w={96} h={24} />
        <Bone onPrimary w={80} h={24} />
      </Row>
      <View style={{ gap: 4 }}>
        <Bone onPrimary w={160} h={40} round={16} />
        <Bone onPrimary w={224} h={16} />
      </View>
      <Row>
        <Bone onPrimary w="49%" h={44} round={16} />
        <Bone onPrimary w="49%" h={44} round={16} />
      </Row>
    </Card>
  );
}

/** After a few seconds it says why: the free server is waking up, which is not "no internet". */
export function Loading({ label, shape }: { label: string; shape?: keyof typeof SHAPES }) {
  const c = useColors();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(timer);
  }, []);
  const text = slow ? "Waking up Splinzu. This can take a minute." : label;
  const Shape = shape && SHAPES[shape];
  if (Shape)
    return (
      <View
        accessible
        accessibilityLabel={text}
        accessibilityLiveRegion="polite"
        style={{ gap: 16 }}
      >
        {slow && (
          <T center color="mutedForeground">
            {text}
          </T>
        )}
        <Pulse>
          <Shape />
        </Pulse>
      </View>
    );
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ flex: 1, minHeight: 240, alignItems: "center", justifyContent: "center", gap: 12 }}
    >
      <ActivityIndicator size="large" color={c.primary} />
      <T color="mutedForeground" center>
        {text}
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
  const c = useColors();
  return (
    <Card
      tone="card"
      style={{ alignItems: "center", padding: 24, borderColor: tint(c.destructive, 0.4) }}
    >
      <IconTile icon={CloudOff} tone="destructiveContainer" color="onDestructiveContainer" />
      <View style={{ gap: 4 }}>
        <Title center accessibilityLiveRegion="assertive">
          {title}
        </Title>
        <T color="mutedForeground" center>
          Check your connection and try again. Nothing you saved was lost.
        </T>
      </View>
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
    <Card
      tone="card"
      style={{ alignItems: "center", padding: 24, flexGrow: 1, justifyContent: "center" }}
    >
      <IconTile icon={icon} size={64} />
      <View style={{ gap: 4 }}>
        <Title center>{title}</Title>
        <T color="mutedForeground" center>
          {body}
        </T>
      </View>
      <View style={{ alignSelf: "stretch", gap: 8, marginTop: 4 }}>{children}</View>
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
        gap: 8,
        padding: 12,
        borderRadius: 24,
        borderLeftWidth: 4,
        borderLeftColor: dark[tone],
        backgroundColor: "#322b42",
        elevation: 6,
      }}
    >
      <Icon size={20} color={dark[tone]} />
      <T style={{ flex: 1, color: dark.foreground }}>{message}</T>
      {action && (
        <Pressable
          accessibilityRole="button"
          onPress={action.onClick}
          hitSlop={10}
          style={{ minHeight: 24, justifyContent: "center", paddingHorizontal: 8 }}
        >
          <T size={12} style={{ color: dark.primary }}>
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
