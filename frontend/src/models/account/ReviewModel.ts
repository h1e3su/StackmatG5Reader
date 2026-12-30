import { Observable } from "../Observable";
import type { ApiClient, ReviewApi } from "./ApiClient";
import type { Feedback, NewReview, Review, ReviewList, StudentInfo, User } from "./api";

/** Bài giải nộp bằng video: học sinh có bài của mình, thầy cô có bài của học sinh mình. */
export class ReviewModel extends Observable<{ change: undefined }> {
  data: ReviewList | null = null;
  /** Học sinh của thầy cô đang mở, để chọn em nào được dùng AI. */
  students: StudentInfo[] = [];
  user: User | null = null;
  /** Thầy cô mà quản trị đang làm thay; null là chính mình. */
  teacherId: string | null = null;
  private desk: ReviewApi;

  constructor(private readonly api: ApiClient) {
    super();
    this.desk = api.reviews(null);
  }
  /** Đổi người thì bỏ hết dữ liệu của người trước. */
  setUser(user: User | null): void {
    if (user?.id === this.user?.id) return;
    this.user = user;
    this.data = null;
    this.students = [];
  }
  openTeacher(teacherId: string | null): void {
    if (teacherId === this.teacherId) return;
    this.teacherId = teacherId;
    this.desk = this.api.reviews(teacherId);
    this.data = null;
    this.students = [];
  }
  find(id: string): Review | undefined {
    return this.data?.reviews.find((r) => r.id === id);
  }
  /** Có bài nào AI đang xem không, để biết còn phải hỏi lại máy chủ. */
  get waiting(): boolean {
    return this.data?.reviews.some((r) => r.status === "asking") ?? false;
  }
  videoUrl(id: string): string {
    return this.desk.videoUrl(id);
  }

  async load(): Promise<void> {
    const { user, desk } = this;
    if (!user) return;
    const [data, classroom] = await Promise.all([desk.list(), user.role === "teacher" ? this.api.teacher(this.teacherId).classroom() : null]);
    if (this.user !== user || this.desk !== desk) return;
    this.data = data;
    this.students = classroom?.students ?? [];
    this.emit("change", undefined);
  }
  /** Tạo bài rồi gửi video. Trả về mã của bài. */
  async submit(review: NewReview, video: Blob): Promise<string> {
    const { id } = await this.desk.add(review);
    await this.desk.upload(id, video);
    await this.load();
    return id;
  }
  ask = (id: string, consent: boolean): Promise<unknown> => this.then(this.desk.ask(id, consent));
  /** @param feedback null là quay về bản của AI */
  edit = (id: string, feedback: Feedback | null): Promise<unknown> => this.then(this.desk.edit(id, feedback));
  remove = (id: string): Promise<unknown> => this.then(this.desk.remove(id));
  removeVideo = (id: string): Promise<unknown> => this.then(this.desk.removeVideo(id));
  /** Chỉ những em trong `allowed` được dùng AI. */
  async allowOnly(allowed: ReadonlySet<string>): Promise<void> {
    const { desk } = this, changed = this.students.filter((s) => s.aiAllowed !== allowed.has(s.id));
    try { for (const s of changed) await desk.allow(s.id, allowed.has(s.id)); }
    finally { await this.load(); }
  }
  /** Làm xong thì tải lại để thấy kết quả. */
  private async then<T>(work: Promise<T>): Promise<T> {
    const result = await work;
    await this.load();
    return result;
  }
}
