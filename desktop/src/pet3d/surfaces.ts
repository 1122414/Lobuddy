import * as T from 'three';

type Surface = (u:number, v:number) => T.Vector3;
export type Section = [x:number, y:number, z:number, width:number, depth:number];
export type Ring = [height:number, width:number, depth:number, offsetZ?:number, offsetX?:number];
export const tau = Math.PI*2;

// u travels across the surface, v from crown to hem. Keep both copies of
// the seam for texturing, with one shared shading normal at each end.
export function grid(cols:number, rows:number, point:Surface, wrap=false, flip=false) {
  const positions:number[] = [], uv:number[] = [], indices:number[] = [];
  for (let j=0;j<=rows;j++) {
    for(let i=0;i<=cols;i++) {
      const u=i/cols, v=j/rows;
      const p=point(u,v);
      positions.push(p.x,p.y,p.z);
      uv.push(u,v);
      if (i===cols || j===rows) continue;
      const a=j*(cols+1)+i,b=a+1,c=a+cols+1,d=c+1;
      if (flip) indices.push(a,b,c,b,d,c);
      else indices.push(a,c,b,b,c,d);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  if(wrap) joinNormals(geo,cols);
  return geo;
}

function joinNormals(geo:T.BufferGeometry,cols:number) {
  const normals=geo.attributes.normal;
  const left=new T.Vector3(),right=new T.Vector3();
  for(let a=0;a<normals.count;a+=cols+1) {
    const b=a+cols;
    left.fromBufferAttribute(normals,a).add(right.fromBufferAttribute(normals,b)).normalize();
    normals.setXYZ(a,left.x,left.y,left.z);
    normals.setXYZ(b,left.x,left.y,left.z);
  }
}

export const signedPower=(n:number,p:number)=>Math.sign(n)*Math.pow(Math.abs(n),p);

// The silver fringe opens higher on the forehead than the classic cut.
// The eye centres are shared by the corneal relief and the face painter.
export const tideEyes={x:18.6,y:13.77};
export const faceTop=(classic:boolean)=>classic ? 10 : 18;

// Use the same profile for the skin and the moving lid. Moving the bottom
// pole forward keeps the neck inside the chin as the head tips up.
function cheekRing(y:number,ring:number,classic:boolean) {
  const jaw=T.MathUtils.smoothstep(-y,19,38);
  const taper=classic ? 1-.25*T.MathUtils.smoothstep(y,-12,10) :
    1-.24*T.MathUtils.smoothstep(y,-4,28);
  // Keep the silver cheeks full below the eyes. Tighten only the last
  // rings so the small chin blends into the jaw without a sharp point.
  const width=classic ? 53*Math.pow(ring,.58+.58*jaw)*(1-.16*jaw) :
    (47-1.5*T.MathUtils.smoothstep(-y,5,22))*Math.pow(ring,.96+.12*T.MathUtils.smoothstep(-y,35,44));
  const chin=T.MathUtils.smoothstep(-y,29,43);
  const advance=18*chin;
  const depth=(42-advance)*Math.pow(ring,.32+.36*chin);
  return {y,ring,taper,advance,depth,width:width*taper};
}

function faceDepth({y,ring,taper,advance,depth}:ReturnType<typeof cheekRing>,x:number,front:number,classic:boolean) {
  const nose=Math.exp(-x*x*.091-(y+(classic?25:22.5))**2/6);
  const radius=classic ? ((Math.abs(x)-21.1)/15.9)**2+((y+17.7)/10.42)**2 :
    ((Math.abs(x)-tideEyes.x)/15.6)**2+((y+tideEyes.y)/12.3)**2;
  const lens=Math.max(0,1-radius)**2;
  const tip=ring*Math.max(0,front)*Math.exp(-x*x/118-(y+38)**2/12);
  const relief=classic ? nose*1.91+lens*2.17+tip*1.42 : nose*.56+lens*1.7+tip*.57;
  return 1+advance+depth*signedPower(front,classic?1.25:.84)*taper+(front>0 ? relief : 0);
}

const tidePower=.79;

export function cheeks(detail:boolean, classic=true) {
  const geo=grid(detail?112:72,detail?68:44,(u,v)=>{
    const a=(u-.5)*tau,b=Math.PI*(.5-v);
    const base=3+46*signedPower(Math.sin(b),.81);
    // Shorten the jaw below the lids, leaving their inverse projection intact.
    const y=classic ? base : base+.48*T.MathUtils.smoothstep(-base,22,43);
    const profile=cheekRing(y,Math.max(.00001,Math.cos(b)),classic);
    const x=profile.width*signedPower(Math.sin(a),classic?.88:tidePower);
    return new T.Vector3(x,y,faceDepth(profile,x,Math.cos(a),classic));
  },true);
  const {position,uv}=geo.attributes;
  const height=44+faceTop(classic);
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i), y=position.getY(i);
    uv.setXY(i,x/108+.5,position.getZ(i)>0 ? (y+44)/height : .99);
  }
  return geo;
}

