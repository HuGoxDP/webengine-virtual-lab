import * as THREE from '../app/node_modules/three/build/three.module.js';
const engineQuatToThree=q=>new THREE.Quaternion(q.x,-q.y,-q.z,q.w);
const root=new THREE.Group(); root.scale.set(1,1,-1); root.updateMatrixWorld(true);
let fail=false;
for (const [name,axis] of [['X',[1,0,0]],['Z',[0,0,1]],['Y',[0,1,0]]]) {
  const e=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis),30*Math.PI/180);
  const child=new THREE.Object3D(); child.quaternion.copy(e); root.add(child); root.updateMatrixWorld(true);
  const drawnUp=new THREE.Vector3(0,1,0).transformDirection(child.matrixWorld);
  const handleUp=new THREE.Vector3(0,1,0).applyQuaternion(engineQuatToThree(e));
  const ok=drawnUp.distanceTo(handleUp)<1e-6; if(!ok) fail=true;
  console.log(name,'drawnUp',drawnUp.toArray().map(v=>+v.toFixed(3)),'handleUp',handleUp.toArray().map(v=>+v.toFixed(3)),ok?'OK':'MISMATCH');
  root.remove(child);
}
process.exit(fail?1:0);
