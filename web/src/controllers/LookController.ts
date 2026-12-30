import type { AnimationStore } from "../models/AnimationStore";
import type { LookModel } from "../models/LookModel";
import type { Look } from "../models/types";
import { askLook } from "../views/lookDialog";
import type { LookView } from "../views/LookView";
import type { TimerView } from "../views/TimerView";

/** Theme, nền, font và màu do người dùng chọn, áp cho cả web. */
export class LookController {
  /** Mã ảnh động đang chạy, hoặc đang được đọc lên. */
  private playing = "";

  constructor(
    private readonly look: LookModel,
    private readonly animations: AnimationStore,
    private readonly view: LookView,
    private readonly timer: TimerView,
  ) {
    look.on("change", (value) => this.show(value));
    this.show(look.value);
    view.onOpen(() => void this.edit());
  }
  private show(look: Look): void {
    this.view.apply(look);
    this.timer.setDigitFont(look.digitFont);
    void this.play(look.backdrop === "image" ? look.animation : "");
  }
  /** Hình tĩnh đã hiện sẵn; đọc xong file gốc thì thay bằng ảnh động. */
  private async play(id: string): Promise<void> {
    if (id === this.playing) return;
    this.playing = id;
    const file = id ? await this.animations.load(id) : null;
    if (id === this.playing) this.view.playBackdrop(file);
  }
  private async edit(): Promise<void> {
    const look = await askLook(this.look.value, (draft) => this.show(draft), (file) => this.animations.save(file));
    this.look.replace(look);
    void this.animations.keepOnly(look.animation);
  }
}
