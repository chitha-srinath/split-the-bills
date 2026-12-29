import { profileLink, shareLinkForToken, type Bill } from "@bill-splitter/core";
import * as Clipboard from "expo-clipboard";
import { Check, Copy, QrCode, Send, Share2 } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Share, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { encode } from "uqr";
import { useShareBill } from "../lib/api";
import { WEB_ORIGIN } from "../lib/config";
import { QR_COLOR, useColors } from "../theme";
import { Button, ErrorText, REST_SHADOW, Row, Sheet, StatusText, T } from "./ui";

/** Always dark on white, whatever the theme: cameras need the contrast. */
function QrCodeView({ value }: { value: string }) {
  const { size, path } = useMemo(() => {
    // The 4-module border is the quiet zone scanners need to find the code.
    const { data } = encode(value, { border: 4 });
    const squares = data.flatMap((row, y) =>
      row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : [])),
    );
    return { size: data.length, path: squares.join("") };
  }, [value]);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`QR code for ${value}`}
      style={{ alignSelf: "center", backgroundColor: "#fff", borderRadius: 20, padding: 8 }}
    >
      <Svg width={240} height={240} viewBox={`0 0 ${size} ${size}`}>
        <Path d={path} fill={QR_COLOR} />
      </Svg>
    </View>
  );
}

function LinkBody({ link, message }: { link: string; message: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <QrCodeView value={link} />
      <T font="mono" size={12} center color="mutedForeground" selectable>
        {link}
      </T>
      <Row>
        <Button
          grow
          kind="primary"
          icon={copied ? Check : Copy}
          label={copied ? "Link copied" : "Copy link"}
          onPress={() => void Clipboard.setStringAsync(link).then(setCopied)}
        />
        <Button
          grow
          icon={Send}
          label="Send"
          onPress={() => void Share.share({ message: `${message} ${link}` })}
        />
      </Row>
    </>
  );
}

/** Creates a public read-only link for a bill; nothing is shared until "Create link" is pressed. */
export function ShareBillButton({ bill }: { bill: Pick<Bill, "id" | "title" | "shareToken"> }) {
  const c = useColors();
  const share = useShareBill();
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState(bill.shareToken ?? null);
  const [stopped, setStopped] = useState(false);
  const link = shareLinkForToken(token, WEB_ORIGIN);
  const change = (enabled: boolean) =>
    share.mutate(
      { billId: bill.id, enabled },
      {
        onSuccess: (updated) => {
          setToken(enabled ? (updated.shareToken ?? null) : null);
          setStopped(!enabled);
        },
      },
    );
  return (
    <>
      <Button
        small
        icon={Share2}
        label="Share bill"
        style={{ backgroundColor: c.containerHigh }}
        onPress={() => {
          setOpen(true);
          if (share.isPending) return;
          share.reset();
          setStopped(false);
          // Another sheet for this bill may have stopped sharing.
          setToken(bill.shareToken ?? null);
        }}
      />
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={bill.title}
        description="Anyone with the link can see who owes what. They can't change anything."
      >
        {link ? (
          <>
            <LinkBody link={link} message={`${bill.title} on Splinzu:`} />
            <Button
              kind="danger"
              label="Stop sharing"
              busy={share.isPending}
              onPress={() => change(false)}
            />
            <ErrorText>
              {share.isError &&
                "Couldn't stop sharing. The link may still work, so please try again."}
            </ErrorText>
          </>
        ) : stopped ? (
          <StatusText>Sharing stopped.</StatusText>
        ) : (
          <>
            <ErrorText>
              {share.isError && `Couldn't create a link: ${share.error.message}`}
            </ErrorText>
            <Button
              kind="primary"
              label={
                share.isPending ? "Creating link…" : share.isError ? "Try again" : "Create link"
              }
              busy={share.isPending}
              onPress={() => change(true)}
            />
          </>
        )}
      </Sheet>
    </>
  );
}

/** A QR code friends scan to add you by your @handle. */
export function ShareProfileButton({ handle }: { handle: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        small
        kind="card"
        icon={QrCode}
        label="Share"
        style={{ boxShadow: REST_SHADOW }}
        onPress={() => setOpen(true)}
      />
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={handle}
        description="Friends can scan this code or open the link to add you on Splinzu."
      >
        <LinkBody link={profileLink(handle, WEB_ORIGIN)} message="Add me on Splinzu:" />
      </Sheet>
    </>
  );
}
