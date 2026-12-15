/* Story: the slides, the player and the recorder.

   The layouts, colour edits and crops are copied from archive-stories (index.html: coverF … LIMIT, unchanged but for two
   words), so a story from videos looks like a story from photos. What is new here is for video:
   - a "live" slide: the real clip plays in the slide (muted while you tap through; with its own sound when it plays a
     quoted sentence, in "Watch with sound" and the saved video). Its colour edit is a canvas filter, drawn every frame.
   - a plan made from the picks (Story.plan): a cover, then each video in the order filmed (a live slide with what was said,
     a film strip or a grid of its other moments), a mosaic built from every frame, an end card. Words on the slides are
     dates, counts and quotes, nothing else.
   - Story.perform(): the story drawn on one canvas in real time with the clips' sound and the music (ducked under speech),
     shown in the phone, and recorded to MP4 (WebM where the browser cannot record MP4).

   Photo n is IMG[n-1]: the picks at full size, in the order filmed. */
(function () {
'use strict';
const $ = s => document.querySelector(s);
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c };
const SW = 720, SH = 1280, DUR = 4500;
let IMG = [], MASK = {}, MASKED = {}, MINE = true, CREDITS = [], A = '', FOCUS = {}, TILE = [], META = [], CLIPS = [];
const labelOf = n => META[n - 1] && META[n - 1].label || '', timeOf = n => META[n - 1] && META[n - 1].t || null, yearOf = n => META[n - 1] && META[n - 1].year || null;

/* ======== copied from archive-stories/index.html ======== */
function coverF(x,img,dx,dy,dw,dh,fx=.5,fy=.5){const r=Math.max(dw/img.width,dh/img.height),sw=dw/r,sh=dh/r;x.drawImage(img,(img.width-sw)*fx,(img.height-sh)*fy,sw,sh,dx,dy,dw,dh)}

/* ---- edits: pure pixel maths, works in every browser ---- */
const PRESET={
 warm:{con:1.14,sat:1.18,vib:.45,lift:6,r:1.07,g:1.01,b:.9,grain:6,vig:.3},
 teal:{con:1.2,sat:1.25,vib:.5,lift:2,split:52,grain:4,vig:.3},
 punchy:{con:1.24,sat:1.4,vib:.6,lift:0,grain:3,vig:.22},
 faded:{con:.92,sat:1.02,vib:.3,lift:22,r:1.04,b:.97,grain:8,vig:.2},
 mono:{con:1.28,sat:0,lift:8,r:1.04,b:.95,grain:14,vig:.4},
 golden:{con:1.18,sat:1.12,vib:.35,lift:0,r:1.04,b:.93,hiWarm:34,shade:.86,grain:5,vig:.36},
 raw:null};
/* grades adapt to the photo they land on: an already-colourful photo gets a gentler colour boost (no neon),
   an already-contrasty one less contrast, and dark or bright frames are pulled halfway toward a normal exposure */
let ADAPT=true;
function grade(c,name){
  const p=PRESET[name];if(!p)return c;const x=c.getContext('2d',{willReadFrequently:true}),im=x.getImageData(0,0,c.width,c.height),d=im.data;
  let satK=1,conK=1,lut=null;
  if(ADAPT){let sm=0,lm=0,l2=0,k=0;for(let i=0;i<d.length;i+=64){const r=d[i],g=d[i+1],b=d[i+2],M=Math.max(r,g,b),l=.299*r+.587*g+.114*b;sm+=M?(M-Math.min(r,g,b))/M:0;lm+=l;l2+=l*l;k++}
    sm/=k;lm/=k;const sd=Math.sqrt(Math.max(0,l2/k-lm*lm));
    if(p.sat)satK=Math.max(.4,Math.min(1,1-(sm-.3)*1.8));
    if(p.con>1)conK=Math.max(.3,Math.min(1,(74-sd)/30));
    let e=Math.log(118/255)/Math.log(Math.min(235,Math.max(25,lm))/255);e=lm<75?1:1+(Math.max(.7,Math.min(1.4,e))-1)*.5;   // a night shot stays a night shot
    if(Math.abs(e-1)>.02){lut=new Uint8ClampedArray(256);for(let v=0;v<256;v++)lut[v]=255*Math.pow(v/255,e)}}
  const con=1+(p.con-1)*conK;
  for(let i=0;i<d.length;i+=4){let r=d[i],g=d[i+1],b=d[i+2];if(lut){r=lut[r];g=lut[g];b=lut[b]}const l=.299*r+.587*g+.114*b;
    const s0=(Math.max(r,g,b)-Math.min(r,g,b))/255,sf0=p.sat*(1+(p.vib||0)*(1-s0)),sf=p.sat?1+(sf0-1)*satK:0;r=l+(r-l)*sf;g=l+(g-l)*sf;b=l+(b-l)*sf;
    r=(r-128)*con+128;g=(g-128)*con+128;b=(b-128)*con+128;
    if(p.split){const t=l/255-.5;r+=t*p.split;b-=t*p.split;g-=Math.abs(t)*4;}
    if(p.hiWarm){const t=Math.max(0,l/255-.42);r+=t*p.hiWarm;g+=t*p.hiWarm*.45;b-=t*p.hiWarm*.7;if(l<70){const q=p.shade+(1-p.shade)*l/70;r*=q;g*=q;b*=q}}
    r=r*(p.r||1);g=g*(p.g||1);b=b*(p.b||1);
    const k=p.lift/255;r=r*(1-k)+p.lift;g=g*(1-k)+p.lift;b=b*(1-k)+p.lift;
    const n=(Math.random()-.5)*p.grain;d[i]=r+n;d[i+1]=g+n;d[i+2]=b+n}
  x.putImageData(im,0,0);
  if(p.vig){const g=x.createRadialGradient(c.width/2,c.height/2,c.height*.25,c.width/2,c.height/2,c.height*.75);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(1,`rgba(0,0,0,${p.vig})`);x.fillStyle=g;x.fillRect(0,0,c.width,c.height)}
  return c}
/* ---- matching the edit to the photo: read its light and colour, pick the grade that suits it, say why ---- */
const STAT=new WeakMap();
function stats(n,im=IMG[n-1]){if(STAT.has(im))return STAT.get(im);const w=96,h=Math.max(8,Math.round(96*im.height/im.width)),c=mk(w,h),x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0,w,h);
  const d=x.getImageData(0,0,w,h).data,T=w*h;let L=0,L2=0,S=0,blue=0,warm=0,skin=0,red=0;
  for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2],M=Math.max(r,g,b),m=Math.min(r,g,b),l=.299*r+.587*g+.114*b,sv=M?(M-m)/M:0;L+=l;L2+=l*l;S+=sv;
    let hh=0;if(M!==m){hh=M===r?((g-b)/(M-m)+6)%6:M===g?(b-r)/(M-m)+2:(r-g)/(M-m)+4;hh*=60}
    if(sv>.18&&M>70&&hh>=175&&hh<=255)blue++;
    if(sv>.25&&M>80&&hh>=18&&hh<=55)warm++;
    if(sv>.4&&(hh<18||hh>335))red++;
    const cb=128-.169*r-.331*g+.5*b,cr=128+.5*r-.419*g-.081*b;if(cr>140&&cr<175&&cb>85&&cb<128&&l>60&&l<230)skin++}
  const mean=L/T,st={mean,std:Math.sqrt(Math.max(0,L2/T-mean*mean)),sat:S/T,blue:blue/T,warm:warm/T,skin:skin/T,red:red/T};STAT.set(im,st);return st}
const pct=v=>Math.round(v*100)+'%';
function pickEdit(n){const s=stats(n);
  if(s.mean<70)return s.sat>.3?['punchy','a night or low-light frame: keep it dark, make the lights glow']:['mono','dark and nearly colourless: black and white suits it'];
  if(s.warm+s.red>.35&&s.sat>.42&&s.blue<.06&&s.mean<135)return ['golden','sunset or lamp-lit colour with no blue sky: warm the highlights and deepen the shadows'];
  if(s.blue>.3)return ['teal',`water or sky fills ${pct(s.blue)} of the frame: teal-and-gold pulls it apart from the warm parts`];
  if(s.blue>.12&&s.warm>.2)return ['teal',`warm stone (${pct(s.warm)}) against blue sky (${pct(s.blue)}): teal-and-gold makes the two pop apart`];
  if(s.sat<.1)return s.mean>135?['faded','pale, hazy light: a soft matte grade keeps it airy']:['mono','almost no colour to start with: commit to black and white'];
  if(s.std<40)return ['punchy','flat, hazy light: more contrast and colour'];
  if(s.sat>.5)return ['faded','already very colourful: a soft matte grade keeps it from going neon'];
  if(s.warm>.25||s.skin>.12)return ['warm',s.warm>=s.skin?`warm stone and earth tones (${pct(s.warm)} of the frame): a warm film grade`:'skin tones: a warm film grade flatters them'];
  return ['punchy','even, everyday light: a little more contrast and colour']}
