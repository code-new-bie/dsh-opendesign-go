import { defineConfig } from 'vitest/config'
import { transform } from 'esbuild'

export default defineConfig({
  // Node's native TS stripping does not lower standard decorators. Match the shipped esbuild target.
  plugins: [{ name: 'browser-login-standard-decorators', enforce: 'pre', async transform(code, id) {
    if (!id.replaceAll('\\', '/').endsWith('/src/browser-login-service.ts')) return
    return await transform(code, { loader: 'ts', target: 'es2022', sourcemap: true, tsconfigRaw: { compilerOptions: { experimentalDecorators: false } } })
  } }],
  test: {
    include: ['tests/**/*.spec.ts'],
    testTimeout: 15000,
  },
})
