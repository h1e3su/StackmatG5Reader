import type { Server } from "node:http";
export function isFile(path: string): boolean;
export function frontServer(options: { dist: string; api: string; behindProxy?: boolean }): Server;
