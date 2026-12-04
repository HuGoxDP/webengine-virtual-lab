const toQ=e=>{const k=Math.PI/180,ex=e.x*k,ey=e.y*k,ez=e.z*k;const cx=Math.cos(ex/2),sx=Math.sin(ex/2),cy=Math.cos(ey/2),sy=Math.sin(ey/2),cz=Math.cos(ez/2),sz=Math.sin(ez/2);
return{x:sx*cy*cz+cx*sy*sz,y:cx*sy*cz-sx*cy*sz,z:cx*cy*sz-sx*sy*cz,w:cx*cy*cz+sx*sy*sz}};
const toE=q=>{const{x,y,z,w}=q;const s=2*(w*x-y*z);const ex=Math.asin(Math.min(Math.max(s,-1),1));let ey,ez;
if(Math.abs(s)<0.99999){ey=Math.atan2(2*(w*y+x*z),1-2*(x*x+y*y));ez=Math.atan2(2*(w*z+x*y),1-2*(x*x+z*z));}else{ey=Math.atan2(-2*(x*z-w*y),1-2*(y*y+z*z));ez=0}
const k=180/Math.PI;return{x:+(ex*k).toFixed(3),y:+(ey*k).toFixed(3),z:+(ez*k).toFixed(3)}};
let q={x:0,y:0,z:0,w:1};
const edit=(a,v)=>{const c=toE(q);c[a]=v;q=toQ(c);return toE(q)};
let r=edit('y',270);console.log('Y=270 ->',r);
console.log('X=100 ->',edit('x',100));
q={x:0,y:0,z:0,w:1};edit('y',30);edit('z',20);r=edit('x',90);console.log('Y30,Z20,X90 ->',r);
let fails=0;
q={x:0,y:0,z:0,w:1};r=edit('y',270);if(r.y!==270){fails++;console.log('FAIL typed 270 not kept')}
q={x:0,y:0,z:0,w:1};edit('y',30);edit('z',20);r=edit('x',90);if(r.y!==30||r.z!==20){fails++;console.log('FAIL gimbal lost axes')}
process.exit(fails?1:0)
