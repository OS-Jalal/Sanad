/** What the app needs from storage. SQLite keeps it on the server, memory in the demo and the tests. */
export type Role = 'admin' | 'editor' | 'reader';
export interface User { id: number; name: string; password: string; role: Role; active: boolean }
export interface Doc { id: string; name: string; size: number; added: number; by: string; pages: string[]; folder: string }
export interface Folder { id: string; name: string; everyone: boolean; members: number[] }
export interface Activity { at: number; user: string; action: string; target: string }

/** The folder that always exists. Everyone sees it. */
export const PUBLIC: Folder = { id: 'public', name: 'همگانی', everyone: true, members: [] };
export const KEPT_EVENTS = 5000;

export interface Store {
  user(name: string): User | null;
  users(): User[];
  /** Creates a user or gives an existing one a new password and role, which also ends their sessions. */
  saveUser(name: string, password: string, role: Role): User;
  updateUser(id: number, change: Partial<Pick<User, 'password' | 'role' | 'active'>>): boolean;
  addSession(hash: string, userId: number, expires: number): void;
  session(hash: string, now: number): User | null;
  dropSession(hash: string): void;
  dropSessions(userId: number, except?: string): void;
  folders(): Folder[];
  saveFolder(folder: Folder): void;
  deleteFolder(id: string): boolean;
  documents(): Doc[];
  addDocument(doc: Doc, file: Uint8Array): void;
  moveDocument(id: string, folder: string): void;
  file(id: string): Uint8Array | null;
  deleteDocument(id: string): boolean;
  record(event: Activity): void;
  events(limit: number): Activity[];
}

export class MemoryStore implements Store {
  private people: User[];
  private sessions = new Map<string, { userId: number; expires: number }>();
  private places = new Map<string, Folder>([[PUBLIC.id, PUBLIC]]);
  private docs = new Map<string, { doc: Doc; file: Uint8Array }>();
  private log: Activity[] = [];
  constructor(users: User[] = []) { this.people = users.map((u) => ({ ...u })); }
  user(name: string) { return this.people.find((u) => u.name === name) ?? null; }
  users() { return [...this.people].sort((a, b) => (a.name < b.name ? -1 : 1)); }
  saveUser(name: string, password: string, role: Role) {
    let user = this.user(name);
    if (user) Object.assign(user, { password, role, active: true });
    else this.people.push(user = { id: Math.max(0, ...this.people.map((u) => u.id)) + 1, name, password, role, active: true });
    this.dropSessions(user.id);
    return { ...user };
  }
  updateUser(id: number, change: Partial<Pick<User, 'password' | 'role' | 'active'>>) {
    const user = this.people.find((u) => u.id === id);
    if (user) Object.assign(user, change);
    return Boolean(user);
  }
  addSession(hash: string, userId: number, expires: number) { this.sessions.set(hash, { userId, expires }); }
  session(hash: string, now: number) {
    const found = this.sessions.get(hash);
    return (found && found.expires > now && this.people.find((u) => u.id === found.userId && u.active)) || null;
  }
  dropSession(hash: string) { this.sessions.delete(hash); }
  dropSessions(userId: number, except?: string) {
    for (const [hash, s] of this.sessions) if (s.userId === userId && hash !== except) this.sessions.delete(hash);
  }
  folders() { return [...this.places.values()]; }
  saveFolder(folder: Folder) { this.places.set(folder.id, { ...folder, members: [...folder.members] }); }
  deleteFolder(id: string) { return id !== PUBLIC.id && this.places.delete(id); }
  documents() { return [...this.docs.values()].map((d) => d.doc); }
  addDocument(doc: Doc, file: Uint8Array) { this.docs.set(doc.id, { doc, file }); }
  moveDocument(id: string, folder: string) {
    const found = this.docs.get(id);
    if (found) found.doc = { ...found.doc, folder };
  }
  file(id: string) { return this.docs.get(id)?.file ?? null; }
  deleteDocument(id: string) { return this.docs.delete(id); }
  record(event: Activity) { this.log = [...this.log.slice(1 - KEPT_EVENTS), event]; }
  events(limit: number) { return this.log.slice(-limit).reverse(); }
}
