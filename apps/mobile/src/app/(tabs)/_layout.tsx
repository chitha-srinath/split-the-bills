import { Tabs } from "expo-router";
import { ChartColumn, LayoutGrid, User, Users, type LucideIcon } from "lucide-react-native";
import type { ColorValue } from "react-native";
import { TabHeader } from "../../components/header";
import { fonts, useColors } from "../../theme";

const icon = (Icon: LucideIcon) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Icon size={22} color={color as string} />;
  };

export default function TabsLayout() {
  const c = useColors();
  return (
    <Tabs
      screenOptions={{
        header: () => <TabHeader />,
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.mutedForeground,
        tabBarStyle: { backgroundColor: c.card, borderTopColor: c.containerHigh },
        tabBarLabelStyle: { fontFamily: fonts.body["600"], fontSize: 11 },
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
