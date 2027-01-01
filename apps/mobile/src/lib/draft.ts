/** Drafts belong to one account; a bill started inside a group has its own. */
export const draftPrefix = (userId: string) => `draft:${userId}:`;
export const draftKey = (userId: string, groupId = "") => `${draftPrefix(userId)}${groupId}`;
