import js from '@eslint/js';
import parser from '@typescript-eslint/parser';
import plugin from '@typescript-eslint/eslint-plugin';
import globals from 'globals';
export default [
 {ignores:['**/dist/**','**/node_modules/**','.local/**','coverage/**','packages/database/src/migrations/**','infrastructure/validation/static-ambient.d.ts']},
 {...js.configs.recommended,languageOptions:{globals:{...globals.node}}},
 {files:['apps/wondernest-web/public/**/*.js','apps/founder-command-center/public/**/*.js'],languageOptions:{globals:{...globals.browser}},rules:{'no-empty':['error',{allowEmptyCatch:true}]}},
 {files:['apps/wondernest-web/public/sw.js'],languageOptions:{globals:{...globals.browser,...globals.serviceworker}},rules:{'no-empty':['error',{allowEmptyCatch:true}]}},
 {files:['**/*.ts','**/*.tsx'],languageOptions:{parser,parserOptions:{project:'./tsconfig.typecheck.json',tsconfigRootDir:import.meta.dirname},globals:{...globals.node,...globals.browser}},plugins:{'@typescript-eslint':plugin},rules:{...plugin.configs['recommended-type-checked'].rules,'no-undef':'off','@typescript-eslint/no-explicit-any':'error','@typescript-eslint/no-floating-promises':'error','@typescript-eslint/consistent-type-imports':['error',{prefer:'type-imports'}],'@typescript-eslint/no-unused-vars':['error',{argsIgnorePattern:'^_',varsIgnorePattern:'^_'}],'@typescript-eslint/no-unsafe-assignment':'off','@typescript-eslint/no-misused-promises':'off','@typescript-eslint/require-await':'off','@typescript-eslint/no-unnecessary-type-assertion':'off','no-console':['error',{allow:['warn','error']}]}}
];
