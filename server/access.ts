/** Who sees what. Every document route asks here. */
import type { Folder, User } from './store.ts';

export const canSee = (user: User, folder: Folder | undefined): boolean =>
  user.role === 'admin' || Boolean(folder && (folder.everyone || folder.members.includes(user.id)));
