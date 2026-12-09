import mongoose, { type Model } from "mongoose";
import { GROUP_CATEGORIES, type CreateGroupInput } from "@bill-splitter/core";

interface GroupDocument extends CreateGroupInput {
  userId: string;
}
const schema = new mongoose.Schema<GroupDocument>({
  userId: { type: String, required: true },
  name: { type: String, required: true },
  members: { type: [String], required: true },
  category: { type: String, required: true, enum: [...GROUP_CATEGORIES] },
});
schema.index({ userId: 1, name: 1 }, { unique: true });
export const GroupModel =
  (mongoose.models.Group as Model<GroupDocument> | undefined) ??
  mongoose.model<GroupDocument>("Group", schema);

export interface GroupRepository {
  list(userId: string): Promise<CreateGroupInput[]>;
  create(userId: string, group: CreateGroupInput): Promise<boolean>;
}

export class MongooseGroupRepository implements GroupRepository {
  async list(userId: string) {
    return GroupModel.find({ userId }).select("name category members -_id").lean().exec();
  }
  async create(userId: string, group: CreateGroupInput) {
    try {
      await GroupModel.create({ ...group, userId });
      return true;
    } catch (error) {
      if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) return false;
      throw error;
    }
  }
}

export class InMemoryGroupRepository implements GroupRepository {
  private readonly records = new Map<string, Map<string, CreateGroupInput>>();
  async list(userId: string) {
    return [...(this.records.get(userId)?.values() ?? [])];
  }
  async create(userId: string, group: CreateGroupInput) {
    const groups = this.records.get(userId) ?? new Map<string, CreateGroupInput>();
    if (groups.has(group.name)) return false;
    groups.set(group.name, group);
    this.records.set(userId, groups);
    return true;
  }
}
