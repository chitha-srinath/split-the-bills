import mongoose, { type Model } from "mongoose";

interface EmailDayDocument {
  /** `${key}:${UTC date}` */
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

/** Emails counted today (UTC) per key: a user, a user and who they invite, or everyone. In the database, so a restart doesn't hand out a new day. */
export interface EmailQuotaRepository {
  sentToday(key: string): Promise<number>;
  /** Counts `emails` more, atomically; returns today's total with them. */
  add(key: string, emails: number): Promise<number>;
}

export const emailDayKey = (key: string) => `${key}:${new Date().toISOString().slice(0, 10)}`;

export class MongooseEmailQuotaRepository implements EmailQuotaRepository {
  async sentToday(key: string) {
    return (await EmailDayModel.findById(emailDayKey(key)).lean().exec())?.sent ?? 0;
  }
  async add(key: string, emails: number) {
    const day = await EmailDayModel.findOneAndUpdate(
      { _id: emailDayKey(key) },
      { $inc: { sent: emails } },
      { upsert: true, returnDocument: "after" },
    )
      .lean()
      .exec();
    return day!.sent;
  }
}
