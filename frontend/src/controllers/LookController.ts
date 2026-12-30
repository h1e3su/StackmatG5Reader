import type { LookModel } from "../models/LookModel";
import type { Look } from "../models/types";
import { askLook } from "../views/lookDialog";
import type { LookView } from "../views/LookView";
import type { TimerView } from "../views/TimerView";

/** Theme, nền, font và màu do người dùng chọn, áp cho cả web. */
export class LookController {
  constructor(private readonly look: LookModel, private readonly view: LookView, private readonly timer: TimerView) {
    look.on("change", (value) => this.show(value));
    this.show(look.value);
    view.onOpen(() => void this.edit());
  }
  private show(look: Look): void {
    this.view.apply(look);
    this.timer.setDigitFont(look.digitFont);
  }
  private async edit(): Promise<void> {
    this.look.replace(await askLook(this.look.value, (draft) => this.show(draft)));
  }
}