/* a collage gets one shared grade, the one that suits most of its photos */
function groupEdit(ns){const picks=ns.map(pickEdit),cnt={};picks.forEach(([e])=>cnt[e]=(cnt[e]||0)+1);const best=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a])[0],why=picks.find(p=>p[0]===best)[1];
  return ns.length>1?[best,`${cnt[best]} of ${ns.length} photos call for it; ${why.split(':')[0]}`]:[best,why]}
/* slides are laid out in 720x1280 units but drawn at 1080x1920 (Instagram's size): K is the pixel density */
const K=1.5,mkL=(w,h)=>{const c=mk(Math.round(w*K),Math.round(h*K));c.getContext('2d').scale(K,K);return c};
/* where a photo's subject is (0-1 across, down): set by hand for a sample, else where the detail and colour concentrate */
const CENTRE=new WeakMap();
function centreOf(n,im=IMG[n-1]){if(FOCUS[n]&&im===IMG[n-1])return FOCUS[n];if(CENTRE.has(im))return CENTRE.get(im);const w=64,h=Math.max(8,Math.round(64*im.height/im.width)),c=mk(w,h),x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0,w,h);
  const d=x.getImageData(0,0,w,h).data,g=i=>.299*d[i*4]+.587*d[i*4+1]+.114*d[i*4+2];let sx=0,sy=0,sw=0;
  for(let y=1;y<h-1;y++)for(let X=1;X<w-1;X++){const i=y*w+X,L=Math.abs(4*g(i)-g(i-1)-g(i+1)-g(i-w)-g(i+w)),M=Math.max(d[i*4],d[i*4+1],d[i*4+2]),s=M?(M-Math.min(d[i*4],d[i*4+1],d[i*4+2]))/M:0,e=(L+40*s)**1.5;sx+=e*X/w;sy+=e*y/h;sw+=e}
  const r=sw?[.7*sx/sw+.15,.7*sy/sw+.15]:[.5,.5];CENTRE.set(im,r);return r}
function aim(n,w,h){const im=IMG[n-1],[cx,cy]=centreOf(n),r=Math.max(w/im.width,h/im.height),vw=w/r/im.width,vh=h/r/im.height;
  return [vw<1?Math.min(1,Math.max(0,(cx-vw/2)/(1-vw))):.5,vh<1?Math.min(1,Math.max(0,(cy-vh/2)/(1-vh))):.5]}
function shot(n,w,h,edit,fx,fy){const c=mk(Math.round(w*K),Math.round(h*K));if(fx==null||fy==null){const [ax,ay]=aim(n,c.width,c.height);if(fx==null)fx=ax;if(fy==null)fy=ay}
  coverF(c.getContext('2d'),IMG[n-1],0,0,c.width,c.height,fx,fy);return grade(c,edit)}
/* wide photos are shown whole on a soft blurred copy of themselves, like Instagram does, instead of cut to a narrow strip */
const wide=n=>{const im=IMG[n-1];return im.width/im.height>1.15};
function backdrop(im){const w=180,h=320,a=mk(w,h);coverF(a.getContext('2d'),im,0,0,w,h);const b=mk(w,h),bx=b.getContext('2d');
  if('filter' in bx){bx.filter='blur(9px)';bx.drawImage(a,-24,-24,w+48,h+48);bx.filter='none';return b}
  const t=mk(23,40);t.getContext('2d').drawImage(a,0,0,23,40);bx.imageSmoothingQuality='high';bx.drawImage(t,0,0,w,h);return b}   // no canvas filter: shrink and stretch
function fitPhoto(x,n,edit,cy=.56){const im=IMG[n-1],ph=SW*im.height/im.width,y=SH*cy-ph/2,u=backdrop(im);
  x.save();x.imageSmoothingQuality='high';x.drawImage(u,0,0,SW,SH);x.fillStyle='rgba(0,0,0,.38)';x.fillRect(0,0,SW,SH);x.restore();
  x.drawImage(shot(n,SW,ph,edit),0,y,SW,ph);return {y,ph}}
function fit(x,txt,maxW,start,face='Anton',min=40){let s=start;do{x.font=`${face==='Anton'?'':'600 '}${s}px ${face}`;s-=4}while(x.measureText(txt).width>maxW&&s>min);return s+4}
/* Instagram covers the top and bottom ~250 of 1920 px with its own buttons: key text stays between SAFE_T and SAFE_B */
const SAFE_T=170,SAFE_B=1280-170;

