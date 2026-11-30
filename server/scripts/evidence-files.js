const fs=require("node:fs"),path=require("node:path");
function read(p,limit=4*1024*1024){const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);try{const s=fs.fstatSync(fd);if(!s.isFile()||s.size>limit)throw Error("Invalid input file");const b=Buffer.alloc(s.size+1),n=fs.readSync(fd,b,0,b.length,null);if(n!==s.size||fs.fstatSync(fd).size!==s.size)throw Error("Input changed");return b.subarray(0,n);}finally{fs.closeSync(fd);}}
const json=(p,limit)=>JSON.parse(read(p,limit).toString("utf8"));
function write(p,obj){const dir=fs.realpathSync(path.dirname(p));const stat=fs.statSync(dir);if(!stat.isDirectory()||(stat.mode&0o077)!==0)throw Error("Use private output directory (0700)");const fd=fs.openSync(path.join(dir,path.basename(p)),fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);try{fs.writeFileSync(fd,JSON.stringify(obj,null,2)+"\n");}finally{fs.closeSync(fd);}}
module.exports={read,json,write};
