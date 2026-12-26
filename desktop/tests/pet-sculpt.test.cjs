const assert = require('node:assert/strict');
const { test } = require('node:test');

test('local light tints both real lights and the batched shader, including a clock jump',async()=>{
  const {Color,DirectionalLight}=await import('three');
  const {localLight}=await import('../src/pet3d/daylight.ts');
  const key=new DirectionalLight(),rim=new DirectionalLight();
  const dayKey=new Color(),dayRim=new Color();
  const update=localLight(key,rim,{uniforms:{dayKey:{value:dayKey},dayRim:{value:dayRim}}});
  const time=(hour,min=0)=>update(new Date(2026,11,26,hour,min).valueOf());
  time(12);
  const midday=key.intensity;
  assert.equal(dayKey.getHex(),0xffffff);
  assert.equal(dayRim.getHex(),0xffffff);
  time(23);
  const night=key.intensity;
  assert.ok(night<midday && dayKey.b>dayKey.r && dayRim.b>dayRim.g);
  time(7);
  assert.ok(key.intensity>night && dayKey.r>dayKey.b);
  const morning=dayKey.b;
  time(18,30);
  assert.ok(dayKey.b<morning && dayRim.r>dayRim.g);
  time(0);
  assert.equal(key.intensity,night);
});

test('the listening staff clears the seated shelf in depth and in the projected silhouette',async t=>{
  const T=await import('three');
  // Resolve Vite's extensionless imports only inside the model module tree.
  const hooks=require('node:module').registerHooks({
    resolve(specifier,context,next){
      if (context.parentURL?.includes('/desktop/src/pet3d/') && /^\.\/\w+$/.test(specifier)) specifier+='.ts';
      return next(specifier,context);
    },
  });
  t.after(()=>hooks.deregister());
  const {sculptor,batchPaintedParts}=await import('../src/pet3d/sculpt.ts');
  const {makeTideStaff,listeningGrip}=await import('../src/pet3d/tideStaff.ts');
  const {makeKeepsakes}=await import('../src/pet3d/keepsakes.ts');
  const tools=sculptor(false),wrist=new T.Group(),desk=new T.Group();
  const staff=makeTideStaff(wrist,tools);
  batchPaintedParts(wrist);
  const shelf=makeKeepsakes(desk,tools);
  const blade=new T.Box3(),point=new T.Vector3(),hand=new T.Vector3();
  for (const items of [['gold','focus','week','month'],['focus','week'],['focus'],['gold'],['week','month']]) {
    shelf(true,true,items,1,0);
    desk.updateMatrixWorld(true);
    const boxes=[];
    desk.traverseVisible(part=>{
      if (part.isMesh && !part.material.transparent) boxes.push(new T.Box3().setFromObject(part,true));
    });
    assert.ok(boxes.length>3);
    const front=Math.min(...boxes.map(box=>box.min.z));
    const left=boxes.filter(box=>box.max.x<0);
    assert.ok(left.length>0);
    for (const lean of [-.19,-.065,.19]) for (let i=0;i<24;i++) {
      const phase=i*Math.PI/12,beat=Math.sin(phase*2);
      wrist.position.y=.9*beat-1.08;
      wrist.rotation.y=lean;
      staff(listeningGrip(hand,1,beat,Math.sin(phase-.39)),1,.59+.38*Math.sin(phase),true);
      wrist.updateMatrixWorld(true);
      assert.ok(blade.setFromObject(wrist,true).max.z+4<front);
      wrist.traverseVisible(part=>{
        if (!part.isMesh) return;
        const pos=part.geometry.attributes.position;
        for (let k=0;k<pos.count;k++) {
          point.fromBufferAttribute(pos,k).applyMatrix4(part.matrixWorld);
          for (const box of left) {
            if (point.x>=box.min.x && point.x<=box.max.x) assert.ok(point.y>box.max.y);
          }
        }
      });
    }
  }
});

