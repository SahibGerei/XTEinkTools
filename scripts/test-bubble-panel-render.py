#!/usr/bin/env python3
"""Exercise the Android ONNX bubble detector and full-panel zoom compositor on real CBZ samples.

The model, thresholds, glyph-height estimate, panel gutter split and renderer intentionally
mirror OnnxBubbleDetector.kt and panel-by-panel-archive.patch. Outputs are uploaded as a CI
artifact for visual inspection; this is a model/renderer integration harness, not an emulator.
"""
from __future__ import annotations
import json, math, sys, zipfile
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(".")
CORPUS = ROOT / "ci-test-data"
MODEL = ROOT / "app" / "src" / "main" / "assets" / "models" / "detector-v4-s_int8.onnx"
OUT = ROOT / "bubble-visual-test"
OUT.mkdir(exist_ok=True)
try:
    import onnxruntime as ort
except Exception as exc:
    raise SystemExit(f"onnxruntime unavailable: {exc}")

session = ort.InferenceSession(str(MODEL), providers=["CPUExecutionProvider"])
input_names = {x.name for x in session.get_inputs()}
output_names = {x.name for x in session.get_outputs()}
if not {"images", "orig_target_sizes"} <= input_names:
    raise SystemExit(f"Unexpected model inputs: {input_names}")
if not {"labels", "boxes", "scores"} <= output_names:
    raise SystemExit(f"Unexpected model outputs: {output_names}")

def iou(a, b):
    x = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    y = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = x*y
    area_a = max(1, (a[2]-a[0])*(a[3]-a[1]))
    area_b = max(1, (b[2]-b[0])*(b[3]-b[1]))
    return inter / max(1, area_a+area_b-inter)

def nms(items):
    kept=[]
    for d in sorted(items, key=lambda x:x["score"], reverse=True):
        if not any(k["cls"] == d["cls"] and iou(k["box"], d["box"]) >= .55 for k in kept):
            kept.append(d)
    return kept

