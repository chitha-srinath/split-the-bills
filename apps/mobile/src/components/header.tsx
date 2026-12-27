import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ArrowLeft, Bell, Moon, Sun } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Image, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { notificationsQueryOptions, profileQueryOptions } from "../lib/api";
import { useUser } from "../lib/auth-client";
import { setTheme, THEME_OPTIONS, themeStore, useColors, useIsDark } from "../theme";
import { Avatar, Button, IconButton, Row, Sheet, T, Title } from "./ui";

const logo = require("../../assets/logo.png") as number;

export const Brand = () => (
  <Row>
    <Image source={logo} style={{ width: 40, height: 40 }} accessibilityIgnoresInvertColors />
    <T font="display" weight="700" size={20}>
      Splinzu
    </T>
  </Row>
);

export function ThemeButton() {
  const dark = useIsDark();
  const theme = themeStore.use();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        icon={dark ? Sun : Moon}
        label="Choose color theme"
        onPress={() => setOpen(true)}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title="Appearance">
        {THEME_OPTIONS.map(({ value, label }) => (
          <Button
            key={value}
            label={label}
            kind={theme === value ? "primary" : "tonal"}
            onPress={() => {
              setTheme(value);
              setOpen(false);
            }}
          />
        ))}
      </Sheet>
    </>
  );
}

/** The bar above the four tabs. */
export function TabHeader() {
  const c = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useUser();
  const profile = useQuery(profileQueryOptions(user?.id));
  const unread = useQuery(notificationsQueryOptions(user?.id)).data?.unreadCount ?? 0;
  return (
    <Row
      between
      style={{
        paddingTop: insets.top + 8,
        paddingBottom: 8,
        paddingHorizontal: 16,
        backgroundColor: c.background,
      }}
    >
      <Brand />
      <Row>
        <IconButton
          icon={Bell}
          badge={unread}
          label={unread ? `Notifications, ${unread} unread` : "Notifications"}
          onPress={() => router.push("/notifications")}
        />
        <ThemeButton />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profile"
          onPress={() => router.navigate("/profile")}
        >
          <Avatar
            name={(profile.data?.handle ?? user?.name ?? "Splinzu").replace(/^@/, "")}
            photo={profile.data?.avatar ?? user?.image}
            size={44}
          />
        </Pressable>
      </Row>
    </Row>
  );
}

/** The bar on pages opened from a tab. */
export function PageHeader({
  title,
  subtitle,
  onBack,
  children,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  children?: ReactNode;
}) {
  const c = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <Row
      gap={12}
      style={{
        paddingTop: insets.top + 8,
        paddingBottom: 8,
        paddingHorizontal: 16,
        backgroundColor: c.background,
      }}
    >
      <IconButton
        icon={ArrowLeft}
        label="Back"
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace("/")))}
      />
      <View style={{ flex: 1 }}>
        <Title numberOfLines={1}>{title}</Title>
        {subtitle && (
          <T size={12} color="mutedForeground" numberOfLines={1}>
            {subtitle}
          </T>
        )}
      </View>
      {children}
    </Row>
  );
}
