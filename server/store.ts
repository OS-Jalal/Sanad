/** What the app needs from storage. SQLite keeps it on the server, memory in the demo and the tests. */
export type Role = 'admin' | 'editor' | 'reader';
export interface User { id: number; name: string; password: string; role: Role; active: boolean }
export interface Doc { id: string; name: string; size: number; added: number; by: string; pages: string[]; folder: string; tags: string[]; hash: string; ocr: boolean }
export interface Folder { id: string; name: string; everyone: boolean; members: number[] }
export interface Activity { at: number; user: string; action: string; target: string }

/** The folder that always exists. Everyone sees it. */
export const PUBLIC: Folder = { id: 'public', name: 'همگانی', everyone: true, members: [] };
export const KEPT_EVENTS = 5000;
export const KEPT_QUESTIONS = 50;
export interface Asked { question: string; at: number }
export type DocChange = Partial<Pick<Doc, 'folder' | 'name' | 'tags'>>;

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
  updateDocument(id: string, change: DocChange): void;
  /** A person's recent questions, newest first. Asking again moves a question to the top. */
  addHistory(userId: number, question: string, at: number): void;
  history(userId: number): Asked[];
  clearHistory(userId: number): void;
  /** The secret of a person's calendar link, stored hashed. A new password removes it. */
  setFeed(userId: number, hash: string | null): void;
  feedUser(hash: string): User | null;
  hasFeed(userId: number): boolean;
  /** One vector for each passage of a document, as made by the named model. */
  saveVectors(docId: string, model: string, vectors: number[][]): void;
  vectors(docId: string, model: string): number[][] | null;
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
  private asked = new Map<number, Asked[]>();
  private feeds = new Map<number, string>();
  private meanings = new Map<string, { model: string; vectors: number[][] }>();
  constructor(users: User[] = []) { this.people = users.map((u) => ({ ...u })); }
  user(name: string) { return this.people.find((u) => u.name === name) ?? null; }
  users() { return [...this.people].sort((a, b) => (a.name < b.name ? -1 : 1)); }
  saveUser(name: string, password: string, role: Role) {
    let user = this.user(name);
    if (user) Object.assign(user, { password, role, active: true });
    else this.people.push(user = { id: Math.max(0, ...this.people.map((u) => u.id)) + 1, name, password, role, active: true });
    this.dropSessions(user.id);
    this.feeds.delete(user.id);
    return { ...user };
  }
  updateUser(id: number, change: Partial<Pick<User, 'password' | 'role' | 'active'>>) {
    const user = this.people.find((u) => u.id === id);
    if (user) Object.assign(user, change);
    if (user && change.password) this.feeds.delete(id);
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
  updateDocument(id: string, change: DocChange) {
    const found = this.docs.get(id);
    if (found) found.doc = { ...found.doc, ...change };
  }
  addHistory(userId: number, question: string, at: number) {
    this.asked.set(userId, [{ question, at }, ...this.history(userId).filter((h) => h.question !== question)].slice(0, KEPT_QUESTIONS));
  }
  history(userId: number) { return this.asked.get(userId) ?? []; }
  clearHistory(userId: number) { this.asked.delete(userId); }
  setFeed(userId: number, hash: string | null) {
    if (hash) this.feeds.set(userId, hash);
    else this.feeds.delete(userId);
  }
  feedUser(hash: string) {
    const id = [...this.feeds].find(([, h]) => h === hash)?.[0];
    return this.people.find((u) => u.id === id && u.active) ?? null;
  }
  hasFeed(userId: number) { return this.feeds.has(userId); }
  saveVectors(docId: string, model: string, vectors: number[][]) { this.meanings.set(docId, { model, vectors }); }
  vectors(docId: string, model: string) {
    const found = this.meanings.get(docId);
    return found?.model === model ? found.vectors : null;
  }
  file(id: string) { return this.docs.get(id)?.file ?? null; }
  deleteDocument(id: string) {
    this.meanings.delete(id);
    return this.docs.delete(id);
  }
  record(event: Activity) { this.log = [...this.log.slice(1 - KEPT_EVENTS), event]; }
  events(limit: number) { return this.log.slice(-limit).reverse(); }
}
