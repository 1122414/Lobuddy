import type { Rect } from './geometry';

// AX, screen.getDisplayMatching and BrowserWindow use global logical points on
// macOS. Negative origins belong to other displays. Do not scale them again.
export function guideLayout(target:Rect,area:Rect) {
  const size = 38, padding = 9, room = size+25;
  const right = area.x+area.width, bottom=area.y+area.height;
  if (![target.x,target.y,target.width,target.height].every(Number.isFinite) ||
    target.width<5 || target.height<5 || target.width>560 || target.height>180 ||
    target.x<area.x || target.y<area.y || target.x+target.width>right || target.y+target.height>bottom) return;
  const side = right-target.x-target.width >= room ? 'right' : target.x-area.x >= room ? 'left'
    : bottom-target.y-target.height >= room ? 'bottom' : target.y-area.y >= room ? 'top' : undefined;
  if (!side) return;
  const tx = Math.round(target.x+target.width/2), ty = Math.round(target.y+target.height/2);
  const px = side === 'right' ? target.x+target.width+18 : side === 'left' ? target.x-size-18
    : Math.max(area.x,Math.min(right-size,tx-size/2));
  const py = side === 'bottom' ? target.y+target.height+18 : side === 'top' ? target.y-size-18
    : Math.max(area.y,Math.min(bottom-size,ty-size/2));
  const x = Math.max(area.x,Math.floor(Math.min(px,target.x)-padding));
  const y = Math.max(area.y,Math.floor(Math.min(py,target.y)-padding));
  const bounds = {x,y,width:Math.min(right,Math.ceil(Math.max(px+size,target.x+target.width)+padding))-x,
    height:Math.min(bottom,Math.ceil(Math.max(py+size,target.y+target.height)+padding))-y};
  const ring = {x:target.x-x-5,y:target.y-y-5,width:target.width+10,height:target.height+10};
  const pet = {x:px-x,y:py-y,size,angle:{right:0,left:180,bottom:90,top:270}[side]};
  return {bounds,ring,pet};
}
