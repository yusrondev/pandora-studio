/* ===================================================================
   CITY KIT RUNTIME (Studio + game hasil build)
   Aset City Kit (glTF) hanya membawa material PBR standar. Modul ini memasang
   kembali perilaku asli artifact Costa Vista pada material bertanda userData.cv:
   - shader detail: kotoran & butiran dinding, detail aspal, cat marka aus,
     tekstur kayu/beton/logam pada properti, rumput taman
   - goyangan angin: palem, pohon rindang, rumput 3D, bunga
   - nyala malam (mengikuti arah matahari Pandora): jendela, papan nama,
     kepala lampu jalan + genangan cahaya, halo lampu lalu lintas
   - air terjun air mancur & riak kolam mengalir
   - uap/asap dari penanda cv_steam (cerobong, manhole, ventilasi atap, air mancur)
   Kode generator tekstur & shader detail disalin dari costa-vista-source.js
   (blok bertanda SALINAN ARTIFACT).
   =================================================================== */
(function () {
    'use strict';
    if (typeof THREE === 'undefined') return;

    /* ---- SALINAN ARTIFACT: generator tekstur detail ---- */
const maxAniso=8;const mkCanvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
const TAU=Math.PI*2;
function rng(seed){let s=seed>>>0;return function(){s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296}}
function hash(x,y){let h=Math.imul(x|0,374761393)+Math.imul(y|0,668265263);h=Math.imul(h^(h>>>13),1274126177);return((h^(h>>>16))>>>0)/4294967296}
function noiseField(W,H,gx,gy,seed){const q=rng(seed),gv=new Float32Array(gx*gy);for(let i=0;i<gv.length;i++)gv[i]=q()*2-1;
  const out=new Float32Array(W*H),sx=gx/W,sy=gy/H;
  for(let y=0;y<H;y++){const fy=y*sy,yi=Math.floor(fy),v=fy-yi,sv=v*v*(3-2*v),y0=(yi%gy)*gx,y1=((yi+1)%gy)*gx;
    for(let x=0;x<W;x++){const fx=x*sx,xi=Math.floor(fx),u=fx-xi,su=u*u*(3-2*u),x0=xi%gx,x1=(xi+1)%gx;
      const a=gv[y0+x0],b=gv[y0+x1],c=gv[y1+x0],d=gv[y1+x1];out[y*W+x]=(a+(b-a)*su)*(1-sv)+(c+(d-c)*su)*sv}}
  return out}
// Gradien kanvas di-dither dengan pola papan catur yang menumpuk saat ribuan bercak digambar -> terlihat seperti kain.
function grain(g,w,h,amp,speck){const im=g.getImageData(0,0,w,h),d=im.data;for(let i=0;i<d.length;i+=4){let v=(Math.random()-.5)*amp;const q=Math.random();if(q<speck)v+=40+Math.random()*35;else if(q>1-speck*.7)v-=30;d[i]+=v;d[i+1]+=v;d[i+2]+=v}g.putImageData(im,0,0)}
function makeAsphaltDetail(){
  const S=512,c=mkCanvas(S,S),g=c.getContext('2d'),r=rng(77);
  g.fillStyle='#808080';g.fillRect(0,0,S,S);
  const wrap2=(x,y,m,fn)=>{for(const dx of[-S,0,S])for(const dy of[-S,0,S]){const xx=x+dx,yy=y+dy;if(xx<-m||xx>S+m||yy<-m||yy>S+m)continue;fn(xx,yy)}};
  const mott=(x,y,rx,ry,rgb,a)=>wrap2(x,y,Math.max(rx,ry),(xx,yy)=>{g.save();g.translate(xx,yy);g.scale(1,ry/rx);const gr=g.createRadialGradient(0,0,0,0,0,rx);gr.addColorStop(0,'rgba('+rgb+','+a+')');gr.addColorStop(1,'rgba('+rgb+',0)');g.fillStyle=gr;g.fillRect(-rx,-rx,rx*2,rx*2);g.restore()});
  // kerapatan butiran berubah-ubah: ada area halus (aspal tar) dan area kasar (agregat menonjol)
  const G=7,grid=[];for(let i=0;i<G*G;i++)grid.push(r());
  const dens=(x,y)=>{const fx=x/S*G,fy=y/S*G,xi=Math.floor(fx),yi=Math.floor(fy),u=fx-xi,v=fy-yi,sm=t=>t*t*(3-2*t),a=sm(u),b=sm(v);
    const q=(i,j)=>grid[((j%G+G)%G)*G+((i%G+G)%G)];return q(xi,yi)*(1-a)*(1-b)+q(xi+1,yi)*a*(1-b)+q(xi,yi+1)*(1-a)*b+q(xi+1,yi+1)*a*b};
  const accept=(x,y,k)=>r()<Math.pow(dens(x,y),k);
  const dot=(x,y,rx,ry,v,a)=>wrap2(x,y,rx+ry+4,(xx,yy)=>{g.save();g.translate(xx,yy);g.scale(1,ry/rx);const gr=g.createRadialGradient(0,0,0,0,0,rx);gr.addColorStop(0,'rgba('+v+','+v+','+v+','+a+')');gr.addColorStop(.7,'rgba('+v+','+v+','+v+','+a*.8+')');gr.addColorStop(1,'rgba('+v+','+v+','+v+',0)');g.fillStyle=gr;g.fillRect(-rx,-rx,rx*2,rx*2);g.restore()});
  // keping agregat bersudut dengan tepi tegas + sisi gelap (kesan berelief)
  const chip=(x,y,rad,v,a)=>{const n=5+(r()*3|0),ang0=r()*TAU,el=.7+r()*.6,pts=[];for(let k=0;k<n;k++){const an=ang0+k/n*TAU,rr=rad*(.65+r()*.5);pts.push([Math.cos(an)*rr,Math.sin(an)*rr*el])}
    wrap2(x,y,rad*2,(xx,yy)=>{for(const[o,vv,aa]of[[1.1,25,.45],[0,v,a]]){g.fillStyle='rgba('+vv+','+vv+','+vv+','+aa+')';g.beginPath();pts.forEach((q,i)=>i?g.lineTo(xx+q[0]+o,yy+q[1]+o):g.moveTo(xx+q[0]+o,yy+q[1]+o));g.closePath();g.fill()}})};
  // bercak lebar (variasi tone) lebih kuat supaya permukaan tidak seragam
  {const f1=noiseField(S,S,8,8,61),f2=noiseField(S,S,16,16,62),im0=g.getImageData(0,0,S,S),d0=im0.data;
   for(let i=0;i<S*S;i++){const k=(f1[i]*.6+f2[i]*.4)*8,o=i*4;d0[o]+=k;d0[o+1]+=k;d0[o+2]+=k}
   g.putImageData(im0,0,0)}
  // butiran halus (kontras rendah, hanya di area kasar)
  for(let n=0;n<9000;n++){const x=r()*S,y=r()*S;if(!accept(x,y,1.4))continue;const v=(128+(r()-.5)*70)|0;dot(x,y,.9+r()*1.2,1+r()*1.5,v,.3+r()*.3)}
  // keping agregat menengah
  for(let n=0;n<3400;n++){const x=r()*S,y=r()*S;if(!accept(x,y,1.5))continue;chip(x,y,1.6+r()*2.2,(128+(r()-.5)*170)|0,.85)}
  // beberapa batu besar jarang
  for(let n=0;n<110;n++){const x=r()*S,y=r()*S;chip(x,y,3+r()*3.2,(128+(r()-.5)*120)|0,.85)}
  // bintik putih terang
  for(let i=0;i<60;i++){const x=r()*S,y=r()*S;chip(x,y,1.6+r()*1.8,225+r()*30|0,.9)}
  // lubang kecil gelap
  for(let i=0;i<80;i++)dot(r()*S,r()*S,1.2+r()*1.6,1.4+r()*2.2,10+r()*30|0,.7);
  grain(g,S,S,5,0);
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=maxAniso;return t
}
function makeGrit(){
  const S=512,r=rng(4242),c=mkCanvas(S,S),g=c.getContext('2d'),im=g.createImageData(S,S),d=im.data;
  const n1=new Float32Array(S*S),n2=new Float32Array(S*S);
  for(let i=0;i<S*S;i++)n1[i]=r();
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){let t=0;for(let j=0;j<2;j++)for(let i=0;i<2;i++)t+=n1[((y+j)%S)*S+(x+i)%S];n2[y*S+x]=t/4}
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){const i=y*S+x;
    let v=(n1[i]-.5)*.9+(n2[i]-.5)*1.1;
    const q=r();
    if(q<.05)v+=.25+r()*.45;          // butir terang
    else if(q<.085)v-=.25+r()*.35;    // lubang/butir gelap
    v=Math.max(-.95,Math.min(.95,v));
    const o=i*4,b=128+v*127;
    d[o]=Math.min(255,b*1.04);d[o+1]=b;d[o+2]=b*.93;d[o+3]=255}
  g.putImageData(im,0,0);
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.NearestFilter;t.anisotropy=maxAniso;return t
}



    let asphaltDetail = null, gritTex = null;
    function ensureTextures() {
        if (!asphaltDetail) { asphaltDetail = makeAsphaltDetail(); gritTex = makeGrit(); }
    }

    /* ---- SALINAN ARTIFACT: shader detail (vColor diganti diffuseColor, aman tanpa warna vertex) ---- */
