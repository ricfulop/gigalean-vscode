delete process.env.ELECTRON_RUN_AS_NODE
const {runTests}=require('@vscode/test-electron')
const {buildSync}=require('esbuild')
const {resolve,join}=require('node:path')
const {mkdtempSync,mkdirSync,writeFileSync,rmSync}=require('node:fs')
const {tmpdir}=require('node:os')
buildSync({entryPoints:['src/lean.ts'],outfile:'dist/lean-test.cjs',platform:'node',bundle:true})
const profile=mkdtempSync(join(tmpdir(),'gigalean-test-'))
mkdirSync(join(profile,'User'))
writeFileSync(join(profile,'User','settings.json'),JSON.stringify({'chat.disableAIFeatures':true,'workbench.startupEditor':'none'}))
runTests({extensionDevelopmentPath:resolve('.'),extensionTestsPath:resolve('test/host.cjs'),
  launchArgs:['--user-data-dir='+profile,'--disable-extensions','--skip-welcome','--skip-release-notes','--disable-workspace-trust',resolve('test/fixture')]}).catch(e=>{console.error(e);process.exitCode=1})
  .finally(()=>rmSync(profile,{recursive:true,force:true,maxRetries:3}))
