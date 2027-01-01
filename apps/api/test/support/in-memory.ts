// In-memory stand-ins for the Mongo repositories, so route tests run without a database.
// The real repositories are tested against MongoDB in test/repository/mongo.integration.test.ts.
import { randomBytes } from "node:crypto";
import {
  DEFAULT_CURRENCY,
  DEFAULT_PROFILE_CURRENCY,
  MAX_BILL_PHOTOS,
  carrySettled,
  computeBillSplits,
  type Bill,
  type CreateBillInput,
  type AppNotification,
  type CreateGroupInput,
  type MemberLink,
  type NotificationData,
  type NotificationType,
  type PublicBillSummary,
  type SettleBillInput,
  type ShareBillInput,
  type SupportedCurrencyCode,
  type UpdateProfileInput,
  type UserProfilePreferences,
} from "@bill-splitter/core";
import type { BillDocument } from "../../src/models/bill.js";
import { normalizeHandle, type ProfileDocument } from "../../src/models/profile.js";
import {
  RepositoryValidationError,
  checkAgreedShare,
  toBill,
  toPublicBillSummary,
  type BillRepository,
} from "../../src/repositories/bill-repository.js";
import type { StoredPhoto } from "../../src/photo-storage.js";
import type { GroupRepository, SavedGroup } from "../../src/repositories/group-repository.js";
import {
  hashToken,
  type FriendRepository,
  type Friendship,
} from "../../src/repositories/friend-repository.js";
import {
  NOTIFICATION_PAGE,
  type NotificationRepository,
} from "../../src/repositories/notification-repository.js";
import type { DirectoryUser, UserDirectory } from "../../src/repositories/user-directory.js";
import {
  emailDayKey,
  type EmailQuotaRepository,
} from "../../src/repositories/email-quota-repository.js";
import { createNotifier, type EmailMessage } from "../../src/notifier.js";
import {
  HandleTakenError,
  toUserProfilePreferences,
  type ProfileRepository,
} from "../../src/repositories/profile-repository.js";

type StoredBill = Omit<BillDocument, "createdAt"> & { _id: string; createdAt: Date };
type LegacyBillSeed = Partial<StoredBill> &
  Pick<StoredBill, "userId" | "title" | "totalAmount" | "participants"> & { id?: string };

const isObjectId = (id: string) => /^[0-9a-fA-F]{24}$/.test(id);
const read = (record: StoredBill) => toBill(record);

export class InMemoryBillRepository implements BillRepository {
  private readonly storage = new Map<string, StoredBill>();
  private readonly requests = new Map<string, string>();
  private readonly photos = new Map<
    string,
    StoredPhoto & { billId: string; userId: string; handedOver?: boolean }
  >();

  private owned(id: string, userId: string): StoredBill | null {
    const record = isObjectId(id) ? this.storage.get(id) : undefined;
    return record && record.userId === userId ? record : null;
  }

  /** Store raw, possibly incomplete records, like documents written before splits existed. */
  seedLegacy(records: LegacyBillSeed[]): void {
    for (const raw of records) {
      const id = String(raw.id ?? raw._id ?? randomBytes(12).toString("hex"));
      this.storage.set(id, {
        ...raw,
        _id: id,
        participants: [...raw.participants],
        createdAt: raw.createdAt ?? new Date(),
        updatedAt: raw.updatedAt ?? new Date(),
      });
    }
  }

