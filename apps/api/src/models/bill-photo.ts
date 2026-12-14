import mongoose, { type Model } from "mongoose";

const { Schema } = mongoose;

/** A receipt photo. Kept out of the bill document so bill lists never carry image bytes. */
export interface BillPhotoDocument {
  billId: string;
  mime: string;
  data: Buffer;
  createdAt: Date;
}

export const billPhotoSchema = new Schema<BillPhotoDocument>(
  {
    billId: { type: String, required: true, index: true },
    mime: { type: String, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const BillPhotoModel: Model<BillPhotoDocument> =
  (mongoose.models.BillPhoto as Model<BillPhotoDocument> | undefined) ??
  mongoose.model<BillPhotoDocument>("BillPhoto", billPhotoSchema);
