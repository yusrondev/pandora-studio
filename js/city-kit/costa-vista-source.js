/* Costa Vista - Kota Mini 3D (sumber asli dari artifact claude.ai/artifact/PFkgPR8BjMKU6NANn9dTnE).
   Dipakai apa adanya oleh city-kit.html untuk memecah setiap elemen kota menjadi aset GLB Pandora.
   Jangan diedit langsung: perubahan generator sebaiknya juga dibawa kembali ke artifact. */
// ===== CORE =====
const P=80,R=22,B=58,N=5,HALF=2.5*P;
let seed=1337;function rnd(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296}
const rr=(a,b)=>a+rnd()*(b-a),ri=(a,b)=>Math.floor(rr(a,b+1)),pick=a=>a[Math.floor(rnd()*a.length)];
const IS_MOBILE=/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)||innerWidth<700;
const renderer=new THREE.WebGLRenderer({antialias:!IS_MOBILE,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,IS_MOBILE?1.5:2));
renderer.setSize(innerWidth,innerHeight);
renderer.outputEncoding=THREE.sRGBEncoding;
renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.0;
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
document.getElementById('app').appendChild(renderer.domElement);
const scene=new THREE.Scene();
scene.fog=new THREE.FogExp2(0xd9b896,0.0016);
const camera=new THREE.PerspectiveCamera(60,innerWidth/innerHeight,0.3,3000);
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight)});

// canvas helpers
function cv(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return[c,c.getContext('2d')]}
function tex(c,rep,srgb=true){const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;if(rep)t.repeat.set(rep[0],rep[1]);t.anisotropy=8;if(srgb)t.encoding=THREE.sRGBEncoding;return t}
function noiseFill(ctx,w,h,amt,alpha=1){const id=ctx.getImageData(0,0,w,h),d=id.data;for(let i=0;i<d.length;i+=4){const n=(rnd()-.5)*amt;d[i]+=n;d[i+1]+=n;d[i+2]+=n}ctx.putImageData(id,0,0)}
function speckle(ctx,w,h,n,cols,smax){for(let i=0;i<n;i++){ctx.fillStyle=pick(cols);const s=rr(.5,smax);ctx.fillRect(rnd()*w,rnd()*h,s,s)}}

// geometry merging (vertex colored)
function colorize(g,hex){const c=new THREE.Color(hex),n=g.attributes.position.count,a=new Float32Array(n*3);for(let i=0;i<n;i++){a[i*3]=c.r;a[i*3+1]=c.g;a[i*3+2]=c.b}g.setAttribute('color',new THREE.BufferAttribute(a,3));return g}
function G(g,hex,x=0,y=0,z=0,rx=0,ry=0,rz=0,sx=1,sy=1,sz=1){g=g.index?g.toNonIndexed():g.clone();if(hex!==null)colorize(g,hex);const m=new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromEuler(new THREE.Euler(rx,ry,rz)),new THREE.Vector3(sx,sy,sz));g.applyMatrix4(m);return g}
function merge(list){let n=0;list.forEach(g=>n+=g.attributes.position.count);const P3=new Float32Array(n*3),N3=new Float32Array(n*3),U=new Float32Array(n*2),C=new Float32Array(n*3).fill(1);let o=0;for(const g of list){const c=g.attributes.position.count;P3.set(g.attributes.position.array,o*3);if(g.attributes.normal)N3.set(g.attributes.normal.array,o*3);if(g.attributes.uv)U.set(g.attributes.uv.array,o*2);if(g.attributes.color)C.set(g.attributes.color.array,o*3);o+=c}const m=new THREE.BufferGeometry();m.setAttribute('position',new THREE.BufferAttribute(P3,3));m.setAttribute('normal',new THREE.BufferAttribute(N3,3));m.setAttribute('uv',new THREE.BufferAttribute(U,2));m.setAttribute('color',new THREE.BufferAttribute(C,3));return m}
const box=(w,h,d)=>new THREE.BoxGeometry(w,h,d),cyl=(rt,rb,h,s=8)=>new THREE.CylinderGeometry(rt,rb,h,s),sph=(r,a=8,b=6)=>new THREE.SphereGeometry(r,a,b);
function addMesh(geo,mat,shadow=true,recv=true){const m=new THREE.Mesh(geo,mat);m.castShadow=shadow;m.receiveShadow=recv;scene.add(m);return m}
function instanced(geo,mat,list,shadow=true){// list of {x,y,z,ry,s,sx,sy,sz,c}
 const im=new THREE.InstancedMesh(geo,mat,Math.max(1,list.length));const d=new THREE.Object3D(),col=new THREE.Color();
 list.forEach((t,i)=>{d.position.set(t.x,t.y||0,t.z);d.rotation.set(t.rx||0,t.ry||0,t.rz||0);const s=t.s||1;d.scale.set((t.sx||1)*s,(t.sy||1)*s,(t.sz||1)*s);d.updateMatrix();im.setMatrixAt(i,d.matrix);col.set(t.c!==undefined?t.c:0xffffff);im.setColorAt(i,col)});
 im.count=list.length;im.instanceMatrix.needsUpdate=true;im.instanceColor.needsUpdate=true;im.castShadow=shadow;im.receiveShadow=true;im.frustumCulled=false;scene.add(im);return im}
const propMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.75,metalness:.15});

// ===== SKY =====
const skyUni={top:{value:new THREE.Color(0x3f7fc0)},hor:{value:new THREE.Color(0xf2c99a)},sun:{value:new THREE.Vector3(0,1,0)},sunCol:{value:new THREE.Color(0xffd9a0)},time:{value:0},night:{value:0}};
const skyMat=new THREE.ShaderMaterial({uniforms:skyUni,side:THREE.BackSide,depthWrite:false,fog:false,
 vertexShader:'varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
 fragmentShader:'uniform vec3 top,hor,sun,sunCol;uniform float time,night;varying vec3 vP;float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y);}float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*ns(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return s;}'+
 'void main(){vec3 d=normalize(vP);float h=clamp(d.y,0.,1.);vec3 sd=normalize(sun);vec3 c=mix(hor,top,pow(h,.5));c=mix(c,hor*1.04,exp(-h*9.)*.5);float s=max(dot(d,sd),0.);c+=sunCol*(pow(s,900.)*4.+pow(s,32.)*.4+pow(s,5.)*.15);if(d.y<0.)c=mix(hor,hor*.75,clamp(-d.y*4.,0.,1.));'+
 'if(d.y>0.&&night>.05){vec3 q=d*230.;vec3 g=floor(q);float r=fract(sin(dot(g,vec3(12.9898,78.233,37.719)))*43758.5453);float st=step(.9972,r)*(.55+.45*sin(time*3.+r*60.));c+=vec3(.9,.95,1.)*st*night*smoothstep(.04,.3,d.y);float mw=smoothstep(.45,0.,abs(dot(d,normalize(vec3(.3,.8,.5)))))*.05;c+=vec3(.45,.5,.75)*mw*night*(.5+ns(d.xz*34.))*smoothstep(0.,.3,d.y);}'+
 'if(d.y>.005){vec2 p=d.xz/(d.y+.14)*.55+vec2(time*.004,time*.0015);float cl=fbm(p*1.6),cl2=fbm(p*1.6+sd.xz*.12);float dens=smoothstep(.5,.78,cl);float lit=clamp(.6+(cl-cl2)*3.2,.25,1.15);vec3 cc=mix(vec3(.6,.64,.72),vec3(1.),lit)*(sunCol*.6+.45);cc=mix(cc,cc*vec3(.2,.22,.32)+vec3(.015,.02,.05),night);cc+=sunCol*pow(s,8.)*.3*(1.-night);dens*=smoothstep(.005,.16,d.y);c=mix(c,cc,dens*.93);}gl_FragColor=vec4(c,1.);}'});
const sky=new THREE.Mesh(new THREE.SphereGeometry(2500,32,16),skyMat);sky.renderOrder=-1;scene.add(sky);
const hemi=new THREE.HemisphereLight(0xbcd4ff,0x8a6d50,0.7);scene.add(hemi);
const sun=new THREE.DirectionalLight(0xffe0b0,3);sun.castShadow=true;
const SM=IS_MOBILE?2048:4096;sun.shadow.mapSize.set(SM,SM);const sc=sun.shadow.camera;sc.left=-300;sc.right=300;sc.top=300;sc.bottom=-300;sc.near=10;sc.far=900;sun.shadow.bias=-0.0004;sun.shadow.normalBias=0.4;
scene.add(sun,sun.target);
const pmrem=new THREE.PMREMGenerator(renderer);
function updateEnv(){const s=new THREE.Scene();s.add(new THREE.Mesh(sky.geometry,skyMat));const rt=pmrem.fromScene(s,0.02);if(window._envRT)window._envRT.dispose();window._envRT=rt;scene.environment=rt.texture}

function place(g,x,y,z,ry){g.applyMatrix4(new THREE.Matrix4().makeRotationY(ry).setPosition(x,y,z));return g}
const tor=(R,r,arc,seg=14)=>new THREE.TorusGeometry(R,r,8,seg,arc);

// ===== TEXTURES =====
const BAY=3.2,FLR=3.6;


const sideTex=(()=>{const[c,x]=cv(256,256);x.fillStyle='#b9b2a5';x.fillRect(0,0,256,256);noiseFill(x,256,256,22);speckle(x,256,256,1500,['#8d877c','#cfc9bc','#a79f92'],2);
 x.strokeStyle='#7d776d';x.lineWidth=2;for(let i=0;i<=256;i+=64){x.beginPath();x.moveTo(i,0);x.lineTo(i,256);x.stroke();x.beginPath();x.moveTo(0,i);x.lineTo(256,i);x.stroke()}
 for(let i=0;i<10;i++){x.fillStyle='rgba(40,35,30,.12)';x.beginPath();x.arc(rnd()*256,rnd()*256,rr(3,12),0,7);x.fill()}
 for(let i=0;i<30;i++){x.fillStyle='#2d2a27';x.fillRect(rnd()*256,rnd()*256,3,2)}
 return tex(c,[1,1])})();
const sideMat=new THREE.MeshStandardMaterial({map:sideTex,roughness:.9});
const curbMat=new THREE.MeshStandardMaterial({color:0xa8a398,roughness:.9});
function radial(inner,outer){const[c,x]=cv(128,128);const g=x.createRadialGradient(64,64,0,64,64,64);g.addColorStop(0,inner);g.addColorStop(1,outer);x.fillStyle=g;x.fillRect(0,0,128,128);return new THREE.CanvasTexture(c)}
const leafTex=(()=>{const[c,x]=cv(256,128);x.clearRect(0,0,256,128);x.strokeStyle='#fff';x.lineWidth=3;x.beginPath();x.moveTo(0,64);x.lineTo(256,64);x.stroke();for(let i=4;i<250;i+=5){const l=(1-i/256)*55+12;x.lineWidth=2.2;x.beginPath();x.moveTo(i,64);x.lineTo(i+14,64-l);x.moveTo(i,64);x.lineTo(i+14,64+l);x.stroke()}return new THREE.CanvasTexture(c)})();
const foliageTex=(()=>{const[c,x]=cv(128,128);x.fillStyle='#fff';x.fillRect(0,0,128,128);for(let i=0;i<500;i++){const v=140+rnd()*115;x.fillStyle=`rgb(${v},${v},${v})`;x.beginPath();x.arc(rnd()*128,rnd()*128,rr(2,6),0,7);x.fill()}return tex(c)})();
const grassTex=(()=>{const[c,x]=cv(256,256);x.fillStyle='#667a3a';x.fillRect(0,0,256,256);noiseFill(x,256,256,35);speckle(x,256,256,3000,['#7d8f45','#556a2e','#8e9a50','#a49a58'],2.5);return tex(c,[30,30])})();
const sandTex=(()=>{const[c,x]=cv(256,256);x.fillStyle='#d8c6a0';x.fillRect(0,0,256,256);noiseFill(x,256,256,18);speckle(x,256,256,2500,['#c4b189','#e8d9b6'],2);return tex(c,[60,30])})();
const dirtTex=(()=>{const[c,x]=cv(256,256);x.fillStyle='#a08f6e';x.fillRect(0,0,256,256);noiseFill(x,256,256,40);speckle(x,256,256,2500,['#7d8a4a','#c1ad84','#6f6246'],3);return tex(c,[80,80])})();
const waterNormal=(()=>{const S=256,h=new Float32Array(S*S);for(let o=0;o<4;o++){const f=2<<o,a=1/(o+1),ph=[rnd()*7,rnd()*7,rnd()*7,rnd()*7];for(let j=0;j<S;j++)for(let i=0;i<S;i++)h[j*S+i]+=a*(Math.sin(i/S*6.283*f+ph[0]+Math.sin(j/S*6.283*f*.5+ph[1]))+Math.sin(j/S*6.283*f+ph[2]+Math.sin(i/S*6.283*f*.7+ph[3])))}
 const[c,x]=cv(S,S),id=x.createImageData(S,S);for(let j=0;j<S;j++)for(let i=0;i<S;i++){const dx=h[j*S+(i+1)%S]-h[j*S+(i+S-1)%S],dy=h[((j+1)%S)*S+i]-h[((j+S-1)%S)*S+i],k=((j*S+i)<<2);id.data[k]=128+dx*40;id.data[k+1]=128+dy*40;id.data[k+2]=255;id.data[k+3]=255}x.putImageData(id,0,0);const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(60,60);return t})();

// sign atlas 4x8, 256x128 cells
const SIGNS=[['SUNSET BURGER','#c8281e','#ffd23c'],['PALMA COLA','#b01c2e','#fff'],['VELOCITY MOTORS','#16324f','#e8eef4'],['BLUE MOON MOTEL','#10253a','#5fd4ff'],['EL CORAZON TACOS','#e0a020','#7a1410'],['OCEANVIEW REALTY','#e8e2d0','#16497a'],['FIZZ-UP','#1d8f4e','#fff'],['24H LIQUOR','#222','#ff4a3a'],['LOTUS NAILS','#e86aa0','#fff'],['PIZZA SLICE','#d8c8a0','#b02018'],['GAS & GO','#f2f2ee','#d4202c'],['CITY BANK','#1b3a6b','#f0e6c0'],['VINYL CITY','#4b2a6b','#ffcf5a'],['LAUNDROMAT','#2a8fb0','#fff'],['PHARMACY +','#fff','#1a9a52'],['CAFE LUNA','#3b2a20','#f4d9a4'],['JADE GARDEN','#7a1a1a','#e8c25a'],['FITNESS 24','#111','#9be83c'],['SMOKE SHOP','#2c2c2c','#ffb02a'],['PAWN & LOAN','#d8b83c','#222'],['DONUT KING','#ee7aa8','#fff'],['HOTEL ARBOR','#2a2e38','#e6c88a'],['AUTO REPAIR','#cfd3d6','#1a4f9a'],['STORAGE XL','#e86a1c','#fff'],['BAR & GRILL','#2b1a14','#ff9d3a'],['CLEAN WASH','#2a7ab0','#e8f4ff'],['TATTOO INK','#151515','#e8394a'],['SUSHI-YA','#f0e8d8','#a02020'],['TRAVEL CO.','#14688a','#fff'],['BOOKS & MORE','#5a3a22','#f1e1b8'],['ELECTRONICS','#1e2230','#58c8ff'],['OPEN 24/7','#0e0e12','#ff3a7a']];
const signAtlas=(()=>{const[c,x]=cv(1024,1024);SIGNS.forEach((s,i)=>{const cx=(i%4)*256,cy=Math.floor(i/4)*128;x.fillStyle=s[1];x.fillRect(cx,cy,256,128);x.strokeStyle=s[2];x.lineWidth=4;x.strokeRect(cx+6,cy+6,244,116);x.fillStyle=s[2];let fs=40;x.font=`900 ${fs}px Impact,Arial Black,sans-serif`;x.textAlign='center';x.textBaseline='middle';while(x.measureText(s[0]).width>220&&fs>12){fs-=2;x.font=`900 ${fs}px Impact,Arial Black,sans-serif`}x.fillText(s[0],cx+128,cy+66)});noiseFillRegion(x);return tex(c)})();
function noiseFillRegion(x){const id=x.getImageData(0,0,1024,1024),d=id.data;for(let i=0;i<d.length;i+=4){const n=(rnd()-.5)*14;d[i]+=n;d[i+1]+=n;d[i+2]+=n}x.putImageData(id,0,0)}
const signMat=new THREE.MeshStandardMaterial({map:signAtlas,emissiveMap:signAtlas,emissive:0xffffff,emissiveIntensity:0,roughness:.6});
function signQuad(idx,w,h,x,y,z,ry){const g=new THREE.PlaneGeometry(w,h),u=g.attributes.uv,cx=idx%4,cy=Math.floor(idx/4);for(let i=0;i<u.count;i++){u.setXY(i,(cx+u.getX(i))/4,1-(cy+1-u.getY(i))/8)}return G(g,null,x,y,z,0,ry,0)}
const graf=(()=>{const[c,x]=cv(512,256);x.clearRect(0,0,512,256);x.lineJoin='round';for(let k=0;k<5;k++){x.font=`900 ${rr(50,90)}px Impact`;x.fillStyle=pick(['#e8394a','#2fc4c4','#f0d23c','#7a4be8','#fff']);x.strokeStyle='#111';x.lineWidth=6;x.save();x.translate(rr(20,300),rr(60,220));x.rotate(rr(-.2,.2));const t=pick(['KRZ','LS13','MOB','RAW','ZEN','ACE','TOX']);x.strokeText(t,0,0);x.fillText(t,0,0);x.restore()}return new THREE.CanvasTexture(c)})();

// ===== ASPHALT (ported technique: blotchy base + aggregate detail + grit, worn paint, tire tracks) =====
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


// ---- base road tile: 24 m, blotchy oxidised / tar tone ----
const ROAD_TILE=24;
const roadBase=(()=>{const W=IS_MOBILE?512:1024,H=W,c=mkCanvas(W,H),g=c.getContext('2d');g.fillStyle='#3a3b40';g.fillRect(0,0,W,H);
 const f1=noiseField(W,H,10,10,31),f2=noiseField(W,H,36,36,32),f3=noiseField(W,H,4,4,33),im=g.getImageData(0,0,W,H),d=im.data;
 for(let i=0;i<W*H;i++){const v=f1[i]*.35+f2[i]*.3+f3[i]*.55,o=i*4,k=v*8;d[o]+=k;d[o+1]+=k;d[o+2]+=k*1.05}g.putImageData(im,0,0);
 const r=rng(9);for(let i=0;i<5;i++){// repair patches / darker tar
  const w=(1+r()*4)/ROAD_TILE*W,h=(1+r()*5)/ROAD_TILE*H,x=r()*(W-w),y=r()*(H-h),v=30+r()*16|0;g.fillStyle='rgba('+v+','+v+','+(v+4)+','+(.07+r()*.08)+')';g.fillRect(x,y,w,h)}
 for(let i=0;i<9;i++){g.strokeStyle='rgba(10,10,12,'+(.2+r()*.2)+')';g.lineWidth=.6+r()*1.1;g.beginPath();let px=r()*W,py=r()*H,a=r()*6.28;g.moveTo(px,py);for(let k=0;k<26;k++){a+=(r()-.5)*.25;px+=Math.cos(a)*5;py+=Math.sin(a)*5;g.lineTo(px,py)}g.stroke()}
 grain(g,W,H,3,.002);const t=new THREE.CanvasTexture(g.canvas);t.encoding=THREE.sRGBEncoding;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=maxAniso;return t})();
const asphaltDetail=makeAsphaltDetail(),gritTex=makeGrit();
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
const roadGeoUV=(g,tile)=>{const u=g.attributes.uv;for(let i=0;i<u.count;i++)u.setXY(i,(u.getX(i)-.5)*(g.parameters.width)/tile,(u.getY(i)-.5)*(g.parameters.height)/tile)};
const roadMat=new THREE.MeshStandardMaterial({map:roadBase,roughness:.93,metalness:0});patchDetail(roadMat);
// lots (parking) share asphalt
const lotBase=roadBase.clone();lotBase.needsUpdate=true;
// worn paint
const paintMat=new THREE.MeshStandardMaterial({vertexColors:true,transparent:true,depthWrite:false,roughness:.72,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-3});patchDetail(paintMat,{paint:true});
// tire tracks (two wheel paths per lane, intermittent)
const trackTex=(()=>{const W=128,H=1024,c=mkCanvas(W,H),g=c.getContext('2d'),im=g.createImageData(W,H),d=im.data,q=rng(5);
 const pn=s=>{const r=rng(s),cs=[];for(const f of[1,2,3,5,8,13,21])cs.push({f,a:1/Math.pow(f,.6),ph:r()*TAU});const T=cs.reduce((t,k)=>t+k.a,0);return y=>cs.reduce((t,k)=>t+k.a*Math.sin(TAU*k.f*y/H+k.ph),0)/T*1.7};
 for(const cx of[18,110]){const dr=pn(cx+3),it=pn(cx+40);for(let y=0;y<H;y++){const c0=cx+dr(y)*3.2,I=Math.max(0,Math.min(1,(it(y)+.1)*1.1));for(let x=Math.floor(c0-14);x<=Math.ceil(c0+14);x++){if(x<0||x>=W)continue;const u=(x-c0)/6.5,a=I*Math.exp(-u*u*1.1)*(.35+.3*q());const o=(y*W+x)*4,pa=d[o+3]/255,na=1-(1-pa)*(1-a);d[o]=10;d[o+1]=9;d[o+2]=8;d[o+3]=Math.min(255,na*255)}}}
 g.putImageData(im,0,0);const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=maxAniso;return t})();