  async listByUser(userId: string): Promise<Bill[]> {
    return [...this.storage.values()]
      .filter((record) => record.userId === userId || record.groupOwnerId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(read);
  }

  async listGroups(groups: ReadonlyArray<{ ownerId: string; name: string }>): Promise<Bill[][]> {
    const records = [...this.storage.values()].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
    return groups.map(({ ownerId, name }) =>
      records
        .filter(
          (record) =>
            (record.groupOwnerId ?? record.userId) === ownerId &&
            record.group?.trim() === name.trim(),
        )
        .map(read),
    );
  }

  async groupNames(userId: string): Promise<string[]> {
    const names = [...this.storage.values()]
      .filter((record) => record.userId === userId && !record.groupOwnerId)
      .map((record) => record.group?.trim() ?? "");
    return [...new Set(names.filter(Boolean))];
  }

  async hasGroup(userId: string, group: string): Promise<boolean> {
    return [...this.storage.values()].some(
      (r) => r.userId === userId && !r.groupOwnerId && r.group?.trim() === group.trim(),
    );
  }

  async findOwnedById(id: string, userId: string): Promise<Bill | null> {
    const record = this.owned(id, userId);
    return record ? read(record) : null;
  }

  async countBills(userId: string) {
    return [...this.storage.values()].filter(
      (record) => record.userId === userId && !record.handedOver,
    ).length;
  }

  async findIdByRequest(userId: string, requestId: string) {
    return this.requests.get(`${userId}:${requestId}`) ?? null;
  }

  async create(userId: string, input: CreateBillInput, groupOwnerId?: string): Promise<Bill> {
    const id = randomBytes(12).toString("hex");
    const currency = input.currency ?? DEFAULT_CURRENCY;
    const now = new Date();
    const record: StoredBill = {
      _id: id,
      userId,
      groupOwnerId,
      title: input.title,
      totalAmount: input.totalAmount,
      participants: [...input.participants],
      currency,
      paidBy: input.paidBy,
      splitMode: input.splitMode,
      splits: computeBillSplits({ ...input, currency }),
      group: input.group ?? null,
      shareToken: null,
      ...(input.category !== undefined ? { category: input.category } : {}),
      createdAt: now,
      updatedAt: now,
    };
    this.storage.set(id, record);
    if (input.requestId) this.requests.set(`${userId}:${input.requestId}`, id);
    return read(record);
  }

  async update(id: string, userId: string, input: CreateBillInput, groupOwnerId?: string) {
    const record = this.owned(id, userId);
    if (!record) return null;
    const before = read(record);
    const currency = input.currency ?? DEFAULT_CURRENCY;
    Object.assign(record, {
      title: input.title,
      totalAmount: input.totalAmount,
      participants: [...input.participants],
      currency,
      paidBy: input.paidBy,
      splitMode: input.splitMode,
      splits: carrySettled(before, {
        paidBy: input.paidBy,
        currency,
        splits: computeBillSplits({ ...input, currency }),
      }),
      group: input.group ?? null,
      groupOwnerId,
      category: input.category,
      updatedAt: new Date(),
    });
    return { before, after: read(record) };
  }

  async findWithOwner(id: string) {
    const record = isObjectId(id) ? this.storage.get(id) : undefined;
    return record ? { bill: read(record), ownerId: record.userId } : null;
  }

  async addPhoto(id: string, userId: string, photo: StoredPhoto) {
    const record = this.owned(id, userId);
    if (!record || (record.photos?.length ?? 0) >= MAX_BILL_PHOTOS) return null;
    const photoId = randomBytes(12).toString("hex");
    this.photos.set(photoId, { ...photo, billId: id, userId });
    record.photos = [...(record.photos ?? []), photoId];
    return read(record);
  }

  // No photo storage here: photos are posted to the API, as in local development.
  async startPhotoUpload(id: string, userId: string) {
    return this.owned(id, userId) ? { upload: null } : null;
  }

  async finishPhotoUpload(): Promise<Bill | null> {
    return null;
  }

  async findPhoto(billId: string, photoId: string): Promise<StoredPhoto | { url: string } | null> {
    const photo = this.photos.get(photoId);
    return photo?.billId === billId ? { mime: photo.mime, data: photo.data } : null;
  }

  async countPhotos(userId: string) {
    return [...this.photos.values()].filter((photo) => photo.userId === userId && !photo.handedOver)
      .length;
  }

  async removePhoto(id: string, userId: string, photoId: string) {
    const record = this.owned(id, userId);
    if (!record) return null;
    record.photos = (record.photos ?? []).filter((p) => p !== photoId);
    this.photos.delete(photoId);
    return read(record);
  }

  async toggleSettle(id: string, userId: string, input: SettleBillInput): Promise<Bill | null> {
    const record = this.owned(id, userId);
    if (!record) return null;
    // Legacy records have no stored splits; the read fills them in, like the Mongo migration.
    const splits = read(record).splits ?? [];
    const target = splits.find((split) => split.participant === input.participant.trim());
    if (!target) {
      throw new RepositoryValidationError("Participant not found in bill", [
        { path: "participant", message: "Participant is not part of this bill" },
      ]);
    }
    checkAgreedShare(read(record), target.participant, input);
    target.settled = input.settled;
    record.splits = splits;
    return read(record);
  }

  async setShareToken(id: string, userId: string, input: ShareBillInput): Promise<Bill | null> {
    const record = this.owned(id, userId);
    if (!record) return null;
    if (input.enabled === false) record.shareToken = null;
    else if (!record.shareToken) {
      record.shareToken = randomBytes(24).toString("base64url");
    }
    return read(record);
  }

  async deleteOwned(id: string, userId: string): Promise<boolean> {
    return this.owned(id, userId) ? this.storage.delete(id) : false;
  }

  async handOver(memberId: string, ownerId: string, group?: string) {
    for (const bill of this.storage.values()) {
      if (bill.userId !== memberId || bill.groupOwnerId !== ownerId) continue;
      if (group !== undefined && bill.group !== group.trim()) continue;
      Object.assign(bill, {
        userId: ownerId,
        groupOwnerId: null,
        shareToken: null,
        handedOver: true,
      });
      for (const photo of this.photos.values())
        if (photo.billId === bill._id) Object.assign(photo, { userId: ownerId, handedOver: true });
    }
  }

  async findByShareToken(token: string): Promise<PublicBillSummary | null> {
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
    const record = [...this.storage.values()].find((r) => r.shareToken === token);
    return record ? toPublicBillSummary(read(record)) : null;
  }
}

export class InMemoryProfileRepository implements ProfileRepository {
  private readonly storage = new Map<string, ProfileDocument>();

