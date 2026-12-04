import * as THREE from 'three';
const mk=(z)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshBasicMaterial());m.position.z=z;m.updateMatrixWorld(true);return m;};
const scene=new THREE.Scene(); const small=mk(0), big=mk(3); big.visible=false; // inactive, in front
scene.add(small,big);
const cam=new THREE.PerspectiveCamera(60,1,.1,100);cam.position.z=10;cam.lookAt(0,0,0);cam.updateMatrixWorld(true);
const rc=new THREE.Raycaster();rc.setFromCamera(new THREE.Vector2(0,0),cam);
const hits=rc.intersectObjects(scene.children,true);
console.log('first hit is inactive:',hits[0]?.object===big);
if(hits[0]?.object!==small){console.error('FAIL: expected small cube, got inactive one');process.exit(1);}
