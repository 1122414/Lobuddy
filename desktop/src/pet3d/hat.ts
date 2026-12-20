import * as T from 'three';
import { cloth, enamel, leather, metal } from './finishes';
import { joint, sides, type Palette, type Point, type Sculptor } from './sculpt';
import { grid, sweep, tau, type Section } from './surfaces';

const brimRadius=56.5, depthRadius=58;
const bronze=metal('#ffce9d'), piping=leather('#21313a');
const toPoint=(p:T.Vector3):Point=>[p.x,p.y,p.z];

// A single tilted pattern for the crown, folded band, stitch lines and
// eyelets. Displace along the seam normal rather than the viewing axis.
function cap(t:number,latitude:number,bias=0) {
  const h=Math.sin(latitude), r=Math.cos(latitude);
  const x=brimRadius*Math.sin(t)*r;
  const z=depthRadius*Math.cos(t)*r;
  return new T.Vector3(x-1,30+45*h-.388*x*(1-.58*h)-z*.012,z-2)
    .addScaledVector(new T.Vector3(Math.sin(t)*r,h,Math.cos(t)*r),bias);
}

// Hair is combed into the same sloping seam as the cap. Only the roots
// near the band are compressed. Free tips keep their sculpted volume.
export function tuckRoots(geo:T.BufferGeometry) {
  const p=geo.attributes.position;
  let changed=false;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i)+1,y=p.getY(i),z=p.getZ(i)+2;
    const level=y-30+.388*x+.012*z;
    if(level < -23) continue;
    const r=Math.hypot(x/brimRadius,z/depthRadius);
    const max=.71-Math.max(level,0)*.002;
    if(r<=max) continue;
    const t=T.MathUtils.smoothstep(level,-23,-.5);
    // Preserve radial ordering. Projecting every strand onto the same
    // shell creates coincident triangles that sparkle under the cap.
    const compressed=max+.315*(1-Math.exp(-(r-max)*1.95));
    const f=1+(compressed/r-1)*t;
    p.setXYZ(i,x*f-1,y,z*f-2);
    changed=true;
  }
  if(changed) geo.computeVertexNormals();
  return geo;
}

function crownStar(head:T.Group,{mesh,cord}:Sculptor) {
  // The points hug the crown. The ridges converge above the centre,
  // giving each arm two different planes to catch the light.
  const outline:Point[]=[[-2,0,-5],[6,0,10],[23,0,19],[11,0,24],[18,0,34],
    [0,0,31],[-17,0,44.8],[-11,0,26],[-26,0,21],[-9,0,11]];
  const place=(x:number,z:number,raise:number)=>{
    const dx=(x+1)/brimRadius, dz=(z+2)/depthRadius;
    const p=cap(Math.atan2(dx,dz),Math.acos(Math.hypot(dx,dz)));
    return new T.Vector3(x,p.y+raise,z);
  };
  const rim=outline.map(([x,,z])=>place(x,z,2.15));
  const peak=place(-1,18,6);
  const facets:T.Vector3[]=[];
  rim.forEach((p,i)=>{
    const q=rim[(i+1)%rim.length];
    const a=place(p.x,p.z,-1.1),b=place(q.x,q.z,-1.1);
    facets.push(peak,p,q,a,p,q,a,q,b);
  });
  const geo=new T.BufferGeometry().setFromPoints(facets);
  geo.computeVertexNormals();
  geo.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(facets.length*2),2));
  mesh(head,enamel('#fff3f9'),geo);
  for(let i=0;i<rim.length;i++) {
    const p=rim[i],q=rim[(i+1)%rim.length];
    cord(head,'#fffafa',[toPoint(p),toPoint(q)],.24);
    if(i%2===0) cord(head,'#fff8f7',[toPoint(p),toPoint(peak)],.18);
  }
}

function brim(head:T.Group,{mesh,cord}:Sculptor,color:string) {
  const shell={color,surface:'brocade'} as const;
  const ring=(latitude:number,bias:number,count=68)=>Array.from({length:count},
    (_,i)=>toPoint(cap(i*tau/count,latitude,bias)));
  mesh(head,shell,grid(88,25,(u,v)=>cap((u-.5)*tau,(1-v)*1.5705),true));
  mesh(head,piping,grid(80,3,(u,v)=>cap((u-.5)*tau,-.025+.09*v,-8*v+.3),true));
  mesh(head,cloth(color),grid(80,5,(u,v)=>cap((u-.5)*tau,.129-v*.147,.25+.58*Math.sin(v*Math.PI)),true));
  cord(head,piping,ring(-.03,0),1.12,true);
  cord(head,'#76c3be',ring(.005,.68),.47,true);
  cord(head,'#2e3242',ring(.098,.67),.29,true);
  cord(head,'#20525f',ring(.127,.12),.32,true);
  for(const d of sides) {
    const panel=Array.from({length:23},(_,i)=>toPoint(cap(d*1.56,.14+1.39*i/22,.03)));
    cord(head,'#286678',panel,.25);
  }
  // Use very small tubular segments rather than a separate object or
  // transparency layer per stitch.
  for(const [row,offset,count] of [[.044,.99,93],[.151,.25,78]] as const) {
    const step=tau/count;
    for(let i=0;i<count;i++){
      const a=cap(i*step,row,offset),b=cap((i+.64)*step,row,offset);
      mesh(head,row<.1?'#ecd8bb':'#195867',new T.TubeGeometry(new T.LineCurve3(a,b),1,.192,5));
    }
  }
}

