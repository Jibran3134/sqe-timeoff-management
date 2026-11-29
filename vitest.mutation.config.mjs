import {defineConfig} from 'vitest/config';
export default defineConfig({test:{include:['tests/team/unit/**/*.test.mjs'],pool:'forks',maxWorkers:1,
  fileParallelism:false,testTimeout:15000,hookTimeout:30000,reporters:['dot']}});
