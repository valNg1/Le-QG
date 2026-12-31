const {deflateRawSync}=require('node:zlib');
 function zipEntry(name,content,offset){
  const payload=Buffer.from(content),nameBytes=Buffer.from(name),data=deflateRawSync(payload);
  let crc=0xffffffff;for(const byte of payload){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}crc=(crc^0xffffffff)>>>0;
  const local=Buffer.alloc(30),central=Buffer.alloc(46);
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(payload.length,22);local.writeUInt16LE(nameBytes.length,26);
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(8,10);central.writeUInt32LE(crc,16);central.writeUInt32LE(data.length,20);central.writeUInt32LE(payload.length,24);central.writeUInt16LE(nameBytes.length,28);central.writeUInt32LE(offset,42);
  return {local:Buffer.concat([local,nameBytes,data]),central:Buffer.concat([central,nameBytes])};
 }
function zipEntries(entries){
 const locals=[],central=[];let offset=0;
 for(const [name,content] of entries){const e=zipEntry(name,content,offset);locals.push(e.local);central.push(e.central);offset+=e.local.length;}
 const end=Buffer.alloc(22),c=Buffer.concat(central);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(c.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...locals,c,end]);
}
const zip=(name,content)=>zipEntries([[name,content]]);
module.exports={zip,zipEntries};
