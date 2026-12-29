/** Lưu clip vào thư mục clips của dự án. Trang không chạy bằng Vite thì tải file xuống như bình thường. */
export async function saveClip(file: Blob): Promise<{ folder: "project" | "downloads"; name: string }> {
  const answer = await fetch("/clips", { method: "POST", headers: { "content-type": "video/x-msvideo" }, body: file }).catch(() => null);
  if (answer?.status === 201) return { folder: "project", name: await answer.text() };
  const link = document.createElement("a"), name = `clip_${Date.now()}.avi`;
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return { folder: "downloads", name };
}