/* ---- layouts ---- */
const L={
 depth(s){const n=s.photos[0],fx=MASKED[n],c=mkL(SW,SH),x=c.getContext('2d'),w=(s.word||'').toUpperCase();
   if(!MASK[n]&&wide(n)){const {y}=fitPhoto(x,n,s.edit);if(w){x.fillStyle='#fff';x.textAlign='center';const fs=fit(x,w,SW*.9,Math.min(300,(y-SAFE_T)*.85));x.shadowColor='rgba(0,0,0,.35)';x.shadowBlur=30;x.fillText(w,SW/2,(SAFE_T+y)/2+fs*.36);x.shadowBlur=0}return {cv:[c],kb:true}}
   const base=shot(n,SW,SH,s.edit,fx);x.drawImage(base,0,0,SW,SH);
   let cap=420;if(MASK[n]){const mw=90,mh=160,m=mk(mw,mh),mx=m.getContext('2d',{willReadFrequently:true});coverF(mx,MASK[n],0,0,mw,mh,fx);const md=mx.getImageData(0,0,mw,mh).data,tops=[];for(let i=0;i<mw;i++){let y=0;while(y<mh&&md[(y*mw+i)*4+3]<128)y++;tops.push(y)}tops.sort((p,q)=>p-q);cap=Math.max(150,tops[Math.floor(mw*.6)]/mh*SH*1.25-SAFE_T+14)}if(w){const fs=fit(x,w,SW*.92,Math.min(420,cap));const sd=x.getImageData(0,0,c.width,Math.round(c.height*.25)).data;let lum=0;for(let i=0;i<sd.length;i+=40)lum+=.299*sd[i]+.587*sd[i+1]+.114*sd[i+2];lum/=sd.length/40;const dark=lum>170&&!!MASK[n];if(!MASK[n]){const sg=x.createLinearGradient(0,0,0,SH*.42);sg.addColorStop(0,'rgba(0,0,0,.55)');sg.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=sg;x.fillRect(0,0,SW,SH*.42)}x.fillStyle=dark?'#17120d':'#fff';x.globalAlpha=dark?.86:.94;x.textAlign='center';x.textBaseline='alphabetic';x.shadowColor='rgba(0,0,0,.25)';x.shadowBlur=30;x.fillText(w,SW/2,SAFE_T-14+fs*.92);x.globalAlpha=1;x.shadowBlur=0}
   if(MASK[n]){const f=mkL(SW,SH),fxx=f.getContext('2d');fxx.drawImage(base,0,0,SW,SH);fxx.globalCompositeOperation='destination-in';coverF(fxx,MASK[n],0,0,SW,SH,fx);x.drawImage(f,0,0,SW,SH)}
   return {cv:[c],kb:true}},
 beforeafter(s){const n=s.photos[0],fx=MASKED[n],side=(edit,label,right)=>{const c=mkL(SW,SH),x=c.getContext('2d');let ly=SAFE_B-20;
     if(wide(n)){const {y,ph}=fitPhoto(x,n,edit);ly=y+ph+60}else x.drawImage(shot(n,SW,SH,edit,fx),0,0,SW,SH);
     x.fillStyle='#fff';x.font='600 30px Inter';x.textAlign=right?'right':'left';x.shadowColor='rgba(0,0,0,.6)';x.shadowBlur=10;x.fillText(label,right?SW-30:30,ly);x.shadowBlur=0;return c};
   return {cv:[side('raw',MINE?'ORIGINAL':'RAW SCAN',false),side(s.edit,s.edit.toUpperCase(),true)],wipe:true}},
 polaroids(s){const c=mkL(SW,SH),x=c.getContext('2d');x.fillStyle='#ece3d4';x.fillRect(0,0,SW,SH);for(let i=0;i<9000;i++){x.fillStyle=`rgba(0,0,0,${Math.random()*.05})`;x.fillRect(Math.random()*SW,Math.random()*SH,2,2)}
   const w=(s.word||'').toUpperCase();if(w){x.fillStyle='#d3c3a8';x.textAlign='center';const fs=fit(x,w,SW*.9,150);x.fillText(w,SW/2,SAFE_T-10+fs*.76)}
   const P=[[70,270,-7],[300,545,5],[90,815,-3]];s.photos.slice(0,3).forEach((n,i)=>{const [px,py,rot]=P[i],pw=360,ph=290;x.save();x.translate(px+pw/2,py+ph/2);x.rotate(rot*Math.PI/180);x.shadowColor='rgba(0,0,0,.35)';x.shadowBlur=28;x.shadowOffsetY=12;x.fillStyle='#fdfcf8';x.fillRect(-pw/2-16,-ph/2-16,pw+32,ph+86);x.shadowColor='transparent';x.drawImage(shot(n,pw,ph,s.edit,MASKED[n]),-pw/2,-ph/2,pw,ph);
     if(i===2&&s.caption){x.fillStyle='#2b2118';x.textAlign='center';fit(x,s.caption,pw+10,52,'Caveat',26);x.fillText(s.caption,0,ph/2+50)}x.restore()});
   return {cv:[c]}},
 grid4(s){const c=mkL(SW,SH),x=c.getContext('2d');x.fillStyle='#0d0c0b';x.fillRect(0,0,SW,SH);const g=10,cw=(SW-3*g)/2,ch=cw*1.1,top=(SH-2*ch-g)/2+30;
   const w=(s.word||'').toUpperCase();x.fillStyle='#f3ead9';x.textAlign='center';const fs=fit(x,w,SW*.9,Math.min(150,top-SAFE_T-24));x.fillText(w,SW/2,top-22);
   s.photos.slice(0,4).forEach((n,i)=>x.drawImage(shot(n,Math.round(cw),Math.round(ch),s.edit,MASKED[n]),g+(i%2)*(cw+g),top+Math.floor(i/2)*(ch+g),cw,ch));
   x.fillStyle='#bfb3a0';x.font='500 28px Inter';x.fillText(s.caption||'',SW/2,top+2*ch+g+46);return {cv:[c]}},
 stack2(s){const c=mkL(SW,SH),x=c.getContext('2d'),h=SH/2;s.photos.slice(0,2).forEach((n,i)=>x.drawImage(shot(n,SW,h,s.edit),0,i*h,SW,h));
   const w=(s.word||'').toUpperCase();x.fillStyle='#fff';x.textAlign='center';const fs=fit(x,w,SW*.9,300);x.shadowColor='rgba(0,0,0,.45)';x.shadowBlur=40;x.fillText(w,SW/2,h+fs*.36);x.shadowBlur=14;x.shadowColor='rgba(0,0,0,.7)';
   x.font='600 30px Inter';x.fillText(s.caption||'',SW/2,h+fs*.36+48);x.shadowBlur=0;return {cv:[c],kb:true}},
 mosaic(s){const t=s.photos[0],cols=54,rows=96,cs=SW/cols,c=mkL(SW,SH),x=c.getContext('2d'),sm=mk(cols,rows),sx=sm.getContext('2d',{willReadFrequently:true});const [mx0,my0]=aim(t,cols,rows);coverF(sx,IMG[t-1],0,0,cols,rows,MASKED[t]??mx0,my0);const d=sx.getImageData(0,0,cols,rows).data;
   for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){const k=(j*cols+i)*4;let best=0,bd=1e9;TILE.forEach((p,q)=>{const a=p.avg,dd=(a[0]-d[k])**2+(a[1]-d[k+1])**2+(a[2]-d[k+2])**2;if(dd<bd){bd=dd;best=q}});x.drawImage(TILE[best].c,i*cs,j*cs,cs,cs);x.fillStyle=`rgba(${d[k]},${d[k+1]},${d[k+2]},.4)`;x.fillRect(i*cs,j*cs,cs,cs)}
   const g=x.createLinearGradient(0,SH*.6,0,SH);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(1,'rgba(0,0,0,.78)');x.fillStyle=g;x.fillRect(0,SH*.6,SW,SH*.4);
   x.fillStyle='#fff';x.textAlign='center';x.font='64px Anton';x.fillText((s.word||'').toUpperCase(),SW/2,SAFE_B-56);x.font='600 28px Inter';x.fillText(s.caption||'',SW/2,SAFE_B-12);return {cv:[c],kb:true}},
 end(s,story){const c=mkL(SW,SH),x=c.getContext('2d');x.fillStyle='#0d0c0b';x.fillRect(0,0,SW,SH);const used=[...new Set(story.slides.flatMap(z=>z.photos||[]))].slice(0,5),fw=228,fh=150,X=(SW-fw)/2,top=80;
   x.fillStyle='#1d1814';x.fillRect(X-40,top,fw+80,used.length*(fh+20)+40);x.fillStyle='#e8dcc8';for(let y=top+10;y<top+used.length*(fh+20)+30;y+=30){x.fillRect(X-30,y,16,14);x.fillRect(X+fw+14,y,16,14)}
   used.forEach((n,i)=>x.drawImage(shot(n,fw,fh,'faded',MASKED[n]),X,top+20+i*(fh+20),fw,fh));
   x.fillStyle='#f3ead9';x.textAlign='center';fit(x,story.title.toUpperCase(),SW*.88,90);x.fillText(story.title.toUpperCase(),SW/2,SAFE_B-80);x.font='600 54px Caveat';x.fillStyle='#ee7aa8';x.fillText('that’s a wrap',SW/2,SAFE_B-30);
   if(!MINE&&CREDITS.length){x.font='500 17px Inter';x.fillStyle='#8f8578';x.fillText(A==='apollo'?'Photos: NASA (public domain)':'Photos: Wikimedia Commons contributors, CC BY / CC BY-SA',SW/2,SAFE_B-2)}return {cv:[c]}}
};
/* ---- more slide types: all drawn from the real photos, nothing generated ---- */
const lumOf=p=>.299*p[0]+.587*p[1]+.114*p[2];
const hex=c=>'#'+c.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('').toUpperCase();
/* the 5 main colours of what you see (the graded photo), by k-means, darkest first */
function palette5(c){const w=64,h=Math.max(8,Math.round(64*c.height/c.width)),t=mk(w,h),x=t.getContext('2d',{willReadFrequently:true});x.drawImage(c,0,0,w,h);const d=x.getImageData(0,0,w,h).data,P=[];for(let i=0;i<d.length;i+=4)P.push([d[i],d[i+1],d[i+2]]);
  const srt=[...P].sort((a,b)=>lumOf(a)-lumOf(b));let C=[.08,.3,.5,.7,.92].map(q=>[...srt[Math.floor(q*(srt.length-1))]]);
  for(let it=0;it<12;it++){const S=C.map(()=>[0,0,0,0]);for(const p of P){let bi=0,bd=1e9;C.forEach((q,i)=>{const dd=(q[0]-p[0])**2+(q[1]-p[1])**2+(q[2]-p[2])**2;if(dd<bd){bd=dd;bi=i}});const s=S[bi];s[0]+=p[0];s[1]+=p[1];s[2]+=p[2];s[3]++}C=C.map((q,i)=>S[i][3]?[S[i][0]/S[i][3],S[i][1]/S[i][3],S[i][2]/S[i][3]]:q)}
  return C.sort((a,b)=>lumOf(a)-lumOf(b))}
/* where the detail is: the cell with the most fine texture, within the part of the photo that a 9:16 crop shows */
function detailSpot(n){const im=IMG[n-1],w=160,h=Math.max(8,Math.round(160*im.height/im.width)),c=mk(w,h),x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0,w,h);const d=x.getImageData(0,0,w,h).data,g=new Float32Array(w*h);
  for(let i=0;i<w*h;i++)g[i]=lumOf([d[i*4],d[i*4+1],d[i*4+2]]);
  const vis=Math.min(1,(h*SW/SH)/w),x0=(1-vis)/2,G=6;let best=null,bv=-1;
  for(let gy=1;gy<G-1;gy++)for(let gx=0;gx<G;gx++){const u=x0+(gx+.5)/G*vis,v=(gy+.5)/G;let e=0;const cx=Math.round(u*w),cy=Math.round(v*h),r=Math.round(Math.min(w*vis,h)/G/2);
    for(let y=Math.max(1,cy-r);y<Math.min(h-1,cy+r);y++)for(let X=Math.max(1,cx-r);X<Math.min(w-1,cx+r);X++){const i=y*w+X,L=4*g[i]-g[i-1]-g[i+1]-g[i-w]-g[i+w];e+=L*L}
    e*=1-.9*Math.abs(u-.5)-.5*Math.abs(v-.5);if(e>bv){bv=e;best=[u,v]}}   // the subject is usually nearer the middle
  return best||[.5,.5]}
