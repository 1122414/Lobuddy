import * as T from 'three';
import { leather, metal } from './finishes';
import { lightCode, type LightState } from './keycaps';
import { batchPaintedParts, joint, sides, type Sculptor } from './sculpt';
import { grid, roundedProfile, tau } from './surfaces';

function machining(state:LightState,part:'tray'|'mat'|'case') {
  return new T.ShaderMaterial({
    uniforms:state,
    defines:{TRAY:Number(part==='tray'),MAT:Number(part==='mat')},
    vertexShader:`
      varying vec3 p,n;
      void main() {
        p=position;
        n=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:lightCode+`
      varying vec3 p,n;
      float distanceToEdge(vec2 point,vec2 dims,float radius) {
        vec2 q=abs(point)-dims+radius;
        return min(max(q.x,q.y),0.)+length(max(q,vec2(0.)))-radius;
      }
      float grain(vec2 v){
        vec3 p3=fract(v.xyx*.1031);
        p3+=dot(p3,p3.yzx+33.33);
        return fract((p3.x+p3.y)*p3.z);
      }
      void main() {
        vec3 N=normalize(n);
        float shine=max(0.,dot(N,normalize(vec3(-.33,.81,.79))));
        float strip=pow(max(N.z,0.),11.);
        float noise=grain(floor(p.xz*vec2(1.,4.)))-.5;
        vec3 c;
        #if TRAY
          c=vec3(.02,.026,.052)*(.5+shine*.74)+.036*strip;
          c+=.022*pow(max(N.y,0.),3.);
        #elif MAT
          vec2 uv=p.xz;
          float edge=distanceToEdge(uv,vec2(92.4,25.94),5.3);
          float aa=clamp(fwidth(edge)*.57,.079,.45);
          vec2 v=max(abs(uv)-vec2(87.1,20.64),vec2(0.));
          float arc=length(v)>.001 ? atan(v.y,v.x)*5.3:0.;
          float path=min(abs(uv.y),20.64)+arc+max(0.,87.1-abs(uv.x));
          float cut=abs(fract(path/1.92)-.5);
          float stitch=(1.-smoothstep(.31,.46,cut))*(1.-smoothstep(.064,.15+aa,abs(edge)));
          c=vec3(.008,.026,.033)*(.83+shine*.39+noise*.43);
          c+=vec3(.032,.056,.069)*strip*.31;
          c+=.024*(1.-smoothstep(.1,.36,abs(edge+1.1)));
          c=mix(c,tier>3.5?vec3(.98,.59,.24):vec3(.73,.726,.596),stitch);
        #else
          // Diamond-cut shoulder and central switch plate with a separate
          // light guide inset. Keep the metal visible at every tier.
          vec2 uv=p.xz;
          float ring=distanceToEdge(uv,vec2(68.97,22.79),2.75);
          float lip=distanceToEdge(uv,vec2(75.5,25.95),3.29);
          bool gold=tier>3.5;
          vec3 railColor=rail(p.x);
          float aa=clamp(fwidth(ring)*.52,.065,.38);
          float grainFade=1.-smoothstep(.31,.88,fwidth(uv.y));
          float brushing=noise*.11+sin(uv.y*9.)*.048*grainFade;
          float streak=.5+.5*sin(.118*p.x+.7*sin(.69*p.y)+1.3*p.y);
          float ledge=step(-.41,p.y);
          float highlight=strip*(.21+.57*streak)+.22*pow(shine,28.);
          vec3 tint=gold?vec3(.99,.651,.348):vec3(.64,.634,.681);
          c=tint*(.081+.062*ledge+highlight+.19*brushing);
          c+=tint*(.33*streak+.54)*(1.-smoothstep(.0,.33,abs(lip+1.1)))*ledge;
          c+=tint*.41*(1.-smoothstep(.04,.24,abs(p.y+2.86)));
          vec3 plate=vec3(.011,.013,.023);
          if(tier>1.5) plate+=railColor*(gold?.093:.25);
          c=mix(plate,c,smoothstep(-.89,-.61,ring));
          float glowBand=1.-smoothstep(.37,.64+aa,abs(ring));
          if(tier>1.5) {
            c+=railColor*(.32+glow*.39)*exp(-abs(ring)*.93);
            c=mix(c,railColor*1.5+.16+glow*.4,glowBand);
          } else {
            c=mix(c,vec3(.031,.037,.052),glowBand);
          }
          c+=vec3(.61,.59,.605)*(1.-smoothstep(.04,.21+aa,abs(ring-.85)));
        #endif
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }
    `,
  });
}

function hardware(board:T.Group,tools:Sculptor) {
  const fasteners=joint(board),dials=joint(board),stars=joint(board);
  const {mesh,box,badge}=tools;
  const gold=metal('#f8c47a'),bronze=metal('#c88a53'),black=leather('#211b2b');
  for(const d of sides) {
    for(const side of sides) {
      const x=d*72.13,z=side*22.51;
      mesh(fasteners,black,new T.CylinderGeometry(1.64,1.76,.49,16),x,.63,z);
      mesh(fasteners,bronze,new T.CylinderGeometry(1.18,1.35,.41,16),x,.95,z);
      mesh(fasteners,gold,new T.TorusGeometry(1.21,.16,6,16),x,1.09,z).rotation.x=-Math.PI*.5;
      for(const turn of [-1,1]) box(fasteners,black,x,1.17,z,1.67,.11,.263,.054).rotation.y=turn*.785;
    }
    const knob=joint(dials,d*71.97,1,-22.3);
    mesh(knob,bronze,grid(60,3,(u,v)=>{
      const r=2.29+.17*Math.cos(tau*30*u);
      return new T.Vector3(r*Math.sin(u*tau),3.74*(1-v),r*Math.cos(u*tau));
    },true));
    mesh(knob,gold,new T.CylinderGeometry(2.2,2.55,.57,24),0,3.7,0);
    mesh(knob,bronze,new T.CylinderGeometry(1.85,1.86,.11,24),0,4.02,0);
    box(knob,'#472325',.63,4.14,.91,.3,.11,1.29,.042).rotation.y=.71;
    const trim=joint(stars,72.52*d,.685,0);
    trim.rotation.x=-Math.PI/2;
    for(const [y,w] of [[-13,.58],[-8,1.57],[2,.89],[12,1.43]]) {
      const pts=Array.from({length:8},(_,i):[number,number]=>[
        w*(i%2?.23:1)*Math.sin(tau*i/8),y+w*(i%2?.34:2.43)*Math.cos(tau*i/8),
      ]);
      badge(trim,gold,pts,0,.062,.02);
    }
    for(const [x,y] of [[1.4,15],[-.85,7],[1.29,-2],[-1.11,-14]])
      mesh(trim,gold,new T.CircleGeometry(.27,9),x,y,.1);
  }
  for(const group of [fasteners,dials,stars]) batchPaintedParts(group);
  return {dials,stars};
}

export function makeCasework(desk:T.Group,board:T.Group,tools:Sculptor,state:LightState) {
  const {mesh}=tools;
  mesh(desk,machining(state,'tray'),roundedProfile([
    [-5.52,.03,.03,.01],[-5.52,191,56,6.2],[-5.88,193,57.6,6.8],[-6.72,194,58.2,7],
    [-8.75,194,58.2,7],[-9.49,192.5,56.8,6.8],[-9.5,.03,.03,.01],
  ],8));
  const mat=mesh(desk,machining(state,'mat'),roundedProfile([
    [-4.02,.03,.03,.01],[-4.02,186.84,54.09,6.1],[-4.17,188,55.13,6.5],
    [-4.84,188.5,55.38,6.8],[-5.56,187.68,54.93,6.6],
  ],8));
  mesh(board,machining(state,'case'),roundedProfile([
    [.11,.03,.03,.01],[.11,135.5,43.65,1.8],[.37,136.6,44.8,2.5],[.62,139.6,47.16,2.8],
    [.62,148.77,49.68,2.85],[.32,150.44,51.34,3.21],[-.24,151,51.9,3.29],
    [-4.87,151,51.9,3.29],[-5.65,149.53,50.35,3.22],[-5.65,.03,.03,.01],
  ],8));
  const {dials,stars}=hardware(board,tools);
  return (tier:number)=>{
    mat.visible=tier>=1;
    dials.visible=tier>=2;
    stars.visible=tier>=4;
    board.position.x=tier>=2?-10.7:0;
    board.position.y=tier>=1?1.56:0;
    board.updateMatrix();
  };
}
