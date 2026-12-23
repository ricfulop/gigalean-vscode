import * as v from 'vscode'
import {randomBytes} from 'node:crypto'
import {Hit, isMathlibCore, sourceUrl} from 'gigalean-js'
export type Entry = {hit:Hit, local?:string, verified?:{tactic:string, ax:string}}
const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
export class Preview {
  private panel?:v.WebviewPanel
  private actions=new Map<string,()=>Promise<void>>()
  dispose(){this.panel?.dispose()}
  show(entry:Entry, action:(op:string, arg?:string)=>Promise<void>, extra?:{title:string;body:string;repos?:string[]}) {
    const {hit:h,verified,local}=entry
    if(!this.panel){
      const panel=v.window.createWebviewPanel('gigalean.details','GigaLean', {viewColumn:v.ViewColumn.Beside,preserveFocus:true},{enableScripts:true,localResourceRoots:[]})
      this.panel=panel
      panel.onDidDispose(()=>{this.panel=undefined;this.actions.clear()})
      panel.webview.onDidReceiveMessage(async key=>{
        const cb=this.actions.get(key)
        if(cb) await cb()
      })
    } else this.panel.reveal(undefined,true)
    const panel=this.panel
    panel.title='GigaLean · '+h.name
    const nonce=randomBytes(16).toString('hex')
    this.actions.clear()
    const button=(op:string,label:string,arg?:string)=>{
      const id=nonce+this.actions.size
      this.actions.set(id,()=>action(op,arg))
      return '<button data-id="'+id+'">'+esc(label)+'</button>'
    }
    let pinned=false
    try {sourceUrl(h);pinned=true} catch {pinned=false}
    const section=(title:string,text:string)=>'<h2>'+esc(title)+'</h2><pre>'+esc(text)+'</pre>'
    const file=h.repo+' • '+h.path+'#L'+h.line
    const status=h.sorry_free===false?'sorry detected near declaration':h.sorry_free===true?'No sorry detected in indexed window':'Scan unavailable'
    const scopeLabel=local?'Directly Callable (In Project)':isMathlibCore(h)?'Directly Callable (Mathlib / Core)':'External Reference (Not in Mathlib Core)'
    const headerBlock=h.source_header||h.type_sig
    panel.webview.html='<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src '+ "'none'; style-src 'nonce-"+nonce+"'; script-src 'nonce-"+nonce+"'"+'"><style nonce="'+nonce+'">'+
    'body{max-width:780px;margin:auto;padding:30px 22px 60px;line-height:1.55;overflow-wrap:anywhere}header,small{color:var(--vscode-descriptionForeground)}header,h2{font-weight:600;font-size:11px;letter-spacing:1.2px;text-transform:uppercase}h1{font:600 22px var(--vscode-editor-font-family);margin:10px 0}h2{margin:24px 0 7px}pre{white-space:pre-wrap;padding:14px;border-radius:5px;background:var(--vscode-textCodeBlock-background);font:14px/1.65 var(--vscode-editor-font-family)}button{cursor:pointer;font:inherit;color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground);border:1px solid var(--vscode-contrastBorder,transparent);padding:5px 11px;margin:4px 6px 4px 0;border-radius:3px}button:hover{background:var(--vscode-button-secondaryHoverBackground)}button:focus-visible{outline:2px solid var(--vscode-focusBorder)}.primary button{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}.ok{color:var(--vscode-testing-iconPassed)}.badge{display:inline-block;padding:2px 8px;border-radius:10px;font-size:11px;margin-bottom:8px;border:1px solid var(--vscode-panel-border)}p{white-space:pre-wrap}footer{margin-top:22px;border-top:1px solid var(--vscode-panel-border);padding-top:12px}</style></head><body>'+
    '<header>GigaLean &nbsp; / &nbsp; '+esc(h.kind)+' &nbsp; / &nbsp; '+esc(h.repo)+'</header><h1>'+esc(h.name)+'</h1>'+
    '<div class="badge">'+esc(scopeLabel)+'</div><br>'+
    '<small>'+esc(file)+'</small><pre>'+esc(headerBlock)+'</pre>'+
    (verified?'<div class="ok">✓ Checked by local Lean</div><pre>'+esc(verified.tactic)+'</pre><p>'+esc(verified.ax)+'</p><div class="primary">'+button('apply','Apply verified replacement')+'</div>':'')+
    (local?section('Local environment',local):'')+
    button('inspect','Declaration')+button('dependencies','Imports')+button('assumptions','Assumptions')+button('translate','Translate to English')+button('verify','Verify locally')+
    (extra?section(extra.title,extra.body)+(extra.repos||[]).map(repo=>button('repo','Search '+repo,repo)).join(''):'')+
    (h.impact_score!=null?section('Downstream impact','Score '+h.impact_score+' · '+h.downstream_corollaries+' corollaries · '+h.downstream_refs+' references'):'')+
    (h.doc?'<p>'+esc(h.doc)+'</p>':'')+'<footer>'+esc(status)+' · Transitive assumptions unknown<br><small>'+esc(h.head_sha||'Unpinned')+'</small><br>'+
    (pinned?button('source','Open pinned source'):'')+button('repo','Search this repository',h.repo)+'</footer>'+
    '<script nonce="'+nonce+'">const api=acquireVsCodeApi(); document.querySelectorAll("button").forEach(b=>b.onclick=()=>api.postMessage(b.dataset.id))</script></body></html>'
  }
}
