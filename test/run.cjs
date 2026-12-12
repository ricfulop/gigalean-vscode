delete process.env.ELECTRON_RUN_AS_NODE
const {runTests}=require('@vscode/test-electron')
const {buildSync}=require('esbuild')
const {resolve}=require('node:path')
buildSync({entryPoints:['src/lean.ts'],outfile:'dist/lean-test.cjs',platform:'node',bundle:true})
runTests({extensionDevelopmentPath:resolve('.'),extensionTestsPath:resolve('test/host.cjs'),
  launchArgs:['--disable-extensions','--skip-welcome','--skip-release-notes','--disable-workspace-trust',resolve('test/fixture')]}).catch(e=>{console.error(e);process.exitCode=1})