/* a photo's hue for sorting (saturation-weighted circular mean); grey photos sort last */
function hueOf(n){const im=IMG[n-1],c=mk(32,32),x=c.getContext('2d',{willReadFrequently:true});coverF(x,im,0,0,32,32);const d=x.getImageData(0,0,32,32).data;let sx=0,sy=0,sw=0;
  for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2],M=Math.max(r,g,b),m=Math.min(r,g,b);if(M===m)continue;const s=(M-m)/M;let h=M===r?((g-b)/(M-m)+6)%6:M===g?(b-r)/(M-m)+2:(r-g)/(M-m)+4;h*=Math.PI/3;sx+=Math.cos(h)*s;sy+=Math.sin(h)*s;sw+=s}
  const sat=sw/(d.length/4);return sat<.12?10+lumOf([128,128,128]):((Math.atan2(sy,sx)+2*Math.PI)%(2*Math.PI))}
function arcText(x,txt,cx,cy,r,mid,inside){x.save();x.translate(cx,cy);const chars=[...txt],ws=chars.map(ch=>x.measureText(ch).width),tot=ws.reduce((a,b)=>a+b,0);let a=mid-(inside?-1:1)*tot/r/2;
  chars.forEach((ch,i)=>{const da=ws[i]/r;a+=(inside?-1:1)*da/2;x.save();x.rotate(a);x.translate(0,inside?r:-r);if(inside)x.rotate(Math.PI);x.fillText(ch,0,0);x.restore();a+=(inside?-1:1)*da/2});x.restore()}
const stampDate=()=>new Date().toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}).toUpperCase();
function titleTop(x,w,cap,color='#fff'){if(w){x.fillStyle=color;x.textAlign='center';x.shadowColor='rgba(0,0,0,.4)';x.shadowBlur=24;const fs=fit(x,w,SW*.9,cap);x.fillText(w,SW/2,SAFE_T-14+fs*.92);x.shadowBlur=0;return fs}return 0}

