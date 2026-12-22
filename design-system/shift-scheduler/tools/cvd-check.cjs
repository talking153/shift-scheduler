// Color check for MASTER.md section 2: WCAG contrast + CIEDE2000 distance between semantic colors under
// normal vision and simulated protanopia/deuteranopia (Machado et al. 2009, severity 1.0). Run: node tools/cvd-check.cjs
const M={none:[1,0,0,0,1,0,0,0,1],
 protan:[0.152286,1.052583,-0.204868,0.114503,0.786281,0.099216,-0.003882,-0.048116,1.051998],
 deutan:[0.367322,0.860646,-0.227968,0.280085,0.672501,0.047413,-0.011820,0.042940,0.968881]};
const lin=v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4, gam=v=>v<=0.0031308?12.92*v:1.055*v**(1/2.4)-0.055;
const hex2=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
function sim(h,t){const c=hex2(h).map(lin),m=M[t];return [0,1,2].map(i=>Math.min(1,Math.max(0,m[3*i]*c[0]+m[3*i+1]*c[1]+m[3*i+2]*c[2])));}
function lab(l){const [r,g,b]=l;let X=(0.4124*r+0.3576*g+0.1805*b)/0.95047,Y=0.2126*r+0.7152*g+0.0722*b,Z=(0.0193*r+0.1192*g+0.9505*b)/1.08883;
 const f=t=>t>216/24389?Math.cbrt(t):(24389/27*t+16)/116;X=f(X);Y=f(Y);Z=f(Z);return [116*Y-16,500*(X-Y),200*(Y-Z)];}
function de2000([L1,a1,b1],[L2,a2,b2]){const r=Math.PI/180,C1=Math.hypot(a1,b1),C2=Math.hypot(a2,b2),Cb=(C1+C2)/2,G=0.5*(1-Math.sqrt(Cb**7/(Cb**7+25**7)));
 const a1p=a1*(1+G),a2p=a2*(1+G),C1p=Math.hypot(a1p,b1),C2p=Math.hypot(a2p,b2),h=(a,b)=>{let x=Math.atan2(b,a)/r;return x<0?x+360:x},h1=h(a1p,b1),h2=h(a2p,b2);
 const dL=L2-L1,dC=C2p-C1p;let dh=h2-h1;if(C1p*C2p===0)dh=0;else if(dh>180)dh-=360;else if(dh<-180)dh+=360;const dH=2*Math.sqrt(C1p*C2p)*Math.sin(dh*r/2);
 const Lb=(L1+L2)/2,Cbp=(C1p+C2p)/2;let hb=h1+h2;if(C1p*C2p!==0){hb=Math.abs(h1-h2)>180?(h1+h2+360)/2:(h1+h2)/2;if(hb>=360)hb-=360}
 const T=1-0.17*Math.cos((hb-30)*r)+0.24*Math.cos(2*hb*r)+0.32*Math.cos((3*hb+6)*r)-0.2*Math.cos((4*hb-63)*r);
 const SL=1+0.015*(Lb-50)**2/Math.sqrt(20+(Lb-50)**2),SC=1+0.045*Cbp,SH=1+0.015*Cbp*T,RT=-2*Math.sqrt(Cbp**7/(Cbp**7+25**7))*Math.sin(60*Math.exp(-(((hb-275)/25)**2))*r);
 return Math.sqrt((dL/SL)**2+(dC/SC)**2+(dH/SH)**2+RT*(dC/SC)*(dH/SH));}
const hue=h=>{const [r,g,b]=hex2(h),mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn;if(!d)return 0;let x=mx===r?((g-b)/d)%6:mx===g?(b-r)/d+2:(r-g)/d+4;x*=60;return Math.round(x<0?x+360:x)};
const L=h=>{const c=hex2(h).map(lin);return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]};const CR=(a,b)=>((Math.max(L(a),L(b))+0.05)/(Math.min(L(a),L(b))+0.05)).toFixed(2);
const sets={light:{bg:'#DAD9D3',c:{ink:'#161917',danger:'#A11249',warning:'#7A4E00',success:'#0B6156',barista:'#87470F',waiter:'#1B5C9E',cook:'#56620B',dish:'#1F6266'}},
 dark:{bg:'#1A1B19',c:{ink:'#F3F1EA',danger:'#F58AB0',warning:'#E4B758',success:'#56C4BC',barista:'#E7A96F',waiter:'#93BFF2',cook:'#C2CD66',dish:'#72CBCE'}}};
const MIN_DANGER=9.5; let fail=false;
for(const [mode,{bg,c}] of Object.entries(sets)){console.log(`== ${mode}`);for(const [n,h] of Object.entries(c))console.log(`${n} ${h} hue ${hue(h)} contrast on bg ${CR(h,bg)}`);
 const k=Object.keys(c);for(let i=0;i<k.length;i++)for(let j=i+1;j<k.length;j++){const v=['none','protan','deutan'].map(t=>de2000(lab(sim(c[k[i]],t)),lab(sim(c[k[j]],t))));
  const bad=(k[i]==='danger'||k[j]==='danger')&&Math.min(...v)<MIN_DANGER; if(bad)fail=true;
  console.log(`${k[i]}-${k[j]}: normal ${v[0].toFixed(1)} protan ${v[1].toFixed(1)} deutan ${v[2].toFixed(1)}${bad?'  << danger too close':''}`)}}
if(fail){console.error(`FAIL: a danger pair is below dE2000 ${MIN_DANGER} in some view`);process.exit(1)}
