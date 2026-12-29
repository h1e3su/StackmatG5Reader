import { newId, type DataStore } from "./DataStore";
import { Observable } from "./Observable";
import { summarize, type Summary } from "./stats";
import type { Penalty, Session, Solve } from "./types";

/** Các phiên và lượt giải. Thao tác xoá trả về hàm hoàn tác. */
export class SessionModel extends Observable<{ change: undefined }> {
  constructor(private readonly store: DataStore) {
    super();
    store.on("reload", () => this.emit("change", undefined));
  }

  get list(): readonly Session[] {
    return this.store.data.sessions.list;
  }
  get current(): Session {
    const { list, current } = this.store.data.sessions;
    return list.find((s) => s.id === current) ?? list[0];
  }
  get lastSolve(): Solve | undefined {
    return this.current.solves.at(-1);
  }
  summary(): Summary {
    return summarize(this.current.solves);
  }
  findSolve(id: string): { solve: Solve; number: number } | null {
    const i = this.current.solves.findIndex((s) => s.id === id);
    return i < 0 ? null : { solve: this.current.solves[i], number: i + 1 };
  }

  addSolve(ms: number, penalty: Penalty, scramble: string): Solve {
    const solve: Solve = { id: newId(), ms: Math.round(ms), penalty, scramble, at: Date.now() };
    this.current.solves.push(solve);
    this.commit();
    return solve;
  }
  setPenalty(id: string, penalty: Penalty): void {
    const found = this.findSolve(id);
    if (!found) return;
    found.solve.penalty = penalty;
    this.commit();
  }
  removeSolve(id: string): { solve: Solve; undo: () => void } | null {
    const session = this.current;
    const i = session.solves.findIndex((s) => s.id === id);
    if (i < 0) return null;
    const [solve] = session.solves.splice(i, 1);
    this.commit();
    const undo = (): void => {
      const home = this.list.find((s) => s.id === session.id);
      if (!home) return;
      home.solves.splice(i, 0, solve);
      this.commit();
    };
    return { solve, undo };
  }

  select(id: string): void {
    this.store.data.sessions.current = id;
    this.commit();
  }
  create(name: string): void {
    const session: Session = { id: newId(), name, solves: [] };
    this.store.data.sessions.list.push(session);
    this.select(session.id);
  }
  rename(name: string): void {
    this.current.name = name;
    this.commit();
  }
  /** Luôn còn ít nhất một phiên. */
  deleteCurrent(): void {
    const data = this.store.data.sessions;
    if (data.list.length < 2) return;
    data.list = data.list.filter((s) => s.id !== this.current.id);
    this.select(data.list[0].id);
  }

  private commit(): void {
    this.store.save("sessions");
    this.emit("change", undefined);
  }
}
