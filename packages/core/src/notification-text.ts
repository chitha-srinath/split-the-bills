import type { AppNotification } from "./types.js";
import { formatCurrency, sameName } from "./utils.js";

/** One sentence per notification type. */
export function notificationText({ type, data }: AppNotification): string {
  switch (type) {
    case "friend_request":
      return `${data.fromName} sent you a friend request`;
    case "friend_accepted":
      return `${data.fromName} accepted your friend request`;
    case "added_to_group":
      return `${data.fromName} added you to ${data.groupName}`;
    case "removed_from_group":
      return `${data.fromName} removed you from ${data.groupName}`;
    case "bill_added":
      return `New bill in ${data.groupName}: ${data.billTitle}${share(data)}`;
    case "bill_updated":
      return `${data.fromName} updated ${data.billTitle} in ${data.groupName}${share(data)}`;
    case "bill_settled": {
      const { fromName, paidShareOf, billTitle, reopened } = data;
      if (!paidShareOf && !reopened)
        return `${fromName} settled your share of ${billTitle}${share(data)}`;
      const whose = !paidShareOf
        ? "your"
        : sameName(paidShareOf, fromName)
          ? "their"
          : `${paidShareOf}'s`;
      const state = reopened ? "unpaid again" : "paid to you";
      return `${fromName} marked ${whose} share of ${billTitle} as ${state}${share(data)}`;
    }
    case "payment_reminder":
      return `${data.fromName} reminded you to settle ${data.billTitle}${share(data)}`;
  }
}

const share = ({ amount, currency }: AppNotification["data"]) =>
  amount === undefined ? "" : ` ${formatCurrency(amount, currency)}`;
