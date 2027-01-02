// Plain web controls in place of the phone's, so a screen test can read and press them.
import type { ReactNode } from "react";

type Props = { children?: ReactNode; footer?: ReactNode };
const Box = ({ children, footer }: Props) => (
  <div>
    {children}
    {footer}
  </div>
);
export const NoIcon = () => null;

const TextInput = (props: {
  label?: string;
  accessibilityLabel?: string;
  error?: string;
  value: string;
  editable?: boolean;
  onChangeText: (text: string) => void;
}) => (
  <div>
    <input
      aria-label={props.label ?? props.accessibilityLabel}
      value={props.value}
      disabled={props.editable === false}
      onChange={(event) => props.onChangeText(event.target.value)}
    />
    {props.error}
  </div>
);
const Button = (props: {
  label: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
}) => (
  <button
    aria-label={props.accessibilityLabel}
    disabled={props.disabled || props.busy}
    onClick={props.onPress}
  >
    {props.label}
  </button>
);

export const reactNative = {
  Platform: { OS: "android" },
  Image: NoIcon,
  Pressable: Box,
  TextInput,
  View: Box,
};
export const ui = {
  Amount: Box,
  Card: Box,
  ErrorText: Box,
  Label: Box,
  Row: Box,
  Screen: Box,
  T: Box,
  Title: Box,
  Avatar: NoIcon,
  Pill: NoIcon,
  Select: NoIcon,
  Button,
  TextLink: Button,
  Field: TextInput,
  Input: TextInput,
  REST_SHADOW: "",
};
