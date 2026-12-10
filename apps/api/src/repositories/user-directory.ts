import type { FriendPerson } from "@bill-splitter/core";
import { ObjectId, type Db } from "mongodb";
import { normalizeHandle, ProfileModel } from "../models/profile.js";

export type DirectoryUser = FriendPerson & { email: string | null };

/** Looks up accounts. better-auth owns the `user` collection; handles live on profiles. */
export interface UserDirectory {
  findByEmail(email: string): Promise<DirectoryUser | null>;
  findByHandle(handle: string): Promise<DirectoryUser | null>;
  describe(userIds: string[]): Promise<Map<string, DirectoryUser>>;
}

interface AuthUser {
  _id: ObjectId | string;
  name?: string | null;
  email?: string | null;
}

export class MongoUserDirectory implements UserDirectory {
  constructor(private readonly authDb: Db) {}

  private get users() {
    return this.authDb.collection<AuthUser>("user");
  }

  async findByEmail(email: string) {
    const user = await this.users.findOne({ email: email.trim().toLowerCase() });
    return user ? ((await this.describe([String(user._id)])).get(String(user._id)) ?? null) : null;
  }

  async findByHandle(handle: string) {
    const normalized = normalizeHandle(handle);
    if (!normalized) return null;
    // Handles are stored as typed; match case-insensitively without trusting regex input.
    const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const profile = await ProfileModel.findOne({ handle: new RegExp(`^${escaped}$`, "i") }).lean();
    return profile ? ((await this.describe([profile.userId])).get(profile.userId) ?? null) : null;
  }

  async describe(userIds: string[]) {
    const ids = [...new Set(userIds)];
    // better-auth stores ObjectId ids by default; match string ids too in case it is configured not to.
    const keys = ids.flatMap((id) => (ObjectId.isValid(id) ? [new ObjectId(id), id] : [id]));
    const [users, profiles] = await Promise.all([
      this.users.find({ _id: { $in: keys } }).toArray(),
      ProfileModel.find({ userId: { $in: ids } }).lean(),
    ]);
    const handles = new Map(profiles.map((profile) => [profile.userId, profile.handle ?? null]));
    return new Map(
      users.map((user) => {
        const userId = String(user._id);
        const handle = handles.get(userId) ?? null;
        const name = user.name?.trim() || handle?.replace(/^@/, "") || "Someone";
        return [userId, { userId, name, handle, email: user.email ?? null }] as const;
      }),
    );
  }
}
