import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const NAME = '1493356440_0.27364200.webp';
const TOKEN = process.env.XTEINK_TEST_DATA_TOKEN;
const URL = 'https://api.github.com/repos/SahibGerei/XTEinkTools-test-data/contents/public/samples/' + encodeURIComponent(NAME) + '?ref=e7c3f036367374c8a9c27941ae7d7b283ff94bb6';

type Segment = { orientation: 'horizontal' | 'vertical'; fixedStart: number; fixedEnd: number; from: number; to: number; score: number };

function grayAt(data: Uint8ClampedArray, w: number, x: number, y: number): number {
  const p = (y * w + x) * 4;
  return (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000;
}
function clamp(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }

// Find local bright corridors with darker content on at least one side.
// This is evidence extraction only: it does not declare panels or crop geometry.
function horizontalEvidence(data: Uint8ClampedArray, w: number, h: number): Segment[] {
  const raw: { y: number; x: number; score: number }[] = [];
  for (let y = 10; y < h - 10; y++) {
    for (let x = 5; x < w - 5; x += 2) {
      let bright = 0, total = 0, aboveDark = 0, belowDark = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -4; dx <= 4; dx++) {
        if (grayAt(data, w, x + dx, y + dy) >= 224) bright++;
        total++;
      }
      for (let dy = 6; dy <= 10; dy++) for (let dx = -3; dx <= 3; dx++) {
        if (grayAt(data, w, x + dx, y - dy) <= 105) aboveDark++;
        if (grayAt(data, w, x + dx, y + dy) <= 105) belowDark++;
      }
      const whiteRatio = bright / total;
      const flank = Math.max(aboveDark, belowDark) / 35;
      const score = whiteRatio * Math.min(1, flank / 0.35);
      if (whiteRatio >= 0.78 && flank >= 0.18) raw.push({ y, x, score });
    }
  }
  return groupEvidence(raw, 'horizontal', w, h);
}
function verticalEvidence(data: Uint8ClampedArray, w: number, h: number): Segment[] {
  const raw: { y: number; x: number; score: number }[] = [];
  for (let x = 10; x < w - 10; x++) {
    for (let y = 5; y < h - 5; y += 2) {
      let bright = 0, total = 0, leftDark = 0, rightDark = 0;
      for (let dx = -2; dx <= 2; dx++) for (let dy = -4; dy <= 4; dy++) {
        if (grayAt(data, w, x + dx, y + dy) >= 224) bright++;
        total++;
      }
      for (let dx = 6; dx <= 10; dx++) for (let dy = -3; dy <= 3; dy++) {
        if (grayAt(data, w, x - dx, y + dy) <= 105) leftDark++;
        if (grayAt(data, w, x + dx, y + dy) <= 105) rightDark++;
      }
      const whiteRatio = bright / total;
      const flank = Math.max(leftDark, rightDark) / 35;
      const score = whiteRatio * Math.min(1, flank / 0.35);
      if (whiteRatio >= 0.78 && flank >= 0.18) raw.push({ y, x, score });
    }
  }
  return groupEvidence(raw, 'vertical', w, h);
}
function groupEvidence(raw: {y:number;x:number;score:number}[], orientation:'horizontal'|'vertical', w:number, h:number): Segment[] {
  const byFixed = new Map<number, {lo:number;hi:number;sum:number;n:number}[]>();
  const fixedMax = orientation === 'horizontal' ? h : w;
  const alongMax = orientation === 'horizontal' ? w : h;
  const points = new Map<number, number[]>();
  for (const p of raw) {
    const fixed = orientation === 'horizontal' ? p.y : p.x;
    const along = orientation === 'horizontal' ? p.x : p.y;
    const a = points.get(fixed) ?? [];
    a.push(along); points.set(fixed, a);
  }
  const rowSegments = new Map<number, {from:number;to:number;score:number}[]>();
  for (const [fixed, vals] of points) {
    vals.sort((a,b)=>a-b);
    const runs: {from:number;to:number}[]=[];
    let start=vals[0], last=vals[0];
    for (let i=1;i<vals.length;i++) {
      if (vals[i] - last <= 5) last=vals[i];
      else { if(last-start>=Math.max(24,alongMax*.09)) runs.push({from:start,to:last}); start=last=vals[i]; }
    }
    if(last-start>=Math.max(24,alongMax*.09)) runs.push({from:start,to:last});
    if(runs.length) rowSegments.set(fixed,runs.map(r=>({...r,score:0.82})));
  }
  const output: Segment[]=[];
  const used = new Set<string>();
  for (const [fixed, runs] of rowSegments) {
    for (const run of runs) {
      const key = fixed+':'+run.from+':'+run.to;
      if(used.has(key)) continue;
      let lo=fixed,hi=fixed,score=run.score, count=1; used.add(key);
      for(let f=fixed+1;f<fixedMax;f++) {
        const match=(rowSegments.get(f)||[]).find(r=>Math.min(r.to,run.to)-Math.max(r.from,run.from)>=Math.min(r.to-r.from,run.to-run.from)*.55);
        if(!match) { if(f-lo>8) break; continue; }
        hi=f; score+=match.score; count++; used.add(f+':'+match.from+':'+match.to);
      }
      if(hi-lo<=Math.max(3,fixedMax*.015)) output.push({orientation,fixedStart:lo,fixedEnd:hi+1,from:run.from,to:run.to,score:score/count});
    }
  }
  return output.filter(s=>s.to-s.from>=Math.max(30,alongMax*.1)).sort((a,b)=>b.score-a.score);
}
async function main() {
  if(!TOKEN) throw new Error('XTEINK_TEST_DATA_TOKEN is missing');
  const response=await fetch(URL,{headers:{Authorization:`Bearer ${TOKEN}`,Accept:'application/vnd.github.raw','X-GitHub-Api-Version':'2022-11-28'}});
  if(!response.ok) throw new Error(`Fixture download failed: HTTP ${response.status}`);
  const img=await loadImage(Buffer.from(await response.arrayBuffer())),w=img.width,h=img.height;
  const canvas=createCanvas(w,h),ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
  const image=ctx.getImageData(0,0,w,h);
  const hs=horizontalEvidence(image.data,w,h),vs=verticalEvidence(image.data,w,h);
  const overlay=createCanvas(w,h),o=overlay.getContext('2d'); 
  o.drawImage(img,0,0); o.lineWidth=Math.max(2,Math.round(w/500));
  for(const s of hs){o.strokeStyle='#00e5ff';o.beginPath();o.moveTo(s.from,(s.fixedStart+s.fixedEnd)/2);o.lineTo(s.to,(s.fixedStart+s.fixedEnd)/2);o.stroke();}
  for(const s of vs){o.strokeStyle='#ff4081';o.beginPath();o.moveTo((s.fixedStart+s.fixedEnd)/2,s.from);o.lineTo((s.fixedStart+s.fixedEnd)/2,s.to);o.stroke();}
  const out='panel-detector-ab-diagnostics/boundary-evidence';
  await mkdir(out,{recursive:true});
  await writeFile(join(out,'boundary-evidence-overlay.png'),overlay.toBuffer('image/png'));
  await writeFile(join(out,'boundary-evidence.json'),JSON.stringify({fixture:NAME,width:w,height:h,method:'local bright corridor + dark flank evidence; diagnostic only; no panel inference',thresholds:{centerGray:224,flankGray:105,whiteRatio:.78,minFlankRatio:.18,minRunRatio:.09},horizontal:hs,vertical:vs},null,2));
  console.log('[boundary-evidence] '+JSON.stringify({width:w,height:h,horizontal:hs.length,vertical:vs.length,horizontalTop:hs.slice(0,20),verticalTop:vs.slice(0,20)}));
}
await main();