  async getOrCreateDefault(
    userId: string,
    currency?: SupportedCurrencyCode | null,
  ): Promise<UserProfilePreferences> {
    return toUserProfilePreferences(this.record(userId, currency));
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfilePreferences> {
    const record = this.record(userId);
    const handle = input.handle === undefined ? undefined : normalizeHandle(input.handle);
    if (
      handle &&
      [...this.storage.values()].some(
        (other) => other !== record && other.handle?.toLowerCase() === handle.toLowerCase(),
      )
    )
      throw new HandleTakenError();
    if (handle !== undefined) record.handle = handle;
    if (input.defaultCurrency !== undefined) record.defaultCurrency = input.defaultCurrency;
    if (input.emailNotifications !== undefined)
      record.emailNotifications = input.emailNotifications;
    if (input.avatar !== undefined) record.avatar = input.avatar;
    record.updatedAt = new Date();
    return toUserProfilePreferences(record);
  }

  async signAvatarUpload() {
    return null;
  }

  async finishAvatarUpload(): Promise<UserProfilePreferences> {
    throw new RepositoryValidationError("The photo didn't upload. Try again.");
  }

  async emailOptOuts(userIds: string[]): Promise<Set<string>> {
    return new Set(userIds.filter((id) => this.storage.get(id)?.emailNotifications === false));
  }

  private record(userId: string, currency?: SupportedCurrencyCode | null): ProfileDocument {
    let record = this.storage.get(userId);
    if (!record) {
      const now = new Date();
      record = {
        userId,
        handle: null,
        defaultCurrency: currency ?? DEFAULT_PROFILE_CURRENCY,
        avatar: null,
        emailNotifications: true,
        createdAt: now,
        updatedAt: now,
      };
      this.storage.set(userId, record);
    }
    return record;
  }
}

export class InMemoryGroupRepository implements GroupRepository {
  readonly groups: SavedGroup[] = [];

  async list(userId: string) {
    return this.groups.filter((group) => group.ownerId === userId);
  }

  async create(userId: string, group: CreateGroupInput) {
    if (this.groups.some((g) => g.ownerId === userId && g.name === group.name)) return false;
    this.groups.push({
      memberLinks: [],
      ...group,
      id: randomBytes(12).toString("hex"),
      ownerId: userId,
    });
    return true;
  }

  async count(userId: string) {
    return this.groups.filter((g) => g.ownerId === userId).length;
  }

  async findOwned(ownerId: string, name: string) {
    return this.groups.find((g) => g.ownerId === ownerId && g.name === name) ?? null;
  }

  async listShared(userId: string) {
    return this.groups.filter((g) => g.memberLinks.some((link) => link.userId === userId));
  }

  async findShared(id: string, userId: string) {
    return (await this.listShared(userId)).find((g) => g.id === id) ?? null;
  }

