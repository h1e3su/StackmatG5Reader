// Đặt theme trước khi trang vẽ lần đầu để không nháy trắng. Phần còn lại do LookView lo.
// Để ở file riêng vì bản phát hành cấm mã viết thẳng trong HTML.
(() => {
  let theme = "auto";
  try { theme = JSON.parse(localStorage.getItem("cubetimer.look") ?? "{}").theme ?? "auto"; } catch { /* chưa lưu gì hoặc bị chặn */ }
  document.documentElement.dataset.theme = theme !== "auto" ? theme : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
})();
