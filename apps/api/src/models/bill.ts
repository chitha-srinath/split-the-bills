import mongoose, { type Model } from "mongoose";
import {
  BILL_CATEGORIES,
  SPLIT_MODES,
  type BillCategory,
  type BillSplit,
  type SplitMode,
} from "@bill-splitter/core";

const { Schema } = mongoose;

export interface BillDocument {
  /** Who added the bill; only they can change it. */
  userId: string;
  /** The group's owner, when the bill is in a group someone else owns. */
  groupOwnerId?: string | null;
  /** A departed member added it; the owner it went to didn't, so it isn't in their bill limit. */
  handedOver?: boolean;
  title: string;
  totalAmount: number;
  participants: string[];
  currency?: string;
  paidBy?: string;
  splitMode?: SplitMode;
  splits?: BillSplit[];
  group?: string | null;
  shareToken?: string | null;
  /** The sender's own id for the new bill, so a repeated request finds this one. */
  requestId?: string;
  category?: BillCategory;
  photos?: string[];
  createdAt: Date;
  updatedAt: Date;
}

const billSplitSchema = new Schema<BillSplit>(
  {
    participant: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    percentage: { type: Number, required: false, min: 0, max: 100 },
    settled: { type: Boolean, required: true, default: false },
  },
  { _id: false },
);

export const billSchema = new Schema<BillDocument>(
  {
    userId: { type: String, required: true },
    groupOwnerId: { type: String },
    handedOver: { type: Boolean },
    title: { type: String, required: true, trim: true },
    totalAmount: { type: Number, required: true, min: 0 },
    participants: { type: [String], required: true },
    currency: { type: String, trim: true, uppercase: true, default: "USD" },
    paidBy: { type: String, trim: true },
    splitMode: { type: String, enum: [...SPLIT_MODES], default: "equal" },
    splits: { type: [billSplitSchema], default: undefined },
    group: { type: String, trim: true, default: null },
    shareToken: { type: String, default: null },
    requestId: { type: String },
    category: { type: String, enum: [...BILL_CATEGORIES], default: undefined },
    photos: { type: [String], default: undefined },
  },
  { timestamps: true },
);

billSchema.index({ userId: 1, createdAt: -1 });
billSchema.index({ userId: 1, group: 1, createdAt: -1 });
billSchema.index(
  { groupOwnerId: 1, group: 1, createdAt: -1 },
  { partialFilterExpression: { groupOwnerId: { $type: "string" } } },
);
billSchema.index(
  { shareToken: 1 },
  { unique: true, partialFilterExpression: { shareToken: { $type: "string" } } },
);
billSchema.index(
  { userId: 1, requestId: 1 },
  { unique: true, partialFilterExpression: { requestId: { $type: "string" } } },
);

export const BillModel: Model<BillDocument> =
  (mongoose.models.Bill as Model<BillDocument> | undefined) ??
  mongoose.model<BillDocument>("Bill", billSchema);
