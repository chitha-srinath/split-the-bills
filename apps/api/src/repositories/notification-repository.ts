import mongoose, { type Model } from "mongoose";
import {
  NOTIFICATION_TYPES,
  type AppNotification,
  type NotificationData,
  type NotificationType,
} from "@bill-splitter/core";

interface NotificationDocument {
  userId: string;
  type: NotificationType;
  data: NotificationData;
  key?: string;
  readAt: Date | null;
  createdAt: Date;
}

const schema = new mongoose.Schema<NotificationDocument>(
  {
    userId: { type: String, required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    key: { type: String },
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
schema.index({ userId: 1, createdAt: -1 });
// Only the newest page is ever shown, so old notifications just expire.
schema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });
export const NotificationModel =
  (mongoose.models.Notification as Model<NotificationDocument> | undefined) ??
  mongoose.model<NotificationDocument>("Notification", schema);

export const NOTIFICATION_PAGE = 50;
/** Kept per person, so nobody can fill the shared database by causing notifications. */
export const MAX_NOTIFICATIONS = 100;

export interface NotificationRepository {
  /**
   * One notification per recipient, in a single write. With a `key`, it takes the place of each
   * recipient's earlier one with that key, so repeats can't fill their list.
   */
  create(
    items: { userId: string; data: NotificationData; key?: string }[],
    type: NotificationType,
  ): Promise<void>;
  /** The newest NOTIFICATION_PAGE notifications and the total unread count. */
  list(userId: string): Promise<{ notifications: AppNotification[]; unreadCount: number }>;
  /** Marks the given ids read (or every unread one when ids is omitted), limited to those created at or before `before`. */
  markRead(userId: string, ids?: string[], before?: Date): Promise<void>;
}

export class MongooseNotificationRepository implements NotificationRepository {
  async create(
    items: { userId: string; data: NotificationData; key?: string }[],
    type: NotificationType,
  ) {
    if (items.length === 0) return;
    const [first] = await NotificationModel.insertMany(items.map((item) => ({ ...item, type })));
    const replaced = items.flatMap(({ userId, key }) => (key ? [{ userId, key }] : []));
    // Add, then remove only older ones: a failure or two changes at once never leave the person with none.
    if (replaced.length > 0)
      await NotificationModel.deleteMany({ $or: replaced, _id: { $lt: first!._id } }).exec();
    const extra = await NotificationModel.aggregate<{ _id: mongoose.Types.ObjectId }>([
      { $match: { userId: { $in: items.map(({ userId }) => userId) } } },
      {
        $setWindowFields: {
          partitionBy: "$userId",
          sortBy: { createdAt: -1 },
          output: { rank: { $documentNumber: {} } },
        },
      },
      { $match: { rank: { $gt: MAX_NOTIFICATIONS } } },
      { $project: { _id: 1 } },
    ]).exec();
    if (extra.length > 0)
      await NotificationModel.deleteMany({ _id: { $in: extra.map(({ _id }) => _id) } }).exec();
  }
  async list(userId: string) {
    const [docs, unreadCount] = await Promise.all([
      NotificationModel.find({ userId })
        .sort({ createdAt: -1 })
        .limit(NOTIFICATION_PAGE)
        .lean<(NotificationDocument & { _id: unknown })[]>()
        .exec(),
      NotificationModel.countDocuments({ userId, readAt: null }).exec(),
    ]);
    return {
      notifications: docs.map((doc) => ({
        id: String(doc._id),
        type: doc.type,
        data: doc.data,
        read: doc.readAt !== null,
        createdAt: doc.createdAt.toISOString(),
      })),
      unreadCount,
    };
  }
  async markRead(userId: string, ids?: string[], before?: Date) {
    const scope = ids ? { _id: { $in: ids.filter((id) => mongoose.isValidObjectId(id)) } } : {};
    const cutoff = before ? { createdAt: { $lte: before } } : {};
    await NotificationModel.updateMany(
      { userId, readAt: null, ...scope, ...cutoff },
      { $set: { readAt: new Date() } },
    ).exec();
  }
}
