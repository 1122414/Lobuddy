import { memo } from 'react';

function Cottage() {
  return <g stroke="#664a36" strokeWidth="3.3" strokeLinejoin="round" strokeLinecap="round">
    <g className="yard-smoke" fill="#fffbe9" stroke="none" opacity=".76">
      <path d="M156 136q-15-4-8-17t-3-22q-10-17 8-24 8-7 7-13 16 10 3 24-9 9-3 18 11 16-4 34Z"/>
    </g>
    <path fill="#d68a5e" d="M136 130h34v79h-34z"/>
    <path fill="#b96140" d="M132 126h42v11h-42z"/>
    <path fill="#d5ac73" d="M-20 210h214v154H-20z"/>
    <path fill="#fff0c9" d="M113 220 207 153l88 82v121l-182 8Z"/>
    <path fill="#e7c792" stroke="none" d="M115 246v31l90-75 88 62v-22l-85-76Z"/>
    <path fill="#b24e37" d="m-24 264 96-108 137-7-82 112Z"/>
    <path fill="#e6774e" d="m-28 249 99-104h137l-93 103Z"/>
    <path stroke="#b8543c" fill="none" d="m-7 227 140-3M14 203l140-2M37 179l140-1M56 159l140-1m-98 3-14 14m-22 7-15 16m66-16-16 15m-8 28-17 17m-47-15-16 16m58-36-15 15"/>
    <path fill="#923e30" d="M89 251q52-44 109-110 12-10 22 1l95 104-6 10-101-86-108 91Z"/>
    <path fill="#f18a5b" d="M86 246q53-49 112-114 9-10 22 1l98 107-9 9-102-97-111 102Z"/>
    <path stroke="#ffd198" fill="none" d="m115 224 91-86 42 43"/>
    <circle cx="207" cy="223" r="22" fill="#ce895d"/>
    <circle cx="207" cy="223" r="16" fill="var(--yard-window)"/>
    <path d="M191 223h32m-16-17v34" />
    <path fill="#538578" d="M186 361v-63a25 25 0 0 1 50-1v62Z"/>
    <path d="M195 359v-67m15 67v-80m16 77v-66" stroke="#406657" strokeWidth="2"/>
    <path fill="var(--yard-window)" d="M198 305v-8a13 13 0 1 1 26 0v8Z"/>
    <circle cx="225" cy="327" r="4" fill="#f4b449"/>
    {[[24,278],[126,285],[246,279]].map(([x,y],i)=><g transform={'translate('+x+' '+y+')'} key={i}>
      <path fill="#cb8a62" d="M0 0h33v42H0Z"/>
      <path fill="var(--yard-window)" d="M4 4h25v34H4Z"/>
      <path d="M16 5v32M4 21h24"/>
      <path fill="#ae6944" d="M-4 40h41v9H-4Z"/>
    </g>)}
    <path d="M177 363h67v7h-67z" fill="#c39162"/>
    <path fill="#66996b" stroke="#496959" d="M109 351q-27-16-8-23-36-13-9-27-19-22-1-33-28-7-13-26 6-11 26-5-5-16 19-17 12-10 26-3 20 7-2 17 21 15-20 20 15 23-11 20 12 13-1 23 13 24-6 54Z"/>
    <path fill="none" stroke="#415f51" strokeWidth="2.6" d="M109 344q-32-105 29-116M94 246l16 12m-1 29-9-14"/>
    {[[85,248],[118,243],[109,270],[133,225],[99,312]].map(([x,y])=>
      <circle key={x} cx={x} cy={y} r="5.5" fill="#ffcb73" stroke="none"/>)}
  </g>;
}

function Orchard() {
  return <g stroke="#354f46" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round">
    <path fill="#426f55" d="M795 173q-54-27-17-67-33-70 47-69 18-63 91-43l120-28 13 218q-7 76-105 54-76 42-85-26-50 9-64-39Z"/>
    <path fill="#a1724c" stroke="#594731" d="M864 373q52-12 48-95l-7-69q-36-39-126-57l-3-14q71 6 117 31-43-26-50-79l16 1q9 39 56 64l20-107 45 9q-37 126-1 103l63-55-5 53q-61 23-76 74-9 96 44 141l-42-5 11 24-39-18q-44 18-71 15l20-15Z"/>
    <path stroke="#714d39" strokeWidth="4" fill="none" d="M935 251q6 74-14 91m22-36q-1 22 9 40M890 180l35 19m-3 40q1-28-12-39"/>
    <path fill="var(--yard-tree)" d="M803 114q-23 40-70 21-49-20-12-57-34-28 2-54-26-61 49-55l254-11 5 194q-36 50-73 9-52 17-68-38-52 33-87-9Z"/>
    <path fill="var(--yard-leaf)" stroke="none" d="M728 99q-14-12 6-42-21-16 4-33-8-34 36-45l241-8v73q-20 29-61 17-6 32-47 25-22 43-55 6-22 25-49-9-34 28-75 16Z"/>
    {[[759,117],[802,52],[875,78],[952,39],[976,149]].map(([x,y])=>
      <g key={x} transform={'translate('+x+' '+y+')'}>
        <circle r="10" fill="#f3a94d" stroke="#705337" strokeWidth="2.6"/>
        <path fill="#407558" strokeWidth="2" d="M0-9q7-15 19-10-2 13-19 10Z"/>
        <path d="M-5-1q0-3 4-4" fill="none" stroke="#ffde8a" strokeWidth="3"/>
      </g>)}
    <g className="yard-chime">
      <path d="M809 155v52" strokeWidth="2.8"/>
      <path d="M782 239q6-5 6-16a21 21 0 0 1 42 0q0 11 6 16Z" fill="#f2b451"/>
      <path d="M786 235h46M809 241v34" fill="none" strokeWidth="2.5"/>
      <path d="M795 220q2-10 12-11" fill="none" stroke="#fff1b0" strokeWidth="5"/>
      <circle cx="809" cy="250" r="6" fill="#cf6344"/>
      <path d="M801 269h17l-5 38-16-2Z" fill="#f37956" strokeWidth="2.7"/>
      <path d="m807 281 3 9-7-2Z" fill="#ffdd84" stroke="none"/>
    </g>
  </g>;
}

