import {execFile} from 'node:child_process'
import {existsSync, readdirSync, readFileSync} from 'node:fs'
import {join,dirname,delimiter,resolve} from 'node:path'
import {homedir} from 'node:os'

export function extractVersionTag(toolchain?: string): string {
  const raw = (toolchain || '').trim()
  if (!raw) return ''
  const idx = raw.indexOf(':v')
  if (idx >= 0) return raw.slice(idx + 2).trim()
  const colon = raw.indexOf(':')
  if (colon >= 0) return raw.slice(colon + 1).replace(/^v/, '').trim()
  return raw.replace(/^v/, '').trim()
}

export function toolchainCompatible(indexToolchain?: string, localVersion?: string): boolean {
  const idx = extractVersionTag(indexToolchain)
  const loc = extractVersionTag(localVersion)
  if (!idx || !loc) return true
  return idx === loc || idx.startsWith(loc) || loc.startsWith(idx)
}

export function detectToolchainVersion(folder?: string): string | undefined {
  if (!folder) return undefined
  let root = resolve(folder)
  for (let i = 0; i < 6; i++) {
    const tc = join(root, 'lean-toolchain')
    if (existsSync(tc)) {
      try {
        return extractVersionTag(readFileSync(tc, 'utf8')) || undefined
      } catch {
        return undefined
      }
    }
    if (dirname(root) === root) break
    root = dirname(root)
  }
  return undefined
}

export interface DetectedManifest {
  path: string
  hasCslib: boolean
  manifest: Record<string, unknown>
}

export function detectLakeManifest(folder?: string): DetectedManifest | undefined {
  if (!folder) return undefined
  let root = resolve(folder)
  for (let i = 0; i < 6; i++) {
    const mf = join(root, 'lake-manifest.json')
    if (existsSync(mf)) {
      try {
        const parsed = JSON.parse(readFileSync(mf, 'utf8')) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const obj = parsed as Record<string, unknown>
          const pkgs = Array.isArray(obj.packages) ? obj.packages : []
          const hasCslib = pkgs.some(p => {
            if (!p || typeof p !== 'object') return false
            const rec = p as Record<string, unknown>
            const name = typeof rec.name === 'string' ? rec.name.toLowerCase() : ''
            const url = typeof rec.url === 'string' ? rec.url.toLowerCase() : ''
            return name === 'cslib' || url.includes('leanprover/cslib')
          })
          return { path: mf, hasCslib, manifest: obj }
        }
      } catch {
        return undefined
      }
    }
    if (dirname(root) === root) break
    root = dirname(root)
  }
  return undefined
}

function exec(file: string, args: string[], cwd: string, input = '', env = process.env, signal?: AbortSignal) {
  return new Promise<{stdout:string; code:number}>((ok,fail)=>{
    const child = execFile(file,args,{cwd,env,signal,timeout:45000,maxBuffer:4*1024*1024,windowsHide:true},
      (err,stdout,stderr)=>{
        if (err && (typeof err.code !== 'number' || !stdout || err.killed))
          fail(new Error(stderr.slice(0,500) || err.message))
        else ok({stdout,code:err ? 1 : 0})
      })
    child.stdin?.on('error', e=>{ if ((e as NodeJS.ErrnoException).code !== 'EPIPE') fail(e) })
    child.stdin?.end(input)
  })
}
type Msg = {data:string;severity:string;kind:string;pos:{line:number;column:number}}
export const safeName = (s:string) => /^[A-Za-z_][A-Za-z_0-9']*(?:\.[A-Za-z_][A-Za-z_0-9']*)*$/.test(s)
  && !s.split('.').some(x=>['sorry','admit','by','exact','run_tac','unsafe','axiom','_'].includes(x))

