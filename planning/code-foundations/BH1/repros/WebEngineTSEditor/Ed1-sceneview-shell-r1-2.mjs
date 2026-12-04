// Mirrors controller pan math. Camera right (fly 'd' key) = (fz,0,-fx) in engine space (left-handed, Unity).
const forward={x:0,y:0,z:1}; // camera looks +z; Unity right = +x
const right={x:forward.z,y:0,z:-forward.x};
const scale=0.01, dx=50, dy=-30;
const dPivot={x:right.x*dx*scale,y:-dy*scale}; // controller code
// camera rides with pivot; content screen shift = -(camera move) projected on right/up
const contentScreenX=-dPivot.x/scale, contentScreenY=dPivot.y/scale; // camera up => content moves down (+y screen)
console.log('camera moved right/up:',dPivot.x,dPivot.y,'content screen shift px:',contentScreenX,contentScreenY);
const ok=Math.sign(contentScreenX)===Math.sign(dx)&&Math.sign(contentScreenY)===Math.sign(dy);
console.log(ok?'PASS':'FAIL: content moves opposite to cursor (expected +50,-30)');
process.exit(ok?0:1);
