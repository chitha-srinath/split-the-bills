import { Tabs } from "expo-router";
import { ChartColumn, LayoutGrid, User, Users, type LucideIcon } from "lucide-react-native";
import type { ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TAB_BAR_HEIGHT, TabHeader, TabIcon } from "../../components/header";
import { fonts, useColors } from "../../theme";

const icon = (Icon: LucideIcon) =>
  function TabBarIcon({ color, focused }: { color: ColorValue; focused: boolean }) {
    return <TabIcon icon={Icon} on={focused} color={color} />;
  };

export default function TabsLayout() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        header: () => <TabHeader />,
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.mutedForeground,
        tabBarStyle: {
          height: TAB_BAR_HEIGHT + insets.bottom,
          paddingHorizontal: 16,
          backgroundColor: c.card,
          borderTopColor: c.containerHigh,
        },
        tabBarItemStyle: { paddingVertical: 6 },
        tabBarLabelStyle: { fontFamily: fonts.body["500"], fontSize: 12, lineHeight: 16 },
        tabBarHideOnKeyboard: true,
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Groups", tabBarIcon: icon(LayoutGrid) }} />
      <Tabs.Screen name="stats" options={{ title: "Stats", tabBarIcon: icon(ChartColumn) }} />
      <Tabs.Screen name="friends" options={{ title: "Friends", tabBarIcon: icon(Users) }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: icon(User) }} />
    </Tabs>
  );
}
