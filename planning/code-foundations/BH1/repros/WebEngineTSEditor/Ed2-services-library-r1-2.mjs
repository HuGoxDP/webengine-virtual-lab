import { GameObject } from 'file:///E:/Projects/WebstormProjects/WebEngine/WebEngineTS/src/engine/core/GameObject.ts';
import { Vector3 } from 'file:///E:/Projects/WebstormProjects/WebEngine/WebEngineTS/src/engine/core/math/Vector3.ts';
const P = new GameObject('P'); P.transform.position = new Vector3(10,0,0);
const C = new GameObject('C'); C.transform.parent = P.transform; C.transform.localPosition = new Vector3(1,0,0);
// emulate serialize(local) -> deserialize(root) -> parent = original parent
const copy = new GameObject('C2'); copy.transform.localPosition = new Vector3(1,0,0);
copy.transform.parent = C.transform.parent;
console.log('orig world', C.transform.position.x, 'copy world', copy.transform.position.x, 'copy local', copy.transform.localPosition.x);
if (copy.transform.position.x !== 11) { console.log('FAIL: expected 11'); process.exit(1); }
