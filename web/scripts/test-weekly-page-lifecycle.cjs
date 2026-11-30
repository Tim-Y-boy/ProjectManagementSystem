const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const {parse}=require('@vue/compiler-sfc');
const v=require('vue');
const layout=fs.readFileSync(path.join(__dirname,'../src/layouts/MainLayout.vue'),'utf8');
const renderer=v.createRenderer({
 createElement:tag=>({tag,children:[],parent:null}),createText:text=>({text}),createComment:text=>({text}),
 setText:(node,text)=>node.text=text,setElementText:(node,text)=>node.text=text,
 parentNode:node=>node.parent,nextSibling:()=>null,patchProp:()=>{},
 insert(node,parent){if(node.parent){const a=node.parent.children;const i=a.indexOf(node);if(i>=0)a.splice(i,1);}node.parent=parent;parent.children.push(node);},
 remove(node){if(node.parent){const a=node.parent.children;const i=a.indexOf(node);if(i>=0)a.splice(i,1);node.parent=null;}},
});
async function scenario(legacy){
 const route=v.reactive({name:'daily-report',path:'/daily-report',fullPath:'/daily-report?week=1',query:{week:1}});
 const calls=[];let instances=0;
 const WorkReports=v.defineComponent({name:'WorkReports',setup(){const id=++instances;v.watch(()=>route.query.week,week=>calls.push({id,week}));return()=>v.h('div');}});
 const Other=v.defineComponent({name:'Other',setup:()=>()=>v.h('div')});
 const expression=layout.match(/const pageKey = computed\((.*)\);/)[1];
 const key=legacy?v.computed(()=>route.fullPath):vm.runInNewContext('computed('+expression+')',{computed:v.computed,route});
 const exclude=legacy?undefined:layout.match(/<KeepAlive[^>]*exclude="([^"]+)"/)[1];
 const app=renderer.createApp({setup:()=>()=>v.h(v.KeepAlive,{max:12,exclude},{default:()=>[v.h(route.name==='daily-report'?WorkReports:Other,{key:key.value})]})});
 app.mount({children:[]});
 route.query.week=2;route.fullPath='/daily-report?week=2';await v.nextTick();
 calls.length=0;
 route.query.week=3;route.fullPath='/daily-report?week=3';await v.nextTick();
 const weekThreeWatchers=new Set(calls.filter(x=>x.week===3).map(x=>x.id)).size;
 route.name='tasks';route.path='/tasks';route.fullPath='/tasks';await v.nextTick();
 calls.length=0;route.query.week=4;await v.nextTick();
 const hiddenWatchers=calls.length;
 app.unmount();return {weekThreeWatchers,hiddenWatchers};
}
test('old full-URL cache reproduces competing weekly watchers; fixed layout keeps one and disposes it on leave',async()=>{
 const old=await scenario(true);
 assert.ok(old.weekThreeWatchers>1,'reproduce multiple report instances responding to one route');
 assert.ok(old.hiddenWatchers>0,'cached report watches keep running off-screen');
 const fixed=await scenario(false);
 assert.equal(fixed.weekThreeWatchers,1);
 assert.equal(fixed.hiddenWatchers,0);
});
test('weekly detail response arriving after unmount is discarded',async()=>{
 const source=parse(fs.readFileSync(path.join(__dirname,'../src/views/ProjectWeeklyReports.vue'),'utf8')).descriptor.scriptSetup.content.replace(/^import .*;\r?$/gm,'');
 let dispose,resolve;
 const context={...v,onUnmounted:fn=>dispose=fn,watch:()=>{},
 useRoute:()=>({query:{projectId:'29',weekStart:'2026-11-23'}}),useRouter:()=>({}),
 useAuthStore:()=>({has:()=>false}),useWeeklyReportUnreadStore:()=>({markSeen:()=>{throw Error('stale detail marked seen');}}),
 currentWeeklyMonday:()=> '2026-11-23',weeklyMonday:value=>value,
 projectWeeklyReportsApi:{detail:()=>new Promise(r=>resolve=r)},
 };
 vm.runInNewContext(ts.transpileModule(source+'\nglobalThis.page={load,detail};',{compilerOptions:{target:ts.ScriptTarget.ES2021}}).outputText,context);
 const loading=context.page.load();dispose();resolve({projectId:29,weekStart:'2026-11-23',version:4});await loading;
 assert.equal(context.page.detail.value,undefined);
});
