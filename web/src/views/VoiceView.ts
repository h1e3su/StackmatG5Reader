import { isVietnamese, voiceOrder } from "../models/voices";

/** Đọc số giây bằng giọng có sẵn của trình duyệt. Máy không có giọng nào thì im lặng. */
export class VoiceView {
  private readonly synth: SpeechSynthesis | undefined = window.speechSynthesis;
  /** Giữ câu đang đọc, vì có trình duyệt dọn nó khỏi bộ nhớ giữa chừng rồi ngưng đọc. */
  private speaking: SpeechSynthesisUtterance | null = null;

  constructor() {
    this.synth?.getVoices(); // lần gọi đầu chỉ để trình duyệt bắt đầu tải danh sách giọng
  }

  /** Câu đầu tiên có thể trễ vài giây vì phải tải giọng, nên đọc trước một câu không tiếng. */
  prepare(): void {
    this.say(8, 0);
  }
  saySeconds(seconds: number): void {
    this.say(seconds, 1);
  }

  private say(seconds: number, volume: number): void {
    const { synth } = this;
    if (!synth) return;
    if (synth.speaking || synth.pending) synth.cancel();
    const voices = voiceOrder(synth.getVoices());
    const attempt = (index: number): void => {
      const voice = voices[index];
      if (!voice) return;
      const line = new SpeechSynthesisUtterance(isVietnamese(voice) ? `${seconds} giây` : `${seconds} seconds`);
      line.voice = voice;
      line.lang = voice.lang;
      line.volume = volume;
      // Giọng trên mạng không đọc được khi mất mạng: thử giọng kế tiếp.
      line.onerror = (e) => {
        if (this.speaking === line && e.error !== "canceled" && e.error !== "interrupted") attempt(index + 1);
      };
      this.speaking = line;
      synth.speak(line);
    };
    attempt(0);
  }
}
