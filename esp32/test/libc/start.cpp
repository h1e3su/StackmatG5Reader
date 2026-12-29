// Điểm vào của chương trình khi không có thư viện khởi động C.
extern "C" void exit(int code);
extern "C" void __main() {}
int main();
extern "C" void start() { exit(main()); }
