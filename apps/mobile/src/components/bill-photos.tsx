import { MAX_BILL_PHOTOS } from "@bill-splitter/core";
import { Camera, ImagePlus, X } from "lucide-react-native";
import { useState } from "react";
import { Image, Modal, Pressable, ScrollView, View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { billPhotoUrl } from "../lib/api";
import { pickPhotos, shrinkReceipts } from "../lib/image";
import { useColors } from "../theme";
import { Button, Card, ErrorText, IconButton, Pill, Row, T } from "./ui";

/** Full screen, with pinch to read the small print; a double tap resets it. */
function PhotoViewer({ uri, label, onClose }: { uri: string; label: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const start = useSharedValue({ scale: 1, x: 0, y: 0 });
  const remember = () => {
    "worklet";
    start.value = { scale: scale.value, x: x.value, y: y.value };
  };
  const reset = () => {
    "worklet";
    scale.value = withTiming(1);
    x.value = withTiming(0);
    y.value = withTiming(0);
  };
  const pinch = Gesture.Pinch()
    .onStart(remember)
    .onUpdate((event) => {
      scale.value = Math.min(6, Math.max(1, start.value.scale * event.scale));
    })
    .onEnd(() => {
      if (scale.value <= 1.05) reset();
    });
  const pan = Gesture.Pan()
    .onStart(remember)
    .onUpdate((event) => {
      if (scale.value <= 1) return;
      x.value = start.value.x + event.translationX;
      y.value = start.value.y + event.translationY;
    });
  const doubleTap = Gesture.Tap().numberOfTaps(2).onEnd(reset);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: "#000" }}>
        <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
          <Animated.Image
            source={{ uri }}
            accessibilityLabel={label}
            resizeMode="contain"
            style={[{ flex: 1 }, style]}
          />
        </GestureDetector>
        <View style={{ position: "absolute", top: insets.top + 8, right: 16 }}>
          <IconButton icon={X} label="Close photo" onPress={onClose} />
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

function Thumb({ uri, label, onRemove }: { uri: string; label: string; onRemove?: () => void }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={label}
        onPress={() => setOpen(true)}
      >
        <Image
          source={{ uri }}
          style={{ width: 64, height: 64, borderRadius: 16, backgroundColor: c.container }}
        />
      </Pressable>
      {onRemove && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${label.toLowerCase()}`}
          onPress={onRemove}
          hitSlop={10}
          style={{
            position: "absolute",
            top: 4,
            right: 4,
            width: 20,
            height: 20,
            borderRadius: 10,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#322b42cc",
          }}
        >
          <X size={12} color="#f5f1fd" />
        </Pressable>
      )}
      {open && <PhotoViewer uri={uri} label={label} onClose={() => setOpen(false)} />}
    </View>
  );
}

export const BillPhotoStrip = ({ billId, photos }: { billId: string; photos: string[] }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
    {photos.map((photoId, i) => (
      <Thumb key={photoId} uri={billPhotoUrl(billId, photoId)} label={`Receipt photo ${i + 1}`} />
    ))}
  </ScrollView>
);

/** Stored photos can be removed when editing; new ones stay on the phone until the bill is saved. */
export function BillPhotoPicker({
  billId,
  stored,
  onRemoveStored,
  added,
  onAdded,
}: {
  billId?: string;
  stored: string[];
  onRemoveStored: (photoId: string) => void;
  added: string[];
  /** Takes an update, not a list: photos picked while others are still being read must all stay. */
  onAdded: (update: (photos: string[]) => string[]) => void;
}) {
  const c = useColors();
  const upload = {
    borderRadius: 16,
    borderStyle: "dashed",
    borderColor: c.border,
    minHeight: 44,
  } as const;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const room = MAX_BILL_PHOTOS - stored.length - added.length;
  async function pick(from: "camera" | "library") {
    setError("");
    setBusy(true);
    try {
      const assets = await pickPhotos(from, room);
      if (!assets) return;
      const next = await shrinkReceipts(assets.slice(0, room));
      onAdded((photos) => [...photos, ...next].slice(0, MAX_BILL_PHOTOS - stored.length));
      if (assets.length > room) setError(`A bill can have up to ${MAX_BILL_PHOTOS} photos.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That image couldn't be added.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <Row between>
        <T font="display" weight="600" size={16} accessibilityRole="header">
          Bill photos
        </T>
        <Pill color="mutedForeground" label={`Optional · up to ${MAX_BILL_PHOTOS}`} />
      </Row>
      {stored.length + added.length > 0 && (
        <Row wrap gap={12}>
          {billId &&
            stored.map((photoId, i) => (
              <Thumb
                key={photoId}
                uri={billPhotoUrl(billId, photoId)}
                label={`Receipt photo ${i + 1}`}
                onRemove={() => onRemoveStored(photoId)}
              />
            ))}
          {added.map((uri, i) => (
            <Thumb
              key={uri}
              uri={uri}
              label={`New receipt photo ${i + 1}`}
              onRemove={() => onAdded((photos) => photos.filter((photo) => photo !== uri))}
            />
          ))}
        </Row>
      )}
      {room > 0 && (
        <Row>
          <Button
            grow
            small
            kind="card"
            iconColor="primary"
            style={upload}
            icon={Camera}
            label="Take photo"
            disabled={busy}
            onPress={() => void pick("camera")}
          />
          <Button
            grow
            small
            kind="card"
            iconColor="primary"
            style={upload}
            icon={ImagePlus}
            label="From gallery"
            disabled={busy}
            onPress={() => void pick("library")}
          />
        </Row>
      )}
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}
