'use strict';
// Reference semantics = the merge of the local recipe store (mobile-app/src/uat-db.js).
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
function merge(a,b){const out=plain(a)?structuredClone(a):{};for(const [k,v] of Object.entries(b)){
 if(k==='__proto__'||k==='constructor'||k==='prototype')throw Error('Invalid field');
 out[k]=plain(v)&&plain(out[k])?merge(out[k],v):structuredClone(v);
}return out;}
module.exports={merge};
