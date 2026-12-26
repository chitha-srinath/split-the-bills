import type { FriendPerson } from "@bill-splitter/core";
import { ObjectId, type Db } from "mongodb";
import { HANDLE_COLLATION, normalizeHandle, ProfileModel } from "../models/profile.js";
import type { PhotoStorage } from "../photo-storage.js";
import { avatarUrl } from "./profile-repository.js";

export type DirectoryUser = FriendPerson & {
  email: string | null;
  /** Only send notifications to a confirmed address: anyone can sign up with someone else's. */
  emailVerified: boolean;
  /** Their uploaded photo, else their Google account's. */
  avatar: string | null;
};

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
  emailVerified?: boolean;
  /** The Google account's picture, but users can set it to any text through better-auth's API. */
  image?: string | null;
}

/** Only Google account pictures: any other link, even Google's image proxy, could track the people it is shown or emailed to. */
const googlePhoto = (image: string | null | undefined) =>
  image && /^https:\/\/lh\d\.googleusercontent\.com\/a-?\/[\w=/-]+$/.test(image) ? image : null;

export class MongoUserDirectory implements UserDirectory {
  constructor(
    private readonly authDb: Db,
    private readonly photoStorage?: PhotoStorage,
  ) {}

  private get users() {
    return this.authDb.collection<AuthUser>("user");
  }

  async findByEmail(email: string) {
    // Unverified sign-ups could claim someone else's address; those people get an emailed invite instead.
    const user = await this.users.findOne({
      email: email.trim().toLowerCase(),
      emailVerified: true,
    });
    return user ? ((await this.describe([String(user._id)])).get(String(user._id)) ?? null) : null;
  }

  async findByHandle(handle: string) {
    const normalized = normalizeHandle(handle);
    if (!normalized) return null;
    // Same collation and $type filter as the partial unique index, so the planner can use it
    // for an exact, case-insensitive match; drop either and the lookup scans every profile.
    const profile = await ProfileModel.findOne({ handle: { $eq: normalized, $type: "string" } })
      .collation(HANDLE_COLLATION)
      .lean();
    return profile ? ((await this.describe([profile.userId])).get(profile.userId) ?? null) : null;
  }

  async describe(userIds: string[]) {
    const ids = [...new Set(userIds)];
    // better-auth stores ObjectId ids by default; match string ids too in case it is configured not to.
    const keys = ids.flatMap((id) => (ObjectId.isValid(id) ? [new ObjectId(id), id] : [id]));
    const [users, profiles] = await Promise.all([
      this.users.find({ _id: { $in: keys } }).toArray(),
      ProfileModel.find(
        { userId: { $in: ids } },
        { userId: 1, handle: 1, avatar: 1, avatarFile: 1 },
      ).lean(),
    ]);
    const byUser = new Map(profiles.map((profile) => [profile.userId, profile]));
    return new Map(
      users.map((user) => {
        const userId = String(user._id);
        const profile = byUser.get(userId);
        const handle = profile?.handle ?? null;
        const name = user.name?.trim() || handle?.replace(/^@/, "") || "Someone";
        return [
          userId,
          {
            userId,
            name,
            handle,
            email: user.email ?? null,
            emailVerified: user.emailVerified === true,
            avatar: (profile && avatarUrl(profile, this.photoStorage)) ?? googlePhoto(user.image),
          },
        ] as const;
      }),
    );
  }
}
