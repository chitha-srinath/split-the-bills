import { type AppNotification, formatCurrency, sameName } from "@bill-splitter/core";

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
    case "bill_settled":
      if (data.paidShareOf) {
        const whose = sameName(data.paidShareOf, data.fromName) ? "their" : `${data.paidShareOf}'s`;
        return `${data.fromName} marked ${whose} share of ${data.billTitle} as paid to you${share(data)}`;
      }
      return `${data.fromName} settled your share of ${data.billTitle}${share(data)}`;
    case "payment_reminder":
      return `${data.fromName} reminded you to settle ${data.billTitle}${share(data)}`;
  }
}

const share = ({ amount, currency }: AppNotification["data"]) =>
  amount === undefined ? "" : ` ${formatCurrency(amount, currency)}`;
