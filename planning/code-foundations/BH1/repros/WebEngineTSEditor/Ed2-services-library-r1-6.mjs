// mirrors project-store.ts OpfsStore.name and project.service.ts _adopt/_scan root
const store={_id:'3f2c9a10-aaaa-bbbb-cccc-1234567890ab',get name(){return this._id}};
let nameSig; const adopt=(s,d)=>{nameSig=d??s.name};
adopt(store,'Будова атома');
const folders=[{name:store.name,path:'',depth:0}]; // line 419
console.log('breadcrumb:',nameSig,'| root row:',folders[0].name);
if(folders[0].name!==nameSig){console.error('FAIL root row != display name');process.exit(1)}
