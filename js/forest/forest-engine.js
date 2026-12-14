/* =========================================================
   PANDORA FOREST ENGINE — adegan Forest Studio (forest.html)
   Komponen (material, pohon, semak, pakis, batu, rumput) dari forest-core.js,
   yang juga dipakai Forest Kit di Map Editor. Di sini: medan & tata letak
   hutan contoh, air layar (refraksi + pantulan), SSAO, god rays, bloom, grading.
   Butuh: three r128, OrbitControls, GLTFLoader, CopyShader, LuminosityHighPassShader,
   EffectComposer, UnrealBloomPass, forest-core.js.
   ========================================================= */
(function () {
'use strict';
const FC = window.ForestCore;
const { U, R, mix, smoothstep, vn3, fbm2, lin, clone, deepMerge } = FC;
const DEFAULTS = FC.DEFAULTS;
const clamp01 = FC.clamp01;
/* ---------------- air ---------------- */
const LIN=`uniform float uNear,uFar; float lin(float d){ float z=d*2.-1.; return 2.*uNear*uFar/(uFar+uNear-z*(uFar-uNear)); }`;
function makeWaterMat(ctx){
  return new THREE.ShaderMaterial({depthTest:false, depthWrite:false,
    uniforms:{tScene:{value:null}, tDepth:{value:null}, tRefl:{value:null}, tN1:{value:ctx.TEX.water_nrm1}, tN2:{value:ctx.TEX.water_nrm2},
      uTexMat:{value:new THREE.Matrix4()}, uRes:{value:new THREE.Vector2()}, uTime:U.time, uNear:{value:0.1}, uFar:{value:600},
      uSun:{value:ctx.sunDir}, uSunCol:{value:new THREE.Color()}, uCam:{value:new THREE.Vector3()},
      uFogCol:{value:ctx.fogCol}, uFogD:{value:0.014}, uReflOn:{value:1},
      uDeep:{value:new THREE.Color()}, uMurk:{value:new THREE.Color()}, uClarity:{value:1}, uTurb:{value:0.5}, uRipple:{value:0.18}, uRSpd:{value:1},
      uRefr:{value:0.035}, uReflStr:{value:1}, uGlint:{value:0.8}},
    vertexShader:`uniform mat4 uTexMat; varying vec3 vWP; varying vec4 vRefl;
      void main(){ vec4 wp=modelMatrix*vec4(position,1.); vWP=wp.xyz; vRefl=uTexMat*wp; gl_Position=projectionMatrix*viewMatrix*wp; }`,
    fragmentShader:`uniform sampler2D tScene,tDepth,tRefl,tN1,tN2; uniform vec2 uRes; uniform float uTime,uFogD,uReflOn,uClarity,uTurb,uRipple,uRSpd,uRefr,uReflStr,uGlint;
      uniform vec3 uSun,uSunCol,uCam,uFogCol,uDeep,uMurk; varying vec3 vWP; varying vec4 vRefl; ${LIN}
      void main(){
        vec2 suv=gl_FragCoord.xy/uRes;
        float waterZ=lin(gl_FragCoord.z), sceneZ=lin(texture2D(tDepth,suv).x);
        if(sceneZ<waterZ) discard;
        vec2 p=vWP.xz; float t=uTime*uRSpd;
        vec3 n1=texture2D(tN1,p*0.16+vec2(t*0.010,t*0.007)).xyz*2.-1.;
        vec3 n2=texture2D(tN2,p*0.10-vec2(t*0.006,-t*0.009)).xyz*2.-1.;
        vec3 n3=texture2D(tN1,p*0.55+vec2(-t*0.025,t*0.018)).xyz*2.-1.;
        vec2 slope=n1.xy+n2.xy+n3.xy*0.5;
        vec3 N=normalize(vec3(slope.x*uRipple,1.0,slope.y*uRipple));
        vec3 V=normalize(uCam-vWP);
        float thick=sceneZ-waterZ;
        vec2 ruv=suv+N.xz*uRefr*clamp(thick*0.6,0.,1.);
        float rz=lin(texture2D(tDepth,ruv).x); if(rz<waterZ){ ruv=suv; rz=sceneZ; }
        vec3 refr=texture2D(tScene,ruv).rgb;
        float path=max(rz-waterZ,0.);
        vec3 absorb=exp(-path*vec3(0.75,0.32,0.24)/max(uClarity,0.05));
        refr=mix(uDeep,refr,absorb);
        refr=mix(refr,uMurk,(1.-exp(-path*0.35))*uTurb);
        vec3 refl=uReflOn>.5 ? texture2D(tRefl,vRefl.xy/vRefl.w+N.xz*0.025).rgb : uFogCol*1.4;
        float F=(0.02+0.98*pow(1.-max(dot(N,V),0.),5.))*uReflStr;
        vec3 c=mix(refr,refl,clamp(F,0.,1.));
        vec3 Hh=normalize(V+uSun);
        c+=uSunCol*pow(max(dot(N,Hh),0.),300.)*uGlint*clamp(dot(refl,vec3(0.3))*0.4,0.,1.);
        c=mix(texture2D(tScene,suv).rgb,c,smoothstep(0.0,0.12,thick));
        float dist=length(uCam-vWP); c=mix(c,uFogCol,1.-exp(-uFogD*uFogD*dist*dist));
        gl_FragColor=vec4(c,1.);
      }`});
}


async function create(opts){
  const container=opts.container, status=opts.onStatus||(()=>{});
  const P=deepMerge(clone(DEFAULTS), opts.params||{});
  const TEX=await FC.loadAssets(status);

  const renderer=new THREE.WebGLRenderer({antialias:false,powerPreference:'high-performance'});
  renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.toneMapping=THREE.NoToneMapping; renderer.outputEncoding=THREE.LinearEncoding;
  renderer.domElement.style.cssText='display:block;width:100%;height:100%;outline:none';
  renderer.domElement.tabIndex=0;
  container.appendChild(renderer.domElement);

  const sunDir=new THREE.Vector3(), fogCol=new THREE.Color();
  const ctx={TEX, sunDir, fogCol};
  const scene=new THREE.Scene(), waterScene=new THREE.Scene();
  scene.fog=new THREE.FogExp2(fogCol, 0.014);
  const camera=new THREE.PerspectiveCamera(55, 1, 0.1, 600);
  const controls=new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping=true; controls.maxDistance=70; controls.minDistance=1;

  const sky=new THREE.Mesh(new THREE.SphereGeometry(450,32,16), new THREE.ShaderMaterial({
    side:THREE.BackSide, depthWrite:true,
    uniforms:{uSun:{value:sunDir}, uHor:{value:new THREE.Color()}, uZen:{value:new THREE.Color()}, uSunCol:{value:new THREE.Color()}},
    vertexShader:`varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`uniform vec3 uSun,uHor,uZen,uSunCol; varying vec3 vDir;
      void main(){ vec3 d=normalize(vDir); vec3 c=mix(uHor,uZen,smoothstep(-0.05,0.5,d.y));
        float s=max(dot(d,uSun),0.); c+=uSunCol*(pow(s,6.)*0.8+pow(s,64.)*3.0+pow(s,1200.)*40.);
        gl_FragColor=vec4(c,1.); }`
  }));
  sky.frustumCulled=false; scene.add(sky);
  const light=new THREE.DirectionalLight(0xffffff, 3.3);
  light.castShadow=true; light.shadow.mapSize.set(P.render.shadowRes,P.render.shadowRes);
  { const sc=light.shadow.camera; sc.left=-80; sc.right=80; sc.top=80; sc.bottom=-80; sc.near=1; sc.far=350; }
  light.shadow.bias=-0.0004; light.shadow.normalBias=0.03; light.shadow.radius=2;
  light.target.position.set(0,0,-30);
  const hemi=new THREE.HemisphereLight(0xffffff,0x000000,0.45);
  scene.add(light, light.target, hemi);

  const KIT=FC.createMaterials(TEX), MAT=KIT.MAT;
  const water=new THREE.Mesh(new THREE.BufferGeometry(), makeWaterMat(ctx)); water.frustumCulled=false; waterScene.add(water);

  // heightmap & mask (ukuran tetap, isi diperbarui tiap build)
  const HMN=361, hmData=new Float32Array(HMN*HMN*4);
  FC.setHeightmap(hmData,HMN,260,-130);
  const MN=512, maskData=new Uint8Array(MN*MN*4);
  U.mask.value=new THREE.DataTexture(maskData,MN,MN,THREE.RGBAFormat); U.mask.value.magFilter=U.mask.value.minFilter=THREE.LinearFilter;

  let world=null, POND={x:0,z:0,r:5,L:0,Hc:0}, stats={}; const shrubSpots=[];
  const UP=new THREE.Vector3(0,1,0);

  /* ---------- medan ---------- */
  const so=()=>((P.seed%997)*1.731);
  function Hbase(x,z){
    const T=P.terrain, s=so();
    let h=(fbm2(x*0.015+s, z*0.015, 4)-0.5)*T.relief;
    h+=(fbm2(x*0.08+10+s, z*0.08, 3)-0.5)*T.detail;
    h+=smoothstep(3,28, x+(fbm2(x*0.05+s, z*0.05+5, 3)-0.5)*10)*T.hill;
    if(T.path) h-=Math.exp(-((x-1)*(x-1))/(2*T.pathW*T.pathW))*T.pathDepth;
    return h;
  }
  const pondR = a => POND.r*FC.pondShape(a);
  const pondD = (x,z) => P.water.on ? Math.hypot(x-POND.x,z-POND.z)/pondR(Math.atan2(z-POND.z,x-POND.x)) : 99;
  function H(x,z){
    let h=Hbase(x,z); const d=pondD(x,z);
    if(d<2){
      const w=1-smoothstep(0.9,2.0,d);
      h=mix(h, POND.Hc+(vn3(x*0.4,1.7,z*0.4)-0.5)*0.25, w);
      h-=(1-smoothstep(0.5,1.1,d))*1.4 + (1-smoothstep(0,0.7,d))*0.35 + (vn3(x*1.3,4.1,z*1.3)-0.5)*0.15*(1-smoothstep(0.6,1.0,d));
    }
    return h;
  }
  const onPath=(x,z,w)=>P.terrain.path && Math.abs(x-1)<w*P.terrain.pathW/3 && z>-45;

  function disposeWorld(){
    if(!world) return;
    world.traverse(o=>{ if(o.geometry && !o.geometry.userData.keep) o.geometry.dispose(); if(o.isInstancedMesh && o.dispose) o.dispose(); });
    scene.remove(world); world=null;
  }

  /* ---------- BUILD ---------- */
  function build(){
    const t0=performance.now();
    disposeWorld();
    world=new THREE.Group(); scene.add(world);
    const layer=k=>FC.seedRng(P.seed*7919 + k*104729);
    const rng=FC.rand;
    const W=P.water;
    POND.x=W.x; POND.z=W.z; POND.r=W.r; POND.Hc=Hbase(W.x,W.z);
    if(W.on){
      let mn=1e9;
      for(let i=0;i<96;i++){ const a=i/96*6.2832; for(const k of [1.12,1.25,1.4]){ const rr=pondR(a)*k; mn=Math.min(mn,H(POND.x+Math.cos(a)*rr, POND.z+Math.sin(a)*rr)); } }
      POND.L=mn+W.level;
      U.pond.value.set(POND.x,POND.z,POND.r*1.25,POND.L);
    } else { POND.L=-999; U.pond.value.set(0,0,0,-999); }

    for(let j=0;j<HMN;j++) for(let i=0;i<HMN;i++) hmData[(j*HMN+i)*4]=H(-130+i*260/(HMN-1), -130+j*260/(HMN-1));
    U.hm.value.needsUpdate=true;
    maskData.fill(0);
    const contacts=[], rocks=[], add=o=>{ world.add(o); return o; };

    // terrain
    const tg=new THREE.PlaneGeometry(260,260,360,360); tg.rotateX(-Math.PI/2);
    { const tp=tg.attributes.position; for(let i=0;i<tp.count;i++){ const ix=i%HMN, iz=(i/HMN)|0; tp.setY(i,hmData[(iz*HMN+ix)*4]); } }
    tg.computeVertexNormals();
    const terrain=add(new THREE.Mesh(tg,MAT.ground)); terrain.receiveShadow=true; terrain.castShadow=true;

    // batu
    layer(1);
    const M=TEX.models, RK=P.rocks;
    const big=[...M.boulder_01, ...M.rock_07, ...M.rock_09], med=[...M.rock_moss_set_01, ...M.rock_moss_set_02];
    const pick=a=>a[Math.floor(rng()*a.length)];
    const addRock=(part,x,z,size,embed,block=true)=>{
      const s=size/Math.max(part.size.x,part.size.z), m=new THREE.Mesh(part.g,part.mat);
      m.scale.setScalar(s*R(.9,1.1)); m.rotation.y=R(0,6.28);
      m.position.set(x,H(x,z)-part.size.y*s*embed,z);
      m.castShadow=m.receiveShadow=true; add(m); contacts.push({x,z,r:size*0.5,k:1}); if(block) rocks.push({x,z,r:size*0.5});
    };
    if(RK.hero){ addRock(M.boulder_01[0],9,8,10,RK.embed); addRock(M.rock_07[0],13,-3,11,RK.embed); addRock(M.rock_09[0],10,-15,8,RK.embed); }
    for(let i=0,t=0;i<RK.big&&t<200+RK.big*20;t++){
      const x=R(7,26), z=R(-42,14); if(rocks.some(r=>Math.hypot(x-r.x,z-r.z)<r.r+2)) continue;
      addRock(pick(big),x,z,R(RK.bigMin,Math.max(RK.bigMin,RK.bigMax)),RK.embed); i++;
    }
    for(let i=0,t=0;i<RK.medium&&t<600+RK.medium*20;t++){
      const x=R(-40,30), z=R(-60,20); if(onPath(x,z,2)) continue; if(pondD(x,z)<1.3) continue;
      if(rocks.some(r=>Math.hypot(x-r.x,z-r.z)<r.r+1)) continue;
      addRock(pick(med),x,z,R(RK.medMin,Math.max(RK.medMin,RK.medMax)),RK.embed+0.03); i++;
    }
    if(W.on) for(let i=0;i<RK.shore;i++){
      const a=i/RK.shore*6.2832+R(-.2,.2), rr=pondR(a)*R(0.95,1.12), x=POND.x+Math.cos(a)*rr, z=POND.z+Math.sin(a)*rr;
      addRock(pick(med),x,z,R(0.5,1.5),RK.embed+0.13,false);
    }
    if(RK.pebbles>0) med.forEach(part=>{
      const n=RK.pebbles, im=new THREE.InstancedMesh(part.g,part.mat,n), d=new THREE.Object3D(), base=Math.max(part.size.x,part.size.z);
      for(let i=0;i<n;i++){
        let x,z; if(W.on && i<n*0.38){ const a=R(0,6.28), rr=Math.sqrt(rng())*0.95; x=POND.x+Math.cos(a)*rr*POND.r; z=POND.z+Math.sin(a)*rr*POND.r; }
        else { x=R(-45,35); z=R(-80,22); }
        const s=R(.12,.45)/base;
        d.position.set(x,H(x,z)-part.size.y*s*0.3,z); d.rotation.set(R(-.3,.3),R(0,6.28),R(-.3,.3)); d.scale.setScalar(s);
        d.updateMatrix(); im.setMatrixAt(i,d.matrix);
      }
      im.castShadow=im.receiveShadow=true; im.frustumCulled=false; add(im);
    });

    // pohon
    const leaves=[], shrubLeaves=[], ferns=[], TR=P.trees, trees=[];
    const placeTree=(x,z,r0,h)=>{
      const base=new THREE.Vector3(x,H(x,z)-0.05,z), t=FC.makeTree(TR,r0,h);
      const mesh=add(new THREE.Mesh(t.geo, MAT.trunk)); mesh.position.copy(base);
      mesh.castShadow=mesh.receiveShadow=true; mesh.customDepthMaterial=MAT.trunk.userData.depth;
      const off=new THREE.Matrix4().makeTranslation(base.x,base.y,base.z);
      t.cards.forEach(c=>{ c.m.premultiply(off); leaves.push(c); });
      contacts.push({x,z,r:r0,k:2});
    };
    layer(2);
    const okSpot=(x,z,minD)=>{
      if(onPath(x,z,2.6)) return false;
      if(pondD(x,z)<1.35) return false;
      for(const r of rocks) if(Math.hypot(x-r.x,z-r.z)<r.r+0.8) return false;
      for(const t of trees) if(Math.hypot(x-t[0],z-t[1])<minD) return false;
      return true;
    };
    const hT=()=>R(TR.hMin,Math.max(TR.hMin,TR.hMax)), rT=()=>R(TR.rMin,Math.max(TR.rMin,TR.rMax));
    if(TR.hero) [[-4.8,15,.8,26],[-14,-4,.6,24],[2.2,-30,.5,22],[-6,-16,.55,23]].forEach(t=>{ if(okSpot(t[0],t[1],2)){ trees.push(t); placeTree(...t);} });
    for(let i=0,tries=0;i<TR.count&&tries<4000+TR.count*30;tries++){
      const x=R(-60,45), z=R(-110,22); if(!okSpot(x,z,4)) continue;
      const t=[x,z,rT(),hT()]; trees.push(t); placeTree(...t); i++;
    }

    // pinus
    layer(6);
    const PN=P.pines, needles=[], pineGeos=[]; let pineN=0;
    if(PN.on) for(let i=0,tries=0;i<PN.count&&tries<3000+PN.count*30;tries++){
      const x=R(-60,45), z=R(-110,22); if(!okSpot(x,z,3.6)) continue;
      const r0=R(PN.rMin,Math.max(PN.rMin,PN.rMax)), h=R(PN.hMin,Math.max(PN.hMin,PN.hMax));
      const t=FC.makePine(PN,r0,h), off=new THREE.Matrix4().makeTranslation(x,H(x,z)-0.05,z);
      t.geo.applyMatrix4(off); pineGeos.push(t.geo); t.cards.forEach(c=>{ c.m.premultiply(off); needles.push(c); });
      trees.push([x,z,r0,h]); contacts.push({x,z,r:r0,k:2}); pineN++; i++;
    }
    if(pineGeos.length){
      const pm=add(new THREE.Mesh(FC.mergeGeos(pineGeos), MAT.pine)); pineGeos.forEach(g=>g.dispose());
      pm.castShadow=pm.receiveShadow=true; pm.frustumCulled=false; pm.customDepthMaterial=MAT.pine.userData.depth;
    }

    // semak
    layer(3);
    const SH=P.shrubs, shrubGeos=[]; shrubSpots.length=0;
    if(SH.on) for(let i=0,tries=0;i<SH.count&&tries<4000+SH.count*20;tries++){
      const x=R(-45,35), z=R(-80,22); if(onPath(x,z,1.6)) continue; if(Math.hypot(x+2,z-19)<5) continue; if(pondD(x,z)<1.15) continue;
      let bad=false; for(const r of rocks) if(Math.hypot(x-r.x,z-r.z)<r.r*0.8){bad=true;break;} if(bad) continue;
      const base=new THREE.Vector3(x,H(x,z)-0.04,z), s=FC.makeShrub(SH), off=new THREE.Matrix4().makeTranslation(base.x,base.y,base.z);
      s.geo.applyMatrix4(off); shrubGeos.push(s.geo);
      s.cards.forEach(c=>{ c.m.premultiply(off); shrubLeaves.push(c); });
      contacts.push({x,z,r:0.25,k:3}); shrubSpots.push([x,z,s.h]);
      i++;
    }
    if(shrubGeos.length){
      const sm=add(new THREE.Mesh(FC.mergeGeos(shrubGeos), MAT.shrub)); shrubGeos.forEach(g=>g.dispose());
      sm.castShadow=sm.receiveShadow=true; sm.frustumCulled=false; sm.customDepthMaterial=MAT.shrub.userData.depth;
    }

    // pakis
    layer(4);
    const FN=P.ferns;
    if(FN.on) for(let i=0;i<FN.count;i++){
      const x=R(-40,30), z=R(-60,22); if(onPath(x,z,1.4)) continue; if(Math.hypot(x+2,z-19)<3) continue; if(pondD(x,z)<1.1) continue;
      FC.fernCards(FN, new THREE.Vector3(x,H(x,z)-0.05,z), ferns);
    }

    // log
    if(P.log.on){
      const log=add(new THREE.Mesh(FC.logGeo(),MAT.log)); log.rotation.set(0,0.5,Math.PI/2);
      log.position.set(-13,H(-13,-1)+0.3,-1); log.castShadow=log.receiveShadow=true;
      contacts.push({x:-13,z:-1,r:1.2,k:1});
    }

    const inst=(list,geo,mat)=>{ const im=FC.makeInst(list,geo,mat); if(im) add(im); return im; };
    inst(leaves,new THREE.PlaneGeometry(1,1),MAT.leaf);
    inst(shrubLeaves,new THREE.PlaneGeometry(1,1),MAT.shrubLeaf);
    inst(ferns,FC.fernGeo(),MAT.fern);
    inst(needles,FC.needleGeo(),MAT.needle);

    // rumput
    layer(5);
    const G=P.grass, GC={x:-2,z:4};
    const grassDens=(x,z)=>{
      const pd=pondD(x,z); if(pd<0.97) return 0;
      const shore=(1-smoothstep(1.0,1.6,pd))*Math.min(1,G.shore);
      let d=Math.max(smoothstep(0.4,0.62,fbm2(x*0.07+3,z*0.07,3)), shore);
      d=Math.max(d, smoothstep(0.55,0.7,fbm2(x*0.25+9,z*0.25,2))*0.6);
      if(onPath(x,z,1.3)) d*=0.06;
      return clamp01(d*G.density)*(1-smoothstep(G.radius*0.8,G.radius*1.2,Math.hypot(x-GC.x,z-GC.z)));
    };
    const grass=[];
    if(G.on){
      const nrm=new THREE.Vector3(), step=0.34/Math.sqrt(Math.max(0.3,Math.min(G.density,1.6))), Rg=G.radius*1.2;
      for(let gx=GC.x-Rg;gx<GC.x+Rg;gx+=step) for(let gz=GC.z-Rg;gz<GC.z+Rg;gz+=step){
        const x=gx+R(-step/2,step/2), z=gz+R(-step/2,step/2);
        let dens=grassDens(x,z), skip=false;
        if(dens<=0) continue;
        for(const c of contacts){ const q=Math.hypot(x-c.x,z-c.z)/c.r; if(q<(c.k===2?1.4:c.k===3?0.8:0.55)){ skip=true; break; } if(q<1.15 && c.k!==3) dens=Math.max(dens,0.75*Math.min(1,G.density)); }
        if(skip || rng()>dens) continue;
        if(Math.hypot(x+2,z-19)<2.5) continue;
        const y=H(x,z); if(y<POND.L+0.01) continue;
        const e=0.3; nrm.set(H(x-e,z)-H(x+e,z), 2*e, H(x,z-e)-H(x,z+e)).normalize();
        FC.grassCard(grass, new THREE.Vector3(x,y,z), nrm, G, (1-smoothstep(1.0,1.6,pondD(x,z)))*G.shore);
      }
      const gm=inst(grass,FC.grassGeo(),MAT.grass);
      if(gm) gm.castShadow=false;
    }

    // mask tanah
    {
      const px=v=>(v+130)/260*MN;
      const stamp=(cx,cz,r0,r1,ch,amt)=>{
        const i0=Math.max(0,Math.floor(px(cx-r1))), i1=Math.min(MN-1,Math.ceil(px(cx+r1))), j0=Math.max(0,Math.floor(px(cz-r1))), j1=Math.min(MN-1,Math.ceil(px(cz+r1)));
        for(let j=j0;j<=j1;j++) for(let i=i0;i<=i1;i++){
          const x=-130+(i+0.5)/MN*260, z=-130+(j+0.5)/MN*260, a=Math.atan2(z-cz,x-cx);
          const wob=1+(vn3(Math.cos(a)*2+cx,0.5,Math.sin(a)*2+cz)-0.5)*0.5;
          const v=(1-smoothstep(r0,r1*wob,Math.hypot(x-cx,z-cz)))*amt*255, k=(j*MN+i)*4+ch;
          if(v>maskData[k]) maskData[k]=v;
        }
      };
      for(const c of contacts){ if(c.k===2) stamp(c.x,c.z,c.r*1.2,c.r*5,0,0.85); else if(c.k===3) stamp(c.x,c.z,0.1,0.9,0,0.6); else stamp(c.x,c.z,c.r*0.45,c.r*1.3,0,0.9); }
      if(G.on){
        const Rg=G.radius*1.25;
        for(let j=Math.max(0,Math.floor(px(GC.z-Rg)));j<Math.min(MN,Math.ceil(px(GC.z+Rg)));j++)
          for(let i=Math.max(0,Math.floor(px(GC.x-Rg)));i<Math.min(MN,Math.ceil(px(GC.x+Rg)));i++){
            const x=-130+(i+0.5)/MN*260, z=-130+(j+0.5)/MN*260;
            maskData[(j*MN+i)*4+1]=Math.min(255,grassDens(x,z)*255*0.9);
          }
      }
      U.mask.value.needsUpdate=true;
    }

    // air
    water.geometry.dispose();
    if(W.on){
      const wg=new THREE.CircleGeometry(1,128); wg.rotateX(-Math.PI/2);
      const p=wg.attributes.position; for(let i=0;i<p.count;i++){ const x=p.getX(i), z=p.getZ(i), l=Math.hypot(x,z); if(l<1e-4) continue; const rr=pondR(Math.atan2(z,x))*1.35; p.setXYZ(i,x*rr,0,z*rr); }
      water.geometry=wg; water.position.set(POND.x,POND.L,POND.z); water.visible=true;
    } else { water.geometry=new THREE.BufferGeometry(); water.visible=false; }

    stats={trees:trees.length, pines:pineN, needles:needles.length, leaves:leaves.length, shrubLeaves:shrubLeaves.length, ferns:ferns.length, grass:grass.length, rocks:contacts.filter(c=>c.k===1).length, buildMs:Math.round(performance.now()-t0)};
    clampCamera();
    return stats;
  }

  /* ---------- live params ---------- */
  function applyLive(){
    const T=P.tone, F=P.fx;
    sunDir.set(Math.cos(T.sunEl)*Math.sin(T.sunAz), Math.sin(T.sunEl), -Math.cos(T.sunEl)*Math.cos(T.sunAz)).normalize();
    light.position.copy(light.target.position).addScaledVector(sunDir,170);
    light.color.copy(lin(T.sunCol)); light.intensity=T.sunInt;
    hemi.color.copy(lin(T.hemiSky)); hemi.groundColor.copy(lin(T.hemiGround)); hemi.intensity=T.ambient;
    fogCol.copy(lin(T.fogCol)); scene.fog.color.copy(fogCol); scene.fog.density=T.fog;
    const su=sky.material.uniforms; su.uHor.value.copy(lin(T.skyHor)); su.uZen.value.copy(lin(T.skyZen)); su.uSunCol.value.copy(lin(T.sunCol));
    KIT.applyStyle(P);
    const W=P.water, wu=water.material.uniforms;
    wu.uDeep.value.copy(lin(W.deep)); wu.uMurk.value.copy(lin(W.murk)); wu.uClarity.value=W.clarity; wu.uTurb.value=W.turbidity;
    wu.uRipple.value=W.ripple; wu.uRSpd.value=W.rippleSpd; wu.uRefr.value=W.refract; wu.uReflStr.value=W.reflStr; wu.uGlint.value=W.glint;
    wu.uSunCol.value.copy(lin(T.sunCol)).multiplyScalar(T.sunInt); wu.uFogD.value=T.fog;
    if(post){
      post.final.uniforms.uExp.value=T.exposure; post.final.uniforms.uGrade.value=T.grade?1:0;
      post.final.uniforms.uWarm.value=T.warmth; post.final.uniforms.uSat.value=T.saturation; post.final.uniforms.uCon.value=T.contrast;
      post.final.uniforms.uVig.value=T.vignette; post.final.uniforms.uGrain.value=T.grain;
      post.ao.uniforms.uRadius.value=F.aoRadius; post.ao.uniforms.uInt.value=F.aoInt; post.comp.uniforms.uGodStr.value=F.godStr;
      post.bloom.strength=F.bloomStr; post.bloom.radius=F.bloomRadius; post.bloom.threshold=F.bloomThr;
    }
    if(camera.fov!==P.camera.fov){ camera.fov=P.camera.fov; camera.updateProjectionMatrix(); }
    const sr=P.render.shadowRes|0;
    if(light.shadow.mapSize.x!==sr){ light.shadow.mapSize.set(sr,sr); if(light.shadow.map){ light.shadow.map.dispose(); light.shadow.map=null; } }
  }

  /* ---------- post ---------- */
  const FSVS=`varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;
  let post=null;
  function setupPost(){
    const sceneRT=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType});
    sceneRT.depthTexture=new THREE.DepthTexture(); sceneRT.depthTexture.type=THREE.UnsignedIntType;
    const mainRT=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType, depthBuffer:false});
    const reflRT=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType});
    const aoRT=new THREE.WebGLRenderTarget(1,1), hdrRT=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType});
    const bloom=new THREE.UnrealBloomPass(new THREE.Vector2(1,1),0.55,0.6,1.0);
    const qg=new THREE.BufferGeometry();
    qg.setAttribute('position',new THREE.Float32BufferAttribute([-1,3,0,-1,-1,0,3,-1,0],3));
    qg.setAttribute('uv',new THREE.Float32BufferAttribute([0,2,0,0,2,0],2));
    const qm=new THREE.Mesh(qg,null), qc=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    const fsq=(m,target)=>{ qm.material=m; renderer.setRenderTarget(target); renderer.render(qm,qc); };
    const wu=water.material.uniforms;
    wu.tScene.value=sceneRT.texture; wu.tDepth.value=sceneRT.depthTexture; wu.tRefl.value=reflRT.texture; wu.uNear.value=camera.near; wu.uFar.value=camera.far;
    const copy=new THREE.ShaderMaterial({depthTest:false,depthWrite:false, uniforms:{tDiffuse:{value:sceneRT.texture}}, vertexShader:FSVS,
      fragmentShader:`uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ gl_FragColor=texture2D(tDiffuse,vUv); }`});
    const ao=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,
      uniforms:{tDepth:{value:sceneRT.depthTexture},uProj:{value:camera.projectionMatrix},uProjInv:{value:camera.projectionMatrixInverse},uRes:{value:new THREE.Vector2()},uRadius:{value:1.0},uInt:{value:1.6}},
      vertexShader:FSVS,
      fragmentShader:`uniform sampler2D tDepth; uniform mat4 uProj,uProjInv; uniform vec2 uRes; uniform float uRadius,uInt; varying vec2 vUv;
        vec3 vpos(vec2 uv){ float d=texture2D(tDepth,uv).x; vec4 p=uProjInv*vec4(uv*2.-1.,d*2.-1.,1.); return p.xyz/p.w; }
        void main(){
          vec3 P=vpos(vUv); if(-P.z>250.){ gl_FragColor=vec4(1.); return; }
          vec3 N=normalize(cross(dFdx(P),dFdy(P)));
          float rnd=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
          float rs=uRadius*uProj[1][1]/(-P.z)*0.5, aspect=uRes.x/uRes.y, occ=0.;
          for(int i=0;i<16;i++){
            float fi=float(i), a=(fi+rnd)*2.39996, r=rs*(fi+0.5+rnd)/16.;
            vec3 S=vpos(vUv+vec2(cos(a)/aspect,sin(a))*r); vec3 v=S-P; float vv=dot(v,v);
            float f=max(0.,1.-vv/(uRadius*uRadius));
            occ+=max(0.,dot(v,N)-0.002*(-P.z))/(vv+0.05)*f;
          }
          gl_FragColor=vec4(vec3(clamp(1.-uInt*uRadius*0.5*occ/16.,0.,1.)),1.);
        }`});
    const comp=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,
      uniforms:{tColor:{value:mainRT.texture},tDepth:{value:sceneRT.depthTexture},tAO:{value:aoRT.texture},uAORes:{value:new THREE.Vector2()},uRes:{value:new THREE.Vector2()},
        uAOOn:{value:1},uGodOn:{value:1},uGodStr:{value:0.55},uNear:{value:camera.near},uFar:{value:camera.far},uSunUV:{value:new THREE.Vector2()},uSunVis:{value:0},uSunCol:{value:new THREE.Color(1.0,0.85,0.55)}},
      vertexShader:FSVS,
      fragmentShader:`uniform sampler2D tColor,tDepth,tAO; uniform vec2 uAORes,uRes,uSunUV; uniform float uAOOn,uGodOn,uSunVis,uGodStr; uniform vec3 uSunCol; varying vec2 vUv; ${LIN}
        void main(){
          vec3 c=texture2D(tColor,vUv).rgb;
          if(uAOOn>.5){
            float ao=0., ws=0., cz=lin(texture2D(tDepth,vUv).x); vec2 t=1./uAORes;
            for(int x=-2;x<=2;x++) for(int y=-2;y<=2;y++){
              vec2 o=vUv+vec2(x,y)*t*0.75; float sz=lin(texture2D(tDepth,o).x);
              float w=exp(-abs(sz-cz)/(cz*0.015+0.02));
              ao+=texture2D(tAO,o).r*w; ws+=w; }
            c*=ao/max(ws,1e-4); }
          if(uGodOn>.5 && uSunVis>0.){
            vec2 d=(vUv-uSunUV)*(0.9/48.); vec2 st=vUv; float w=1., acc=0.;
            st-=d*fract(sin(dot(vUv*uRes,vec2(12.9898,78.233)))*43758.5453);
            for(int i=0;i<48;i++){ st-=d; float m=lin(texture2D(tDepth,clamp(st,0.,1.)).x)>300.?1.:0.; acc+=m*w; w*=0.965; }
            c+=uSunCol*(acc/48.)*uSunVis*uGodStr;
          }
          gl_FragColor=vec4(c,1.);
        }`});
    const final=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,
      uniforms:{tHDR:{value:hdrRT.texture},uExp:{value:1},uGrade:{value:1},uRes:{value:new THREE.Vector2()},uTime:U.time,
        uWarm:{value:1},uSat:{value:1.06},uCon:{value:0.25},uVig:{value:0.85},uGrain:{value:1}},
      vertexShader:FSVS,
      fragmentShader:`uniform sampler2D tHDR; uniform float uExp,uGrade,uTime,uWarm,uSat,uCon,uVig,uGrain; uniform vec2 uRes; varying vec2 vUv;
        vec3 RRTAndODTFit(vec3 v){ vec3 a=v*(v+0.0245786)-0.000090537; vec3 b=v*(0.983729*v+0.4329510)+0.238081; return a/b; }
        vec3 ACES(vec3 c){
          const mat3 iM=mat3(0.59719,0.07600,0.02840, 0.35458,0.90834,0.13383, 0.04823,0.01566,0.83777);
          const mat3 oM=mat3(1.60475,-0.10208,-0.00327, -0.53108,1.10813,-0.07276, -0.07367,-0.00605,1.07602);
          c*=1./0.6; c=iM*c; c=RRTAndODTFit(c); c=oM*c; return clamp(c,0.,1.); }
        void main(){
          vec3 c=texture2D(tHDR,vUv).rgb*uExp;
          if(uGrade>.5) c*=mix(vec3(1.0), uWarm>=0.0 ? vec3(1.05,1.0,0.86) : vec3(0.9,0.98,1.1), abs(uWarm));
          c=ACES(c);
          if(uGrade>.5){
            float l=dot(c,vec3(0.2126,0.7152,0.0722));
            c=mix(vec3(l),c,uSat);
            c+=(1.-l)*(1.-l)*vec3(-0.012,0.010,-0.004);
            c=mix(c,c*vec3(1.05,1.02,0.9),smoothstep(.45,1.,l)*clamp(uWarm,0.,2.));
            c=clamp(c,0.,1.); c=mix(c,c*c*(3.-2.*c),uCon);
            vec2 q=vUv-.5; c*=1.-dot(q,q)*uVig;
          }
          c=pow(clamp(c,0.,1.),vec3(1./2.2));
          float n=fract(sin(dot(vUv*uRes+uTime,vec2(12.9898,78.233)))*43758.5453);
          c+=(n-.5)/255.*2.*uGrain;
          gl_FragColor=vec4(c,1.);
        }`});
    post={sceneRT,mainRT,reflRT,aoRT,hdrRT,bloom,fsq,copy,ao,comp,final};
  }

  function resize(){
    const w=Math.max(1,container.clientWidth), h=Math.max(1,container.clientHeight);
    const dpr=Math.min(devicePixelRatio,P.render.pixelRatio); renderer.setPixelRatio(dpr); renderer.setSize(w,h,false);
    const W=Math.floor(w*dpr), Hh=Math.floor(h*dpr), p=post;
    p.sceneRT.setSize(W,Hh); p.mainRT.setSize(W,Hh); p.hdrRT.setSize(W,Hh); p.reflRT.setSize(W>>1,Hh>>1); p.aoRT.setSize(W>>1,Hh>>1); p.bloom.setSize(W,Hh);
    p.ao.uniforms.uRes.value.set(W>>1,Hh>>1); p.comp.uniforms.uAORes.value.set(W>>1,Hh>>1);
    p.comp.uniforms.uRes.value.set(W,Hh); p.final.uniforms.uRes.value.set(W,Hh); water.material.uniforms.uRes.value.set(W,Hh);
    camera.aspect=w/h; camera.updateProjectionMatrix();
  }

  // pantulan planar
  const mirrorCam=new THREE.PerspectiveCamera(), clipPlane=new THREE.Plane(new THREE.Vector3(0,1,0),0);
  const _rp=new THREE.Vector3(), _cp=new THREE.Vector3(), _rot=new THREE.Matrix4(), _look=new THREE.Vector3(), _view=new THREE.Vector3(), _tgt=new THREE.Vector3(), _N=new THREE.Vector3(0,1,0);
  const frustum=new THREE.Frustum(), _pm=new THREE.Matrix4(), pondSphere=new THREE.Sphere();
  function waterVisible(){
    if(!P.water.on) return false;
    pondSphere.center.set(POND.x,POND.L,POND.z); pondSphere.radius=POND.r*1.9;
    _pm.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse); frustum.setFromProjectionMatrix(_pm);
    return frustum.intersectsSphere(pondSphere);
  }
  function renderReflection(){
    _rp.set(POND.x,POND.L,POND.z); _cp.setFromMatrixPosition(camera.matrixWorld);
    _view.subVectors(_rp,_cp); if(_view.dot(_N)>0) return;
    _view.reflect(_N).negate().add(_rp);
    _rot.extractRotation(camera.matrixWorld);
    _look.set(0,0,-1).applyMatrix4(_rot).add(_cp);
    _tgt.subVectors(_rp,_look).reflect(_N).negate().add(_rp);
    mirrorCam.position.copy(_view); mirrorCam.up.set(0,1,0).applyMatrix4(_rot).reflect(_N); mirrorCam.lookAt(_tgt);
    mirrorCam.near=camera.near; mirrorCam.far=camera.far; mirrorCam.updateMatrixWorld(); mirrorCam.projectionMatrix.copy(camera.projectionMatrix);
    water.material.uniforms.uTexMat.value.set(0.5,0,0,0.5, 0,0.5,0,0.5, 0,0,0.5,0.5, 0,0,0,1).multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);
    clipPlane.constant=-(POND.L-0.02);
    sky.position.copy(mirrorCam.position);
    renderer.clippingPlanes=[clipPlane]; renderer.shadowMap.autoUpdate=false;
    renderer.setRenderTarget(post.reflRT); renderer.render(scene,mirrorCam);
    renderer.clippingPlanes=[]; renderer.shadowMap.autoUpdate=true;
    sky.position.copy(camera.position);
  }

  /* ---------- kamera & input ---------- */
  function resetCamera(){
    const H0=(x,z)=>world?H(x,z):Hbase(x,z);
    camera.position.set(-2, H0(-2,19)+1.8, 19);
    controls.target.set(-3, H0(-3,-8)+2.2, -8); controls.update();
  }
  function clampCamera(){ const gy=Math.max(H(camera.position.x,camera.position.z),POND.L)+1.2; if(camera.position.y<gy) camera.position.y=gy; }
  const keys={};
  const typing=()=>{ const a=document.activeElement; return a && (a.tagName==='INPUT'||a.tagName==='TEXTAREA'||a.tagName==='SELECT'||a.isContentEditable); };
  const onKey=(e,v)=>{ if(v && typing()) return; keys[e.code]=v; };
  addEventListener('keydown',e=>onKey(e,true)); addEventListener('keyup',e=>onKey(e,false)); addEventListener('blur',()=>{ for(const k in keys) keys[k]=false; });

  /* ---------- loop ---------- */
  let compare=false, running=true, fpsT=0, fpsN=0, fps=0, calls=0;
  const clock=new THREE.Clock(), tmpV=new THREE.Vector3(), camDir=new THREE.Vector3(), mv=new THREE.Vector3();
  function frame(){
    if(!running) return;
    requestAnimationFrame(frame);
    const dt=Math.min(clock.getDelta(),0.1); U.time.value+=dt;
    camera.getWorldDirection(camDir); camDir.y=0; camDir.normalize();
    const side=tmpV.crossVectors(camDir,UP), sp=(keys.ShiftLeft||keys.ShiftRight?2.4:1)*P.camera.speed*dt; mv.set(0,0,0);
    if(keys.KeyW) mv.add(camDir); if(keys.KeyS) mv.sub(camDir); if(keys.KeyD) mv.add(side); if(keys.KeyA) mv.sub(side);
    if(keys.KeyE) mv.y+=1; if(keys.KeyQ) mv.y-=1;
    if(mv.lengthSq()){ mv.normalize().multiplyScalar(sp); camera.position.add(mv); controls.target.add(mv); }
    controls.update(); if(world) clampCamera(); camera.updateMatrixWorld();
    sky.position.copy(camera.position);
    U.sunView.value.copy(sunDir).transformDirection(camera.matrixWorldInverse);

    const F=P.fx, on=k=>!compare&&F[k];
    if(compare){ U.moss.value=0; U.transl.value=0; } else { U.moss.value=P.moss.on?1:0; U.transl.value=F.transl; }
    const sp3=tmpV.copy(camera.position).addScaledVector(sunDir,400).project(camera);
    camera.getWorldDirection(camDir);
    const c=post.comp.uniforms;
    c.uSunUV.value.set(sp3.x*.5+.5, sp3.y*.5+.5);
    c.uSunVis.value=sp3.z<1?smoothstep(0.0,0.6,camDir.dot(sunDir)):0;
    c.uAOOn.value=on('ao')?1:0; c.uGodOn.value=on('god')?1:0;
    post.final.uniforms.uGrade.value=(!compare&&P.tone.grade)?1:0;

    renderer.setRenderTarget(post.sceneRT); renderer.render(scene,camera); calls=renderer.info.render.calls;
    post.fsq(post.copy, post.mainRT);
    if(waterVisible()){
      const wu=water.material.uniforms, refl=!compare&&P.water.reflect; wu.uCam.value.copy(camera.position); wu.uReflOn.value=refl?1:0;
      if(refl) renderReflection();
      renderer.setRenderTarget(post.mainRT); renderer.autoClear=false; renderer.render(waterScene,camera); renderer.autoClear=true;
    }
    if(on('ao')) post.fsq(post.ao, post.aoRT);
    post.fsq(post.comp, post.hdrRT);
    if(on('bloom')) post.bloom.render(renderer,null,post.hdrRT,dt,false);
    post.fsq(post.final, null);
    fpsN++; fpsT+=dt; if(fpsT>0.5){ fps=Math.round(fpsN/fpsT); fpsN=0; fpsT=0; }
  }

  /* ---------- API ---------- */
  const setTexture=async(slot,url)=>{ await KIT.setTexture(slot,url); KIT.applyTextures.cur[slot]=url||''; P.textures[slot]=url||''; };
  setupPost();
  applyLive();
  status('Membangun hutan…');
  await new Promise(r=>setTimeout(r,30));
  build(); resetCamera();
  resize();
  new ResizeObserver(()=>resize()).observe(container);
  await KIT.applyTextures(P.textures);
  frame();

  let rebuildTimer=0;
  const api={
    params:P, defaults:DEFAULTS,
    get stats(){ return Object.assign({fps, calls}, stats); },
    set(path, value, rebuild){
      const ks=path.split('.'); let o=P; for(let i=0;i<ks.length-1;i++) o=o[ks[i]]; o[ks[ks.length-1]]=value;
      if(path==='render.pixelRatio') resize();
      applyLive();
      if(rebuild) api.rebuild();
    },
    setAll(params){
      const next=deepMerge(clone(DEFAULTS), params||{});
      for(const k of Object.keys(P)) delete P[k]; Object.assign(P,next);
      applyLive(); resize(); api.rebuild(0);
      KIT.applyTextures(P.textures);
    },
    rebuild(delay=320){
      clearTimeout(rebuildTimer);
      if(opts.onBuilding) opts.onBuilding(true);
      rebuildTimer=setTimeout(()=>{ try{ build(); } finally { if(opts.onBuilding) opts.onBuilding(false, stats); } }, delay);
    },
    setTexture, resetCamera,
    compare(v){ compare=!!v; },
    get comparing(){ return compare; },
    camera, controls, renderer,
    heightAt:(x,z)=>H(x,z), shrubSpots, texDefault:slot=>TEX.def[slot]
  };
  return api;
}

window.ForestEngine={ create, DEFAULTS:clone(DEFAULTS) };
})();