const trackMat=new THREE.MeshStandardMaterial({map:trackTex,transparent:true,depthWrite:false,roughness:.96,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
// curb gutter: dust, gravel, dark grime
const gutterTex=(()=>{const W=64,H=512,c=mkCanvas(W,H),g=c.getContext('2d'),r=rng(12);const gr=g.createLinearGradient(0,0,W,0);gr.addColorStop(0,'rgba(20,18,16,.55)');gr.addColorStop(.35,'rgba(70,62,50,.35)');gr.addColorStop(1,'rgba(120,104,78,0)');g.fillStyle=gr;g.fillRect(0,0,W,H);
 for(let i=0;i<900;i++){const x=r()*r()*50,v=70+r()*120|0;g.fillStyle='rgba('+v+','+(v-8)+','+(v-24)+','+(.25+r()*.5)+')';g.fillRect(x,r()*H,1+r()*2.5,1+r()*2.5)}
 for(let i=0;i<14;i++){g.fillStyle='rgba(15,12,10,'+(.25+r()*.3)+')';g.fillRect(r()*20,r()*H,2+r()*14,3+r()*30)}
 const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=maxAniso;return t})();
const gutterMat=new THREE.MeshStandardMaterial({map:gutterTex,transparent:true,depthWrite:false,roughness:1,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
// rooftop gravel
const roofTex=(()=>{const[c,x]=cv(256,256);x.fillStyle='#75726b';x.fillRect(0,0,256,256);noiseFill(x,256,256,40);speckle(x,256,256,3500,['#5a5852','#9a968c','#47453f','#aaa69a'],2.2);for(let i=0;i<5;i++){x.fillStyle='rgba(20,18,15,.12)';x.fillRect(rnd()*200,rnd()*200,rr(40,120),rr(30,90))}return tex(c)})();

// ===== FACADES: albedo + height (bump) + emissive, 4 bays x 4 floors per tile =====
const FRES=IS_MOBILE?512:1024;
function facade(style){
 const rows=style==='shop'?1:4,W=FRES,H=style==='shop'?FRES/4:FRES,k=W/512;
 const[c,x]=cv(W,H),[b,xb]=cv(W,H),[e,xe]=cv(W,H),[rg,xr]=cv(W,H);[x,xb,xe,xr].forEach(t=>t.scale(k,k));
 const D=512,DH=rows*128;
 x.fillStyle=style==='glass'?'#6a7d86':'#dcd8cf';x.fillRect(0,0,D,DH);xb.fillStyle='#808080';xb.fillRect(0,0,D,DH);xe.fillStyle='#000';xe.fillRect(0,0,D,DH);xr.fillStyle='rgb(0,225,0)';xr.fillRect(0,0,D,DH);
 // ---------- wall materials ----------
 if(style==='brick'){const bw=8.6,bh=2.75;for(let r=0;r*(bh+.5)<DH+3;r++){const off=(r%2)*bw/2,ry=r*(bh+.5);for(let kx=-1;kx*(bw+.5)<D+2;kx++){const v=196+rnd()*44-(rnd()<.06?30:0)|0;x.fillStyle=`rgb(${v},${v-6},${v-12})`;x.fillRect(kx*(bw+.5)+off,ry,bw,bh);xb.fillStyle=`rgb(${150+rnd()*22|0},${150},${150})`;xb.fillRect(kx*(bw+.5)+off,ry,bw,bh)}}
  x.fillStyle='rgba(225,220,210,.0)';}
 if(style==='warehouse'){for(let i=0;i<D;i+=6){const v=180+rnd()*34|0;x.fillStyle=`rgb(${v},${v},${v-2})`;x.fillRect(i,0,3.2,DH);x.fillStyle=`rgb(${v-34},${v-34},${v-36})`;x.fillRect(i+3.2,0,2.8,DH);xb.fillStyle='#b4b4b4';xb.fillRect(i,0,3.2,DH);xb.fillStyle='#4c4c4c';xb.fillRect(i+3.2,0,2.8,DH)}
  for(let y=0;y<DH;y+=128){x.fillStyle='rgba(40,40,40,.5)';x.fillRect(0,y+126,D,2);xb.fillStyle='#202020';xb.fillRect(0,y+126,D,2)}
  for(let i=0;i<22;i++){x.fillStyle=`rgba(${120+rnd()*40|0},${70+rnd()*20|0},40,${.08+rnd()*.12})`;x.fillRect(rnd()*D,rnd()*DH,rr(1,5),rr(30,160))}}
 if(style==='concrete'){for(let r=0;r<rows;r++)for(let kx=0;kx<4;kx++){const ox=kx*128,oy=r*128;x.fillStyle='rgba(60,58,54,.55)';x.fillRect(ox,oy,1.4,128);x.fillRect(ox,oy+127,128,1.4);xb.fillStyle='#303030';xb.fillRect(ox,oy,1.4,128);xb.fillRect(ox,oy+127,128,1.4);
   for(let a=0;a<3;a++)for(let bb=0;bb<4;bb++){x.fillStyle='rgba(40,40,40,.4)';x.beginPath();x.arc(ox+21+a*43,oy+16+bb*32,1.5,0,7);x.fill()}}}
 if(style==='stucco'){for(let i=0;i<14;i++){x.fillStyle=`rgba(${rnd()<.5?255:90},${rnd()<.5?250:85},${rnd()<.5?240:80},${.05+rnd()*.05})`;x.fillRect(rnd()*D,rnd()*DH,rr(20,120),rr(20,100))}}
 {const gp=[[c,x,style==='glass'?4:16],[b,xb,style==='stucco'?18:style==='brick'?8:9]];gp.forEach(([cc,ctx,a])=>{const id=ctx.getImageData(0,0,W,H),d=id.data;for(let i=0;i<d.length;i+=4){const n=(rnd()-.5)*a;d[i]+=n;d[i+1]+=n;d[i+2]+=n}ctx.putImageData(id,0,0)})}
 function skyGlass(wx,wy,ww,wh,dark,xr0){const g=x.createLinearGradient(0,wy,0,wy+wh);g.addColorStop(0,'#9dbdd0');g.addColorStop(.55,'#5f8aa3');g.addColorStop(1,dark||'#2a3d4a');x.fillStyle=g;x.fillRect(wx,wy,ww,wh);
  x.save();x.beginPath();x.rect(wx,wy,ww,wh);x.clip();
  const sh=x.createLinearGradient(wx,wy,wx+ww,wy+wh);sh.addColorStop(0,'rgba(255,255,255,.18)');sh.addColorStop(.35,'rgba(255,255,255,.07)');sh.addColorStop(.55,'rgba(255,255,255,0)');sh.addColorStop(1,'rgba(0,0,0,.12)');x.fillStyle=sh;x.fillRect(wx,wy,ww,wh);
  x.fillStyle='rgba(255,255,255,.1)';x.beginPath();x.moveTo(wx+ww*.12,wy+wh);x.lineTo(wx+ww*.5,wy);x.lineTo(wx+ww*.62,wy);x.lineTo(wx+ww*.24,wy+wh);x.fill();
  x.restore();xr.fillStyle='rgb(0,22,130)';xr.fillRect(wx,wy,ww,wh);xb.fillStyle='#404040';xb.fillRect(wx,wy,ww,wh)}
 // ---------- window helper ----------
 const GL=['#8fb4c8','#6f93a8','#a8c4d0','#7d9fb3'];
 function win(wx,wy,ww,wh,o){const lit=o.lit;
  x.fillStyle='rgba(0,0,0,.22)';x.fillRect(wx-5,wy-4,ww+10,wh+10);
  xb.fillStyle='#2e2e2e';xb.fillRect(wx-4,wy-4,ww+8,wh+8);
  x.fillStyle=o.frame;x.fillRect(wx-3.5,wy-3.5,ww+7,wh+7);xb.fillStyle='#8c8c8c';xb.fillRect(wx-3.5,wy-3.5,ww+7,wh+7);
  xr.fillStyle='rgb(0,120,90)';xr.fillRect(wx-3.5,wy-3.5,ww+7,wh+7);skyGlass(wx,wy,ww,wh);
  const it=o.int;
  if(it==='blinds'){const h=wh*rr(.3,.85);for(let yy=wy;yy<wy+h;yy+=2.6){x.fillStyle=o.blind;x.fillRect(wx+.5,yy,ww-1,1.7);x.fillStyle='rgba(0,0,0,.35)';x.fillRect(wx+.5,yy+1.7,ww-1,.9)}if(lit){xe.fillStyle='rgb(255,226,170)';for(let yy=wy;yy<wy+h;yy+=2.6)xe.fillRect(wx+.5,yy,ww-1,1.7)}}
  else if(it==='curtain'){x.fillStyle=o.curt;x.fillRect(wx,wy,ww*.3,wh);x.fillRect(wx+ww*.7,wy,ww*.3,wh);for(let i=0;i<5;i++){x.fillStyle='rgba(0,0,0,.18)';x.fillRect(wx+i*ww*.06,wy,1,wh);x.fillRect(wx+ww*.7+i*ww*.06,wy,1,wh)}}
  else if(it==='shutter'){x.fillStyle=o.shut;x.fillRect(wx,wy,ww,wh);for(let yy=wy;yy<wy+wh;yy+=2.4){x.fillStyle='rgba(0,0,0,.28)';x.fillRect(wx,yy,ww,.9);xb.fillStyle='#a0a0a0';xb.fillRect(wx,yy,ww,1)}}
  else if(it==='plant'){x.fillStyle='#30502a';x.beginPath();x.arc(wx+ww*.5,wy+wh*.85,ww*.28,0,7);x.fill();x.fillStyle='#7a4a2a';x.fillRect(wx+ww*.35,wy+wh*.9,ww*.3,wh*.1)}
  if(lit&&it!=='blinds'&&it!=='shutter'){const rg=xe.createRadialGradient(wx+ww/2,wy+wh*.4,2,wx+ww/2,wy+wh*.5,ww*.9);rg.addColorStop(0,pick(['rgb(255,226,170)','rgb(255,240,210)','rgb(200,225,255)']));rg.addColorStop(1,'rgb(150,110,60)');xe.fillStyle=rg;xe.fillRect(wx,wy,ww,wh)}
  // reflection streaks
  x.fillStyle=`rgba(255,255,255,${.07+rnd()*.1})`;x.beginPath();x.moveTo(wx+ww*.1,wy+wh);x.lineTo(wx+ww*.55,wy);x.lineTo(wx+ww*.8,wy);x.lineTo(wx+ww*.35,wy+wh);x.fill();
  // mullions
  x.fillStyle=o.frame;xb.fillStyle='#7c7c7c';if(o.cross!==false){x.fillRect(wx+ww/2-1.2,wy,2.4,wh);x.fillRect(wx,wy+wh*.42,ww,2.4);xb.fillRect(wx+ww/2-1.2,wy,2.4,wh);xb.fillRect(wx,wy+wh*.42,ww,2.4)}
  // sill + lintel
  x.fillStyle=o.sill;x.fillRect(wx-6,wy+wh+3.5,ww+12,5);xb.fillStyle='#c4c4c4';xb.fillRect(wx-6,wy+wh+3.5,ww+12,5);
  const sg=x.createLinearGradient(0,wy+wh+8,0,wy+wh+22);sg.addColorStop(0,'rgba(0,0,0,.35)');sg.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=sg;x.fillRect(wx-4,wy+wh+8,ww+8,14);
  if(o.lintel){x.fillStyle=o.sill;x.fillRect(wx-6,wy-10,ww+12,6);xb.fillStyle='#b8b8b8';xb.fillRect(wx-6,wy-10,ww+12,6)}
  x.fillStyle='rgba(30,30,30,.14)';x.fillRect(wx-1,wy+wh+9,3,rr(16,50));x.fillRect(wx+ww-2,wy+wh+9,2,rr(10,40))}
 const FRAMES=['#ece8dc','#2f2b27','#c9c3b4','#454a4e'],SILLS=['#c9c3b2','#b9b2a1','#9d978a'];
 for(let r=0;r<rows;r++)for(let kx=0;kx<4;kx++){const ox=kx*128,oy=r*128,lit=rnd()<.36;
  const o={lit,frame:pick(FRAMES),sill:pick(SILLS),lintel:style==='brick'||rnd()<.3,int:pick(['dark','dark','blinds','blinds','curtain','shutter','dark']),blind:pick(['#d8d2c2','#b8b09a','#e4e0d6']),curt:pick(['#b8a690','#8a6a5a','#d8d0c0','#6a7a8a']),shut:pick(['#5a7a62','#7a5a4a','#4a5a72'])};
  if(style==='shop'){const door=rnd()<.3,gate=rnd()<.12;
   x.fillStyle='#5a5750';x.fillRect(ox+4,oy+92,120,36);xb.fillStyle='#a0a0a0';xb.fillRect(ox+4,oy+92,120,36);for(let i=0;i<5;i++){x.fillStyle='rgba(0,0,0,.25)';x.fillRect(ox+4,oy+92+i*7,120,.9)}
   x.fillStyle='#262626';x.fillRect(ox+7,oy+30,114,64);xb.fillStyle='#303030';xb.fillRect(ox+7,oy+30,114,64);
   skyGlass(ox+11,oy+34,106,58,'#161c22');
   x.fillStyle='rgba(255,255,255,.13)';x.beginPath();x.moveTo(ox+16,oy+92);x.lineTo(ox+56,oy+34);x.lineTo(ox+76,oy+34);x.lineTo(ox+36,oy+92);x.fill();
   const f=pick(['#2b2926','#6b6a66','#1d3a5a']);x.fillStyle=f;xb.fillStyle='#909090';x.fillRect(ox+62,oy+34,3,58);xb.fillRect(ox+62,oy+34,3,58);x.fillRect(ox+7,oy+30,114,4);xb.fillRect(ox+7,oy+30,114,4);
   if(door){x.fillStyle='#14171a';x.fillRect(ox+76,oy+36,36,92);xb.fillStyle='#707070';xb.fillRect(ox+76,oy+36,36,92);x.fillStyle='#c8c0a8';x.fillRect(ox+78,oy+80,2,12)}
   if(gate){x.fillStyle='#7d8084';x.fillRect(ox+7,oy+30,114,98);for(let yy=30;yy<128;yy+=4){x.fillStyle='rgba(0,0,0,.35)';x.fillRect(ox+7,oy+yy,114,1);xb.fillStyle='#a8a8a8';xb.fillRect(ox+7,oy+yy,114,1.5)}}
   x.fillStyle=pick(['#3a3834','#4a3a2e','#25303a']);x.fillRect(ox+3,oy+4,122,22);xb.fillStyle='#a8a8a8';xb.fillRect(ox+3,oy+4,122,22);
   const sgd=x.createLinearGradient(0,oy+94,0,oy+128);sgd.addColorStop(0,'rgba(0,0,0,0)');sgd.addColorStop(1,'rgba(0,0,0,.4)');x.fillStyle=sgd;x.fillRect(ox,oy+94,128,34);
   if(!gate){xe.fillStyle=lit?'rgb(255,208,140)':'rgb(70,56,40)';const eg=xe.createLinearGradient(0,oy+34,0,oy+92);eg.addColorStop(0,lit?'rgb(255,236,200)':'rgb(80,66,50)');eg.addColorStop(1,lit?'rgb(210,150,80)':'rgb(40,32,24)');xe.fillStyle=eg;xe.fillRect(ox+11,oy+34,door?62:106,58);
    if(lit){xe.fillStyle='rgb(120,80,40)';for(let s=0;s<3;s++)xe.fillRect(ox+14+s*34,oy+52,24,2)}}
   xe.fillStyle='rgb(255,240,210)';xe.fillRect(ox+6,oy+8,116,14);continue}
  if(style==='glass'){skyGlass(ox,oy,128,104,pick(['#2c4552','#3a5666','#26404e']));
   x.fillStyle=pick(['#33424c','#2e3a42','#3c4a54']);x.fillRect(ox,oy+104,128,24);xb.fillStyle='#585858';xb.fillRect(ox,oy+104,128,24);xr.fillStyle='rgb(0,100,70)';xr.fillRect(ox,oy+104,128,24);
   x.fillStyle=`rgba(255,255,255,${.1+rnd()*.12})`;x.beginPath();x.moveTo(ox+10,oy+104);x.lineTo(ox+60,oy);x.lineTo(ox+86,oy);x.lineTo(ox+36,oy+104);x.fill();
   if(rnd()<.45){x.fillStyle='rgba(235,235,225,.75)';const bh=rr(10,60);for(let yy=oy+1;yy<oy+bh;yy+=3){x.fillRect(ox+66,yy,60,1.8)}}
   x.fillStyle='#2a343c';xb.fillStyle='#e0e0e0';for(const px of[0,63,126]){x.fillRect(ox+px,oy,2.6,128);xb.fillRect(ox+px,oy,2.6,128)}x.fillRect(ox,oy+102,128,3);xb.fillRect(ox,oy+102,128,3);x.fillRect(ox,oy,128,1.6);
   if(lit){const ch=rnd()<.5;xe.fillStyle='rgba(255,232,190,.75)';xe.fillRect(ox+4,oy+3,ch?120:56,99);xe.fillStyle='rgb(255,250,235)';for(let s=0;s<3;s++)xe.fillRect(ox+10+(ch?s*40:s*18),oy+8,22,2.2)}
   continue}
  if(style==='concrete'){x.fillStyle='#a6a39b';x.fillRect(ox,oy+86,128,42);xb.fillStyle='#707070';xb.fillRect(ox,oy+86,128,42);win(ox+6,oy+34,116,44,{...o,cross:false,lintel:false,int:o.int==='shutter'?'dark':o.int});continue}
  if(style==='warehouse'){if(r===0&&rnd()<.5){for(let i=0;i<3;i++)win(ox+10+i*38,oy+22,26,12,{...o,cross:false,int:'dark',sill:'#777',frame:'#444',lintel:false})}continue}
  if(style==='stucco'&&rnd()<.22){x.fillStyle='rgba(30,28,24,.4)';x.fillRect(ox+14,oy+18,12,92);x.fillRect(ox+102,oy+18,12,92)}
  win(ox+34,oy+26,60,74,o);
  if(rnd()<.12){x.fillStyle='#7d8084';x.fillRect(ox+98,oy+92,16,14)}}
 // weathering streaks
 for(let i=0;i<70;i++){x.fillStyle=`rgba(35,30,26,${rnd()*.07})`;x.fillRect(rnd()*D,rnd()*DH,rr(.8,3),rr(20,DH*.4))}
 for(let i=0;i<10;i++){x.fillStyle=`rgba(255,255,255,${rnd()*.05})`;x.fillRect(rnd()*D,rnd()*DH,rr(10,40),rr(10,60))}
 const gl=style==='glass';
 const rmt=tex(rg,null,false);const m=new THREE.MeshStandardMaterial({map:tex(c),bumpMap:tex(b,null,false),bumpScale:gl?.4:1.8,emissiveMap:tex(e),emissive:0xffffff,emissiveIntensity:0,vertexColors:true,roughness:1,metalness:1,roughnessMap:rmt,metalnessMap:rmt,envMapIntensity:1.5});
 patchDetail(m,{walls:true});return m}
const FM={};['stucco','brick','glass','concrete','shop','warehouse'].forEach(s=>FM[s]=facade(s));
const winMats=Object.values(FM);

// ===== ROADS / SIDEWALKS / SIGNALS =====
const PG=[];            // static prop geometry (vertex colored)
const rc=k=>(k-2.5)*P;  // road center coordinate, k=0..5
const bc=k=>(k-2)*P;    // block center, k=0..4
const SW=4.5;           // sidewalk width
{const g=new THREE.PlaneGeometry(2*HALF+R+2,2*HALF+R+2);roadGeoUV(g,ROAD_TILE);g.rotateX(-Math.PI/2);const m=addMesh(g,roadMat,false,true);m.position.y=0.0}
// sidewalks (raised blocks)
const blockTop=0.17;
for(let i=0;i<N;i++)for(let j=0;j<N;j++){const g=new THREE.BoxGeometry(B,blockTop,B),u=g.attributes.uv;for(let k=8;k<12;k++)u.setXY(k,u.getX(k)*B/6,u.getY(k)*B/6);
 const m=addMesh(g,[curbMat,curbMat,sideMat,curbMat,curbMat,curbMat],false,true);m.position.set(bc(i),blockTop/2,bc(j))}
// markings
const MK=[];
function strip(cx,cz,w,d,col){const g=new THREE.PlaneGeometry(w,d);g.rotateX(-Math.PI/2);MK.push(G(g,col,cx,0.035,cz))}
const WH=0xe9e6dc,YL=0xe3b92a;
function roadMarks(axis,c,k){
 const L=(along,lat,len,w,col)=>axis==='z'?strip(c+lat,along,w,len,col):strip(along,c+lat,len,w,col);
 const line=(a,b,w,col,lat)=>L((a+b)/2,lat,Math.abs(b-a),w,col);
 for(let seg=0;seg<5;seg++){const a=rc(seg)+R/2,b=rc(seg+1)-R/2,ya=a+7,yb=b-7;
  line(ya,yb,.15,YL,-.2);line(ya,yb,.15,YL,.2);
  {const z0=a+11,z1=b-11,len=z1-z0,per=9,dash=3,n=Math.floor((len-dash)/per)+1,st=z0+(len-((n-1)*per+dash))/2;for(const lat of[-4,4])for(let i=0;i<n;i++)line(st+i*per,st+i*per+dash,.14,WH,lat)}
  for(const lat of[-8,8])line(ya,yb,.14,WH,lat);
  {const n=Math.floor((b-a-22)/6.4),st=a+11;for(const lat of[-8,8])for(let i=0;i<=n;i++)L(st+i*6.4,lat+Math.sign(lat)*1.4,.12,2.6,WH)}
  for(const[end,sgn,inc] of[[a,1,'a'],[b,-1,'b']]){
   const side=axis==='z'?(inc==='b'?-1:1):(inc==='b'?1:-1);
   L(end+sgn*6.4,side*4.25,.45,7.5,WH);                       // stop line only on the approaching side
   if(k>=1&&k<=4){const n=15,cw=end+sgn*3.2;for(let i=0;i<n;i++)L(cw,(i-(n-1)/2)*1.35,3.2,.62,WH)}}}}
for(let k=0;k<6;k++){roadMarks('z',rc(k),k);roadMarks('x',rc(k),k)}
{const g=merge(MK);addMesh(g,paintMat,false,true)}

// tire tracks along every lane + curb gutters
{const T=[];for(const axis of['x','z'])for(let k=0;k<6;k++)for(let seg=0;seg<5;seg++){const a=rc(seg)+R/2,b=rc(seg+1)-R/2,len=b-a;for(const off of[-6.3,-2.3,2.3,6.3]){const g=new THREE.PlaneGeometry(2.05,len),u=g.attributes.uv,o=rnd()*8;for(let i=0;i<u.count;i++)u.setY(i,u.getY(i)*len/8+o);g.rotateX(-Math.PI/2);if(axis==='x')g.rotateY(Math.PI/2);g.translate(axis==='z'?rc(k)+off:(a+b)/2,.033,axis==='z'?(a+b)/2:rc(k)+off);if(axis==='z')g.translate(0,0,0);T.push(g)}}
 const mg=merge(T.map(g=>g.index?g.toNonIndexed():g));addMesh(mg,trackMat,false,true);
 const Gt=[];for(let i=0;i<N;i++)for(let j=0;j<N;j++)for(let s=0;s<4;s++){const g=new THREE.PlaneGeometry(.95,B,1,1),u=g.attributes.uv;for(let q=0;q<u.count;q++)u.setY(q,u.getY(q)*B/8);g.rotateX(-Math.PI/2);const cx=bc(i),cz=bc(j),h=B/2+.475;
  if(s===1){g.translate(cx+h,.034,cz)}else if(s===3){g.rotateY(Math.PI);g.translate(cx-h,.034,cz)}else if(s===0){g.rotateY(Math.PI/2);g.translate(cx,.034,cz-h)}else{g.rotateY(-Math.PI/2);g.translate(cx,.034,cz+h)}Gt.push(g.toNonIndexed?g.toNonIndexed():g)}
 const gg=merge(Gt);addMesh(gg,gutterMat,false,true)}
// overlay decals: oil stains, patches, tyre marks
{const L=[];for(let i=0;i<90;i++){const ax=rnd()<.5,k=ri(0,5),t=rr(-HALF,HALF),o=rr(-9,9);L.push({x:ax?t:rc(k)+o,z:ax?rc(k)+o:t,s:rr(1,3.5),ry:rnd()*6})}
 const g=new THREE.CircleGeometry(1,10);g.rotateX(-Math.PI/2);const m=new THREE.MeshBasicMaterial({map:radial('rgba(10,10,10,.34)','rgba(10,10,10,0)'),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,fog:true});
 const im=instanced(g,m,L.map(l=>({x:l.x,y:.04,z:l.z,s:l.s,ry:l.ry,sz:rr(.6,1.4)})),false);im.receiveShadow=false;
 // patches
 const p=new THREE.PlaneGeometry(1,1);p.rotateX(-Math.PI/2);const pm=new THREE.MeshStandardMaterial({color:0x2c2b2b,transparent:true,opacity:.22,depthWrite:false,roughness:.95,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
 const PL=[];for(let i=0;i<14;i++){const ax=rnd()<.5,k=ri(0,5),t=rr(-HALF,HALF),o=rr(-8,8);PL.push({x:ax?t:rc(k)+o,y:.037,z:ax?rc(k)+o:t,sx:rr(1.5,6),sz:rr(1,3),ry:ax?0:Math.PI/2})}
 instanced(p,pm,PL,false)}
// signals
const SIG={G:18,Y:3,A:2};SIG.T=2*(SIG.G+SIG.Y+SIG.A);
function sigState(axis,t){let u=t%SIG.T;const ph=u<SIG.G+SIG.Y+SIG.A?0:1;u-=ph*(SIG.G+SIG.Y+SIG.A);const mine=(axis==='z')?ph===0:ph===1;if(!mine)return 'r';return u<SIG.G?'g':u<SIG.G+SIG.Y?'y':'r'}
const ledTex=(()=>{const[c,x]=cv(128,128);x.fillStyle='#000';x.fillRect(0,0,128,128);x.fillStyle='rgba(255,255,255,.42)';x.beginPath();x.arc(64,64,62,0,7);x.fill();x.fillStyle='#fff';for(let r=0;r<19;r++)for(let q=0;q<19;q++){const px=6+q*6.2+(r%2)*3.1,py=6+r*6.2;if(Math.hypot(px-64,py-64)<57){x.beginPath();x.arc(px,py,2.15,0,7);x.fill()}}const g=x.createRadialGradient(64,64,10,64,64,64);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(1,'rgba(0,0,0,.45)');x.fillStyle=g;x.fillRect(0,0,128,128);return new THREE.CanvasTexture(c)})();
const handTex=(()=>{const[c,x]=cv(128,128);x.clearRect(0,0,128,128);x.fillStyle='#fff';x.strokeStyle='#fff';x.lineCap='round';x.lineJoin='round';x.lineWidth=11;x.beginPath();x.moveTo(30,64);x.lineTo(30,34);x.moveTo(48,64);x.lineTo(48,16);x.moveTo(66,64);x.lineTo(66,14);x.moveTo(84,64);x.lineTo(84,22);x.moveTo(98,68);x.lineTo(112,50);x.stroke();x.beginPath();x.roundRect?x.roundRect(24,56,76,52,18):x.rect(24,56,76,52);x.fill();return new THREE.CanvasTexture(c)})();
const walkTex=(()=>{const[c,x]=cv(128,128);x.clearRect(0,0,128,128);x.fillStyle='#fff';x.strokeStyle='#fff';x.lineCap='round';x.lineJoin='round';x.beginPath();x.arc(66,18,12,0,7);x.fill();x.lineWidth=15;x.beginPath();x.moveTo(62,40);x.lineTo(58,78);x.stroke();x.lineWidth=11;x.beginPath();x.moveTo(58,78);x.lineTo(40,118);x.moveTo(58,78);x.lineTo(76,100);x.lineTo(80,120);x.moveTo(62,46);x.lineTo(40,66);x.moveTo(64,46);x.lineTo(88,64);x.stroke();return new THREE.CanvasTexture(c)})();
const SGP=[],SGM=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.5,metalness:.35,side:THREE.DoubleSide,envMapIntensity:.9});
const lampList=[],lampMeta=[],pedList=[],pedMeta=[],HALO=[];
function sigHead(hx,hy,hz,ry,axis,dir){// dir 'mast' | 'post'
 const S=(g,c,lx,ly,lz,rx=0,rz=0)=>SGP.push(place(G(g,c,lx,ly,lz,rx,0,rz),hx,hy,hz,ry));
 S(box(.4,1.28,.3),'#17191b',0,0,0);S(box(.46,1.34,.05),'#202326',0,0,-.14);
 S(box(.7,1.6,.025),'#101214',0,0,.0);S(box(.74,.04,.03),'#d4b000',0,.8,.0);S(box(.74,.04,.03),'#d4b000',0,-.8,.0);S(box(.04,1.6,.03),'#d4b000',.37,0,0);S(box(.04,1.6,.03),'#d4b000',-.37,0,0);
 for(let k=0;k<3;k++){const dy=.42-k*.42;S(new THREE.CylinderGeometry(.178,.178,.34,18,1,true,Math.PI/2,Math.PI),'#17191b',0,dy+.02,.27,Math.PI/2);S(tor(.15,.014,6.28,18),'#2a2d30',0,dy,.155);
  const v=new THREE.Vector3(0,dy,.165).applyAxisAngle(new THREE.Vector3(0,1,0),ry).add(new THREE.Vector3(hx,hy,hz));lampList.push({x:v.x,y:v.y,z:v.z,ry,s:1});lampMeta.push({axis,kind:k});HALO.push(v.x+Math.sin(ry)*.08,v.y,v.z+Math.cos(ry)*.08)}}
const PEDH=(hx,hy,hz,ry,axis)=>{const S=(g,c,lx,ly,lz)=>SGP.push(place(G(g,c,lx,ly,lz),hx,hy,hz,ry));S(box(.4,.46,.2),'#17191b',0,0,0);S(box(.46,.52,.02),'#101214',0,0,-.0);S(new THREE.CylinderGeometry(.2,.2,.3,4,1,true,Math.PI/2*1+Math.PI/4,Math.PI),'#17191b',0,.03,.17);
 const v=new THREE.Vector3(0,0,.105).applyAxisAngle(new THREE.Vector3(0,1,0),ry).add(new THREE.Vector3(hx,hy,hz));pedList.push({x:v.x,y:v.y,z:v.z,ry,s:1});pedMeta.push({axis})};
for(let a=0;a<6;a++)for(let b=0;b<6;b++){const cx=rc(a),cz=rc(b);
 for(const [sx,sz,axis] of[[1,1,'z'],[-1,1,'x'],[-1,-1,'z'],[1,-1,'x']]){
  const px=cx+sx*(R/2+1.2),pz=cz+sz*(R/2+1.2),h=7.3,arm=axis==='z'?[-sx,0]:[0,-sz],armLen=10.8,f=axis==='z'?[0,sz]:[sx,0],ry=axis==='z'?(sz>0?0:Math.PI):(sx>0?Math.PI/2:-Math.PI/2);
  const P3=(g,c,x,y,z,rx=0,rz=0)=>SGP.push(G(g,c,x,y,z,rx,0,rz));
  P3(cyl(.12,.18,h,14),'#6a6f73',px,h/2,pz);P3(cyl(.27,.31,.18,14),'#585c60',px,.09,pz);P3(box(.3,.5,.22),'#585c60',px,.5,pz+.18);
  // mast arm (tapered), brace, cap
  P3(cyl(.055,.1,armLen,10),'#6a6f73',px+arm[0]*armLen/2,h-.3,pz+arm[1]*armLen/2,arm[1]?(arm[1]>0?Math.PI/2:-Math.PI/2):0,arm[0]?(arm[0]<0?Math.PI/2:-Math.PI/2):0);
  P3(sph(.14,10,8),'#6a6f73',px,h+.1,pz);
  // two mast heads over lanes + one post head
  for(const dist of[5.9,9.9]){const hx=px+arm[0]*dist,hz=pz+arm[1]*dist;SGP.push(G(cyl(.03,.03,.5,6),'#2a2d30',hx,h-.5,hz));sigHead(hx,h-1.3,hz,ry,axis)}
  sigHead(px+f[0]*.42,3.1,pz+f[1]*.42,ry,axis);
  // pedestrian heads + push buttons (one per crosswalk direction)
  for(const [axisX,fdir] of[['z',[-sx,0]],['x',[0,-sz]]]){const ryp=fdir[0]?(fdir[0]>0?Math.PI/2:-Math.PI/2):(fdir[1]>0?0:Math.PI);PEDH(px+fdir[0]*.3,2.55,pz+fdir[1]*.3,ryp,axisX);SGP.push(G(box(.14,.2,.08),'#c9a21a',px+fdir[0]*.24+(fdir[0]?0:.12),1.1,pz+fdir[1]*.24+(fdir[1]?0:.12)))}
 }}
SGP.forEach(g=>{});
const SIGMESH=addMesh(merge(SGP),SGM,true,true);
const lampMat=new THREE.MeshBasicMaterial({map:ledTex,toneMapped:false});
const lampIM=instanced(new THREE.CircleGeometry(.14,24),lampMat,lampList.map(l=>({...l,c:0x111111})),false);
const pedHand=instanced(new THREE.PlaneGeometry(.26,.26),new THREE.MeshBasicMaterial({map:handTex,alphaTest:.4,toneMapped:false}),pedList.map(l=>({...l,c:0x111111})),false);
const pedWalk=instanced(new THREE.PlaneGeometry(.26,.26),new THREE.MeshBasicMaterial({map:walkTex,alphaTest:.4,toneMapped:false}),pedList.map(l=>({...l,y:l.y,c:0x111111})),false);
const haloUni={night:{value:0}};
const haloG=new THREE.BufferGeometry();haloG.setAttribute('position',new THREE.Float32BufferAttribute(HALO,3));const haloCol=new Float32Array(HALO.length/3*4);haloG.setAttribute('col',new THREE.BufferAttribute(haloCol,4));
const halo=new THREE.Points(haloG,new THREE.ShaderMaterial({uniforms:haloUni,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,vertexShader:'attribute vec4 col;varying vec4 vC;uniform float night;void main(){vC=col;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=clamp(1.15*700./-mv.z,2.,34.);gl_Position=projectionMatrix*mv;}',fragmentShader:'uniform float night;varying vec4 vC;void main(){float d=length(gl_PointCoord-.5)*2.;float a=pow(max(0.,1.-d),2.2);gl_FragColor=vec4(vC.rgb,a*vC.a*(.22+.5*night));}'}));halo.frustumCulled=false;scene.add(halo);
const LAMPC=[[0xff2412,0x240604],[0xffb000,0x241800],[0x00e08a,0x03201a]],LAMPH=[[1,.12,.06],[1,.68,0],[0,.9,.5]];let lastSig='';
function pedSt(axis,t){return sigState(axis,t)==='r'?(ttg(axis,t)>=15?'w':'f'):'h'}
function updateSignals(t){const sz=sigState('z',t),sx=sigState('x',t),pz=pedSt('z',t),px=pedSt('x',t),fl=Math.floor(t*2)%2,key=sz+sx+pz+px+fl;if(key===lastSig)return;lastSig=key;const c=new THREE.Color();
 lampMeta.forEach((m,i)=>{const st=m.axis==='z'?sz:sx,on=(st==='r'&&m.kind===0)||(st==='y'&&m.kind===1)||(st==='g'&&m.kind===2);c.set(LAMPC[m.kind][on?0:1]);lampIM.setColorAt(i,c);const h=LAMPH[m.kind];haloCol[i*4]=h[0];haloCol[i*4+1]=h[1];haloCol[i*4+2]=h[2];haloCol[i*4+3]=on?1:0});lampIM.instanceColor.needsUpdate=true;haloG.attributes.col.needsUpdate=true;
 pedMeta.forEach((m,i)=>{const s=m.axis==='z'?pz:px,walk=s==='w',hand=s==='h'||(s==='f'&&fl);pedHand.setColorAt(i,c.set(hand?0xff6a10:0x120800));pedWalk.setColorAt(i,c.set(walk?0xf2f8ff:0x0a0c10))});pedHand.instanceColor.needsUpdate=pedWalk.instanceColor.needsUpdate=true}

// ===== BUILDINGS =====
const ACC={};['stucco','brick','glass','concrete','shop','warehouse','roof'].forEach(s=>ACC[s]={p:[],n:[],u:[],c:[]});
const SG=[];            // sign geometry (atlas)
const FOOT=[];          // footprints
const PARK=[];          // parking spots {x,z,ry,y}
const ROOFSURF=[];
const TINTS={stucco:['#e8dcc0','#d9b99a','#c9d4c0','#e5c2c0','#cfd8dc','#e4d2a3','#d1a98a','#f0e6d2','#c5d5d2'],brick:['#b5654a','#9c5a45','#c07a5a','#a85a48'],concrete:['#bdbab2','#a6a8aa','#c8c0b4','#d0cdc5'],glass:['#cfe8f0','#b8d8e0','#e2eef2','#aacfd8'],warehouse:['#b8bcb8','#c9c2a8','#a8b4b8','#c8a898']};
function wall(style,ax,az,bx,bz,y0,y1,col,tileH){const A=ACC[style],rx=bx-ax,rz=bz-az,len=Math.hypot(rx,rz),nx=-rz/len,nz=rx/len,u0=ri(0,3)/4,u1=u0+len/(4*BAY),v1=(y1-y0)/tileH,c=new THREE.Color(col);
 const V=[[ax,y0,az,u0,0],[bx,y0,bz,u1,0],[bx,y1,bz,u1,v1],[ax,y0,az,u0,0],[bx,y1,bz,u1,v1],[ax,y1,az,u0,v1]];
 for(const v of V){A.p.push(v[0],v[1],v[2]);A.n.push(nx,0,nz);A.u.push(v[3],v[4]);A.c.push(c.r,c.g,c.b)}}
function roofQuad(x0,z0,x1,z1,y,col){const A=ACC.roof,c=new THREE.Color(col);const V=[[x0,z1,0,0],[x1,z1,1,0],[x1,z0,1,1],[x0,z1,0,0],[x1,z0,1,1],[x0,z0,0,1]];for(const v of V){A.p.push(v[0],y,v[1]);A.n.push(0,1,0);A.u.push(v[2]*(x1-x0)/4,v[3]*(z1-z0)/4);A.c.push(c.r,c.g,c.b)}}
function boxWalls(style,cx,cz,w,d,y0,y1,col,tileH,skip){const x0=cx-w/2,x1=cx+w/2,z0=cz-d/2,z1=cz+d/2;
 if(skip!==0)wall(style,x0,z1,x1,z1,y0,y1,col,tileH);if(skip!==1)wall(style,x1,z1,x1,z0,y0,y1,col,tileH);if(skip!==2)wall(style,x1,z0,x0,z0,y0,y1,col,tileH);if(skip!==3)wall(style,x0,z0,x0,z1,y0,y1,col,tileH)}
const FR=[[0,1],[1,0],[0,-1],[-1,0]]; // front dir (0:+z,1:+x,2:-z,3:-x)
function awning(cx,cz,w,front,y,col){const [fx,fz]=FR[front],ry=front===0?0:front===1?Math.PI/2:front===2?Math.PI:-Math.PI/2,n=Math.max(2,Math.round(w/1.6));
 for(let k=0;k<n;k++){const t=(k+.5)/n*w-w/2,px=cx+(fz!==0?t:0)+fx*.9,pz=cz+(fx!==0?t:0)+fz*.9;PG.push(G(box(w/n,.06,1.9),k%2?'#f2eee4':col,px,y,pz,0,ry,0,1,1,1));}
 // tilt: approximate by adding front valance
 const px=cx+fx*1.85,pz=cz+fz*1.85;PG.push(G(box(fz!==0?w:.06,.35,fx!==0?w:.06),col,px,y-.18,pz))}
function building(cx,cz,w,d,floors,style,front,opt={}){
 const tint=pick(TINTS[style]||TINTS.stucco),shop=!!opt.shop&&front>=0,gh=shop?4.5:0,H=(shop?4.5+(floors-1)*FLR:floors*FLR),yb=opt.y0||0;
 const x0=cx-w/2,x1=cx+w/2,z0=cz-d/2,z1=cz+d/2,sides=[[x0,z1,x1,z1],[x1,z1,x1,z0],[x1,z0,x0,z0],[x0,z0,x0,z1]];
 return finishBuilding(cx,cz,w,d,floors,style,front,opt,tint,shop,gh,H,yb,sides)}
function finishBuilding(cx,cz,w,d,floors,style,front,opt,tint,shop,gh,H,yb,sides){
  sides.forEach((s,i)=>{if(shop&&i===front){wall('shop',s[0],s[1],s[2],s[3],yb,yb+4.5,'#ffffff',4.5);wall(style,s[0],s[1],s[2],s[3],yb+4.5,yb+H,tint,4*FLR)}else wall(style,s[0],s[1],s[2],s[3],yb,yb+H,tint,4*FLR)});
 roofQuad(cx-w/2,cz-d/2,cx+w/2,cz+d/2,yb+H,'#6b6862');
 const hy=yb+H,pc=style==='glass'?'#7f8b92':'#cfc9bc';
 PG.push(G(box(w+.5,.5,.4),pc,cx,hy+.25,cz+d/2),G(box(w+.5,.5,.4),pc,cx,hy+.25,cz-d/2),G(box(.4,.5,d),pc,cx+w/2,hy+.25,cz),G(box(.4,.5,d),pc,cx-w/2,hy+.25,cz));
 if(style!=='glass')PG.push(G(box(w+.6,.35,d+.6),pc,cx,hy-.2,cz));

 // ---- architectural relief (plinth, string courses, quoins, balconies, window AC) ----
 const rich=(style==='stucco'||style==='brick'||style==='concrete'),lite=(c,f)=>{const q=new THREE.Color(c);q.offsetHSL(0,0,f);return '#'+q.getHexString()},tcol=lite(tint,.08);
 if(rich&&!shop&&yb===0)PG.push(G(box(w+.3,.8,d+.3),'#6f6a62',cx,.4,cz));
 if(rich&&floors>=3){for(let f=2;f<floors;f+=(floors>6?3:2)){const yy=yb+(shop?4.5:0)+(f-(shop?1:0))*FLR;if(yy<hy-1)PG.push(G(box(w+.22,.28,d+.22),tcol,cx,yy,cz))}}
 if(style!=='glass'&&style!=='warehouse')for(const[sx,sz] of[[-1,-1],[1,-1],[1,1],[-1,1]])PG.push(G(box(.55,H,.55),tcol,cx+sx*(w/2+.02),yb+H/2,cz+sz*(d/2+.02)));
 if(!shop&&front>=0&&floors>=3&&style==='stucco'&&rnd()<.75){const s=sides[front],rx=s[2]-s[0],rz=s[3]-s[1],len=Math.hypot(rx,rz),ux=rx/len,uz=rz/len,nx=-uz,nz=ux,ry=Math.atan2(nx,nz);
  for(let m=0;m<Math.floor(len/BAY);m+=2)for(let f=1;f<floors;f++){const t=(m+.5)*BAY,px=s[0]+ux*t+nx*.6,pz=s[1]+uz*t+nz*.6,py=yb+f*FLR+.05;
   PG.push(G(box(2.6,.14,1.2),'#a9a59b',px,py,pz,0,ry),G(box(2.62,.05,.06),'#23262a',px+nx*.58,py+1.0,pz+nz*.58,0,ry),G(box(.06,.05,1.2),'#23262a',px+ux*1.28,py+1.0,pz+uz*1.28,0,ry),G(box(.06,.05,1.2),'#23262a',px-ux*1.28,py+1.0,pz-uz*1.28,0,ry),G(box(2.62,.04,.05),'#23262a',px+nx*.58,py+.16,pz+nz*.58,0,ry));
   for(let q=0;q<=12;q++){const t2=-1.25+q*.208;PG.push(G(box(.025,.86,.025),'#23262a',px+ux*t2+nx*.58,py+.58,pz+uz*t2+nz*.58,0,ry))}
   for(let q=1;q<5;q++){const t3=-.58+q*.24;for(const sg of[-1,1])PG.push(G(box(.025,.86,.025),'#23262a',px+ux*1.28*sg+nx*t3,py+.58,pz+uz*1.28*sg+nz*t3,0,ry))}}}
 if(style!=='glass'&&style!=='warehouse'){const y0=yb+(shop?4.5:0),rows=Math.floor((H-(shop?4.5:0))/FLR);sides.forEach((s,si)=>{if(shop&&si===front)return;const rx=s[2]-s[0],rz=s[3]-s[1],len=Math.hypot(rx,rz),ux=rx/len,uz=rz/len,nx=-uz,nz=ux,ry=Math.atan2(nx,nz);
   for(let m=0;m<Math.floor(len/BAY);m++)for(let r=0;r<rows;r++)if(rnd()<.06){const t=(m+.5)*BAY,bx=s[0]+ux*t+nx*.3,bz=s[1]+uz*t+nz*.3,by=y0+r*FLR+FLR*.42,A=(g,c,lx,ly,lz)=>PG.push(G(g,c,bx+ux*lx+nx*lz,by+ly,bz+uz*lx+nz*lz,0,ry));
    A(box(.86,.52,.5),'#d4d6d6',0,0,0);A(box(.88,.05,.52),'#bfc2c2',0,.27,0);A(box(.7,.34,.04),'#2a2d30',0,-.02,.27);for(let q=0;q<6;q++)A(box(.66,.018,.05),'#9a9ea2',0,-.15+q*.062,.29);A(box(.14,.08,.03),'#8a9096',.3,.2,.27);A(box(.05,.05,.05),'#4a8fd0',.34,.2,.29);A(box(.7,.04,.4),'#8a8d90',0,-.3,.05);A(box(.04,.18,.05),'#777',-.3,-.4,.2);A(box(.04,.18,.05),'#777',.3,-.4,.2);A(cyl(.015,.015,.3,6),'#999',-.38,-.38,.0)}})}
 FOOT.push({x:cx,z:cz,w,d,h:H});
 // rooftop clutter
 {const cr=addCrown(cx,cz,w,d,hy,style,floors,opt,tint,front);if(cr.covered){if(cr.w>=4&&cr.d>=4)roofDetail(cx,cz,cr.w,cr.d,cr.y,style,floors,front)}else roofDetail(cx,cz,w,d,hy,style,floors,front);if(!opt.sub)addPiers(cx,cz,w,d,yb,H,style,tint)}
 if(shop){const [fx,fz]=FR[front],L=fz!==0?w:d,col=pick(['#c0392b','#2e86ab','#d9941c','#1e7a4a','#7d3c98','#34495e']),ax=cx+fx*(w/2),az=cz+fz*(d/2);
  const bx=fx!==0?ax:cx,bz=fz!==0?az:cz;awning(bx-fx*.9,bz-fz*.9,L-1,front,3.7+yb,col);
  const ry=front===0?0:front===1?Math.PI/2:front===2?Math.PI:-Math.PI/2;
  const sg=G(signQuad(ri(0,31),3.4,1.7,0,0,0,0),null,bx+fx*.05+(fz!==0?rr(-L/3,L/3):0),yb+6.4,bz+fz*.05+(fx!==0?rr(-L/3,L/3):0),0,ry,0);SG.push(sg);
  const sx=bx+(fz!==0?rr(-L/2+1,L/2-1):0),sz=bz+(fx!==0?rr(-L/2+1,L/2-1):0);// blade sign perpendicular
  PG.push(G(box(.08,.08,1.3),'#333',sx+fx*.65*0,yb+5.4,sz,0,0,0));SG.push(G(signQuad(ri(0,31),1.5,.75,0,0,0,0),null,sx+fx*.7,yb+5.2,sz+fz*.7,0,ry,0));
  // AC unit on wall, drain pipe
  PG.push(G(cyl(.05,.05,H,6),'#8d8a82',bx+(fz!==0?w/2-.1:0)+fx*.1,yb+H/2,bz+(fx!==0?d/2-.1:0)+fz*.1));
  // graffiti decal (low) & trash near doors handled by props
 }
 if(style==='brick'&&floors>=3&&rnd()<.7){const s=(front+1+ri(0,1)*2)%4,[fx,fz]=FR[s],L=fz!==0?w:d;// fire escape
  const px=cx+fx*(w/2+.45),pz=cz+fz*(d/2+.45),ry=Math.atan2(fx,fz);const off=rr(-L/4,L/4);
  for(let f=1;f<floors;f++){const yy=yb+(shop?4.5:0)+(f-(shop?1:0))*FLR;if(yy>hy-1)break;PG.push(G(box(2.6,.08,.9),'#25282b',px+(fz!==0?off:0),yy,pz+(fx!==0?off:0),0,ry),G(box(2.6,.7,.04),'#2c2f32',px+fx*.4+(fz!==0?off:0),yy+.4,pz+fz*.4+(fx!==0?off:0),0,ry),G(box(.8,.06,2.5),'#25282b',px+(fz!==0?off+1:0),yy+FLR/2,pz+(fx!==0?off+1:0),0,ry,.0))}}
 if(opt.bill||rnd()<.14){const bx=cx+rr(-w/4,w/4),bz=cz+rr(-d/4,d/4),ry=(front%2===0)?0:Math.PI/2,bw=7,bh=3.5;
  PG.push(G(box(.25,3.2,.25),'#4a4d50',bx-2.5,hy+1.6,bz),G(box(.25,3.2,.25),'#4a4d50',bx+2.5,hy+1.6,bz));PG.push(G(box(bw+.4,bh+.4,.3),'#2b2d30',bx,hy+4.2,bz,0,ry));
  const i1=ri(0,31);SG.push(G(signQuad(i1,bw,bh,0,0,0,0),null,bx+Math.sin(ry)*.2*0,hy+4.2,bz+.17,0,0,0));SG.push(G(signQuad(ri(0,31),bw,bh,0,0,0,0),null,bx,hy+4.2,bz-.17,0,Math.PI,0));
  PG.push(G(box(.2,.2,1),'#222',bx-2,hy+6.4,bz+.5),G(box(.2,.2,1),'#222',bx+2,hy+6.4,bz+.5))}
 return H}
function tower(cx,cz,w,d,floors){building(cx,cz,w+6,d+6,2,'concrete',-1,{noCrown:1});building(cx,cz,w,d,floors,pick(['glass','glass','glass','concrete']),-1,{y0:2*FLR,tier:0,force:1})}
function ringLots(bi,bj,o){// o:{dep,floors:[a,b],styles:[...],shop:bool}
 const cxB=bc(bi),czB=bc(bj),IN=B/2-SW,dep=o.dep;
 const sides=[{front:2,len:2*IN,cx:()=>0,cz:()=>-IN+dep/2,hor:true},{front:0,len:2*IN,cx:()=>0,cz:()=>IN-dep/2,hor:true},{front:3,len:2*IN-2*dep,cx:()=>-IN+dep/2,cz:()=>0,hor:false},{front:1,len:2*IN-2*dep,cx:()=>IN-dep/2,cz:()=>0,hor:false}];
 for(const s of sides){const bays=Math.floor(s.len/BAY),tot=bays*BAY;let pos=-tot/2,left=bays;
  while(left>0){let nb=pick([2,3,3,4,5]);if(nb>left||left-nb===1)nb=left;const lw=nb*BAY,mid=pos+lw/2;
   const style=pick(o.styles),fl=ri(o.floors[0],o.floors[1])+(rnd()<.14?ri(3,9):0),w=s.hor?lw:dep,dd=s.hor?dep:lw,x=cxB+(s.hor?mid:s.cx()),z=czB+(s.hor?s.cz():mid);
   building(x,z,w,dd,fl,style,s.front,{shop:o.shop&&style!=='warehouse',bill:rnd()<o.bill});pos+=lw;left-=nb}}
 const ci=IN-dep;return{x:cxB,z:czB,hw:ci}}

// ===== REALISTIC AWNINGS + MARKET STALLS =====
const hexC=h=>{const c=new THREE.Color(h);return[c.r,c.g,c.b]};
function fabricPanel(w,D,y0,drop,cA,cB,opt={}){const seg=opt.seg||.28,nu=Math.max(2,Math.round(w/seg)),nd=5,rib=opt.rib||1.1,A=hexC(cA),Bc=hexC(cB),P=[],C=[];
 const pt=(u,t)=>{const ph=((u+w/2)/rib),fr=ph-Math.floor(ph),sag=-(opt.sag||.05)*Math.sin(Math.PI*fr)*Math.sin(Math.PI*Math.min(1,t*1.05)),bulge=(opt.bulge||0)*Math.sin(Math.PI*t);return[u,y0-drop*t+sag,D*t+bulge]};
 const shade=(u,t)=>{const ph=((u+w/2)/rib),fr=ph-Math.floor(ph);return .82+.18*Math.sin(Math.PI*fr)*(1-.4*t)-.06*t};
 for(let b=0;b<nu;b++){const col=(b%2)?Bc:A;for(let a=0;a<nd;a++){const u0=-w/2+w*b/nu,u1=-w/2+w*(b+1)/nu,t0=a/nd,t1=(a+1)/nd,p00=pt(u0,t0),p10=pt(u1,t0),p01=pt(u0,t1),p11=pt(u1,t1);
  for(const[v,u,t] of[[p00,u0,t0],[p01,u0,t1],[p10,u1,t0],[p10,u1,t0],[p01,u0,t1],[p11,u1,t1]]){P.push(...v);const s=shade(u,t)*(1+((b*7+a*3)%5-2)*.012);C.push(col[0]*s,col[1]*s,col[2]*s)}}}
 // scalloped valance
 if(opt.valance!==false){const vh=opt.vh||.3,yf=y0-drop,e=pt(0,1)[1];for(let b=0;b<nu;b++){const col=(b%2)?Bc:A,u0=-w/2+w*b/nu,u1=-w/2+w*(b+1)/nu,um=(u0+u1)/2,q0=pt(u0,1),q1=pt(u1,1),qm=pt(um,1);
   const V=[[q0[0],q0[1],q0[2]],[q0[0],q0[1]-vh*.8,q0[2]+.02],[qm[0],qm[1]-vh,qm[2]+.03],[q1[0],q1[1]-vh*.8,q1[2]+.02],[q1[0],q1[1],q1[2]]];const tri=[[0,1,4],[1,3,4],[1,2,3]];
   tri.forEach(tr=>tr.forEach(k=>{P.push(...V[k]);const s=.8+(k===0||k===4?.14:k===2?-.02:.04);C.push(col[0]*s,col[1]*s,col[2]*s)}))}}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(P,3));g.setAttribute('color',new THREE.Float32BufferAttribute(C,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(P.length/3*2),2));g.computeVertexNormals();return g}
function rod(a,b,r,hex){const d=b.clone().sub(a),L=d.length(),m=a.clone().add(b).multiplyScalar(.5),q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()),e=new THREE.Euler().setFromQuaternion(q);return G(new THREE.CylinderGeometry(r,r,L,6),hex,m.x,m.y,m.z,e.x,e.y,e.z)}
function awning(cx,cz,w,front,y,col){const [fx,fz]=FR[front],ry=Math.atan2(fx,fz),x0=cx+fx*.9,z0=cz+fz*.9,D=rr(1.55,1.95),drop=rr(.55,.75),cB=pick(['#f4efe2','#ece6d6','#e9e2cf']);
 const out=[];const fp=fabricPanel(w,D,0,drop,col,cB,{sag:.045,rib:1.1,vh:.28});out.push(fp);
 const V3=(x,y,z)=>new THREE.Vector3(x,y,z),nr=Math.max(2,Math.round(w/1.1));
 for(let k=0;k<=nr;k++){const u=-w/2+.1+(w-.2)*k/nr;out.push(rod(V3(u,.06,0),V3(u,-drop-.02,D),.014,'#34373a'),G(box(.06,.14,.05),'#2c2e30',u,.03,-.01))}
 out.push(rod(V3(-w/2,-drop-.03,D),V3(w/2,-drop-.03,D),.016,'#34373a'),rod(V3(-w/2,.08,-.01),V3(w/2,.08,-.01),.02,'#2c2e30'));
 out.forEach(g=>{PG.push(place(G(g,null,0,y,0),x0,0,z0,ry))})}
// ----- market stall -----
const FRUIT_C=['#cf2a1c','#e8821c','#7ab02c','#e8cd2c','#7a2a58','#c8381c'];
function pile(cx,cy,cz,w,d,r,hex,out){const nx=Math.max(1,Math.floor(w/(r*1.9))),nz=Math.max(1,Math.floor(d/(r*1.9)));for(let l=0;l<2;l++)for(let a=0;a<nx-l;a++)for(let b=0;b<nz-l;b++){const jx=rr(-.012,.012),jz=rr(-.012,.012);out.push(G(new THREE.IcosahedronGeometry(r*rr(.92,1.08),1),hex,cx-w/2+r+(a+l*.5)*r*1.9+jx,cy+r*(1+l*.8),cz-d/2+r+(b+l*.5)*r*1.9+jz))}}
function crate(cx,cy,cz,w,d,h,out,fruit){const wood='#9a7448';out.push(G(box(w,.02,d),'#7a5a38',cx,cy+.01,cz));for(const[sx,sz,ww,dd] of[[0,1,w,.02],[0,-1,w,.02],[1,0,.02,d],[-1,0,.02,d]])for(const yy of[.25,.6,.92])out.push(G(box(ww,.06,dd),wood,cx+sx*(w/2-.01),cy+h*yy,cz+sz*(d/2-.01)));
 for(const sx of[-1,1])for(const sz of[-1,1])out.push(G(box(.025,h,.025),'#6a5030',cx+sx*(w/2-.012),cy+h/2,cz+sz*(d/2-.012)));
 if(fruit)pile(cx,cy+.02,cz,w-.05,d-.05,rr(.04,.058),fruit,out)}
function marketStall(x,z,ry,col){const out=[],cB=pick(['#f4efe2','#e8dfc8']),W=3.4,Dp=3.0,eave=2.25,ridge=2.8;
 const poleC='#7d8286',V3=(a,b,c)=>new THREE.Vector3(a,b,c);
 for(const sx of[-1,1])for(const sz of[-1,1])out.push(rod(V3(sx*W/2,0,sz*Dp/2),V3(sx*W/2,eave,sz*Dp/2),.025,poleC),G(cyl(.045,.045,.03,8),'#555',sx*W/2,.015,sz*Dp/2));
 for(const sx of[-1,1])out.push(rod(V3(sx*W/2,eave,-Dp/2),V3(sx*W/2,ridge,0),.018,poleC),rod(V3(sx*W/2,ridge,0),V3(sx*W/2,eave,Dp/2),.018,poleC));
 out.push(rod(V3(-W/2-.1,ridge,0),V3(W/2+.1,ridge,0),.022,poleC));
 for(const sz of[-1,1])out.push(rod(V3(-W/2,eave,sz*Dp/2),V3(W/2,eave,sz*Dp/2),.018,poleC));
 // canopy: two slopes
 const front=fabricPanel(W+.3,Dp/2+.25,0,ridge-eave+.04,col,cB,{sag:.07,rib:1.0,vh:.3,bulge:.06}),back=fabricPanel(W+.3,Dp/2+.25,0,ridge-eave+.04,col,cB,{sag:.07,rib:1.0,vh:.3,bulge:.06,valance:true});
 out.push(G(front,null,0,ridge,0,0,0,0));out.push(G(back,null,0,ridge,0,0,Math.PI,0));
 // counter
 const cz0=Dp/2-.55;out.push(G(box(W-.3,.9,.8),'#7a5a3c',0,.45,cz0),G(box(W-.2,.06,.9),'#b08a58',0,.93,cz0));
 for(let k=0;k<9;k++)out.push(G(box(W-.2,.01,.09),k%2?'#a98150':'#b78e5a',0,.965,cz0-.4+k*.1));
 const cl=pick(['#e8e2d2','#c0392b','#2e86ab','#d8c070']);for(let k=0;k<7;k++){const x0=-W/2+.4+k*(W-.8)/6;out.push(G(box(.2,.62+Math.sin(k*2.1)*.05,.015),cl,x0,.48,cz0+.4+.02))}
 // produce crates on the counter
 const fr=[pick(FRUIT_C),pick(FRUIT_C),pick(FRUIT_C),pick(FRUIT_C)];for(let k=0;k<3;k++)crate(-W/2+.9+k*.95,.96,cz0,.62,.55,.2,out,fr[k]);
 out.push(G(box(.25,.02,.2),'#222',W/2-.5,.96,cz0-.1),G(box(.06,.18,.06),'#aaa',W/2-.5,1.06,cz0-.1),G(box(.28,.012,.2),'#d8d4c8',W/2-.5,1.18,cz0-.1,-.5));
 // crates on ground & sacks behind
 for(let k=0;k<4;k++)crate(-W/2+.5+k*.75,0,Dp/2+.55+rr(-.05,.05),.6,.5,.34,out,rnd()<.7?pick(FRUIT_C):null);
 for(let k=0;k<3;k++){out.push(G(box(.5,.24,.5),'#8a7050',-W/2+.5+k*.55,.12,-Dp/2+.4));out.push(G(box(.5,.24,.5),'#8a7050',-W/2+.5+k*.55,.36,-Dp/2+.4))}
 const sk=[0,1,2].map(k=>G(new THREE.IcosahedronGeometry(.25,1),'#c8b48a',W/2-.45,.2,-Dp/2+.3+k*.0,0,0,0,1.2,.75,.9));out.push(sk[0]);
 // chalkboard sign + hanging bulbs
 out.push(G(box(.55,.4,.03),'#232826',-W/2+.6,1.55,cz0+.35,-.12),G(box(.58,.43,.02),'#8a6a42',-W/2+.6,1.55,cz0+.34,-.12));for(let k=0;k<4;k++)out.push(G(box(.34-k*.04,.012,.01),'#e8e8e0',-W/2+.6,1.65-k*.07,cz0+.375,-.12));
 for(let k=0;k<8;k++){const t=k/7;out.push(G(new THREE.SphereGeometry(.045,6,5),'#fff0c8',-W/2+.3+t*(W-.6),eave-.18-Math.sin(t*3.14)*.1,Dp/2-.05))}
 out.forEach(g=>PG.push(place(G(g,null,0,0,0),x,TOPY+.02,z,ry)))}

// ===== BUILDING MASSING: setbacks, crowns, piers (NYC / Spider-Man skyline) =====
function frustum(w0,d0,w1,d1,h,hex,x=0,y=0,z=0,ox=0,oz=0){const p=[],a=w0/2,b=d0/2,c=w1/2,e=d1/2;
 const B=[[-a,0,-b],[a,0,-b],[a,0,b],[-a,0,b]],T=[[-c+ox,h,-e+oz],[c+ox,h,-e+oz],[c+ox,h,e+oz],[-c+ox,h,e+oz]];
 const q=(A,Bq,C,D)=>p.push(...A,...Bq,...C,...A,...C,...D);for(let i=0;i<4;i++){const j=(i+1)%4;q(B[j],B[i],T[i],T[j])}q(T[3],T[2],T[1],T[0]);
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.computeVertexNormals();return G(g,hex,x,y,z)}
function dormer(x,y,z,ry,hex){PG.push(G(box(1.1,1.25,.9),'#d8d2c4',x,y+.62,z,0,ry),place(frustum(1.4,1.0,.12,1.0,.6,'#3c4046',0,0,0),x,y+1.25,z,ry),G(box(.7,.8,.05),'#1f2a33',x+Math.sin(ry)*.46,y+.7,z+Math.cos(ry)*.46,0,ry))}
function addCrown(cx,cz,w,d,hy,style,floors,opt,tint,front){
 if(opt.noCrown)return{covered:true,y:hy,w:0,d:0};
 const T=opt.tier||0,stone=pick(['#cfc9b8','#c4bdaa','#d8d2c2','#b8b2a2']),metal=pick(['#8d969b','#a3abaf','#7f8a90','#9aa3a8']),copper='#5f9486',slate='#464b52',sh=Math.min(w,d);
 // ---- setbacks (wedding-cake) ----
 if(floors>=8&&T<2&&w>=9&&d>=9&&rnd()<(T?.5:.62)){const k=.72+rnd()*.1,cw=w*k,cd=d*k,fk=Math.max(3,Math.round(floors*rr(.32,.55))),ox=rr(-1,1)*(w-cw)/2*.55,oz=rr(-1,1)*(d-cd)/2*.55;
  PG.push(G(box(w-.4,.15,.25),'#8f8a80',cx,hy+.6,cz+d/2-.7),G(box(w-.4,.15,.25),'#8f8a80',cx,hy+.6,cz-d/2+.7));
  building(cx+ox,cz+oz,cw,cd,fk,style,-1,{y0:hy,tier:T+1});return{covered:true}}
 const R=rnd();let kind='flat';
 if(style==='glass'){kind=R<.3?'spire':R<.52?'led':R<.66?'sail':R<.74?'dome':'flat'}
 else if(style==='brick'){kind=R<.48?'cornice':R<.72?'mansard':R<.78?'deco':'flat'}
 else if(style==='stucco'){kind=R<.42?'cornice':R<.56?'mansard':R<.62?'dome':R<.68?'pyramid':'flat'}
 else if(style==='concrete'){kind=(floors>=9&&R<.4)?'deco':R<.6?'cornice':R<.66?'pyramid':'flat'}
 if(floors<3||sh<7)kind=kind==='cornice'?'cornice':'flat';
 if(kind==='flat')return{covered:false};
 if(kind==='cornice'){PG.push(G(box(w+1.1,.42,d+1.1),stone,cx,hy+.12,cz),G(box(w+.7,.5,d+.7),stone,cx,hy-.26,cz));
  for(let s=0;s<4;s++){const fx=[0,1,0,-1][s],fz=[1,0,-1,0][s],L=fx?d:w,n=Math.floor(L/1.5);for(let m=0;m<n;m++){const t=-L/2+(m+.5)*L/n;PG.push(G(box(fx?.3:.22,.4,fx?.22:.3),stone,cx+fx*(w/2+.38)+(fx?0:t),hy-.55,cz+fz*(d/2+.38)+(fz?0:t)))}}
  if(front>=0){const[fx,fz]=FR[front];PG.push(G(box(fz?w*.4:.5,1.5,fx?d*.4:.5),stone,cx+fx*(w/2-.1),hy+1.1,cz+fz*(d/2-.1)),G(box(fz?w*.42:.7,.25,fx?d*.42:.7),'#b8b2a2',cx+fx*(w/2-.1),hy+1.9,cz+fz*(d/2-.1)))}return{covered:false}}
 if(kind==='mansard'){const h=2.6;PG.push(frustum(w+.7,d+.7,w*.6,d*.6,h,slate,cx,hy,cz),G(box(w+.8,.3,d+.8),stone,cx,hy+.05,cz));
  for(let s=0;s<4;s++){const fx=[0,1,0,-1][s],fz=[1,0,-1,0][s],L=fx?d:w,n=Math.max(1,Math.floor(L/4.2));for(let m=0;m<n;m++){const t=-L/2+(m+.5)*L/n;dormer(cx+fx*(w/2+.1-.15)+(fx?0:t),hy+.1,cz+fz*(d/2+.1-.15)+(fz?0:t),Math.atan2(fx,fz),stone)}}
  return{covered:true,y:hy+h,w:w*.6,d:d*.6}}
 if(kind==='pyramid'){const h=sh*rr(.9,1.5);PG.push(frustum(w*.92,d*.92,.5,.5,h,copper,cx,hy,cz),G(box(w*.96,.5,d*.96),stone,cx,hy+.1,cz),G(cyl(.05,.12,h*.6,6),'#b8b8b0',cx,hy+h+h*.3,cz),G(cyl(.25,.3,.6,8),copper,cx,hy+h+.1,cz));return{covered:true,y:hy,w:0,d:0}}
 if(kind==='dome'){const r=sh*.32;PG.push(G(cyl(r*1.12,r*1.2,1.2,20),stone,cx,hy+.6,cz),G(sph(r,20,10),copper,cx,hy+1.2,cz,0,0,0,1,.75,1),G(cyl(.05,.1,3,6),'#c9b46a',cx,hy+1.2+r*.75+1.4,cz),G(sph(.22,8,6),'#c9b46a',cx,hy+1.2+r*.75+3,cz));return{covered:false}}
 if(kind==='deco'){let y=hy,sc=.86;const nst=ri(3,4);for(let i=0;i<nst;i++){const hh=rr(3.4,5),ww=w*sc,dd=d*sc;PG.push(G(box(ww,hh,dd),i%2?stone:metal===''?stone:stone,cx,y+hh/2,cz),G(box(ww+.5,.3,dd+.5),'#b0aa9a',cx,y+hh+.1,cz));
   for(const[sx,sz] of[[-1,-1],[1,-1],[1,1],[-1,1]])PG.push(G(box(.5,hh+1.2,.5),'#d8d2c2',cx+sx*ww/2,y+(hh+1.2)/2,cz+sz*dd/2));y+=hh;sc*=.74}
  const sp=rr(10,18);PG.push(G(cyl(.05,.35,sp,8),metal,cx,y+sp/2,cz),G(cyl(.45,.5,.8,8),'#c9b46a',cx,y+.4,cz));if(floors>12)PG.push(G(cyl(.3,.3,.5,8),'#ff2a20',cx,y+sp,cz));return{covered:true,y:hy,w:0,d:0}}
 if(kind==='spire'){const sp=rr(14,30);PG.push(G(cyl(.06,.4,sp,8),metal,cx,hy+sp/2,cz),G(box(w*.18,5,d*.55),'#8f989d',cx,hy+2.5,cz),G(box(w*.55,5,d*.18),'#8f989d',cx,hy+2.5,cz),G(box(w*.35,1.6,d*.35),'#707a80',cx,hy+.8,cz),G(cyl(.3,.3,.5,8),'#ff2a20',cx,hy+sp,cz));for(let k=0;k<3;k++)PG.push(G(box(.6,.1,.6),metal,cx,hy+sp*(.35+k*.22),cz));return{covered:true,y:hy+1.6,w:w*.35,d:d*.35}}
 if(kind==='led'){let y=hy,sc=.9;for(let i=0;i<3;i++){const hh=3.2+i*.4;PG.push(G(box(w*sc,hh,d*sc),i%2?'#b8d4de':'#9fc4d2',cx,y+hh/2,cz),G(box(w*sc+.3,.2,d*sc+.3),metal,cx,y+hh,cz));y+=hh;sc*=.72}PG.push(G(cyl(.05,.2,rr(8,16),6),metal,cx,y+6,cz),G(cyl(.28,.28,.5,8),'#ff2a20',cx,y+11,cz));return{covered:true,y:hy,w:0,d:0}}
 if(kind==='sail'){const H2=rr(7,13);PG.push(G(box(w*.14,H2,d*.8),metal,cx-w*.25,hy+H2/2,cz),G(box(w*.14,H2*.72,d*.7),'#aab3b8',cx+w*.05,hy+H2*.36,cz),G(cyl(.05,.2,H2*.6,6),metal,cx-w*.25,hy+H2+H2*.3,cz));return{covered:true,y:hy,w:w*.4,d:d*.5}}
 return{covered:false}}
function addPiers(cx,cz,w,d,yb,H,style,tint){if(style!=='glass'&&style!=='concrete')return;if(H<24)return;const col=style==='glass'?'#7c8a92':'#b3afa4',n=Math.max(2,Math.floor(w/6.4)),m=Math.max(2,Math.floor(d/6.4));
 for(let i=0;i<=n;i++){const x=cx-w/2+w*i/n;PG.push(G(box(.34,H,.34),col,x,yb+H/2,cz+d/2+.1),G(box(.34,H,.34),col,x,yb+H/2,cz-d/2-.1))}
 for(let i=0;i<=m;i++){const z=cz-d/2+d*i/m;PG.push(G(box(.34,H,.34),col,cx+w/2+.1,yb+H/2,z),G(box(.34,H,.34),col,cx-w/2-.1,yb+H/2,z))}}

// ===== COCONUT PALMS (custom trunk + pinnate fronds + coconuts, wind sway) =====
const swayT={value:0};
function patchSway(mat,H,mode){mat.onBeforeCompile=sh=>{sh.uniforms.uTime=swayT;sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nuniform float uTime;').replace('#include <begin_vertex>','#include <begin_vertex>\nfloat ph=instanceMatrix[3][0]*.7+instanceMatrix[3][2]*.5;\n'+
 (mode==='trunk'?`transformed.x+=sin(uTime*.9+ph)*${(H*.012).toFixed(3)}*pow(clamp(position.y/${H.toFixed(1)},0.,1.2),2.);`:`transformed.x+=sin(uTime*.9+ph)*${(H*.012).toFixed(3)};`+(mode==='crown'?`transformed.y+=sin(uTime*1.9+ph+position.x*.8)*.3*uv.x;transformed.z+=sin(uTime*1.4+ph*1.3+position.x*.6)*.16*uv.x;`:'')))}}
const trunkTex=(()=>{const W=256,H=512,[c,x]=cv(W,H),[b,xb]=cv(W,H);x.fillStyle='#8a7b67';x.fillRect(0,0,W,H);xb.fillStyle='#909090';xb.fillRect(0,0,W,H);
 const rings=30,rh=H/rings;for(let r=0;r<rings;r++){const y=r*rh+rnd()*4;for(let k=0;k<W;k+=2){const th=rh*(.12+.1*Math.sin(k*.11+r)+rnd()*.06);x.fillStyle=`rgba(50,40,30,${.2+rnd()*.15})`;x.fillRect(k,y,2.2,th);xb.fillStyle='#4a4a4a';xb.fillRect(k,y,2.2,th);x.fillStyle=`rgba(210,196,170,${.08+rnd()*.08})`;x.fillRect(k,y+th,2.2,rh*.2);xb.fillStyle='#b4b4b4';xb.fillRect(k,y+th,2.2,rh*.25)}}
 for(let i=0;i<260;i++){const px=rnd()*W,py=rnd()*H;x.fillStyle=`rgba(${rnd()<.5?30:200},${rnd()<.5?24:185},${rnd()<.5?18:160},${.06+rnd()*.12})`;x.fillRect(px,py,rr(.6,1.6),rr(8,38))}
 for(let i=0;i<80;i++){x.fillStyle=`rgba(90,100,60,${.04+rnd()*.07})`;x.beginPath();x.arc(rnd()*W,rnd()*H,rr(4,16),0,7);x.fill()}
 noiseFill(x,W,H,22);const t=tex(c),bt=tex(b,null,false);t.wrapS=THREE.RepeatWrapping;return{map:t,bump:bt}})();
const frondTex=(()=>{const W=512,H=256,[c,x]=cv(W,H);x.clearRect(0,0,W,H);const my=H/2;
 for(const sd of[-1,1])for(let i=0;i<66;i++){const t=i/66,px=14+t*(W-40),len=(1-Math.pow(t,1.5))*(112*(.62+.38*Math.sin(t*2.6+.35)))+10,ang=.82-.34*t,ex=px+Math.cos(ang)*len*.9,ey=my+sd*Math.sin(ang)*len,cx2=px+len*.25,cy2=my+sd*len*.35,v=170+rnd()*70|0;
  x.fillStyle=`rgb(${v},${v},${v})`;x.beginPath();x.moveTo(px,my);x.quadraticCurveTo(cx2,cy2-sd*5.5,ex,ey);x.quadraticCurveTo(cx2+3,cy2+sd*5.5,px+5,my);x.fill();
  x.strokeStyle=`rgb(${v-45},${v-45},${v-45})`;x.lineWidth=.8;x.beginPath();x.moveTo(px+1,my);x.quadraticCurveTo(cx2,cy2,ex,ey);x.stroke()}
 x.strokeStyle='#f0f0f0';x.lineCap='round';x.lineWidth=5.5;x.beginPath();x.moveTo(0,my);x.lineTo(W-26,my);x.stroke();x.lineWidth=3;x.beginPath();x.moveTo(W-26,my);x.lineTo(W-8,my);x.stroke();
 const t=new THREE.CanvasTexture(c);t.anisotropy=8;t.encoding=THREE.sRGBEncoding;return t})();
function makePalm(H,lean,nf,L,r0,seed){
 const S=22,R=12,pos=[],uv=[],idx=[],sw=(rnd()-.5)*.8,cen=t=>[lean*Math.pow(t,1.7)+Math.sin(t*3+seed)*.1*sw*H*.1,H*t,Math.sin(t*2.2+seed)*.12*sw];
 for(let i=0;i<=S;i++){const t=i/S,[cx,cy,cz]=cen(t),rad=r0*(1-.4*t)+r0*.7*Math.exp(-t*H*.9)+r0*.08*Math.sin(t*9+seed);for(let j=0;j<=R;j++){const a=j/R*6.2832,wob=1+.05*Math.sin(a*3+t*8);pos.push(cx+Math.cos(a)*rad*wob,cy,cz+Math.sin(a)*rad*wob);uv.push(j/R,t*H/2.6)}}
 for(let i=0;i<S;i++)for(let j=0;j<R;j++){const a=i*(R+1)+j,b=a+R+1;idx.push(a,b,a+1,b,b+1,a+1)}
 const tg=new THREE.BufferGeometry();tg.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));tg.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));tg.setIndex(idx);tg.computeVertexNormals();
 const[tx,ty,tz]=cen(1),fr=[],nuts=[];
 const frond=(len,pitch,yaw,droop,col0,col1,wid)=>{const g=new THREE.PlaneGeometry(len,len*wid,16,2);g.translate(len/2,0,0);g.rotateX(-Math.PI/2);const p=g.attributes.position,col=new Float32Array(p.count*3),c0=new THREE.Color(col0),c1=new THREE.Color(col1),bend=(rnd()-.5)*.25;
  for(let i=0;i<p.count;i++){const x0=p.getX(i),z0=p.getZ(i),t=x0/len;p.setY(i,len*(.5*t-droop*t*t)-Math.abs(z0)*(.3+.3*t));p.setZ(i,z0*(1-.2*t)+Math.sin(t*3.14)*bend*len);const cc=c0.clone().lerp(c1,Math.min(1,t*1.4));cc.multiplyScalar(.85+.25*(rnd()));col[i*3]=cc.r;col[i*3+1]=cc.g;col[i*3+2]=cc.b}
  g.setAttribute('color',new THREE.BufferAttribute(col,3));g.computeVertexNormals();return G(g,null,tx,ty,tz,0,yaw,pitch)};
 for(let i=0;i<nf;i++){const q=i/nf,yaw=i*2.399+rnd()*.3,cls=q<.2?0:q<.55?1:q<.85?2:3;
  const pitch=[.35,.05,-.38,-.95][cls]+(rnd()-.5)*.25,len=L*[.92,1,.95,.82][cls]*(.9+rnd()*.2),dr=[.7,1.05,1.4,1.9][cls];fr.push(frond(len,pitch,yaw,dr,'#a8b44a','#4a7a2c',.62))}
 for(let i=0;i<3;i++)fr.push(frond(L*.55,1.25+rnd()*.15,rnd()*6.28,.25,'#b8c45a','#6a9a3a',.4));            // young spear fronds
 for(let i=0;i<2+ri(0,2);i++)fr.push(frond(L*.9,-1.15-rnd()*.2,rnd()*6.28,1.3,'#8a6a34','#5a4220',.5));        // dead hanging fronds
 nuts.push(G(sph(.52,12,8),'#6c6a3c',tx,ty-.45,tz,0,0,0,1,1.25,1));nuts.push(G(sph(.3,8,6),'#c9bf6a',tx,ty+.35,tz));
 for(let i=0;i<nf;i++){const yaw=i*2.399;nuts.push(G(cyl(.05,.09,.8,6),'#6a5a34',tx+Math.cos(yaw)*.45,ty-.05,tz-Math.sin(yaw)*.45,0,yaw,-1.2))}
 for(let i=0;i<ri(8,14);i++){const a=rnd()*6.28,rd=rr(.3,.75),gr=rnd()<.7;nuts.push(G(new THREE.SphereGeometry(rr(.13,.17),8,6),gr?pick(['#6f8a34','#7c9440','#5f7a2e']):pick(['#6b4a28','#7a5530']),tx+Math.cos(a)*rd,ty-.95-rnd()*.3,tz+Math.sin(a)*rd,0,0,0,1,1.18,1))}
 return{trunk:tg,crown:merge(fr),nuts:merge(nuts),top:[tx,ty,tz]}}
