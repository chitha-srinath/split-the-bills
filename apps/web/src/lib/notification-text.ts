import type { AppNotification } from "@bill-splitter/core";

/** One sentence per notification type. */
export function notificationText({ type, data }: AppNotification): string {
  switch (type) {
    case "friend_request":
      return `${data.fromName} sent you a friend request`;
    case "friend_accepted":
      return `${data.fromName} accepted your friend request`;
    case "added_to_group":
      return `${data.fromName} added you to ${data.groupName}`;
    case "bill_added":
      return `New bill in ${data.groupName}: ${data.billTitle}`;
  }
}
