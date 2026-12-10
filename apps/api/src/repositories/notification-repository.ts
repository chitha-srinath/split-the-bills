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
  readAt: Date | null;
  createdAt: Date;
}

const schema = new mongoose.Schema<NotificationDocument>(
  {
    userId: { type: String, required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
schema.index({ userId: 1, createdAt: -1 });
export const NotificationModel =
  (mongoose.models.Notification as Model<NotificationDocument> | undefined) ??
  mongoose.model<NotificationDocument>("Notification", schema);

export const NOTIFICATION_PAGE = 50;

export interface NotificationRepository {
  create(userId: string, type: NotificationType, data: NotificationData): Promise<void>;
  /** The newest NOTIFICATION_PAGE notifications and the total unread count. */
  list(userId: string): Promise<{ notifications: AppNotification[]; unreadCount: number }>;
  /** Marks the given ids read, or every unread one when ids is omitted. */
  markRead(userId: string, ids?: string[]): Promise<void>;
}

export class MongooseNotificationRepository implements NotificationRepository {
  async create(userId: string, type: NotificationType, data: NotificationData) {
    await NotificationModel.create({ userId, type, data });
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
  async markRead(userId: string, ids?: string[]) {
    const scope = ids ? { _id: { $in: ids.filter((id) => mongoose.isValidObjectId(id)) } } : {};
    await NotificationModel.updateMany(
      { userId, readAt: null, ...scope },
      { $set: { readAt: new Date() } },
    ).exec();
  }
}
