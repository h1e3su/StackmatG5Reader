// Dựng Model, View, Controller rồi nối chúng lại. Không có logic nào ở đây.
import { AppController } from "./controllers/AppController";
import { CfopController } from "./controllers/CfopController";
import { LookController } from "./controllers/LookController";
import { TimerController } from "./controllers/TimerController";
import { WebcamController } from "./controllers/WebcamController";
import { CfopModel } from "./models/CfopModel";
import { DataStore, type KeyValueStore } from "./models/DataStore";
import { LookModel } from "./models/LookModel";
import { ScrambleModel } from "./models/ScrambleModel";
import { SessionModel } from "./models/SessionModel";
import { SettingsModel } from "./models/SettingsModel";
import { BleLink } from "./models/stackmat/bleLink";
import { SolveLedger } from "./models/stackmat/SolveLedger";
import { StackmatModel } from "./models/StackmatModel";
import { TimerModel } from "./models/TimerModel";
import { WebcamModel } from "./models/WebcamModel";
import { AppView } from "./views/AppView";
import { CameraView } from "./views/CameraView";
import { CaseDetailView } from "./views/CaseDetailView";
import { CaseListView } from "./views/CaseListView";
import { LookView } from "./views/LookView";
import { ResultsView } from "./views/ResultsView";
import { StackmatView } from "./views/StackmatView";
import { TimerView } from "./views/TimerView";
import { ToastView } from "./views/ToastView";
import { WebcamView } from "./views/WebcamView";

const storage: KeyValueStore = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
};
const store = new DataStore(storage);
const settings = new SettingsModel(store);
const timer = new TimerModel(() => settings.value);
const scrambles = new ScrambleModel(
  new Worker(new URL("./models/cube/scramble.worker.ts", import.meta.url), { type: "module" }));

const stackmat = new StackmatModel(new BleLink(), new SolveLedger(storage));

const toast = new ToastView();
const timerView = new TimerView();
new LookController(new LookModel(store), new LookView(), timerView);
const timerPage = new TimerController(
  timer, stackmat, new SessionModel(store), scrambles, settings,
  timerView, new StackmatView(), new ResultsView(), toast);
const cfop = new CfopModel(store);
const cfopPage = new CfopController(cfop, new CaseListView(), new CaseDetailView(), toast);
const webcamPage = new WebcamController(
  new WebcamModel(settings.value.cameraSide), cfop, scrambles, settings, new CameraView(), new WebcamView(), toast);
new AppController(store, settings, timerPage, cfopPage, webcamPage, new AppView(), toast);
