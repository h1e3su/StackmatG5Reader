import type { LookModel } from "../models/LookModel";
import { askLook } from "../views/lookDialog";
import type { TimerView } from "../views/TimerView";

/** Nền, font và màu của đồng hồ do người dùng chọn. */
export class LookController {
  constructor(private readonly look: LookModel, view: TimerView) {
    look.on("change", (value) => view.applyLook(value));
    view.applyLook(look.value);
    view.onOpenLook(() => void this.edit());
  }
  private async edit(): Promise<void> {
    const next = await askLook(this.look.value);
    if (next) this.look.replace(next);
  }
}
