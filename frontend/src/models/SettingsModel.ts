import type { DataStore } from "./DataStore";
import { Observable } from "./Observable";
import type { Settings } from "./types";

export class SettingsModel extends Observable<{ change: Settings }> {
  constructor(private readonly store: DataStore) {
    super();
    store.on("reload", () => this.emit("change", this.value));
  }
  get value(): Settings {
    return this.store.data.settings;
  }
  update(patch: Partial<Settings>): void {
    this.store.data.settings = { ...this.value, ...patch };
    this.store.save("settings");
    this.emit("change", this.value);
  }
}
