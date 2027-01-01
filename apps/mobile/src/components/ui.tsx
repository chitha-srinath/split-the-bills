import { initials } from "@bill-splitter/core";
import { Check, ChevronDown, X, type LucideIcon } from "lucide-react-native";
import { useState, type ReactNode, type Ref } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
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

/** The design's line heights; any other size gets 1.4 times itself. */
const LINE_HEIGHTS: Record<number, number> = { 12: 16, 20: 26, 24: 30, 32: 36 };

/** Small controls keep the drawn size of the design but react to touches in a 44-point area. */
const slop = (height: number) => ({
  top: (44 - height) / 2,
  bottom: (44 - height) / 2,
  left: 2,
  right: 2,
});

/** All text: the brand fonts, theme colours, and the phone's own text size setting. */
export function T({
  size = 14,
  weight = size === 12 ? "500" : "400",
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
          lineHeight: LINE_HEIGHTS[size] ?? Math.round(size * 1.4),
          color: c[color],
        },
        // Only the big balances use the heaviest weight; Stitch sets those tighter.
        weight === "800" && { letterSpacing: -0.64 },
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

/** The faint shadow under plain cards and small white buttons. */
export const REST_SHADOW = "0 1px 2px rgba(28,28,24,0.04), 0 4px 12px rgba(28,28,24,0.04)";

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
          boxShadow:
            tone === "card"
              ? "0 2px 6px rgba(28,28,24,0.05), 0 10px 24px -4px rgba(28,28,24,0.08)"
              : REST_SHADOW,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** A titled part of a page. */
export const Section = ({
  title,
  gap = 8,
  action,
  children,
}: {
  title: string;
  gap?: number;
  /** Sits at the end of the title's line. */
  action?: ReactNode;
  children: ReactNode;
}) => (
  <View style={{ gap }}>
    <Row between>
      <Title size={16}>{title}</Title>
      {action}
    </Row>
    {children}
  </View>
);

/** A small text link. */
export function TextLink({
  label,
  onPress,
  color = "mutedForeground",
  disabled,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  color?: ColorName;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={14}
      style={{ justifyContent: "center" }}
    >
      {/* Solid grey, not faded, so a countdown in the label stays readable. */}
      <T size={12} weight="500" color={disabled ? "mutedForeground" : color}>
        {label}
      </T>
    </Pressable>
  );
}

type Kind =
  | "primary"
  | "tonal"
  | "card"
  | "danger"
  | "dangerOutline"
  | "onPrimary"
  | "text"
  | "quiet";

export function Button({
  label,
  onPress,
  kind = "tonal",
  icon: Icon,
  iconAfter,
  disabled,
  busy,
  small,
  tiny,
  grow,
  iconColor,
  iconSize,
  accessibilityLabel,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: Kind;
  icon?: LucideIcon;
  /** Puts the icon behind the label, for "go on" actions. */
  iconAfter?: boolean;
  disabled?: boolean;
  busy?: boolean;
  small?: boolean;
  /** The smallest pill, for actions inside a list row. */
  tiny?: boolean;
  /** Share the row evenly. */
  grow?: boolean;
  iconColor?: ColorName;
  iconSize?: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const [background, text] = {
    primary: [c.primary, c.primaryForeground],
    tonal: [c.container, c.foreground],
    card: [c.card, c.foreground],
    // Stitch: the text-only pills are palest, with a brighter red.
    danger: !tiny
      ? [c.destructiveContainer, c.onDestructiveContainer]
      : Icon
        ? [tint(c.destructiveContainer, 0.7), c.onDestructiveContainer]
        : [tint(c.destructiveContainer, 0.5), c.destructive],
    dangerOutline: ["transparent", c.destructive],
    onPrimary: ["#00000033", c.primaryForeground],
    text: ["transparent", c.primary],
    quiet: ["transparent", c.mutedForeground],
  }[kind] as [string, string];
  const off = disabled || busy;
  const compact = small || tiny;
  const height = tiny ? 24 : small ? 32 : 44;
  const image = busy ? (
    <ActivityIndicator size="small" color={text} />
  ) : (
    Icon && <Icon size={iconSize ?? (compact ? 16 : 18)} color={iconColor ? c[iconColor] : text} />
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      hitSlop={slop(height)}
      style={({ pressed }) => [
        {
          minHeight: height,
          paddingHorizontal: tiny ? 12 : small || grow ? 16 : 24,
          paddingVertical: compact ? 4 : 8,
          borderRadius: 999,
          backgroundColor: background,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: iconAfter && !compact ? 8 : 4,
          opacity: off ? 0.55 : pressed ? 0.75 : 1,
        },
        kind === "dangerOutline" && { borderWidth: 1, borderColor: c.destructive },
        kind === "card" && { borderWidth: 1, borderColor: tint(c.border, 0.5) },
        grow && { flex: 1 },
        style,
      ]}
    >
      {!iconAfter && image}
      <T
        size={compact ? 12 : 14}
        weight={compact ? "500" : "600"}
        center
        style={{ color: text, flexShrink: 1 }}
      >
        {label}
      </T>
      {iconAfter && image}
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
  small,
  tiny,
  iconSize,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: ColorName;
  color?: ColorName;
  badge?: number;
  /** For the bar on top of a page; still a 44-point touch target. */
  small?: boolean;
  /** Inside a list row or a sheet's title. */
  tiny?: boolean;
  iconSize?: number;
}) {
  const c = useColors();
  const size = tiny ? 32 : small ? 36 : 40;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={(44 - size) / 2}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: c[tone],
        opacity: disabled ? 0.5 : pressed ? 0.7 : 1,
      })}
    >
      <Icon size={iconSize ?? (size < 40 ? 18 : 20)} color={c[color]} />
      {badge > 0 && (
        <View
          style={{
            position: "absolute",
            top: -4,
            right: -4,
            minWidth: 16,
            height: 16,
            borderRadius: 8,
            paddingHorizontal: 4,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: c.destructive,
          }}
        >
          <T size={12} color="background" allowFontScaling={false}>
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
  tiny,
  flat,
}: {
  options: readonly { value: V; label: string; icon?: LucideIcon }[];
  value: V;
  onChange: (value: V) => void;
  label: string;
  /** Equal widths in one joined switch, like tabs. */
  even?: boolean;
  tiny?: boolean;
  /** Tinted instead of outlined, on a white card. */
  flat?: boolean;
}) {
  const c = useColors();
  const plain = even || flat;
  const height = (tiny ? 24 : 32) + (plain ? 0 : 2);
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[
        { flexDirection: "row", flexWrap: "wrap", gap: tiny ? 4 : options.length > 3 ? 6 : 8 },
        even && {
          flexWrap: "nowrap",
          gap: 4,
          padding: 4,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: tint(c.border, 0.4),
          backgroundColor: c.container,
        },
      ]}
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
            hitSlop={slop(height)}
            style={{
              minHeight: height,
              flex: even ? 1 : undefined,
              paddingHorizontal: even ? 6 : tiny ? 12 : 16,
              borderRadius: 999,
              flexDirection: "row",
              gap: 4,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: plain ? 0 : 1,
              borderColor: on ? c.primary : tint(c.border, 0.5),
              backgroundColor: on ? c.primary : even ? "transparent" : flat ? c.container : c.card,
              boxShadow: on || plain || tiny ? undefined : REST_SHADOW,
            }}
          >
            {Icon && <Icon size={16} color={on ? c.primaryForeground : c.foreground} />}
            <T size={12} center color={on ? "primaryForeground" : "foreground"}>
              {text}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A purple text cursor; Android and iOS name it differently. */