const PV=[[8.5,1.1,17,3.8,.3],[12.5,2.1,21,4.6,.34],[16,3.0,24,5.2,.37]].map((v,i)=>{const p=makePalm(v[0],v[1],v[2],v[3],v[4],i*3.1);
 const tm=new THREE.MeshStandardMaterial({map:trunkTex.map,bumpMap:trunkTex.bump,bumpScale:1.4,roughness:.95,color:0xcfc6b8});patchSway(tm,v[0],'trunk');
 const fm=new THREE.MeshStandardMaterial({map:frondTex,vertexColors:true,alphaTest:.45,side:THREE.DoubleSide,roughness:.55,metalness:0,envMapIntensity:.7});patchSway(fm,v[0],'crown');
 const nm=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.7});patchSway(nm,v[0],'nut');
 return{...p,tm,fm,nm}});
// broadleaf shrub (leaf cards)
const broadLeaf=(()=>{const W=256,[c,x]=cv(W,W);x.clearRect(0,0,W,W);for(let i=0;i<70;i++){const px=rnd()*W,py=rnd()*W,a=rnd()*6.28,l=rr(26,46),w=l*.42,v=150+rnd()*100|0;x.save();x.translate(px,py);x.rotate(a);x.fillStyle=`rgb(${v},${v},${v})`;x.beginPath();x.moveTo(0,0);x.quadraticCurveTo(l*.5,-w,l,0);x.quadraticCurveTo(l*.5,w,0,0);x.fill();x.strokeStyle=`rgb(${v-60},${v-60},${v-60})`;x.lineWidth=1;x.beginPath();x.moveTo(0,0);x.lineTo(l*.95,0);x.stroke();x.restore()}const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;t.anisotropy=8;return t})();
const shrubGeo=(()=>{const l=[];for(let i=0;i<16;i++){const g=new THREE.PlaneGeometry(1.5,1.2,1,1);g.translate(0,.55,0);const p=g.attributes.position;const c=new THREE.Color(pick(['#3f6a2a','#4c7a30','#5a8a38','#386024','#6a9440']));const col=new Float32Array(p.count*3);for(let k=0;k<p.count;k++){const sh=.75+.45*(p.getY(k)/1.2);col[k*3]=c.r*sh;col[k*3+1]=c.g*sh;col[k*3+2]=c.b*sh}g.setAttribute('color',new THREE.BufferAttribute(col,3));l.push(G(g,null,rr(-.25,.25),rr(0,.3),rr(-.25,.25),rr(-.5,.5),rnd()*6.28,rr(-.4,.4)))}return merge(l)})();
const shrubMat=new THREE.MeshStandardMaterial({map:broadLeaf,vertexColors:true,alphaTest:.5,side:THREE.DoubleSide,roughness:.7});
const PALMS=[],BUSHES=[],TREES=[],JAC=TREES,FRUIT=TREES,GRASSAREAS=[];

