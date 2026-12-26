import mongoose, { type Model } from "mongoose";
import { isDuplicateKey } from "./mongo-errors.js";
import { GROUP_CATEGORIES, type CreateGroupInput, type MemberLink } from "@bill-splitter/core";

interface GroupDocument extends CreateGroupInput {
  userId: string;
  memberLinks: MemberLink[];
}
const schema = new mongoose.Schema<GroupDocument>({
  userId: { type: String, required: true },
  name: { type: String, required: true },
  members: { type: [String], required: true },
  category: { type: String, required: true, enum: [...GROUP_CATEGORIES] },
  memberLinks: {
    type: [
      {
        _id: false,
        name: { type: String, required: true },
        userId: { type: String, required: true },
      },
    ],
    default: [],
  },
});
schema.index({ userId: 1, name: 1 }, { unique: true });
schema.index({ "memberLinks.userId": 1 });
export const GroupModel =
  (mongoose.models.Group as Model<GroupDocument> | undefined) ??
  mongoose.model<GroupDocument>("Group", schema);

/** A stored group. Only `ownerId` may change it; linked members may view it and add bills. */
export interface SavedGroup extends CreateGroupInput {
  id: string;
  ownerId: string;
  memberLinks: MemberLink[];
}

export interface GroupRepository {
  list(userId: string): Promise<SavedGroup[]>;
  /** Groups the user owns. */
  count(userId: string): Promise<number>;
  create(userId: string, group: CreateGroupInput): Promise<boolean>;
  findOwned(ownerId: string, name: string): Promise<SavedGroup | null>;
  /** Groups other users own where `userId` is a linked member. */
  listShared(userId: string): Promise<SavedGroup[]>;
  findShared(id: string, userId: string): Promise<SavedGroup | null>;
  /**
   * Links a friend to a member name, adding the name (and the group row, for groups that so far
   * exist only as a bill's group name). Null when that friend or that name is already linked.
   */
  linkMember(ownerId: string, groupName: string, link: MemberLink): Promise<SavedGroup | null>;
  unlinkMember(id: string, userId: string): Promise<boolean>;
  /** Removes each user from the other's groups (used when they stop being friends). */
  unlinkBetween(a: string, b: string): Promise<void>;
}

type Lean = GroupDocument & { _id: unknown };
const toSaved = (doc: Lean): SavedGroup => ({
  id: String(doc._id),
  ownerId: doc.userId,
  name: doc.name,
  category: doc.category,
  members: doc.members,
  memberLinks: (doc.memberLinks ?? []).map(({ name, userId }) => ({ name, userId })),
});

export class MongooseGroupRepository implements GroupRepository {
  async list(userId: string) {
    return (await GroupModel.find({ userId }).lean<Lean[]>().exec()).map(toSaved);
  }
  count(userId: string) {
    return GroupModel.countDocuments({ userId }).exec();
  }
  async create(userId: string, group: CreateGroupInput) {
    try {
      await GroupModel.create({ ...group, userId });
      return true;
    } catch (error) {
      if (isDuplicateKey(error)) return false;
      throw error;
    }
  }
  async findOwned(ownerId: string, name: string) {
    const doc = await GroupModel.findOne({ userId: ownerId, name }).lean<Lean>().exec();
    return doc ? toSaved(doc) : null;
  }
  async listShared(userId: string) {
    return (await GroupModel.find({ "memberLinks.userId": userId }).lean<Lean[]>().exec()).map(
      toSaved,
    );
  }
  async findShared(id: string, userId: string) {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await GroupModel.findOne({ _id: id, "memberLinks.userId": userId })
      .lean<Lean>()
      .exec();
    return doc ? toSaved(doc) : null;
  }
  async linkMember(ownerId: string, groupName: string, link: MemberLink) {
    try {
      // The $ne guards make a second link for the same friend or name miss the existing row,
      // so the upsert collides with the unique (userId, name) index instead of double-linking.
      const doc = await GroupModel.findOneAndUpdate(
        {
          userId: ownerId,
          name: groupName,
          "memberLinks.userId": { $ne: link.userId },
          "memberLinks.name": { $ne: link.name },
        },
        {
          $addToSet: { members: link.name },
          $push: { memberLinks: link },
          $setOnInsert: { category: "Friends" },
        },
        { upsert: true, returnDocument: "after" },
      )
        .lean<Lean>()
        .exec();
      return doc ? toSaved(doc) : null;
    } catch (error) {
      if (isDuplicateKey(error)) return null;
      throw error;
    }
  }
  async unlinkMember(id: string, userId: string) {
    if (!mongoose.isValidObjectId(id)) return false;
    const result = await GroupModel.updateOne(
      { _id: id, "memberLinks.userId": userId },
      { $pull: { memberLinks: { userId } } },
    ).exec();
    return result.modifiedCount === 1;
  }
  async unlinkBetween(a: string, b: string) {
    await Promise.all(
      [
        [a, b],
        [b, a],
      ].map(([owner, member]) =>
        GroupModel.updateMany(
          { userId: owner, "memberLinks.userId": member },
          { $pull: { memberLinks: { userId: member } } },
        ).exec(),
      ),
    );
  }
}