export const cursorColors = (c: Colors) =>
  Platform.OS === "ios"
    ? { selectionColor: c.primary }
    : { cursorColor: c.primary, selectionHandleColor: c.primary };

export function Input({ style, ...props }: TextInputProps & { ref?: Ref<TextInputInstance> }) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor={c.mutedForeground}
      {...cursorColors(c)}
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
          minHeight: 46,
          borderRadius: 16,
          borderWidth: focused ? 2 : 1,
          borderColor: focused ? c.primary : c.input,
          backgroundColor: c.containerLow,
          color: c.foreground,
          paddingHorizontal: 16,
          paddingVertical: 10,
          fontFamily: fonts.body["400"],
          fontSize: 14,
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
  error,
  style,
  inputStyle,
  ...props
}: Parameters<typeof Input>[0] & {
  label: string;
  error?: string;
  inputStyle?: TextInputProps["style"];
}) => (
  <View style={[{ gap: 4 }, style as StyleProp<ViewStyle>]}>
    <Label>{label}</Label>
    <Input accessibilityLabel={label} style={inputStyle} {...props} />
    <ErrorText>{error}</ErrorText>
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
          style={{ position: "absolute", inset: 0, backgroundColor: "#322b428c" }}
        />
        <View
          accessibilityViewIsModal
          style={{
            maxHeight: "88%",
            backgroundColor: c.card,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingTop: 8,
          }}
        >
          <View
            style={{
              width: 40,
              height: 4,
              borderRadius: 2,
              marginBottom: 12,
              alignSelf: "center",
              backgroundColor: c.border,
            }}
          />
          <Row between style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
            <View style={{ flex: 1 }}>
              <Title>{title}</Title>
              {description && <T color="mutedForeground">{description}</T>}
            </View>
            <IconButton tiny icon={X} label="Close" onPress={onClose} />
          </Row>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: 16,
              paddingBottom: 24 + insets.bottom,
              gap: 12,
            }}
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
  options: readonly { value: V; label: string; short?: string }[];
  onChange: (value: V) => void;
  /** A small pill that shows only the short name, or the value itself. */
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
        hitSlop={slop(compact ? 24 : 38)}
        style={{
          minHeight: compact ? 24 : 38,
          paddingHorizontal: 12,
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
        <T size={compact ? 12 : 14} color={color} numberOfLines={1} style={{ flexShrink: 1 }}>
          {compact ? (picked?.short ?? value) : (picked?.label ?? "")}
        </T>
        <ChevronDown size={16} color={c[color === "foreground" ? "mutedForeground" : color]} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        {options.map((option) => (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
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
      <T
        size={size < 28 ? 10 : size < 64 ? 12 : 24}
        weight="500"
        color="mutedForeground"
        allowFontScaling={false}
      >
        {text}
      </T>
    </View>
  );
}

/** Overlapping photos; the ring is the colour of the card behind them. */
export function AvatarStack({
  names,
  photos,
  max,
  shown = max,
  size = 28,
  ring = "containerLow",
}: {
  names: readonly string[];
  photos?: readonly (string | null)[];
  /** The most people drawn without a "+N". */
  max: number;
  /** How many are drawn when there is a "+N". */
  shown?: number;
  size?: number;
  ring?: ColorName;
}) {
  const c = useColors();
  const count = names.length > max ? shown : names.length;
  const avatars = names
    .slice(0, count)
    .map((name, i) => <Avatar key={name} name={name} photo={photos?.[i]} size={size} />);
  if (names.length > count)
    avatars.push(<Avatar key="+" name="more" text={`+${names.length - count}`} size={size} />);
  return (
    <View style={{ flexDirection: "row", marginLeft: -2 }}>
      {avatars.map((avatar, i) => (
        <View
          key={avatar.key}
          style={{
            padding: 2,
            borderRadius: 999,
            // 4 px of overlap, like the website: more would cut the initials.
            marginLeft: i ? -8 : 0,
            backgroundColor: c[ring],
          }}
        >
          {avatar}
        </View>
      ))}
    </View>
  );
}

/** A small tinted label. */
export function Pill({
  label,
  color = "success",
  wide,
}: {
  label: string;
  color?: ColorName;
  wide?: boolean;
}) {
  const c = useColors();
  return (
    <View
      style={{
        borderRadius: 999,
        paddingHorizontal: wide ? 12 : 8,
        paddingVertical: 4,
        flexShrink: 1,
        backgroundColor: color === "mutedForeground" ? c.containerHigh : tint(c[color], 0.15),
      }}
    >
      <T size={12} weight="500" color={color} numberOfLines={1}>
        {label}
      </T>
    </View>
  );
}

export function IconTile({
  icon: Icon,
  size = 56,
  round,
  tone = "containerHigh",
  color = "primary",
}: {
  icon: LucideIcon;
  size?: number;
  round?: boolean;
  tone?: ColorName;
  color?: ColorName;
}) {
  const c = useColors();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * (round ? 0.5 : 0.29),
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
  gap = 16,
}: {
  children: ReactNode;
  /** Pull down to refresh. */
  onRefresh?: () => Promise<unknown>;
  /** Stays in place under the scrolling part. */
  footer?: ReactNode;
  /** The page has no header of its own, so it starts below the status bar. */
  top?: boolean;
  gap?: number;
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
          // A page header already has 8 under it.
          paddingTop: top ? 16 : 8,
          paddingBottom: 32 + (footer ? 0 : insets.bottom),
          gap,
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
