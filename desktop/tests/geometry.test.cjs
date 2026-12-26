const { test } = require('node:test');
const assert = require('node:assert/strict');
const { visitBounds, visitAnchor, clampWindow, chatBounds, petWindowSize, quickBounds, resolvePetEdgeDock, dragPet } = require('../dist-electron/desktop/electron/geometry');

test('window remains visible on negative-coordinate and removed displays in DIP', () => {
  const areas = [{ x: -1920, y: 0, width: 1920, height: 1080 }, { x: 0, y: 24, width: 1512, height: 900 }];
  const left = { x: -1600, y: 500, width: 300, height: 400 };
  assert.deepEqual(clampWindow(left, areas), left);
  assert.deepEqual(clampWindow(left, [areas[1]]), { x: 0, y: 500, width: 300, height: 400 });
  assert.deepEqual(clampWindow({ x: 1500, y: 900, width: 300, height: 500 }, areas), { x: 1212, y: 424, width: 300, height: 500 });
  assert.deepEqual(clampWindow({ x: 0, y: 0, width: 3000, height: 2000 }, [areas[1]]), areas[1]);
  const chat = chatBounds({ x: 1252, y: 624, width: 260, height: 300 }, areas);
  assert.equal(chat.x, 878); assert.equal(chat.y, 434);
});

test('pet edge docking detects left and right edges on every display and never docks to top or bottom', () => {
  const displays = [
    { x: -1920, y: 0, width: 1920, height: 1080 },
    { x: 0, y: 25, width: 1512, height: 900 },
  ];
  const size = { width: 300, height: 340 };

  // Display 0 outer left edge
  const d0Left = resolvePetEdgeDock({ x: -1910, y: 300, ...size }, displays, { cursor: { x: -1890, y: 460 } });
  assert.equal(d0Left.edge, 'left');
  assert.equal(d0Left.displayIndex, 0);
  assert.equal(d0Left.bounds.x, -1920);

  // Display 0 inner right edge (shared seam with Display 1, cursor on Display 0)
  const d0Right = resolvePetEdgeDock({ x: -310, y: 300, ...size }, displays, { cursor: { x: -30, y: 460 } });
  assert.equal(d0Right.edge, 'right');
  assert.equal(d0Right.displayIndex, 0);
  assert.equal(d0Right.bounds.x, -300);

  // Display 1 inner left edge (shared seam with Display 0, cursor on Display 1)
  const d1Left = resolvePetEdgeDock({ x: 8, y: 300, ...size }, displays, { cursor: { x: 35, y: 460 } });
  assert.equal(d1Left.edge, 'left');
  assert.equal(d1Left.displayIndex, 1);
  assert.equal(d1Left.bounds.x, 0);

  // Display 1 outer right edge
  const d1Right = resolvePetEdgeDock({ x: 1200, y: 300, ...size }, displays, { cursor: { x: 1480, y: 460 } });
  assert.equal(d1Right.edge, 'right');
  assert.equal(d1Right.displayIndex, 1);
  assert.equal(d1Right.bounds.x, 1212);

  // Top edge in horizontal middle NEVER docks
  const topEdge = resolvePetEdgeDock({ x: 600, y: 25, ...size }, displays, { cursor: { x: 750, y: 30 } });
  assert.equal(topEdge.edge, null);

  // Bottom edge in horizontal middle NEVER docks
  const bottomEdge = resolvePetEdgeDock({ x: -1000, y: 740, ...size }, displays, { cursor: { x: -850, y: 1060 } });
  assert.equal(bottomEdge.edge, null);

  // Dragging inward cleanly un-docks
  const undocked = resolvePetEdgeDock({ x: 260, y: 300, ...size }, displays, { cursor: { x: 380, y: 460 } });
  assert.equal(undocked.edge, null);

  // preserveEdge keeps pet flush when resizing or changing display metrics
  const resized = resolvePetEdgeDock({ x: 1180, y: 300, width: 340, height: 380 }, displays, { preserveEdge: 'right' });
  assert.equal(resized.edge, 'right');
  assert.equal(resized.bounds.x, 1512 - 340);
});

