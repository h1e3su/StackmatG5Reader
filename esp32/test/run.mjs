// Biên dịch rồi chạy bài kiểm tra trên máy tính: node run.mjs
// Dùng trình biên dịch C++ có sẵn: biến môi trường CXX, g++, clang++, hoặc esp-clang của ESP-IDF.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sketch = join(here, "..", "StackmatBle");
const original = join(here, "..", "..", "StackmatG5Reader.ino");

const sources = [
  join(here, "test_stackmat.cpp"),
  // Phần dính phần cứng (BleLink và file .ino.cpp tạm của PlatformIO) chỉ biên dịch được cho ESP32.
  ...readdirSync(sketch)
    .filter((name) => name.endsWith(".cpp") && name !== "BleLink.cpp" && !name.endsWith(".ino.cpp"))
    .map((name) => join(sketch, name)),
];
// gnu++11 là chuẩn mà lõi Arduino-ESP32 2.x dùng.
const flags = ["-std=gnu++11", "-O1", "-Wall", "-Wextra", "-I", sketch, "-I", join(here, "stubs")];
if (existsSync(original)) flags.push(`-DORIGINAL_SKETCH="${original.replaceAll("\\", "/")}"`);

const run = (command, args) => spawnSync(command, args, { stdio: "inherit" }).status;
const works = (command) => spawnSync(command, ["--version"], { stdio: "ignore" }).status === 0;

function findEspClang() {
  const root = "C:/Espressif/tools/esp-clang";
  if (!existsSync(root)) return undefined;
  return readdirSync(root)
    .map((version) => join(root, version, "esp-clang", "bin"))
    .find((bin) => existsSync(join(bin, "clang++.exe")));
}

function build(output, folder) {
  const compiler = [process.env.CXX, "g++", "clang++"].find((name) => name && works(name));
  if (compiler) return run(compiler, [...flags, ...sources, "-o", output]) === 0;

  const bin = findEspClang();
  if (!bin) {
    console.error("Không tìm thấy trình biên dịch C++ nào. Đặt biến CXX trỏ tới g++ hoặc clang++.");
    return false;
  }
  // esp-clang không kèm thư viện C cho Windows: tự khai báo vài hàm và nối thẳng vào msvcrt.dll.
  const objects = [...sources, join(here, "libc", "start.cpp")].map((source, index) => {
    const object = join(folder, `${index}.o`);
    const status = run(join(bin, "clang++.exe"), [
      ...flags, "--target=x86_64-w64-mingw32", "-ffreestanding", "-fno-exceptions", "-fno-rtti",
      "-fsanitize=undefined", "-fsanitize-trap=undefined",
      "-isystem", join(here, "libc"), "-c", source, "-o", object,
    ]);
    return status === 0 ? object : undefined;
  });
  if (objects.includes(undefined)) return false;
  const msvcrt = join(process.env.SystemRoot ?? "C:/Windows", "System32", "msvcrt.dll");
  return run(join(bin, "ld.lld.exe"), [
    "-m", "i386pep", "-e", "start", "--subsystem", "console", ...objects, msvcrt, "-o", output,
  ]) === 0;
}

const folder = mkdtempSync(join(tmpdir(), "stackmat-test-"));
try {
  const output = join(folder, "test.exe");
  process.exitCode = build(output, folder) ? (run(output, []) ?? 1) : 1;
} finally {
  rmSync(folder, { recursive: true, force: true });
}