test('the lower cheeks rise on both sides of a round chin at desktop and studio resolution',async()=>{
  const {Mesh,Raycaster,Vector3}=await import('three');
  const {cheeks}=await import('../src/pet3d/surfaces.ts');
  for(const detail of [false,true]) for(const classic of [true,false]) {
    const skin=new Mesh(cheeks(detail,classic));
    const hit=(x,y,side=1)=>new Raycaster(new Vector3(x,y,70*side),new Vector3(0,0,-side))
      .intersectObject(skin)[0];
    // Bracket the visible lower edge independently of the mesh's row count.
    // The short silver face keeps its cheek volume out to the side locks.
    // Checking only the centre would also pass the previous oval profile.
    const profile=classic ? [[0,-42.8,-43.2],[10,-41,-42.3],[20,-37,-39],[30,-32,-35]] :
      [[0,-42.4,-42.6],[4,-42.15,-42.45],[10,-41.2,-41.65],[20,-38.4,-39],
        [25,-36.35,-36.9],[30,-33.3,-33.85],[35,-29,-29.5]];
    for(const [offset,inside,outside] of profile) {
      for(const x of [-offset,offset]) {
        assert.ok(hit(x,inside),`missing cheek at ${x},${inside}`);
        assert.equal(hit(x,outside),undefined,`jaw too wide at ${x},${outside}`);
      }
    }
    const features=classic ? [[-21,-17],[21,-17],[0,-33.3]] :
      [[-18.6,-13.77],[18.6,-13.77],[0,-31.4],[-16,4.5],[16,4.5]];
    for(const [x,y] of features) {
      const {uv}=hit(x,y);
      assert.ok(Math.abs(uv.x-(.5+x/108))<1e-5 && Math.abs(uv.y-(y+44)/(classic?54:62))<1e-5);
    }
    const chin=hit(0,classic?-42.8:-42.4).point.z;
    assert.ok(chin>22 && chin<hit(0,-38).point.z);
    // The classic neck ends at 83, the head pivot is at 119. Keep the
    // attachment inside the face when pitching towards the keyboard.
    for(const pitch of [-.6,-.47,0,.24]) {
      const {x,y,z}=new Vector3(1,83-119,0).applyAxisAngle(new Vector3(1,0,0),-pitch);
      assert.ok(hit(x,y,-1).point.z<z && hit(x,y).point.z>z);
    }
  }
});

test('the silver look keeps both raised lashes on the painted lid during blinks and pats',async()=>{
  const {Mesh,Raycaster,Vector3}=await import('three');
  const {cheeks,tideEyes,tideLid}=await import('../src/pet3d/surfaces.ts');
  for(const detail of [false,true]) {
    const skin=new Mesh(cheeks(detail,false));
    const {geometry,curve,move}=tideLid(detail);
    const {position,normal}=geometry.attributes;
    const row=position.count/5;
    const middle=(row-1)/2;
    const resting=position.getY(middle);
    for(const [open,joy] of [[1,0],[.55,0],[.04,0],[0,0],[0,.5],[0,1],[.5,.5],[1,0]]) {
      move(open,joy);
      const centre=position.getY(middle);
      if(open===1) assert.equal(centre,resting);
      if(open===0) assert.ok(joy===1 ? centre>position.getY(0) : centre<resting);
      for(let i=0;i<row;i++) {
        const point=curve.getPoint(i/(row-1));
        assert.ok(Math.abs(position.getX(i)-tideEyes.x-point.x)<1e-4);
        assert.ok(Math.abs(position.getY(i)+tideEyes.y+point.y)<1e-4);
        const k=i+2*row;
        const x=position.getX(k),y=position.getY(k),z=position.getZ(k);
        for(const d of [-1,1]) {
          const ray=new Raycaster(new Vector3(d*x,y,70),new Vector3(0,0,-1));
          const depth=z-ray.intersectObject(skin)[0].point.z;
          assert.ok(depth>-.4 && depth<1.6,'lash must follow the skin');
          if(i===middle) assert.ok(depth>.55,'raised centre of the lash');
        }
      }
      for(const v of normal.array) assert.ok(Number.isFinite(v));
    }
  }
});

test('a swept lock turns upward without a pinched bend or a broken normal at the texture seam',async()=>{
  const { Vector3 }=await import('three');
  const read=(attribute,index)=>new Vector3().fromBufferAttribute(attribute,index);
  const { sweep,comb }=await import('../src/pet3d/surfaces.ts');
  for(const [cols,steps] of [[12,3],[28,7]]) {
    const curve=comb(sweep([[2,12,1,1,1],[2,7,1,1,1],[4,2,1,1,1],[9,0,1,1,1],
      [14,2,1,.4,.6],[17,5,1,0,0]],[0,0,1],cols,steps),cols);
    const {position,normal,uv,filament}=curve.attributes;
    assert.equal(curve.index.count,cols*5*steps*6);
    for(let i=0;i<position.count;i++){
      assert.ok(Number.isFinite(read(position,i).length()));
      assert.ok(read(normal,i).length()>.97);
      assert.ok(Math.abs(read(filament,i).length()-1)<.01);
    }
    for(let row=0;row<position.count;row+=cols+1) {
      assert.ok(read(position,row).distanceTo(read(position,row+cols))<1e-5);
      assert.ok(read(normal,row).distanceTo(read(normal,row+cols))<1e-5);
      assert.equal(uv.getX(row),0);
      assert.equal(uv.getX(row+cols),1);
    }
    const turn=3*steps*(cols+1);
    const axis=read(filament,turn+cols/2);
    assert.ok(axis.x>.95 && Math.abs(axis.y)<.13);
    assert.ok(read(position,turn+cols/4).distanceTo(read(position,turn+cols*.75))>1.9);
  }
});

test('the front of the shoe loft follows the toe offset and has outward normals',async()=>{
  const { loft }=await import('../src/pet3d/surfaces.ts');
  const {position,normal}=loft([[9,7,8],[4,8,13,4],[0,8,13,4]],.74,32).attributes;
  assert.equal(position.getZ(16),8);
  assert.equal(position.getZ(49),17);
  assert.ok(normal.getZ(82)>.95);
});