  async linkMember(ownerId: string, groupName: string, link: MemberLink) {
    let group = await this.findOwned(ownerId, groupName);
    if (group?.memberLinks.some((l) => l.userId === link.userId || l.name === link.name))
      return null;
    if (!group) {
      await this.create(ownerId, { name: groupName, category: "Friends", members: [] });
      group = (await this.findOwned(ownerId, groupName))!;
    }
    if (!group.members.includes(link.name)) group.members.push(link.name);
    group.memberLinks.push(link);
    return group;
  }

  async unlinkMember(id: string, userId: string) {
    const group = this.groups.find((g) => g.id === id);
    const before = group?.memberLinks.length;
    if (group) group.memberLinks = group.memberLinks.filter((link) => link.userId !== userId);
    return group !== undefined && group.memberLinks.length !== before;
  }

  async unlinkBetween(a: string, b: string) {
    for (const group of this.groups) {
      const other = group.ownerId === a ? b : group.ownerId === b ? a : null;
      if (other) group.memberLinks = group.memberLinks.filter((link) => link.userId !== other);
    }
  }
}

export class InMemoryFriendRepository implements FriendRepository {
  readonly rows: (Friendship & { tokenHash: string | null })[] = [];

  private mine(userId: string) {
    return this.rows.filter((row) => row.requesterId === userId || row.addresseeId === userId);
  }

  async list(userId: string) {
    return this.mine(userId);
  }

  async find(id: string, userId: string) {
    return this.mine(userId).find((row) => row.id === id) ?? null;
  }

  async between(a: string, b: string) {
    return (
      this.rows.find(
        (r) =>
          (r.requesterId === a && r.addresseeId === b) ||
          (r.requesterId === b && r.addresseeId === a),
      ) ?? null
    );
  }

  async request(from: string, to: string, email?: string) {
    // Like the unique pairKey index: any row between the two, either direction.
    const pair = [from, to].sort().join(":");
    if (
      this.rows.some(
        (r) => r.addresseeId && [r.requesterId, r.addresseeId].sort().join(":") === pair,
      )
    )
      return null;
    const row = {
      id: randomBytes(12).toString("hex"),
      requesterId: from,
      addresseeId: to,
      inviteEmail: email ?? null,
      status: "pending" as const,
      tokenHash: null,
    };
    this.rows.push(row);
    return row;
  }

  async invite(from: string, email: string) {
    const token = randomBytes(24).toString("base64url");
    const existing = this.rows.find(
      (r) => r.requesterId === from && r.addresseeId === null && r.inviteEmail === email,
    );
    if (existing) existing.tokenHash = hashToken(token);
    else
      this.rows.push({
        id: randomBytes(12).toString("hex"),
        requesterId: from,
        addresseeId: null,
        inviteEmail: email,
        status: "pending",
        tokenHash: hashToken(token),
      });
    return token;
  }

  async showRequest(id: string) {
    const row = this.rows.find((r) => r.id === id && r.status === "pending");
    if (row) row.inviteEmail = null;
    return row ?? null;
  }

  async dropHiddenRequest(from: string, email: string) {
    const index = this.rows.findIndex(
      (r) =>
        r.requesterId === from &&
        r.addresseeId &&
        r.inviteEmail === email &&
        r.status === "pending",
    );
    if (index >= 0) this.rows.splice(index, 1);
  }

  async dropInvite(from: string, email: string) {
    const index = this.rows.findIndex(
      (r) => r.requesterId === from && r.addresseeId === null && r.inviteEmail === email,
    );
    if (index >= 0) this.rows.splice(index, 1);
  }

  async accept(id: string, userId: string) {
    const row = this.rows.find(
      (r) => r.id === id && r.addresseeId === userId && r.status === "pending",
    );
    if (!row) return null;
    row.status = "accepted";
    return row;
  }

  async remove(id: string, userId: string) {
    const index = this.rows.findIndex(
      (r) => r.id === id && (r.requesterId === userId || r.addresseeId === userId),
    );
    return index >= 0 ? this.rows.splice(index, 1)[0]! : null;
  }

  async findInvite(token: string, userId: string) {
    return (
      this.rows.find((r) => r.tokenHash === hashToken(token) && r.requesterId !== userId) ?? null
    );
  }