Object.assign(L,{
 /* a wide photo slides across the frame so the whole of it is seen; the title stays put on a separate layer */
 pan(s){const n=s.photos[0],im=IMG[n-1],asp=Math.max(im.width/im.height,SW/SH),Wl=Math.round(SH*asp),c=mk(Math.round(Wl*K),Math.round(SH*K));
   c.getContext('2d').drawImage(shot(n,Wl,SH,s.edit),0,0,c.width,c.height);c.classList.add('pan');c.style.setProperty('--pan',`${((1-SW/Wl)*100).toFixed(2)}%`);
   const o=mkL(SW,SH),x=o.getContext('2d'),g=x.createLinearGradient(0,0,0,SH*.4);g.addColorStop(0,'rgba(0,0,0,.5)');g.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=g;x.fillRect(0,0,SW,SH*.4);
   const fs=titleTop(x,(s.word||'').toUpperCase(),240);if(s.caption){x.font='600 28px Inter';x.fillStyle='#fff';x.textAlign='center';x.fillText(s.caption,SW/2,SAFE_T+fs+26)}
   return {cv:[c,o]}},
 /* a strip of film from the contact sheet, with the keeper circled in red grease pencil */
 filmstrip(s){const c=mkL(SW,SH),x=c.getContext('2d');x.fillStyle='#0f0d0b';x.fillRect(0,0,SW,SH);
   const ps=s.photos.slice(0,4),order=[ps[1],ps[0],ps[2],ps[3]].filter(Boolean),fw=300,fh=200,gap=16,X=170,top=SAFE_T+100,sx=X-44,sw=fw+88;
   x.fillStyle='#211a14';x.fillRect(sx,top-26,sw,order.length*(fh+gap)+36);x.fillStyle='#e9dcc4';
   for(let y=top-18;y<top+order.length*(fh+gap);y+=26){x.fillRect(sx+10,y,18,12);x.fillRect(sx+sw-28,y,18,12)}
   order.forEach((n,i)=>{const y=top+i*(fh+gap);x.drawImage(shot(n,fw,fh,s.edit),X,y,fw,fh);x.save();x.fillStyle='#e8892b';x.font='600 14px Inter';x.translate(sx+sw-36,y+fh/2);x.rotate(Math.PI/2);x.textAlign='center';x.fillText(`${17+i}       ${17+i}A`,0,0);x.restore()});
   const k=order.indexOf(ps[0]),cy=top+k*(fh+gap)+fh/2,cx=X+fw/2;x.strokeStyle='rgba(222,38,38,.92)';x.lineWidth=7;x.lineCap='round';
   for(let pass=0;pass<2;pass++){x.beginPath();for(let a=0;a<=Math.PI*2.15;a+=.08){const j=1+.03*Math.sin(a*3+pass*2),px=cx+Math.cos(a)*(fw/2+26)*j,py=cy+Math.sin(a)*(fh/2+22)*j;a?x.lineTo(px,py):x.moveTo(px,py)}x.stroke()}
   x.fillStyle='rgba(222,38,38,.95)';x.font='600 46px Caveat';x.textAlign='left';x.fillText(s.caption||'this one',sx+sw+8,cy+14);
   titleTop(x,(s.word||'').toUpperCase(),110,'#f3ead9');return {cv:[c]}},
 /* the photo and the five colours it is made of */
 palette(s){const n=s.photos[0],c=mkL(SW,SH),x=c.getContext('2d');x.fillStyle='#f3eee6';x.fillRect(0,0,SW,SH);const ph=720,p=shot(n,SW,ph,s.edit);x.drawImage(p,0,0,SW,ph);
   const cols=palette5(p),sw=118,gap=14,x0=(SW-5*sw-4*gap)/2,y0=ph+96;
   const w=(s.word||'').toUpperCase();if(w){x.fillStyle='#1b1714';x.textAlign='center';const fs=fit(x,w,SW*.88,78);x.fillText(w,SW/2,ph+22+fs*.8)}
   cols.forEach((q,i)=>{const X=x0+i*(sw+gap);x.fillStyle=`rgb(${q.map(Math.round)})`;x.beginPath();x.roundRect?x.roundRect(X,y0+20,sw,150,14):x.rect(X,y0+20,sw,150);x.fill();
     x.fillStyle='#4a4038';x.font='600 19px Inter';x.textAlign='center';x.fillText(hex(q),X+sw/2,y0+196)});
   if(s.caption){x.fillStyle='#6b5f54';x.font='500 26px Inter';x.textAlign='center';x.fillText(s.caption,SW/2,y0+236)}return {cv:[c]}},
 /* two photos on a diagonal: day and night, then and now */
 split(s){const [a,b]=s.photos,c=mkL(SW,SH),x=c.getContext('2d'),y1=SH*.62,y2=SH*.38;x.drawImage(shot(a,SW,SH,s.edit),0,-SH*.2,SW,SH);   // each photo is shifted so its middle sits in its own half
   x.save();x.beginPath();x.moveTo(0,y1);x.lineTo(SW,y2);x.lineTo(SW,SH);x.lineTo(0,SH);x.closePath();x.clip();x.drawImage(shot(b||a,SW,SH,s.edit),0,SH*.2,SW,SH);x.restore();
   x.strokeStyle='#fff';x.lineWidth=6;x.beginPath();x.moveTo(0,y1);x.lineTo(SW,y2);x.stroke();
   const [la,lb]=(s.caption||'').split('/').map(t=>t.trim());x.font='600 30px Inter';x.fillStyle='#fff';x.shadowColor='rgba(0,0,0,.6)';x.shadowBlur=12;
   if(la){x.textAlign='left';x.fillText(la,36,SAFE_T+40)}if(lb){x.textAlign='right';x.fillText(lb,SW-36,SAFE_B-10)}
   const w=(s.word||'').toUpperCase();if(w){x.save();x.translate(SW/2,SH/2);x.rotate(Math.atan2(y2-y1,SW));x.textAlign='center';const fs=fit(x,w,SW*.95,150);x.shadowBlur=30;x.fillText(w,0,-14);x.restore()}x.shadowBlur=0;return {cv:[c],kb:true}},
 /* a magnifier on the most detailed part of the photo */
 detail(s){const n=s.photos[0],im=IMG[n-1],c=mkL(SW,SH),x=c.getContext('2d');x.drawImage(shot(n,SW,SH,s.edit),0,0,SW,SH);
   const [u,v]=Array.isArray(s.spot)&&s.spot.length===2?s.spot.map(Number):detailSpot(n),r=Math.max(SW/im.width,SH/im.height),ox=(im.width-SW/r)/2,px=(u*im.width-ox)*r,py=v*im.height*r;
   const R=170,mx=SW/2,my=py<SH/2?SH*.68:SAFE_T+R+150,zoom=2.6,src=2*R/(r*zoom),z=mk(Math.round(2*R*K),Math.round(2*R*K));
   z.getContext('2d').drawImage(im,u*im.width-src/2,v*im.height-src/2,src,src,0,0,z.width,z.height);grade(z,s.edit);
   x.strokeStyle='rgba(255,255,255,.9)';x.lineWidth=3;x.beginPath();x.moveTo(px,py);x.lineTo(mx,my);x.stroke();x.beginPath();x.arc(px,py,R/zoom,0,Math.PI*2);x.stroke();
   x.save();x.shadowColor='rgba(0,0,0,.5)';x.shadowBlur=30;x.beginPath();x.arc(mx,my,R,0,Math.PI*2);x.fillStyle='#000';x.fill();x.restore();
   x.save();x.beginPath();x.arc(mx,my,R,0,Math.PI*2);x.clip();x.drawImage(z,mx-R,my-R,2*R,2*R);x.restore();x.lineWidth=8;x.strokeStyle='#fff';x.beginPath();x.arc(mx,my,R,0,Math.PI*2);x.stroke();
   const g=x.createLinearGradient(0,0,0,SH*.36);g.addColorStop(0,'rgba(0,0,0,.5)');g.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=g;x.fillRect(0,0,SW,SH*.36);
   titleTop(x,(s.word||'').toUpperCase(),150);if(s.caption){x.fillStyle='#fff';x.font='600 44px Caveat';x.textAlign='center';x.shadowColor='rgba(0,0,0,.6)';x.shadowBlur=10;x.fillText(s.caption,mx,my+R+50);x.shadowBlur=0}
   return {cv:[c]}},
 /* a postcard home: the photo, a stamp cut from another photo, a postmark with the place */
 postcard(s){const [a,b]=s.photos,c=mkL(SW,SH),x=c.getContext('2d');x.fillStyle='#d8c4a2';x.fillRect(0,0,SW,SH);for(let i=0;i<7000;i++){x.fillStyle=`rgba(60,40,20,${Math.random()*.06})`;x.fillRect(Math.random()*SW,Math.random()*SH,2,2)}
   const cw=660,ch=500,cx=SW/2,cy=SAFE_T+90+ch/2,place=(s.word||'').toUpperCase();
   x.save();x.translate(cx,cy);x.rotate(-3.5*Math.PI/180);x.shadowColor='rgba(0,0,0,.35)';x.shadowBlur=26;x.shadowOffsetY=10;x.fillStyle='#fbf8f1';x.fillRect(-cw/2,-ch/2,cw,ch);x.shadowColor='transparent';
   x.drawImage(shot(a,cw-36,ch-36,s.edit),-cw/2+18,-ch/2+18,cw-36,ch-36);
   if(place){x.fillStyle='#fff';x.textAlign='left';x.shadowColor='rgba(0,0,0,.5)';x.shadowBlur=14;fit(x,place,cw*.7,92);x.fillText(place,-cw/2+40,ch/2-44);x.shadowBlur=0}
   const sw=120,sh=146,sxp=cw/2-sw-6,syp=-ch/2-40;x.fillStyle='#fbf8f1';x.fillRect(sxp,syp,sw,sh);x.drawImage(shot(b||a,sw-20,sh-20,'faded'),sxp+10,syp+10,sw-20,sh-20);
   x.fillStyle='#d8c4a2';for(let t=0;t<=sw;t+=12){x.beginPath();x.arc(sxp+t,syp,4,0,7);x.arc(sxp+t,syp+sh,4,0,7);x.fill()}for(let t=0;t<=sh;t+=12){x.beginPath();x.arc(sxp,syp+t,4,0,7);x.arc(sxp+sw,syp+t,4,0,7);x.fill()}
   x.strokeStyle='rgba(40,30,60,.75)';x.fillStyle='rgba(40,30,60,.8)';x.lineWidth=3;const pxm=sxp-30,pym=syp+sh-10;x.beginPath();x.arc(pxm,pym,66,0,7);x.stroke();x.beginPath();x.arc(pxm,pym,46,0,7);x.stroke();
   x.font='700 15px Inter';if(place)arcText(x,place.slice(0,14),pxm,pym,52,0,false);arcText(x,stampDate(),pxm,pym,62,Math.PI,true);
   for(let k=0;k<4;k++){x.beginPath();for(let t=0;t<=150;t+=6){const X=pxm-80-150+t,Y=pym-30+k*16+Math.sin(t/14)*5;t?x.lineTo(X,Y):x.moveTo(X,Y)}x.stroke()}
   x.restore();
   x.fillStyle='#2b2118';x.font='600 62px Caveat';x.textAlign='center';const line=s.caption||'wish you were here';fit(x,line,SW*.86,62,'Caveat',30);x.fillText(line,SW/2,cy+ch/2+130);return {cv:[c]}},
 /* every photo as one thin slice, sorted into a rainbow */
 huestrip(s,story){const c=mkL(SW,SH),x=c.getContext('2d'),H=new Map(IMG.map((_,i)=>[i+1,hueOf(i+1)])),all=[...H.keys()].sort((p,q)=>H.get(p)-H.get(q)),w=SW/all.length;
   all.forEach((n,i)=>{const col=mk(1,256),cx=col.getContext('2d');cx.imageSmoothingQuality='high';const tmp=mk(16,256);tmp.getContext('2d').drawImage(IMG[n-1],0,0,16,256);cx.drawImage(tmp,0,0,1,256);x.imageSmoothingEnabled=true;x.drawImage(col,i*w,0,w+.6,SH)});
   const bh=230,by=SH/2-bh/2;x.fillStyle='rgba(12,10,9,.82)';x.fillRect(0,by,SW,bh);x.fillStyle='#fff';x.textAlign='center';const fs=fit(x,(s.word||`${all.length} COLOURS`).toUpperCase(),SW*.86,110);x.fillText((s.word||`${all.length} COLOURS`).toUpperCase(),SW/2,by+40+fs*.75);
   x.font='600 28px Inter';x.fillStyle='#e6dccd';x.fillText(s.caption||`every photo, squeezed into one line of its colours`,SW/2,by+bh-34);return {cv:[c],kb:true}},
 /* a magazine cover: masthead, cover lines, issue line, barcode */
 cover(s){const n=s.photos[0],c=mkL(SW,SH),x=c.getContext('2d');if(wide(n)&&!MASK[n])fitPhoto(x,n,s.edit,.6);else x.drawImage(shot(n,SW,SH,s.edit,MASKED[n]),0,0,SW,SH);
   const g=x.createLinearGradient(0,0,0,SH*.34);g.addColorStop(0,'rgba(0,0,0,.45)');g.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=g;x.fillRect(0,0,SW,SH*.34);
   const w=(s.word||'').toUpperCase();let fs=0;if(w){x.fillStyle='#fff';x.textAlign='center';fs=fit(x,w,SW*.94,230);x.fillText(w,SW/2,SAFE_T-18+fs*.86)}
   x.font='700 17px Inter';x.fillStyle='#fff';x.textAlign='center';x.fillText(`ISSUE 01  ·  ${stampDate().slice(3)}  ·  REAL FOOTAGE ONLY`,SW/2,SAFE_T+fs*.86+20);
   const lines=(s.caption||'').split('/').map(t=>t.trim()).filter(Boolean).slice(0,3);x.textAlign='left';x.shadowColor='rgba(0,0,0,.6)';x.shadowBlur=14;
   lines.forEach((t,i)=>{const y=SAFE_B-190+i*62;x.fillStyle='#ffd34d';x.fillRect(36,y-30,8,34);x.fillStyle='#fff';x.font='34px Anton';x.fillText(t.toUpperCase(),56,y)});x.shadowBlur=0;
   x.fillStyle='#fff';x.fillRect(SW-170,SAFE_B-86,134,74);x.fillStyle='#111';let bx=SW-160;while(bx<SW-48){const bw=1+Math.floor(Math.random()*4);x.fillRect(bx,SAFE_B-78,bw,48);bx+=bw+1+Math.floor(Math.random()*3)}x.font='600 10px Inter';x.fillText('0 12345 67890 1',SW-160,SAFE_B-18);
   return {cv:[c],kb:true}}
});