function lacing(head:T.Group,{mesh,cord}:Sculptor,rear=false) {
  // Both gussets follow the same brim, including its slope. The back
  // catches a different light, so project in hat space before batching.
  const angle=(t:number)=>rear?Math.PI-t:t;
  const place=(t:number,h:number,bias:number)=>cap(angle(t),h,bias);
  const normal=(t:number,h:number)=>{
    const p=place(t,h,0);
    const axis=place(t+.001,h,0).sub(p),up=place(t,h+.001,0).sub(p);
    return axis.cross(up).normalize().multiplyScalar(rear?-1:1);
  };
  const lace=leather('#35232f');
  const holes=[[.29,.275],[.264,.039],[.597,.276],[.494,.038],[.862,.257],[.777,.039],[1.095,.028]];
  const knots=holes.map(([t,h],i)=>{
    const p=place(t,h,1.14);
    const direction=normal(t,h);
    const size=i===0 ? 2.54:2.03;
    const ring=mesh(head,bronze,new T.TorusGeometry(size,.46,7,20),...toPoint(p));
    const hole=mesh(head,lace,new T.CircleGeometry(size,18),...toPoint(p));
    ring.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),direction);
    hole.quaternion.copy(ring.quaternion);
    return toPoint(p.addScaledVector(direction,.36));
  });
  for(const [i,j] of [[0,2],[1,0],[0,3],[3,2],[2,5],[5,4],[4,6]]) {
    const a=holes[i],b=holes[j];
    const mid=place((a[0]+b[0])/2,(a[1]+b[1])/2,2.67);
    cord(head,lace,[knots[i],toPoint(mid),knots[j]],i===0&&j===2?.58:1.15);
  }
  for(const i of [1,3,5,6]) {
    const a=holes[i][0];
    cord(head,lace,[knots[i],toPoint(place(a-.015,-.029,1.79)),toPoint(place(a-.04,-.082,-.43)),
      toPoint(place(a-.042,-.04,-3.33))],1.08);
  }
  const gems=[[.61,.65],[.975,.51]];
  for(const [t,h] of gems) {
    const p=place(t,h,1.29);
    const axis=normal(t,h);
    const gem=mesh(head,enamel('#ffe6d8'),new T.OctahedronGeometry(1),...toPoint(p));
    const tangent=new T.Vector3(0,1,0).cross(axis).normalize();
    const basis=new T.Matrix4().makeBasis(tangent,axis.clone().cross(tangent),axis);
    gem.quaternion.setFromRotationMatrix(basis);
    gem.scale.set(6.26,8.8,3.46);
    const bezel=mesh(head,bronze,new T.OctahedronGeometry(1),...toPoint(place(t,h,.78)));
    bezel.scale.set(6.69,9.14,3.07);
    bezel.rotation.copy(gem.rotation);
  }
  const gusset=Array.from({length:21},(_,i)=>{
    const f=i/20;
    return toPoint(place(.29+f*(Math.PI/2-.29),.275+.135*Math.sin(Math.PI*f)-.097*f,.12));
  });
  cord(head,'#205563',gusset,.21);
}

function fins(head:T.Group,{mesh,cord}:Sculptor,color:string) {
  const velvet={color:'#322337',surface:'velvet'} as const;
  const horns:Section[][]=[
    [[-32,25,-9,6,8],[-47,36,-16,15,18],[-59,49,-31,14.4,16.2],[-64,65,-44,8.5,10.5],[-67,80,-55,.41,.42]],
    [[-36,13,-14,9,8],[-54,21,-28,13,18],[-67,27,-40,13,14],[-77,36,-53,8.5,10.6],[-82,47,-66,.33,.3]],
  ];
  for(const horn of horns) {
    const geo=sweep(horn,[0,0,1],28,6,.017);
    mesh(head,velvet,geo);
    const p=geo.attributes.position;
    for(const i of [12,23]) {
      const seam=Array.from({length:24},(_,j)=>toPoint(new T.Vector3().fromBufferAttribute(p,j*29+i)));
      cord(head,leather('#47334a'),seam,.42);
      cord(head,'#221627',seam.map(([x,y,z])=>[x+.36,y-.04,z-.12]),.22);
    }
  }
  const tail=joint(head,...toPoint(cap(1.29,.269,-1)));
  const fins:Section[][]=[
    [[-5,0,0,4,6],[4,2,0,6,7],[13,10,-.4,9.6,8.2],[26,16,-2,6.2,5.3],[32.8,22,-6,.1,.1]],
    [[-4,-1,0,4,5],[5,-3,1,5,6],[14,-10,.2,8,6],[24,-16,-2,4.7,4.8],[32,-18,-7,.11,.12]],
  ];
  for(const fin of fins) {
    const geo=sweep(fin,[0,0,1],24,6,.065);
    mesh(tail,{color,surface:'satin'},geo);
    const seam=Array.from({length:23},(_,j)=>toPoint(
      new T.Vector3().fromBufferAttribute(geo.attributes.position,(j+1)*25+12)));
    cord(tail,'#2b717a',seam,.32);
    cord(tail,'#96dddb',seam.map(([x,y,z])=>[x,y+.34,z]),.17);
  }
  return tail;
}

export function makeHat(head:T.Group,tools:Sculptor,{hat}:Palette) {
  const color='#'+new T.Color(hat).lerp(new T.Color('#258096'),.72).getHexString();
  const tail=fins(head,tools,color);
  brim(head,tools,color);
  lacing(head,tools);
  lacing(head,tools,true);
  crownStar(head,tools);
  return tail;
}