  async claimInvite(token: string, userId: string) {
    const row = this.rows.find((r) => r.tokenHash === hashToken(token) && r.requesterId !== userId);
    if (!row) return null;
    const existing = await this.between(row.requesterId, userId);
    if (existing) {
      this.rows.splice(this.rows.indexOf(row), 1);
      if (existing.status === "accepted") return null;
      existing.status = "accepted";
      return existing;
    }
    Object.assign(row, { addresseeId: userId, status: "accepted", tokenHash: null });
    return row;
  }

  async friendIds(userId: string) {
    return this.mine(userId)
      .filter((r) => r.status === "accepted")
      .map((r) => (r.requesterId === userId ? r.addresseeId! : r.requesterId));
  }
}

export class InMemoryNotificationRepository implements NotificationRepository {
  readonly items: (AppNotification & { userId: string; key?: string })[] = [];

  async create(
    items: { userId: string; data: NotificationData; key?: string }[],
    type: NotificationType,
  ) {
    for (const { userId, data, key } of items) {
      const earlier = this.items.findIndex((n) => key && n.userId === userId && n.key === key);
      if (earlier >= 0) this.items.splice(earlier, 1);
      this.items.unshift({
        key,
        id: randomBytes(12).toString("hex"),
        userId,
        type,
        data,
        read: false,
        createdAt: new Date().toISOString(),
      });
    }
  }

  async list(userId: string) {
    const mine = this.items.filter((n) => n.userId === userId);
    return {
      notifications: mine
        .slice(0, NOTIFICATION_PAGE)
        .map(({ id, type, data, read, createdAt }) => ({ id, type, data, read, createdAt })),
      unreadCount: mine.filter((n) => !n.read).length,
    };
  }

  async markRead(userId: string, ids?: string[], before?: Date) {
    for (const n of this.items)
      if (
        n.userId === userId &&
        (!ids || ids.includes(n.id)) &&
        (!before || new Date(n.createdAt) <= before)
      )
        n.read = true;
  }
}

export class InMemoryUserDirectory implements UserDirectory {
  readonly users = new Map<string, DirectoryUser>();

  add(user: Omit<DirectoryUser, "avatar"> & { avatar?: string | null }) {
    this.users.set(user.userId, { avatar: null, ...user });
    return this;
  }

  async findByEmail(email: string) {
    return (
      [...this.users.values()].find((u) => u.emailVerified && u.email === email.toLowerCase()) ??
      null
    );
  }

  async findByHandle(handle: string) {
    const wanted = normalizeHandle(handle)?.toLowerCase();
    return [...this.users.values()].find((u) => u.handle?.toLowerCase() === wanted) ?? null;
  }

  async describe(userIds: string[]) {
    return new Map(
      userIds.flatMap((id) => (this.users.has(id) ? [[id, this.users.get(id)!] as const] : [])),
    );
  }
}

export class InMemoryEmailQuotaRepository implements EmailQuotaRepository {
  private readonly days = new Map<string, number>();

  async sentToday(userId: string) {
    return this.days.get(emailDayKey(userId)) ?? 0;
  }

  async add(userId: string, emails: number) {
    const sent = (await this.sentToday(userId)) + emails;
    this.days.set(emailDayKey(userId), sent);
    return sent;
  }
}

/** The friends/notifications dependencies of buildApp, in memory, with every sent email recorded. */
export function socialDeps(profileRepository: ProfileRepository = new InMemoryProfileRepository()) {
  const userDirectory = new InMemoryUserDirectory();
  const notificationRepository = new InMemoryNotificationRepository();
  const emails: EmailMessage[] = [];
  const emailQuota = new InMemoryEmailQuotaRepository();
  const background = createNotifier({
    notificationRepository,
    profileRepository,
    userDirectory,
    emailQuota,
    sendEmail: async (message) => void emails.push(message),
    appUrl: "http://app.test",
    log: { info: () => {}, error: () => {} },
  });
  // Tests read `emails` right after a request, so wait for the background sends here.
  const notifier: typeof background = {
    ...background,
    notify: (...args) => background.notify(...args).then(() => background.flush()),
    notifyEach: (...args) => background.notifyEach(...args).then(() => background.flush()),
    invite: (...args) => background.invite(...args).then(() => background.flush()),
  };
  return {
    friendRepository: new InMemoryFriendRepository(),
    notificationRepository,
    userDirectory,
    notifier,
    emails,
    emailQuota,
  };
}
