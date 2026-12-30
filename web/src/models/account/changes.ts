/** So sánh và trộn dữ liệu của tài khoản theo từng dòng, để hai máy cùng ghi mà không đè mất của nhau. */
import type { Alg, CfopData, LearnStatus, Session, Solve } from "../types";
import type { AccountData, Changes } from "./api";

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const sameSolve = (a: Solve, b: Solve): boolean => a.ms === b.ms && a.penalty === b.penalty && a.scramble === b.scramble && a.at === b.at;
/** Máy chủ chỉ nhận số nguyên không âm; file sao lưu cũ có thể chứa số lẻ hoặc âm. */
const whole = (n: number): number => Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.round(n)));

export const pickAccountData = (d: AccountData): AccountData =>
  structuredClone({ settings: d.settings, sessions: d.sessions, cfop: d.cfop });

/** Những gì phải làm với `before` để thành `after`. */
export function diff(before: AccountData, after: AccountData): Changes {
  const c: Changes = { sessions: [], removedSessions: [], solves: [], removedSolves: [], algs: {}, status: {}, custom: [], removedCustom: [] };
  if (!same(before.settings, after.settings)) c.settings = after.settings;
  if (before.sessions.current !== after.sessions.current) c.current = after.sessions.current;

  const oldSessions = new Map(before.sessions.list.map((s, position) => [s.id, { name: s.name, position }]));
  const oldSolves = new Map(before.sessions.list.flatMap((s) => s.solves.map((v): [string, { solve: Solve; session: string }] => [v.id, { solve: v, session: s.id }])));
  const goneSessions = new Set(oldSessions.keys());
  after.sessions.list.forEach((s, position) => {
    const old = oldSessions.get(s.id);
    goneSessions.delete(s.id);
    if (old?.name !== s.name || old.position !== position) c.sessions.push({ id: s.id, name: s.name, position });
    for (const v of s.solves) {
      const o = oldSolves.get(v.id);
      oldSolves.delete(v.id);
      if (!o || o.session !== s.id || !sameSolve(o.solve, v)) c.solves.push({ ...v, ms: whole(v.ms), at: whole(v.at), session: s.id });
    }
  });
  c.removedSessions = [...goneSessions];
  // Lượt giải của phiên bị xoá mất theo phiên; chỉ cần kể những lượt xoá lẻ.
  c.removedSolves = [...oldSolves].filter(([, o]) => !goneSessions.has(o.session)).map(([id]) => id);

  for (const id of new Set([...Object.keys(before.cfop.algs), ...Object.keys(after.cfop.algs)]))
    if (!same(before.cfop.algs[id] ?? [], after.cfop.algs[id] ?? [])) c.algs[id] = after.cfop.algs[id] ?? [];
  for (const id of new Set([...Object.keys(before.cfop.status), ...Object.keys(after.cfop.status)]))
    if (before.cfop.status[id] !== after.cfop.status[id]) c.status[id] = after.cfop.status[id] ?? "new";
  const oldCustom = new Map(before.cfop.custom.map((x, position) => [x.id, { ...x, position }]));
  after.cfop.custom.forEach((x, position) => {
    const old = oldCustom.get(x.id);
    oldCustom.delete(x.id);
    if (old?.name !== x.name || old.base !== x.base || old.position !== position) c.custom.push({ ...x, position });
  });
  c.removedCustom = [...oldCustom.keys()];
  return structuredClone(c);
}

/** Số thứ đã đổi, để báo cho người dùng. */
export const countChanges = (c: Changes): number =>
  c.sessions.length + c.removedSessions.length + c.solves.length + c.removedSolves.length + c.custom.length + c.removedCustom.length +
  Object.keys(c.algs).length + Object.keys(c.status).length + (c.settings ? 1 : 0) + (c.current === undefined ? 0 : 1);
export const isEmpty = (c: Changes): boolean => countChanges(c) === 0;

