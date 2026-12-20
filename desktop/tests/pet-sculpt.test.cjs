const assert = require('node:assert/strict');
const { test } = require('node:test');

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
