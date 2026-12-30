/** Phần của SpeechSynthesisVoice cần để chọn giọng. */
export interface VoiceInfo {
  lang: string;
  /** Giọng cài sẵn trên máy, đọc được cả khi mất mạng. */
  localService: boolean;
}
export const isVietnamese = (voice: VoiceInfo): boolean => /^vi\b/i.test(voice.lang);

/** Các giọng dùng được, giọng nên thử trước đứng đầu: tiếng Việt rồi tiếng Anh, trên máy rồi trên mạng. */
export function voiceOrder<V extends VoiceInfo>(voices: readonly V[]): V[] {
  const rank = (v: V): number => (isVietnamese(v) ? 0 : 2) + (v.localService ? 0 : 1);
  return voices.filter((v) => isVietnamese(v) || /^en\b/i.test(v.lang)).sort((a, b) => rank(a) - rank(b));
}