/* ---- archive slides: time is the story ---- */
Object.assign(L,{
 /* a timeline: photos in date order with their years */
 years(s){const ps=[...s.photos].sort((a,b)=>(timeOf(a)||yearOf(a)||0)-(timeOf(b)||yearOf(b)||0)).slice(0,4),c=mkL(SW,SH),x=c.getContext('2d');x.fillStyle='#0f0d0b';x.fillRect(0,0,SW,SH);
   titleTop(x,(s.word||'').toUpperCase(),90,'#f3ead9');const top=SAFE_T+125,rh=(SAFE_B-top)/ps.length,pw=310,ph=Math.min(196,rh-24);
   x.strokeStyle='#5a4f45';x.lineWidth=3;x.beginPath();x.moveTo(SW/2,top-16);x.lineTo(SW/2,SAFE_B-10);x.stroke();
   ps.forEach((n,i)=>{const y=top+i*rh,left=i%2===0,px=left?26:SW-26-pw;x.drawImage(shot(n,pw,ph,s.edit),px,y,pw,ph);x.fillStyle='#ee7aa8';x.beginPath();x.arc(SW/2,y+ph/2,9,0,7);x.fill();
     const yr=labelOf(n);if(yr){x.fillStyle='#f3ead9';fit(x,yr,SW/2-60,84);x.textAlign=left?'left':'right';x.fillText(yr,left?SW/2+30:SW/2-30,y+ph/2+30)}});
   return {cv:[c]}},
 /* one big number the archive itself proves (years covered, photos), never an invented statistic */
 number(s){const n=s.photos[0],c=mkL(SW,SH),x=c.getContext('2d');if(n){x.drawImage(shot(n,SW,SH,'mono'),0,0,SW,SH);x.fillStyle='rgba(10,8,7,.64)';x.fillRect(0,0,SW,SH)}else{x.fillStyle='#0f0d0b';x.fillRect(0,0,SW,SH)}
   const w=String(s.word||'');x.fillStyle='#fff';x.textAlign='center';const fs=fit(x,w,SW*.86,460);x.fillText(w,SW/2,SH/2+fs*.32);
   if(s.caption){x.font='600 34px Inter';x.fillStyle='#ee7aa8';fit(x,s.caption,SW*.9,34,'Inter',20);x.font=x.font.replace('600 ','600 ');x.fillText(s.caption,SW/2,SH/2+fs*.32+70)}return {cv:[c],kb:true}}
});
const LIMIT={depth:1,beforeafter:1,polaroids:3,grid4:4,stack2:2,mosaic:1,pan:1,filmstrip:4,palette:1,split:2,detail:1,postcard:2,huestrip:0,cover:1,years:4,number:1};
/* ======== end of the copy ======== */

/* ---- video: the live slide ---- */
// the colour edits, as a canvas filter for a moving picture (the photo grades are pixel maths, too slow for 30 frames a second)
const LIVEFX = { warm: 'contrast(1.1) saturate(1.15) sepia(.12)', teal: 'contrast(1.14) saturate(1.2) hue-rotate(-5deg)', punchy: 'contrast(1.18) saturate(1.3)',
  faded: 'contrast(.93) saturate(1.02) brightness(1.05)', mono: 'grayscale(1) contrast(1.25)', golden: 'contrast(1.14) saturate(1.1) sepia(.2)', raw: 'none' };
function coverV(x, v, w, h, fx, fy) { const vw = v.videoWidth, vh = v.videoHeight; if (!vw) return; const r = Math.max(w / vw, h / vh), sw = w / r, sh = h / r; x.drawImage(v, (vw - sw) * fx, (vh - sh) * fy, sw, sh, 0, 0, w, h) }
function wrapLines(x, text, maxW) { const out = []; let line = ''; for (const w of text.split(/\s+/)) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > maxW && line) { out.push(line); line = w } else line = t } if (line) out.push(line); return out }
/* a quote across the lower part of a slide: the words as said, in quotation marks */
function quoteBox(x, text, bottom = SAFE_B - 20) {
  const q = `“${text}”`; let size = 50, lines;
  do { x.font = `italic 400 ${size}px Lora, Georgia, serif`; lines = wrapLines(x, q, SW * .84); size -= 3 } while (lines.length > 4 && size > 26);
  const lh = size * 1.32, top = bottom - lines.length * lh;
  const g = x.createLinearGradient(0, top - 140, 0, SH); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.35, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,.75)'); x.fillStyle = g; x.fillRect(0, top - 140, SW, SH - top + 140);
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 12;
  lines.forEach((l, i) => x.fillText(l, SW / 2, top + (i + .8) * lh)); x.shadowBlur = 0; return top;
}
function topShade(x, h = SH * .36) { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(0,0,0,.5)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, SW, h) }
Object.assign(L, {
  /* the clip itself, playing; the picked frame is its poster until the video is ready */
  live(s) {
    const n = s.photos[0], c = mk(Math.round(SW * K), Math.round(SH * K)); c.classList.add('live');
    const [fx, fy] = aim(n, c.width, c.height);
    c._live = { clip: s.clip, t0: s.t0, t1: s.t1, sound: !!s.sound, fx, fy, fil: LIVEFX[s.edit] || 'none' };
    const x = c.getContext('2d'); x.filter = c._live.fil; coverF(x, IMG[n - 1], 0, 0, c.width, c.height, fx, fy); x.filter = 'none';
    const o = mkL(SW, SH), ox = o.getContext('2d');
    if (s.word) { topShade(ox); titleTop(ox, s.word.toUpperCase(), 140) }
    if (s.caption) quoteBox(ox, s.caption);
    if (s.label) { ox.font = '600 22px Inter'; ox.fillStyle = 'rgba(255,255,255,.85)'; ox.textAlign = 'left'; ox.shadowColor = 'rgba(0,0,0,.6)'; ox.shadowBlur = 8; ox.fillText(s.label, 32, s.word ? SAFE_T + 150 : SAFE_T + 20); ox.shadowBlur = 0 }
    return { cv: [c, o], live: true };
  },
  /* the end card: a strip of the frames used, the title, and whose footage it is */
  end(s, story) {
    const c = mkL(SW, SH), x = c.getContext('2d'); x.fillStyle = '#0d0c0b'; x.fillRect(0, 0, SW, SH);
    const used = [...new Set(story.slides.flatMap(z => z.photos || []))].slice(0, 5), fw = 228, fh = 150, X = (SW - fw) / 2, top = 80;
    x.fillStyle = '#1d1814'; x.fillRect(X - 40, top, fw + 80, used.length * (fh + 20) + 40); x.fillStyle = '#e8dcc8';
    for (let y = top + 10; y < top + used.length * (fh + 20) + 30; y += 30) { x.fillRect(X - 30, y, 16, 14); x.fillRect(X + fw + 14, y, 16, 14) }
    used.forEach((n, i) => x.drawImage(shot(n, fw, fh, 'faded'), X, top + 20 + i * (fh + 20), fw, fh));
    x.fillStyle = '#f3ead9'; x.textAlign = 'center'; fit(x, story.title.toUpperCase(), SW * .88, 90); x.fillText(story.title.toUpperCase(), SW / 2, SAFE_B - 80);
    x.font = '600 54px Caveat'; x.fillStyle = '#ee7aa8'; x.fillText('that’s a wrap', SW / 2, SAFE_B - 30);
    if (story.credit) { x.font = '500 17px Inter'; x.fillStyle = '#8f8578'; x.fillText(story.credit, SW / 2, SAFE_B - 2) }
    return { cv: [c] };
  }
});
LIMIT.live = 1;

/* ---- the plan: picks -> slides ---- */
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/* P: the picks in filmed order, [{n, ci, t, s, q: {text, a, b, t0, t1} or null, day: '30 May', dayKey}]
   o: {title, clips: number of videos, frames: number of frames, credit, remix} */