/** Bản mới sau khi áp thay đổi; không sửa `data`. Cùng quy tắc với máy chủ. */
export function apply(data: AccountData, c: Changes): AccountData {
  const next = structuredClone(data), { cfop } = next;
  if (c.settings) next.settings = structuredClone(c.settings);

  const sessions = new Map(next.sessions.list.map((s, position) => [s.id, { ...s, position }]));
  for (const id of c.removedSessions) sessions.delete(id);
  for (const { id, name, position } of c.sessions) sessions.set(id, { id, name, position, solves: sessions.get(id)?.solves ?? [] });
  if (c.solves.length || c.removedSolves.length) {
    const moved = new Set([...c.removedSolves, ...c.solves.map((s) => s.id)]);
    const added = new Map<string, Solve[]>();
    for (const { session, ...solve } of c.solves) added.set(session, [...(added.get(session) ?? []), solve]);
    for (const id of added.keys()) if (!sessions.has(id)) sessions.set(id, { id, name: "Phiên khôi phục", position: 9999, solves: [] });
    for (const s of sessions.values()) {
      s.solves = s.solves.filter((v) => !moved.has(v.id));
      if (added.has(s.id)) s.solves = [...s.solves, ...added.get(s.id)!].sort((a, b) => a.at - b.at);
    }
  }
  next.sessions.list = [...sessions.values()].sort((a, b) => a.position - b.position).map(({ id, name, solves }): Session => ({ id, name, solves }));
  if (c.current !== undefined) next.sessions.current = c.current;

  for (const [id, algs] of Object.entries(c.algs)) if (algs.length) cfop.algs[id] = structuredClone(algs); else delete cfop.algs[id];
  for (const [id, s] of Object.entries(c.status)) if (s === "new") delete cfop.status[id]; else cfop.status[id] = s;
  const custom = new Map(cfop.custom.map((x, position) => [x.id, { ...x, position }]));
  for (const id of c.removedCustom) custom.delete(id);
  for (const x of c.custom) custom.set(x.id, x);
  cfop.custom = [...custom.values()].sort((a, b) => a.position - b.position).map(({ id, name, base }) => ({ id, name, base }));
  return next;
}

const RANK: Readonly<Record<LearnStatus, number>> = { new: 0, learning: 1, done: 2 };
function joinCfop(account: CfopData, local: CfopData): CfopData {
  const next = structuredClone(account);
  const names = new Set(next.custom.map((c) => c.id));
  next.custom.push(...local.custom.filter((c) => !names.has(c.id)));
  for (const [id, algs] of Object.entries(local.algs)) {
    const have = next.algs[id] ?? [], known = new Set(have.map((a) => a.text));
    const fresh: Alg[] = algs.filter((a) => !known.has(a.text));
    if (fresh.length) next.algs[id] = [...have, ...fresh];
  }
  for (const [id, s] of Object.entries(local.status)) if (RANK[s] > RANK[next.status[id] ?? "new"]) next.status[id] = s;
  return structuredClone(next);
}
/**
 * Gộp dữ liệu dùng lúc chưa đăng nhập vào tài khoản. Chỉ thêm, không xoá và không sửa thứ tài khoản đã có,
 * nên làm lại lần nữa cũng không sinh ra bản trùng. Tài khoản còn trống thì lấy luôn cài đặt trên máy.
 */
export function mergeLocal(account: AccountData, local: AccountData): AccountData {
  const next = pickAccountData(account), known = new Set(next.sessions.list.flatMap((s) => s.solves.map((v) => v.id)));
  const brandNew = !known.size && !Object.keys(next.cfop.algs).length && !Object.keys(next.cfop.status).length && !next.cfop.custom.length;
  // Tài khoản trống chỉ có phiên do web tự tạo.
  if (brandNew) next.sessions.list = [];
  for (const s of local.sessions.list) {
    const solves = s.solves.filter((v) => !known.has(v.id)), home = next.sessions.list.find((x) => x.id === s.id);
    if (home) home.solves = [...home.solves, ...structuredClone(solves)].sort((a, b) => a.at - b.at);
    else if (solves.length || brandNew) next.sessions.list.push(structuredClone({ ...s, solves }));
  }
  if (brandNew) next.settings = structuredClone(local.settings);
  if (brandNew || !next.sessions.list.some((s) => s.id === next.sessions.current)) next.sessions.current = local.sessions.current;
  next.cfop = joinCfop(next.cfop, local.cfop);
  return next;
}
export interface LocalExtras {
  solves: number;
  algs: number;
}
/** Dữ liệu trên máy còn gì mà tài khoản chưa có. */
export function extras(account: AccountData, local: AccountData): LocalExtras {
  const merged = mergeLocal(account, local);
  const solves = (d: AccountData): number => d.sessions.list.reduce((n, s) => n + s.solves.length, 0);
  const algs = (d: AccountData): number => Object.values(d.cfop.algs).reduce((n, a) => n + a.length, 0);
  return { solves: solves(merged) - solves(account), algs: algs(merged) - algs(account) };
}