// Mirror one raised lash across the face. The cubic is also the clipping
// path for the iris, so it cannot slide past the lash during a blink.
export function tideLid(detail:boolean) {
  const cols=detail?34:18;
  const geometry=grid(cols,4,()=>new T.Vector3(),false,true);
  const {position}=geometry.attributes;
  const curve=new T.CubicBezierCurve(new T.Vector2(-11.15,0),new T.Vector2(-8.94,0),
    new T.Vector2(8.2,0),new T.Vector2(15.2,0));
  const point=new T.Vector2();
  let previous=-1,joy=-1;
  function move(open:number,smile:number) {
    if(previous===open && joy===smile) return;
    previous=open;
    joy=smile;
    const top=(1-open)*(6.9-9.6*smile)-9.36*open;
    curve.v0.y=curve.v3.y=3.8-8.18*open;
    curve.v1.y=top-1.3*open;
    curve.v2.y=top+.67*open;
    for(let i=0;i<=cols;i++) {
      const t=i/cols,k=Math.sin(t*Math.PI);
      curve.getPoint(t,point);
      const x=tideEyes.x+point.x;
      for(let j=0;j<=4;j++) {
        const v=j/4;
        const y=-tideEyes.y-point.y+(.03+2.01*k)*v;
        // Invert the face projection at this point on the front hemisphere.
        const profile=cheekRing(y,Math.sqrt(1-Math.abs((3-y)/46)**(2/.81)),false);
        const front=Math.sqrt(1-(x/profile.width)**(2/tidePower));
        const z=faceDepth(profile,x,front,false);
        position.setXYZ(j*(cols+1)+i,x,y,z+k*(Math.sin(Math.PI*v)*.81+.13)-.04);
      }
    }
    position.needsUpdate=true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  }
  move(1,0);
  return {geometry,curve,move};
}

export function loft(rings:Ring[],power=1,sides=32) {
  return grid(sides,rings.length-1,(u,v)=>{
    const [y,w,d,z=0,x=0]=rings[Math.round(v*(rings.length-1))];
    const t=(u-.5)*tau;
    return new T.Vector3(x+w*signedPower(Math.sin(t),power),y,z+d*signedPower(Math.cos(t),power));
  },true);
}

export function comb(geo:T.BufferGeometry,cols:number) {
  // Fitting the roots recomputes normals independently at u=0 and u=1.
  // Join the two sides again before lighting this closed lock.
  joinNormals(geo,cols);
  const pos=geo.attributes.position;
  const across=cols+1;
  const last=pos.count-across;
  const flow=new T.Int8BufferAttribute(new Int8Array(3*pos.count),3,true);
  const a=new T.Vector3(),b=new T.Vector3();
  for(let i=0;i<pos.count;i++) {
    a.fromBufferAttribute(pos,i<across?i:i-across);
    b.fromBufferAttribute(pos,i>=last?i:i+across);
    b.sub(a).normalize();
    flow.setXYZ(i,b.x,b.y,b.z);
  }
  geo.setAttribute('filament',flow);
  return geo;
}

