import mongoose, { type Model } from "mongoose";
import {
  BILL_CATEGORIES,
  SPLIT_MODES,
  type BillCategory,
  type BillLineItem,
  type BillSplit,
  type SplitMode,
} from "@bill-splitter/core";

const { Schema } = mongoose;

export interface BillDocument {
  userId: string;
  title: string;
  totalAmount: number;
  participants: string[];
  splitAmount: number;
  currency?: string;
  paidBy?: string;
  splitMode?: SplitMode;
  splits?: BillSplit[];
  group?: string | null;
  shareToken?: string | null;
  category?: BillCategory;
  items?: BillLineItem[];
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

const billLineItemSchema = new Schema<BillLineItem>(
  {
    id: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    participants: { type: [String], required: true },
  },
  { _id: false },
);

export const billSchema = new Schema<BillDocument>(
  {
    userId: { type: String, required: true },
    title: { type: String, required: true, trim: true },
    totalAmount: { type: Number, required: true, min: 0 },
    participants: { type: [String], required: true },
    splitAmount: { type: Number, required: true, min: 0 },
    currency: { type: String, trim: true, uppercase: true, default: "USD" },
    paidBy: { type: String, trim: true },
    splitMode: { type: String, enum: [...SPLIT_MODES], default: "equal" },
    splits: { type: [billSplitSchema], default: undefined },
    group: { type: String, trim: true, default: null },
    shareToken: { type: String, default: null },
    category: { type: String, enum: [...BILL_CATEGORIES], default: undefined },
    items: { type: [billLineItemSchema], default: undefined },
    photos: { type: [String], default: undefined },
  },
  { timestamps: true },
);

billSchema.index({ userId: 1, createdAt: -1 });
billSchema.index({ userId: 1, group: 1, createdAt: -1 });
billSchema.index(
  { shareToken: 1 },
  { unique: true, partialFilterExpression: { shareToken: { $type: "string" } } },
);

export const BillModel: Model<BillDocument> =
  (mongoose.models.Bill as Model<BillDocument> | undefined) ??
  mongoose.model<BillDocument>("Bill", billSchema);
