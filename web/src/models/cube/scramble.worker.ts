// Chạy ở luồng riêng để việc tìm scramble không làm đồng hồ bị giật.
import { randomScramble } from "./twoPhase";

self.onmessage = () => self.postMessage(randomScramble());