// ===== STREET FURNITURE LIBRARY (metal 'm' + painted/plastic 'p' parts, lathe-smoothed) =====
const lathe=(pts,seg=18)=>new THREE.LatheGeometry(pts.map(p=>new THREE.Vector2(p[0],p[1])),seg);
const Mt=(...a)=>['m',G(...a)],Pl=(...a)=>['p',G(...a)];
const prop=parts=>{const m=[],p=[];parts.forEach(([t,g])=>(t==='m'?m:p).push(g));return{m:m.length?merge(m):null,p:p.length?merge(p):null}};
const armG=(()=>{const g=tor(1.5,.055,Math.PI/2,16);g.translate(-1.5,0,0);g.rotateY(Math.PI/2);return g})();
const LIB={
 lamp:prop([Mt(lathe([[0,0],[.27,0],[.27,.1],[.2,.2],[.19,1.0],[.15,1.1],[0,1.1]]),'#5d6267'),Mt(cyl(.075,.14,6.4,14),'#6b7075',0,4.3,0),Mt(box(.14,.36,.03),'#4a4f54',0,.65,.2),Mt(sph(.09,10,8),'#6b7075',0,7.5,0),Mt(armG,'#6b7075',0,7.4,0),
  Mt(box(.5,.14,1.0),'#585d62',0,8.98,2.2),Mt(sph(.32,14,8),'#666b70',0,9.02,2.2,0,0,0,1.05,.42,2.2),Mt(box(.12,.1,.2),'#4a4f54',0,8.9,1.55)]),
 bin:prop([Pl(lathe([[0,0],[.3,0],[.34,.04],[.355,.9],[.38,.93],[.38,1.0],[.3,1.02],[0,1.02]]),'#2f4a38'),Pl(lathe([[.0,1.12],[.2,1.1],[.35,1.03],[.36,1.0]]),'#26392d'),Pl(box(.34,.2,.04),'#0e0e0e',0,.95,.36),Mt(tor(.355,.012,6.28,24),'#8a8f93',0,.3,0,Math.PI/2),Mt(tor(.37,.012,6.28,24),'#8a8f93',0,.78,0,Math.PI/2),Mt(cyl(.025,.025,.1,6),'#8a8f93',0,1.16,0)]),
 cart:prop([Pl(cyl(.36,.28,.98,4),'#2f5d3a',0,.57,0,0,Math.PI/4,0,1,1,.78),Pl(box(.74,.06,.66),'#244a2e',0,1.1,0),Pl(box(.2,.05,.14),'#1b1b1b',0,1.15,.28),Mt(cyl(.085,.085,.06,12),'#222',-.26,.09,-.28,0,0,Math.PI/2),Mt(cyl(.085,.085,.06,12),'#222',.26,.09,-.28,0,0,Math.PI/2),Mt(cyl(.02,.02,.64,6),'#333',0,1.08,-.35,0,0,Math.PI/2)]),
 cartb:prop([Pl(cyl(.36,.28,.98,4),'#244f7e',0,.57,0,0,Math.PI/4,0,1,1,.78),Pl(box(.74,.06,.66),'#1d3f66',0,1.1,0),Mt(cyl(.085,.085,.06,12),'#222',-.26,.09,-.28,0,0,Math.PI/2),Mt(cyl(.085,.085,.06,12),'#222',.26,.09,-.28,0,0,Math.PI/2),Mt(cyl(.02,.02,.64,6),'#333',0,1.08,-.35,0,0,Math.PI/2)]),
 dump:prop([Pl(box(2.2,1.05,1.15),'#2c5236',0,.85,0),...[...Array(5)].map((_,i)=>Pl(box(.05,1.0,1.2),'#234429',-.9+i*.45,.85,0)),Pl(box(2.3,.06,.6),'#1c3322',0,1.4,-.3,.12),Pl(box(2.3,.06,.6),'#1c3322',0,1.4,.3,-.12),Pl(box(2.22,.1,.04),'#d8c040',0,.5,.59),Pl(box(2.22,.1,.04),'#d8c040',0,.5,-.59),Mt(cyl(.1,.1,.08,10),'#1a1a1a',-.9,.12,.4,0,0,Math.PI/2),Mt(cyl(.1,.1,.08,10),'#1a1a1a',.9,.12,.4,0,0,Math.PI/2),Mt(box(2.2,.18,1.1),'#3b3f42',0,.22,0)]),
 hydr:prop([Pl(lathe([[0,0],[.19,0],[.19,.05],[.145,.08],[.14,.52],[.175,.57],[.175,.66],[.12,.76],[.05,.81],[0,.81]]),'#a3211b'),Mt(cyl(.07,.07,.4,12),'#b08a3a',0,.4,0,0,0,Math.PI/2),Mt(cyl(.085,.085,.06,12),'#b08a3a',.22,.4,0,0,0,Math.PI/2),Mt(cyl(.085,.085,.06,12),'#b08a3a',-.22,.4,0,0,0,Math.PI/2),Mt(cyl(.1,.1,.2,12),'#b08a3a',0,.42,.17,Math.PI/2),Mt(cyl(.115,.115,.05,12),'#b08a3a',0,.42,.29,Math.PI/2),Mt(cyl(.05,.05,.07,6),'#9a7a30',0,.86,0)]),
 bench:prop([...[...Array(7)].map((_,i)=>Pl(box(1.8,.035,.065),'#7b5636',0,.47+(i<4?0:0),i*.1-.3)).slice(0,4),...[0,1,2].map(i=>Pl(box(1.8,.09,.03),'#7b5636',0,.62+i*.14,-.36,-.18)),Mt(box(.05,.5,.5),'#27292b',-.82,.25,-.02),Mt(box(.05,.5,.5),'#27292b',.82,.25,-.02),Mt(box(.05,.5,.05),'#27292b',-.82,.72,-.37,-.18),Mt(box(.05,.5,.05),'#27292b',.82,.72,-.37,-.18),Mt(box(.05,.05,.4),'#27292b',-.82,.68,.0),Mt(box(.05,.05,.4),'#27292b',.82,.68,.0)]),
 mail:prop([Pl(box(.6,.62,.5),'#27498a',0,.74,0),Pl(cyl(.3,.3,.5,18),'#27498a',0,1.05,0,Math.PI/2,0,Math.PI/2),Mt(box(.16,.06,.01),'#ccc',0,1.0,.26),Mt(box(.5,.1,.04),'#cfcfcf',0,.64,.26),Mt(box(.08,.42,.08),'#333',-.22,.21,0),Mt(box(.08,.42,.08),'#333',.22,.21,0)]),
 meter:prop([Mt(cyl(.035,.035,1.05,10),'#585c60',0,.52,0),Mt(lathe([[0,0],[.095,0],[.11,.14],[.08,.26],[0,.28]]),'#6a6e72',0,1.05,0),Pl(box(.12,.07,.02),'#16241c',0,1.2,.1),Mt(box(.02,.12,.02),'#222',0,1.14,.11)]),
 bollard:prop([Pl(lathe([[0,0],[.1,0],[.1,.8],[.075,.9],[0,.92]]),'#d6a21c'),Mt(cyl(.103,.103,.06,14),'#e8e8e0',0,.7,0),Mt(cyl(.12,.12,.04,14),'#555',0,.02,0)]),
 news:prop([Pl(box(.52,.82,.44),'#b8322a',0,.9,0),Pl(box(.46,.34,.02),'#d8d2c0',0,1.05,.23),Pl(box(.54,.06,.46),'#8a241e',0,1.34,0),Mt(box(.05,.5,.05),'#333',-.2,.25,-.15),Mt(box(.05,.5,.05),'#333',.2,.25,-.15),Mt(box(.05,.5,.05),'#333',-.2,.25,.15),Mt(box(.05,.5,.05),'#333',.2,.25,.15),Mt(box(.14,.1,.02),'#aaa',0,.75,.23)]),
 crate:prop([Pl(box(.62,.4,.46),'#b79463',0,.2,0),Pl(box(.1,.402,.462),'#cdbf9a',0,.2,0),Pl(box(.18,.1,.01),'#efefe8',.15,.25,.235),Pl(box(.5,.34,.4),'#a98650',.05,.57,.02,0,.35,0),Pl(box(.09,.342,.402),'#c4b690',.05,.57,.02,0,.35,0),Pl(box(.4,.3,.34),'#bd9c68',-.1,.89,0,0,-.2,0)]),
 wcrate:prop([...[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>Pl(box(.05,.58,.05),'#8a6a42',a*.33,.3,b*.33)),...[0,1,2,3].flatMap(i=>[Pl(box(.72,.11,.025),'#9a7a50',0,.12+i*.15,.35),Pl(box(.72,.11,.025),'#9a7a50',0,.12+i*.15,-.35),Pl(box(.025,.11,.72),'#9a7a50',.35,.12+i*.15,0),Pl(box(.025,.11,.72),'#9a7a50',-.35,.12+i*.15,0)])]),
 bags:prop([...[[0,0,0,.34],[.42,0,.1,.29],[-.12,0,.42,.3],[.1,.34,.14,.24]].map(([x,y,z,r])=>{const g=new THREE.IcosahedronGeometry(r,2),p=g.attributes.position;for(let i=0;i<p.count;i++){const f=1+.18*Math.sin(p.getX(i)*13+p.getZ(i)*9)*Math.sin(p.getY(i)*11+2);p.setXYZ(i,p.getX(i)*f,p.getY(i)*f*.82,p.getZ(i)*f)}g.computeVertexNormals();return Pl(g,pick(['#16171a','#1f2226','#26333a','#e6e6dc']),x,r*.8+y,z)}),Pl(new THREE.ConeGeometry(.07,.16,6),'#111',.0,.62,0)]),
 cone:prop([Pl(cyl(.04,.15,.72,16),'#e45d16',0,.4,0),Pl(cyl(.073,.092,.1,16),'#f0f0ea',0,.48,0),Pl(cyl(.1,.116,.09,16),'#f0f0ea',0,.3,0),Pl(box(.4,.04,.4),'#1c1c1c',0,.02,0)]),
 plant:prop([Pl(lathe([[0,0],[.28,0],[.34,.05],[.4,.5],[.44,.54],[.44,.6],[.36,.58],[.0,.52]]),'#b7653c'),Pl(cyl(.36,.36,.02,14),'#3a2a1c',0,.55,0)]),
 rack:prop([...[-.6,0,.6].flatMap(z=>[Mt(tor(.32,.022,Math.PI,14),'#6a6e72',0,.45,z),Mt(cyl(.022,.022,.45,8),'#6a6e72',-.32,.225,z),Mt(cyl(.022,.022,.45,8),'#6a6e72',.32,.225,z)])]),
 vend:prop([Pl(box(.92,1.85,.82),'#bd2b2b',0,.93,0),Pl(box(.62,1.2,.03),'#1b2630',-.1,1.05,.42),Pl(box(.64,.4,.02),'#f4efe0',-.1,1.78,.42),Pl(box(.2,.5,.02),'#2a2a2a',.34,1.1,.42),Mt(box(.12,.06,.02),'#bbb',.34,.88,.43),Mt(box(.5,.14,.04),'#222',-.1,.2,.42)]),
 barr:prop([...[0,1,2,3,4].flatMap(i=>[Pl(box(.4,.14,.04),i%2?'#e8e4da':'#d9331a',-.8+i*.4,.88,0),Pl(box(.4,.14,.04),i%2?'#d9331a':'#e8e4da',-.8+i*.4,.62,0)]),Mt(box(.06,.95,.06),'#444',-.9,.47,0),Mt(box(.06,.95,.06),'#444',.9,.47,0),Mt(box(.06,.06,.5),'#444',-.9,.03,0),Mt(box(.06,.06,.5),'#444',.9,.03,0)]),
 pallet:prop([...[0,1,2,3,4].map(i=>Pl(box(1.2,.022,.14),'#a98353',0,.16,-.4+i*.2)),...[0,1,2].map(i=>Pl(box(1.2,.022,.14),'#977446',0,.01,-.4+i*.4)),...[0,1,2].flatMap(a=>[0,1,2].map(b=>Pl(box(.14,.12,.14),'#8f6c40',-.5+a*.5,.085,-.4+b*.4)))]),
 cafe:prop([Mt(cyl(.4,.4,.035,20),'#2b2b2d',0,.76,0),Mt(cyl(.03,.03,.76,8),'#444',0,.38,0),Mt(cyl(.22,.24,.03,12),'#444',0,.02,0),...[-.62,.62].flatMap(x=>[Pl(box(.4,.04,.4),'#c9a46a',x,.46,0),Pl(box(.035,.4,.4),'#c9a46a',x+(x<0?-.19:.19),.68,0),Mt(box(.03,.46,.03),'#2b2b2d',x-.17,.23,-.17),Mt(box(.03,.46,.03),'#2b2b2d',x+.17,.23,-.17),Mt(box(.03,.46,.03),'#2b2b2d',x-.17,.23,.17),Mt(box(.03,.46,.03),'#2b2b2d',x+.17,.23,.17)]),Mt(cyl(.025,.025,2.3,8),'#777',.0,1.18,0),Pl(new THREE.ConeGeometry(1.45,.42,14),'#d9d2bf',0,2.4,0)]),
 sandw:prop([Pl(box(.55,.9,.03),'#222a24',-.0,.5,.14,-.22),Pl(box(.55,.9,.03),'#222a24',0,.5,-.14,.22),Pl(box(.46,.7,.02),'#3a4a40',0,.52,.16,-.22),Mt(box(.5,.03,.3),'#555',0,.9,0)])
};
const LISTS={};Object.keys(LIB).forEach(k=>LISTS[k]=[]);LISTS.binW=[];
const LAMPS=[];
function put(k,x,z,ry=0,s=1,y=.17){if(k==='bin'&&rnd()<.4)k='binW';LISTS[k].push({x,y,z,ry,s})}
const propP=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.6,metalness:.05,envMapIntensity:.8}),propM=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.42,metalness:.75,envMapIntensity:1.2});patchDetail(propP,{prop:true});patchDetail(propM,{prop:true});

// ===== PLACEMENT =====
function sidePos(i,j,s,t,o){const cx=bc(i),cz=bc(j),h=B/2;switch(s){case 0:return[cx+t,cz-h+o,0,-1];case 1:return[cx+h-o,cz+t,1,0];case 2:return[cx+t,cz+h-o,0,1];default:return[cx-h+o,cz+t,-1,0]}}
const SIGN2=[];let SG2=[];
function signPlate(idx,w,h,x,y,z,ry,v0=0,v1=1){const g=new THREE.PlaneGeometry(w,h),u=g.attributes.uv,cx=idx%4,cy=Math.floor(idx/4);for(let i=0;i<u.count;i++)u.setXY(i,(cx+u.getX(i))/4,1-(cy+1-(v0+u.getY(i)*(v1-v0)))/3);SG2.push(G(g,null,x,y,z,0,ry,0))}
function postSign(x,z,ry,idx,h=2.5,w=.62,hh=.62,v0=0,v1=1){PG.push(G(cyl(.035,.04,h,8),'#7d8286',x,h/2+.17,z));signPlate(idx,w,hh,x+Math.sin(ry)*.05,h+.17-hh/2+.02,z+Math.cos(ry)*.05,ry,v0,v1)}
function streetDress(i,j){const palmP=IS_MOBILE?.46:.6;
 for(let s=0;s<4;s++){for(let k=0;k<9;k++){const t=-24+k*6,[x,z,ox,oz]=sidePos(i,j,s,t,1.1),ry=Math.atan2(ox,oz);
   if(k===2||k===6)LAMPS.push({x,z,ry,y:.17});
   else if(k!==0&&k!==8){const r=rnd();if(r<palmP){if(rnd()<.12)TREES.push({x,z,y:.17,ry:rnd()*6.28,s:rr(.62,.8),rz:0});else PALMS.push({x,z,y:.17,ry:rnd()*6.28,s:rr(.85,1.25),rz:rr(-.05,.05)})}else if(r<palmP+.14)BUSHES.push({x,y:.17,z,s:rr(.5,.8),ry:rnd()*6});else if(r<palmP+.24)put(pick(['meter','hydr','mail','bollard','news','bin','cart','cartb']),x,z,ry)}
   const [x2,z2]=sidePos(i,j,s,t+rr(-1.5,1.5),rr(2.3,3)),r2=rnd();
   if(r2<.15)put('bench',x2,z2,ry);else if(r2<.28)put('bin',x2,z2,0);else if(r2<.36)put('meter',x2,z2,ry);else if(r2<.43)put('rack',x2,z2,ry+1.57);else if(r2<.5)put('plant',x2,z2,0,rr(.85,1.15));else if(r2<.54)put('vend',x2,z2,ry+Math.PI);else if(r2<.58)put('cafe',x2,z2,rnd()*6.28);
   const [x3,z3]=sidePos(i,j,s,t+rr(-2,2),rr(3.7,4.3)),r3=rnd();
   if(r3<.13)put(rnd()<.5?'crate':'wcrate',x3,z3,rnd()*6,rr(.9,1.25));else if(r3<.25)put('bags',x3,z3,rnd()*6,rr(.9,1.3));else if(r3<.31)put('plant',x3,z3,0,rr(.8,1.2));else if(r3<.36)put('pallet',x3,z3,rnd()*3,1);else if(r3<.4)put('cone',x3,z3,0,1);else if(r3<.44)put('sandw',x3,z3,ry+rr(-.4,.4));else if(r3<.5)put(pick(['cart','cartb']),x3,z3,ry+Math.PI+rr(-.3,.3))}
  const[xd,zd,ox,oz]=sidePos(i,j,s,rr(-15,15),3.6);if(rnd()<.3)put('dump',xd,zd,Math.atan2(ox,oz)+(ox?0:Math.PI/2));
  const[xb,zb]=sidePos(i,j,s,rr(-20,20),5.2);if(rnd()<.18)put('barr',xb,zb,s%2?0:1.57);
  // regulatory signs at curb
  for(let q=0;q<2;q++){const[xs,zs,ox2,oz2]=sidePos(i,j,s,rr(-20,20),.7);if(rnd()<.55)postSign(xs,zs,Math.atan2(ox2,oz2),pick([1,2,2,3]))}
  // pedestrian crossing signs at crosswalk ends
  for(const e of[-1,1]){const[di,dj]=[[0,-1],[1,0],[0,1],[-1,0]][s],ni=i+di,nj=j+dj;if(ni>=0&&ni<N&&nj>=0&&nj<N&&rnd()<.7){const[xs,zs,ox2,oz2]=sidePos(i,j,s,e*27.6,.8);postSign(xs,zs,Math.atan2(ox2,oz2),4,2.6,.7,.7)}}}
 for(const[sx,sz] of[[-1,-1],[1,-1],[1,1],[-1,1]]){const cx=bc(i)+sx*(B/2-1),cz=bc(j)+sz*(B/2-1);put('bin',cx-sx*.9,cz,0);if(rnd()<.6)put('news',cx,cz-sz*.9,Math.atan2(sx,sz))}
 // street-name blades on one corner mast
 {const cx=bc(i)+(B/2-.9),cz=bc(j)+(B/2-.9);PG.push(G(cyl(.05,.06,3.2,8),'#6b7075',cx,1.77,cz));signPlate(8+(i%2),1.5,.3,cx,3.2,cz,0,.32,.66);signPlate(10+(j%2),1.5,.3,cx,2.85,cz,Math.PI/2,.32,.66)}}
for(let i=0;i<N;i++)for(let j=0;j<N;j++)streetDress(i,j);
function buildVeg(){
 const byV=[[],[],[]];PALMS.forEach(p=>byV[p.v!==undefined?p.v:(p.v=rnd()<.28?0:rnd()<.68?1:2)].push(p));
 PV.forEach((pv,vi)=>{const list=byV[vi];if(!list.length)return;const mk=(geo,mat)=>{const m=new THREE.InstancedMesh(geo,mat,list.length),d=new THREE.Object3D();list.forEach((p,i)=>{d.position.set(p.x,p.y,p.z);d.rotation.set(0,p.ry,p.rz||0);d.scale.setScalar(p.s);d.updateMatrix();m.setMatrixAt(i,d.matrix)});m.castShadow=true;m.receiveShadow=true;m.frustumCulled=false;scene.add(m)};mk(pv.trunk,pv.tm);mk(pv.crown,pv.fm);mk(pv.nuts,pv.nm)});
 LISTS.plant.forEach(p=>BUSHES.push({x:p.x,y:p.y+.5*p.s,z:p.z,s:.4*p.s,ry:p.ry}));
 instanced(shrubGeo,shrubMat,BUSHES.map(b=>({...b,c:pick([0xffffff,0xe8f2d4,0xd6e8b8,0xf2ecd0])})),true);
 Object.keys(LISTS).forEach(k=>{if(!LISTS[k].length)return;if(LIB[k].p)instanced(LIB[k].p,propP,LISTS[k],k!=='cone'&&k!=='bags');if(LIB[k].m)instanced(LIB[k].m,propM,LISTS[k],true)});
 instanced(LIB.lamp.m,propM,LAMPS,true);
 window.LAMPHEADS=instanced(new THREE.BoxGeometry(.42,.05,.85),new THREE.MeshBasicMaterial({color:0x222222,toneMapped:false}),LAMPS.map(l=>({x:l.x+Math.sin(l.ry)*2.2,y:8.93,z:l.z+Math.cos(l.ry)*2.2,ry:l.ry})),false);
 const pool=new THREE.CircleGeometry(7,20);pool.rotateX(-Math.PI/2);
 window.LAMPPOOLS=instanced(pool,new THREE.MeshBasicMaterial({map:radial('rgba(255,200,120,.65)','rgba(255,200,120,0)'),transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false,fog:false}),LAMPS.map(l=>({x:l.x+Math.sin(l.ry)*2.2,y:.2,z:l.z+Math.cos(l.ry)*2.2})),false)}

// ===== MATERIAL SURFACE DETAIL (wood / metal / concrete) + REAL FOUNTAIN =====
function patchSurface(mat,metal){
 mat.onBeforeCompile=sh=>{
  sh.uniforms.detailMap={value:asphaltDetail};sh.uniforms.gritMap={value:gritTex};
  sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vWP;varying vec3 vLP;').replace('#include <begin_vertex>','#include <begin_vertex>\nvLP=position;vec4 wp4=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\nwp4=instanceMatrix*wp4;\n#endif\nvWP=(modelMatrix*wp4).xyz;');
  const pars='varying vec3 vWP;varying vec3 vLP;float gH=0.;float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}float fb(vec2 p){return vn(p)*.5+vn(p*2.03+7.1)*.25+vn(p*4.1+3.3)*.125+vn(p*8.3+1.7)*.0625;}';
  const M=metal?'1.':'0.';
  const code='\n{vec3 vc=vColor;float mx=max(vc.r,max(vc.g,vc.b)),mn=min(vc.r,min(vc.g,vc.b)),sat=(mx-mn)/(mx+.001),lum=dot(vc,vec3(.3,.55,.15));'+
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
patchSurface(propP,false);patchSurface(propM,true);patchSurface(propMat,false);
// ----- fountain with real water and falling sheets -----
const FOUNTAINS=[];window.FOUNTAINS=FOUNTAINS;
const fallTex=(()=>{const[c,x]=cv(64,256);x.fillStyle='#000';x.fillRect(0,0,64,256);for(let i=0;i<70;i++){const px=Math.random()*64,w=1+Math.random()*3,y0=Math.random()*256,L=40+Math.random()*120;const g=x.createLinearGradient(0,y0,0,y0+L);g.addColorStop(0,'rgba(255,255,255,0)');g.addColorStop(.3,'rgba(255,255,255,'+(.4+Math.random()*.6)+')');g.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=g;for(const oy of[-256,0,256]){x.save();x.translate(0,oy);x.fillRect(px,y0,w,L);x.restore()}}const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;return t})();
const fallMat=new THREE.MeshStandardMaterial({color:0xd8eef8,alphaMap:fallTex,transparent:true,opacity:.9,roughness:.15,metalness:0,side:THREE.DoubleSide,depthWrite:false,emissive:0x203848,emissiveIntensity:.25});
const wNrm=waterNormal.clone();wNrm.wrapS=wNrm.wrapT=THREE.RepeatWrapping;wNrm.repeat.set(3,3);wNrm.needsUpdate=true;
const poolWater=new THREE.MeshStandardMaterial({color:0x17607c,roughness:.1,metalness:.1,transparent:true,opacity:.92,normalMap:wNrm,normalScale:new THREE.Vector2(.45,.45),envMapIntensity:1.1});
function stepFalls(dt){fallTex.offset.y-=dt*1.7;wNrm.offset.x+=dt*.03;wNrm.offset.y+=dt*.021}
function fountain(cx,cz,r){const S='#b9b3a5',S2='#a8a294',st=(g,c,y=0)=>PG.push(G(g,c,cx,y,cz));
 const Lh=(pts,seg=40)=>lathe(pts,seg);
 st(Lh([[0,.02],[r+.55,.02],[r+.55,.12],[r+.46,.2],[r+.46,.78],[r+.58,.84],[r+.58,.97],[r+.46,.99],[r+.34,.94],[r+.2,.92],[r+.2,.46],[0,.46]]),S);
 st(Lh([[r+.2,.9],[r+.2,.95],[r+.34,.96],[r+.46,.99]],40),S2);
 st(cyl(.55,.62,.3,24),S2,.45);st(Lh([[.5,.7],[.42,.9],[.34,1.4],[.3,1.9],[.36,2.0],[.5,2.04],[.55,2.12],[.0,2.12]],24),S,0);
 const r1=r*.58;st(Lh([[0,2.05],[.3,2.07],[r1*.8,2.2],[r1,2.34],[r1+.1,2.42],[r1+.1,2.55],[r1-.06,2.55],[r1-.1,2.42],[r1*.6,2.32],[.2,2.22],[0,2.2]],36),S);
 st(Lh([[.0,2.2],[.24,2.4],[.2,2.9],[.16,3.2],[.2,3.3],[.3,3.4]],20),S2);
 const r2=r*.32;st(Lh([[0,3.35],[r2*.6,3.42],[r2,3.55],[r2+.06,3.62],[r2+.06,3.72],[r2-.04,3.72],[r2*.7,3.62],[.1,3.5],[0,3.5]],28),S);
 st(sph(.16,10,8),S2,3.95);st(cyl(.05,.07,.3,8),S2,3.6);
 const disc=(rad,y)=>{const m=new THREE.Mesh(new THREE.CircleGeometry(rad,40).rotateX(-Math.PI/2),poolWater);m.position.set(cx,y,cz);m.receiveShadow=true;scene.add(m)};
 disc(r+.19,.8);disc(r1-.09,2.5);disc(r2-.03,3.68);
 const sheet=(rt,rb,y0,y1)=>{const m=new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,y0-y1,36,1,true),fallMat);m.position.set(cx,(y0+y1)/2,cz);m.renderOrder=3;scene.add(m)};
 sheet(r2+.04,r2+.22,3.7,2.5);sheet(r1+.1,r1+.32,2.52,.82);
 const nj=8;for(let k=0;k<nj;k++){const a=k/nj*6.2832,rr0=r*.32;const m=new THREE.Mesh(new THREE.CylinderGeometry(.018,.03,r*.42,6,1,true),fallMat);m.position.set(cx+Math.cos(a)*(r1+.7),1.55,cz+Math.sin(a)*(r1+.7));m.renderOrder=3;scene.add(m)}
 FOUNTAINS.push({x:cx,y:.9,z:cz})}

// ===== ROOFTOP EQUIPMENT (detailed, instanced) =====
const fanParts=(x,y,z,r)=>[Mt(lathe([[r*.92,0],[r*.92,.1],[r*1.06,.2]],20),'#7d8185',x,y,z),Mt(tor(r*.62,.014,6.28,20),'#5a5e62',x,y+.2,z,Math.PI/2),Mt(tor(r*.3,.012,6.28,16),'#5a5e62',x,y+.2,z,Math.PI/2),
 ...[0,1,2,3,4,5].map(i=>Mt(box(r*2,.012,.015),'#5a5e62',x,y+.2,z,0,i*Math.PI/6,0)),Mt(cyl(.07,.07,.1,10),'#2a2c2e',x,y+.1,z),...[0,1,2].map(i=>Pl(box(r*.8,.012,r*.22),'#25272a',x+Math.cos(i*2.09)*r*.34,y+.1,z+Math.sin(i*2.09)*r*.34,0,-i*2.09,.18))];
const grilleBars=(x,y,z,len,h,axis,n)=>[...Array(n)].map((_,i)=>Mt(axis==='x'?box(.014,h,.014):box(.014,h,.014),'#6a6e72',axis==='x'?x-len/2+len*i/(n-1):x,y,axis==='x'?z:z-len/2+len*i/(n-1)));
const hvacOne=(w,d,fans)=>{const P=[Pl(box(w+.2,.28,d+.16),'#44474a',0,.14,0),Pl(box(w,.92,d),'#bfc2c4',0,.74,0),Pl(box(w+.04,.05,d+.04),'#aeb1b4',0,1.22,0),Pl(box(w*.96,.012,.01),'#7c8084',0,.9,d/2+.002),Pl(box(w*.96,.012,.01),'#7c8084',0,.55,d/2+.002),
  ...[0,1,2,3,4,5,6].map(i=>Mt(box(w*.55,.028,.05),'#8e9296',-w*.17,.46+i*.085,d/2+.02,.5)),Pl(box(.34,.42,.16),'#8d9094',w/2-.4,.5,d/2+.09),Mt(cyl(.025,.025,.5,8),'#444',w/2-.5,.15,d/2+.2),
  Pl(cyl(.045,.045,1.3,8),'#18181a',w/2+.25,.35,.1,0,0,Math.PI/2),Pl(cyl(.03,.03,1.1,8),'#d8d4c8',w/2+.25,.35,.28,0,0,Math.PI/2),Mt(box(.05,.14,.05),'#444',w/2+.9,.07,.1),...[0,1,2,3].map(i=>Mt(box(.012,.7,.012),'#7a7e82',-w/2-.002,.74,-d/2+d*(i+.5)/4))];
 const M=[...grilleBars(0,.74,-d/2-.01,w*.9,.62,'x',18).map(x=>x),...grilleBars(0,.74,d/2+.012,w*.28,.0,'x',2).slice(0,0)];
 for(let i=0;i<fans;i++){const fx=fans===1?0:(i-.5)*w*.46;P.push(...fanParts(fx,1.25,0,Math.min(.5,d*.36)))}
 return[...P,...M]};
const tankWood=(()=>{const r=1.45,h=3.1,Y0=2.6,P=[],M=[];
 for(let i=0;i<4;i++)for(const s of[-1,1]){const a=i*Math.PI/2+s*.5;M.push(Mt(box(.12,Y0,.12),'#4a4e52',Math.cos(a)*r*.95,Y0/2,Math.sin(a)*r*.95))}
 for(let i=0;i<6;i++){const a=i*Math.PI/3;M.push(Mt(box(.14,Y0,.14),'#52565a',Math.cos(a)*r*.9,Y0/2,Math.sin(a)*r*.9))}
 M.push(Mt(tor(r*.9,.04,6.28,18),'#52565a',0,.9,0,Math.PI/2),Mt(tor(r*.9,.04,6.28,18),'#52565a',0,1.8,0,Math.PI/2));
 for(let i=0;i<6;i++){const a=i*Math.PI/3+.3;M.push(Mt(cyl(.025,.025,r*1.78,6),'#52565a',Math.cos(a)*r*.45,Y0-.1,Math.sin(a)*r*.45,0,-a,Math.PI/2))}
 P.push(Pl(cyl(r*1.02,r*1.02,.12,28),'#3a3430',0,Y0,0));
 for(let i=0;i<30;i++){const a=i/30*6.2832;P.push(Pl(box(.31,h,.075),i%3?'#8a6a46':'#7e5f3d',Math.cos(a)*r,Y0+h/2+.06,Math.sin(a)*r,0,-a+Math.PI/2,0))}
 for(const hy of[.3,.95,1.65,2.35,2.95])M.push(Mt(tor(r+.045,.032,6.28,28),'#4b4f54',0,Y0+.06+hy,0,Math.PI/2));
 P.push(Pl(new THREE.ConeGeometry(r+.12,1.0,28),'#52463a',0,Y0+h+.06+.5,0),Pl(new THREE.ConeGeometry(r+.1,.04,28),'#2e2824',0,Y0+h+.08,0));M.push(Mt(cyl(.04,.06,.35,8),'#4a4e52',0,Y0+h+1.2,0),Mt(sph(.07,8,6),'#4a4e52',0,Y0+h+1.4,0));
 for(let k=0;k<12;k++)M.push(Mt(box(.04,.04,.34),'#4a4e52',-.55,Y0+k*.3+.15,r+.02+.02,0,0,0));M.push(Mt(box(.04,Y0+h-.3,.04),'#4a4e52',-.7,(Y0+h)/2,r+.1),Mt(box(.04,Y0+h-.3,.04),'#4a4e52',-.4,(Y0+h)/2,r+.1));
 M.push(Mt(cyl(.07,.07,Y0,8),'#6a6e72',r*.3,Y0/2,-r*.2),Mt(sph(.12,8,6),'#8a8e92',r*.3,Y0*.6,-r*.2));
 return[...P,...M]})();
const tankSteel=(()=>{const r=1.0,h=2.3,Y0=1.3,P=[],M=[];for(const [x,z] of[[-1,-1],[1,-1],[1,1],[-1,1]]){M.push(Mt(cyl(.07,.07,Y0,8),'#6a6e72',x*.78,Y0/2,z*.78));M.push(Mt(cyl(.025,.025,1.5,6),'#6a6e72',x*.39,Y0*.55,z*.78,0,0,x*z*1.15))}
 M.push(Mt(box(2.1,.08,.08),'#6a6e72',0,Y0*.5,.78),Mt(box(2.1,.08,.08),'#6a6e72',0,Y0*.5,-.78));P.push(Pl(cyl(r*1.02,r*1.02,.08,26),'#5a5e62',0,Y0,0));
 M.push(Mt(lathe([[0,0],[r,0],[r,h],[r*.96,h+.02],[r*.9,h+.1],[r*.6,h+.28],[r*.2,h+.38],[0,h+.4]],30),'#a9aeb2',0,Y0+.04,0));
 for(const hy of[.45,1.2,1.9])M.push(Mt(tor(r+.012,.028,6.28,28),'#8a8f93',0,Y0+.04+hy,0,Math.PI/2));
 M.push(Mt(cyl(.26,.26,.07,16),'#7a7f83',0,Y0+h+.36,0),Mt(cyl(.2,.2,.12,16),'#555a5e',0,Y0+h+.4,0),Mt(box(.04,Y0+h,.04),'#6a6e72',r*.95,(Y0+h)/2+.2,0),Mt(box(.04,Y0+h,.04),'#6a6e72',r*.95,(Y0+h)/2+.2,.3));
 for(let k=0;k<8;k++)M.push(Mt(box(.34,.03,.04),'#6a6e72',r*.95,Y0+.3+k*.3,.15));
 M.push(Mt(cyl(.06,.06,1.8,8),'#7a7e82',-r*.6,Y0/2,r*.5,0,0,0),Mt(cyl(.05,.05,2.2,8),'#c9c2b0',r*.4,Y0+1.1,-r+.05),Mt(sph(.09,8,6),'#2a6a3a',r*.4,Y0+2.25,-r+.05));
 return[...P,...M]})();
