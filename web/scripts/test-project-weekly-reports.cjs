const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require('typescript');
const vue = require('vue');
const { parse } = require('@vue/compiler-sfc');
const read = p => fs.readFileSync(path.join(__dirname, '../src', p), 'utf8');
const utilContext = { exports: {} };
vm.runInNewContext(ts.transpileModule(read('utils/project-weekly-report.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, utilContext);
const helpers = utilContext.exports;
const issueContext = { exports: {}, require: () => ({ http: {} }) };
vm.runInNewContext(ts.transpileModule(read('api/project-issues.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, issueContext);
const { needsIssueProgress } = issueContext.exports;
test('work reports routes and navigation stay accessible without daily-report permission', async () => {
 const auth = { isLoggedIn: true, user: { id: 1 }, readOnly: false, has: () => false };
 let routes, guard;
 const context = {
  exports: {}, useAuthStore: () => auth,
  useDailyReportStore: () => ({ allowed: false, refresh: async () => {} }),
  createWebHistory: () => ({}),
  createRouter: config => { routes = config.routes; return { beforeEach: fn => { guard = fn; } }; },
 };
 const source = read('router/index.ts').replace(/^import .*;\r?$/gm, '');
 vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.CommonJS } }).outputText, context);
 for (const parent of routes.filter(item => item.children)) {
  const route = parent.children.find(item => item.path === 'daily-report');
  assert.equal(route.meta.title, '周报/日报');
  assert.equal(route.meta.dailyReport, undefined);
  assert.equal(await guard({ ...route, path: parent.path === '/mobile' ? '/mobile/daily-report' : '/daily-report', query: { tab: 'weekly' } }), true);
 }
 assert.match(read('components/NavMenu.vue'), /name: 'daily-report', label: '周报\/日报'/);
 assert.match(read('views/mobile/MobileMine.vue'), /查看周报\/日报/);
 assert.match(read('views/WorkReports.vue'), /v-(?:else-)?if="tab === 'daily' && report.allowed"/);
});
function component(file, names, deps) {
 const script = parse(read(file)).descriptor.scriptSetup.content.replace(/^import .*;\r?$/gm, '');
 const context = { ...vue, ...helpers, needsIssueProgress, setTimeout, clearTimeout, onMounted:()=>{}, onUnmounted:()=>{}, useWeeklyReportUnreadStore: () => ({markSeen:()=>{},refresh:async()=>{}}), ...deps };
 vm.runInNewContext(ts.transpileModule(script + `\nglobalThis.page = { ${names} };`, { compilerOptions: { target: ts.ScriptTarget.ES2021 } }).outputText, context);
 return context.page;
}

test('submitted issue progress stays filled, survives reopening, and is not appended by report submission', async () => {
 const row = { id: 1, title: 'Issue', status: 'open', content: '', baseId: null, progressEntries: [], pendingProgress: '' };
 const props = vue.reactive({ detail: { projectId: 5, weekStart: '2026-11-16', version: 0, status: 'draft', canEdit: true, overallStatus: 'risk', achievements: 'Done', nextWeek: 'Next', issueProgress: [row] } });
 let ledger = [], appended = 0, failRefresh = false;
 const report = () => ({ ...props.detail, issueProgress: [{ ...row, content: ledger.at(-1)?.content || '', progressEntries: ledger, pendingProgress: '' }] });
 const deps = {
  defineProps: () => props, defineEmits: () => (_, value) => { props.detail = value; }, defineExpose: () => {},
  onBeforeRouteLeave: () => {}, onBeforeRouteUpdate: () => {}, useAuthStore: () => ({ readOnly: false }), useRefreshStore: () => ({ markProjectChanged: () => {} }),
  needsIssueProgress, ElMessage: { success: () => {}, warning: () => {}, error: () => {} }, ElMessageBox: { confirm: async () => {} },
  projectIssuesApi: {
   detail: async () => ({ version: 1 }),
   act: async (_, body) => {
    appended++; ledger = [...ledger, { id: appended, content: body.content, createdAt: '2026-11-20T02:00:00Z' }];
    return { status: 'open', nodes: ledger.map(entry => ({ ...entry, kind: 'progress', week_start: '2026-11-15T16:00:00.000Z', created_at: entry.createdAt })) };
   },
  },
  projectWeeklyReportsApi: {
   detail: async () => { if (failRefresh) throw Error('offline'); return report(); },
   save: async body => ({ ...props.detail, ...body, version: body.version + 1 }),
   submit: async body => {
    assert.equal(body.issueProgress[0].pendingProgress, '');
    assert.equal(needsIssueProgress(body.issueProgress[0]), false);
    return { ...report(), status: 'submitted', canEdit: false, version: body.version + 1 };
   },
  },
 };
 const page = component('components/weekly/WeeklyReportEditor.vue', 'form, submitProgress, submitReport, error', deps);
 page.form.value.issueProgress[0].pendingProgress = 'Contacted supplier';
 await page.submitProgress(1); await vue.nextTick();
 assert.equal(appended, 1);
 assert.equal(page.form.value.issueProgress[0].content, 'Contacted supplier');
 assert.equal(needsIssueProgress(page.form.value.issueProgress[0]), false);
 const tableProps = vue.reactive({ modelValue: page.form.value.issueProgress });
 const table = component('components/issues/IssueWeeklyTable.vue', 'missingCount, adding', {
  defineProps: () => tableProps, defineEmits: () => () => {}, needsIssueProgress, useRoute: () => ({}), useRouter: () => ({}),
 });
 assert.equal(table.missingCount.value, 0);
 table.adding.value = 1;
 tableProps.modelValue = tableProps.modelValue.map(item => ({ ...item, pendingProgress: 'Second update' }));
 await vue.nextTick(); assert.equal(table.adding.value, 1);
 tableProps.modelValue = tableProps.modelValue.map(item => ({ ...item, pendingProgress: '' }));
 await vue.nextTick(); assert.equal(table.adding.value, null);
 props.detail = report(); await vue.nextTick();
 assert.equal(needsIssueProgress(page.form.value.issueProgress[0]), false);
 await page.submitReport(); await vue.nextTick(); assert.equal(appended, 1);
 props.detail = { ...report(), status: 'draft', canEdit: true }; await vue.nextTick();
 page.form.value.issueProgress[0].pendingProgress = 'Another update';
 failRefresh = true;
 await page.submitProgress(1); await vue.nextTick();
 assert.equal(appended, 2);
 assert.equal(page.form.value.issueProgress[0].pendingProgress, '');
 assert.match(page.error.value, /进展已提交.*无需重复提交/);
});
test('week normalization handles month/year boundaries and reports prioritize risks', () => {
 assert.equal(helpers.weeklyMonday('2027-01-03'), '2026-12-28');
 assert.equal(helpers.weeklyMonday('2026-11-01'), '2026-10-26');
 assert.equal(helpers.weeklyMonday('invalid'), '');
 assert.equal(helpers.weeklyPriority({overallStatus:'blocked'}),0);
 assert.equal(helpers.weeklyPriority({overallStatus:'risk'}),1);
 assert.equal(helpers.weeklyPriority({overallStatus:'normal',coordination:'Need support'}),2);
 assert.equal(helpers.weeklyPriority({overallStatus:'normal'}),3);
});
test('previous-week deep link loads exact detail and project history requests all weeks', async () => {
 const calls=[]; let watcher;
 const route=vue.reactive({query:{projectId:'42',weekStart:'2026-10-26'},path:'/daily-report'});
 const page=component('views/ProjectWeeklyReports.vue','load, detail, week', {
  useRoute:()=>route,useRouter:()=>({}),useAuthStore:()=>({has:()=>false}),watch:fn=>{watcher=fn},
  projectWeeklyReportsApi:{detail:async(...args)=>{calls.push(args);return {projectId:42}},list:async args=>{calls.push(args);return []}},
 });
 await page.load(); assert.equal(page.week.value,'2026-10-26'); assert.deepEqual(calls[0],[42,'2026-10-26']);
 route.query={projectId:'42',history:'1'}; await page.load();
 assert.equal(calls[1].allWeeks,true); assert.equal(calls[1].projectId,42); assert.equal(calls[1].weekStart,undefined);
});

test('editable weekly reports are separated ahead of view-only reports, including saved reports', () => {
 const auth=vue.reactive({has:()=>false,readOnly:false});
 const page=component('views/ProjectWeeklyReports.vue','rows, reportSections, status', {
  useRoute:()=>({query:{},path:'/daily-report'}),useRouter:()=>({}),useAuthStore:()=>auth,watch:()=>{},
 });
 page.rows.value=[
  {projectId:4,canEdit:false,status:'missing'},
  {projectId:5,canEdit:true,status:'missing'},
  {projectId:6,canEdit:true,status:'submitted'},
  {projectId:7,canEdit:false,status:'submitted'},
 ];
 assert.equal(page.reportSections.value[0].key,'write');
 assert.equal(page.reportSections.value[0].rows.map(r=>r.projectId).join(','),'5,6');
 assert.equal(page.reportSections.value[1].rows.map(r=>r.projectId).join(','),'4,7');
 page.status.value='submitted';
 assert.equal(page.reportSections.value[0].rows.length,1);
 auth.readOnly=true;
 assert.equal(page.reportSections.value.length,1);
 assert.equal(page.reportSections.value[0].key,'view');
 assert.equal(page.reportSections.value[0].rows.length,2);
});
test('saved reports remain editable; save conflicts preserve input; readonly cannot save', async () => {
 const detail=vue.reactive({projectId:42,weekStart:'2026-10-26',version:2,status:'submitted',canEdit:true,overallStatus:'normal',achievements:'partial work',risks:'',coordination:'',nextWeek:''});
 const auth=vue.reactive({readOnly:false}); const calls=[]; let changed=0; let fail=false;
 const page=component('components/weekly/WeeklyReportEditor.vue','save, form, editable, error', {
  defineProps:()=>({detail}), defineEmits:()=>()=>{},defineExpose:()=>{},
  onBeforeRouteLeave:()=>{},onBeforeRouteUpdate:()=>{},useAuthStore:()=>auth,useRefreshStore:()=>({markProjectChanged:()=>changed++}),
  ElMessage:{success:()=>{}}, ElMessageBox:{confirm:async()=>{}},
  projectWeeklyReportsApi:{save:async body=>{calls.push(body);if(fail)throw new Error('conflict');return detail}},
 });
 assert.equal(page.editable.value,true);
 page.form.value.achievements='Changed'; await page.save(); assert.equal(changed,1); assert.equal(calls[0].version,2);
 page.form.value.achievements='unfinished notes'; fail=true; await page.save();
 assert.equal(page.error.value,'conflict'); assert.equal(page.form.value.achievements,'unfinished notes');
 auth.readOnly=true; await page.save(); assert.equal(calls.length,2);
 auth.readOnly=false; detail.canEdit=false; assert.equal(page.editable.value,false);
 await page.save(); assert.equal(calls.length,2);
 const template=parse(read('components/weekly/WeeklyReportEditor.vue')).descriptor.template.content;
 assert.doesNotMatch(template,/正式提交|保存草稿|修订|历史版本/);
});

test('weekly evidence groups by task identity, sorts newest first and preserves history', () => {
 const evidence={updates:[
  {id:1,taskId:7,taskTitle:'Same title',workDate:'2026-11-02',risk:'Earlier risk'},
  {id:2,taskId:7,taskTitle:'Same title',workDate:'2026-11-04'},
  {id:3,taskId:8,taskTitle:'Same title',workDate:'2026-11-03'},
 ],assets:[],tasks:[]};
 const page=component('components/weekly/WeeklyEvidence.vue','groups',{
  defineProps:()=>({evidence}),watch:()=>{},formatBeijingTime:value=>value,
 });
 assert.equal(page.groups.value.length,2);
 assert.equal(page.groups.value[0].items[0].id,2);
 assert.equal(page.groups.value[0].items[1].risk,'Earlier risk');
 assert.equal(evidence.updates[0].id,1);
 assert.equal(page.groups.value[1].items[0].taskId,8);
});
test('active tasks without current updates retain history access without duplicating updated tasks', async () => {
 const evidence={updates:[{id:10,taskId:7,workDate:'2026-11-04'}],assets:[],tasks:[],activeTasks:[
  {id:7,taskId:7},{id:8,taskId:8,taskTitle:'Still running',hasHistory:true,sourcePath:'/tasks?taskId=8'}]};
 const page=component('components/weekly/WeeklyEvidence.vue','groups,history,loadHistory',{
  defineProps:()=>({evidence,weekStart:'2026-11-02',weekEnd:'2026-11-08'}),watch:()=>{},formatBeijingTime:value=>value,
  tasksApi:{dailyUpdates:async id=>{assert.equal(id,8);return [{id:20,workDate:'2026-10-29',content:'Earlier progress'}];}},
 });
 assert.equal(page.groups.value.length,2);
 const missing=page.groups.value[1];
 assert.equal(missing.items.length,0);
 assert.equal(missing.task.taskTitle,'Still running');
 await page.loadHistory(missing);
 assert.equal(page.history[missing.key].items[0].content,'Earlier progress');
 assert.equal(page.history[missing.key].items[0].sourcePath,'/tasks?taskId=8');
});
test('other-week progress loads lazily, excludes selected week and retries failures', async () => {
 const current={id:2,taskId:7,workDate:'2026-11-04',sourcePath:'/tasks?taskId=7'};
 let calls=0;
 const page=component('components/weekly/WeeklyEvidence.vue','groups, history, loadHistory',{
  defineProps:()=>({evidence:{updates:[current],assets:[],tasks:[]},weekStart:'2026-11-02',weekEnd:'2026-11-08'}),
  watch:()=>{},formatBeijingTime:value=>value,
  tasksApi:{dailyUpdates:async()=>{ calls++; if(calls===1) throw Error('offline'); return [current,{id:3,workDate:'2026-11-03'},{id:1,workDate:'2026-10-26',content:'Earlier week'}]; }},
 });
 assert.equal(calls,0);
 const group=page.groups.value[0];
 await page.loadHistory(group);
 assert.ok(page.history[group.key].error);
 await page.loadHistory(group);
 assert.equal(page.history[group.key].items.length,1);
 assert.equal(page.history[group.key].items[0].content,'Earlier week');
 assert.equal(page.history[group.key].items[0].sourcePath,current.sourcePath);
 await page.loadHistory(group);
 assert.equal(calls,2);
});
test('autosave refresh preserves expanded history including in-flight requests', async () => {
 const props=vue.reactive({projectId:5,weekStart:'2026-11-02',weekEnd:'2026-11-08',evidence:{updates:[{id:2,taskId:7,workDate:'2026-11-04'}],assets:[],tasks:[]}});
 let resolve;
 const page=component('components/weekly/WeeklyEvidence.vue','groups,history,loadHistory',{
  defineProps:()=>props,formatBeijingTime:value=>value,tasksApi:{dailyUpdates:()=>new Promise(r=>{resolve=r})},
 });
 const pending=page.loadHistory(page.groups.value[0]);
 props.evidence={...props.evidence}; await vue.nextTick();
 resolve([{id:1,workDate:'2026-10-26',content:'History'}]); await pending;
 assert.equal(page.history['task:7'].items[0].content,'History');
 props.evidence={...props.evidence}; await vue.nextTick();
 assert.equal(page.history['task:7'].loaded,true);
 props.weekStart='2026-11-09'; await vue.nextTick();
 assert.equal(page.history['task:7'],undefined);
});

test('draft autosave accepts partial input; submission validates, confirms and locks', async () => {
 const props=vue.reactive({detail:{projectId:5,weekStart:'2026-11-02',version:0,status:'missing',canEdit:true,overallStatus:'normal'}});
 const calls=[]; let confirmed=0; let allow=false;
 const page=component('components/weekly/WeeklyReportEditor.vue','save, submitReport, form, dirty, statusError, editable, canLeave',{
  defineProps:()=>props,defineEmits:()=>(_,value)=>{props.detail=value},defineExpose:()=>{},
  onBeforeRouteLeave:()=>{},onBeforeRouteUpdate:()=>{},
  useAuthStore:()=>({readOnly:false}),useRefreshStore:()=>({markProjectChanged:()=>{}}),
  ElMessage:{success:()=>{}},ElMessageBox:{confirm:async()=>{confirmed++;if(!allow)throw Error('cancel')}},
  projectWeeklyReportsApi:{
   save:async body=>{calls.push(['save',body]);return {...props.detail,...body,version:body.version+1,status:'draft',canEdit:true}},
   submit:async body=>{calls.push(['submit',body]);return {...props.detail,...body,version:body.version+1,status:'submitted',canEdit:false}},
  },
 });
 assert.equal(page.form.value.overallStatus,''); assert.equal(page.dirty.value,false);
 page.form.value.achievements='Partial';
 await page.save(); await vue.nextTick();
 assert.equal(calls[0][1].overallStatus,''); assert.equal(page.dirty.value,false);
 await page.submitReport(); assert.ok(page.statusError.value); assert.equal(confirmed,0);
 page.form.value.overallStatus='risk'; page.form.value.nextWeek='Next';
 await page.submitReport(); assert.equal(confirmed,1); assert.equal(calls.filter(x=>x[0]==='submit').length,0);
 allow=true; await page.submitReport(); await vue.nextTick();
 assert.equal(calls.filter(x=>x[0]==='submit').length,1); assert.equal(page.editable.value,false);
 await page.submitReport(); assert.equal(confirmed,2);
});

test('typing during autosave is retained; navigation flushes latest input and blocks on failure', async () => {
 const props=vue.reactive({detail:{projectId:5,weekStart:'2026-11-02',version:0,status:'missing',canEdit:true}});
 let resolve; let fail=false; const calls=[];
 const page=component('components/weekly/WeeklyReportEditor.vue','save, form, dirty, canLeave, error',{
  defineProps:()=>props,defineEmits:()=>(_,value)=>{props.detail=value},defineExpose:()=>{},
  onBeforeRouteLeave:()=>{},onBeforeRouteUpdate:()=>{},useAuthStore:()=>({readOnly:false}),useRefreshStore:()=>({markProjectChanged:()=>{}}),
  ElMessage:{success:()=>{}},ElMessageBox:{confirm:async()=>{}},
  projectWeeklyReportsApi:{save:async body=>{calls.push(body);if(fail)throw Error('offline');if(calls.length===1)await new Promise(r=>resolve=r);return {...props.detail,...body,status:'draft',version:body.version+1}}},
 });
 page.form.value.achievements='First'; const saving=page.save();
 page.form.value.achievements='Still typing'; resolve(); await saving; await vue.nextTick();
 assert.equal(page.form.value.achievements,'Still typing'); assert.equal(page.dirty.value,true);
 assert.equal(await page.canLeave(),true); assert.equal(calls[1].achievements,'Still typing'); assert.equal(calls[1].version,1);
 fail=true; page.form.value.achievements='Keep me'; assert.equal(await page.canLeave(),false);
 assert.equal(page.form.value.achievements,'Keep me'); assert.equal(page.error.value,'offline');
});


test('amendments autosave separately and approval applies content without unlocking', async () => {
 const official={overallStatus:'normal',achievements:'Original',risks:'',coordination:'',nextWeek:'Next'};
 const props=vue.reactive({detail:{...official,projectId:5,weekStart:'2026-11-02',version:4,status:'submitted',canEdit:false,canRequestAmendment:true}});
 let requests=0,reviews=0,confirm=false;
 const page=component('components/weekly/WeeklyReportEditor.vue','startAmendment,save,submitReport,requestAmendment,reviewAmendment,amendmentReason,editable,form,amendmentDialog,viewOfficial',{
  defineProps:()=>props,defineEmits:()=>(_,value)=>{props.detail=value},defineExpose:()=>{},onBeforeRouteLeave:()=>{},onBeforeRouteUpdate:()=>{},
  useAuthStore:()=>({readOnly:false}),useRefreshStore:()=>({markProjectChanged:()=>{}}),
  ElMessage:{success:()=>{},warning:()=>{},error:()=>{}},ElMessageBox:{confirm:async()=>{if(!confirm)throw Error('cancel')}},
  projectWeeklyReportsApi:{
   save:async()=>{throw Error('must not edit official report')},
   saveAmendmentDraft:async body=>({...props.detail,amendment:{id:1,status:'draft',draftVersion:body.draftVersion+1,proposedContent:{...body},originalContent:official}}),
   requestAmendment:async body=>{requests++;assert.equal(body.achievements,'Changed');assert.equal(body.draftVersion,1);return {...props.detail,canRequestAmendment:false,amendment:{...props.detail.amendment,status:'pending'}}},
   reviewAmendment:async()=>{reviews++;return {...props.detail,achievements:'Changed',version:5,status:'submitted',canEdit:false,amendment:{...props.detail.amendment,status:'approved'}}},
  },
 });
 page.startAmendment();assert.equal(page.editable.value,true);
 page.form.value.achievements='Changed';await page.save();await vue.nextTick();
 assert.equal(props.detail.achievements,'Original');assert.equal(page.form.value.achievements,'Changed');
 await page.viewOfficial();assert.equal(page.form.value.achievements,'Original');
 page.startAmendment();assert.equal(page.form.value.achievements,'Changed');
 await page.submitReport();assert.equal(page.amendmentDialog.value,true);assert.equal(requests,0);
 page.amendmentReason.value='Correction';await page.requestAmendment();await vue.nextTick();
 assert.equal(requests,1);assert.equal(page.editable.value,false);assert.equal(props.detail.achievements,'Original');
 await page.reviewAmendment(true);assert.equal(reviews,0);
 confirm=true;await page.reviewAmendment(true);await vue.nextTick();assert.equal(reviews,1);assert.equal(page.editable.value,false);assert.equal(props.detail.achievements,'Changed');
});

test('comparison shows only changed fields and preserves deletion as an explicit change',()=>{
 const page=component('components/weekly/WeeklyChangeComparison.vue','changes,text',{
  defineProps:()=>({original:{overallStatus:'normal',achievements:'Original',risks:'Old risk'},proposed:{overallStatus:'risk',achievements:'Original',risks:''}}),
 });
 assert.equal(page.changes.value.length,2);assert.equal(page.changes.value[0].key,'overallStatus');assert.equal(page.changes.value[1].key,'risks');
 assert.equal(page.text('overallStatus','risk'),'存在风险');assert.equal(page.text('risks',''),'未填写');
});

test('week picker prevents future weeks and disables dates by whole week', () => {
 const props=vue.reactive({modelValue:'2026-11-09',disabled:false});
 const emitted=[];
 const picker=component('components/weekly/WeeklyWeekSelect.vue','select, disabledDate, nextDisabled',{
  defineProps:()=>props,defineEmits:()=> (...args)=>emitted.push(args),currentWeeklyMonday:()=> '2026-11-09',
 });
 assert.equal(picker.nextDisabled.value,true);
 picker.select('2026-11-16');assert.equal(emitted.length,0);
 assert.equal(picker.disabledDate(new Date(2026,10,15)),false,'Sunday still belongs to current week');
 assert.equal(picker.disabledDate(new Date(2026,10,16)),true);
 props.modelValue='2026-11-02';assert.equal(picker.nextDisabled.value,false);
 picker.select('2026-11-09');assert.deepEqual(emitted[0],['update:modelValue','2026-11-09']);
 props.disabled=true;assert.equal(picker.nextDisabled.value,true);
 picker.select('2026-10-26');assert.equal(emitted.length,1);
 const template=parse(read('components/weekly/WeeklyWeekSelect.vue')).descriptor.template.content;
 assert.match(template,/:disabled="nextDisabled"[^>]*aria-label="下一周"/);
 assert.match(template,/:disabled-date="disabledDate"/);
});

test('future-week deep links fail visibly without silently switching weeks', async () => {
 for(const projectId of [undefined,'42']) {
  const calls=[],replacements=[];
  const route={path:'/daily-report',query:{tab:'weekly',projectId,weekStart:'2026-11-16',fromHistory:'1'}};
  const page=component('views/ProjectWeeklyReports.vue','load,loading,error',{
   currentWeeklyMonday:()=> '2026-11-09',useRoute:()=>route,
   useRouter:()=>({replace:async value=>replacements.push(value)}),useAuthStore:()=>({has:()=>false}),watch:()=>{},
   projectWeeklyReportsApi:{detail:async()=>calls.push('detail'),list:async()=>calls.push('list')},
  });
  await page.load();
  assert.equal(calls.length,0);assert.equal(replacements.length,0);
  assert.match(page.error.value,/尚未开始/);assert.equal(page.loading.value,false);
 }
});

test('reminder links load the exact historical week on desktop and mobile', async () => {
 for (const path of ['/daily-report','/mobile/daily-report']) {
  const calls=[];
  const route={path,query:{tab:'weekly',projectId:'19',weekStart:'2026-11-16'}};
  const page=component('views/ProjectWeeklyReports.vue','load,detail,week,error',{
   currentWeeklyMonday:()=> '2026-11-23',useRoute:()=>route,watch:()=>{},
   useRouter:()=>({replace:()=>{throw Error('unexpected redirect');}}),useAuthStore:()=>({has:()=>false}),
   projectWeeklyReportsApi:{detail:async(projectId,weekStart)=>{calls.push([projectId,weekStart]);return {projectId,weekStart};}},
  });
  await page.load();
  assert.equal(calls.length,1);assert.equal(calls[0][0],19);assert.equal(calls[0][1],'2026-11-16');
  assert.equal(page.detail.value.weekStart,'2026-11-16');assert.equal(page.error.value,'');
 }
});

test('project links with missing or invalid week cannot load current-week content', async () => {
 for (const weekStart of [undefined,'bad-date','2026-11-17',['2026-11-16']]) {
  const page=component('views/ProjectWeeklyReports.vue','load,error',{
   useRoute:()=>({query:{tab:'weekly',projectId:'19',weekStart}}),watch:()=>{},useRouter:()=>({}),useAuthStore:()=>({has:()=>false}),
   projectWeeklyReportsApi:{detail:()=>{throw Error('unexpected API');},list:()=>{throw Error('unexpected API');}},
  });
  await page.load();assert.match(page.error.value,/有效周次/);
 }
});

test('reselecting the weekly tab preserves the reminder project and week', () => {
 const replacements=[];
 const page=component('views/WorkReports.vue','changeTab',{
  useRoute:()=>({path:'/daily-report',query:{tab:'weekly',projectId:'19',weekStart:'2026-11-16'}}),
  useRouter:()=>({replace:value=>replacements.push(value)}),useDailyReportStore:()=>({allowed:true}),useIssueUnreadStore:()=>({}),
 });
 page.changeTab('weekly');assert.equal(replacements.length,0);
 page.changeTab('issues');assert.equal(replacements.length,1);
});

test('historical report banner and save payload keep the target week', async () => {
 const props=vue.reactive({detail:{projectId:19,projectName:'Project',weekStart:'2026-11-16',weekEnd:'2026-11-22',version:0,status:'draft',canEdit:true,overallStatus:'normal',achievements:'A',nextWeek:'B'}});
 const calls=[];
 const page=component('components/weekly/WeeklyReportEditor.vue','periodLabel,reportPeriod,save,form',{
  currentWeeklyMonday:()=> '2026-11-23',defineProps:()=>props,defineEmits:()=>()=>{},defineExpose:()=>{},
  onBeforeRouteLeave:()=>{},onBeforeRouteUpdate:()=>{},useAuthStore:()=>({}),useRefreshStore:()=>({markProjectChanged:()=>{}}),
  projectWeeklyReportsApi:{save:async body=>{calls.push(body);return {...props.detail,version:1};}},
 });
 assert.equal(page.periodLabel.value,'非当前周次');assert.equal(page.reportPeriod.value,'2026-11-16 至 2026-11-22');
 page.form.value.achievements='Updated';await page.save();assert.equal(calls[0].weekStart,'2026-11-16');
 props.detail.status='submitted';assert.equal(page.periodLabel.value,'非当前周次');
 props.detail.weekStart='2026-11-23';assert.equal(page.periodLabel.value,'本周');
});
