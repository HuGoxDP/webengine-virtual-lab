// Mirrors SelectionService.select/toggle and HierarchyComponent.openMenuAt/_buildItems (copied logic)
let set=new Set();
const sel={select(g){set=new Set(g?[g]:[])},toggle(g){const n=new Set(set);n.has(g)?n.delete(g):n.add(g);set=n}};
let deleted=null;
const cmd={deleteObjects(a){deleted=a}};
function openMenuAt(target){ if(target) sel.select(target); return [{action:()=>cmd.deleteObjects([target])}]; }
sel.toggle('A');sel.toggle('B');sel.toggle('C');
const items=openMenuAt('B'); items[0].action();
console.log('selection after right-click:',[...set],'deleted:',deleted);
if(deleted.length!==3){console.error('FAIL: expected 3 deleted');process.exit(1)}
