import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const app=process.argv[2]??'wondernest-web';
const source=resolve(repo,'apps',app,'public');const target=resolve(repo,'apps',app,'dist');
rmSync(target,{recursive:true,force:true});mkdirSync(target,{recursive:true});cpSync(source,target,{recursive:true});process.stdout.write(`Static ${app} built.
`);
