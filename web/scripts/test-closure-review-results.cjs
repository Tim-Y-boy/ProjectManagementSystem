const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript'), vue = require('vue');
const { parse, compileScript } = require('@vue/compiler-sfc');
function setup(request) {
  const source = fs.readFileSync(path.join(__dirname, '../src/components/closures/ClosureReviewPanel.vue'), 'utf8');
  const script = compileScript(parse(source).descriptor, { id: 'review-results' });
  const code = ts.transpileModule(script.content, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 } }).outputText;
  const req = id => id === '@/api' ? { closuresApi: {} }
    : id === '@/stores/auth' ? { useAuthStore: () => ({ readOnly: false, user: { id: 1 } }) }
    : id === '@/utils/date-time' ? { formatBeijingTime: x => x }
    : id.endsWith('.vue') ? {} : id === 'element-plus' ? { ElMessage: {} } : require(id);
  const mod = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(req, mod, mod.exports);
  const props = vue.reactive({ request });
  const scope = vue.effectScope();
  const panel = scope.run(() => mod.exports.default.setup(props, { expose() {}, emit() {} }));
  return { panel, props, stop: () => scope.stop() };
}
const request = () => ({ status: 'approved', review_comment: '同意结项', reviewed_at: '2026-11-23T05:30:00Z', snapshot: {
  approver: { name: '终审人' }, workflow: { version: 3, round: 2, stage: 'final', finalDecision: 'approved',
    reviews: [{ departmentName: '人事部门', name: '审核人甲', status: 'approved', comment: '核验完成' }], events: [] },
} });
test('existing completed requests show final result and opinion beside department review without opening history', () => {
  const { panel, stop } = setup(request());
  assert.equal(panel.reviewRows.value.length, 2);
  assert.equal(panel.reviewRows.value[0].comment, '核验完成');
  const final = panel.reviewRows.value[1];
  assert.equal(final.name, '终审人');
  assert.equal(final.status, 'approved');
  assert.equal(final.comment, '同意结项');
  assert.equal(final.reviewedAt, '2026-11-23T05:30:00Z');
  stop();
});
test('current final event takes precedence and refreshing request updates the visible result', () => {
  const value = request(); value.status = 'pending'; delete value.snapshot.workflow.finalDecision;
  const { panel, props, stop } = setup(value);
  assert.equal(panel.reviewRows.value.at(-1).status, 'pending');
  props.request = request();
  props.request.snapshot.workflow.events = [{ type: 'final_approved', comment: '确认成果达标', at: '2026-11-23T06:00:00Z' }];
  assert.equal(panel.reviewRows.value.at(-1).comment, '确认成果达标');
  assert.equal(panel.reviewRows.value.at(-1).reviewedAt, '2026-11-23T06:00:00Z');
  stop();
});
test('department rejection never misattributes its opinion to the final approver', () => {
  const value = request(); value.status = 'rejected'; value.review_comment = '请补充材料';
  delete value.snapshot.workflow.finalDecision; value.snapshot.workflow.stage = 'reviewers';
  value.snapshot.workflow.reviews[0].status = 'rejected';
  const { panel, stop } = setup(value);
  assert.equal(panel.reviewRows.value.at(-1).comment, '本轮未进入终审');
  assert.equal(panel.reviewRows.value.at(-1).reviewedAt, null);
  stop();
});