function Flowers({x,y,scale=1}:{x:number;y:number;scale?:number}) {
  return <g transform={'translate('+x+' '+y+') scale('+scale+')'}>
    <path fill="#497c55" stroke="#3c6749" strokeWidth="2" d="M0 0q-41-14-41-47 28 7 36 30-20-51 4-56 15 17 8 50 10-40 40-32Q45-10 0 0"/>
    {[-28,1,30].map((cx,i)=><g key={cx} transform={'translate('+cx+' '+[-48,-72,-39][i]+')'}>
      {[0,72,144,216,288].map(r=><ellipse key={r} cy="-8" rx="6" ry="8" transform={'rotate('+r+')'} fill={['#ffede1','#f9bb52','#ed7858'][i]}/>)}
      <circle r="5.5" fill={i===1 ? '#a55e38' : '#fdc457'}/>
    </g>)}
  </g>;
}

function Garland() {
  const colors = ['#da754b','#fff5cf','#efa843','#528672'];
  return <g>
    <path d="M56-6Q378 142 794 66" stroke="#4e6353" strokeWidth="2.6" fill="none"/>
    {Array.from({length:15},(_,i)=>{
      const t=(i+0.25)/15;
      const x=56+644*t+94*t*t,y=-6+296*t-224*t*t;
      const r=Math.atan2(296-448*t,644+188*t)*180/Math.PI;
      return <path key={i} transform={'translate('+x+' '+y+') rotate('+r+')'} fill={colors[i%4]}
        d={i%3===0?'M-13 0h26v34L0 24l-13 10Z':'M-14 0h28L0 33Z'}/>;
    })}
  </g>;
}