const roofLib={
 hvacA:prop(hvacOne(2.3,1.2,1)),hvacB:prop(hvacOne(3.6,1.5,2)),
 cond:prop([Pl(box(1.1,.08,.55),'#8a8d90',0,.04,0),Pl(box(.95,.8,.42),'#d4d6d8',0,.5,0),...grilleBars(0,.5,.22,.9,.7,'x',24),...fanParts(0,.9,0,.31),Pl(box(.18,.26,.1),'#8d9094',.54,.35,0),Pl(cyl(.022,.022,.7,6),'#18181a',.6,.3,0,0,0,Math.PI/2)]),
 tankWood:prop(tankWood),tankSteel:prop(tankSteel),
 vent:prop([Mt(cyl(.1,.1,1,12),'#a9aeb2',0,.55,0),Mt(cyl(.16,.2,.12,12),'#5a5e62',0,.08,0),Mt(new THREE.ConeGeometry(.22,.16,14),'#8a8f93',0,1.18,0),Mt(cyl(.012,.012,.14,6),'#666',.08,1.08,0),Mt(cyl(.012,.012,.14,6),'#666',-.08,1.08,0)]),
 dome:prop([Pl(box(1.0,.4,1.0),'#aaa8a2',0,.2,0),Mt(lathe([[.48,0],[.5,.1],[.44,.22],[.28,.32],[0,.36]],20),'#9a9ea2',0,.4,0),Mt(tor(.46,.018,6.28,20),'#555',0,.42,0,Math.PI/2)]),
 skylight:prop([Pl(box(1.6,.36,1.6),'#9a978f',0,.18,0),Mt(new THREE.ConeGeometry(1.0,.55,4),'#4e6a7c',0,.62,0,0,Math.PI/4,0),Mt(box(1.58,.03,.04),'#c9ccd0',0,.4,.79),Mt(box(1.58,.03,.04),'#c9ccd0',0,.4,-.79),Mt(box(.04,.03,1.58),'#c9ccd0',.79,.4,0),Mt(box(.04,.03,1.58),'#c9ccd0',-.79,.4,0)]),
 bulk:prop([Pl(box(3.0,2.7,2.4),'#c7c3b8',0,1.35,0),Pl(box(3.3,.18,2.7),'#7d7b75',0,2.78,0),Mt(box(.95,2.05,.06),'#4a5056',-.4,1.03,1.22),Mt(box(.07,.2,.1),'#bbb',-.05,1.0,1.28),Mt(box(.7,.3,.04),'#6a6e72',.95,1.9,1.21),...[0,1,2,3].map(i=>Mt(box(.62,.025,.05),'#555',.95,1.77+i*.07,1.23)),Pl(box(.3,.14,.2),'#e8e0c0',.9,2.4,1.27),Mt(box(.12,.5,.12),'#555',-1.3,2.9,.9),Pl(box(1.2,.12,.9),'#b8b4a8',-.4,.06,1.7)]),
 dish:prop([Mt(cyl(.04,.05,.9,8),'#9a9ea2',0,.45,0),Mt(box(.5,.04,.5),'#777',0,.02,0),Mt(lathe([[0,0],[.22,.03],[.42,.12],[.6,.26],[.58,.27],[.4,.14],[.2,.06],[0,.03]],24),'#e8e8e4',0,1.05,0,-.9,0,0),Mt(cyl(.015,.015,.5,6),'#555',0,1.15,-.22,-.9),Mt(box(.07,.07,.1),'#333',0,1.35,-.42)]),
 cell:prop([Mt(cyl(.05,.06,4.5,8),'#8a8f93',0,2.25,0),Mt(box(.5,.04,.5),'#777',0,.02,0),...[0,1,2].map(i=>Pl(box(.3,1.3,.1),'#d8d8d4',Math.cos(i*2.09)*.3,4.1,Math.sin(i*2.09)*.3,0,-i*2.09+Math.PI/2,0)),Mt(cyl(.02,.02,1.2,6),'#aaa',.0,5.2,0)]),
 duct:prop([Pl(box(.62,.5,4.2),'#abafb2',0,.6,0),...[0,1,2,3,4].map(i=>Pl(box(.68,.56,.05),'#8f9396',0,.6,-1.8+i*.9)),...[-1.6,0,1.6].flatMap(z=>[Mt(box(.06,.4,.06),'#555',-.26,.2,z),Mt(box(.06,.4,.06),'#555',.26,.2,z),Mt(box(.64,.04,.07),'#555',0,.4,z)]),Pl(box(.5,.5,.5),'#abafb2',0,.6,2.3)]),
 solar:prop([...[-1.7,0,1.7].flatMap(x=>[Pl(box(1.6,.04,1.0),'#1b3254',x,.62,0,.42),Mt(box(1.64,.05,.05),'#aab',x,.52,.45,.42),Mt(box(.04,.4,.04),'#889',x-.7,.2,-.1),Mt(box(.04,.7,.04),'#889',x-.7,.35,.35)]),...[-1.7,0,1.7].flatMap(x=>[0,1,2].map(i=>Mt(box(.012,.045,1.0),'#8a9ab8',x-.5+i*.5,.64,0,.42)))]),
 cool:prop([Pl(box(2.2,1.9,2.2),'#9ea3a0',0,.95,0),...[...Array(12)].map((_,i)=>Mt(box(2.0,.04,.06),'#565a5c',0,.2+i*.14,1.12,.5)),Pl(box(2.3,.1,2.3),'#7b807d',0,1.95,0),...fanParts(0,1.98,0,.78),Mt(cyl(.05,.05,1.4,8),'#6a6e72',1.25,.7,1.25),Pl(box(.5,.2,.3),'#555',1.1,.1,0)]),
 chim:prop([Pl(box(.9,2.6,.9),'#8a4e3c',0,1.3,0),Pl(box(1.1,.2,1.1),'#a9a49a',0,2.7,0),Pl(box(.6,.1,.6),'#3a3a3a',0,2.82,0),Mt(cyl(.2,.2,.9,12),'#8a8e92',0,3.35,0),Mt(new THREE.ConeGeometry(.3,.2,12),'#777',0,3.9,0)]),
 hatch:prop([Pl(box(1.0,.35,.85),'#a8a59d',0,.18,0),Mt(box(.9,.06,.75),'#5a5f63',0,.4,0,-.05),Mt(box(.2,.04,.04),'#ccc',0,.45,.3)]),
 pipe:prop([...[-1.5,0,1.5].flatMap(z=>[Mt(box(.05,.3,.05),'#666',.0,.15,z),Mt(box(.5,.04,.04),'#666',.0,.3,z)]),Mt(cyl(.1,.1,3.8,10),'#9a7a3a',.12,.4,0,Math.PI/2),Mt(cyl(.07,.07,3.8,10),'#8a8e92',-.12,.37,0,Math.PI/2)]),
 flag:prop([Mt(cyl(.04,.05,5,8),'#bbb',0,2.5,0),Mt(sph(.07,8,6),'#d4af37',0,5.05,0),Pl(box(1.2,.7,.01),'#b22234',.65,4.6,0)])
};
const LISTR={};Object.keys(roofLib).forEach(k=>LISTR[k]=[]);const ROOFSTEAM=[];
function roofDetail(cx,cz,w,d,hy,style,floors,front){
 const occ=[],mx=w/2-.9,mz=d/2-.9;if(mx<1||mz<1)return;
 const tp=(type,r,opt={})=>{for(let t=0;t<16;t++){const x=cx+rr(-mx+r,mx-r),z=cz+rr(-mz+r,mz-r);if(mx-r<0||mz-r<0)return null;if(occ.some(o=>Math.hypot(o.x-x,o.z-z)<o.r+r))continue;occ.push({x,z,r});const s=opt.s||rr(.95,1.1);LISTR[type].push({x,y:hy,z,ry:opt.ry!==undefined?opt.ry:rnd()*6.28,s});return{x,z}}return null};
 const A=w*d,big=A>180;
 if(floors>=3&&rnd()<.8)tp('bulk',1.9,{ry:pick([0,Math.PI/2,Math.PI,-Math.PI/2])});
 const nh=ri(1,Math.max(2,Math.min(5,Math.floor(A/60))));for(let i=0;i<nh;i++)tp(rnd()<.35&&big?'hvacB':'hvacA',rnd()<.35&&big?2.1:1.5,{ry:Math.floor(rnd()*4)*Math.PI/2});
 for(let i=0;i<ri(0,3);i++)tp('cond',.8);
 if(floors>=3&&rnd()<.55){const p=tp(style==='brick'||style==='stucco'?(rnd()<.7?'tankWood':'tankSteel'):'tankSteel',1.9);}
 for(let i=0;i<ri(2,6);i++){const p=tp('vent',.4);if(p&&rnd()<.25)ROOFSTEAM.push({x:p.x,y:hy+1.2,z:p.z,k:.5})}
 for(let i=0;i<ri(0,2);i++){const p=tp('dome',.8);if(p&&rnd()<.3)ROOFSTEAM.push({x:p.x,y:hy+.8,z:p.z,k:.6})}
 if(big){for(let i=0;i<ri(0,2);i++)tp('duct',2.3)}
 if(rnd()<.3)tp('skylight',1.2);if(rnd()<.35)tp('dish',.8);if(rnd()<.2)tp('cell',.6);if(big&&rnd()<.25)tp('solar',2.8,{ry:0});
 if(floors>=4&&big&&rnd()<.45){const p=tp('cool',1.7);if(p)ROOFSTEAM.push({x:p.x,y:hy+2.3,z:p.z,k:1.2})}
 if(style==='brick'&&rnd()<.5)tp('chim',.9);if(rnd()<.7)tp('hatch',.8);for(let i=0;i<ri(0,2);i++)tp('pipe',1.9,{ry:Math.floor(rnd()*2)*Math.PI/2});if(rnd()<.08)tp('flag',.5)}
function buildRoof(){Object.keys(roofLib).forEach(k=>{const L=LISTR[k];if(!L.length)return;if(roofLib[k].p)instanced(roofLib[k].p,propP,L,true);if(roofLib[k].m)instanced(roofLib[k].m,propM,L,true)})}

// ===== BLOCK TYPES =====
const TOPY=.17;
function slab(cx,cz,w,d,mat,y=TOPY+.02,rep=1){if(mat===lotMat)rep=ROAD_TILE;const g=new THREE.PlaneGeometry(w,d);g.rotateX(-Math.PI/2);if(rep!==1){const u=g.attributes.uv;for(let i=0;i<u.count;i++)u.setXY(i,u.getX(i)*w/rep,u.getY(i)*d/rep)}const m=addMesh(g,mat,false,true);m.position.set(cx,y,cz);return m}
const lotMat=new THREE.MeshStandardMaterial({map:lotBase,roughness:.93,color:0xd6cfc8});patchDetail(lotMat);
const grassMat=new THREE.MeshStandardMaterial({map:grassTex,roughness:1});
const paveMat=new THREE.MeshStandardMaterial({map:sideTex,roughness:.85,color:0xd8d0c0});
function parkingLot(cx,cz,hw,hd,fill=.65){slab(cx,cz,hw*2,hd*2,lotMat,TOPY+.03,8);
 const l=[];for(let z=-hd+1.5;z<hd-1.4;z+=5.6){for(let x=-hw+1.6;x<hw-1;x+=2.7){const a=new THREE.PlaneGeometry(.12,4.6);a.rotateX(-Math.PI/2);MK2.push(G(a,0xe9e6dc,cx+x-1.35,TOPY+.045,cz+z));if(rnd()<fill)PARK.push({x:cx+x,z:cz+z,ry:rnd()<.5?0:Math.PI,y:TOPY+.03,jit:1})}}}
const MK2=[];
function park(i,j){const cx=bc(i),cz=bc(j),h=B/2-SW;GRASSAREAS.push({cx,cz,h});slab(cx,cz,h*2,h*2,grassMat,TOPY+.02,1).material=grassMat;
 for(const a of[0,1]){const g=new THREE.PlaneGeometry(2.8,h*2.8);g.rotateX(-Math.PI/2);const m=addMesh(g,paveMat,false,true);m.position.set(cx,TOPY+.04,cz);m.rotation.y=a?Math.PI/4:-Math.PI/4}
 const g=new THREE.PlaneGeometry(2.8,h*2);g.rotateX(-Math.PI/2);for(const a of[0,Math.PI/2]){const m=addMesh(g,paveMat,false,true);m.position.set(cx,TOPY+.05,cz);m.rotation.y=a}

 fountain(cx,cz,5.5);
 for(let k=0;k<26;k++){const x=cx+rr(-h+2,h-2),z=cz+rr(-h+2,h-2);if(Math.hypot(x-cx,z-cz)<8||Math.abs(x-cx)<2||Math.abs(z-cz)<2||Math.abs(Math.abs(x-cx)-Math.abs(z-cz))<2)continue;(rnd()<.35?JAC:rnd()<.5?TREES:PALMS).push({x,z,y:.19,ry:rnd()*6,s:rr(.9,1.3),rz:0})}
 for(let k=0;k<40;k++)BUSHES.push({x:cx+rr(-h,h),y:.19,z:cz+rr(-h,h),s:rr(.7,1.5),ry:rnd()*6});
 for(let k=0;k<8;k++){const a=k/8*6.28;put('bench',cx+Math.cos(a)*9,cz+Math.sin(a)*9,-a-1.57,1,.19)}
 for(const[sx,sz] of[[1,1],[-1,1],[1,-1],[-1,-1]]){LAMPS.push({x:cx+sx*10,z:cz+sz*10,ry:0,y:.19});LAMPS.push({x:cx+sx*20,z:cz+sz*20,ry:0,y:.19});put('bin',cx+sx*7,cz+sz*3,0,1,.19)}
 // basketball court
 const[c,x]=cv(256,512);x.fillStyle='#c0553a';x.fillRect(0,0,256,512);x.strokeStyle='#f2efe6';x.lineWidth=5;x.strokeRect(10,10,236,492);x.beginPath();x.moveTo(10,256);x.lineTo(246,256);x.stroke();x.beginPath();x.arc(128,256,40,0,7);x.stroke();x.strokeRect(78,10,100,110);x.strokeRect(78,392,100,110);
 const cg=new THREE.PlaneGeometry(10,19);cg.rotateX(-Math.PI/2);const cm=addMesh(cg,new THREE.MeshStandardMaterial({map:new THREE.CanvasTexture(c),roughness:.8}),false,true);cm.position.set(cx+14,TOPY+.06,cz-12);cm.rotation.y=0;
 for(const e of[-9,9])PG.push(G(cyl(.06,.06,3.2,6),'#444',cx+14,1.6,cz-12+e),G(box(1.8,1.1,.05),'#e8e8e8',cx+14,3.1,cz-12+e*.97),G(cyl(.2,.2,.04,10),'#e8631a',cx+14,2.7,cz-12+e*.9));
 // playground swings
 for(const sx of[-1.5,1.5])PG.push(G(cyl(.05,.05,3,5),'#d9a21c',cx-14+sx,1.5,cz+13,0,0,sx>0?.25:-.25));PG.push(G(cyl(.05,.05,3.4,5),'#d9a21c',cx-14,3,cz+13,0,0,1.57));
 for(let k=-1;k<=1;k+=2)PG.push(G(box(.5,.05,.2),'#2b2d30',cx-14+k*.6,1.1,cz+13));}
function plaza(i,j){const cx=bc(i),cz=bc(j),h=B/2-SW;slab(cx,cz,h*2,h*2,paveMat,TOPY+.02,5);
 for(let k=0;k<6;k++){const x=cx-18+k*7.2,col=pick(['#c0392b','#2e86ab','#d9941c','#1e7a4a','#7d3c98','#b0306a']);marketStall(x,cz-12,0,col);marketStall(x,cz+12,Math.PI,col)}
 fountain(cx,cz,6);for(const[sx,sz] of[[1,1],[-1,1],[1,-1],[-1,-1]]){TREES.push({x:cx+sx*14,z:cz+sz*5,y:.19,ry:0,s:1.2});TREES.push({x:cx+sx*5,z:cz+sz*14,y:.19,ry:0,s:1.1});for(let k=0;k<4;k++)put('bench',cx+sx*(8+k*2),cz+sz*(18),sz>0?Math.PI:0,1,.19);LAMPS.push({x:cx+sx*16,z:cz+sz*16,ry:0,y:.19})}
 // stage
 PG.push(G(box(12,1,6),'#403e3c',cx,.7,cz-20),G(box(12,.3,.3),'#8f8d85',cx,5.2,cz-22),G(box(.3,5,.3),'#8f8d85',cx-6,2.7,cz-22),G(box(.3,5,.3),'#8f8d85',cx+6,2.7,cz-22));
 for(let k=0;k<26;k++){const a=k/26;PG.push(G(sph(.12,5,4),'#fff2c0',cx-22+a*44,6.6-Math.sin(a*3.14)*1.8,cz+h-1))}
 for(let k=0;k<30;k++)STATIC_PEDS.push({x:cx+rr(-10,10),z:cz+rr(-18,-8)})}
const STATIC_PEDS=[];
function garage(i,j){const cx=bc(i),cz=bc(j),W=42,D=42,L=5,FH=3.3;
 for(let l=0;l<L;l++){const y=TOPY+l*FH;PG.push(G(box(W,.5,D),'#827f78',cx,y+FH,cz));
  for(const[sx,sz,w,d] of[[0,1,W,.9],[0,-1,W,.9],[1,0,.9,D],[-1,0,.9,D]])PG.push(G(box(w,1.0,d),'#9a978e',cx+sx*(W/2),y+FH+.75,cz+sz*(D/2)));
  for(let a=-2;a<=2;a++)for(let b=-2;b<=2;b++)PG.push(G(box(.8,FH,.8),'#8f8c84',cx+a*(W/5),y+FH/2,cz+b*(D/5)));
  for(let r=0;r<4;r++)for(let c=0;c<7;c++)if(rnd()<.7&&!(l===0&&c===0))PARK.push({x:cx-17+c*5.6,z:cz-17+r*11.3,ry:r%2?0:Math.PI,y:y+.5,jit:1});
  PG.push(G(box(W-2,.3,.1),'#d9c46a',cx,y+FH-.3,cz+D/2-.3))}
 PG.push(G(box(W,.6,D),'#6f6c66',cx,TOPY+L*FH+.3,cz));for(let a=-1;a<=1;a+=2)PG.push(G(cyl(.1,.12,5,6),'#555',cx+a*14,TOPY+L*FH+3,cz+a*8),G(box(.8,.12,.4),'#ddd',cx+a*14,TOPY+L*FH+5.4,cz+a*8));
 SG.push(signQuad(11,10,5,cx,TOPY+L*FH+3,cz+D/2+.5,0));SG.push(signQuad(17,6,3,cx+W/2+.1,TOPY+10,cz+8,Math.PI/2));
 FOOT.push({x:cx,z:cz,w:W,d:D,h:L*FH});slab(cx,cz,B-2*SW,B-2*SW,lotMat,TOPY+.025,8)}
function gas(i,j){const cx=bc(i),cz=bc(j);slab(cx,cz,B-2*SW,B-2*SW,lotMat,TOPY+.03,8);
 building(cx-12,cz-16,16,8,1,'stucco',0,{shop:true});
 PG.push(G(box(22,.6,12),'#f4f1e8',cx+4,5.4,cz+4),G(box(22.2,.5,12.2),'#c9302c',cx+4,5.05,cz+4),G(box(22.2,.18,12.2),'#1f4e8c',cx+4,5.7,cz+4));
 for(const x of[-5,13])for(const z of[-1,9])PG.push(G(cyl(.35,.35,5.2,10),'#cfcac0',cx+x,2.8,cz+z));
 for(let k=0;k<3;k++)for(const z of[2,6]){const px=cx-2+k*6,pz=cz+z;PG.push(G(box(.8,1.6,.6),'#e8e4da',px,.97,pz),G(box(.82,.5,.62),'#c9302c',px,1.6,pz),G(box(.5,.3,.05),'#1b2a38',px,1.3,pz+.33),G(box(2,.1,2.6),'#8d8a82',px,.22,pz));if(rnd()<.6)PARK.push({x:px+1.4,z:pz,ry:Math.PI/2,y:TOPY+.03})}
 SG.push(signQuad(10,5,2.5,cx+18,10.5,cz-20,0),signQuad(10,5,2.5,cx+18,10.5,cz-20.2,Math.PI));PG.push(G(cyl(.25,.3,10,8),'#6b6f72',cx+18,5.2,cz-20));
 parkingLot(cx+14,cz-14,8,8,.5);}
const CONT=merge([G(box(6,2.6,2.4),'#ffffff'),...[...Array(10)].map((_,k)=>G(box(.1,2.5,2.5),'#d8d8d8',-2.7+k*.6,0,0))]);
function ware(i,j){const o=ringLots(i,j,{dep:18,floors:[2,2],styles:['warehouse'],shop:false,bill:.1}),cx=o.x,cz=o.z,h=o.hw;slab(cx,cz,h*2,h*2,lotMat,TOPY+.03,8);
 const L=[];for(let r=0;r<2;r++)for(let c=0;c<3;c++)for(let k=0;k<ri(1,3);k++)L.push({x:cx-6+r*2.6*3.2-4,y:TOPY+.04+1.3+k*2.6,z:cz-6+c*7,ry:r%2?0:0,c:pick([0xb5412d,0x2e5f8f,0x3a7a52,0xd9a21c,0x7a7e82,0xc9c2b0])});
 instanced(CONT,propMat,L,true);for(let k=0;k<12;k++)put('pallet',cx+rr(-h+1,h-1),cz+rr(-h+1,h-1),rnd()*3,1,TOPY+.03);for(let k=0;k<10;k++)put('crate',cx+rr(-h+1,h-1),cz+rr(-h+1,h-1),rnd()*3,1,TOPY+.03)}
function court(i,j,o){const r=ringLots(i,j,o),cx=r.x,cz=r.z,h=r.hw;parkingLot(cx,cz,h,h,.55);for(let k=0;k<6;k++)TREES.push({x:cx+rr(-h+1,h-1),z:cz+rr(-h+1,h-1),y:.2,ry:0,s:rr(.8,1.1)});for(let k=0;k<3;k++)put('dump',cx+rr(-h+2,h-2),cz+rr(-h+2,h-2),rnd()*6,1,TOPY+.03)}
const MAP=['ware low low res gas','res mid park mid low','low mid down mid res','res mid plaza garage low','res low low low hotel'];
const OPT={low:{dep:15,floors:[1,3],styles:['stucco','stucco','brick','concrete'],shop:true,bill:.18},mid:{dep:17,floors:[4,8],styles:['brick','concrete','stucco','brick'],shop:true,bill:.22},res:{dep:14,floors:[2,4],styles:['stucco','stucco','brick'],shop:false,bill:0},hotel:{dep:17,floors:[9,13],styles:['concrete','concrete','glass'],shop:true,bill:.3}};
for(let j=0;j<N;j++)MAP[j].split(' ').forEach((t,i)=>{const cx=bc(i),cz=bc(j);
 if(t==='park')park(i,j);else if(t==='plaza')plaza(i,j);else if(t==='garage')garage(i,j);else if(t==='gas')gas(i,j);else if(t==='ware')ware(i,j);
 else if(t==='down'){slab(cx,cz,B-2*SW,B-2*SW,paveMat,TOPY+.02,5);for(const[sx,sz] of[[-1,-1],[1,-1],[-1,1],[1,1]])tower(cx+sx*12.5,cz+sz*12.5,pick([13,15,17]),pick([13,15,17]),ri(16,46));for(let k=0;k<8;k++)put('bench',cx+rr(-3,3),cz+rr(-3,3),rnd()*6,1,.19);fountain(cx,cz,2.2)}
 else court(i,j,OPT[t])});

// ===== EXTRAS: regulatory signs, litter, manholes/drains, steam, utility poles & wires, coconuts, bus stops =====
const sign2Tex=(()=>{const[c,x]=cv(512,384);x.fillStyle='#777';x.fillRect(0,0,512,384);
 const cell=(i,fn)=>{x.save();x.translate((i%4)*128,Math.floor(i/4)*128);fn();x.restore()};
 const poly=(cx,cy,r,n,rot)=>{x.beginPath();for(let k=0;k<n;k++){const a=rot+k/n*6.2832;k?x.lineTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r):x.moveTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r)}x.closePath()};
 const rrect=(a,b,w,h,r)=>{x.beginPath();x.moveTo(a+r,b);x.arcTo(a+w,b,a+w,b+h,r);x.arcTo(a+w,b+h,a,b+h,r);x.arcTo(a,b+h,a,b,r);x.arcTo(a,b,a+w,b,r);x.closePath()};
 const txt=(t,cx,cy,sz,col)=>{x.fillStyle=col;x.font=`700 ${sz}px Arial,Helvetica,sans-serif`;x.textAlign='center';x.textBaseline='middle';x.fillText(t,cx,cy)};
 cell(0,()=>{x.fillStyle='#fff';poly(64,64,62,8,Math.PI/8);x.fill();x.fillStyle='#c4161c';poly(64,64,56,8,Math.PI/8);x.fill();txt('STOP',64,66,34,'#fff')});
 cell(1,()=>{x.fillStyle='#fafafa';rrect(10,4,108,120,10);x.fill();x.strokeStyle='#111';x.lineWidth=4;rrect(14,8,100,112,8);x.stroke();txt('SPEED',64,28,22,'#111');txt('LIMIT',64,50,22,'#111');txt('35',64,92,52,'#111')});
 cell(2,()=>{x.fillStyle='#fafafa';rrect(10,4,108,120,10);x.fill();x.fillStyle='#111';x.beginPath();x.arc(64,52,28,0,7);x.fill();x.fillStyle='#fafafa';x.beginPath();x.arc(64,52,23,0,7);x.fill();txt('P',64,54,36,'#1a4fa0');x.strokeStyle='#c4161c';x.lineWidth=6;x.beginPath();x.arc(64,52,27,0,7);x.moveTo(45,33);x.lineTo(83,71);x.stroke();txt('NO PARKING',64,100,14,'#c4161c');txt('7AM-6PM',64,116,12,'#111')});
 cell(3,()=>{x.fillStyle='#111';rrect(6,24,116,80,6);x.fill();x.fillStyle='#fff';x.fillRect(22,56,60,16);poly(96,64,22,3,0);x.fill();txt('ONE WAY',64,40,16,'#fff')});
 cell(4,()=>{x.fillStyle='#111';poly(64,64,62,4,0);x.fill();x.fillStyle='#c6e63a';poly(64,64,56,4,0);x.fill();x.fillStyle='#111';x.beginPath();x.arc(66,38,6,0,7);x.fill();x.strokeStyle='#111';x.lineWidth=7;x.lineCap='round';x.beginPath();x.moveTo(66,46);x.lineTo(60,70);x.lineTo(50,92);x.moveTo(60,70);x.lineTo(74,92);x.moveTo(63,54);x.lineTo(78,64);x.moveTo(63,54);x.lineTo(50,64);x.stroke()});
 cell(5,()=>{x.fillStyle='#fafafa';rrect(10,4,108,120,10);x.fill();x.fillStyle='#1a56a8';x.beginPath();x.arc(64,44,28,0,7);x.fill();x.fillStyle='#fff';rrect(46,30,36,26,4);x.fill();x.fillStyle='#1a56a8';x.fillRect(50,34,12,10);x.fillRect(66,34,12,10);txt('BUS STOP',64,92,20,'#1a56a8');txt('NO PARKING',64,112,11,'#222')});
 cell(6,()=>{x.fillStyle='#fafafa';rrect(10,4,108,120,10);x.fill();txt('NO',64,32,30,'#c4161c');txt('DUMPING',64,64,19,'#111');txt('FINE $500',64,96,17,'#111')});
 cell(7,()=>{x.fillStyle='#c4161c';x.beginPath();x.arc(64,64,58,0,7);x.fill();x.fillStyle='#fff';x.fillRect(22,54,84,20)});
 ['OCEAN AVE','PALM ST','VISTA BLVD','SUNSET DR'].forEach((n,i)=>cell(8+i,()=>{x.fillStyle='#1d6b3c';rrect(2,44,124,44,5);x.fill();x.strokeStyle='#fff';x.lineWidth=2;rrect(6,48,116,36,3);x.stroke();txt(n,64,67,n.length>9?17:20,'#fff')}));
 const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;t.anisotropy=8;return t})();
const sign2Mat=new THREE.MeshStandardMaterial({map:sign2Tex,side:THREE.DoubleSide,roughness:.4,metalness:.25,envMapIntensity:1.1});
const litTex=(()=>{const[c,x]=cv(256,256);x.clearRect(0,0,256,256);const cell=(i,fn)=>{x.save();x.translate((i%4)*64,Math.floor(i/4)*64);fn();x.restore()};
 for(let k=0;k<4;k++)cell(k,()=>{x.fillStyle=pick(['#f2f0e8','#e6e0cc','#d8d4c4']);x.beginPath();x.moveTo(12,32);for(let a=0;a<9;a++){const an=a/9*6.28;x.lineTo(32+Math.cos(an)*(14+rnd()*8),32+Math.sin(an)*(13+rnd()*8))}x.fill();x.strokeStyle='rgba(0,0,0,.25)';x.lineWidth=1;x.stroke()});
 cell(4,()=>{x.fillStyle='#d9d4c8';x.fillRect(22,8,20,48);x.fillStyle='#c4251c';x.fillRect(22,22,20,16)});cell(5,()=>{x.fillStyle='#e8e4d8';x.beginPath();x.moveTo(14,50);x.lineTo(20,12);x.lineTo(44,12);x.lineTo(50,50);x.fill();x.fillStyle='#c4251c';x.fillRect(18,26,28,8)});
 cell(6,()=>{x.fillStyle='rgba(235,235,235,.8)';for(let a=0;a<3;a++){x.beginPath();x.ellipse(24+a*8,30+a*4,16,10,a,0,7);x.fill()}});
 for(let k=7;k<11;k++)cell(k,()=>{x.fillStyle=pick(['#7a5a2a','#5a6a2a','#8a4a22','#9a7a30']);x.beginPath();x.ellipse(32,32,22,9,rnd()*3,0,7);x.fill();x.strokeStyle='rgba(0,0,0,.35)';x.beginPath();x.moveTo(12,32);x.lineTo(52,32);x.stroke()});
 for(let k=11;k<14;k++)cell(k,()=>{x.fillStyle=pick(['#e8c23a','#3a8ad8','#e8583a']);x.fillRect(14,18,36,28);x.fillStyle='rgba(0,0,0,.3)';for(let a=0;a<4;a++)x.fillRect(18,22+a*6,28,2)});
 cell(14,()=>{x.fillStyle='#2f7a3a';x.fillRect(24,10,16,44);x.fillStyle='#e8e4d0';x.fillRect(24,26,16,12)});cell(15,()=>{x.fillStyle='#5a4a3a';x.beginPath();x.arc(32,32,5,0,7);x.fill()});
 const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;t.anisotropy=4;return t})();
