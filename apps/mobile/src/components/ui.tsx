import { initials } from "@bill-splitter/core";
import { Check, ChevronDown, X, type LucideIcon } from "lucide-react-native";
import { useState, type ReactNode, type Ref } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextInputInstance,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fonts, tint, useColors, type Colors, type Weight } from "../theme";

type ColorName = keyof Colors;

/** All text: the brand fonts, theme colours, and the phone's own text size setting. */
export function T({
  size = 14,
  weight = "400",
  color = "foreground",
  font = "body",
  center,
  style,
  ...props
}: TextProps & {
  size?: number;
  weight?: Weight;
  color?: ColorName;
  font?: keyof typeof fonts;
  center?: boolean;
}) {
  const c = useColors();
  return (
    <Text
      {...props}
      style={[
        {
          fontFamily: fonts[font][weight],
          fontSize: size,
          lineHeight: Math.round(size * 1.4),
          color: c[color],
        },
        center && { textAlign: "center" },
        style,
      ]}
    />
  );
}

export const Title = (props: Parameters<typeof T>[0]) => (
  <T accessibilityRole="header" font="display" weight="700" size={20} {...props} />
);
/** Shrinks to stay on one line. */
export const Amount = (props: Parameters<typeof T>[0]) => (
  <T font="mono" weight="500" numberOfLines={1} adjustsFontSizeToFit {...props} />
);
export const ErrorText = ({ children }: { children?: ReactNode }) =>
  children ? (
    <T
      color="destructive"
      weight="600"
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
    >
      {children}
    </T>
  ) : null;
export const StatusText = ({ children }: { children?: ReactNode }) =>
  children ? (
    <T color="success" weight="600" accessibilityLiveRegion="polite">
      {children}
    </T>
  ) : null;