export const CourtyardLandscape = memo(function CourtyardLandscape() {
  return <svg viewBox="0 0 1000 596" className="yard-landscape" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <linearGradient id="yard-sky" x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="var(--yard-sky)"/><stop offset="1" stopColor="var(--yard-horizon)"/>
      </linearGradient>
      <pattern id="yard-linen" width="34" height="34" patternUnits="userSpaceOnUse" patternTransform="skewX(-17)">
        <rect width="34" height="34" fill="#fff3d7"/><path d="M0 0h13v34H0Zm0 0v13h34V0Z" fill="#e79764" opacity=".62"/>
        <path d="M0 0h13v13H0Z" fill="#d97758" opacity=".76"/>
      </pattern>
      <path id="yard-cloud" d="M-69 0q-6-18 19-23 4-32 42-21Q26-72 42-27q34-2 36 27Z"/>
      <path id="yard-leaves" d="M-25 9q-30-74 27-51 6-55 56-28 37-41 66 15 44-15 57 33 42-10 51 30Z"/>
    </defs>
    <path fill="url(#yard-sky)" d="M0 0h1000v322H0Z"/>
    <g className="yard-stars" fill="#fff2af">
      {[[61,64],[181,86],[319,153],[408,128],[525,126],[700,176],[668,107],[854,201]].map(([x,y])=>
        <path key={x} transform={'translate('+x+' '+y+')'} d="M0-7 2-2 6 0 2 2 0 7-2 2-6 0-2-2Z"/>)}
    </g>
    <g transform="translate(596 176)">
      <circle r="70" fill="#ffeda0" opacity=".19"/>
      <circle r="54" className="yard-birds" fill="var(--yard-sun)"/>
      <path className="yard-stars" d="M13-52A54 54 0 1 0 51 18 45 45 0 0 1 13-52Z" fill="var(--yard-sun)"/>
    </g>
    <g fill="var(--yard-cloud)" className="yard-clouds">
      <use href="#yard-cloud" transform="translate(99 109) scale(.72)"/>
      <use href="#yard-cloud" transform="translate(362 192) scale(.69)"/>
      <use href="#yard-cloud" transform="translate(697 205) scale(1.04)"/>
    </g>
    <path className="yard-birds" d="M431 158q9-4 16 6 1-10 11-10m12 30q6-3 10 3 3-7 9-6m-32 20q4-4 9 2 5-8 9-6" fill="none" stroke="#46645d" strokeWidth="3.2"/>
    <path d="M0 304V124Q140 149 300 233q100-42 232 26Q721 140 854 219l146 8v90Z" fill="var(--yard-far)"/>
    <path d="M0 306V204q199-50 322 32 98-13 211 70Zm620 0q115-106 223-76l157-53v129Z" fill="var(--yard-hills)"/>
    <path fill="var(--yard-water)" d="M0 295h1000v84H0Z"/>
    <path d="M266 320h131m57 14h147m-91-29h52m-34 13h72m-6-16h38m41 15h50m-8 18h105m-411 13h65" fill="none" stroke="#fff5d8" strokeWidth="3.6" opacity=".6"/>
    <g transform="translate(541 305) scale(.76)" stroke="#426666" strokeWidth="2.1">
      <path fill="#fff3d5" d="M0-1v-47l-27 47Z"/><path fill="#eb8b5e" d="M6-32v31h18Z"/>
      <path fill="#995a3f" d="M-31 4h63l-7 8h-47Z"/>
    </g>
    <path d="M0 316q185-76 399 18l90 31h-489Zm709 45q112-106 291-75v84Z" fill="var(--yard-meadow)"/>
    <path d="M0 349q193-22 436 7t564-45v285H0Z" fill="var(--yard-grass)"/>
    <path d="M0 413Q207 363 402 391t598-12v217H0Z" fill="var(--yard-lawn)"/>
    <g className="yard-structures">
      <g fill="#dbc18e" stroke="#86673f" strokeWidth="2.4">
        {[...Array(8)].map((_,i)=><path key={i} d="M0 70V9l9-8 9 8v61Z" transform={'translate('+(680+i*36)+' '+(299-i*1.9)+')'}/>)}
        <path d="m674 324 290-16v10l-290 16Zm0 21 290-16v10l-290 16Z"/>
      </g>
      <Cottage/>
      <Orchard/>
    </g>
    <path d="M142 374q105-19 145 0t183 33q-204 68-5 189H260q-145-80-57-168 30-34-61-54Z" fill="#f3d094" opacity=".74" className="yard-path"/>
    <g fill="#f7e8bd" opacity=".8">
      {[[204,379,24],[249,395,21],[246,420,30],[226,447,22],[256,517,48],[315,564,66]].map(([x,y,r])=>
        <ellipse key={y} cx={x} cy={y} rx={r} ry={r*.22}/>)}
    </g>
    <g className="yard-hedge">
      <use href="#yard-leaves" transform="translate(-8 397) scale(.83)" fill="#58885c"/>
      <use href="#yard-leaves" transform="translate(787 411)" fill="#5d905b"/>
      <use href="#yard-leaves" transform="translate(-4 414) scale(.59)" fill="#85ac63"/>
      <use href="#yard-leaves" transform="translate(906 433) scale(.7)" fill="#91b965"/>
      <Flowers x={73} y={416} scale={.86}/><Flowers x={861} y={411} scale={.65}/>
    </g>
    <g fill="none" stroke="#5d844c" strokeWidth="3" opacity=".75">
      {[[52,460],[158,440],[325,360],[387,382],[694,389],[746,426],[953,467],[776,537],[513,558],[443,537],[335,569],[116,526]].map(([x,y])=>
        <path key={x} transform={'translate('+x+' '+y+')'} d="m-8-7 6 6 1-11m5 11 5-6"/>)}
    </g>
    <g className="yard-rug">
      <path d="M299 406h402l93 112H206Z" fill="#734540" opacity=".17"/>
      <path d="M300 401h400l91 109H209Z" fill="url(#yard-linen)" stroke="#bc6745" strokeWidth="3"/>
      <path fill="none" stroke="#fff7dd" strokeWidth="5" d="M306 410h390l73 90H230Z"/>
      {Array.from({length:27},(_,i)=><path key={i} d={'M'+(219+21.5*i)+' 512v7'} stroke="#fff2c6" strokeWidth="3.5"/>)}
    </g>
    <g fill="#376758">
      <use href="#yard-leaves" transform="translate(-26 625) scale(1.6 1.2)"/>
      <use href="#yard-leaves" transform="translate(783 657) scale(1.8 1.7)"/>
    </g>
    <g className="yard-foreground">
      <Flowers x={38} y={578} scale={1.32}/><Flowers x={144} y={604} scale={1.15}/><Flowers x={247} y={613} scale={.67}/>
      <Flowers x={832} y={611} scale={1.1}/><Flowers x={963} y={553} scale={1.4}/>
    </g>
    <Garland/>
  </svg>;
});