const manTex=(()=>{const[c,x]=cv(128,128);x.fillStyle='#2a2a2a';x.beginPath();x.arc(64,64,62,0,7);x.fill();x.strokeStyle='#454545';x.lineWidth=3;x.beginPath();x.arc(64,64,52,0,7);x.stroke();x.strokeStyle='#161616';x.lineWidth=2;for(let a=-48;a<=48;a+=12){x.beginPath();x.moveTo(64+a,22);x.lineTo(64+a,106);x.stroke()}x.fillStyle='#555';x.font='bold 12px Arial';x.textAlign='center';x.fillText('LS WATER',64,18);noiseFill(x,128,128,22);const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;return t})();
const drainTex=(()=>{const[c,x]=cv(128,64);x.fillStyle='#161616';x.fillRect(0,0,128,64);x.fillStyle='#3a3a3a';x.fillRect(2,2,124,60);for(let a=6;a<124;a+=8){x.fillStyle='#0a0a0a';x.fillRect(a,6,4,52)}x.strokeStyle='#555';x.lineWidth=2;x.strokeRect(1,1,126,62);const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;return t})();
const steamUni={l:{value:1}};let STEAM=null;
function buildExtras(){
 // signs
 if(SG2.length)addMesh(merge(SG2),sign2Mat,true,true);
 // litter & leaves on sidewalks (static decals)
 {const L=[];for(let n=0;n<(IS_MOBILE?500:1100);n++){const i=ri(0,N-1),j=ri(0,N-1),s=ri(0,3),[x,z]=sidePos(i,j,s,rr(-27,27),rr(.6,4.6)),k=ri(0,15),sz=k>=7&&k<=10?rr(.35,.6):k===15?.06:rr(.12,.3),g=new THREE.PlaneGeometry(sz,sz),u=g.attributes.uv,cx=k%4,cy=Math.floor(k/4);for(let q=0;q<u.count;q++)u.setXY(q,(cx+u.getX(q))/4,1-(cy+1-u.getY(q))/4);g.rotateX(-Math.PI/2);L.push(G(g,null,x,TOPY+.012+rnd()*.004,z,0,rnd()*6.28,0))}
  const m=addMesh(merge(L),new THREE.MeshStandardMaterial({map:litTex,alphaTest:.4,roughness:.9,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}),false,true)}
 // sidewalk stains / gum / wet patches
 {const dg=new THREE.CircleGeometry(1,12);dg.rotateX(-Math.PI/2);const L=[];for(let n=0;n<420;n++){const i=ri(0,N-1),j=ri(0,N-1),s=ri(0,3),[x,z]=sidePos(i,j,s,rr(-28,28),rr(.5,4.6)),big=rnd()<.18;L.push({x,y:TOPY+.02,z,s:big?rr(.7,1.6):rr(.05,.14),sz:rr(.6,1.3),ry:rnd()*6})}
  const sm=new THREE.MeshBasicMaterial({map:radial('rgba(20,16,12,.34)','rgba(20,16,12,0)'),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});instanced(dg,sm,L,false)}
 // manholes, drains, steam
 {const mg=new THREE.CircleGeometry(.46,24);mg.rotateX(-Math.PI/2);const L=[],S=[];for(let n=0;n<70;n++){const ax=rnd()<.5,k=ri(0,5),t=rr(-HALF+25,HALF-25),o=pick([-4,4,-6.3,6.3,2.3,-2.3]);const x=ax?t:rc(k)+o,z=ax?rc(k)+o:t;L.push({x,y:.045,z,ry:rnd()*6});if(n<12)S.push([x,z])}
  instanced(mg,new THREE.MeshStandardMaterial({map:manTex,roughness:.6,metalness:.5,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4}),L,false);
  const dgm=new THREE.PlaneGeometry(1.1,.42);dgm.rotateX(-Math.PI/2);const D=[];for(let i=0;i<N;i++)for(let j=0;j<N;j++)for(let s=0;s<4;s++)for(const e of[-1,1]){if(rnd()<.55)continue;const[x,z]=sidePos(i,j,s,e*rr(14,20),-.3);D.push({x,y:.046,z,ry:s%2?Math.PI/2:0})}
  instanced(dgm,new THREE.MeshStandardMaterial({map:drainTex,roughness:.6,metalness:.4,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4}),D,false);
  window.STEAMSRC=S}
 // utility poles with crossarms, transformers and sagging wires
 {const lines=[],poleList=[];for(const i of[1,3])for(let j=0;j<N;j++)for(const t of[-20,20]){const x=bc(i)+B/2-.6,z=bc(j)+t;poleList.push([x,z]);
   PG.push(G(cyl(.13,.19,10.4,10),'#5a4630',x,5.37,z),G(box(2.4,.13,.13),'#4a3a28',x,9.7,z),G(box(2.0,.11,.11),'#4a3a28',x,8.9,z),G(box(.12,1.2,.12),'#4a3a28',x+.55,9.2,z,0,0,.6));
   for(const o of[-1,-.4,.4,1])PG.push(G(cyl(.04,.05,.2,8),'#8ab0b8',x+o,9.85,z));if(rnd()<.35)PG.push(G(cyl(.3,.3,.75,12),'#7a7f82',x+.5,7.7,z),G(cyl(.07,.07,.1,8),'#222',x+.5,8.15,z))}
  const wires=[];for(let a=0;a<poleList.length-1;a++){const A=poleList[a],Bq=poleList[a+1];if(Math.abs(A[0]-Bq[0])>1||Math.abs(A[1]-Bq[1])>45||Bq[1]<A[1])continue;for(const o of[-1,-.4,.4,1]){const y0=9.9;let px=A[0]+o,py=y0,pz=A[1];for(let q=1;q<=10;q++){const f=q/10,nx=A[0]+o,nz=A[1]+(Bq[1]-A[1])*f,ny=y0-1.1*4*f*(1-f);wires.push(px,py,pz,nx,ny,nz);px=nx;py=ny;pz=nz}}}
  const wg=new THREE.BufferGeometry();wg.setAttribute('position',new THREE.Float32BufferAttribute(wires,3));scene.add(new THREE.LineSegments(wg,new THREE.LineBasicMaterial({color:0x1a1a1a})))}
 // fallen coconuts
 {const L=[];PALMS.forEach(p=>{if(rnd()<.45)for(let k=0;k<ri(1,3);k++){const a=rnd()*6.28,r=rr(.8,3);L.push({x:p.x+Math.cos(a)*r,y:.3,z:p.z+Math.sin(a)*r,s:rr(.12,.16),c:pick([0x6b4a28,0x7a5530,0x6f8a34])});}});
  if(L.length)instanced(new THREE.SphereGeometry(1,10,8),new THREE.MeshStandardMaterial({roughness:.85}),L.filter(l=>l.y===.3&&Math.abs(l.x)<235&&Math.abs(l.z)<235),false)}
 // bus shelters
 {const gl=[],frm=[];for(const[i,j,s] of[[1,1,1],[3,1,3],[1,3,0],[3,3,2],[2,0,2],[0,2,1]]){const[x,z,ox,oz]=sidePos(i,j,s,rr(-6,6),2.6),ry=Math.atan2(ox,oz);const P=(g,a,b,c)=>place(g,x,a,z,ry,0).applyMatrix4(new THREE.Matrix4());
    const mk=(g,col,lx,ly,lz,rx=0)=>place(G(g,col,lx,ly,lz,rx),x,.17,z,ry);
    for(const sx of[-1.6,1.6])for(const sz of[-.7,.7])PG.push(mk(box(.07,2.5,.07),'#2a2d30',sx,1.25,sz));PG.push(mk(box(3.5,.1,1.7),'#2a2d30',0,2.55,0),mk(box(3.3,.05,.5),'#d8d8d0',0,2.62,-.5),mk(box(1.8,.06,.5),'#6a4a2a',0,.48,-.5),mk(box(.06,.5,.5),'#2a2d30',-.8,.25,-.5),mk(box(.06,.5,.5),'#2a2d30',.8,.25,-.5));
    gl.push(mk(box(3.2,2.2,.03),'#aac8d4',0,1.25,-.72),mk(box(.03,2.2,1.3),'#aac8d4',-1.6,1.25,0),mk(box(.03,2.2,1.3),'#aac8d4',1.6,1.25,0));
    SG.push(place(G(signQuad(ri(0,31),1.05,1.7,0,0,0,0),null,1.8,1.25,-.1,0,Math.PI/2,0),x,.17,z,ry));PG.push(mk(box(.08,1.9,1.15),'#222',1.75,1.25,-.1))}
  addMesh(merge(gl),new THREE.MeshStandardMaterial({color:0xcfe6ee,roughness:.05,metalness:.2,transparent:true,opacity:.28,envMapIntensity:2,side:THREE.DoubleSide,depthWrite:false}),false,false)}
}

// ===== BINS, LITTER, SMOKE/STEAM =====
LIB.bin=prop([
 Pl(lathe([[0,0],[.3,0],[.33,.03],[.355,.1],[.375,.86],[.385,.9]],24),'#27402f'),
 Pl(lathe([[.385,.9],[.405,.93],[.405,1.0],[.37,1.06],[.24,1.1],[.185,1.09],[.17,1.03],[.17,.96]],26),'#1d2c23'),
 Pl(cyl(.34,.34,.02,20),'#050505',0,.9,0),
 Pl(lathe([[.0,0],[.14,0],[.16,.06],[.15,.14],[.1,.2]],12),'#0b0b0b',0,.84,0),
 Mt(tor(.378,.012,6.28,26),'#8a8f93',0,.28,0,Math.PI/2),Mt(tor(.382,.012,6.28,26),'#8a8f93',0,.62,0,Math.PI/2),Mt(tor(.388,.014,6.28,26),'#8a8f93',0,.88,0,Math.PI/2),
 Pl(box(.3,.28,.025),'#161d19',0,.55,.372,-.04),Mt(box(.2,.025,.03),'#9a9fa3',0,.66,.39),Mt(box(.02,.28,.02),'#777',-.14,.55,.376),
 Mt(box(.12,.12,.012),'#d8d8d0',0,.4,.368),Mt(cyl(.012,.012,.1,6),'#8a8f93',.2,1.12,0,0,0,Math.PI/2),
 Pl(box(.7,.02,.7),'#1a1a1a',0,.01,0)]);
LIB.binW=prop([
 ...[...Array(28)].map((_,i)=>{const a=i/28*6.2832;return Mt(cyl(.007,.007,.78,5),'#1b1d1f',Math.cos(a)*.36,.5,Math.sin(a)*.36)}),
 ...[.12,.34,.56,.78,.9].map(y=>Mt(tor(.36+(y>.8?.02:0),.01,6.28,28),'#1b1d1f',0,y,0,Math.PI/2)),
 Mt(cyl(.36,.36,.02,22),'#1b1d1f',0,.08,0),
 ...[0,1,2,3].map(i=>Mt(cyl(.014,.014,.2,6),'#1b1d1f',Math.cos(i*1.571+.78)*.28,.0,Math.sin(i*1.571+.78)*.28)),
 Pl(lathe([[0,.12],[.3,.14],[.35,.5],[.37,.88],[.33,.94],[.2,.98],[.08,1.0],[0,.97]],16),'#101214'),
 Pl(sph(.14,8,6),'#16181a',.08,1.03,.04),Pl(sph(.11,8,6),'#0e1012',-.12,1.0,-.08),
 Mt(tor(.37,.012,6.28,28),'#232628',0,.9,0,Math.PI/2)]);
// ----- litter library -----
const LTM={m:new THREE.MeshStandardMaterial({vertexColors:true,roughness:.3,metalness:.85,envMapIntensity:1.4}),
 p:new THREE.MeshStandardMaterial({vertexColors:true,roughness:.88,metalness:0}),
 b:new THREE.MeshStandardMaterial({vertexColors:true,roughness:.14,metalness:0,envMapIntensity:1.6}),
 bag:new THREE.MeshStandardMaterial({vertexColors:true,roughness:.4,metalness:0,transparent:true,opacity:.86,side:THREE.DoubleSide,depthWrite:false})};
const newsTex=(()=>{const W=256,H=352,[c,x]=cv(W,H);x.fillStyle='#d6d1c0';x.fillRect(0,0,W,H);noiseFill(x,W,H,14);
 x.fillStyle='#161616';x.fillRect(10,12,W-20,3);x.font='bold 30px Georgia,serif';x.textAlign='center';x.fillText('THE DAILY LEDGER',W/2,46);x.fillRect(10,56,W-20,2);x.fillRect(10,60,W-20,1);
 x.fillStyle='#222';x.font='bold 17px Georgia,serif';x.textAlign='left';x.fillText('CITY HALL VOTES ON',12,86);x.fillText('WATERFRONT PLAN',12,106);
 const ph=x.createImageData(100,70);for(let i=0;i<ph.data.length;i+=4){const v=60+Math.random()*130;ph.data[i]=ph.data[i+1]=ph.data[i+2]=v;ph.data[i+3]=255}x.putImageData(ph,W-114,70);
 x.fillStyle='rgba(40,40,40,.85)';for(let col=0;col<4;col++){const cx=12+col*61;for(let r=0;r<34;r++){const y=146+r*5.6;if(col===3&&y<110)continue;let w=50+Math.random()*8;if(Math.random()<.12)w*=.5;x.fillRect(cx,y,w,1.5)}x.fillRect(cx+60,140,.8,200)}
 for(let r=0;r<10;r++){const y=118+r*3.4;x.fillRect(12,y,150,1.3)}
 x.fillStyle='rgba(120,100,50,.1)';x.fillRect(0,0,W,H);for(let i=0;i<200;i++){x.fillStyle='rgba(60,45,25,'+Math.random()*.07+')';x.beginPath();x.arc(Math.random()*W,Math.random()*H,Math.random()*9,0,7);x.fill()}
 x.fillStyle='rgba(0,0,0,.1)';x.fillRect(W/2-1,0,2,H);
 return tex(c,[1,1],true)})();
const LTX=(()=>{const o={};const white=g=>G(g,'#ffffff');
 const can=()=>lathe([[0,0],[.027,0],[.031,.006],[.033,.014],[.033,.106],[.031,.116],[.027,.12],[.027,.123],[0,.123]],14);
 o.can0=white(can());o.can1=G(can(),'#ffffff',.06,.033,0,0,0,Math.PI/2);o.can2=G(can(),'#ffffff',.04,.03,0,.25,0,Math.PI/2+.2,1,.72,1.2);
 o.can3=G(can(),'#ffffff',.0,.02,0,0,.4,Math.PI/2+.1,.9,.5,1.45);
 const cup=()=>lathe([[0,0],[.028,0],[.03,.004],[.045,.11],[.049,.116],[.051,.122],[0,.122]],14);
 o.cup0=white(cup());o.cup1=G(cup(),'#ffffff',.06,.047,0,0,0,Math.PI/2);
 o.bot=G(lathe([[0,0],[.03,0],[.034,.01],[.034,.17],[.03,.21],[.014,.235],[.014,.26],[.017,.265],[0,.265]],12),'#ffffff',.13,.034,0,0,0,Math.PI/2);
 const crumple=(r,seed,flat)=>{const g=new THREE.IcosahedronGeometry(r,2),R=rng(seed),p=g.attributes.position,m={};for(let i=0;i<p.count;i++){const k=p.getX(i).toFixed(3)+p.getY(i).toFixed(3)+p.getZ(i).toFixed(3);if(!(k in m))m[k]=.62+R()*.75;const f=m[k];p.setXYZ(i,p.getX(i)*f,p.getY(i)*f*flat,p.getZ(i)*f)}g.computeVertexNormals();return g};
 o.cr0=G(crumple(.07,3,.75),'#ffffff',0,.045,0);o.cr1=G(crumple(.05,9,.8),'#ffffff',0,.035,0);o.cr2=G(crumple(.09,21,.6),'#ffffff',0,.05,0);
 o.wrap=G(crumple(.045,31,.5),'#ffffff',0,.025,0);o.bag=G(crumple(.14,41,.34),'#ffffff',0,.04,0);
 o.sheet0=sheet(.32,.44,.0,.0,11);o.sheet1=sheet(.32,.44,.05,.0,12);o.sheet2=sheet(.32,.44,.03,.45,13);o.sheet3=sheet(.3,.4,.07,.15,14);
 o.card=G(new THREE.BoxGeometry(.46,.012,.34),'#9a7a4c',0,.008,0,0,0,.0);
 return o})();
function sheet(w,h,curl,fold,seed){const g=new THREE.PlaneGeometry(w,h,8,10),R=rng(seed),p=g.attributes.position;const f=R()*6;
 for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i);let z=curl*Math.sin(x/w*3.14+f)*(.6+.4*Math.sin(y*9+f))+Math.sin(x*20+y*17+f)*.004*(1+curl*8);if(fold)z+=Math.abs(y)*fold*(y>0?1:.15)*(.7+.3*Math.sin(x*6));p.setZ(i,z+.004)}
 g.rotateX(-Math.PI/2);g.computeVertexNormals();g.setAttribute('color',new THREE.BufferAttribute(new Float32Array(p.count*3).fill(1),3));g.translate(0,.003,0);return g}
const paperMat=new THREE.MeshStandardMaterial({map:newsTex,vertexColors:true,roughness:.92,side:THREE.DoubleSide});
function scatterLitter(){
 const L={};const mk=(k,geo,mat)=>{L[k]={geo,mat,list:[]}};
 ['can0','can1','can2','can3'].forEach(k=>mk(k,LTX[k],LTM.m));['cup0','cup1','cr0','cr1','cr2','wrap','card'].forEach(k=>mk(k,LTX[k],LTM.p));mk('bot',LTX.bot,LTM.b);mk('bag',LTX.bag,LTM.bag);['sheet0','sheet1','sheet2','sheet3'].forEach(k=>mk(k,LTX[k],paperMat));
 const canC=[0xc8261e,0xc9ccd0,0x1c4fa8,0x1f8a3a,0xd9a21b,0x9a9fa5,0x2a2a2e,0xb0b4b8],cupC=[0xf2f0ea,0xc8261e,0xb08a60,0xf2f0ea,0x2a6a3a],wrapC=[0xe0b020,0xc8261e,0xe8e4d8,0x3a6ab0,0xe8e4d8],botC=[0xbfd8e0,0xbfd8e0,0x4f8a50,0x8a5a20,0xdde8ee],paperC=[0xf0ece0,0xe4dfcf,0xd8d2c0,0xf6f2e8],bagC=[0xf4f4f4,0xe8e8ec,0x2a2a2a,0xd0e0f0];
 const wsum=[['sheet',.26],['cr',.15],['can',.17],['cup',.12],['bot',.07],['bag',.06],['card',.04],['wrap',.08],['sheet',.05]];
 const addOne=(x,y,z,kind)=>{const t=kind||(()=>{let r=rnd(),a=0;for(const[k,w] of wsum){a+=w;if(r<a)return k}return'sheet'})();const ry=rnd()*6.28,s=rr(.9,1.15);
  if(t==='sheet')L['sheet'+ri(0,3)].list.push({x,y,z,ry,s,c:pick(paperC)});
  else if(t==='cr')L['cr'+ri(0,2)].list.push({x,y,z,ry,s,c:pick(paperC)});
  else if(t==='can')L['can'+(rnd()<.35?0:rnd()<.5?1:rnd()<.5?2:3)].list.push({x,y,z,ry,s,c:pick(canC)});
  else if(t==='cup')L['cup'+ri(0,1)].list.push({x,y,z,ry,s,c:pick(cupC)});
  else if(t==='bot')L.bot.list.push({x,y,z,ry,s,c:pick(botC)});
  else if(t==='bag')L.bag.list.push({x,y,z,ry,s:rr(.7,1.2),c:pick(bagC)});
  else if(t==='card')L.card.list.push({x,y,z,ry,s:rr(.6,1.3),c:0xc8a878});
  else L.wrap.list.push({x,y,z,ry,s,c:pick(wrapC)})};
 [...LISTS.bin,...LISTS.binW].forEach(b=>{const n=ri(5,12);for(let k=0;k<n;k++){const a=rnd()*6.28,r=.35+Math.pow(rnd(),1.6)*1.6;addOne(b.x+Math.cos(a)*r,b.y+.004,b.z+Math.sin(a)*r)}
  if(rnd()<.5){const top=b.y+(LISTS.bin.includes(b)?1.0:.92);for(let k=0;k<ri(2,4);k++){const a=rnd()*6.28,r=rnd()*.14;L[pick(['cr0','cr1','cr2','cup0'])].list.push({x:b.x+Math.cos(a)*r,y:top+rr(-.03,.04),z:b.z+Math.sin(a)*r,ry:rnd()*6.28,s:rr(.8,1.1),c:pick(paperC.concat(cupC))})}}});
 for(let i=0;i<N;i++)for(let j=0;j<N;j++)for(let s=0;s<4;s++)for(let k=0;k<(IS_MOBILE?7:11);k++){const t=rr(-27,27),inGut=rnd()<.28,o=inGut?rr(-1.1,-.3):(rnd()<.35?rr(3.8,4.4):rr(.3,4.2)),[x,z]=sidePos(i,j,s,t,o),y=inGut?.03:.175;
  const cnt=ri(1,3);for(let q=0;q<cnt;q++)addOne(x+rr(-.5,.5),y,z+rr(-.5,.5),inGut&&rnd()<.5?pick(['sheet','can','cr']):null)}
 Object.values(L).forEach(e=>{if(e.list.length)instanced(e.geo,e.mat,e.list,false)});
 window.LITTER=Object.values(L).filter(e=>e.list.length)}
// ----- NYC style steam stacks + natural smoke -----
const LIBSTK=prop([...[0,1,2,3,4,5].map(i=>Pl(cyl(.34-i*.012,.355-i*.012,.5,20),i%2?'#f1efe8':'#e4621a',0,.25+i*.5,0)),Pl(cyl(.46,.3,.34,20),'#e4621a',0,3.15,0),Pl(cyl(.5,.46,.06,20),'#f1efe8',0,3.34,0),Pl(cyl(.48,.48,.05,20),'#2a2a2c',0,3.4,0),Pl(cyl(.5,.5,.16,20),'#6a6d70',0,.08,0),
 Mt(tor(.36,.02,6.28,20),'#6a6d70',0,.5,0,Math.PI/2),Mt(tor(.37,.02,6.28,20),'#6a6d70',0,2.0,0,Math.PI/2),Pl(box(.2,.04,.5),'#2a2a2c',0,3.38,0,0,.0,0),Pl(box(.5,.04,.2),'#2a2a2c',0,3.39,0)]);
const smokeUni={l:{value:1},scl:{value:700},wind:{value:new THREE.Vector2(.7,.3)}};let SMK=null;
function buildFX(){
 scatterLitter();
 const stk=[];const em=[];
 for(let n=0;n<9;n++){const i=ri(0,4),j=ri(0,4),s=ri(0,3),t=pick([-24,24,-22,22]),[x,z,ox,oz]=sidePos(i,j,s,t,rr(.9,1.4));stk.push({x,y:.17,z,ry:rnd()*6.28,s:1});em.push({x,y:.17+3.45,z,n:34,h:rr(13,19),w:rr(.55,.8),sp:rr(1.3,1.8),a:1,spread:.7})}
 if(stk.length)instanced(LIBSTK.p,propP,stk,true);
 (window.STEAMSRC||[]).forEach(p=>em.push({x:p[0],y:.1,z:p[1],n:20,h:rr(5,8),w:rr(.28,.4),sp:rr(.9,1.3),a:.8,spread:.35}));
 ROOFSTEAM.forEach(r=>em.push({x:r.x,y:r.y,z:r.z,n:Math.round(10+r.k*10),h:4+r.k*5,w:.25+r.k*.4,sp:.8+r.k*.5,a:.5+r.k*.3,spread:.4+r.k*.3}));
 (window.FOUNTAINS||[]).forEach(f=>em.push({x:f.x,y:f.y,z:f.z,n:14,h:2.4,w:.4,sp:.9,a:.28,spread:.5}));
 const T=em.reduce((a,e)=>a+e.n,0),pos=new Float32Array(T*3),al=new Float32Array(T),sz=new Float32Array(T),rot=new Float32Array(T),sd=new Float32Array(T),ag=[];
 em.forEach(e=>{for(let k=0;k<e.n;k++){ag.push({e,age:rnd()*e.h/e.sp,life:e.h/e.sp*rr(.85,1.15),ox:rr(-1,1),oz:rr(-1,1),ph:rnd()*6.28});rot[ag.length-1]=rnd()*6.28;sd[ag.length-1]=rnd()*50}});
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('al',new THREE.BufferAttribute(al,1));g.setAttribute('sz',new THREE.BufferAttribute(sz,1));g.setAttribute('rot',new THREE.BufferAttribute(rot,1));g.setAttribute('sd',new THREE.BufferAttribute(sd,1));
 const mat=new THREE.ShaderMaterial({uniforms:smokeUni,transparent:true,depthWrite:false,
  vertexShader:'attribute float al;attribute float sz;attribute float rot;attribute float sd;uniform float scl;varying float vA;varying float vR;varying float vS;void main(){vA=al;vR=rot;vS=sd;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=min(sz*scl/-mv.z,420.);gl_Position=projectionMatrix*mv;}',
  fragmentShader:'uniform float l;varying float vA;varying float vR;varying float vS;float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}void main(){vec2 q=gl_PointCoord-.5;float c=cos(vR),s=sin(vR);vec2 u=vec2(c*q.x-s*q.y,s*q.x+c*q.y);float d=length(u)*2.;float base=smoothstep(1.,.15,d);float nz=n(u*3.5+vS)*.55+n(u*8.+vS*1.7)*.3+n(u*17.+vS*.6)*.15;float a=base*smoothstep(.12,.85,nz+base*.55)*vA;if(a<.003)discard;vec3 col=mix(vec3(.74,.76,.8),vec3(.97,.97,.98),nz)*l;gl_FragColor=vec4(col,a*.5);}'});
 SMK=new THREE.Points(g,mat);SMK.frustumCulled=false;SMK.renderOrder=5;scene.add(SMK);SMK.userData.ag=ag;window.SMKPTS=SMK}
function stepSteam(dt){if(typeof stepFalls==='function')stepFalls(dt);if(typeof stepBirds==='function')stepBirds(dt);if(!SMK||!SMK.visible)return;const a=SMK.userData.ag,P=SMK.geometry.attributes.position,A=SMK.geometry.attributes.al,Z=SMK.geometry.attributes.sz,wx=smokeUni.wind.value.x,wz=smokeUni.wind.value.y,T=simT;
 for(let i=0;i<a.length;i++){const p=a[i],e=p.e;p.age+=dt;if(p.age>p.life){p.age=0;p.ox=rr(-1,1);p.oz=rr(-1,1)}const t=p.age/p.life,r=Math.pow(t,.7);
  const y=e.y+p.age*e.sp*(1-.28*t)+Math.sin(p.ph+T*.9)*.15*t;
  const dr=Math.pow(t,1.5)*e.h*.55,tx=Math.sin(T*.7+p.ph+t*5)*e.spread*t*1.4,tz=Math.cos(T*.6+p.ph*1.3+t*4)*e.spread*t*1.4;
  P.setXYZ(i,e.x+p.ox*e.w*.3+wx*dr+tx,y,e.z+p.oz*e.w*.3+wz*dr+tz);
  A.setX(i,Math.min(1,t*7)*(1-Math.pow(t,1.6))*e.a);Z.setX(i,e.w*(1.1+r*5.2))}
 P.needsUpdate=A.needsUpdate=Z.needsUpdate=true}

// ===== BROADLEAF TREES (per-leaf geometry) + 3D GRASS =====
const leafMaps=(()=>{const W=128,H=192,[c,x]=cv(W,H),[a,y]=cv(W,H);
 x.fillStyle='#78ab4a';x.fillRect(0,0,W,H);
 const path=(ctx,inset=0)=>{ctx.beginPath();ctx.moveTo(64,H-4);ctx.bezierCurveTo(14+inset,H-34,2+inset,86,40+inset,34);ctx.bezierCurveTo(50,18,58,8,64,3);ctx.bezierCurveTo(70,8,78,18,88-inset,34);ctx.bezierCurveTo(126-inset,86,114-inset,H-34,64,H-4);ctx.closePath()};
 const g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,'#5f9638');g.addColorStop(1,'#7fb650');x.fillStyle=g;path(x);x.fill();
 x.strokeStyle='rgba(190,220,130,.85)';x.lineWidth=3;x.beginPath();x.moveTo(64,H-6);x.lineTo(64,10);x.stroke();
 x.lineWidth=1.4;x.strokeStyle='rgba(170,205,110,.6)';for(let i=0;i<8;i++){const yy=H-26-i*19;x.beginPath();x.moveTo(64,yy);x.quadraticCurveTo(84,yy-14,112-i*3,yy-38+i*2);x.moveTo(64,yy);x.quadraticCurveTo(44,yy-14,16+i*3,yy-38+i*2);x.stroke()}
 x.strokeStyle='rgba(60,100,30,.22)';x.lineWidth=1;for(let i=0;i<40;i++){x.beginPath();const px=20+Math.random()*88,py=20+Math.random()*150;x.moveTo(px,py);x.lineTo(px+(Math.random()-.5)*14,py+(Math.random()-.5)*14);x.stroke()}
 x.strokeStyle='rgba(50,85,25,.55)';x.lineWidth=3;path(x);x.stroke();
 const id=x.getImageData(0,0,W,H);for(let i=0;i<id.data.length;i+=4){const n=(Math.random()-.5)*16;id.data[i]+=n;id.data[i+1]+=n;id.data[i+2]+=n*.6}x.putImageData(id,0,0);
 y.fillStyle='#000';y.fillRect(0,0,W,H);y.fillStyle='#fff';path(y,1);y.fill();
 const t=tex(c,[1,1],true),aa=tex(a,[1,1],false);t.anisotropy=4;return{map:t,alpha:aa}})();