// Parallel transport lets a curl turn through horizontal and even point
// upwards without folding into a stack of horizontal slices.
export function sweep(sections:Section[],front:[number,number,number]=[0,0,1],sides=14,steps=4,flutes=0) {
  const path=new T.CatmullRomCurve3(sections.map(([x,y,z])=>new T.Vector3(x,y,z)));
  const scale=new T.CatmullRomCurve3(sections.map(([,,,w,d])=>new T.Vector3(w,d,0)),false,'catmullrom');
  const outside=new T.Vector3(...front).normalize();
  let tangent=path.getTangent(0);
  const width=outside.clone().cross(tangent);
  if(width.lengthSq()<.001) width.set(0,1,0).cross(tangent);
  width.normalize();
  const depth=new T.Vector3(),turn=new T.Quaternion();
  let center=new T.Vector3(),size=new T.Vector3();
  return grid(sides,(sections.length-1)*steps,(u,v)=>{
    if(u===0) {
      const next=path.getTangent(v);
      width.applyQuaternion(turn.setFromUnitVectors(tangent,next));
      tangent=next;
      depth.crossVectors(tangent,width);
      center=path.getPoint(v);
      size=scale.getPoint(v);
    }
    const angle=(u-.5)*tau;
    const r=1+flutes*(Math.sin(4*angle+v)+.5*Math.cos(7*angle-2*v));
    return center.clone()
      .addScaledVector(width,Math.sin(angle)*Math.max(.018,size.x)*r)
      .addScaledVector(depth,Math.cos(angle)*Math.max(.018,size.y)*r);
  },true);
}

export type RectSection = [height:number,width:number,depth:number,radius:number];

// A series of rounded rectangular sections. Extra rings turn the top
// into a dish or a bevel without scaling the radius with the width.
export function roundedProfile(rings:RectSection[],steps=5) {
  const corners=4*(steps+1);
  return grid(corners,rings.length-1,(u,v)=>{
    const [y,w,d,r]=rings[Math.round(v*(rings.length-1))];
    const i=Math.round(corners*u)%corners, side=Math.floor(i/(steps+1));
    const a=(side+(i%(steps+1))/steps)*Math.PI/2;
    return new T.Vector3(
      (side<2?1:-1)*(w/2-r)+Math.sin(a)*r,
      y,
      (side===0||side===3?1:-1)*(d/2-r)+Math.cos(a)*r,
    );
  },true);
}

type Edge = [height:number,width:number,depth:number];
export type Flounce = {
  neck:Edge; hem:Edge; pleats:number; amplitude:number; phase:number;
  bias?:number; curve?:number;
};

// Use the same point on the flared cloth for the lining and rolled edge.
// The warp turns slightly through each gather to keep the pleats soft.
export function drape({neck,hem,pleats,amplitude,phase,bias=0,curve=0}:Flounce) {
  return (u:number,v:number)=>{
    const a=tau*(u-.5);
    const ripple=pleats*a+phase+.64*v+.37*Math.sin(3*a+phase);
    const sin=Math.sin(a),cos=Math.cos(a);
    const wave=Math.sin(ripple)+.21*Math.sin(2*ripple+.7);
    const fold=amplitude*(.054+.97*v**1.57)*wave+curve*Math.sin(Math.PI*v);
    const drop=v*(bias*sin+.6*amplitude*Math.cos(ripple)+.23*amplitude*Math.sin(3*a));
    return new T.Vector3(
      (T.MathUtils.lerp(neck[1],hem[1],v)+fold)*sin,
      T.MathUtils.lerp(neck[0],hem[0],v)+drop,
      (T.MathUtils.lerp(neck[2],hem[2],v)+fold)*cos,
    );
  };
}
