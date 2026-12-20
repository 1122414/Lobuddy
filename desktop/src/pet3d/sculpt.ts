import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export type Point = [number, number, number];
export type Paint = string | T.Material;
export const sides = [-1, 1] as const;
export const ink = '#242133', ivory = '#fff8f1', skin = '#ffdbbe', garnet = '#aa2236';

export function joint(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const node = new T.Group();
  parent.add(node);
  node.position.set(x,y,z);
  return node;
}

// All parts belong to one renderer. Shared shapes/materials are collected
// from the scene at unmount, including the invisible keyboard and its maps.
export function sculptor() {
  const paints = new Map<string,T.MeshStandardMaterial>();
  const small = new T.SphereGeometry(1,16,12);
  const large = new T.SphereGeometry(1,40,32);
  function paint(value: Paint) {
    if (typeof value !== 'string') return value;
    let material = paints.get(value);
    if (!material) {
      material = new T.MeshStandardMaterial({color:value,roughness:0.77});
      paints.set(value,material);
    }
    return material;
  }
  function mesh(node: T.Object3D, material: Paint, geometry: T.BufferGeometry, x=0, y=0, z=0) {
    const piece = new T.Mesh(geometry,paint(material));
    node.add(piece);
    piece.position.set(x,y,z);
    return piece;
  }
  function egg(node:T.Object3D, color:Paint, x:number,y:number,z:number, w:number,h:number,d:number, tilt=0) {
    const m = mesh(node,color,Math.max(w,h,d)>21 ? large : small,x,y,z);
    m.scale.set(w,h,d);
    m.rotation.z=tilt;
    return m;
  }
  function box(node:T.Object3D, color:Paint, x:number,y:number,z:number, w:number,h:number,d:number,r=1) {
    return mesh(node,color,new RoundedBoxGeometry(w,h,d,2,r),x,y,z);
  }
  function cord(node:T.Object3D, color:Paint, points:Point[], radius:number, closed=false) {
    const path = new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)),closed);
    return mesh(node,color,new T.TubeGeometry(path,points.length*4,radius,7,closed));
  }
  function badge(node:T.Object3D, color:Paint, points:[number,number][], z:number, thickness=1, bevel=.45) {
    const outline = new T.Shape(points.map(p=>new T.Vector2(...p)));
    return mesh(node,color,new T.ExtrudeGeometry(outline,{
      depth:thickness, bevelSegments:2, bevelThickness:bevel, bevelSize:bevel,
    }),0,0,z);
  }
  // Cross-sections follow the silhouette in the supplied 192 x 208 cell.
  // The last two coordinates are the horizontal and depth radii of each ring.
  function lock(node:T.Object3D, color:Paint, knots:[number,number,number,number,number][]) {
    const center = new T.CatmullRomCurve3(knots.map(([x,y,z])=>new T.Vector3(x,y,z)),false,'catmullrom');
    const width = new T.CatmullRomCurve3(knots.map(([,,,w,d])=>new T.Vector3(w,d,0)),false,'catmullrom');
    const positions:number[] = [], indices:number[] = [];
    const n = knots.length*4, sides=16;
    for (let i=0;i<=n;i++) {
      const p=center.getPoint(i/n), r=width.getPoint(i/n);
      for (let k=0;k<sides;k++) {
        const angle=k*Math.PI*2/sides;
        positions.push(p.x+Math.cos(angle)*Math.max(.06,r.x),p.y,p.z+Math.sin(angle)*Math.max(.06,r.y));
        if (i===n) continue;
        const a=i*sides+k, b=i*sides+(k+1)%sides;
        indices.push(a,b,a+sides,b,b+sides,a+sides);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return mesh(node,color,geo);
  }
  return {paint,mesh,egg,box,cord,badge,lock};
}
export type Sculptor = ReturnType<typeof sculptor>;

// Sample only the palette of the user's *bundled* atlas. There is no
// arbitrary path, user upload decoder or remote resource in the model.
export async function atlasColors(classic: boolean) {
  const original = new Image();
  original.src = classic ? '/pets/skadi.webp' : '/pets/skadi-v2.webp';
  await original.decode();
  const tile = document.createElement('canvas');
  tile.width=192;
  tile.height=208;
  const c=tile.getContext('2d',{willReadFrequently:true})!;
  c.drawImage(original,0,0,192,208,0,0,192,208);
  const pigment=(x:number,y:number) => {
    const [r,g,b]=c.getImageData(x,y,1,1).data;
    return '#'+new T.Color().setRGB(r/255,g/255,b/255,T.SRGBColorSpace).getHexString();
  };
  return { hat:pigment(85,34), hair:pigment(64,69), iris:pigment(69,101), coat:pigment(57,173) };
}
export type Palette = Awaited<ReturnType<typeof atlasColors>>;

// Flatten the painted pieces of each rigid joint once. Moving joints, the
// facial map and the keyboard keep their own transforms and lifetimes.
export function batchPaintedParts(actor:T.Group) {
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.77});
  actor.traverse(joint=>{
    if (!(joint instanceof T.Group)) return;
    const fixed=joint.children.filter((node):node is T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>=>
      node instanceof T.Mesh && node.material instanceof T.MeshStandardMaterial &&
      !node.material.map && !node.material.transparent && !node.children.length);
    if (fixed.length<2) return;
    const parts=fixed.map(piece=>{
      piece.updateMatrix();
      const part=piece.geometry.clone().applyMatrix4(piece.matrix);
      part.deleteAttribute('uv');
      const count=part.attributes.position.count;
      if (!part.index) part.setIndex(Array.from({length:count},(_,i)=>i));
      const colors=new Float32Array(count*3);
      for (let i=0;i<count;i++) piece.material.color.toArray(colors,i*3);
      part.setAttribute('color',new T.BufferAttribute(colors,3));
      return part;
    });
    const geometry=mergeGeometries(parts);
    joint.remove(...fixed);
    joint.add(new T.Mesh(geometry,material));
  });
}
