import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import {
  ArrowLeft,
  Bell,
  ChartColumn,
  LayoutGrid,
  Moon,
  Sun,
  User,
  Users,
  type LucideIcon,
} from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Image, Pressable, View, type ColorValue } from "react-native";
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

export function ThemeButton({ small }: { small?: boolean }) {
  const dark = useIsDark();
  const theme = themeStore.use();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        small={small}
        icon={dark ? Sun : Moon}
        iconSize={small ? 16 : 18}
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

export function NotificationsButton({ small }: { small?: boolean }) {
  const router = useRouter();
  const user = useUser();
  const unread = useQuery(notificationsQueryOptions(user?.id)).data?.unreadCount ?? 0;
  return (
    <IconButton
      small={small}
      icon={Bell}
      badge={unread}
      label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      onPress={() => router.push("/notifications")}
    />
  );
}

/** The bar above the four tabs. */
export function TabHeader() {
  const c = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useUser();
  const profile = useQuery(profileQueryOptions(user?.id));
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
        <NotificationsButton />
        <ThemeButton />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profile"
          hitSlop={2}
          onPress={() => router.navigate("/profile")}
        >
          <Avatar
            name={(profile.data?.handle ?? user?.name ?? "Splinzu").replace(/^@/, "")}
            photo={profile.data?.avatar ?? user?.image}
            size={40}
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
  brand,
  theme = true,
  large,
  divider,
  children,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  /** Shows the logo; the page then says its title itself. */
  brand?: boolean;
  theme?: boolean;
  /** Bigger buttons, on the pages with a form. */
  large?: boolean;
  divider?: boolean;
  children?: ReactNode;
}) {
  const c = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <Row
      gap={large ? 12 : 8}
      style={{
        paddingTop: insets.top + 8,
        paddingBottom: 8,
        paddingHorizontal: 16,
        minHeight: insets.top + 58,
        backgroundColor: c.background,
        borderBottomWidth: divider ? 1 : 0,
        borderBottomColor: c.containerHigh,
      }}
    >
      <IconButton
        small={!large}
        icon={ArrowLeft}
        label="Back"
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace("/")))}
      />
      <View style={{ flex: 1 }}>
        {brand ? (
          <Brand />
        ) : (
          <>
            <Title numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
              {title}
            </Title>
            {subtitle && (
              <T size={12} weight="500" color="mutedForeground" numberOfLines={1}>
                {subtitle}
              </T>
            )}
          </>
        )}
      </View>
      {children}
      {theme && <ThemeButton small={!large} />}
    </Row>
  );
}

/** A tab's icon, filled in for the open tab. The chart is open lines, so it gets thicker instead. */
export const TabIcon = ({
  icon: Icon,
  on,
  color,
}: {
  icon: LucideIcon;
  on: boolean;
  color: ColorValue;
}) => (
  <Icon
    size={22}
    color={color as string}
    fill={on && Icon !== ChartColumn ? (color as string) : "none"}
    strokeWidth={on && Icon === ChartColumn ? 3 : 2}
  />
);

/** The height of the tab bar above the phone's own navigation area. */
export const TAB_BAR_HEIGHT = 66;

const TABS = [
  { href: "/", label: "Groups", icon: LayoutGrid },
  { href: "/stats", label: "Stats", icon: ChartColumn },
  { href: "/friends", label: "Friends", icon: Users },
  { href: "/profile", label: "Profile", icon: User },
] as const;

/** The tab bar again, for the group pages: they open on top of the tabs but belong to "Groups". */
export function GroupsTabBar() {
  const c = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: "row",
        paddingHorizontal: 16,
        paddingBottom: insets.bottom,
        borderTopWidth: 1,
        borderTopColor: c.containerHigh,
        backgroundColor: c.card,
      }}
    >
      {TABS.map(({ href, label, icon }) => {
        const on = href === "/";
        const color = on ? "primary" : "mutedForeground";
        return (
          <Pressable
            key={href}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            onPress={() => router.dismissTo(href)}
            style={{
              flex: 1,
              minHeight: TAB_BAR_HEIGHT,
              // Lines the labels up with the main tab bar's.
              paddingTop: 4,
              gap: 4,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <TabIcon icon={icon} on={on} color={c[color]} />
            <T size={12} color={color}>
              {label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}
