const assert = require('node:assert/strict');
const {setTimeout:delay} = require('node:timers/promises');
const sharp = require('sharp');

// In the default costume both teal gloves should reach the outermost pixels,
// with a pair of red eyes above them. Use the whole window to retain clipping.
async function checkContact(pet, edge, box) {
  const {data,info:{width,channels}}=await sharp(
    await pet.screenshot({omitBackground:true,scale:'css'})
  ).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const left=edge==='left';
  assert.ok(Math.abs(box.x+box.width/2-(left?0:width))<1,'centre on the work-area edge');
  const eyes=[0,0],hands=[0,0];
  for(let y=70;y<125;y++) for(let x=0;x<55;x++) {
    const i=channels*((Math.round(box.y)+y)*width+(left?x:width-1-x));
    if (data[i+3]<200) continue;
    const r=data[i],g=data[i+1],b=data[i+2];
    if (y<90 && r>125 && r-g>56 && r-b>40) eyes[x<25?0:1]++;
    if (y>=90 && x<7 && g>72 && g-r>21 && b-r>21) hands[y<106?0:1]++;
  }
  assert.ok(eyes.every(n=>n>35),edge+' eyes '+eyes);
  assert.ok(hands.every(n=>n>12),edge+' gloves '+hands);
}

module.exports=async function checkEdge({app,pet,pulse,space,snap}) {
  // Only change the isolated application's cursor reading. Keep the system
  // pointer still and exercise the actual main-process movement and IPC.
  const control=await app.evaluateHandle(({BrowserWindow,screen})=>{
    const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('surface=pet'));
    const area=screen.getDisplayMatching(win.getBounds()).workArea;
    const initial=win.getBounds(),getCursor=screen.getCursorScreenPoint;
    let cursor={x:initial.x+150,y:initial.y+220};
    screen.getCursorScreenPoint=()=>cursor;
    return {
      move(x,dy){cursor={x:area.x+(x<0?area.width+x:x),y:initial.y+220+dy};},
      centre:Math.round(area.width/2), offset:()=>win.getBounds().x+initial.width/2-cursor.x,
      restore(){screen.getCursorScreenPoint=getCursor;win.setBounds(initial);},
    };
  });
  const point=(x,dy=0)=>control.evaluate((c,[x,dy])=>c.move(x,dy),[x,dy]);
  const centre=await control.evaluate(c=>c.centre);
  const action=name=>pet.evaluate(name=>window.lobuddy.windowAction('drag-'+name),name);
  const touch=pet.locator('.pet-touch');
  const expectEdge=async edge=>{
    await pet.locator('.pet-surface[data-dock="'+edge+'"][data-peeking="'+(edge!=='none')+'"]').waitFor();
    assert.equal(await touch.evaluate(el=>{
      const css=getComputedStyle(el).transform;
      const m=css==='none'?new DOMMatrixReadOnly():new DOMMatrixReadOnly(css);
      return Math.abs(m.b)+Math.abs(m.c);
    }),0,'no rotation during press or drag');
  };
  try {
    for(const edge of ['left','right']){
      const left=edge==='left',sign=left?1:-1;
      await pet.emulateMedia({reducedMotion:left?'reduce':'no-preference'});
      await pet.mouse.move(1,1);
      await point(centre);
      await action('start');
      await point(sign*12);
      await action('move');
      await action('end');
      await expectEdge(edge);
      await delay(300);
      const box=await touch.boundingBox();
      // Freeze blinking only after checking the real slide has settled.
      if (!left) {
        assert.ok(Math.abs(box.x+box.width/2-await pet.evaluate(()=>innerWidth))<1);
        await pet.emulateMedia({reducedMotion:'reduce'});
        await delay(180);
      }
      await checkContact(pet,edge,box);
      await snap(pet,'edge-'+edge);
      await pulse({...space,pulseId:space.pulseId+(left?10:11)});
      await pet.locator('.pet-surface[data-peeking="false"] .pet-kb-keypop').getByText('Space',{exact:true}).waitFor();
      await pulse({...space,enabled:false});
      await expectEdge(edge);
      const x=box.x+box.width/2+sign*22,y=box.y+80;
      // Wait for the hit target to settle after the keyboard retracts.
      await touch.hover({position:{x:box.width/2+sign*22,y:80}});
      const strip=await pet.locator('.pet-quick-strip').boundingBox();
      const view=await pet.evaluate(()=>({width:innerWidth,height:innerHeight}));
      assert.ok(strip.x>=0 && strip.x+strip.width<=view.width && strip.y>=box.y+box.height-2 && strip.y+strip.height<=view.height,JSON.stringify({box,strip,view}));
      await point(sign*22);
      await pet.mouse.down();
      await pet.mouse.move(x+sign*2,y);
      await expectEdge(edge);
      await point(sign*22,-18);
      await pet.mouse.move(x,y-18);
      await expectEdge(edge);
      assert.equal((await pet.evaluate(()=>window.lobuddy.petDockStatus())).edge,edge);
      await point(centre,-18);
      await pet.mouse.move(x+sign*32,y-18);
      await expectEdge('none');
      await pet.mouse.up();
      await expectEdge('none');
      assert.equal((await pet.evaluate(()=>window.lobuddy.petDockStatus())).edge,null);
      await pet.mouse.move(1,1);
      assert.equal(await control.evaluate(c=>c.offset()),0);
    }
  } catch(error) {
    console.error('Edge check',error.stack?.match(/edge-checks\.cjs:\d+/u)?.[0],error.name==='AssertionError'?error.message.slice(0,220):error.name);
    throw error;
  } finally {
    await control.evaluate(c=>c.restore());
    await control.dispose();
    await pet.emulateMedia({reducedMotion:'no-preference'});
  }
};
