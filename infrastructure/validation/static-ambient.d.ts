declare namespace NodeJS {
  interface ProcessEnv { [key: string]: string | undefined }
  interface Timeout { unref(): Timeout }
  interface ErrnoException extends Error { code?: string }
}
declare const process: { env: NodeJS.ProcessEnv; argv: string[]; pid: number; exitCode?: number; cwd(): string; stdout: { write(value: string): void }; stderr: { write(value: string): void }; exit(code?: number): never; on(event:string, handler:(...args:any[])=>void): void };
declare function setTimeout(handler:(...args:any[])=>void, timeout?:number, ...args:any[]): NodeJS.Timeout;
declare function setInterval(handler:(...args:any[])=>void, timeout?:number, ...args:any[]): NodeJS.Timeout;
declare function clearTimeout(timeout:any): void;
declare function clearInterval(timeout:any): void;
declare class Buffer extends Uint8Array {
  static from(value: string | ArrayBuffer | Uint8Array, encoding?: string): Buffer;
  static byteLength(value: string | ArrayBuffer | Uint8Array): number;
  toString(encoding?: string): string;
}
declare module 'node:crypto' {
  export function createHash(algorithm: string): { update(value: string | Uint8Array): any; digest(): Buffer; digest(encoding: 'hex' | 'base64'): string };
  export function createHmac(algorithm: string, key: string | Uint8Array): { update(value: string | Uint8Array): any; digest(encoding: 'hex' | 'base64'): string };
  export function createPublicKey(value: string | Buffer | object): any;
  export function createPrivateKey(value: string | Buffer | object): any;
  export function sign(algorithm: string | null, data: Buffer | Uint8Array, key: any): Buffer;
  export function verify(algorithm: string | null, data: Buffer | Uint8Array, key: any, signature: Buffer | Uint8Array): boolean;
  export function randomBytes(size: number): Buffer;
  export function randomUUID(): string;
  export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean;
  export function scryptSync(password: string | Buffer, salt: string | Buffer, keylen: number, options?: object): Buffer;
  export function scrypt(password: string | Buffer, salt: string | Buffer, keylen: number, options: object, callback: (error: Error | null, derivedKey: Buffer) => void): void;
  export function generateKeyPairSync(type: string, options?: any): { publicKey: any; privateKey: any };
}
declare module 'node:fs' {
  export function readFileSync(path: string | URL, encoding?: string): any;
  export function writeFileSync(path: string | URL, data: string | Uint8Array, options?: any): void;
  export function appendFileSync(path: string, data: string | Uint8Array, options?: any): void;
  export function existsSync(path: string): boolean;
  export function mkdirSync(path: string, options?: any): string | undefined;
  export function readdirSync(path: string, options?: any): any[];
  export function statSync(path: string): any;
}
declare module 'node:fs/promises' {
  export function readFile(path: string | URL, encoding?: string): Promise<any>;
  export function writeFile(path: string, data: string | Uint8Array, options?: any): Promise<void>;
  export function mkdir(path: string, options?: any): Promise<string | undefined>;
  export function rm(path: string, options?: any): Promise<void>;
  export function stat(path: string): Promise<{ size: number }>;
  export function readdir(path: string, options?: any): Promise<any[]>;
}
declare module 'node:path' {
  export function join(...paths: string[]): string;
  export function resolve(...paths: string[]): string;
  export function normalize(path: string): string;
  export function dirname(path: string): string;
  export function relative(from: string, to: string): string;
  export const sep: string;
}
declare module 'node:url' { export function fileURLToPath(url: string | URL): string; }
declare module 'node:http' { export type Server = any; }
declare module 'node:child_process' { export function spawnSync(command: string, args?: string[], options?: any): any; }
declare module 'express' {
  export interface Request { body: any; params: Record<string,string>; query: Record<string,any>; headers: Record<string,any>; header(name:string): string | undefined; principal?: any; context?: any; authPrincipal?: any; rawAccessToken?: string; wonderContext?: any; ip?: string; }
  export interface Response { locals: Record<string,any>; status(code:number): Response; json(value:any): Response; send(value:any): Response; setHeader(name:string,value:string): void; type(value:string): Response; end(value?:any): void; cookie(name:string,value:string,options?:any): Response; clearCookie(name:string,options?:any): Response; }
  export type NextFunction = (error?: unknown) => void;
  export interface Application { disable(name:string): Application; use(...args:any[]): any; get(path:string,...handlers:Array<(req:Request,res:Response,next:NextFunction)=>any>): any; post(path:string,...handlers:Array<(req:Request,res:Response,next:NextFunction)=>any>): any; put(path:string,...handlers:Array<(req:Request,res:Response,next:NextFunction)=>any>): any; patch(path:string,...handlers:Array<(req:Request,res:Response,next:NextFunction)=>any>): any; delete(path:string,...handlers:Array<(req:Request,res:Response,next:NextFunction)=>any>): any; listen(port:number,host?:string,callback?:()=>void): any; }
  interface ExpressFactory { (): Application; json(options?:any): any; static(path:string, options?:any): any; }
  const express: ExpressFactory;
  export default express;
}
declare module 'zod' { export const z: any; }
declare module 'pg' {
  export interface QueryResultRow { [column: string]: any }
  export interface QueryResult<T extends QueryResultRow = QueryResultRow> { rows: T[]; rowCount: number | null }
  export interface PoolClient { query<T extends QueryResultRow = QueryResultRow>(sql:string, values?:unknown[]):Promise<QueryResult<T>>; release(): void }
  export class Pool { constructor(config?: any); connect(): Promise<PoolClient>; query<T extends QueryResultRow = QueryResultRow>(sql:string, values?:unknown[]):Promise<QueryResult<T>>; end():Promise<void>; }
}
declare module 'drizzle-orm/node-postgres' { export type NodePgDatabase<T=any> = any; export function drizzle(...args:any[]):any; }
declare module 'drizzle-orm/pg-core' {
  export function bigint(...args:any[]): any; export function boolean(...args:any[]): any; export function integer(...args:any[]): any; export function jsonb(...args:any[]): any; export function numeric(...args:any[]): any; export function primaryKey(...args:any[]): any; export function text(...args:any[]): any; export function timestamp(...args:any[]): any; export function uniqueIndex(...args:any[]): any;
  export function customType<T=any>(config:any): any;
  export function pgSchema(name:string): { table(name:string, columns:any, extra?: (table:any)=>any): any };
}
declare module 'vitest' { export const describe:any; export const expect:any; export const it:any; export const beforeAll:any; export const afterAll:any; }
declare module 'pino' { export type Logger = any; const pino: any; export default pino; }
declare module 'ulid' { export function ulid(): string; }
declare module 'tsup' { export function defineConfig(config:any):any; }
declare module 'ioredis' { const Redis:any; export default Redis; }
declare module 'bullmq' { export const Queue:any; export const Worker:any; }