const barkTex=(()=>{const[c,x]=cv(256,256);x.fillStyle='#6d5c4a';x.fillRect(0,0,256,256);for(let i=0;i<120;i++){const px=Math.random()*256,w=1+Math.random()*5,v=Math.random()<.5?'rgba(40,30,22,':'rgba(140,122,102,';x.fillStyle=v+(.05+Math.random()*.14)+')';let y=Math.random()*256,xx=px;for(let k=0;k<ri(3,9);k++){x.fillRect(xx,y,w,Math.random()*34+8);xx+=(Math.random()-.5)*3;y+=30}}noiseFill(x,256,256,9);for(let i=0;i<30;i++){x.fillStyle='rgba(100,125,80,'+Math.random()*.2+')';x.beginPath();x.arc(Math.random()*256,Math.random()*256,Math.random()*8,0,7);x.fill()}return tex(c,[1,1],true)})();
function patchLeafSway(mat,amp,flutter){mat.onBeforeCompile=sh=>{sh.uniforms.uTime=swayT;sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nuniform float uTime;').replace('#include <begin_vertex>','#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat ph=instanceMatrix[3][0]*.7+instanceMatrix[3][2]*.5;\n#else\nfloat ph=0.;\n#endif\nfloat hh=clamp(position.y/9.,0.,1.);hh*=hh;\ntransformed.x+=(sin(uTime*1.1+ph+position.y*.3)*.16+sin(uTime*2.3+ph*1.7)*.05)*hh*'+amp.toFixed(2)+';\ntransformed.z+=cos(uTime*.9+ph*1.3)*.1*hh*'+amp.toFixed(2)+';\n'+(flutter?'transformed+=vec3(sin(uTime*5.+(position.x+position.z)*6.+ph),cos(uTime*4.3+position.y*5.+ph),sin(uTime*4.7+position.x*7.))*.028*hh;\n':''))}};
const TV=[];
function makeTree(type,seed){
 const R=rng(seed),r=(a,b)=>a+R()*(b-a);
 const W={p:[],u:[],i:[]},Lf={p:[],u:[],n:[],c:[]};
 const P=[{trunkH:3.6,crownR:4.4,cy:6.6,sq:1,nPri:9,elev:[.5,1.05],lenK:1.0,leaf:.46,cols:[[.42,.62,.2],[.5,.7,.24],[.34,.55,.18],[.6,.78,.28]]},
  {trunkH:4.6,crownR:3.1,cy:8.6,sq:1.35,nPri:9,elev:[.9,1.3],lenK:.95,leaf:.5,cols:[[.3,.5,.17],[.38,.6,.2],[.46,.64,.2],[.26,.44,.15]]},
  {trunkH:2.8,crownR:4.9,cy:5.4,sq:.72,nPri:10,elev:[.25,.8],lenK:1.1,leaf:.5,cols:[[.22,.42,.14],[.28,.5,.17],[.34,.55,.18],[.2,.38,.12]]}][type];
 const V=(x,y,z)=>new THREE.Vector3(x,y,z);
 const tube=(a,b,r0,r1,sides=6)=>{const ax=b.clone().sub(a),len=ax.length();if(len<1e-4)return;ax.normalize();const t1=Math.abs(ax.y)<.9?V(0,1,0).cross(ax).normalize():V(1,0,0).cross(ax).normalize(),t2=ax.clone().cross(t1),base=W.p.length/3;
  for(let rI=0;rI<2;rI++){const c=rI?b:a,rad=rI?r1:r0;for(let s=0;s<=sides;s++){const an=s/sides*6.2832,ca=Math.cos(an),sa=Math.sin(an);W.p.push(c.x+(t1.x*ca+t2.x*sa)*rad,c.y+(t1.y*ca+t2.y*sa)*rad,c.z+(t1.z*ca+t2.z*sa)*rad);W.u.push(s/sides*(rad>.12?2:1),rI*len*.35)}}
  for(let s=0;s<sides;s++){const q=base+s,w=sides+1;W.i.push(q,q+w,q+1,q+1,q+w,q+w+1)}};
 const center=V(0,P.cy,0),crownR=P.crownR;
 const leaf=(p,dir,L)=>{const up=V(0,1,0),a=dir.clone().add(V(r(-.9,.9),r(-.5,.9),r(-.9,.9))).normalize();a.y-=.22;a.normalize();let s=a.clone().cross(up);if(s.lengthSq()<1e-4)s=V(1,0,0);s.normalize();const sr=r(-.9,.9);s.applyAxisAngle(a,sr);const n=s.clone().cross(a).normalize();if(n.y<0&&R()<.6){n.negate()}
  const w=L*r(.55,.7),mid=p.clone().addScaledVector(a,L*.5),lift=L*.09,mL=mid.clone().addScaledVector(s,-w/2).addScaledVector(n,lift),mR=mid.clone().addScaledVector(s,w/2).addScaledVector(n,lift),tip=p.clone().addScaledVector(a,L*.96).addScaledVector(n,-L*.11),m0=mid.clone().addScaledVector(n,-L*.02);
  const vs=[p,mL,m0,mR,tip],uv=[[.5,0],[.02,.5],[.5,.5],[.98,.5],[.5,1]],base=Lf.p.length/3;
  const rel=p.clone().sub(center);rel.y/=P.sq;const d=Math.min(1,rel.length()/crownR),col=pick(P.cols),vv=(.3+.26*d*d+r(-.04,.04))*.8;
  vs.forEach((v,k)=>{Lf.p.push(v.x,v.y,v.z);Lf.u.push(uv[k][0],uv[k][1]);const rd=v.clone().sub(center);rd.y/=P.sq;rd.normalize();const nn=n.clone().multiplyScalar(.4).addScaledVector(rd,.6).normalize();Lf.n.push(nn.x,nn.y,nn.z);const tint=k===4?1.05:1;Lf.c.push(col[0]*vv*tint,col[1]*vv*tint,col[2]*vv*tint)});
  Lf.i=Lf.i||[];Lf.i.push(base,base+1,base+2,base,base+2,base+3,base+1,base+4,base+2,base+2,base+4,base+3)};
 const cluster=(p,dir,n,sp)=>{for(let k=0;k<n;k++)leaf(p.clone().add(V(r(-sp,sp),r(-sp,sp),r(-sp,sp))),dir,P.leaf*r(.8,1.2))};
 const tubePath=(pts,rs,sides)=>{const n=pts.length,base=W.p.length/3;let pn=null,va=0;
  for(let k=0;k<n;k++){const tan=(k===0?pts[1].clone().sub(pts[0]):k===n-1?pts[n-1].clone().sub(pts[n-2]):pts[k+1].clone().sub(pts[k-1])).normalize();let t1;
   if(!pn)t1=(Math.abs(tan.y)<.9?V(0,1,0):V(1,0,0)).cross(tan).normalize();else t1=pn.clone().sub(tan.clone().multiplyScalar(pn.dot(tan))).normalize();pn=t1;const t2=tan.clone().cross(t1);
   if(k)va+=pts[k].distanceTo(pts[k-1]);
   for(let s=0;s<=sides;s++){const an=s/sides*6.2832,ca=Math.cos(an),sa=Math.sin(an),rad=rs[k];W.p.push(pts[k].x+(t1.x*ca+t2.x*sa)*rad,pts[k].y+(t1.y*ca+t2.y*sa)*rad,pts[k].z+(t1.z*ca+t2.z*sa)*rad);W.u.push(s/sides,va*.1)}}
  for(let k=0;k<n-1;k++)for(let s=0;s<sides;s++){const q=base+k*(sides+1)+s,w=sides+1;W.i.push(q,q+w,q+1,q+1,q+w,q+w+1)}};
 const branch=(p0,dir,len,rad,depth)=>{const segs=depth===0?4:3,d=dir.clone(),pts=[p0.clone()],rs=[rad];let p=p0.clone();
  for(let k=0;k<segs;k++){d.add(V(r(-.14,.14),r(-.03,.16)-(depth>1?.06:0),r(-.14,.14))).normalize();p=p.clone().addScaledVector(d,len/segs);pts.push(p);rs.push(rad*(1-(k+1)/segs*.65))}
  tubePath(pts,rs,depth<2?8:5);
  if(depth<2){for(let k=1;k<=segs;k++){const ns=depth===0?2:ri(1,2);for(let q=0;q<ns;q++){if(R()<.3)continue;const pp=pts[k-1].clone().lerp(pts[k],r(.25,1)),up=V(r(-1,1),r(-.2,1),r(-1,1)).normalize(),nd=d.clone().multiplyScalar(.6).add(up.multiplyScalar(.8)).normalize();branch(pp,nd,len*r(.45,.68),rs[k]*.72,depth+1)}}}
  if(depth===2){const nl=IS_MOBILE?7:11;for(let k=1;k<=segs;k++)for(let q=0;q<nl/ (segs>2?1.6:1);q++){const pp=pts[k-1].clone().lerp(pts[k],r(.1,1));leaf(pp,d,P.leaf*r(.8,1.2))}cluster(p,d,IS_MOBILE?5:8,.14)}else if(depth===1){cluster(p,d,IS_MOBILE?4:7,.3)}};
 // trunk
 const pts=[V(0,0,0)];const lean=V(r(-.4,.4),0,r(-.4,.4));for(let k=1;k<=5;k++)pts.push(V(lean.x*k/5*Math.sin(k*.9)+r(-.08,.08),P.trunkH*k/5,lean.z*k/5*Math.cos(k*.8)+r(-.08,.08)));
 {const rs=pts.map((_,k)=>(k===0?.62:.46-(.26)*k/5));tubePath(pts,rs,10)}
 for(let k=0;k<5;k++){const a=k/5*6.28+r(-.4,.4);tubePath([V(Math.cos(a)*.75,0,Math.sin(a)*.75),V(Math.cos(a)*.5,.4,Math.sin(a)*.5),V(Math.cos(a)*.15,1.0,Math.sin(a)*.15)],[.08,.12,.16],5)}
 const top=pts[5];
 for(let k=0;k<P.nPri;k++){const az=k/P.nPri*6.2832+r(-.4,.4),el=r(P.elev[0],P.elev[1]),dir=V(Math.cos(az)*Math.cos(el)*.9,Math.sin(el),Math.sin(az)*Math.cos(el)*.9).normalize(),h=k<P.nPri*.7?1:r(.55,.85),st=top.clone().lerp(pts[3],1-h);branch(st,dir,crownR*P.lenK*r(.85,1.15),.15,0)}
 branch(top,V(r(-.2,.2),1,r(-.2,.2)).normalize(),crownR*.8,.15,0);
 const wg=new THREE.BufferGeometry();wg.setAttribute('position',new THREE.Float32BufferAttribute(W.p,3));wg.setAttribute('uv',new THREE.Float32BufferAttribute(W.u,2));wg.setIndex(W.i);wg.computeVertexNormals();
 const lg=new THREE.BufferGeometry();lg.setAttribute('position',new THREE.Float32BufferAttribute(Lf.p,3));lg.setAttribute('uv',new THREE.Float32BufferAttribute(Lf.u,2));lg.setAttribute('normal',new THREE.Float32BufferAttribute(Lf.n,3));lg.setAttribute('color',new THREE.Float32BufferAttribute(Lf.c,3));lg.setIndex(Lf.i);
 return{wood:wg,leaves:lg}}
let LEAFMAT=null,WOODMAT=null;
function buildTrees(){
 if(!TREES.length)return;const types=[0,1,2];const per=[[],[],[]];TREES.forEach((t,i)=>per[t.v!==undefined?t.v:(t.v=(i*7+ri(0,2))%3)].push(t));
 LEAFMAT=new THREE.MeshStandardMaterial({map:leafMaps.map,alphaMap:leafMaps.alpha,alphaTest:.5,vertexColors:true,side:THREE.DoubleSide,roughness:.85,metalness:0,envMapIntensity:.45});patchLeafSway(LEAFMAT,1,true);
 WOODMAT=new THREE.MeshStandardMaterial({map:barkTex,roughness:.95,color:0xc4b4a2});patchLeafSway(WOODMAT,.35,false);
 window.TREEMESH=[];
 types.forEach(vi=>{const list=per[vi];if(!list.length)return;const geo=makeTree(vi,vi*977+13);const mk=(g,m)=>{const im=new THREE.InstancedMesh(g,m,list.length),d=new THREE.Object3D();list.forEach((p,i)=>{d.position.set(p.x,p.y,p.z);d.rotation.set(0,p.ry,0);d.scale.setScalar(p.s);d.updateMatrix();im.setMatrixAt(i,d.matrix)});im.castShadow=true;im.receiveShadow=true;im.frustumCulled=false;scene.add(im);TREEMESH.push(im)};mk(geo.wood,WOODMAT);mk(geo.leaves,LEAFMAT)})}
// ----- grass -----
const grassTexN=(()=>{const S=512,[c,x]=cv(S,S),[b,y]=cv(S,S);x.fillStyle='#4f6a2a';x.fillRect(0,0,S,S);y.fillStyle='#808080';y.fillRect(0,0,S,S);noiseFill(x,S,S,26);
 const pal=['#6f8f36','#5a7a2a','#7f9c3c','#8aa745','#44601f','#a3a850','#6a8a30','#3f5a1d','#96a040'];
 for(let i=0;i<5200;i++){const px=Math.random()*S,py=Math.random()*S,L=6+Math.random()*16,an=-Math.PI/2+(Math.random()-.5)*1.1,col=pick(pal);x.strokeStyle=col;x.lineWidth=.8+Math.random()*1.4;y.strokeStyle='rgb('+(100+Math.random()*130|0)+',0,0)';y.strokeStyle='rgba('+(120+Math.random()*120|0)+','+(120+Math.random()*120|0)+','+(120+Math.random()*120|0)+',.5)';y.lineWidth=x.lineWidth;
  for(const ox of[-S,0,S])for(const oy of[-S,0,S]){if(px+ox<-30||px+ox>S+30||py+oy<-30||py+oy>S+30)continue;x.beginPath();x.moveTo(px+ox,py+oy);x.quadraticCurveTo(px+ox+Math.cos(an)*L*.5+(Math.random()-.5)*5,py+oy+Math.sin(an)*L*.5,px+ox+Math.cos(an)*L,py+oy+Math.sin(an)*L);x.stroke();y.beginPath();y.moveTo(px+ox,py+oy);y.lineTo(px+ox+Math.cos(an)*L,py+oy+Math.sin(an)*L);y.stroke()}}
 for(let i=0;i<260;i++){x.fillStyle='rgba(30,45,15,'+Math.random()*.18+')';x.beginPath();x.arc(Math.random()*S,Math.random()*S,2+Math.random()*10,0,7);x.fill()}
 for(let i=0;i<90;i++){const px=Math.random()*S,py=Math.random()*S;x.fillStyle=Math.random()<.5?'#e8e8d8':'#e6d44a';for(let k=0;k<3;k++){x.beginPath();x.arc(px+(Math.random()-.5)*6,py+(Math.random()-.5)*6,1+Math.random()*1.4,0,7);x.fill()}}
 const t1=tex(c,[1,1],true),t2=tex(b,[1,1],false);t1.anisotropy=8;t2.anisotropy=8;return{c:t1,b:t2}})();
const grassMat2=(()=>{const m=new THREE.MeshStandardMaterial({map:grassTexN.c,bumpMap:grassTexN.b,bumpScale:2.2,roughness:1,metalness:0});grassTexN.c.repeat.set(26,26);grassTexN.b.repeat.set(26,26);
 m.onBeforeCompile=sh=>{sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>','#include <begin_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;');
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vW;float gh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float gn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(gh(i),gh(i+vec2(1,0)),f.x),mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),f.x),f.y);}').replace('#include <map_fragment>','#include <map_fragment>\nfloat mc=gn(vW.xz*.07)*.5+gn(vW.xz*.23)*.3+gn(vW.xz*.9)*.2;diffuseColor.rgb*=vec3(.8+.38*mc,.82+.34*mc,.72+.2*mc);diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.2,1.08,.7),smoothstep(.62,.9,gn(vW.xz*.045+9.))*.55);')};return m})();
let GRASSMESH=null,GRASSTOTAL=0;
function buildGrass(){
 // replace park slab material
 scene.traverse(o=>{if(o.isMesh&&o.material===grassMat)o.material=grassMat2});
 const blade=(h,w,bend,ang,x,z)=>{const p=[],u=[],c=[],i=[];const ca=Math.cos(ang),sa=Math.sin(ang);const pts=[[0,0],[.5,.5],[1,.95]];const rows=[[0,w],[h*.5,w*.72],[h*.98,w*.28]];
  const base=0;for(let k=0;k<3;k++){const yy=rows[k][0],ww=rows[k][1],fw=bend*(yy/h)*(yy/h)*h*.55;for(const sg of[-1,1]){p.push(x+(sg*ww*ca)+sa*fw,yy,z+(-sg*ww*sa)+ca*fw*0+0);c.push(.1+.38*(yy/h),.2+.5*(yy/h),.05+.1*(yy/h))}}
  p.push(x+sa*bend*h*.55,h,z+ca*0);c.push(.5,.7,.16);const t=[[0,1,2],[1,3,2],[2,3,4],[3,5,4],[4,5,6]];t.forEach(a=>i.push(...a));return{p,c,i}};
 const bp=[],bc2=[],bi=[];const nb=11,R=rng(5);
 for(let b=0;b<nb;b++){const a=R()*6.28,rad=Math.sqrt(R())*.16,h=.26+R()*.26,bl=blade(h,.012+R()*.008,.4+R()*.5,R()*6.28,Math.cos(a)*rad,Math.sin(a)*rad);const o=bp.length/3;bp.push(...bl.p);bc2.push(...bl.c);bl.i.forEach(v=>bi.push(v+o))}
 const gg=new THREE.BufferGeometry();gg.setAttribute('position',new THREE.Float32BufferAttribute(bp,3));gg.setAttribute('color',new THREE.Float32BufferAttribute(bc2,3));gg.setIndex(bi);gg.computeVertexNormals();
 const nrm=gg.attributes.normal;for(let i=0;i<nrm.count;i++)nrm.setXYZ(i,nrm.getX(i)*.35,1,nrm.getZ(i)*.35);
 const gm=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.85,side:THREE.DoubleSide,envMapIntensity:.6});
 gm.onBeforeCompile=sh=>{sh.uniforms.uTime=swayT;sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nuniform float uTime;').replace('#include <begin_vertex>','#include <begin_vertex>\nfloat ph=instanceMatrix[3][0]*.45+instanceMatrix[3][2]*.38;float hh=position.y*position.y*4.;transformed.x+=(sin(uTime*1.6+ph)*.5+sin(uTime*3.3+ph*2.1)*.25)*hh*.18;transformed.z+=cos(uTime*1.3+ph*1.2)*.35*hh*.18;')};
 const L=[];GRASSAREAS.forEach(g=>{const h=g.h,dens=IS_MOBILE?2.6:5.2,n=Math.floor((h*2)*(h*2)*dens);for(let k=0;k<n;k++){const dx=rr(-h+.3,h-.3),dz=rr(-h+.3,h-.3),ax=Math.abs(dx),az=Math.abs(dz);if(Math.hypot(dx,dz)<7.6||ax<2.0||az<2.0||Math.abs(ax-az)<2.9)continue;L.push({x:g.cx+dx,y:.2,z:g.cz+dz,ry:rnd()*6.28,s:rr(.75,1.35),c:pick([0xffffff,0xe0f0b8,0xf0eeb0,0xb8d890,0xd8e8a0,0xc8c890])})}});
 GRASSTOTAL=L.length;if(!L.length)return;
 for(let i=L.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[L[i],L[j]]=[L[j],L[i]]}
 GRASSMESH=instanced(gg,gm,L,false);GRASSMESH.userData.total=L.length}

function buildFlowers(){
 const mkPet=()=>{const p=[],c=[],i=[];const L=.05,w=.022;for(let k=0;k<9;k++){const a=k/9*6.2832,ca=Math.cos(a),sa=Math.sin(a),tl=.55,o=p.length/3;
   const pt=(r,y,s)=>[ca*r-sa*s,y,sa*r+ca*s];const vs=[pt(.008,0,0),pt(L*.5,L*tl*.5,-w),pt(L,L*tl*.9,0),pt(L*.5,L*tl*.5,w)];vs.forEach(v=>{p.push(...v);c.push(1,1,1)});i.push(o,o+1,o+3,o+1,o+2,o+3)}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('color',new THREE.Float32BufferAttribute(c,3));g.setIndex(i);g.computeVertexNormals();return g};
 const heads=[],stems=[];const H=.4;
 const petals=G(mkPet(),null,0,H,0,-.25),center=G(new THREE.SphereGeometry(.014,6,5),'#e0a818',0,H+.01,0),stem=G(new THREE.CylinderGeometry(.005,.008,H,5),'#3f6a22',0,H/2,0),lf1=G(new THREE.PlaneGeometry(.05,.13,1,2),'#4f8a2a',.035,.12,0,.3,0,-.5),lf2=G(new THREE.PlaneGeometry(.05,.13,1,2),'#4f8a2a',-.035,.18,0,-.3,3.14,.5);
 const sm=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.8,side:THREE.DoubleSide}),pm=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.7,side:THREE.DoubleSide});
 const sway=m=>{m.onBeforeCompile=sh=>{sh.uniforms.uTime=swayT;sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nuniform float uTime;').replace('#include <begin_vertex>','#include <begin_vertex>\nfloat ph=instanceMatrix[3][0]*.45+instanceMatrix[3][2]*.38;float hh=position.y*position.y*5.;transformed.x+=(sin(uTime*1.5+ph)*.5+sin(uTime*3.1+ph*2.)*.2)*hh*.1;transformed.z+=cos(uTime*1.2+ph*1.2)*.3*hh*.1;')}};sway(sm);sway(pm);
 const cols=[0xe8394a,0xf2c230,0xf06aa8,0xffffff,0xb06ae8,0xff8a30,0xf2f0e0];
 const add=(x,z,s,c)=>{const d={x,y:.2,z,ry:rnd()*6.28,s,c};heads.push(d);stems.push({...d,c:0xffffff})};
 GRASSAREAS.forEach(g=>{for(let k=0;k<80;k++){const a=rnd()*6.28,r=rr(6.5,8);const cc=pick(cols);add(g.cx+Math.cos(a)*r,g.cz+Math.sin(a)*r,rr(.9,1.4),cc)}
  for(let q=0;q<26;q++){const dx=rr(-g.h+3,g.h-3),dz=rr(-g.h+3,g.h-3),ax=Math.abs(dx),az=Math.abs(dz);if(Math.hypot(dx,dz)<9||ax<3||az<3||Math.abs(ax-az)<3.5)continue;const cc=pick(cols);for(let k=0;k<ri(8,16);k++)add(g.cx+dx+rr(-.7,.7),g.cz+dz+rr(-.7,.7),rr(.8,1.5),rnd()<.8?cc:pick(cols))}});
 if(!heads.length)return;instanced(merge([petals]),pm,heads,false);instanced(merge([center,stem,lf1,lf2]),sm,stems,false)}

// ===== VEHICLES =====
function carParts(L,Wd,Hb,Hc,cabZ,cabL,type){
 const paint=[G(box(Wd,Hb,L),'#ffffff',0,.35+Hb/2,0),G(box(Wd-.2,Hc,cabL),'#ffffff',0,.35+Hb+Hc/2,cabZ)];
 if(type==='pickup')paint.push(G(box(Wd,.5,L*.38),'#ffffff',0,.35+Hb+.25,-L*.3));
 const det=[],lit=[];
 for(const sx of[-1,1])for(const sz of[-1,1]){det.push(G(cyl(.36,.36,.26,12),'#17181a',sx*(Wd/2-.02),.36,sz*L*.32,0,0,Math.PI/2));det.push(G(cyl(.2,.2,.28,8),'#9a9da0',sx*(Wd/2-.02),.36,sz*L*.32,0,0,Math.PI/2))}
 det.push(G(box(Wd-.1,.28,.14),'#1c1d20',0,.5,L/2),G(box(Wd-.1,.28,.14),'#1c1d20',0,.5,-L/2));
 det.push(G(box(Wd-.16,Hc*.7,cabL-.1),'#1b2430',0,.35+Hb+Hc*.5,cabZ,0,0,0,1.01,1,.985));
 det.push(G(box(Wd-.2,Hc*.8,.06),'#1b2430',0,.35+Hb+Hc*.5,cabZ+cabL/2*.99));det.push(G(box(Wd+.02,.06,.4),'#222',0,.5,L*.2));
 for(const sx of[-1,1]){lit.push(G(box(.38,.16,.06),'#fff4cf',sx*(Wd/2-.3),.78,L/2+.04),G(box(.38,.16,.06),'#c41414',sx*(Wd/2-.3),.8,-L/2-.04))}
 return{paint:merge(paint),det:merge(det),lit:merge(lit),len:L}}
const CT={sedan:carParts(4.5,1.85,.62,.55,-.3,2.4,'sedan'),suv:carParts(4.8,1.95,.8,.7,-.2,3.0,'suv'),van:carParts(5.6,2.05,1.0,1.0,-.5,4.4,'van'),pickup:carParts(5.3,2.0,.8,.6,.8,1.9,'pickup'),coupe:carParts(4.3,1.9,.55,.45,-.2,2.0,'coupe')};
const carMatP=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.32,metalness:.18,envMapIntensity:1.0}),carMatD=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.35,metalness:.4,envMapIntensity:1}),carMatL=new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false});
const CAR_COLORS=[0xf2f0ea,0xf2f0ea,0x111214,0x111214,0x9aa0a6,0x7a7f85,0x6e1218,0x1d2f52,0x8b7b66,0xe8c20e,0x2c5a3a,0xb8bcc0,0x3b3d42,0xbf3a1c,0x4a6a8a];
const FLEET={},CAPS=700;
for(const k in CT){const p=new THREE.InstancedMesh(CT[k].paint,carMatP,CAPS),d=new THREE.InstancedMesh(CT[k].det,carMatD,CAPS),l=new THREE.InstancedMesh(CT[k].lit,carMatL,CAPS);p.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(CAPS*3).fill(1),3);[p,d,l].forEach(m=>{m.count=0;m.castShadow=true;m.receiveShadow=true;m.frustumCulled=false;scene.add(m)});l.castShadow=false;FLEET[k]={p,d,l,list:[]}}
const _m=new THREE.Matrix4(),_q=new THREE.Quaternion(),_v=new THREE.Vector3(),_s=new THREE.Vector3(1,1,1),_e=new THREE.Euler(),_c=new THREE.Color();
function addCar(type,x,y,z,ry,col,moving){const F=FLEET[type];if(F.list.length>=CAPS)return null;const c={type,idx:F.list.length,x,y,z,ry,moving,len:CT[type].len,v:0};F.list.push(c);_c.set(col);F.p.setColorAt(c.idx,_c);F.p.count=F.d.count=F.l.count=F.list.length;setCarM(c);return c}
function setCarM(c){const F=FLEET[c.type];_q.setFromAxisAngle(_v.set(0,1,0),c.ry);_m.compose(_v.set(c.x,c.y,c.z),_q,_s);F.p.setMatrixAt(c.idx,_m);F.d.setMatrixAt(c.idx,_m);F.l.setMatrixAt(c.idx,_m)}
const DX=[1,0,-1,0],DZ=[0,1,0,-1],LOFF=[2.3,6.3],STOPS=P-R/2-9,CARS=[];
function laneXZ(a,b,d,s,l){const pa=a-DX[d],pb=b-DZ[d],off=LOFF[l],rx=-DZ[d],rz=DX[d];return[rc(pa)+DX[d]*s+rx*off,rc(pb)+DZ[d]*s+rz*off]}
function spawnTraffic(n){let tries=0;while(CARS.length<n&&tries++<800){const d=ri(0,3),a=ri(0,5),b=ri(0,5),pa=a-DX[d],pb=b-DZ[d];if(pa<0||pa>5||pb<0||pb>5)continue;const l=ri(0,1),s=rr(R/2+3,P-R/2-13),[x,z]=laneXZ(a,b,d,s,l);
  if(CARS.some(o=>o.mode==='lane'&&o.d===d&&o.l===l&&o.a===a&&o.b===b&&Math.abs(o.s-s)<9))continue;
  const type=pick(['sedan','sedan','sedan','suv','suv','coupe','pickup','van']);const c=addCar(type,x,0.02,z,Math.atan2(DX[d],DZ[d]),pick(CAR_COLORS),true);if(!c)break;
  Object.assign(c,{mode:'lane',a,b,d,l,s,vmax:rr(10,14),v:rr(0,8),stuck:0});CARS.push(c)}}
function chooseTurn(c){const opts=[];const ok=d=>{const na=c.a+DX[d],nb=c.b+DZ[d];return na>=0&&na<=5&&nb>=0&&nb<=5};
 if(ok(c.d))opts.push(c.d,c.d,c.d,c.d);if(ok((c.d+1)%4))opts.push((c.d+1)%4,(c.d+1)%4);if(ok((c.d+3)%4))opts.push((c.d+3)%4);return pick(opts)}
function startTurn(c){const nd=chooseTurn(c),nl=nd===c.d?c.l:(nd===(c.d+1)%4?1:0),E=laneXZ(c.a,c.b,c.d,P-R/2,c.l),
  pa=c.a,pb=c.b,off=LOFF[nl],X=[rc(pa)+DX[nd]*(R/2)+(-DZ[nd])*off,rc(pb)+DZ[nd]*(R/2)+DX[nd]*off];
 let C;if(nd===c.d)C=[(E[0]+X[0])/2,(E[1]+X[1])/2];else C=(c.d%2===0)?[X[0],E[1]]:[E[0],X[1]];
 c.mode='turn';c.E=E;c.C=C;c.X=X;c.u=0;c.nd=nd;c.nl=nl;c.tlen=Math.hypot(C[0]-E[0],C[1]-E[1])+Math.hypot(X[0]-C[0],X[1]-C[1])}
function stepTraffic(dt,t){
 const groups={};for(const c of CARS)if(c.mode==='lane'){const k=c.a+','+c.b+','+c.d+','+c.l;(groups[k]=groups[k]||[]).push(c)}
 for(const k in groups)groups[k].sort((p,q)=>q.s-p.s);
 for(const c of CARS){
  if(c.mode==='lane'){const g=groups[c.a+','+c.b+','+c.d+','+c.l],i=g.indexOf(c);let gap=1e9;
   if(i>0){const o=g[i-1];gap=o.s-c.s-(o.len+c.len)/2-1.6}
   const axis=c.d%2===0?'x':'z',st=sigState(axis,t),dist=STOPS-c.s;let tv=c.vmax;
   if(dist>-.5&&st!=='g'){const canGo=st==='y'&&dist<c.v*c.v/(2*3.5)+1.5;if(!canGo)gap=Math.min(gap,dist)}
   if(gap<60)tv=Math.min(tv,Math.max(0,(gap-.5)*1.1));
   if(c.v<tv)c.v=Math.min(tv,c.v+3.2*dt);else c.v=Math.max(tv,c.v-9*dt);
   c.s+=c.v*dt;[c.x,c.z]=laneXZ(c.a,c.b,c.d,c.s,c.l);c.ry=Math.atan2(DX[c.d],DZ[c.d]);c.y=.02;
   if(c.s>=P-R/2)startTurn(c)}
  else{const tv=c.nd===c.d?c.vmax:6.5;c.v+=(tv-c.v)*Math.min(1,dt*2);c.u+=c.v*dt/c.tlen;const u=Math.min(c.u,1),w=1-u;
   c.x=w*w*c.E[0]+2*w*u*c.C[0]+u*u*c.X[0];c.z=w*w*c.E[1]+2*w*u*c.C[1]+u*u*c.X[1];
   const dx=2*w*(c.C[0]-c.E[0])+2*u*(c.X[0]-c.C[0]),dz=2*w*(c.C[1]-c.E[1])+2*u*(c.X[1]-c.C[1]);c.ry=Math.atan2(dx,dz);
   if(c.u>=1){c.a+=DX[c.nd];c.b+=DZ[c.nd];c.d=c.nd;c.l=c.nl;c.s=R/2;c.mode='lane'}}
  setCarM(c)}
 for(const k in FLEET){const F=FLEET[k];F.p.instanceMatrix.needsUpdate=F.d.instanceMatrix.needsUpdate=F.l.instanceMatrix.needsUpdate=true}}
// parked cars along curbs + lots
function parkCurb(){for(let k=0;k<6;k++){for(const axis of['x','z']){for(let seg=0;seg<5;seg++){const a=rc(seg)+R/2+4,b=rc(seg+1)-R/2-4;for(const side of[-1,1])for(let p=a;p<b-5;p+=6.4){if(rnd()<.42)continue;const off=side*9.6+rr(-.2,.2),type=pick(['sedan','sedan','suv','coupe','pickup','van','sedan']),col=pick(CAR_COLORS);
   // right-hand curb parking: side>0 for axis x means south, car faces east (+x). side<0 faces west
   const ry=axis==='x'?(side>0?Math.PI/2:-Math.PI/2):(side>0?Math.PI:0);
   const x=axis==='x'?p+rr(-.3,.3):rc(k)+off,z=axis==='x'?rc(k)+off:p+rr(-.3,.3);addCar(type,x,.02,z,ry+(rnd()<.03?.15:0),col,false)}}}}}
function parkLots(){for(const s of PARK){const type=pick(['sedan','sedan','suv','coupe','pickup','van','sedan']);addCar(type,s.x+(s.jit?rr(-.2,.2):0),s.y,s.z,s.ry+(rnd()<.5?0:Math.PI)*0,pick(CAR_COLORS),false)}}

// ===== PEDESTRIANS =====
const PT=25.8,PO=2.2;
const pm=(g,y)=>{g.translate(0,y,0);return g};
const PED={torso:G(box(.44,.62,.25),'#ffffff',0,1.1,0),head:G(sph(.115,8,6),'#ffffff',0,1.55,0),hair:G(sph(.125,8,5),'#ffffff',0,1.59,-.01,0,0,0,1,.7,1.05),
 leg:G(box(.17,.85,.18),'#ffffff',0,-.42,0),arm:G(box(.1,.58,.11),'#ffffff',0,-.28,0)};
const pedMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.85});
const PM={};for(const k in PED){PM[k]=new THREE.InstancedMesh(PED[k],pedMat,1000);PM[k].instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(3000).fill(1),3);PM[k].count=0;PM[k].castShadow=true;PM[k].frustumCulled=false;scene.add(PM[k])}
PM.legL=PM.leg;PM.legR=new THREE.InstancedMesh(PED.leg,pedMat,1000);PM.armL=PM.arm;PM.armR=new THREE.InstancedMesh(PED.arm,pedMat,1000);[PM.legR,PM.armR].forEach(m=>{m.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(3000).fill(1),3);m.count=0;m.castShadow=true;m.frustumCulled=false;scene.add(m)});
const SKIN=[0xf1c9a5,0xe0ac82,0xc68863,0x8d5a3b,0x5e3a24,0xf7d9bd],HAIR=[0x1a1410,0x3b2a1c,0x6b4a2a,0xb8864a,0x8a8a8a,0x0e0e0e,0xa33a24],SHIRT=[0xd9d4c8,0x2a4f8f,0xb0302a,0x2f7a4a,0x1a1a1c,0xe0b02a,0x8a5aa8,0xf0f0f0,0xe8786a,0x4a8aa8,0x6a6a6a],PANT=[0x1d2a44,0x2b2b2e,0x5a4a38,0x8a8f96,0x3a4a5a,0x1a1a1a,0xd8c9a6];
const PEDS=[];let pedCount=0;
function addPedInst(p){const i=pedCount++;p.i=i;const c=new THREE.Color();
 const sh=pick(SHIRT),pn=pick(PANT),sk=pick(SKIN),hr=pick(HAIR);
 [['torso',sh],['armL',sh],['armR',sh],['legL',pn],['legR',pn],['head',sk],['hair',hr]].forEach(([k,col])=>{c.set(col);PM[k].setColorAt(i,c)});
 for(const k in PM)PM[k].count=pedCount}
function nodePos(i,j,s,e){const t=(e?1:-1)*PT,[x,z]=sidePos(i,j,s,t,PO);return[x,z]}
function nbrs(n){const[i,j,s,e]=n,out=[];out.push({n:[i,j,s,1-e],type:'walk'});
 const cor={'0,0':[3,0],'0,1':[1,0],'1,1':[2,1],'2,0':[3,1],'2,1':[1,1],'1,0':[0,1],'3,0':[0,0],'3,1':[2,0]};const k=cor[s+','+e];if(k)out.push({n:[i,j,k[0],k[1]],type:'corner'});
 const[di,dj]=[[0,-1],[1,0],[0,1],[-1,0]][s],ni=i+di,nj=j+dj;if(ni>=0&&ni<N&&nj>=0&&nj<N)out.push({n:[ni,nj,(s+2)%4,e],type:'cross',axis:s%2===0?'x':'z'});return out}
function ttg(axis,t){const c=t%SIG.T,gs=axis==='z'?0:SIG.G+SIG.Y+SIG.A;let u=(c-gs+SIG.T)%SIG.T;return u<SIG.G?0:SIG.T-u}
function pickEdge(p,t){const o=nbrs(p.to).filter(e=>!(e.n[0]===p.from[0]&&e.n[1]===p.from[1]&&e.n[2]===p.from[2]&&e.n[3]===p.from[3]));const w=o.map(e=>e.type==='walk'?3:e.type==='corner'?2:1.2),tot=w.reduce((a,b)=>a+b);let r=rnd()*tot,k=0;while(r>w[k]&&k<o.length-1){r-=w[k];k++}return o[k]}
function spawnPeds(n){for(let k=0;k<n;k++){const i=ri(0,N-1),j=ri(0,N-1),s=ri(0,3),e=ri(0,1),a=[i,j,s,e],b=[i,j,s,1-e];const p={from:a,to:b,type:'walk',u:rnd(),speed:rr(1.1,1.7),ph:rnd()*6,sc:rr(.93,1.07),state:'walk'};const pa=nodePos(...a),pb=nodePos(...b);p.len=Math.hypot(pb[0]-pa[0],pb[1]-pa[1]);addPedInst(p);PEDS.push(p)}}
const _pm=new THREE.Matrix4(),_pq=new THREE.Quaternion(),_pt=new THREE.Matrix4(),_pr=new THREE.Matrix4(),_up=new THREE.Vector3(0,1,0);
function setPed(i,x,y,z,ry,sc,sw,bob){_pq.setFromAxisAngle(_up,ry);_pm.compose(_v.set(x,y+bob,z),_pq,_s.set(sc,sc,sc));_s.set(1,1,1);
 PM.torso.setMatrixAt(i,_pm);PM.head.setMatrixAt(i,_pm);PM.hair.setMatrixAt(i,_pm);
 const part=(m,px,py,a)=>{_pt.makeTranslation(px,py,0);_pr.makeRotationX(a);m.setMatrixAt(i,_pm.clone().multiply(_pt).multiply(_pr))};
 part(PM.legL,-.1,.86,sw);part(PM.legR,.1,.86,-sw);part(PM.armL,-.27,1.38,-sw*.8);part(PM.armR,.27,1.38,sw*.8)}
function canCross(ax,t){return sigState(ax,t)==='r'&&ttg(ax,t)>=15}
function stepPeds(dt,t){for(const p of PEDS){
  if(p.state==='wait'){if(canCross(p.e.axis,t)){p.state='walk'}else{const pa=nodePos(...p.from);placePed(p,pa[0],pa[1],0,true);continue}}
  p.u+=p.speed*dt/p.len;
  if(p.u>=1){p.from=p.to;const e=pickEdge(p,t);p.e=e;p.type=e.type;p.to=e.n;p.u=0;const pa=nodePos(...p.from),pb=nodePos(...p.to);p.len=Math.max(.5,Math.hypot(pb[0]-pa[0],pb[1]-pa[1]));
   if(e.type==='cross'&&!canCross(e.axis,t))p.state='wait'}
  const pa=nodePos(...p.from),pb=nodePos(...p.to),x=pa[0]+(pb[0]-pa[0])*p.u,z=pa[1]+(pb[1]-pa[1])*p.u;placePed(p,x,z,Math.atan2(pb[0]-pa[0],pb[1]-pa[1]),p.state==='wait')}
 for(const k in PM)PM[k].instanceMatrix.needsUpdate=true}
function placePed(p,x,z,ry,idle){const sw=idle?0:Math.sin(performance.now()/1000*p.speed*5.2+p.ph)*.55,bob=idle?0:Math.abs(Math.sin(performance.now()/1000*p.speed*5.2+p.ph))*.035;
 let y=.17;if(p.type==='cross'&&!idle){const m=Math.min(p.u,1-p.u)*p.len;y=.17*Math.min(1,m/1.3)}
 setPed(p.i,x,y,z,idle&&p.ry!==undefined?p.ry:ry,p.sc,sw,bob);if(!idle)p.ry=ry}
function staticPeds(){for(const s of STATIC_PEDS){const p={i:0,sc:rr(.93,1.07),ph:0,speed:1};addPedInst(p);setPed(p.i,s.x,.19,s.z,rnd()*6.28,p.sc,0,0)}}

// ===== ENVIRONMENT =====
function sstep(a,b,x){const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)}
function hnoise(x,z){return Math.sin(x*.0061+1.3)*Math.cos(z*.0047+.4)*.5+Math.sin(x*.0143+z*.0091+2)*.3+Math.sin(x*.031-z*.027)*.15+.5}
function terrainH(x,z){if(z>240)return Math.max(-2.2,-.03-(z-240)*.03);const d=Math.max(Math.abs(x)-290,-z-290,0);let h=-.03;if(d>0)h=(1-Math.exp(-d/230))*(45+70*hnoise(x,z))+(Math.sin(x*.05)*Math.cos(z*.04)*3+(hnoise(x*5,z*5)-.5)*14)*Math.min(1,d/120);return h*sstep(330,230,z)+(1-sstep(330,230,z))*-.03+(z>240?0:0)}
{const SEG=260,W=2600,g=new THREE.PlaneGeometry(W,W,SEG,SEG);g.rotateX(-Math.PI/2);const p=g.attributes.position,col=new Float32Array(p.count*3),c=new THREE.Color();
 for(let i=0;i<p.count;i++){const x=p.getX(i),z=p.getZ(i),h=terrainH(x,z);p.setY(i,h);const hn=hnoise(x*3,z*3);if(z>240)c.set(0xd8c6a0);else c.setHSL(.11+.04*Math.min(1,h/60)+.03*hn,.26+.1*hn,.3+.1*hn-.04*Math.min(1,h/70));c.toArray(col,i*3)}
 g.setAttribute('color',new THREE.BufferAttribute(col,3));g.computeVertexNormals();const u=g.attributes.uv;for(let i=0;i<u.count;i++)u.setXY(i,u.getX(i)*260,u.getY(i)*260);
 addMesh(g,new THREE.MeshStandardMaterial({map:dirtTex,vertexColors:true,roughness:1}),false,true)}