test('edge grip follows vertical movement and releases under the pointer without the transparent margin', () => {
  const displays=[{x:-1512,y:24,width:1512,height:980},{x:0,y:24,width:1512,height:980}];
  for (const scale of [.5,1,2]) for (const edge of ['left','right']) {
    const size=petWindowSize(scale);
    const left=edge==='left',sign=left?1:-1;
    const bounds={...size,x:left?0:-size.width,y:170};
    const cursor={x:sign*Math.round(41*scale),y:405};
    const start={bounds,cursor,edge};
    const slide=dragPet(start,{x:cursor.x+sign*6,y:480},displays);
    assert.deepEqual(slide.bounds,{...bounds,y:245});
    assert.equal(slide.edge,edge);
    const pull=dragPet(start,{x:sign*118,y:442},displays);
    assert.equal(pull.edge,null,'inward pull clears the grip before the window has moved');
    assert.equal(pull.bounds.x,bounds.x);
    const free=dragPet(start,{x:sign*470,y:366},displays);
    assert.equal(free.edge,null);
    assert.equal(free.bounds.x+size.width/2,sign*470);
    assert.equal(free.bounds.y,131);
    const seam=dragPet(start,{x:-12*sign,y:366},displays);
    assert.equal(seam.edge,left?'right':'left');
    assert.equal(seam.bounds.x,left?-size.width:0);
  }
  const bounds={x:341,y:260,...petWindowSize()};
  const start={bounds,cursor:{x:530,y:490},edge:null};
  assert.deepEqual(dragPet(start,{x:433,y:450},displays).bounds,{...bounds,x:244,y:220});
  assert.equal(dragPet(start,{x:168,y:450},displays).edge,null,'free drags snap on release only');
  assert.equal(dragPet(start,{x:168,y:450},displays,true).edge,'left');
});

test('one-line input stays next to the body and grows upwards on the pet display', () => {
  const displays = [{x:-1200,y:-500,width:1200,height:900},{x:0,y:28,width:1480,height:872}];
  assert.deepEqual(petWindowSize(),petWindowSize(1));
  assert.deepEqual(petWindowSize(),{width:300,height:348});
  for (const area of displays) for (const side of ['left','right']) for (const scale of [0.5,0.6,1,1.5,2]) {
    const size=petWindowSize(scale);
    const pet = {x:area.x + (side === 'left' ? 0 : area.width-size.width),y:area.y+250,...size};
    const line = quickBounds(pet,displays,'line',scale);
    const reply = quickBounds(pet,displays,'reply',scale);
    assert.deepEqual([line.width,line.height],[284,40]);
    assert.deepEqual([line.x,line.y+line.height],[reply.x,reply.y+reply.height]);
    assert.ok(side === 'left' ? line.x > pet.x+pet.width/2+64*scale : line.x+line.width < pet.x+pet.width/2-64*scale);
    for (const bounds of [line,reply,quickBounds(pet,displays,'reader',scale)])
      assert.deepEqual(bounds,clampWindow(bounds,[area]));
  }
});

test('visitor expansion uses the inner side, scales to fit and restores one logical anchor without drift',()=>{
  const areas=[{x:-1600,y:-180,width:1600,height:900},{x:0,y:32,width:900,height:680}];
  for (const area of areas) for (const scale of [.5,1,2]) for (const side of [-1,1]) {
    const size=petWindowSize(scale);
    const anchor={...size,x:area.x+(side===1 ? 0:area.width-size.width),y:area.y+20};
    for (const n of [1,2,3,2,1,0]) {
      const {solo,target,layout}=visitBounds(anchor,areas,n,scale);
      assert.deepEqual(solo,anchor);
      assert.equal(layout.direction,side);
      assert.equal(layout.soloWidth+layout.step*n,target.width);
      assert.ok(target.x>=area.x && target.x+target.width<=area.x+area.width);
      assert.ok(layout.soloWidth>=174*layout.scale);
      const owner=visitAnchor(target,layout);
      assert.equal(owner.x,side===1?target.x:target.x+target.width-owner.width);
      if (!n) assert.deepEqual(target,anchor);
    }
  }
  assert.throws(()=>visitBounds({x:0,y:0,...petWindowSize()},areas,4));
});

test('the capsule avoids the visitor at both screen edges and when perched',()=>{
  const area={x:-1600,y:24,width:1600,height:900};
  for (const x of [-1600,-300,-1050,-850]) {
    const {target,layout}=visitBounds({x,y:260,...petWindowSize()},[area],1);
    const anchor=visitAnchor(target,layout);
    const friend=anchor.x+anchor.width/2+layout.direction*layout.step;
    for (const pet of [anchor,{...anchor,y:area.y,height:207}]) for (const kind of ['line','reply']) {
      const bounds=quickBounds(pet,[area],kind,layout.scale,layout.direction);
      assert.deepEqual(bounds,clampWindow(bounds,[area]));
      assert.ok(bounds.x+bounds.width<=friend-72 || bounds.x>=friend+72 ||
        bounds.y+bounds.height<=pet.y+pet.height-197 || bounds.y>=pet.y+pet.height);
    }
  }
});
