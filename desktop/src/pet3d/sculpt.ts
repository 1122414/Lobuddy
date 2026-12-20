import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { finish, studioPaint, type Pigment } from './finishes';

export type Point = [number, number, number];
export type Paint = string | Pigment | T.Material;
export const sides = [-1, 1] as const;
export const ink = '#242133';

export function joint(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const node = new T.Group();
  parent.add(node);
  node.position.set(x,y,z);
  return node;
}

// All parts belong to one renderer. Shared shapes/materials are collected
// from the scene at unmount, including the invisible keyboard and its maps.
export function sculptor(detail:boolean) {
  const paints = new Map<string,T.MeshStandardMaterial>();
  const small = new T.SphereGeometry(1,detail?14:8,detail?10:6);
  const large = new T.SphereGeometry(1,40,32);
  function paint(value: Paint) {
    if (value instanceof T.Material) return value;
    const {color,surface}=typeof value==='string' ? {color:value,surface:'matte'} as const : value;
    const key=color+'/'+surface;
    let material = paints.get(key);
    if (!material) {
      material = new T.MeshStandardMaterial({color,roughness:.77});
      material.userData.finish=finish[surface];
      paints.set(key,material);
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
    return mesh(node,color,new RoundedBoxGeometry(w,h,d,detail?2:1,r),x,y,z);
  }
  function cord(node:T.Object3D, color:Paint, points:Point[], radius:number, closed=false) {
    const path = new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)),closed);
    const steps=points.length*(points.length>15 ? 1 : detail?3:1.5);
    return mesh(node,color,new T.TubeGeometry(path,Math.ceil(steps),radius,detail?7:4,closed));
  }
  function badge(node:T.Object3D, color:Paint, points:[number,number][], z:number, thickness=1, bevel=.45) {
    const outline = new T.Shape(points.map(p=>new T.Vector2(...p)));
    return mesh(node,color,new T.ExtrudeGeometry(outline,{
      depth:thickness, bevelSegments:detail?2:1, bevelThickness:bevel, bevelSize:bevel,
    }),0,0,z);
  }
  return {detail,paint,mesh,egg,box,cord,badge};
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
  const material=studioPaint();
  actor.traverse(joint=>{
    if (!(joint instanceof T.Group)) return;
    const fixed=joint.children.filter((node):node is T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>=>
      node instanceof T.Mesh && !(node instanceof T.InstancedMesh) && node.material instanceof T.MeshStandardMaterial &&
      !node.material.map && !node.material.transparent && !node.children.length);
    if (!fixed.length) return;
    const parts=fixed.map(piece=>{
      piece.updateMatrix();
      const part=piece.geometry.clone().applyMatrix4(piece.matrix);
      const count=part.attributes.position.count;
      if (!part.index) part.setIndex(Array.from({length:count},(_,i)=>i));
      if (!part.attributes.filament)
        part.setAttribute('filament',new T.Int8BufferAttribute(new Int8Array(count*3),3,true));
      const kind=new Uint8Array(count).fill(piece.material.userData.finish ?? 0);
      part.setAttribute('finish',new T.BufferAttribute(kind,1));
      const colors=new T.Uint16BufferAttribute(new Uint16Array(count*3),3,true);
      const {r,g,b}=piece.material.color;
      for (let i=0;i<count;i++) colors.setXYZ(i,r,g,b);
      part.setAttribute('color',colors);
      return part;
    });
    const geometry=mergeGeometries(parts);
    joint.remove(...fixed);
    joint.add(new T.Mesh(geometry,material));
  });
}