test('rounded profiles preserve a dished top and a closed, smooth rim at both detail levels',async()=>{
  const {roundedProfile}=await import('../src/pet3d/surfaces.ts');
  const sections=[[4,.03,.03,.01],[4.5,8,5,1],[3,10,7,1],[.2,.03,.03,.01]];
  for(const steps of [2,5]) {
    const {position,normal}=roundedProfile(sections,steps).attributes;
    const row=4*(steps+1)+1;
    assert.equal(position.count,row*sections.length);
    assert.ok(normal.getY(0)>.97);
    assert.ok(position.getY(0)<position.getY(row));
    assert.ok(position.getX(row)<position.getX(row*2));
    for(let i=0;i<position.count;i+=row) {
      const end=i+row-1;
      for(const attr of [position,normal]) {
        assert.deepEqual([attr.getX(i),attr.getY(i),attr.getZ(i)],[attr.getX(end),attr.getY(end),attr.getZ(end)]);
      }
    }
    for(const n of normal.array) assert.ok(Number.isFinite(n));
  }
});

test('the swept hat and its lining meet around the entire asymmetric seam',async()=>{
  const {crown,panel}=await import('../src/pet3d/tideFit.ts');
  for(let i=0;i<=360;i++) {
    const u=i/360;
    const hem=panel(u,1);
    assert.ok(hem.distanceTo(crown((u-(u>.5?1:0))*Math.PI*2,1))<1e-6);
    assert.ok(hem.distanceTo(panel(u,0))>3);
  }
  assert.ok(panel(13/18,0).x< -55 && panel(13/18,0).y>76);
  assert.ok(panel(4/18,0).x>65 && panel(4/18,0).y<35);
  assert.ok(crown(0,0).x<0);
});

test('roots stay below the hat edge with distinct radii while the free ends keep their width',async()=>{
  const {panel,tuck}=await import('../src/pet3d/tideFit.ts');
  const {grid}=await import('../src/pet3d/surfaces.ts');
  const {Vector3}=await import('three');
  const points=grid(144,2,(u,v)=>{
    const p=panel(u,1);
    return new Vector3(p.x*(1.08+v*.16),v===1?-46:p.y,p.z*(1.08+v*.16));
  },true);
  const vertices=tuck(points).attributes.position;
  const r=i=>Math.hypot(vertices.getX(i),vertices.getZ(i));
  for(let i=0;i<=144;i++) {
    const edge=panel(i/144,1),radius=Math.hypot(edge.x,edge.z);
    assert.ok(r(i)<r(i+145) && r(i+145)<radius);
    assert.ok(Math.abs(r(i+290)-radius*1.24)<1e-4);
  }
});

test('a curl fitted under the brim keeps one normal and fibre direction across the UV seam',async()=>{
  const {sweep,comb}=await import('../src/pet3d/surfaces.ts');
  const {tuck}=await import('../src/pet3d/tideFit.ts');
  for(const [cols,steps] of [[12,3],[28,7]]) {
    const curl=sweep([[43,19,-6,3,4],[55,1,-11,10,11],[63,-21,-14,10,12],
      [70,-34,-17,8,11],[79,-46,-28,7,9],[81,-52,-39,4,7],[76,-49,-57,0,0]],[0,0,1],cols,steps,.035);
    const shoulder=steps*(cols+1);
    const before=curl.attributes.position.getX(shoulder);
    const {position,normal,filament,uv}=comb(tuck(curl),cols).attributes;
    assert.ok(position.getX(shoulder)<before-1);
    for(let i=0;i<position.count;i+=cols+1) {
      for(const a of [position,normal,filament]) {
        const point=k=>[a.getX(k),a.getY(k),a.getZ(k)];
        assert.deepEqual(point(i),point(i+cols));
        if(a!==position) assert.ok(Math.hypot(...point(i))>.98);
      }
      assert.equal(uv.getX(i+cols)-uv.getX(i),1);
    }
  }
});

test('bias-cut sleeve pleats meet at the seam and widen below the wrist strap at either resolution',async()=>{
  const {drape,grid}=await import('../src/pet3d/surfaces.ts');
  for(const d of [-1,1]) {
    const sleeve=drape({neck:[2.36,8.49,9.11],hem:[-10.91,14.21,14.38],pleats:8,amplitude:1.88,phase:.78*d,bias:-1.03*d});
    for(const [cols,rows] of [[40,5],[80,10]]) {
      const {position,normal}=grid(cols,rows,sleeve,true).attributes;
      for(let i=0;i<=rows;i++) assert.ok(sleeve(0,i/rows).distanceTo(sleeve(1,i/rows))<1e-5);
      for(let i=0;i<position.count;i++){
        const length=Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i));
        assert.ok(Math.abs(1-length)<1e-4);
      }
      for(let i=0;i<cols;i++){
        const r=sleeve(i/cols,1);
        assert.ok(Math.hypot(r.x,r.z)>11.6 && r.y< -7.9);
      }
    }
  }
});
