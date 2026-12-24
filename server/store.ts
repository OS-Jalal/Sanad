/** What the app needs from storage. SQLite keeps it on the server, memory in the demo and the tests. */
export interface User { id: number; name: string; password: string; editor: boolean }
export interface Doc { id: string; name: string; size: number; added: number; by: string; pages: string[] }

export interface Store {
  user(name: string): User | null;
  addSession(hash: string, userId: number, expires: number): void;
  session(hash: string, now: number): User | null;
  dropSession(hash: string): void;
  documents(): Doc[];
  addDocument(doc: Doc, file: Uint8Array): void;
  file(id: string): Uint8Array | null;
  deleteDocument(id: string): boolean;
}

export class MemoryStore implements Store {
  users: User[];
  private sessions = new Map<string, { userId: number; expires: number }>();
  private docs = new Map<string, { doc: Doc; file: Uint8Array }>();
  constructor(users: User[] = []) { this.users = users; }
  user(name: string) { return this.users.find((u) => u.name === name) ?? null; }
  addSession(hash: string, userId: number, expires: number) { this.sessions.set(hash, { userId, expires }); }
  session(hash: string, now: number) {
    const found = this.sessions.get(hash);
    return (found && found.expires > now && this.users.find((u) => u.id === found.userId)) || null;
  }
  dropSession(hash: string) { this.sessions.delete(hash); }
  documents() { return [...this.docs.values()].map((d) => d.doc); }
  addDocument(doc: Doc, file: Uint8Array) { this.docs.set(doc.id, { doc, file }); }
  file(id: string) { return this.docs.get(id)?.file ?? null; }
  deleteDocument(id: string) { return this.docs.delete(id); }
}