def estimate_glyph(image, rect):
    l,t,r,b=rect
    crop=np.asarray(image.crop((l,t,r,b)).convert("RGB"), dtype=np.uint8)
    if crop.shape[0] < 6 or crop.shape[1] < 6:
        return max(7., min(crop.shape[:2])*.45)
    lum=(crop[:,:,0].astype(np.int32)*299+crop[:,:,1].astype(np.int32)*587+crop[:,:,2].astype(np.int32)*114)//1000
    lo,hi=int(lum.min()),int(lum.max())
    threshold=lo+(hi-lo)*.45
    rows=(lum <= threshold).sum(axis=1)
    floor=max(2,int(rows.max()*.14))
    bands=[]; start=None
    for y,count in enumerate(rows):
        if count>=floor and start is None: start=y
        if (count<floor or y==len(rows)-1) and start is not None:
            end=y if count<floor else y+1
            if end-start>=4: bands.append(end-start)
            start=None
    if bands: return float(np.clip(sorted(bands)[len(bands)//2],7,48))
    return float(np.clip(min(crop.shape[:2])*.45,8,32))

def detect(image, dw=480, dh=800):
    w,h=image.size
    rgb=image.convert("RGB").resize((640,640), Image.Resampling.BILINEAR)
    arr=np.asarray(rgb,dtype=np.float32)/255.
    chw=np.transpose(arr,(2,0,1))[None,...].astype(np.float32)
    outputs=session.run(["labels","boxes","scores"], {
        "images":chw,
        "orig_target_sizes":np.asarray([[w,h]],dtype=np.int64)
    })
    labels=np.asarray(outputs[0]).reshape(-1)
    boxes=np.asarray(outputs[1]).reshape(-1,4)
    scores=np.asarray(outputs[2]).reshape(-1)
    raw=[]
    for label,box,score in zip(labels,boxes,scores):
        label=int(label); score=float(score)
        if score < .35 or label not in (0,1,2): continue
        l,t,r,b=[int(v) for v in box]
        l=max(0,min(w-1,l)); t=max(0,min(h-1,t))
        r=max(l+1,min(w,r)); b=max(t+1,min(h,b))
        if r-l>=16 and b-t>=16:
            raw.append({"cls":label,"score":score,"box":(l,t,r,b)})
    raw=nms(raw)
    bubbles=[d for d in raw if d["cls"]==0 and d["score"]>=.45]
    texts=[d for d in raw if d["cls"]==1]
    result=[]
    fit=min(dw/w,dh/h)
    assignments={i:[] for i in range(len(bubbles))}
    matched_text=set()
    # Match each text box to only its best-overlap speech bubble, as in Kotlin.
    for ti,txt in enumerate(texts):
        candidates=[]
        for bi,bubble in enumerate(bubbles):
            x=txt["box"]; y=bubble["box"]
            inter=max(0,min(x[2],y[2])-max(x[0],y[0]))*max(0,min(x[3],y[3])-max(x[1],y[1]))
            area=max(1,(x[2]-x[0])*(x[3]-x[1]))
            overlap=inter/area
            if overlap>=.45: candidates.append((bi,overlap))
        if candidates:
            owner=max(candidates,key=lambda item:item[1])[0]
            assignments[owner].append(txt)
            matched_text.add(ti)
    for bi,bubble in enumerate(bubbles):
        inner=assignments[bi]
        if not inner and bubble["score"]<.78: continue
        b=bubble["box"]
        if inner:
            tl=max(b[0],min(x["box"][0] for x in inner)-10)
            tt=max(b[1],min(x["box"][1] for x in inner)-10)
            tr=min(b[2],max(x["box"][2] for x in inner)+10)
            tb=min(b[3],max(x["box"][3] for x in inner)+10)
            text_rect=(tl,tt,max(tl+1,tr),max(tt+1,tb))
        else: text_rect=b
        glyph=estimate_glyph(image,text_rect)
        rendered=glyph*fit
        result.append({"box":b,"text":text_rect,"glyph":glyph,"rendered":rendered,
                       "needs_zoom":rendered<11,"confidence":bubble["score"]})
    # Orphan inner-text boxes are those not assigned to any bubble.
    for ti,txt in enumerate(texts):
        if ti in matched_text or txt["score"]<.60: continue
        a=txt["box"]; l=max(0,a[0]-14); t=max(0,a[1]-14); r=min(w,a[2]+14); b=min(h,a[3]+14)
        glyph=estimate_glyph(image,a); rendered=glyph*fit
        result.append({"box":(l,t,r,b),"text":a,"glyph":glyph,"rendered":rendered,
                       "needs_zoom":rendered<11,"confidence":txt["score"]})
    return result

def panel_crops(page):
    src=page.convert("RGB")
    if min(src.size)<120: return [src]
    sw=min(src.width,900); sh=min(src.height,1600)
    sample=src.resize((sw,sh),Image.Resampling.BILINEAR)
    a=np.asarray(sample)
    lum=(a[:,:,0].astype(np.int32)*299+a[:,:,1].astype(np.int32)*587+a[:,:,2].astype(np.int32)*114)//1000
    def bands(values):
        found=[]; begin=None
        for i,v in enumerate(values):
            if v and begin is None: begin=i
            elif not v and begin is not None:
                if i-begin>=4: found.append((begin,i))
                begin=None
        if begin is not None and len(values)-begin>=4: found.append((begin,len(values)))
        return found
    yr=[]; xr=[]
    for y in range(sh):
        row=lum[y,:]; yr.append((np.mean(row>=244)>=.965) or (np.mean(row<=18)>=.965))
    for x in range(sw):
        col=lum[:,x]; xr.append((np.mean(col>=244)>=.965) or (np.mean(col<=18)>=.965))
    yb=[b for b in bands(yr) if b[0]>sh/40 and b[1]<sh-sh/40]
    xb=[b for b in bands(xr) if b[0]>sw/40 and b[1]<sw-sw/40]
    ys=sorted(set([0]+[(a+b+1)//2 for a,b in yb]+[sh]))
    xs=sorted(set([0]+[(a+b+1)//2 for a,b in xb]+[sw]))
    if (len(ys)-1)*(len(xs)-1)<=1 or (len(ys)-1)*(len(xs)-1)>30: return [src]
    out=[]
    for yi in range(len(ys)-1):
        for xi in range(len(xs)-1):
            l,t,r,b=xs[xi],ys[yi],xs[xi+1],ys[yi+1]
            if r-l<sw/10 or b-t<sh/12: continue
            box=(int(l/sw*src.width),int(t/sh*src.height),int(r/sw*src.width),int(b/sh*src.height))
            out.append(src.crop(box))
    return out or [src]

def zoom_geometry(panel_size, bubble):
    panel_w, panel_h = panel_size
    l,t,r,b = bubble["box"]
    sl=max(0,l-int((r-l)*.08)); st=max(0,t-int((b-t)*.08))
    sr=min(panel_w,r+int((r-l)*.08)); sb=min(panel_h,b+int((b-t)*.08))
    scale=max(1.25,min(2.4,18/max(1,bubble["rendered"])))
    # Anchor the enlarged bubble around the text itself. Oversized overlays are
    # intentionally clipped by the page bounds rather than silently scaled down.
    tl,tt,tr,tb=bubble["text"]
    cx=(tl+tr)/2; cy=(tt+tb)/2
    dw=max(1,(sr-sl)*scale); dh=max(1,(sb-st)*scale)
    left=cx-dw/2; top=cy-dh/2
    return scale,(left,top,left+dw,top+dh),(sl,st,sr,sb)


def zoom_page(panel, bubble):
    scale,destination,source=zoom_geometry(panel.size,bubble)
    left,top,right,bottom=destination
    sl,st,sr,sb=source
    dest=(int(round(left)),int(round(top)),int(round(right)),int(round(bottom)))
    # Whole panel stays visible underneath; white overlay alpha 158 matches Android renderer.
    base=panel.convert("RGBA")
    white=Image.new("RGBA",base.size,(255,255,255,158))
    base=Image.alpha_composite(base,white)
    crop=panel.crop((sl,st,sr,sb)).resize((max(1,dest[2]-dest[0]),max(1,dest[3]-dest[1])),Image.Resampling.LANCZOS)
    mask=Image.new("L",crop.size,0)
    ImageDraw.Draw(mask).rounded_rectangle((0,0,crop.width-1,crop.height-1),radius=int(min(crop.size)*.16),fill=255)
    base.paste(crop,dest[:2],mask)
    return base.convert("RGB")


def verify_zoom_is_not_capped_by_panel():
    bubble={"box":(10,10,470,790),"text":(205,350,275,410),"rendered":8.0}
    scale,destination,_=zoom_geometry((480,800),bubble)
    actual=(destination[2]-destination[0])/(470-10+2*int((470-10)*.08))
    assert scale>2.0 and abs(actual-scale)<0.01, (
        f"Expected requested zoom to be preserved for oversized bubbles, got {actual:.3f}x"
    )
    return True

def ordered(bubbles, rtl):
    pending=list(bubbles); result=[]
    while pending:
        anchor=min(pending,key=lambda b:(b["box"][1]+b["box"][3])/2)
        anchor_y=(anchor["box"][1]+anchor["box"][3])/2
        row=[]
        for bubble in pending:
            box=bubble["box"]; center_y=(box[1]+box[3])/2
            tolerance=min(anchor["box"][3]-anchor["box"][1],box[3]-box[1])*.65
            if abs(center_y-anchor_y)<=tolerance: row.append(bubble)
        row.sort(key=lambda b:(-b["box"][2] if rtl else b["box"][0]))
        result.extend(row)
        row_ids={id(x) for x in row}
        pending=[x for x in pending if id(x) not in row_ids]
    return result

def verify_reading_order():
    # Two bubbles in one row, with a deliberate 10px vertical offset.
    boxes=[{"box":(30,20,110,80)},{"box":(220,30,300,90)}]
    assert ordered(boxes,True)[0] is boxes[1], "RTL must read right bubble first in a staggered row"
    assert ordered(boxes,False)[0] is boxes[0], "LTR must read left bubble first in a staggered row"
    return True

assert verify_reading_order()
assert verify_zoom_is_not_capped_by_panel()

def run_archive(archive, rtl, label):
    pages=[]
    with zipfile.ZipFile(archive) as z:
        names=sorted(n for n in z.namelist() if Path(n).suffix.lower() in {".jpg",".jpeg",".png",".webp"})
        for name in names:
            from io import BytesIO
            pages.append((name,Image.open(BytesIO(z.read(name))).convert("RGB")))
    report={"archive":archive.name,"reading_order":"RTL" if rtl else "LTR","pages":[]}
    all_zoom_counts=[]
    seq=[]
    for page_idx,(name,page) in enumerate(pages):
        panels=panel_crops(page)
        page_report={"page":name,"source_size":page.size,"panels":[]}
        for panel_idx,panel in enumerate(panels):
            found=detect(panel)
            zooms=ordered([b for b in found if b["needs_zoom"]],rtl)[:8]
            row={"panel":panel_idx+1,"size":panel.size,"detected_bubbles":len(found),
                 "zoom_bubbles":len(zooms),
                 "zoom_scales":[round(zoom_geometry(panel.size,b)[0],2) for b in zooms],
                 "bubble_centers":[[round((b["text"][0]+b["text"][2])/2),round((b["text"][1]+b["text"][3])/2)] for b in zooms]}
            page_report["panels"].append(row)
            all_zoom_counts.append(len(zooms))
            stem=f"{label}-p{page_idx+1}-panel{panel_idx+1}"
            panel.save(OUT/f"{stem}-original.png")
            for bi,bubble in enumerate(zooms):
                overlay=zoom_page(panel,bubble)
                out=OUT/f"{stem}-zoom{bi+1}.png"
                overlay.save(out)
                seq.append(str(out))
        report["pages"].append(page_report)
    (OUT/f"{label}-report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2))
    return report,all_zoom_counts,seq

# Build actual ZIP/CBZ test inputs from the freely available regression corpus.
manga_names=["M7_Bleach_Ch278_05.png","M7_Bleach_Ch278_08.png","M7_Bleach_Ch278_11.png","M7_Bleach_Ch278_13.png","M7_Bleach_Ch278_17.png"]
comic_names=["1493356440_0.27364200.webp","1572211395_0.93485700.webp","1572725508_0.87927700.webp","1684348777_0.99696600.webp"]
def build_cbz(names,path):
    with zipfile.ZipFile(path,"w",zipfile.ZIP_DEFLATED) as z:
        added=0
        for i,name in enumerate(names):
            src=CORPUS/name
            if src.exists():
                z.write(src,f"{i+1:03d}-{name}"); added+=1
        if not added: raise SystemExit(f"No sample pages found for {path.name}")
manga_cbz=OUT/"rtl-manga-multi-page.cbz"; comic_cbz=OUT/"ltr-comic-multi-page.cbz"
build_cbz(manga_names,manga_cbz); build_cbz(comic_names,comic_cbz)
manga, manga_counts, manga_seq=run_archive(manga_cbz,True,"rtl-manga")
comic, comic_counts, comic_seq=run_archive(comic_cbz,False,"ltr-comic")
multi=[(p["page"],q["panel"],q["zoom_bubbles"]) for p in manga["pages"] for q in p["panels"] if q["zoom_bubbles"]>=2]
summary={"manga_pages":len(manga["pages"]),"comic_pages":len(comic["pages"]),
         "manga_panels_with_multiple_zoom_bubbles":multi,
         "manga_zoom_pages":sum(manga_counts),"comic_zoom_pages":sum(comic_counts),
         "manga_reading_order":"top-to-bottom, right-to-left","comic_reading_order":"top-to-bottom, left-to-right",
         "renderer":"full panel retained + faded background + enlarged bubble overlay",
         "staggered_row_order_test":"PASS (RTL right-first, LTR left-first)"}
(OUT/"summary.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2))
print(json.dumps(summary,ensure_ascii=False,indent=2))
if not multi:
    raise SystemExit("FAIL: no manga panel produced 2+ small-bubble overlays; inspect per-page reports and tune detector/fixtures")
if not manga_seq:
    raise SystemExit("FAIL: no small-text zoom overlay was produced for RTL manga")
if not comic_seq:
    raise SystemExit("FAIL: no small-text zoom overlay was produced for LTR comic")
print(f"PASS: generated {len(manga_seq)} RTL manga and {len(comic_seq)} LTR comic full-panel zoom previews")
