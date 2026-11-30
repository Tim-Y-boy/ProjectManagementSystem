const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
function setup(page={pathname:'/tasks',search:'',hash:''}){
 let token='old'; const auth={token:'old',user:{id:1},isLoggingOut:false,readOnly:false};
 const messages=[],redirects=[];let before,success,failure;
 class CanceledError extends Error{constructor(msg){super(msg);this.cancelled=true}}
 const axios={CanceledError,isCancel:e=>!!e.cancelled,create:()=>({interceptors:{request:{use:f=>before=f},response:{use:(a,b)=>{success=a;failure=b}}}})};
 let source=fs.readFileSync(require('node:path').join(__dirname,'../src/api/request.ts'),'utf8').replace(/^import .*;\r?$/gm,'').replace(/import\.meta\.env\.VITE_API_BASE/g,"'/api'").replace(/import\.meta\.env\.BASE_URL/g,"'/'");
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2021}}).outputText,{exports:{},Blob,axios,ElMessage:{error:m=>messages.push(m)},useAuthStore:()=>auth,localStorage:{getItem:()=>token,removeItem:()=>token=''},location:{...page,replace:p=>redirects.push(p)}});
 return {auth,messages,redirects,before,success,failure,setToken:t=>{token=t;auth.token=t}};
}

test('duplicate material errors can be handled inline without hiding other failures',async()=>{
 for(const [inline,status,message,silent] of [[true,409,'该文件与任务已提交的文件重名',true],[false,409,'该文件与任务已提交的文件重名',false],[true,403,'无权保存',false],[true,409,'资料版本已更新',false]]) {
  const s=setup(),cfg=s.before({url:'/tasks/59/progress-save',headers:{},inlineDuplicateName:inline});
  await assert.rejects(s.failure({config:cfg,response:{status,data:{message}}}),e=>e.inlineDuplicateName===silent && e.messageShown===!silent);
  assert.equal(s.messages.length,silent?0:1);
 }
});
test('optional missing route is silent, but real 404s and permissions still show errors',async()=>{
 for(const [status,message,missing] of [[404,'Cannot GET /api/tasks/80/project-assets',true],[404,'任务不存在',false],[403,'无权查看',false]]){
  const s=setup(),cfg=s.before({url:'/tasks/80/project-assets',headers:{},allowMissingRoute:true});
  await assert.rejects(s.failure({config:cfg,response:{status,data:{message}}}),e=>e.missingRoute===missing);
  assert.equal(s.messages.length,missing?0:1);
 }
});
test('logout silently cancels active responses and blocks new private requests',async()=>{
 const s=setup(),cfg=s.before({url:'/tasks',headers:{}});s.auth.isLoggingOut=true;
 assert.throws(()=>s.before({url:'/dashboard/my-todo',headers:{}}),e=>e.cancelled&&e.messageShown);
 await assert.rejects(s.failure({config:cfg,response:{status:401,data:{message:'未登录'}}}),e=>e.cancelled);
 await assert.rejects(s.success({config:cfg,data:{code:0,data:['old']}}),e=>e.cancelled);
 s.auth.isLoggingOut=false;s.setToken('');
 assert.throws(()=>s.before({url:'/tasks',headers:{}}),e=>e.cancelled);
 assert.equal(s.messages.length,0);assert.equal(s.redirects.length,0);
});
test('parallel expired requests show one error and cannot clear a new login',async()=>{
 const s=setup(),a=s.before({url:'/tasks',headers:{}}),b=s.before({url:'/reports',headers:{}});
 const err=config=>({config,response:{status:401,data:{message:'登录已过期'}}});
 await assert.rejects(s.failure(err(a)));await assert.rejects(s.failure(err(b)));
 assert.equal(s.messages.length,1);assert.equal(s.redirects.length,1);assert.equal(s.auth.user,null);
 s.setToken('new');await assert.rejects(s.failure(err(b)),e=>e.cancelled);assert.equal(s.auth.token,'new');
});
test('login failures and current business errors remain visible',async()=>{
 const s=setup();s.setToken('');const cfg=s.before({url:'/auth/mock/login',headers:{}});
 await assert.rejects(s.failure({config:cfg,response:{status:401,data:{message:'密码错误'}}}));
 assert.equal(s.messages[0],'密码错误');assert.equal(s.redirects.length,0);
 s.setToken('new');const business=s.before({url:'/tasks',headers:{}});
 await assert.rejects(s.failure({config:business,response:{status:400,data:{message:'请填写任务'}}}));
 assert.equal(s.messages[1],'请填写任务');
});

test('file response errors decode JSON blobs and keep a single meaningful message',async()=>{
 const s=setup(),cfg=s.before({url:'/tasks/59/assets/1/preview',headers:{}});
 await assert.rejects(s.failure({config:cfg,response:{status:404,data:new Blob([JSON.stringify({message:'文件不存在或已被移除'})],{type:'application/json'})}}),e=>e.message==='文件不存在或已被移除'&&e.messageShown);
 assert.deepEqual(s.messages,['文件不存在或已被移除']);
 await assert.rejects(s.failure({config:cfg,response:{status:502,data:new Blob(['<html>Bad gateway</html>'])}}),e=>e.message==='请求失败，请稍后重试');
});

test('expired reminder sessions retain project and historical week across login and OAuth callback',async()=>{
 const {parse}=require('@vue/compiler-sfc');
 const vue=require('vue');
 const loginSource=parse(fs.readFileSync(require('node:path').join(__dirname,'../src/views/Login.vue'),'utf8')).descriptor.scriptSetup.content.replace(/^import .*;\r?$/gm,'');
 for(const pathname of ['/daily-report','/mobile/daily-report']) {
  const page={pathname,search:'?tab=weekly&projectId=19&weekStart=2026-11-16',hash:'#report'};
  const original=page.pathname+page.search+page.hash;
  const s=setup(page),cfg=s.before({url:'/auth/me',headers:{}});
  await assert.rejects(s.failure({config:cfg,response:{status:401,data:{message:'登录已过期'}}}));
  const loginUrl=new URL(s.redirects[0],'https://test.invalid');
  assert.equal(loginUrl.searchParams.get('redirect'),original);
  const session=new Map([['loginRedirect','/daily-report?tab=weekly&weekStart=2026-11-23']]);
  const destinations=[];
  const location={search:loginUrl.search,href:''};
  const context={...vue,onMounted:()=>{},URLSearchParams,location,
   useRouter:()=>({replace:async target=>destinations.push(target)}),useAuthStore:()=>({}),
   sessionStorage:{getItem:key=>session.get(key),setItem:(key,value)=>session.set(key,value),removeItem:key=>session.delete(key)},
  };
  vm.runInNewContext(ts.transpileModule(loginSource+'\nglobalThis.login={redirectToFeishu,finishLogin};',{compilerOptions:{target:ts.ScriptTarget.ES2021}}).outputText,context);
  context.login.redirectToFeishu({feishuConfigured:true,url:'https://auth.example/authorize'});
  assert.equal(session.get('loginRedirect'),original,'original reminder must replace an older login destination');
  location.search='?token=test-token';
  await context.login.finishLogin();
  assert.equal(destinations[0],original);
  assert.equal(session.has('loginRedirect'),false);
 }
});
