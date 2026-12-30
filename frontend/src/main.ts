// Dựng Model, View, Controller rồi nối chúng lại. Không có logic nào ở đây.
import { AccountController } from "./controllers/AccountController";
import { AdminController } from "./controllers/AdminController";
import { AppController } from "./controllers/AppController";
import { CfopController } from "./controllers/CfopController";
import { ClassController } from "./controllers/ClassController";
import { LookController } from "./controllers/LookController";
import { ReviewController } from "./controllers/ReviewController";
import { TimerController } from "./controllers/TimerController";
import { WebcamController } from "./controllers/WebcamController";
import { AccountModel } from "./models/account/AccountModel";
import { AdminModel } from "./models/account/AdminModel";
import { ApiClient } from "./models/account/ApiClient";
import { ClassroomModel } from "./models/account/ClassroomModel";
import { ReviewModel } from "./models/account/ReviewModel";
import { SyncModel, type SyncStorage } from "./models/account/SyncModel";
import { AnimationStore } from "./models/AnimationStore";
import { CfopModel } from "./models/CfopModel";
import { DataStore } from "./models/DataStore";
import { LookModel } from "./models/LookModel";
import { ScrambleModel } from "./models/ScrambleModel";
import { SessionModel } from "./models/SessionModel";
import { SettingsModel } from "./models/SettingsModel";
import { BleLink } from "./models/stackmat/bleLink";
import { SolveLedger } from "./models/stackmat/SolveLedger";
import { StackmatModel } from "./models/StackmatModel";
import { TimerModel } from "./models/TimerModel";
import { WebcamModel } from "./models/WebcamModel";
import { AdminView } from "./views/AdminView";
import { AppView } from "./views/AppView";
import { CameraView } from "./views/CameraView";
import { CaseDetailView } from "./views/CaseDetailView";
import { CaseListView } from "./views/CaseListView";
import { ClassView } from "./views/ClassView";
import { LoginView } from "./views/LoginView";
import { LookView } from "./views/LookView";
import { ResultsView } from "./views/ResultsView";
import { ReviewView } from "./views/ReviewView";
import { StackmatView } from "./views/StackmatView";
import { SubmitView } from "./views/SubmitView";
import { TimerView } from "./views/TimerView";
import { ToastView } from "./views/ToastView";
import { VoiceView } from "./views/VoiceView";
import { WebcamView } from "./views/WebcamView";

const storage: SyncStorage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};
const tabStorage = {
  getItem: (key: string) => sessionStorage.getItem(key),
  setItem: (key: string, value: string) => sessionStorage.setItem(key, value),
};
const store = new DataStore(storage);
const settings = new SettingsModel(store);
const timer = new TimerModel(() => settings.value);
const scrambles = new ScrambleModel(
  new Worker(new URL("./models/cube/scramble.worker.ts", import.meta.url), { type: "module" }));

const stackmat = new StackmatModel(new BleLink(), new SolveLedger(storage));

const toast = new ToastView();
const timerView = new TimerView();
new LookController(new LookModel(store), new AnimationStore(), new LookView(), timerView);
const timerPage = new TimerController(
  timer, stackmat, new SessionModel(store), scrambles, settings,
  timerView, new StackmatView(), new ResultsView(), toast, new VoiceView());
const cfop = new CfopModel(store);
const cfopPage = new CfopController(cfop, new CaseListView(), new CaseDetailView(), toast);
const webcamPage = new WebcamController(
  new WebcamModel(settings.value.cameraSide), cfop, scrambles, settings, new CameraView(), new WebcamView(), toast);
const api = new ApiClient();
const account = new AccountModel(store, storage, tabStorage, api, new SyncModel(store, storage, api));
const accountPage = new AccountController(account, new LoginView(), toast);
const classPage = new ClassController(account, new ClassroomModel(api), cfop, store, new ClassView(), toast, (hash) => accountPage.require(hash));
const reviewPage = new ReviewController(account, new ReviewModel(api), settings, new ReviewView(), new SubmitView(), toast, (hash) => accountPage.require(hash));
const adminPage = new AdminController(account, new AdminModel(api), new AdminView(), toast, (hash) => accountPage.require(hash));
new AppController(store, settings, timerPage, cfopPage, webcamPage, accountPage, classPage, reviewPage, adminPage, new AppView(), toast);
void account.start();
