const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Vue = require('vue');
const { parse } = require('@vue/compiler-sfc');
const { compile } = require('@vue/compiler-dom');

test('nested dashboard task clicks navigate once to the clicked task; expansion does not navigate', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/views/Dashboard.vue'), 'utf8');
  const tree = compile(parse(source).descriptor.template.content).ast;
  function find(node, className) {
    if (node.type === 1 && node.props.some(p => p.name === 'class' && p.value?.content.split(' ').includes(className))) return node;
    for (const child of [...(node.children || []), ...(node.branches || [])]) {
      const result = find(child, className);
      if (result) return result;
    }
  }
  const navigations = [], toggles = [];
  const context = {
    p: { id: '7' }, s: { id: '10' }, c: { id: '20' }, gc: { id: '30' },
    openTaskInTasks: (...args) => navigations.push(args),
    toggleChild: (...args) => toggles.push(args),
  };
  function handler(className) {
    const node = find(tree, className);
    assert.ok(node);
    const click = node.props.find(p => p.type === 7 && p.name === 'on' && p.arg?.content === 'click');
    // Compile the actual template directive, including Vue event modifiers.
    const render = new Function('Vue', compile(`<div ${click.loc.source}></div>`, { mode: 'function' }).code)(Vue);
    return render(context, []).props.onClick;
  }
  const parent = handler('flow-child');
  function bubble(click) {
    let stopped = false;
    const event = { stopPropagation() { stopped = true; } };
    click(event);
    if (!stopped) parent(event);
  }
  bubble(handler('grandchild-row'));
  assert.deepEqual(navigations, [['7', '30']], 'parent navigation must not replace the nested task target');
  navigations.length = 0;
  bubble(handler('grand-toggle'));
  assert.deepEqual(navigations, []);
  assert.deepEqual(toggles, [['7', '20']]);
  parent({ stopPropagation() {} });
  handler('flow-node')({ stopPropagation() {} });
  assert.deepEqual(navigations, [['7', '20'], ['7', '10']]);
});
