import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const NAME = '1493356440_0.27364200.webp';
const TOKEN = process.env.XTEINK_TEST_DATA_TOKEN;
const URL = 'https://api.github.com/repos/SahibGerei/XTEinkTools-test-data/contents/public/samples/' + encodeURIComponent(NAME) + '?ref=e7c3f036367374c8a9c27941ae7d7b283ff94bb6';

type Region = { left: number; top: number; right: number; bottom: number };
type Component = Region & { pixels: number; edgeMask: number; supportedEdges: number; bboxArea: number; accepted: boolean; reasons: string[] };

function erode(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const p = y * w + x;
    out[p] = src[p] & src[p + 1] & src[p + w] & src[p + w + 1];
  }
  return out;
}
function dilate(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    out[p] = src[p] || (x + 1 < w && src[p + 1]) || (y + 1 < h && src[p + w]) || (x + 1 < w && y + 1 < h && src[p + w + 1]) ? 1 : 0;
  }
  return out;
}
function bridge(src: Uint8Array, w: number, h: number, maxGap: number): Uint8Array {
  const out = new Uint8Array(src);
  for (const [dx, dy] of [[1,0],[0,1],[1,1],[1,-1]] as [number,number][]) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (src[y*w+x]) continue;
      let gap=0, xx=x, yy=y;
      while (gap <= maxGap && xx>=0 && xx<w && yy>=0 && yy<h && !src[yy*w+xx]) { gap++; xx+=dx; yy+=dy; }
      if (!gap || gap>maxGap || xx<0 || xx>=w || yy<0 || yy>=h || !src[yy*w+xx]) continue;
      const bx=x-dx, by=y-dy;
      if (bx<0 || bx>=w || by<0 || by>=h || !src[by*w+bx]) continue;
      for (let g=0, fx=x, fy=y; g<gap; g++,fx+=dx,fy+=dy) out[fy*w+fx]=1;
    }
  }
  return out;
}
function supported(r: Region, barriers: Uint8Array, w: number, h: number): number {
  const support=(horizontal:boolean,fixed:number,from:number,to:number) => {
    let hit=0,total=0; const step=Math.max(1,Math.floor((to-from)/180));
    for(let p=from;p<to;p+=step){let found=false;for(let o=-2;o<=2;o++){const x=horizontal?p:fixed+o,y=horizontal?fixed+o:p;if(x>=0&&x<w&&y>=0&&y<h&&barriers[y*w+x])found=true;}if(found)hit++;total++;}
    return total?hit/total:0;
  };
  return Number(r.left>0&&support(false,r.left,r.top,r.bottom)>=.22)+Number(r.top>0&&support(true,r.top,r.left,r.right)>=.22)+Number(r.right<w&&support(false,r.right-1,r.top,r.bottom)>=.22)+Number(r.bottom<h&&support(true,r.bottom-1,r.left,r.right)>=.22);
}
function saveMask(path:string, mask:Uint8Array,w:number,h:number,invert=false) {
  const c=createCanvas(w,h),ctx=c.getContext('2d'),im=ctx.createImageData(w,h);
  for(let i=0;i<mask.length;i++){const v=(mask[i]?255:0)^(invert?255:0),p=i*4;im.data[p]=v;im.data[p+1]=v;im.data[p+2]=v;im.data[p+3]=255;}
  ctx.putImageData(im,0,0);return writeFile(path,c.toBuffer('image/png'));
}
function saveComponents(path:string, comps:Component[],w:number,h:number) {
  const c=createCanvas(w,h),ctx=c.getContext('2d');
  ctx.fillStyle='#eeeeee';ctx.fillRect(0,0,w,h);
  const colors=['#e53935','#1e88e5','#43a047','#8e24aa','#fb8c00','#00897b','#6d4c41','#3949ab'];
  comps.forEach((r,i)=>{ctx.strokeStyle=r.accepted?colors[i%colors.length]:'#777777';ctx.lineWidth=Math.max(3,Math.round(w/400));ctx.strokeRect(r.left,r.top,r.right-r.left,r.bottom-r.top);ctx.fillStyle=ctx.strokeStyle;ctx.font='bold 22px sans-serif';ctx.fillText(String(i+1),r.left+4,r.top+24);});
  return writeFile(path,c.toBuffer('image/png'));
}
function mergeRegions(input:Component[],w:number,h:number):Region[] {
  const rs:Region[]=input.filter(x=>x.accepted).map(({left,top,right,bottom})=>({left,top,right,bottom}));
  let changed=true,passes=0;
  while(changed&&passes++<4){changed=false;outer:for(let i=0;i<rs.length;i++)for(let j=i+1;j<rs.length;j++){
    const a=rs[i],b=rs[j],gapX=Math.max(0,Math.max(a.left,b.left)-Math.min(a.right,b.right)),gapY=Math.max(0,Math.max(a.top,b.top)-Math.min(a.bottom,b.bottom));
    const overlapX=Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left)),overlapY=Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
    const sameRow=overlapY/Math.max(1,Math.min(a.bottom-a.top,b.bottom-b.top))>=.48,sameCol=overlapX/Math.max(1,Math.min(a.right-a.left,b.right-b.left))>=.48;
    if(gapX<=Math.max(5,Math.floor(w/100))&&gapY<=Math.max(5,Math.floor(h/100))&&(sameRow||sameCol)){rs[i]={left:Math.min(a.left,b.left),top:Math.min(a.top,b.top),right:Math.max(a.right,b.right),bottom:Math.max(a.bottom,b.bottom)};rs.splice(j,1);changed=true;break outer;}
  }}
  return rs;
}
async function main(){
  if(!TOKEN) throw new Error('XTEINK_TEST_DATA_TOKEN is missing');
  const response=await fetch(URL,{headers:{Authorization:`Bearer ${TOKEN}`,Accept:'application/vnd.github.raw','X-GitHub-Api-Version':'2022-11-28'}});
  if(!response.ok) throw new Error(`Fixture download failed: HTTP ${response.status}`);
  const image=await loadImage(Buffer.from(await response.arrayBuffer())),w=image.width,h=image.height,size=w*h;
  const canvas=createCanvas(w,h),ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
  const rgba=ctx.getImageData(0,0,w,h).data,dark=new Uint8Array(size);
  for(let i=0;i<size;i++){const p=i*4;const gray=(rgba[p]*299+rgba[p+1]*587+rgba[p+2]*114)/1000|0;dark[i]=gray<=92?1:0;}
  const opened=dilate(erode(dark,w,h),w,h),closed=erode(dilate(opened,w,h),w,h),barriers=bridge(closed,w,h,3),light=new Uint8Array(size);
  for(let i=0;i<size;i++)light[i]=barriers[i]?0:1;
  const visited=new Uint8Array(size),queue=new Int32Array(size),components:Component[]=[],pageArea=size;
  for(let seed=0;seed<size;seed++){
    if(!light[seed]||visited[seed])continue;
    let head=0,tail=0,minX=w,minY=h,maxX=-1,maxY=-1,edgeMask=0;queue[tail++]=seed;visited[seed]=1;
    while(head<tail){const p=queue[head++],x=p%w,y=(p/w)|0;minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
      if(x===0)edgeMask|=1;if(y===0)edgeMask|=2;if(x===w-1)edgeMask|=4;if(y===h-1)edgeMask|=8;
      if(x>0&&light[p-1]&&!visited[p-1]){visited[p-1]=1;queue[tail++]=p-1;}
      if(x+1<w&&light[p+1]&&!visited[p+1]){visited[p+1]=1;queue[tail++]=p+1;}
      if(y>0&&light[p-w]&&!visited[p-w]){visited[p-w]=1;queue[tail++]=p-w;}
      if(y+1<h&&light[p+w]&&!visited[p+w]){visited[p+w]=1;queue[tail++]=p+w;}
    }
    const r={left:minX,top:minY,right:maxX+1,bottom:maxY+1},rw=r.right-r.left,rh=r.bottom-r.top,bboxArea=rw*rh,supportedEdges=supported(r,barriers,w,h),reasons:string[]=[];
    if(tail<Math.max(180,Math.floor(pageArea*.006)))reasons.push('too_few_pixels');
    if(rw<w*.1)reasons.push('bbox_too_narrow');if(rh<h*.07)reasons.push('bbox_too_short');
    if(bboxArea>=pageArea*.94)reasons.push('bbox_ge_94pct_page');
    const edgeCount=(edgeMask&1)+((edgeMask>>1)&1)+((edgeMask>>2)&1)+((edgeMask>>3)&1);
    const validEdge=edgeCount===1&&supportedEdges>=2&&bboxArea<pageArea*.88;
    if(edgeMask!==0&&!validEdge)reasons.push('edge_component_rejected');
    components.push({...r,pixels:tail,edgeMask,supportedEdges,bboxArea,accepted:reasons.length===0,reasons});
  }
  const merged=mergeRegions(components,w,h);
  const out='panel-detector-ab-diagnostics/hybrid-mask-audit';await mkdir(out,{recursive:true});
  await saveMask(join(out,'01-dark-threshold.png'),dark,w,h);
  await saveMask(join(out,'02-opened.png'),opened,w,h);
  await saveMask(join(out,'03-closed.png'),closed,w,h);
  await saveMask(join(out,'04-bridged-barriers.png'),barriers,w,h);
  await saveMask(join(out,'05-light-components-mask.png'),light,w,h);
  await saveComponents(join(out,'06-components-before-merge.png'),components,w,h);
  const mergedComps=merged.map((r,i)=>({...r,accepted:true,pixels:0,edgeMask:0,supportedEdges:0,bboxArea:(r.right-r.left)*(r.bottom-r.top),reasons:[]} as Component));
  await saveComponents(join(out,'07-components-after-merge.png'),mergedComps,w,h);
  await writeFile(join(out,'components.json'),JSON.stringify({fixture:NAME,width:w,height:h,thresholds:{darkGrayMax:92,bridgeGap:3,minComponentPixels:Math.max(180,Math.floor(pageArea*.006)),minWidth:w*.1,minHeight:h*.07},componentsBeforeMerge:components,componentsAfterMerge:merged},null,2));
  console.log('[hybrid-mask-audit] '+JSON.stringify({width:w,height:h,components:components.length,accepted:components.filter(x=>x.accepted).length,rejected:components.filter(x=>!x.accepted).length,merged:merged.length,rejectionReasons:Object.fromEntries([...new Set(components.flatMap(x=>x.reasons))].map(k=>[k,components.filter(x=>x.reasons.includes(k)).length]))}));
}
await main();
