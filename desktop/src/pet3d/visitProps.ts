import * as T from 'three';
import { makeCoffee } from './coffee';
import { joint, sculptor } from './sculpt';
import type { VisitGesture } from '../../../shared/desktop-visit';

function paper(parent:T.Object3D) {
  const plane=joint(parent);
  // Separate outer wings and dark inner folds keep the silhouette legible as
  // the glider banks. Both directions use the same mesh, rotated in space.
  for (const sign of [-1,1]) {
    for (const outer of [true,false]) {
      const g=new T.BufferGeometry();
      const points=[27,2,0,-17,0,sign*3,...(outer ? [-23,7,sign*18] : [-12,-9,0])];
      g.setAttribute('position',new T.Float32BufferAttribute(points,3));
      g.computeVertexNormals();
      const paint=new T.MeshStandardMaterial({color:outer?(sign>0?'#fffbe9':'#badbf7'):'#579bc4',side:T.DoubleSide});
      plane.add(new T.Mesh(g,paint));
    }
  }
  return plane;
}

export function makeVisitProps(scene:T.Scene) {
  const group=joint(scene);
  const plane=paper(group),cup=joint(group);
  const tray=joint(cup,-79.4,4,-1.4);
  const steam=makeCoffee(tray,sculptor(false));
  const trail=Array.from({length:6},(_,i)=>{
    const dot=new T.Mesh(new T.SphereGeometry(1.9-i*.21,6,4),new T.MeshBasicMaterial({color:'#ffe8a9'}));
    group.add(dot);
    return dot;
  });
  function move(kind:VisitGesture['kind'],a:number,b:number,u:number,reduced:boolean) {
    const flight=kind==='paper_plane';
    plane.visible=flight;
    cup.visible=!flight;
    const d=Math.sign(b-a), start=a+d*38, end=b-d*38;
    const path=(node:T.Object3D,p:number)=>{
      const arc=4*p*(1-p);
      node.position.set(T.MathUtils.lerp(start,end,p),flight ? 72+(d>0?113:78)*arc : 38+(d>0?39:8)*arc,126+32*arc+d*6);
    };
    const p=reduced?1:Math.min(1,u*(flight?1.13:1.6));
    const target=flight?plane:cup;
    path(target,p);
    target.scale.setScalar(reduced?1.6:1.63*Math.min(1,u*9,(1-u)*8));
    if (flight) {
      const angle=Math.atan2(4*(d>0?113:78)*(1-2*p),Math.abs(end-start));
      plane.rotation.set(.56+.16*Math.sin(p*Math.PI*2),d<0?Math.PI:0,d*angle,'ZXY');
    } else {
      cup.rotation.set(.36,.16*d,reduced?0:Math.sin(p*2*Math.PI)*.08*d);
      steam(4,u*2,reduced);
    }
    trail.forEach((dot,i)=>{
      const prior=p-(i+1)*.027;
      dot.visible=flight && !reduced && prior>0 && p<1;
      if (dot.visible) path(dot,prior);
    });
  }
  return {group,move};
}