export const Row = ({
  gap = 8,
  between,
  wrap,
  style,
  children,
}: {
  gap?: number;
  between?: boolean;
  wrap?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) => (
  <View
    style={[
      { flexDirection: "row", alignItems: "center", gap },
      between && { justifyContent: "space-between" },
      wrap && { flexWrap: "wrap" },
      style,
    ]}
  >
    {children}
  </View>
);

export function Card({
  tone = "containerLow",
  style,
  children,
}: {
  tone?: ColorName;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const c = useColors();
  return (
    <View
      style={[
        {
          backgroundColor: c[tone],
          borderColor: tint(c.border, 0.5),
          borderWidth: 1,
          borderRadius: 24,
          padding: 16,
          gap: 12,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

type Kind = "primary" | "tonal" | "card" | "danger" | "dangerOutline" | "onPrimary" | "text";

export function Button({
  label,
  onPress,
  kind = "tonal",
  icon: Icon,
  disabled,
  busy,
  small,
  grow,
  accessibilityLabel,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: Kind;
  icon?: LucideIcon;
  disabled?: boolean;
  busy?: boolean;
  small?: boolean;
  /** Share the row evenly. */
  grow?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const [background, text] = {
    primary: [c.primary, c.primaryForeground],
    tonal: [c.containerHigh, c.foreground],
    card: [c.card, c.foreground],
    danger: [tint(c.destructive, 0.15), c.destructive],
    dangerOutline: ["transparent", c.destructive],
    onPrimary: ["#00000033", c.primaryForeground],
    text: ["transparent", c.primary],
  }[kind] as [string, string];
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      hitSlop={small ? 4 : 0}
      style={({ pressed }) => [
        {
          minHeight: small ? 40 : 48,
          paddingHorizontal: small ? 14 : 20,
          paddingVertical: 8,
          borderRadius: 999,
          backgroundColor: background,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          opacity: off ? 0.55 : pressed ? 0.75 : 1,
        },
        kind === "dangerOutline" && { borderWidth: 1, borderColor: c.destructive },
        grow && { flex: 1 },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={text} />
      ) : (
        Icon && <Icon size={small ? 16 : 18} color={text} />
      )}
      <T size={small ? 13 : 14} weight="600" center style={{ color: text, flexShrink: 1 }}>
        {label}
      </T>
    </Pressable>
  );
}

export function IconButton({
  icon: Icon,
  label,
  onPress,
  disabled,
  tone = "container",
  color = "foreground",
  badge = 0,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: ColorName;
  color?: ColorName;
  badge?: number;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: c[tone],
        opacity: disabled ? 0.5 : pressed ? 0.7 : 1,
      })}
    >
      <Icon size={20} color={c[color]} />
      {badge > 0 && (
        <View
          style={{
            position: "absolute",
            top: -2,
            right: -2,
            minWidth: 20,
            height: 20,
            borderRadius: 10,
            paddingHorizontal: 4,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: c.primary,
          }}
        >
          <T size={10} weight="600" color="primaryForeground" allowFontScaling={false}>
            {badge > 9 ? "9+" : badge}
          </T>
        </View>
      )}
    </Pressable>
  );
}

/** One choice out of a few, all visible. */
export function Chips<V extends string>({
  options,
  value,
  onChange,
  label,
  even,
}: {
  options: readonly { value: V; label: string; icon?: LucideIcon }[];
  value: V;
  onChange: (value: V) => void;
  label: string;
  /** Equal widths on one line, like tabs. */
  even?: boolean;
}) {
  const c = useColors();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{ flexDirection: "row", flexWrap: even ? "nowrap" : "wrap", gap: 8 }}
    >
      {options.map(({ value: option, label: text, icon: Icon }) => {
        const on = option === value;
        return (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityLabel={text}
            accessibilityState={{ checked: on }}
            onPress={() => onChange(option)}
            style={{
              minHeight: 44,
              flex: even ? 1 : undefined,
              paddingHorizontal: even ? 6 : 16,
              borderRadius: 999,
              flexDirection: "row",
              gap: 6,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: on ? c.primary : c.container,
            }}
          >
            {Icon && <Icon size={16} color={on ? c.primaryForeground : c.foreground} />}
            <T size={13} weight="600" center color={on ? "primaryForeground" : "foreground"}>
              {text}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Input({ style, ...props }: TextInputProps & { ref?: Ref<TextInputInstance> }) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor={c.mutedForeground}
      {...props}
      onFocus={(event) => {
        setFocused(true);
        props.onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        props.onBlur?.(event);
      }}
      style={[
        {
          minHeight: 48,
          borderRadius: 16,
          borderWidth: focused ? 2 : 1,
          borderColor: focused ? c.primary : c.input,
          backgroundColor: c.containerLow,
          color: c.foreground,
          paddingHorizontal: 16,
          paddingVertical: 10,
          fontFamily: fonts.body["400"],
          fontSize: 16,
          opacity: props.editable === false ? 0.5 : 1,
        },
        style,
      ]}
    />
  );
}

export const Label = ({ children }: { children: ReactNode }) => (
  <T size={12} weight="500" color="mutedForeground">
    {children}
  </T>
);

export const Field = ({
  label,
  style,
  ...props
}: Parameters<typeof Input>[0] & { label: string }) => (
  <View style={[{ gap: 4 }, style as StyleProp<ViewStyle>]}>
    <Label>{label}</Label>
    <Input accessibilityLabel={label} {...props} />
  </View>
);

/** A pop-up from the bottom; Android Back and a tap outside close it. */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={open}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={{ position: "absolute", inset: 0, backgroundColor: "#00000066" }}
        />
        <View
          accessibilityViewIsModal
          style={{
            maxHeight: "88%",
            backgroundColor: c.background,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingTop: 16,
          }}
        >
          <Row between style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
            <View style={{ flex: 1 }}>
              <Title>{title}</Title>
              {description && <T color="mutedForeground">{description}</T>}
            </View>
            <IconButton icon={X} label="Close" onPress={onClose} />
          </Row>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 20, paddingBottom: 24 + insets.bottom, gap: 12 }}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** A long list of choices, picked from a sheet. */
export function Select<V extends string>({
  label,
  value,
  options,
  onChange,
  compact,
  showLabel = true,
  color = "foreground",
}: {
  label: string;
  value: V;
  options: readonly { value: V; label: string }[];
  onChange: (value: V) => void;
  /** A small pill that shows only the value itself. */
  compact?: boolean;
  showLabel?: boolean;
  color?: ColorName;
}) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const picked = options.find((option) => option.value === value);
  return (
    <View style={{ gap: 4, flex: compact ? undefined : 1 }}>
      {showLabel && !compact && <Label>{label}</Label>}
      <Pressable
        accessibilityRole="combobox"
        accessibilityLabel={label}
        accessibilityValue={{ text: picked?.label ?? "" }}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        style={{
          minHeight: compact ? 44 : 48,
          paddingHorizontal: compact ? 12 : 16,
          borderRadius: compact ? 999 : 16,
          borderWidth: compact ? 0 : 1,
          borderColor: c.input,
          backgroundColor: compact ? "transparent" : c.containerLow,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 4,
        }}
      >
        <T
          size={compact ? 13 : 15}
          weight={compact ? "600" : "400"}
          color={color}
          numberOfLines={1}
          style={{ flexShrink: 1 }}
        >
          {compact ? value : (picked?.label ?? "")}
        </T>
        <ChevronDown size={16} color={c[color]} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        {options.map((option) => (
          <Pressable
            key={option.value}
            accessibilityRole="menuitemradio"
            accessibilityState={{ checked: option.value === value }}
            onPress={() => {
              setOpen(false);
              onChange(option.value);
            }}
            style={{
              minHeight: 48,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <T size={16} weight={option.value === value ? "600" : "400"} style={{ flexShrink: 1 }}>
              {option.label}
            </T>
            {option.value === value && <Check size={20} color={c.primary} />}
          </Pressable>
        ))}
      </Sheet>
    </View>
  );
}

/** A person's photo, or their initials without one. */
export function Avatar({
  name,
  photo,
  size = 40,
  text = initials(name),
}: {
  name: string;
  photo?: string | null;
  size?: number;
  text?: string;
}) {
  const c = useColors();
  const [broken, setBroken] = useState<string>();
  const shape = { width: size, height: size, borderRadius: size / 2 };
  if (photo && photo !== broken)
    return (
      <Image
        source={{ uri: photo }}
        onError={() => setBroken(photo)}
        style={shape}
        accessibilityIgnoresInvertColors
      />
    );
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={[
        shape,
        { backgroundColor: c.surfaceVariant, alignItems: "center", justifyContent: "center" },
      ]}
    >
      <T size={size * 0.36} weight="600" color="mutedForeground" allowFontScaling={false}>
        {text}
      </T>
    </View>
  );
}

export function IconTile({
  icon: Icon,
  size = 56,
  tone = "containerHigh",
  color = "primary",
}: {
  icon: LucideIcon;
  size?: number;
  tone?: ColorName;
  color?: ColorName;
}) {
  const c = useColors();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.29,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: c[tone],
      }}
    >
      <Icon size={size / 2} color={c[color]} />
    </View>
  );
}

/** A scrolling page that keeps the focused field above the keyboard. */
export function Screen({
  children,
  onRefresh,
  footer,
  top,
}: {
  children: ReactNode;
  /** Pull down to refresh. */
  onRefresh?: () => Promise<unknown>;
  /** Stays in place under the scrolling part. */
  footer?: ReactNode;
  /** The page has no header of its own, so it starts below the status bar. */
  top?: boolean;
}) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={{ flex: 1, backgroundColor: c.background, paddingTop: top ? insets.top : 0 }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: 16,
          paddingBottom: 32 + (footer ? 0 : insets.bottom),
          gap: 16,
          flexGrow: 1,
        }}
        refreshControl={
          onRefresh && (
            <RefreshControl
              refreshing={refreshing}
              colors={[c.primary]}
              progressBackgroundColor={c.card}
              tintColor={c.primary}
              onRefresh={() => {
                setRefreshing(true);
                void onRefresh().finally(() => setRefreshing(false));
              }}
            />
          )
        }
      >
        {children}
      </ScrollView>
      {footer && (
        <View
          style={{
            padding: 16,
            paddingBottom: 12 + insets.bottom,
            gap: 10,
            borderTopWidth: 1,
            borderTopColor: c.containerHigh,
            backgroundColor: c.card,
          }}
        >
          {footer}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

/** Asks before something that can't easily be undone. */
export const confirm = (title: string, message: string, action: string, destructive = false) =>
  new Promise<boolean>((resolve) =>
    Alert.alert(
      title,
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        {
          text: action,
          style: destructive ? "destructive" : "default",
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
