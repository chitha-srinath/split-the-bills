import mongoose, { type Model } from "mongoose";

const { Schema } = mongoose;

/** A receipt photo: metadata of a file in photo storage, or the bytes themselves without one. */
export interface BillPhotoDocument {
  billId: string;
  /** The bill owner's id; older photos have none. */
  userId?: string;
  /** Came with a departed member's bill, so it isn't in the new owner's photo limit. */
  handedOver?: boolean;
  data?: Buffer;
  storageKey?: string;
  /** Set from signing an upload until the file is confirmed to be in storage. */
  pending?: boolean;
  mime?: string;
  bytes?: number;
  width?: number;
  height?: number;
  version?: string;
  createdAt: Date;
}

export const billPhotoSchema = new Schema<BillPhotoDocument>(
  {
    billId: { type: String, required: true, index: true },
    userId: { type: String, index: true },
    handedOver: { type: Boolean },
    data: { type: Buffer },
    storageKey: { type: String },
    pending: { type: Boolean },
    mime: { type: String },
    bytes: { type: Number },
    width: { type: Number },
    height: { type: Number },
    version: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const BillPhotoModel: Model<BillPhotoDocument> =
  (mongoose.models.BillPhoto as Model<BillPhotoDocument> | undefined) ??
  mongoose.model<BillPhotoDocument>("BillPhoto", billPhotoSchema);