export async function compiler(folder:string, binary?:string, signal?:AbortSignal) {
  let root=resolve(folder)
  while (!['lakefile.lean','lakefile.toml','lean-toolchain'].some(f=>existsSync(join(root,f)))) {
    if(dirname(root)===root) { root=folder; break }
    root=dirname(root)
  }
  const suffix=process.platform==='win32'?'.exe':''
  if(!binary) {
    const local=join(process.env.ELAN_HOME||join(homedir(),'.elan'),'bin','elan'+suffix)
    const result=await exec(existsSync(local)?local:'elan',['dump-state','--no-net'],folder,'',process.env,signal)
    const state=JSON.parse(result.stdout).toolchains
    const active=state.resolved_active
    const selected=state.installed.find((t:{resolved_name:string})=>t.resolved_name===(active?.live?.Ok??active?.cached))
    if(!selected) throw new Error('This project needs an installed Lean toolchain. Set GigaLean’s Lean executable to a local compiler.')
    binary=join(selected.path,'bin','lean'+suffix)
  }
  if (!existsSync(binary)) throw new Error('Select an installed Lean binary in GigaLean settings.')
  const packages=join(root,'.lake','packages')
  const libs=[root,...(existsSync(packages)?readdirSync(packages).map(n=>join(packages,n)):[])]
    .map(p=>join(p,'.lake','build','lib','lean')).filter(p=>existsSync(p))
  const env={...process.env,LEAN_PATH:[...libs,process.env.LEAN_PATH].filter(Boolean).join(delimiter)}
  const lean=binary
  return async (text:string)=>{
    const {stdout,code}=await exec(lean,['--stdin','--json'], root,text,env,signal)
    const messages:Msg[]=stdout.split(/\r?\n/).filter(Boolean).map(line=>{
      try {return JSON.parse(line)} catch {throw new Error('Unexpected compiler output. Check the Lean Messages panel.')}
    })
    const errors=messages.filter(m=>m.severity==='error')
    return {messages, ok:code===0&&!errors.length, error:errors[0]?.data}
  }
}
type Run = Awaited<ReturnType<typeof compiler>>
export interface Goal {text:string; offset:number; line:number; target:string; hint?:string}
export async function goalAt(run:Run, text:string, offset:number):Promise<Goal>{
  const prefix=text.slice(0,offset)
  if(text.slice(offset,offset+5)!=='sorry') throw new Error('Place the caret on a tactic-mode sorry.')
  const line=prefix.split('\n').length
  const column=Array.from(prefix.slice(prefix.lastIndexOf('\n')+1)).length
  const r=await run(prefix+'trace_state; exact?'+text.slice(offset+5))
  const trace=r.messages.find(m=>m.kind==='trace'&&m.pos.line===line&&m.pos.column===column)?.data
  const target=trace?.split('⊢').at(-1)?.trim()
  if(!trace?.includes('⊢')||!target) throw new Error(r.error||'Lean found no tactic goal here. Select sorry after by.')
  const suggestion=r.messages.find(m=>m.pos.line===line&&m.pos.column===column+13&&m.data.startsWith('Try this:'))
  const hint=suggestion?.data.match(/(?:^|\s)exact ([A-Za-z_][\w'.]*(?: [\w']+)*)\s*$/)?.[1]
  return {text,offset,line,target,hint}
}
export async function available(run:Run, text:string, names:string[]) {
  const keys=[...new Set(names.filter(safeName))]
  const start=text.split('\n').length+2
  const r=await run(text+'\n\n'+keys.map(n=>'#check '+n).join('\n'))
  const result=new Map<string,string>()
  for (const m of r.messages) {
    const n=keys[m.pos.line-start]
    if(n && m.severity==='information' && m.data.startsWith(n+' ')) result.set(n,m.data)
  }
  return result
}
export async function prove(run:Run, goal:Goal, name:string) {
  if(!safeName(name)) return
  const terms:string[]=[]
  if(goal.hint?.split(' ')[0]===name && goal.hint.split(' ').every(safeName)) terms.push('exact '+goal.hint)
  terms.push('apply '+name+' <;> assumption','exact '+name)
  for (const tactic of terms) {
    const candidate=goal.text.slice(0,goal.offset)+tactic+goal.text.slice(goal.offset+5)
    const checked=await run(candidate+'\n\n#print axioms '+name)
    const ax=checked.messages.find(m=>m.pos.line===candidate.split('\n').length+2 && m.severity==='information')?.data
    if(!checked.ok||!ax||/sorryAx/.test(ax)||checked.messages.some(m=>m.kind==='hasSorry')) continue
    const final=await run(candidate)
    if(final.ok && !final.messages.some(m=>m.kind==='hasSorry')) return {tactic,ax}
  }
}
