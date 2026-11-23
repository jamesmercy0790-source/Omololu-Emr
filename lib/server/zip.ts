import "server-only";
import { deflateRawSync } from "node:zlib";

type ZipEntry={name:string;data:Buffer};
const crcTable=(()=>{const table=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);table[n]=c>>>0;}return table;})();
function crc32(data:Buffer){let crc=0xffffffff;for(const byte of data)crc=crcTable[(crc^byte)&0xff]^(crc>>>8);return (crc^0xffffffff)>>>0;}
export function createZip(entries:ZipEntry[]):Buffer{
  const local:Buffer[]=[];const central:Buffer[]=[];let offset=0;
  for(const entry of entries){
    const name=Buffer.from(entry.name.replace(/\\/g,"/"),"utf8");const raw=entry.data;const compressed=deflateRawSync(raw);const crc=crc32(raw);
    const header=Buffer.alloc(30);header.writeUInt32LE(0x04034b50,0);header.writeUInt16LE(20,4);header.writeUInt16LE(0x0800,6);header.writeUInt16LE(8,8);header.writeUInt32LE(crc,14);header.writeUInt32LE(compressed.length,18);header.writeUInt32LE(raw.length,22);header.writeUInt16LE(name.length,26);header.writeUInt16LE(0,28);
    local.push(header,name,compressed);
    const directory=Buffer.alloc(46);directory.writeUInt32LE(0x02014b50,0);directory.writeUInt16LE(20,4);directory.writeUInt16LE(20,6);directory.writeUInt16LE(0x0800,8);directory.writeUInt16LE(8,10);directory.writeUInt32LE(crc,16);directory.writeUInt32LE(compressed.length,20);directory.writeUInt32LE(raw.length,24);directory.writeUInt16LE(name.length,28);directory.writeUInt16LE(0,30);directory.writeUInt16LE(0,32);directory.writeUInt16LE(0,34);directory.writeUInt16LE(0,36);directory.writeUInt32LE(0,38);directory.writeUInt32LE(offset,42);
    central.push(directory,name);offset+=header.length+name.length+compressed.length;
  }
  const centralBytes=Buffer.concat(central);const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(0,4);end.writeUInt16LE(0,6);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(centralBytes.length,12);end.writeUInt32LE(offset,16);end.writeUInt16LE(0,20);
  return Buffer.concat([...local,centralBytes,end]);
}