function plan(P, o = {}) {
  const R = o.remix ? Math.random : (() => { let k = 7; return () => (k = (k * 16807) % 2147483647) / 2147483647 })();
  const one = a => a[Math.floor(R() * a.length)], sl = [], days = [...new Set(P.map(p => p.dayKey))];
  const range = days.length > 1 ? `${P[0].day} – ${P[P.length - 1].day}` : P[0] ? P[0].day : '';
  const title = (o.title || range || 'The day').slice(0, 30);
  const byS = [...P].sort((a, b) => b.s - a.s), coverP = (o.remix ? one(byS.slice(0, 4)) : byS.find(p => !p.q)) || byS[0];
  sl.push({ layout: 'cover', photos: [coverP.n], edit: 'auto', word: (o.title || (days.length > 1 ? range : P[0].day) || '').slice(0, 16),
    caption: [`${o.clips} videos`, range + (o.year ? ' ' + o.year : ''), `${P.length} moments`].join(' / '), note: 'The cover: the best-looking frame.' });
  const groups = []; P.forEach(p => { if (p === coverP && P.length > 6) return; const g = groups[groups.length - 1]; if (g && g[0].ci === p.ci) g.push(p); else groups.push([p]) });
  let lastDay = null, lives = 0;
  const dayWord = p => { if (days.length < 2 || p.dayKey === lastDay) return ''; lastDay = p.dayKey; return p.day };
  for (const G of groups) {
    const used = new Set(), qs = [], seen = new Set();
    for (const p of [...G].sort((a, b) => b.s - a.s)) if (p.q && !seen.has(p.q.text) && qs.length < 2) { seen.add(p.q.text); qs.push(p) }
    qs.sort((a, b) => a.t - b.t);
    // what was said: the clip plays its own sound under the quote (the sentence, or the 8 s around the quoted words)
    for (const p of qs) {
      // the slide lasts as long as the words (plus the ~0.4 s a video takes to start), so the sentence is never cut off
      let t0 = p.q.a, t1 = p.q.b; if (t1 - t0 > 11.5) { t0 = Math.max(p.q.a, p.q.t0 - .6); t1 = Math.min(p.q.b, Math.max(p.q.t1 + .6, t0 + 2)) }
      sl.push({ layout: 'live', photos: [p.n], clip: p.ci, t0, t1, sound: true, edit: 'auto', word: dayWord(p), caption: p.q.text, dur: Math.round(Math.max(3.5, t1 - t0 + 1) * 1000),
        note: `Plays ${fmtT(t0)}–${fmtT(t1)} of the video with its sound; the caption is what was said.` });
      used.add(p); lives++;
    }
    const rest = G.filter(p => !used.has(p));
    if (rest.length >= 3) {
      const best = [...rest].sort((a, b) => b.s - a.s)[0], four = [best, ...rest.filter(p => p !== best)].slice(0, 4);
      if (rest.length >= 4 && R() < .4) sl.push({ layout: 'grid4', photos: four.map(p => p.n).sort((a, b) => a - b), edit: 'auto', word: dayWord(rest[0]) || `${fmtT(rest[0].t)}–${fmtT(rest[rest.length - 1].t)}`, caption: `${rest.length} moments from one video`, note: 'Four moments from one video, one grade.' });
      else sl.push({ layout: 'filmstrip', photos: four.map(p => p.n), edit: 'auto', word: dayWord(rest[0]), caption: `at ${fmtT(best.t)}`, note: 'Frames from one video, the best one circled.' });
      if (!qs.length && lives < 1 + groups.indexOf(G) / 2) { const p = best; sl.push(liveLoop(p, '')); lives++ }
    } else if (rest.length === 2) {
      if (!qs.length) { sl.push(liveLoop(rest[0], dayWord(rest[0]))); lives++; sl.push({ layout: 'depth', photos: [rest[1].n], edit: 'auto', word: '', note: 'A second moment from the same video.' }) }
      else sl.push({ layout: 'stack2', photos: rest.map(p => p.n), edit: 'auto', word: dayWord(rest[0]), caption: '', note: 'Two more moments from the same video.' });
    } else if (rest.length === 1) {
      if (!qs.length) { sl.push(liveLoop(rest[0], dayWord(rest[0]))); lives++ }
      else sl.push({ layout: 'depth', photos: [rest[0].n], edit: 'auto', word: dayWord(rest[0]), note: 'Another moment from the same video.' });
    }
  }
  sl.push({ layout: 'mosaic', photos: [coverP.n], word: `${o.frames} FRAMES`, caption: `every frame of ${o.clips} videos, as tiles`, note: 'The cover frame rebuilt from tiles of every frame that was read.' });
  sl.push({ layout: 'end', photos: [], note: 'Closing card: a strip of the frames used.' });
  return { title, credit: o.credit || '', slides: sl };
  function liveLoop(p, word) { const t0 = Math.max(0, p.t - 1.2); return { layout: 'live', photos: [p.n], clip: p.ci, t0, t1: t0 + 2.6, sound: false, edit: 'auto', word, dur: 4000, label: p.day ? `${p.day} · ${fmtT(p.t)}` : '', note: `A 2.6 s loop from ${fmtT(t0)} of the video, playing.` } }
}
/* for Archive Stories: the same plan with live slides as stills (its format: photo numbers, layouts it knows) */
const forArchive = st => ({ title: st.title, slides: st.slides.map(s => s.layout === 'live' ? { layout: 'depth', photos: s.photos, edit: 'auto', word: s.word || '', caption: s.caption || '', note: s.note } : (({ clip, t0, t1, sound, dur, label, ...r }) => r)(s)) });