// sea
const seaTex=waterNormal;const sea=new THREE.Mesh(new THREE.PlaneGeometry(6000,4000).rotateX(-Math.PI/2),new THREE.MeshStandardMaterial({color:0x14566a,roughness:.12,metalness:.1,normalMap:seaTex,normalScale:new THREE.Vector2(.7,.7),envMapIntensity:1.6}));sea.position.set(0,-.9,2200);scene.add(sea);
// outer promenade strips
for(const[x,z,w,d] of[[0,-HALF-R/2-5,2*HALF+R+20,10],[0,HALF+R/2+5,2*HALF+R+20,10],[HALF+R/2+5,0,10,2*HALF+R],[-HALF-R/2-5,0,10,2*HALF+R]]){const g=new THREE.BoxGeometry(w,.17,d),u=g.attributes.uv;for(let k=8;k<12;k++)u.setXY(k,u.getX(k)*w/6,u.getY(k)*d/6);const m=addMesh(g,[curbMat,curbMat,sideMat,curbMat,curbMat,curbMat],false,true);m.position.set(x,.085,z)}
// beach dressing
{const U=[],T=[];for(let k=0;k<26;k++){const x=rr(-230,230),z=rr(240,285),c=pick([0xd9392a,0xf2c230,0x2a8fb0,0xf0f0ea,0xe86a1c,0x1e7a4a]);U.push({x,y:terrainH(x,z)+2.1,z,s:1,c,ry:rnd()*6});T.push({x,y:terrainH(x,z)+.05,z:z+2.2,c:pick([0xe86aa0,0x2a8fb0,0xf2c230,0xd9392a]),ry:rnd()*6});if(rnd()<.6)STATIC_PEDS.push({x:x+rr(-2,2),z:z+rr(1,4)})}
 const um=merge([G(cyl(.03,.03,2.3,5),'#d8d8d0',0,1.05,0),G(new THREE.ConeGeometry(1.7,.6,10),'#ffffff',0,2.2,0)]);instanced(um,propMat,U,true);
 const tg=new THREE.PlaneGeometry(.9,1.9);tg.rotateX(-Math.PI/2);instanced(tg,new THREE.MeshStandardMaterial({roughness:.9}),T,false);
 for(let k=0;k<16;k++){const x=rr(-240,240);PALMS.push({x,y:terrainH(x,236),z:rr(232,240),ry:rnd()*6,s:rr(.8,1.2),rz:rr(-.12,.12)})}
 for(const x of[-150,-20,120]){PG.push(G(box(2.4,2,2.4),'#f2efe6',x,terrainH(x,262)+3.4,262),G(box(2.8,.2,2.8),'#d9392a',x,terrainH(x,262)+4.5,262),G(box(.2,3,.2),'#8a6a4a',x-1,terrainH(x,262)+1.5,262),G(box(.2,3,.2),'#8a6a4a',x+1,terrainH(x,262)+1.5,262),G(box(2.2,.08,3),'#8a6a4a',x,terrainH(x,262)+2.1,264.5))}
 for(let k=0;k<4;k++){const x=-180+k*110,z=270;PG.push(G(cyl(.05,.05,2.6,5),'#ddd',x-3,terrainH(x,z)+1.3,z),G(cyl(.05,.05,2.6,5),'#ddd',x+3,terrainH(x,z)+1.3,z),G(box(6,1,.03),'#eee',x,terrainH(x,z)+2.2,z))}}
// pier + ferris wheel
const PX=60;PG.push(G(box(7,.35,150),'#7d6648',PX,1.1,320));for(let k=0;k<26;k++)for(const s of[-1,1])PG.push(G(cyl(.22,.22,3.5,6),'#4d3d28',PX+s*3.3,-.3,250+k*6));
for(let k=0;k<12;k++){for(const s of[-1,1])PG.push(G(cyl(.08,.1,5,6),'#3a3d40',PX+s*3.2,3.5,260+k*11),G(sph(.35,6,5),'#fff4c0',PX+s*3.2,6.1,260+k*11))}
PG.push(G(box(14,5,10),'#e8dfc8',PX+12,3.9,300),G(box(15,.6,11),'#c0392b',PX+12,6.7,300),G(box(10,4,8),'#2e86ab',PX-14,3.4,340),G(box(11,.5,9),'#f2f0e6',PX-14,5.7,340));SG.push(signQuad(3,6,3,PX+12,6,294.9,0),signQuad(20,5,2.5,PX-14,5,335.9,0));
const ferris=new THREE.Group();ferris.position.set(PX,17,385);scene.add(ferris);
{const rim=new THREE.Mesh(new THREE.TorusGeometry(15,.25,6,48),new THREE.MeshStandardMaterial({color:0xe8e4da,metalness:.4,roughness:.4}));ferris.add(rim);const rim2=rim.clone();rim2.position.z=2.6;ferris.add(rim2);rim.position.z=-2.6;
 const sm=new THREE.MeshStandardMaterial({color:0xcfcac0,metalness:.5,roughness:.5});for(let k=0;k<12;k++){const a=k/12*6.283;for(const z of[-2.6,2.6]){const sp=new THREE.Mesh(new THREE.BoxGeometry(.1,15,.1),sm);sp.position.set(Math.sin(a)*7.5,Math.cos(a)*7.5,z);sp.rotation.z=-a;ferris.add(sp)}
  const gd=new THREE.Mesh(new THREE.BoxGeometry(2.2,1.8,3.8),new THREE.MeshStandardMaterial({color:pick([0xd9392a,0x2a8fb0,0xf2c230,0x3a9a5a]),roughness:.5}));gd.position.set(Math.sin(a)*15,Math.cos(a)*15-1,0);gd.userData.a=a;gd.castShadow=true;ferris.add(gd)}
 for(const s of[-1,1]){const l=new THREE.Mesh(new THREE.BoxGeometry(.5,19,.5),sm);l.position.set(PX+s*7,8,385+ (0)); l.rotation.z=s*.35;l.position.set(s*6,-8,0);l.rotation.z=s*.35;scene.add(l);l.position.set(PX+s*6,8.5,385)}
 const hub=new THREE.Mesh(new THREE.CylinderGeometry(1,1,5.6,10),sm);hub.rotation.x=Math.PI/2;ferris.add(hub);const lb=[];for(let k=0;k<48;k++){const a=k/48*6.283;const b=new THREE.Mesh(new THREE.SphereGeometry(.18,6,5),new THREE.MeshBasicMaterial({color:pick([0xff4a3a,0xffd23c,0x4ac8ff,0xffffff]),toneMapped:false}));b.position.set(Math.sin(a)*15,Math.cos(a)*15,2.9);ferris.add(b)}}
// hills dressing
{const H=[],S=[];for(let k=0;k<4500;k++){const x=rr(-1200,1200),z=rr(-1200,200),y=terrainH(x,z);if(y<1)continue;S.push({x,y:y+.3,z,s:rr(1.2,4),sy:.6,c:pick([0x5b5a30,0x6a6438,0x45562e,0x7a6a3c,0x3f5a2e,0x8a7a50]),ry:rnd()*6});if(rnd()<.05&&y>6&&y<70)H.push({x,y,z,sx:rr(8,14),sy:5,sz:rr(8,12),c:pick([0xe8dcc0,0xd9b99a,0xf0e6d2,0xc9d4c0]),ry:rnd()*6})}
 instanced(new THREE.IcosahedronGeometry(1,0),new THREE.MeshStandardMaterial({roughness:1,flatShading:true}),S,false);const hb=merge([G(box(1,1,1),'#ffffff',0,.5,0),G(new THREE.ConeGeometry(.8,.4,4),'#8a4a30',0,1.2,0,0,Math.PI/4,0,1.3,1,1)]);instanced(hb,propMat,H.map(h=>({...h,s:1})),true)}
// freeway
const FWX=262,FWY=9,FWC=[];{const L=900,z0=-640;PG.push(G(box(26,1.2,L),'#9a968c',FWX,FWY,z0+L/2),G(box(.6,1.1,L),'#b8b4a8',FWX-12.8,FWY+1.1,z0+L/2),G(box(.6,1.1,L),'#b8b4a8',FWX+12.8,FWY+1.1,z0+L/2),G(box(.8,.9,L),'#8d897f',FWX,FWY+1,z0+L/2));
 for(let z=z0+20;z<z0+L;z+=32)PG.push(G(box(3,FWY-.6,3.2),'#a39f95',FWX-6,(FWY-.6)/2,z),G(box(3,FWY-.6,3.2),'#a39f95',FWX+6,(FWY-.6)/2,z),G(box(24,1.6,3.4),'#9a968c',FWX,FWY-.9,z));
 for(let z=z0+10;z<z0+L;z+=40)PG.push(G(cyl(.1,.13,8,6),'#555',FWX-12.4,FWY+4.5,z),G(box(.3,.15,2.2),'#ddd',FWX-11.4,FWY+8.4,z),G(cyl(.1,.13,8,6),'#555',FWX+12.4,FWY+4.5,z),G(box(.3,.15,2.2),'#ddd',FWX+11.4,FWY+8.4,z));
 for(let z=z0+30;z<z0+L;z+=11)for(const x of[-6.5,6.5,0.3,-0.3]){const a=new THREE.PlaneGeometry(x===0.3||x===-.3?.15:.14,x===.3||x===-.3?L/80*0+10:5);a.rotateX(-Math.PI/2);MK2.push(G(a,x===.3||x===-.3?0xe3b92a:0xe9e6dc,FWX+x,FWY+.62,z))}
 // signs on freeway
 PG.push(G(box(.4,6,.4),'#555',FWX-12,FWY+3.5,-50),G(box(.4,6,.4),'#555',FWX+12,FWY+3.5,-50),G(box(24,3.2,.3),'#1e6a3a',FWX,FWY+7,-50));
 for(let k=0;k<26;k++){const dir=k%2?1:-1,type=pick(['sedan','sedan','suv','van','pickup','coupe']),x=FWX+dir*pick([3,8])-0;const c=addCar(type,x,FWY+.62,rr(-600,250),dir>0?Math.PI:0,pick(CAR_COLORS),true);if(c){c.fw=dir;c.v=rr(24,32)*dir*-1;FWC.push(c)}}}
function stepFreeway(dt){for(const c of FWC){c.z+=c.v*dt;if(c.z>260)c.z=-640;if(c.z<-640)c.z=260;setCarM(c)}}
// clouds
const clouds=[];{const cvs=document.createElement('canvas');cvs.width=cvs.height=128;const x=cvs.getContext('2d');for(let i=0;i<14;i++){const g=x.createRadialGradient(0,0,0,0,0,rr(20,40));g.addColorStop(0,'rgba(255,255,255,.55)');g.addColorStop(1,'rgba(255,255,255,0)');x.save();x.translate(rr(30,98),rr(50,80));x.fillStyle=g;x.fillRect(-60,-60,120,120);x.restore()}const t=new THREE.CanvasTexture(cvs);
 for(let k=0;k<22;k++){const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,depthWrite:false,fog:false,opacity:.8}));const a=rnd()*6.28,r=rr(400,1500);s.position.set(Math.cos(a)*r,rr(300,520),Math.sin(a)*r);s.scale.set(rr(400,800),rr(150,260),1);scene.add(s);clouds.push(s)}}

// ===== BIRDS =====
const BIRDS=(()=>{const N=IS_MOBILE?16:34,p=[0,0,0, 0,0,.3, .35,.05,-.1,  0,0,0, 0,0,.3, -.35,.05,-.1,  -.04,0,0, .04,0,0, 0,0,.5];
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.computeVertexNormals();
 const m=new THREE.MeshBasicMaterial({color:0x2a2a2e,side:THREE.DoubleSide,fog:true});
 m.onBeforeCompile=sh=>{sh.uniforms.uTime=swayT;sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nuniform float uTime;').replace('#include <begin_vertex>','#include <begin_vertex>\nfloat ph=instanceMatrix[3][0]*.37+instanceMatrix[3][2]*.21;transformed.y+=sin(uTime*11.+ph)*abs(position.x)*1.1;')};
 const im=new THREE.InstancedMesh(g,m,N);im.frustumCulled=false;scene.add(im);
 const B=[];for(let i=0;i<N;i++){const fl=i%6;B.push({fl,a:rnd()*6.28,r:rr(90,260),y:rr(50,150),sp:rr(.05,.11)*(rnd()<.5?1:-1),ph:rnd()*6.28,cx:rr(-60,60),cz:rr(-60,60),s:rr(.9,1.5)})}return{im,B}})();
function stepBirds(dt){const o=new THREE.Object3D(),t=simT;BIRDS.B.forEach((b,i)=>{b.a+=b.sp*dt*(1+.1*Math.sin(t*.3+b.ph));const x=b.cx+Math.cos(b.a)*b.r,z=b.cz+Math.sin(b.a)*b.r,y=b.y+Math.sin(t*.4+b.ph)*6;o.position.set(x,y,z);o.rotation.set(0,-b.a+(b.sp>0?0:Math.PI),Math.sin(t*.5+b.ph)*.3);o.scale.setScalar(b.s);o.updateMatrix();BIRDS.im.setMatrixAt(i,o.matrix)});BIRDS.im.instanceMatrix.needsUpdate=true;BIRDS.im.visible=skyUni.night.value<.6}

// ===== GRAPHICS / FPS SETTINGS =====
const BASEPR=Math.min(devicePixelRatio||1,IS_MOBILE?1.5:2);
const PRESETS={
 low:{res:.6,shadow:0,grass:.25,smoke:1,fx:0,leaf:1,cap:30,sway:0},
 medium:{res:.8,shadow:1,grass:.55,smoke:1,fx:1,leaf:1,cap:60,sway:1},
 high:{res:1,shadow:2,grass:1,smoke:1,fx:1,leaf:1,cap:0,sway:1},
 ultra:{res:1.25,shadow:3,grass:1,smoke:1,fx:1,leaf:1,cap:0,sway:1}};
const GFX=Object.assign({preset:IS_MOBILE?'medium':'high',fps:false},IS_MOBILE?PRESETS.medium:PRESETS.high);
try{const sv=JSON.parse(localStorage.getItem('city_gfx')||'null');if(sv)Object.assign(GFX,sv)}catch(e){}
const SHMAP=[0,1024,2048,4096];
function applyGfx(save){
 renderer.setPixelRatio(BASEPR*GFX.res);renderer.setSize(innerWidth,innerHeight);
 if('smokeUni' in window){smokeUni.scl.value=renderer.domElement.height/(2*Math.tan(camera.fov*Math.PI/360))}
 sun.castShadow=GFX.shadow>0;if(GFX.shadow>0){const n=SHMAP[GFX.shadow];if(sun.shadow.mapSize.x!==n){sun.shadow.mapSize.set(n,n);if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null}}}
 if(typeof GRASSMESH!=='undefined'&&GRASSMESH){const m=GRASSMESH;m.count=Math.floor((m.userData.total||0)*GFX.grass);m.visible=GFX.grass>0}
 if(window.SMKPTS)SMKPTS.visible=!!GFX.smoke;
 if(window.TREEMESH)TREEMESH.forEach(m=>{m.visible=!!GFX.leaf});
 const gr=document.getElementById('grade'),vg=document.getElementById('vig');if(gr)gr.style.display=GFX.fx?'':'none';if(vg)vg.style.display=GFX.fx?'':'none';
 fpsBox.style.display=GFX.fps?'block':'none';
 if(save){try{localStorage.setItem('city_gfx',JSON.stringify(GFX))}catch(e){}}
 renderer.shadowMap.needsUpdate=true}
const fpsBox=document.createElement('div');fpsBox.style.cssText='position:fixed;left:10px;top:10px;font:700 12px ui-monospace,monospace;color:#c8ff9a;background:rgba(10,14,8,.7);padding:5px 9px;border-radius:8px;z-index:20;pointer-events:none;display:none';document.body.appendChild(fpsBox);
let fpsAcc=0,fpsN=0,fpsT=0,fpsMsMax=0;
function fpsTick(dt){if(!GFX.fps)return;fpsAcc+=dt;fpsN++;fpsMsMax=Math.max(fpsMsMax,dt*1000);if(fpsAcc>=.5){const f=fpsN/fpsAcc;fpsBox.textContent=f.toFixed(0)+' FPS · '+(1000/f).toFixed(1)+' ms · maks '+fpsMsMax.toFixed(0)+' ms · '+renderer.info.render.triangles.toLocaleString('id-ID')+' segitiga';fpsBox.style.color=f>=50?'#c8ff9a':f>=28?'#ffd27a':'#ff8a7a';fpsAcc=0;fpsN=0;fpsMsMax=0}}
// ---- panel UI ----
(function(){const st=document.createElement('style');st.textContent='#gfxBtn{position:fixed;right:10px;top:10px;z-index:21;pointer-events:auto;padding:8px 12px}#gfxP{position:fixed;right:10px;top:54px;width:min(88vw,300px);max-height:calc(100vh - 150px);overflow:auto;z-index:21;background:rgba(22,16,10,.88);border:1px solid rgba(255,220,170,.25);border-radius:14px;padding:12px 14px;color:#f3e9d8;font:13px/1.35 inherit;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);display:none}#gfxP.o{display:block}#gfxP h4{margin:0 0 8px;font:700 14px inherit;letter-spacing:.02em}#gfxP .r{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:7px 0}#gfxP label{flex:1}#gfxP select,#gfxP input[type=range]{width:140px;accent-color:#e8913a;background:#2a2016;color:#f3e9d8;border:1px solid rgba(255,220,170,.25);border-radius:8px;padding:4px}#gfxP .pre{display:flex;gap:6px;margin-bottom:6px}#gfxP .pre button{flex:1;padding:7px 4px;font-size:12px;border-radius:10px}#gfxP .v{min-width:34px;text-align:right;font:12px ui-monospace,monospace;opacity:.8}#gfxP input[type=checkbox]{width:18px;height:18px;accent-color:#e8913a}';document.head.appendChild(st);
 const btn=document.createElement('button');btn.id='gfxBtn';btn.textContent='⚙ Grafis';document.body.appendChild(btn);
 const P=document.createElement('div');P.id='gfxP';document.body.appendChild(P);
 const rows=[['res','Resolusi render','range',.5,1.5,.05,v=>Math.round(v*100)+'%'],['shadow','Kualitas bayangan','sel',[['0','Mati'],['1','Rendah (1K)'],['2','Sedang (2K)'],['3','Tinggi (4K)']]],['grass','Kepadatan rumput','range',0,1,.05,v=>Math.round(v*100)+'%'],['leaf','Pohon rindang','sel',[['0','Sembunyikan'],['1','Tampilkan']]],['smoke','Asap / uap','chk'],['fx','Efek warna & vignette','chk'],['cap','Batas FPS','sel',[['0','Tanpa batas'],['30','30'],['45','45'],['60','60'],['90','90'],['120','120']]],['fps','Tampilkan penghitung FPS','chk']];
 const ui={};
 const render=()=>{P.innerHTML='<h4>Pengaturan grafis</h4><div class="pre">'+['low','medium','high','ultra'].map(k=>'<button data-p="'+k+'" class="'+(GFX.preset===k?'on':'')+'">'+({low:'Rendah',medium:'Sedang',high:'Tinggi',ultra:'Ultra'})[k]+'</button>').join('')+'</div>';
  rows.forEach(([k,lab,t,a,b,s,f])=>{const r=document.createElement('div');r.className='r';let ctl='';const val=GFX[k];
   if(t==='range')ctl='<input type="range" data-k="'+k+'" min="'+a+'" max="'+b+'" step="'+s+'" value="'+val+'"><span class="v">'+f(val)+'</span>';else if(t==='chk')ctl='<input type="checkbox" data-k="'+k+'" '+(val?'checked':'')+'>';else ctl='<select data-k="'+k+'">'+a.map(o=>'<option value="'+o[0]+'"'+(String(val===true?1:val===false?0:val)===o[0]?' selected':'')+'>'+o[1]+'</option>').join('')+'</select>';
   r.innerHTML='<label>'+lab+'</label>'+ctl;P.appendChild(r)});
  const note=document.createElement('div');note.style.cssText='opacity:.6;font-size:11px;margin-top:8px';note.textContent='Jika FPS rendah: pilih preset Rendah atau turunkan resolusi & bayangan. Pengaturan tersimpan otomatis.';P.appendChild(note);
  P.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>{GFX.preset=b.dataset.p;Object.assign(GFX,PRESETS[b.dataset.p]);applyGfx(true);render()});
  P.querySelectorAll('[data-k]').forEach(el=>{const k=el.dataset.k;const h=()=>{let v=el.type==='checkbox'?el.checked:el.type==='range'?parseFloat(el.value):parseFloat(el.value);if(k==='fps'||k==='smoke'||k==='fx')v=el.checked;GFX[k]=v;GFX.preset='custom';if(el.type==='range'&&el.nextSibling)el.nextSibling.textContent=Math.round(v*100)+'%';applyGfx(true);P.querySelectorAll('[data-p]').forEach(b=>b.classList.remove('on'))};el.addEventListener(el.type==='range'?'input':'change',h)})};
 btn.onclick=()=>{render();P.classList.toggle('o')};
 window.openGfx=()=>{render();P.classList.add('o')}})();
addEventListener('resize',()=>applyGfx(false));

// ===== FINALIZE =====
function finalizeCity(){
 buildExtras();
 for(const s in ACC){const A=ACC[s];if(!A.p.length)continue;const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(A.p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(A.n,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(A.u,2));g.setAttribute('color',new THREE.Float32BufferAttribute(A.c,3));
  const mat=s==='roof'?new THREE.MeshStandardMaterial({color:0xffffff,roughness:.95,vertexColors:true,map:roofTex}):FM[s];
  addMesh(g,mat,true,true)}
 addMesh(merge(PG),propMat,true,true);
 if(SG.length)addMesh(merge(SG),signMat,true,true);
 const pa=paintMat.clone();addMesh(merge(MK2),pa,false,true);
 buildVeg();buildRoof();clouds.forEach(c=>c.visible=false);buildFX();buildTrees();buildGrass();buildFlowers();applyGfx(false);parkCurb();parkLots();spawnTraffic(IS_MOBILE?60:100);spawnPeds(IS_MOBILE?160:260);staticPeds();
 for(const k in FLEET){const F=FLEET[k];F.p.instanceMatrix.needsUpdate=true;if(F.p.instanceColor)F.p.instanceColor.needsUpdate=true}
 for(const k in PM)if(PM[k].instanceColor)PM[k].instanceColor.needsUpdate=true}
finalizeCity();
// ===== TIME OF DAY =====
const KF=[ // e = sun elevation sine
 {e:-.3,top:0x050914,hor:0x141b2e,fog:0x10172a,sun:0x7a96d0,si:.25,hi:.28,ex:.8,sky:0x1a2438,gnd:0x0c0f18},
 {e:-.04,top:0x1c2a50,hor:0xe0703c,fog:0x7a5a5a,sun:0xff8a50,si:.8,hi:.4,ex:.9,sky:0x7a8ab8,gnd:0x4a3a40},
 {e:.12,top:0x4a78b0,hor:0xf4b57a,fog:0xe0b088,sun:0xffc27a,si:3.2,hi:.7,ex:1.0,sky:0xbcd0ec,gnd:0x8a6d50},
 {e:.35,top:0x4a86c6,hor:0xe6d2b0,fog:0xdcc9a8,sun:0xffe2b8,si:3.4,hi:.8,ex:1.0,sky:0xc4d8f0,gnd:0x9a8566},
 {e:.9,top:0x3b7fc4,hor:0xd8dfe0,fog:0xd2cdbc,sun:0xfff4e0,si:3.6,hi:.85,ex:1.0,sky:0xc8dcf4,gnd:0xa09070}];
const _ca=new THREE.Color(),_cb=new THREE.Color();
function mixC(out,a,b,t){out.setHex(a);_cb.setHex(b);out.lerp(_cb,t);return out}
let TOD=17.2,envDirty=true;
function applyTOD(h){TOD=h;const a=(h-6)/12*Math.PI,el=Math.sin(a),moon=el<-.05;let dir;
 if(!moon)dir=new THREE.Vector3(Math.cos(a)*.95,Math.max(.02,Math.sin(a)),-.38).normalize();else{const b=(h<6?h+18:h)-18;const am=b/12*Math.PI;dir=new THREE.Vector3(Math.cos(am)*.9,Math.max(.25,Math.sin(am)),-.4).normalize()}
 sun.position.copy(dir).multiplyScalar(700);sun.target.position.set(0,0,0);skyUni.sun.value.copy(dir);
 let k=0;while(k<KF.length-2&&el>KF[k+1].e)k++;const A=KF[k],Bf=KF[k+1],t=Math.min(1,Math.max(0,(el-A.e)/(Bf.e-A.e)));const L=(x,y)=>x+(y-x)*t;
 mixC(skyUni.top.value,A.top,Bf.top,t);mixC(skyUni.hor.value,A.hor,Bf.hor,t);mixC(scene.fog.color,A.fog,Bf.fog,t);mixC(sun.color,A.sun,Bf.sun,t);skyUni.sunCol.value.copy(sun.color);
 sun.intensity=L(A.si,Bf.si);hemi.intensity=L(A.hi,Bf.hi);mixC(hemi.color,A.sky,Bf.sky,t);mixC(hemi.groundColor,A.gnd,Bf.gnd,t);renderer.toneMappingExposure=L(A.ex,Bf.ex);
 scene.fog.density=moon?.0019:L(.0021,.0014);
 const night=sstep(.1,-.08,el);winMats.forEach(m=>m.emissiveIntensity=night*1.15);signMat.emissiveIntensity=.15+night*1.4;
 if(window.LAMPHEADS){LAMPHEADS.material.color.setHex(night>.3?0xffd9a0:0x2a2a2a);LAMPPOOLS.material.opacity=night*.9}
 sky.visible=true;clouds.forEach(c=>{c.material.color.copy(skyUni.hor.value).lerp(_ca.setHex(0xffffff),.35*(1-night)).multiplyScalar(.45+.55*(1-night*.85));c.material.opacity=.55+.3*(1-night)});
 sea.material.color.setHex(night>.5?0x061a26:0x14566a);haloUni.night.value=night;skyUni.night.value=night;smokeUni.l.value=.3+.7*(1-night);envDirty=true;
 const hh=Math.floor(h),mm=Math.floor((h-hh)*60);const lab=document.getElementById('clock');if(lab)lab.textContent=String(hh%24).padStart(2,'0')+':'+String(mm).padStart(2,'0')}
applyTOD(TOD);
// ===== CAMERA CONTROLS =====
const cam={mode:'orbit',tx:0,ty:2,tz:20,yaw:.6,pitch:.42,dist:230,wx:-196,wz:60,wyaw:Math.PI/2,wpitch:0,auto:false,follow:null};
const keys={},joy={x:0,y:0};
const cv2=renderer.domElement;let ptrs=new Map(),lastPinch=0,lastMid=null;
cv2.addEventListener('contextmenu',e=>e.preventDefault());
cv2.addEventListener('pointerdown',e=>{cv2.setPointerCapture(e.pointerId);ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY,b:e.button})});
cv2.addEventListener('pointerup',e=>{ptrs.delete(e.pointerId);lastPinch=0;lastMid=null});cv2.addEventListener('pointercancel',e=>ptrs.delete(e.pointerId));
cv2.addEventListener('pointermove',e=>{const p=ptrs.get(e.pointerId);if(!p)return;const dx=e.clientX-p.x,dy=e.clientY-p.y;p.x=e.clientX;p.y=e.clientY;
 if(ptrs.size===2){const[a,b]=[...ptrs.values()],d=Math.hypot(a.x-b.x,a.y-b.y),mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};if(lastPinch&&cam.mode==='orbit'){cam.dist=Math.min(700,Math.max(8,cam.dist*lastPinch/d))}lastPinch=d;if(lastMid&&cam.mode==='orbit')pan(mid.x-lastMid.x,mid.y-lastMid.y);lastMid=mid;return}
 if(cam.mode==='walk'){cam.wyaw-=dx*.005;cam.wpitch=Math.max(-1.2,Math.min(1.2,cam.wpitch-dy*.004))}else{if(p.b===2||e.shiftKey)pan(dx,dy);else{cam.yaw-=dx*.006;cam.pitch=Math.max(.03,Math.min(1.5,cam.pitch+dy*.005))}}});
function pan(dx,dy){const s=cam.dist*.0016,c=Math.cos(cam.yaw),n=Math.sin(cam.yaw);cam.tx+=(-dx*c-dy*n)*s;cam.tz+=(dx*n-dy*c)*s;cam.tx=Math.max(-300,Math.min(300,cam.tx));cam.tz=Math.max(-300,Math.min(300,cam.tz))}
cv2.addEventListener('wheel',e=>{e.preventDefault();cam.dist=Math.min(700,Math.max(8,cam.dist*(1+e.deltaY*.001)))},{passive:false});
addEventListener('keydown',e=>keys[e.code]=true);addEventListener('keyup',e=>keys[e.code]=false);
function setMode(m){cam.mode=m;document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('on',b.dataset.mode===m||(m==='cine'&&b.dataset.mode==='cine')));document.getElementById('joy').style.display=(m==='walk'&&'ontouchstart' in window)?'block':'none';
 if(m==='car'){const lanes=CARS.filter(c=>c.type!=='van');cam.follow=lanes[ri(0,lanes.length-1)]}
 if(m==='walk'){cam.wx=Math.max(-250,Math.min(250,cam.tx));cam.wz=Math.max(-250,Math.min(250,cam.tz))}
 document.getElementById('hint').textContent=m==='walk'?'Geser untuk menoleh · WASD / joystick untuk jalan':m==='car'?'Mengikuti mobil · ketuk lagi untuk ganti mobil':m==='cine'?'Kamera sinematik otomatis':'Geser: putar · Cubit/scroll: zoom · 2 jari: geser'}
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.mode)));
(()=>{const j=document.getElementById('joy'),k=document.getElementById('knob');let id=null;const mv=e=>{const r=j.getBoundingClientRect(),x=(e.clientX-r.left-r.width/2)/(r.width/2),y=(e.clientY-r.top-r.height/2)/(r.height/2),l=Math.hypot(x,y),f=l>1?1/l:1;joy.x=x*f;joy.y=y*f;k.style.transform=`translate(${joy.x*30}px,${joy.y*30}px)`};
 j.addEventListener('pointerdown',e=>{id=e.pointerId;j.setPointerCapture(id);mv(e)});j.addEventListener('pointermove',e=>{if(e.pointerId===id)mv(e)});const end=e=>{if(e.pointerId===id){id=null;joy.x=joy.y=0;k.style.transform=''}};j.addEventListener('pointerup',end);j.addEventListener('pointercancel',end)})();
const sl=document.getElementById('tod');sl.value=TOD;sl.addEventListener('input',()=>applyTOD(parseFloat(sl.value)));
let lastEnv=0,simT=Math.random()*40,last=performance.now(),playTime=false;
document.getElementById('play').addEventListener('click',e=>{playTime=!playTime;e.target.classList.toggle('on',playTime)});
function updateCamera(dt){
 if(cam.mode==='walk'){const sp=(keys.ShiftLeft?9:4.6),f=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0)-joy.y,s=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0)+joy.x;
  if(keys.KeyQ)cam.wyaw+=dt*1.5;if(keys.KeyE)cam.wyaw-=dt*1.5;const sn=Math.sin(cam.wyaw),cs=Math.cos(cam.wyaw);cam.wx+=(-sn*f+cs*s)*sp*dt;cam.wz+=(-cs*f-sn*s)*sp*dt;
  cam.wx=Math.max(-255,Math.min(255,cam.wx));cam.wz=Math.max(-255,Math.min(300,cam.wz));
  camera.position.set(cam.wx,1.75+(.5*Math.sin(performance.now()/180)*(Math.abs(f)+Math.abs(s)>.1?.04:0)),cam.wz);camera.rotation.order='YXZ';camera.rotation.set(cam.wpitch,cam.wyaw,0);return}
 if(cam.mode==='car'&&cam.follow){const c=cam.follow,bx=Math.sin(c.ry),bz=Math.cos(c.ry);const tx=c.x-bx*11,tz=c.z-bz*11;camera.position.x+=(tx-camera.position.x)*Math.min(1,dt*3);camera.position.z+=(tz-camera.position.z)*Math.min(1,dt*3);camera.position.y=4.2;camera.lookAt(c.x+bx*6,1.4,c.z+bz*6);return}
 if(cam.mode==='cine'){cam.yaw+=dt*.05;cam.dist+=(150-cam.dist)*dt*.2;cam.pitch+=(.3-cam.pitch)*dt*.3;cam.tx+=(Math.sin(performance.now()/20000)*80-cam.tx)*dt*.2;cam.tz+=(Math.cos(performance.now()/26000)*70-cam.tz)*dt*.2}
 else{const sp=cam.dist*.8*dt,f=(keys.KeyW?1:0)-(keys.KeyS?1:0),s=(keys.KeyD?1:0)-(keys.KeyA?1:0);cam.tx+=(-Math.sin(cam.yaw)*f+Math.cos(cam.yaw)*s)*sp;cam.tz+=(-Math.cos(cam.yaw)*f-Math.sin(cam.yaw)*s)*sp;
  if(keys.KeyQ)cam.yaw+=dt;if(keys.KeyE)cam.yaw-=dt}
 const cp=Math.cos(cam.pitch);camera.position.set(cam.tx+Math.sin(cam.yaw)*cp*cam.dist,cam.ty+Math.sin(cam.pitch)*cam.dist,cam.tz+Math.cos(cam.yaw)*cp*cam.dist);camera.position.y=Math.max(1.5,camera.position.y);camera.lookAt(cam.tx,cam.ty,cam.tz)}
// ===== LOOP =====
const rt0=document.getElementById('loader');
let lastDraw=0;
function frame(now){if(GFX.cap>0&&now-lastDraw<1000/GFX.cap-1.5){requestAnimationFrame(frame);return}lastDraw=now;const dt=Math.min(.05,(now-last)/1000);last=now;simT+=dt;fpsTick(dt);
 if(playTime){TOD=(TOD+dt*.25)%24;sl.value=TOD;applyTOD(TOD)}
 swayT.value=simT;skyUni.time.value=simT;stepSteam(dt);updateSignals(simT);stepTraffic(dt,simT);stepPeds(dt,simT);stepFreeway(dt);
 ferris.rotation.z-=dt*.12;ferris.children.forEach(c=>{if(c.userData.a!==undefined)c.rotation.z=-ferris.rotation.z});
 waterNormal.offset.x+=dt*.004;waterNormal.offset.y+=dt*.0025;clouds.forEach(c=>{c.position.x+=dt*3;if(c.position.x>1600)c.position.x=-1600});
 updateCamera(dt);if(envDirty&&now-lastEnv>600){envDirty=false;lastEnv=now;updateEnv()}
 renderer.render(scene,camera);requestAnimationFrame(frame)}
setMode('orbit');updateSignals(simT);
sl.addEventListener('change',()=>{envDirty=true});updateEnv();
rt0.style.opacity=0;setTimeout(()=>rt0.remove(),600);requestAnimationFrame(frame);

