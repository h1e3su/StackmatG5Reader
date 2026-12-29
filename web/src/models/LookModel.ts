import type { DataStore } from "./DataStore";
import { Observable } from "./Observable";
import type { Look } from "./types";

export class LookModel extends Observable<{ change: Look }> {
  constructor(private readonly store: DataStore) {
    super();
    store.on("reload", () => this.emit("change", this.value));
  }
  get value(): Look {
    return this.store.data.look;
  }
  replace(look: Look): void {
    this.store.data.look = look;
    this.store.save("look");
    this.emit("change", look);
  }
}