/* ---- the player (as archive-stories: tap right/left, hold to pause) ---- */
let story = null, idx = 0, t0 = 0, paused = false, PERF = null;
const durOf = i => story.slides[i].dur || DUR;
function videoFor(s) {
  const c = CLIPS[s.clip]; if (!c) return null;
  const v = document.createElement('video'); v.src = c.url || URL.createObjectURL(c.file); v.muted = true; v.playsInline = true; v.preload = 'auto';
  v.style.cssText = 'position:fixed;left:-10px;top:-10px;width:8px;height:8px;opacity:0;pointer-events:none'; document.body.append(v);
  v.addEventListener('loadedmetadata', () => { v.currentTime = s.t0 }, { once: true }); return v;
}
function stopVideos() { document.querySelectorAll('#slides .slide').forEach(el => { if (el._v) { el._v.pause(); el._v.removeAttribute('src'); el._v.load(); el._v.remove(); el._v = null } }) }
function build(st) {
  stopVideos(); story = st; $('#sttl').textContent = '· ' + st.title;
  const box = $('#slides'), bars = $('#bars'); box.innerHTML = ''; bars.innerHTML = '';
  st.slides.forEach(s => {
    if (s.edit === 'auto' && s.photos && s.photos.length) { const [e, why] = groupEdit(s.photos); s.edit = e; s.why = why; s.matched = true }
    const el = document.createElement('div'); el.className = 'slide'; let r;
    try { r = L[s.layout](s, st) } catch (e) { console.warn(s.layout, e); r = L.end(s, st) }
    r.cv.forEach((cv, i) => { if (r.kb) cv.classList.add('kb'); if (r.wipe && i === 1) cv.classList.add('aft'); el.append(cv) });
    if (r.wipe) { const t = document.createElement('div'); t.className = 'tag'; t.textContent = 'Edit: ' + s.edit; el.append(t) }
    if (r.live) { el._live = el.querySelector('canvas.live'); el._v = videoFor(s) }
    box.append(el); const b = document.createElement('i'); b.append(document.createElement('b')); bars.append(b);
  });
  go(0);
}
function go(i) {
  if (!story) return; idx = (i + story.slides.length) % story.slides.length;
  document.querySelectorAll('#slides .slide').forEach((e, k) => {
    e.classList.toggle('on', k === idx);
    if (k === idx) e.querySelectorAll('canvas').forEach(c => { c.style.animation = 'none'; c.offsetWidth; c.style.animation = '' });
    if (e._v && !PERF) { if (k === idx) { e._v.currentTime = e._live._live.t0; e._v.play().catch(() => {}) } else e._v.pause() }
  });
  document.querySelectorAll('.bars b').forEach((b, k) => b.style.width = k < idx ? '100%' : '0'); t0 = performance.now();
  const s = story.slides[idx], n = $('#nt');
  if (n) n.textContent = `Slide ${idx + 1} of ${story.slides.length} · ${s.layout}${s.sound ? ' with sound' : ''}${s.note ? ' · ' + s.note : ''}${s.why ? ` Edit: ${s.edit} (${s.why}).` : ''}`;
}
/* draw the clip into a live slide's canvas; loop it (or hold the last frame of a quoted sentence) */
function liveFrame(el, loop = true) {
  const v = el._v, c = el._live; if (!v || !c) return; const L0 = c._live;
  if (v.currentTime >= L0.t1 - .03) { if (loop) { v.currentTime = L0.t0; if (v.paused) v.play().catch(() => {}) } else v.pause() }
  if (v.readyState >= 2) { const x = c.getContext('2d'); x.filter = L0.fil; coverV(x, v, c.width, c.height, L0.fx, L0.fy); x.filter = 'none' }
}
function tick(now) {
  if (story && !PERF) {
    const el = document.querySelectorAll('#slides .slide')[idx];
    if (el && el._v) liveFrame(el, true);
    if (!paused) { const p = (now - t0) / durOf(idx), b = document.querySelectorAll('.bars b')[idx]; if (b) b.style.width = Math.min(100, p * 100) + '%'; if (p >= 1) go(idx + 1) } else t0 += 16;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
let ht, held = false; const tap = d => () => { if (held) { held = false; return } if (!PERF) go(idx + d) };
function wire() {
  $('#tl').addEventListener('click', tap(-1)); $('#tr').addEventListener('click', tap(1));
  const ph = $('#phone'); ph.addEventListener('pointerdown', () => { held = false; ht = setTimeout(() => { paused = true; held = true }, 250) });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(e => ph.addEventListener(e, () => { clearTimeout(ht); paused = false }));
  document.addEventListener('keydown', e => { if (e.target.closest && e.target.closest('input,textarea')) return; if (e.key === 'ArrowRight') go(idx + 1); if (e.key === 'ArrowLeft') go(idx - 1) });
}

/* ---- watch with sound, and save the video: the story drawn frame by frame in real time with its sound ---- */
const ease = (t, io) => { t = Math.min(1, Math.max(0, t)); return io ? t * t * (3 - 2 * t) : 1 - (1 - t) * (1 - t) };
function frameOf(el, t, x, W, H) {
  const z = 1.07 - .07 * ease(t / 6000);
  el.querySelectorAll('canvas').forEach(v => {
    x.save(); if (v.classList.contains('kb')) { x.translate(W / 2, H / 2); x.scale(z, z); x.translate(-W / 2, -H / 2) }
    if (v.classList.contains('pan')) { const w = Math.round(v.height * W / H); x.drawImage(v, ease(t / 5600, 1) * (v.width - w), 0, w, v.height, 0, 0, W, H) }
    else if (v.classList.contains('aft')) { const q = ease((t - 900) / 2600, 1); if (q > 0) x.drawImage(v, 0, 0, v.width * q, v.height, 0, 0, W * q, H) }
    else x.drawImage(v, 0, 0, W, H); x.restore();
  });
}
let AC = null;
/* o: {canvas, record, clipSound, music: AudioBuffer|null, onp(t, total)} -> a File when recording */
async function perform(o) {
  const W = 1080, H = 1920, c = o.canvas, x = c.getContext('2d'), els = [...document.querySelectorAll('#slides .slide')], n = els.length, FADE = 450;
  const durs = els.map((_, i) => durOf(i)), starts = durs.map((_, i) => durs.slice(0, i).reduce((a, b) => a + b, 0)), total = starts[n - 1] + durs[n - 1];
  AC = AC || new AudioContext(); await AC.resume();
  const ac = AC, dest = ac.createMediaStreamDestination(), out = ac.createGain(); out.connect(dest); out.connect(ac.destination);
  const lives = els.map((el, i) => el._v ? { el, v: el._v, s: story.slides[i], i } : null).filter(Boolean);
  for (const L0 of lives) { const v = L0.v; if (!v._g) { v._src = ac.createMediaElementSource(v); v._g = ac.createGain(); v._src.connect(v._g) } try { v._g.disconnect() } catch (_) {} v._g.connect(out); v._g.gain.value = 0; v.muted = false; v.pause(); v.currentTime = L0.s.t0 }
  await Promise.all(lives.map(L0 => L0.v.readyState >= 2 && !L0.v.seeking ? 0 : new Promise(r => { const t = setTimeout(r, 3000); L0.v.addEventListener('seeked', () => { clearTimeout(t); r() }, { once: true }) })));
  const T0 = ac.currentTime + .25;
  let src = null, mg = null;
  if (o.music) { src = ac.createBufferSource(); src.buffer = o.music; mg = ac.createGain(); src.connect(mg); mg.connect(out); mg.gain.value = 0; src.start(T0) }
  // the mix, slide by slide: the music sits low under a clip's own sound (lower still under speech) and fades out at the end
  story.slides.forEach((s, i) => {
    const at = T0 + starts[i] / 1000, live = s.layout === 'live', cs = live && o.clipSound;
    if (mg) mg.gain.setTargetAtTime(cs ? (s.sound ? .16 : .35) : .8, at - .15, .12);
    const L0 = lives.find(l => l.i === i); if (L0) { L0.v._g.gain.setValueAtTime(0, ac.currentTime); L0.v._g.gain.setTargetAtTime(cs ? (s.sound ? 1 : .55) : 0, at, .03); L0.v._g.gain.setTargetAtTime(0, at + durs[i] / 1000 - .2, .08) }
  });
  if (mg) { mg.gain.setTargetAtTime(0, T0 + total / 1000 - 1.6, .5) }
  let rec = null, parts = [], stream = null, stopped = null, type = '';
  if (o.record) {
    type = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    if (!type) throw new Error('no recorder');
    stream = c.captureStream(30); dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
    rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6, audioBitsPerSecond: 160e3 }); rec.ondataavailable = e => { if (e.data.size) parts.push(e.data) };
    stopped = new Promise(ok => rec.onstop = ok);
  }
  PERF = { stop: false }; const me = PERF;
  let cur = -1;
  const draw = t => {
    const i = Math.max(0, Math.min(n - 1, starts.findLastIndex(s0 => s0 <= t))), lt = t - starts[i];
    if (i !== cur) { const prev = els[cur]; cur = i; const el = els[i]; if (el._v) el._v.play().catch(() => {}); if (prev && prev._v) setTimeout(() => prev._v.pause(), FADE); if (o.onslide) o.onslide(i) }
    x.globalAlpha = 1; x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    if (i > 0 && lt < FADE) { liveFrame(els[i - 1], !story.slides[i - 1].sound); x.globalAlpha = 1 - lt / FADE; frameOf(els[i - 1], durs[i - 1], x, W, H); x.globalAlpha = lt / FADE }
    liveFrame(els[i], !story.slides[i].sound); frameOf(els[i], lt, x, W, H); x.globalAlpha = 1;
  };
  draw(0); if (rec) rec.start(1000);
  try {
    await new Promise(ok => { const step = () => { if (me.stop) { ok(); return } const t = (ac.currentTime - T0) * 1000; if (t >= total) { ok(); return } draw(Math.max(0, t)); if (o.onp) o.onp(Math.max(0, t), total); requestAnimationFrame(step) }; requestAnimationFrame(step) });
  } finally {
    if (src) { try { src.stop() } catch (_) {} src.disconnect() }
    for (const L0 of lives) { L0.v.pause(); L0.v._g.gain.cancelScheduledValues(0); L0.v._g.gain.value = 0 }
    out.disconnect(); PERF = null; go(idx);
  }
  if (!rec) return null;
  draw(total - 1); rec.stop(); await stopped; stream.getTracks().forEach(k => k.stop());
  const mp4 = type.startsWith('video/mp4'), name = (story.title || 'story').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'story';
  return new File([new Blob(parts, { type: mp4 ? 'video/mp4' : 'video/webm' })], `${name}.${mp4 ? 'mp4' : 'webm'}`, { type: mp4 ? 'video/mp4' : 'video/webm' });
}
const stopPerform = () => { if (PERF) PERF.stop = true };

function tileOf(im) { const c = mk(24, 24), x = c.getContext('2d', { willReadFrequently: true }); coverF(x, im, 0, 0, 24, 24); const d = x.getImageData(0, 0, 24, 24).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2] } const k = d.length / 4; return { c, avg: [r / k, g / k, b / k] } }
/* what the story is made from: the picks at full size (photo n = IMG[n-1]), the clips, and every frame for the mosaic */
function set(o) { IMG = o.img; CLIPS = o.clips; META = o.meta || []; FOCUS = {}; TILE = (o.tiles || IMG).map(tileOf) }

window.Story = { set, plan, build, go, perform, stop: stopPerform, wire, forArchive, stats: n => stats(n), current: () => story, index: () => idx, durOf: i => durOf(i), L, LIMIT, groupEdit };
})();
