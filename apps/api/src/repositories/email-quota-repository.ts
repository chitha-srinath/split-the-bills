import mongoose, { type Model } from "mongoose";

interface EmailDayDocument {
  /** `${userId}:${UTC date}` */
  _id: string;
  sent: number;
  createdAt: Date;
}

const schema = new mongoose.Schema<EmailDayDocument>(
  {
    _id: { type: String, required: true },
    sent: { type: Number, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
// Past its day a count is never read again.
schema.index({ createdAt: 1 }, { expireAfterSeconds: 2 * 24 * 60 * 60 });
export const EmailDayModel =
  (mongoose.models.EmailDay as Model<EmailDayDocument> | undefined) ??
  mongoose.model<EmailDayDocument>("EmailDay", schema);

/** Emails each user caused today (UTC). In the database, so a restart doesn't hand out a new day. */
export interface EmailQuotaRepository {
  sentToday(userId: string): Promise<number>;
  /** Counts `emails` more, atomically; returns today's total with them. */
  add(userId: string, emails: number): Promise<number>;
}

export const emailDayKey = (userId: string) => `${userId}:${new Date().toISOString().slice(0, 10)}`;

export class MongooseEmailQuotaRepository implements EmailQuotaRepository {
  async sentToday(userId: string) {
    return (await EmailDayModel.findById(emailDayKey(userId)).lean().exec())?.sent ?? 0;
  }
  async add(userId: string, emails: number) {
    const day = await EmailDayModel.findOneAndUpdate(
      { _id: emailDayKey(userId) },
      { $inc: { sent: emails } },
      { upsert: true, returnDocument: "after" },
    )
      .lean()
      .exec();
    return day!.sent;
  }
}