function patchDetail(mat,opt={}){const paint=!!opt.paint,walls=!!opt.walls,prop=!!opt.prop;
 mat.onBeforeCompile=sh=>{
  sh.uniforms.detailMap={value:asphaltDetail};sh.uniforms.gritMap={value:gritTex};
  sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vWP;').replace('#include <begin_vertex>','#include <begin_vertex>\nvec4 wp4=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\nwp4=instanceMatrix*wp4;\n#endif\nvWP=(modelMatrix*wp4).xyz;');
  let add='uniform sampler2D detailMap;uniform sampler2D gritMap;varying vec3 vWP;';
  let code;
  if(prop){code='float dirt=smoothstep(.9,0.,vWP.y);diffuseColor.rgb*=1.0-.32*dirt;vec3 g1=texture2D(gritMap,vWP.xz*3.1+vec2(vWP.y*2.)).rgb;diffuseColor.rgb*=1.0+(g1-vec3(.5))*.28;';}
  else if(walls){code='float wm=texture2D(roughnessMap,vUv).g;vec2 wuv=vec2(vWP.x+vWP.z,vWP.y);float dirt=smoothstep(6.0,0.0,vWP.y);diffuseColor.rgb*=mix(1.0,1.0-0.34*dirt,wm);vec3 g1=texture2D(gritMap,wuv*2.3).rgb,g2=texture2D(gritMap,wuv*0.61+vec2(.3,.7)).rgb;diffuseColor.rgb*=mix(vec3(1.0),clamp(1.0+(g1-vec3(.5))*.42+(g2-vec3(.5))*.3,vec3(.5),vec3(1.5)),wm);float st=texture2D(gritMap,vec2(wuv.x*.9,wuv.y*.03)).g;diffuseColor.rgb*=1.0-wm*.13*smoothstep(.55,.9,st)*smoothstep(0.,14.,vWP.y+4.);';}
  else code='vec2 mp=vWP.xz;float d1=texture2D(detailMap,mp/2.6).r;float d2=texture2D(detailMap,mat2(.8,.6,-.6,.8)*mp/1.55+vec2(.37,.11)).r;float d3=texture2D(detailMap,mat2(.6,-.8,.8,.6)*mp/.72+vec2(.71,.23)).r;float hh=(d1-.5)+(d2-.5)*.55+(d3-.5)*.2;'+
   (paint?'diffuseColor.rgb*=clamp(1.0+hh*.55,.55,1.5);vec3 gp=texture2D(gritMap,mp/.9).rgb,gq=texture2D(gritMap,mat2(.8,.6,-.6,.8)*mp/.31).rgb;float wear=(gp.g+gq.g)*.5+(d1-.5)*.6;diffuseColor.a*=smoothstep(.12,.38,wear+.12);diffuseColor.rgb*=.82+gp.g*.3;'
   :'diffuseColor.rgb*=clamp(1.0+hh*1.2,.3,2.1);vec3 gA=texture2D(gritMap,mp/.95).rgb;vec3 gB=texture2D(gritMap,mat2(.8,.6,-.6,.8)*mp/1.43+vec2(.29,.53)).rgb;diffuseColor.rgb*=clamp(vec3(1.0)+((gA+gB)-vec3(1.0))*1.05,vec3(.35),vec3(2.0));');
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+add).replace('#include <map_fragment>','#include <map_fragment>\n'+code)}}
function patchSurface(mat,metal){
 mat.onBeforeCompile=sh=>{
  sh.uniforms.detailMap={value:asphaltDetail};sh.uniforms.gritMap={value:gritTex};
  sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vWP;varying vec3 vLP;').replace('#include <begin_vertex>','#include <begin_vertex>\nvLP=position;vec4 wp4=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\nwp4=instanceMatrix*wp4;\n#endif\nvWP=(modelMatrix*wp4).xyz;');
  const pars='varying vec3 vWP;varying vec3 vLP;float gH=0.;float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}float fb(vec2 p){return vn(p)*.5+vn(p*2.03+7.1)*.25+vn(p*4.1+3.3)*.125+vn(p*8.3+1.7)*.0625;}';
  const M=metal?'1.':'0.';
  const code='\n{vec3 vc=diffuseColor.rgb;float mx=max(vc.r,max(vc.g,vc.b)),mn=min(vc.r,min(vc.g,vc.b)),sat=(mx-mn)/(mx+.001),lum=dot(vc,vec3(.3,.55,.15));'+
   'float wood=step(.2,sat)*step(sat,.66)*step(vc.b+.015,vc.g)*step(vc.g,vc.r)*step(.33,(vc.g-vc.b)/(vc.r-vc.b+.001));'+
   'float conc=(1.-wood)*step(.035,sat)*step(sat,.17)*step(vc.b,vc.r+.005)*step(.45,lum)*(1.-'+M+');float met=(1.-wood)*(1.-conc)*step(sat,.2);float other=1.-wood-conc-met;'+
   'vec3 ld=cross(dFdx(vLP),dFdy(vLP));ld=normalize(ld+vec3(1e-6));float ax=abs(ld.x)>.7?vLP.z:vLP.x;float cr=vLP.x+vLP.y+vLP.z-ax;'+
   'float gr=fb(vec2(ax*2.4,cr*52.));float ring=.5+.5*sin(cr*95.+gr*7.+ax*.8);float plank=floor((vLP.y+vLP.z*.5)*11.);float pv=h21(vec2(plank,3.1));'+
   'float knot=smoothstep(.93,.99,vn(vec2(ax*1.1+pv*9.,cr*6.)))*.0;'+
   'vec3 wc=diffuseColor.rgb*(.7+.38*gr+.18*ring)*(.92+.14*pv);'+
   'float cg=fb(vWP.xz*3.1+vWP.y*2.3),cp=fb(vWP.xy*18.+vWP.z*11.),pit=smoothstep(.7,.85,vn(vWP.xy*26.+vWP.zz*13.));vec3 cc=diffuseColor.rgb*(.9+.16*cg)*(1.-.12*pit)*(1.-.18*smoothstep(1.2,0.,vWP.y));'+
   'float br=fb(vec2(ax*1.3,cr*120.));float sc=smoothstep(.82,.93,vn(vec2(ax*4.,cr*70.)));float rust=smoothstep(.62,.8,fb(vWP.xz*5.+vWP.y*3.))*smoothstep(1.8,0.,vWP.y);'+
   'vec3 mc=diffuseColor.rgb*(.9+.14*br+.1*sc)*(1.-.12*smoothstep(1.5,0.,vWP.y));mc=mix(mc,vec3(.34,.17,.09),rust*.6);'+
   'float dirt=smoothstep(.9,0.,vWP.y);vec3 oc=diffuseColor.rgb*(1.-.3*dirt)*(.94+.12*fb(vWP.xz*7.));'+
   'diffuseColor.rgb=wc*wood+cc*conc+mc*met+oc*other;'+
   'gH=wood*(gr*.0042+ring*.0012)+conc*(cg*.006+cp*.0012-pit*.0016)+met*(br*.0007+sc*.0008)+other*cp*.0015;}\n';
  const bump='\n{vec3 sX=dFdx(-vViewPosition),sY=dFdy(-vViewPosition);float dBx=dFdx(gH),dBy=dFdy(gH);vec3 R1=cross(sY,normal),R2=cross(normal,sX);float det=dot(sX,R1)*faceDirection;vec3 gr=sign(det)*(dBx*R1+dBy*R2);float fd=1./(1.+length(vViewPosition)*.05);normal=normalize(abs(det)*normal-gr*fd*1.0);}\n';
  const rgh=metal?'\nroughnessFactor*=.8+.5*fb(vWP.xz*13.+vWP.y*9.);':'';
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nuniform sampler2D gritMap;'+pars).replace('#include <color_fragment>','#include <color_fragment>'+code).replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>'+bump).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>'+rgh)}}

    const swayT = { value: 0 };
    // Fase goyangan dari posisi objek (instanced: per instance, biasa: per objek)
    const ORIGIN = '\n#ifdef USE_INSTANCING\nvec4 cvOrg=modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.);\n#else\nvec4 cvOrg=modelMatrix*vec4(0.,0.,0.,1.);\n#endif\n';
    function patchSway(mat, H, mode) {
        mat.onBeforeCompile = sh => {
            sh.uniforms.uTime = swayT;
            sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>' + ORIGIN + 'float ph=cvOrg.x*.7+cvOrg.z*.5;\n' +
                (mode === 'trunk' ? `transformed.x+=sin(uTime*.9+ph)*${(H * .012).toFixed(3)}*pow(clamp(position.y/${H.toFixed(1)},0.,1.2),2.);`
                    : `transformed.x+=sin(uTime*.9+ph)*${(H * .012).toFixed(3)};` + (mode === 'crown' ? 'transformed.y+=sin(uTime*1.9+ph+position.x*.8)*.3*uv.x;transformed.z+=sin(uTime*1.4+ph*1.3+position.x*.6)*.16*uv.x;' : '')));
        };
    }
    function patchLeafSway(mat, amp, flutter) {
        mat.onBeforeCompile = sh => {
            sh.uniforms.uTime = swayT;
            sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>' + ORIGIN + 'float ph=cvOrg.x*.7+cvOrg.z*.5;\nfloat hh=clamp(position.y/9.,0.,1.);hh*=hh;\ntransformed.x+=(sin(uTime*1.1+ph+position.y*.3)*.16+sin(uTime*2.3+ph*1.7)*.05)*hh*' + amp.toFixed(2) + ';\ntransformed.z+=cos(uTime*.9+ph*1.3)*.1*hh*' + amp.toFixed(2) + ';\n' + (flutter ? 'transformed+=vec3(sin(uTime*5.+(position.x+position.z)*6.+ph),cos(uTime*4.3+position.y*5.+ph),sin(uTime*4.7+position.x*7.))*.028*hh;\n' : ''));
        };
    }
    // Rumput & bunga: satu aset berisi banyak rumpun, jadi fase diambil dari posisi dunia per rumpun
    function patchGrassSway(mat, k) {
        mat.onBeforeCompile = sh => {
            sh.uniforms.uTime = swayT;
            sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 cvW=modelMatrix*vec4(position,1.);\n#ifdef USE_INSTANCING\ncvW=modelMatrix*instanceMatrix*vec4(position,1.);\n#endif\nfloat ph=floor(cvW.x*3.)*.45+floor(cvW.z*3.)*.38;float hh=position.y*position.y*' + k.toFixed(1) + ';transformed.x+=(sin(uTime*1.6+ph)*.5+sin(uTime*3.3+ph*2.1)*.25)*hh*.18;transformed.z+=cos(uTime*1.3+ph*1.2)*.35*hh*.18;');
        };
    }
    function patchLawn(m) {
 m.onBeforeCompile=sh=>{sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>','#include <begin_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;');
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vW;float gh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float gn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(gh(i),gh(i+vec2(1,0)),f.x),mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),f.x),f.y);}').replace('#include <map_fragment>','#include <map_fragment>\nfloat mc=gn(vW.xz*.07)*.5+gn(vW.xz*.23)*.3+gn(vW.xz*.9)*.2;diffuseColor.rgb*=vec3(.8+.38*mc,.82+.34*mc,.72+.2*mc);diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.2,1.08,.7),smoothstep(.62,.9,gn(vW.xz*.045+9.))*.55);')};
    }

    const Runtime = {
        mats: new Set(),
        night: [],
        scroll: [],
        lastNight: -1,
        signature: '',
        checkTimer: 0,
        smoke: null,
        smokeUni: null,

        // Dipanggil setiap model GLB selesai dimuat (PandoraImportedObjects.loadModel)
        prepare(root) {
            if (!root) return;
            root.traverse(o => {
                if (o.material) [].concat(o.material).forEach(m => this.patch(m));
            });
        },

        patch(m) {
            if (!m || this.mats.has(m) || !m.userData || !m.userData.cv) return;
            this.mats.add(m);
            const t = m.userData.cv;
            try {
                if (t.shader) ensureTextures();
                if (t.shader === 'walls') patchDetail(m, { walls: true });
                else if (t.shader === 'road') patchDetail(m);
                else if (t.shader === 'paint') patchDetail(m, { paint: true });
                else if (t.shader === 'surface') patchSurface(m, !!t.metal);
                else if (t.shader === 'sway') patchSway(m, t.H || 10, t.mode);
                else if (t.shader === 'leaf') patchLeafSway(m, t.amp || 1, !!t.flutter);
                else if (t.shader === 'grass') patchGrassSway(m, 4);
                else if (t.shader === 'flower') patchGrassSway(m, 5);
                else if (t.shader === 'lawn') patchLawn(m);
                m.needsUpdate = true;
            } catch (err) {
                console.warn('[CityKitRuntime] Shader dilewati:', t, err);
            }
            if (t.night) {
                if (t.night === 'pool' || t.night === 'halo') { m.blending = THREE.AdditiveBlending; m.transparent = true; m.depthWrite = false; }
                if (t.night === 'win' || t.night === 'sign') m.emissive.setHex(0xffffff);
                if (t.night === 'lamphead') m.emissive.setHex(0xffd9a0);
                this.night.push(m);
                this.lastNight = -1;
            }
            if (t.scroll) this.scroll.push(m);
        },

        // 0 = siang, 1 = malam; dari arah matahari Pandora (sama dengan rumus artifact)
        nightFactor() {
            if (typeof window.getSunDirection !== 'function') return 0;
            const y = window.getSunDirection().y, t = Math.min(1, Math.max(0, (y - .1) / (-.08 - .1)));
            return t * t * (3 - 2 * t);
        },

        applyNight(n) {
            this.night.forEach(m => {
                const k = m.userData.cv.night;
                if (k === 'win') m.emissiveIntensity = n * 1.15;
                else if (k === 'sign') m.emissiveIntensity = .15 + n * 1.4;
                else if (k === 'lamphead') { m.color.setHex(n > .3 ? 0xffd9a0 : 0x2a2a2a); m.emissiveIntensity = n * 1.2; }
                else if (k === 'pool') m.opacity = n * .9;
                else if (k === 'halo') m.opacity = .22 + .5 * n;
            });
        },

        /* ---- uap / asap (salinan buildFX + stepSteam artifact) ---- */
        records() {
            return (window.PandoraImportedObjects && PandoraImportedObjects.list()) || [];
        },

        collectEmitters() {
            const out = [], v = new THREE.Vector3();
            this.records().forEach(item => {
                if (!item.root || !item.model) return;
                if (!item._cvMarkers) {
                    item._cvMarkers = [];
                    item.model.traverse(o => { if (o.userData && o.userData.cvSpawn && o.userData.cvSpawn.type === 'steam') item._cvMarkers.push(o); });
                }
                if (!item._cvMarkers.length || !item.root.visible) return;
                item.root.updateMatrixWorld(true);
                const sc = item.scale || 1;
                item._cvMarkers.forEach(o => {
                    const s = o.userData.cvSpawn;
                    o.getWorldPosition(v);
                    out.push({ x: v.x, y: v.y, z: v.z, n: s.n, h: s.h * sc, w: s.w * sc, sp: s.sp * sc, a: s.a, spread: s.spread * sc });
                });
            });
            return out;
        },

        rebuildSmoke(em) {
            if (this.smoke) { scene.remove(this.smoke); this.smoke.geometry.dispose(); this.smoke = null; }
            if (!em.length) return;
            const rr = (a, b) => a + Math.random() * (b - a);
            const T = em.reduce((a, e) => a + e.n, 0), pos = new Float32Array(T * 3), al = new Float32Array(T), sz = new Float32Array(T), rot = new Float32Array(T), sd = new Float32Array(T), ag = [];
            em.forEach(e => {
                for (let k = 0; k < e.n; k++) {
                    ag.push({ e, age: Math.random() * e.h / e.sp, life: e.h / e.sp * rr(.85, 1.15), ox: rr(-1, 1), oz: rr(-1, 1), ph: Math.random() * 6.28 });
                    rot[ag.length - 1] = Math.random() * 6.28;
                    sd[ag.length - 1] = Math.random() * 50;
                }
            });
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            g.setAttribute('al', new THREE.BufferAttribute(al, 1));
            g.setAttribute('sz', new THREE.BufferAttribute(sz, 1));
            g.setAttribute('rot', new THREE.BufferAttribute(rot, 1));
            g.setAttribute('sd', new THREE.BufferAttribute(sd, 1));
            if (!this.smokeUni) this.smokeUni = { l: { value: 1 }, scl: { value: 700 }, wind: { value: new THREE.Vector2(.7, .3) } };
            const mat = new THREE.ShaderMaterial({
                uniforms: this.smokeUni, transparent: true, depthWrite: false,
                vertexShader: 'attribute float al;attribute float sz;attribute float rot;attribute float sd;uniform float scl;varying float vA;varying float vR;varying float vS;void main(){vA=al;vR=rot;vS=sd;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=min(sz*scl/-mv.z,420.);gl_Position=projectionMatrix*mv;}',
                fragmentShader: 'uniform float l;varying float vA;varying float vR;varying float vS;float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}void main(){vec2 q=gl_PointCoord-.5;float c=cos(vR),s=sin(vR);vec2 u=vec2(c*q.x-s*q.y,s*q.x+c*q.y);float d=length(u)*2.;float base=smoothstep(1.,.15,d);float nz=n(u*3.5+vS)*.55+n(u*8.+vS*1.7)*.3+n(u*17.+vS*.6)*.15;float a=base*smoothstep(.12,.85,nz+base*.55)*vA;if(a<.003)discard;vec3 col=mix(vec3(.74,.76,.8),vec3(.97,.97,.98),nz)*l;gl_FragColor=vec4(col,a*.5);}'
            });
            this.smoke = new THREE.Points(g, mat);
            this.smoke.frustumCulled = false;
            this.smoke.renderOrder = 5;
            this.smoke.name = 'CityKitSmoke';
            this.smoke.userData = { ag, noPick: true };
            scene.add(this.smoke);
        },

        stepSmoke(dt, T) {
            const S = this.smoke;
            if (!S) return;
            const rr = (a, b) => a + Math.random() * (b - a);
            const a = S.userData.ag, P = S.geometry.attributes.position, A = S.geometry.attributes.al, Z = S.geometry.attributes.sz;
            const wx = this.smokeUni.wind.value.x, wz = this.smokeUni.wind.value.y;
            for (let i = 0; i < a.length; i++) {
                const p = a[i], e = p.e;
                p.age += dt;
                if (p.age > p.life) { p.age = 0; p.ox = rr(-1, 1); p.oz = rr(-1, 1); }
                const t = p.age / p.life, r = Math.pow(t, .7);
                const y = e.y + p.age * e.sp * (1 - .28 * t) + Math.sin(p.ph + T * .9) * .15 * t;
                const dr = Math.pow(t, 1.5) * e.h * .55, tx = Math.sin(T * .7 + p.ph + t * 5) * e.spread * t * 1.4, tz = Math.cos(T * .6 + p.ph * 1.3 + t * 4) * e.spread * t * 1.4;
                P.setXYZ(i, e.x + p.ox * e.w * .3 + wx * dr + tx, y, e.z + p.oz * e.w * .3 + wz * dr + tz);
                A.setX(i, Math.min(1, t * 7) * (1 - Math.pow(t, 1.6)) * e.a);
                Z.setX(i, e.w * (1.1 + r * 5.2));
            }
            P.needsUpdate = A.needsUpdate = Z.needsUpdate = true;
            if (typeof camera !== 'undefined' && typeof renderer !== 'undefined') {
                this.smokeUni.scl.value = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360));
            }
        },

        update(dt) {
            swayT.value += dt;
            this.scroll.forEach(m => {
                const k = m.userData.cv.scroll;
                if (k === 'falls' && m.map) m.map.offset.y -= dt * 1.7;
                else if (k === 'pool' && m.normalMap) { m.normalMap.offset.x += dt * .03; m.normalMap.offset.y += dt * .021; }
            });
            const n = this.nightFactor();
            if (Math.abs(n - this.lastNight) > .005) { this.lastNight = n; this.applyNight(n); }
            if (this.smokeUni) this.smokeUni.l.value = .3 + .7 * (1 - n);

            this.checkTimer -= dt;
            if (this.checkTimer <= 0) {
                this.checkTimer = .5;
                const em = this.collectEmitters();
                const sig = em.map(e => e.x.toFixed(1) + ',' + e.y.toFixed(1) + ',' + e.z.toFixed(1)).join('|');
                if (sig !== this.signature) { this.signature = sig; this.rebuildSmoke(em); }
            }
            this.stepSmoke(dt, swayT.value);
        }
    };
    window.PandoraCityRuntime = Runtime;
})();
