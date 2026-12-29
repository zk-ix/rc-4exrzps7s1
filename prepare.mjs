import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const end=Date.parse('2027-01-13T00:00:00+08:00');
const ended='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>预览结束</title><p>本次预览已结束，请联系分享人。</p></html>';
const files=['site.html.txt','ruichuang.jpg','wechat.jpg','luo.vcf','factory-mobile.mp4'];
async function fetchAsset(key,config,local){
  for(let i=0;i<3;i++){
    try{
      let buf;
      if(local)buf=await readFile(resolve(local,key));
      else{
        const response=await fetch(new URL(key===files[0]?'':key,config.url),{redirect:'error',signal:AbortSignal.timeout(key.endsWith('.mp4')?60000:18000)});
        if(!response.ok)throw Error('unavailable');
        buf=Buffer.from(await response.arrayBuffer());
      }
      if(createHash('sha256').update(buf).digest('hex')!==config.sha[key])throw Error('version mismatch');
      return buf;
    }catch{
      if(i===2)throw Error('Invalid or unavailable preview asset: '+key);
      await new Promise(r=>setTimeout(r,1200*(i+1)));
    }
  }
}
export async function build(dest,now=Date.now(),local=''){
  await mkdir(dest);
  const put=(k,v)=>writeFile(resolve(dest,k),v,{flag:'wx'});
  if(now>=end){await put('index.html',ended);return}
  if(process.env.GITHUB_EVENT_NAME==='schedule')throw Error('Unexpected schedule');
  const source=JSON.parse(process.env.PREVIEW_SOURCE);
  const [user,repo]=process.env.GITHUB_REPOSITORY.split('/');
  if(!user||!repo||new URL(source.url).protocol!=='https:')throw Error('Invalid configuration');
  const base='https://'+user.toLowerCase()+'.github.io/'+repo+'/';
  const [doc,logo,contact,vcard,film]=await Promise.all(files.map(key=>fetchAsset(key,source,local)));
  if(film.toString('ascii',4,8)!=='ftyp'||film.indexOf('moov')<0||film.indexOf('moov')>=film.indexOf('mdat'))throw Error('Invalid streaming file');
  await put('factory-mobile.mp4',film);
  let html=doc.toString('utf8').replaceAll(source.url,base)
    .replace('src="/wechat.jpg"','src="./wechat.jpg"')
    .replace('href="/luo.vcf"','href="./luo.vcf"');
  const match=html.match(/^const media=(\{[^\n]+\});/m);
  if(!match)throw Error('Image data missing');
  const media=JSON.parse(match[1]);
  if(Object.keys(media).sort().join(',')!=='hall,lab,line,roll')throw Error('Unexpected image list');
  for(const key of Object.keys(media)){
    if(!media[key].startsWith('data:image/jpeg;base64,'))throw Error('Unexpected format');
    const buf=Buffer.from(media[key].split(',')[1],'base64');
    const file=key+'.jpg';
    await put(file,buf);media[key]='./'+file;
  }
  html=html.replace(match[0],'const media='+JSON.stringify(media)+';')
    .replace('</head>','<script>if(Date.now()>='+end+'){document.documentElement.style.visibility="hidden";document.addEventListener("DOMContentLoaded",()=>{document.body.innerHTML="<p style=\\"padding:28px\\">本次预览已结束，请联系分享人。</p>";document.title="预览结束";document.documentElement.style.visibility="visible"})}</script></head>');
  if(!html.includes('./factory-mobile.mp4')||!html.includes('https://uri.amap.com/navigation?')||html.includes('workers.dev')||html.includes(source.url)||html.split(base).length!==12||
    /(?:href|src)="\//.test(html)||!html.includes('src="./wechat.jpg"')||
    !html.includes('href="./luo.vcf"')||!html.includes('noindex')||html.length>45000)
    throw Error('Invalid output');
  await Promise.all([put('index.html',html),put('ruichuang.jpg',logo),put('wechat.jpg',contact),put('luo.vcf',vcard)]);
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  build('public').catch(e=>{console.error(e instanceof SyntaxError?'Missing configuration':e.message);process.exitCode=1});
}
