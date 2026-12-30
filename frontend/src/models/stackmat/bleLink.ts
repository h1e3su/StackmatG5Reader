import { HISTORY_UUID, SERVICE_UUID, SOLVE_UUID, STATUS_UUID } from "./protocol";

export interface LinkHandlers {
  onStatus(view: DataView): void;
  onSolve(view: DataView): void;
  onLost(): void;
}
/** Đường truyền tới ESP32. Tách ra để kiểm tra StackmatModel mà không cần Bluetooth. */
export interface StackmatLink {
  readonly supported: boolean;
  /** Mở hộp chọn thiết bị của trình duyệt. false: người dùng không chọn. */
  choose(): Promise<boolean>;
  /** Nối tới thiết bị đã chọn và bắt đầu nhận gói. */
  open(handlers: LinkHandlers): Promise<void>;
  readHistory(): Promise<DataView>;
  readStatus(): Promise<DataView>;
  close(): void;
}
/** Máy không có Bluetooth hoặc Bluetooth đang tắt. */
export class BluetoothOffError extends Error {}

// TypeScript chưa có kiểu cho Web Bluetooth; chỉ khai báo phần dùng tới.
interface Characteristic extends EventTarget {
  readonly value?: DataView;
  startNotifications(): Promise<unknown>;
  readValue(): Promise<DataView>;
}
interface GattServer {
  connect(): Promise<GattServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<{ getCharacteristic(uuid: string): Promise<Characteristic> }>;
}
interface Device extends EventTarget {
  readonly gatt: GattServer;
}
interface Bluetooth {
  getAvailability(): Promise<boolean>;
  requestDevice(options: { filters: { services: string[] }[] }): Promise<Device>;
}

export class BleLink implements StackmatLink {
  private readonly bluetooth = (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth;
  private device: Device | null = null;
  private status: Characteristic | null = null;
  private history: Characteristic | null = null;
  private handlers: LinkHandlers | null = null;
  /** Trình duyệt không cho chạy hai thao tác GATT cùng lúc. */
  private queue: Promise<unknown> = Promise.resolve();

  get supported(): boolean {
    return this.bluetooth !== undefined;
  }

  async choose(): Promise<boolean> {
    if (!this.bluetooth || !(await this.bluetooth.getAvailability())) throw new BluetoothOffError();
    let device: Device;
    try { device = await this.bluetooth.requestDevice({ filters: [{ services: [SERVICE_UUID] }] }); }
    catch (e) {
      if (e instanceof DOMException && e.name === "NotFoundError") return false;
      throw e;
    }
    if (device !== this.device) {
      device.addEventListener("gattserverdisconnected", () => { if (device === this.device) this.handlers?.onLost(); });
      this.device = device;
    }
    return true;
  }

  async open(handlers: LinkHandlers): Promise<void> {
    if (!this.device) throw new Error("Chưa chọn thiết bị");
    this.queue = Promise.resolve();
    this.handlers = handlers;
    const server = await this.device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE_UUID);
    const solve = await service.getCharacteristic(SOLVE_UUID);
    const status = await service.getCharacteristic(STATUS_UUID);
    const history = await service.getCharacteristic(HISTORY_UUID);
    await this.listen(solve, (view) => handlers.onSolve(view));
    await this.listen(status, (view) => handlers.onStatus(view));
    if (this.handlers !== handlers) throw new Error("Lần nối này đã bị bỏ");
    this.status = status;
    this.history = history;
  }
  readHistory(): Promise<DataView> {
    return this.read(this.history);
  }
  readStatus(): Promise<DataView> {
    return this.read(this.status);
  }
  close(): void {
    this.handlers = null;
    this.device?.gatt.disconnect();
  }

  private async listen(from: Characteristic, handler: (view: DataView) => void): Promise<void> {
    from.addEventListener("characteristicvaluechanged", () => { if (from.value) handler(from.value); });
    await from.startNotifications();
  }
  private read(from: Characteristic | null): Promise<DataView> {
    if (!from) return Promise.reject(new Error("Chưa kết nối"));
    const result = this.queue.then(() => from.readValue());
    this.queue = result.catch(() => undefined);
    return result;
  }
}
