'use strict';
/* Kiểm tra cú pháp mọi file JS của ứng dụng: các file harness nạp + mọi khối <script> (src và inline)
   liệt kê trong index.html. */
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {root}=require('./harness');
const list=[];
for(const page of ['index.html']){
  const html=fs.readFileSync(path.join(root,page),'utf8');
  [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)].forEach((m,i)=>{
    const src=m[1].match(/src="([^"]+)"/);
    if(src)list.push([src[1],fs.readFileSync(path.join(root,src[1].split(/[?#]/,1)[0]),'utf8')]);
    else if(m[2].trim())list.push([page+'#inline'+(i+1),m[2]]);
  });
}
for(const [name,src] of list)new vm.Script(src,{filename:name});
console.log('Syntax OK ('+list.length+'): '+list.map(x=>x[0]).join(', '));
