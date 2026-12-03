import { useEffect, useState } from 'react';
import type { WorkflowView } from '../../../shared/desktop-protocol';
import { errorText, request } from '../api';
import { DEFAULT_PAGE_SIZE, PaginationBar, usePagination } from './Pagination';
import { Actions, Card, Disclosure, Field, Meta } from './ui';
const names: Record<string,string> = {'assistant-context':'对话上下文','organize-files':'文件分类副本','source-digest':'资料归纳'};
export function WorkflowPanel() {
  const [versions,setVersions]=useState<WorkflowView[]>([]);
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  const [source,setSource]=useState(''),[output,setOutput]=useState(''),[sources,setSources]=useState('');
  const refresh=async()=>setVersions(await request('workflow.list',{}));
  useEffect(()=>{let alive=true; void request('workflow.list',{}).then(v=>{if(alive)setVersions(v);}).catch(e=>{if(alive)setError(errorText(e));});return()=>{alive=false;};},[]);
  const action=async(work:()=>Promise<unknown>)=>{setBusy(true);setError('');try{await work();await refresh();}catch(e){setError(errorText(e));}finally{setBusy(false);}};
  const run=async(id:string)=>{const session=await request('session.create',{title:names[id]||id});if(!session.id)throw Error('会话创建失败');await request('turn.send',{session_id:session.id,text:id==='organize-files'?`整理 ${source} 的副本到 ${output}`:`归纳来源：${sources}`,lane:'background',workflow_id:id,workflow_input:id==='organize-files'?{source,output}:{sources:sources.split('\n').map(v=>v.trim()).filter(Boolean)}});setNotice('已创建后台任务；请在任务页查看结果，文件复制仍需审批。');};
  const pager = usePagination(versions, DEFAULT_PAGE_SIZE);
  return <Card label="工作流与进化" title="工作方式与进化记录" description="候选通过固定对照后才自动启用，先观察五次适用运行。启用不会自动派发任务。">
    {error&&<p className="error" role="alert">{error}</p>}{notice&&<p className="notice-banner" role="status">{notice}</p>}
    <Disclosure summary="运行受控办事场景">
      <p className="quiet">路径在设置的工作区内；文件整理只复制本层文件，资料支持 UTF-8 文件或公开链接。</p>
      <div className="fields">
        <Field label="输入目录"><input aria-label="整理输入目录" value={source} onChange={e=>setSource(e.target.value)}/></Field>
        <Field label="输出目录"><input aria-label="整理输出目录" value={output} onChange={e=>setOutput(e.target.value)}/></Field>
      </div>
      <Actions><button className="secondary-btn" disabled={busy||!source||!output} onClick={()=>void action(()=>run('organize-files'))}>预览分类副本</button></Actions>
      <Field label="资料来源（每行一个）"><textarea aria-label="资料来源" value={sources} onChange={e=>setSources(e.target.value)}/></Field>
      <Actions><button className="secondary-btn" disabled={busy||!sources} onClick={()=>void action(()=>run('source-digest'))}>归纳这些资料</button></Actions>
    </Disclosure>
    {versions.length>0&&<><div className="item-list">{pager.pageItems.map(v=><Disclosure key={v.version_id} summary={<>{names[v.definition.name]||v.definition.name} · {v.status} {v.active?'· 当前使用':''}</>}>
      <p>{v.reason}</p><Meta>版本 {v.version_id} · 观察 {v.observed}/5 · 来源 {v.evidence.join(', ')||'内置基线'}</Meta>
      <h4>改了什么</h4><pre>{v.diff}</pre>
      <h4>固定评测结果</h4>{v.evaluation.metric==='physical_source_reads'&&<p>相同资料任务的文件读取：{String(v.evaluation.before)} → {String(v.evaluation.after)} 次；{String(v.evaluation.cases)} 次对照，来源与引用保持一致。耗时只作观测，不证明语义理解提升。</p>}<pre>{JSON.stringify(v.evaluation,null,2)}</pre>
      <Actions>{v.status==='candidate'&&<button className="secondary-btn" disabled={busy} onClick={()=>void action(()=>request('workflow.evaluate',{version_id:v.version_id}))}>对照评测</button>}{v.active&&<button className="secondary-btn" disabled={busy} onClick={()=>void action(()=>request('workflow.disable',{version_id:v.version_id}))}>停用此工作流</button>}{!v.active&&['stable','probation'].includes(v.status)&&<button className="secondary-btn" disabled={busy} onClick={()=>void action(()=>request('workflow.enable',{version_id:v.version_id}))}>恢复启用</button>}{v.active&&v.parent_id&&<button className="danger-btn" disabled={busy} onClick={()=>void action(()=>request('workflow.rollback',{version_id:v.version_id}))}>否定这次改变并回退</button>}</Actions>
    </Disclosure>)}</div><PaginationBar page={pager.page} totalPages={pager.totalPages} total={pager.total} pageSize={pager.pageSize} onChange={pager.setPage} /></>}
  </Card>;
}
