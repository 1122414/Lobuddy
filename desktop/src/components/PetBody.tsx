import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CompanionPreferences } from '../../../shared/desktop-protocol';
import type { PetRoamState, PetTypingIntensity } from '../../../shared/desktop-api';
import { KEYBOARD_CENTER, KEYBOARD_KEYS, keyAccent, keyboardPose, type KeyboardInput, type KeyboardKeyDef } from '../petKeyboard';
import { useVisitView } from '../useVisitView';
import { usePastime } from '../usePastime';
import { isCodex8x11Atlas, readModelPreference, readPastimePreference, readPetAtlasConfig, subscribeUiPrefs, type PetAtlasConfig } from '../theme';
import type { Pose } from '../pet3d/stage';

export type PetActivity = 'quiet' | 'listening' | 'thinking' | 'speaking' | 'executing' | 'approval' | 'error';

export const PET_ACTIVITY_LABELS: Record<PetActivity, string> = {
  quiet: '安静',
  listening: '倾听',
  thinking: '思考',
  speaking: '说话',
  executing: '执行',
  approval: '待审批',
  error: '异常',
};

const rows: Record<PetActivity, [number, number[]]> = {
  quiet: [0, [280, 110, 110, 140, 140, 320]],
  listening: [6, [150, 150, 150, 150, 150, 260]],
  thinking: [7, [120, 120, 120, 120, 120, 220]],
  executing: [7, [120, 120, 120, 120, 120, 220]],
  speaking: [3, [140, 140, 140, 280]],
  approval: [8, [150, 150, 150, 150, 150, 280]],
  error: [5, [140, 140, 140, 140, 140, 140, 140, 240]],
};

// Rotate the target with the printed keys, keeping the short sprite arms in reach.
function spriteHand(key: KeyboardKeyDef | undefined, restX: number, thumbX: number) {
  if (!key) return { x: restX, y: 124.5 };
  const x = 2 * KEYBOARD_CENTER.x - (key.x + key.w / 2);
  const y = 2 * KEYBOARD_CENTER.y - (key.y + key.h / 2);
  if (key.code === 'SPACE') return { x: thumbX, y: y - 1.3 };
  return { x: restX + (x - restX) * 0.42, y: 122 + (y - 122) * 0.36 };
}

export function PetDeskKeyboard(input: KeyboardInput & {
  isCustom?: boolean;
  accentColor?: string;
  scale?: number;
  effectsOnly?: boolean;
}) {
  const { active, intensity, tier, pulseId, isCustom = false, accentColor, scale = 1, effectsOnly } = input;
  const edgeId=useId();
  const faceId=useId();
  if (!active) return null;
  const { activeKeySet, hands, popKey } = keyboardPose(input);
  const leftOrigin = { x: 49, y: 117.5 };
  const rightOrigin = { x: 88, y: 117.5 };
  const leftHand = spriteHand(hands[0], 46, 60);
  const rightHand = spriteHand(hands[1], 91, 81);
  // In count-only mode keep the little tapping gesture above the board.
  const leftPressing = !!hands[0] || (!popKey && pulseId % 2 === 0);
  const rightPressing = !!hands[1] || (!popKey && pulseId % 2 !== 0);

  const sleeveColor = isCustom
    ? (accentColor && /^#[0-9a-fA-F]{6}$/.test(accentColor) ? '#f1f5f9' : '#f1f5f9')
    : '#f7f4f8';
  const cuffAccent = isCustom && accentColor && /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : '#1e1b24';
  const handColor = '#fdeae0';
  const outlineColor = '#1e1b24';

  const leftTip = { x: leftHand.x, y: leftHand.y + (leftPressing ? 0.5 : -2.2) };
  const rightTip = { x: rightHand.x, y: rightHand.y + (rightPressing ? 0.5 : -2.2) };
  const leftElbow = {
    x: leftOrigin.x + (leftTip.x - leftOrigin.x) * 0.45,
    y: leftOrigin.y + (leftTip.y - leftOrigin.y) * 0.55 - (leftPressing ? 0 : 1.2),
  };
  const rightElbow = {
    x: rightOrigin.x + (rightTip.x - rightOrigin.x) * 0.45,
    y: rightOrigin.y + (rightTip.y - rightOrigin.y) * 0.55 - (rightPressing ? 0 : 1.2),
  };

  // Floating live keycap badge when real key info is active (shows exact pressed key without covering her face)
  const popX = popKey?.side === 'left' || (popKey?.side === 'center' && hands[1]?.code === 'SPACE') ? 124 : 18;
  const popWidth = popKey && popKey.label.length > 2 ? 34 : 20;
  const dark = tier >= 3;

  return (
    <div
      className={`pet-keyboard-prop pet-kb-tier-${tier} pet-kb-${intensity}`}
      aria-hidden="true"
      style={{
        width: effectsOnly ? '114%' : Math.round(164 * scale),
        height: effectsOnly ? '39.74%' : Math.round(62 * scale),
        bottom: effectsOnly ? 0 : Math.round(-4 * scale),
      }}
    >
      <svg viewBox="-10 96 164 62" width="100%" height="100%" fill="none">
        {!effectsOnly && <g>
        <defs>
          <linearGradient id="petKbRgb" x1="10" y1="118" x2="132" y2="154" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#60a5fa" />
            <stop offset="33%" stopColor="#c084fc" />
            <stop offset="66%" stopColor="#f472b6" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
          <linearGradient id="petKbGold" x1="10" y1="116" x2="134" y2="154" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fde68a" />
            <stop offset="50%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#fef08a" />
          </linearGradient>
          <linearGradient id="petDeskTop" x1="72" y1="117" x2="72" y2="156" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="100%" stopColor="#1e293b" />
          </linearGradient>
          <clipPath id="petArmClip">
            <rect x="-10" y="116.5" width="164" height="42" />
          </clipPath>
        </defs>

        {/* Tier 4 Golden Aura behind desk */}
        {tier >= 4 && (
          <ellipse cx="72" cy="136" rx="70" ry="20" fill="rgba(251, 191, 36, 0.2)" className="pet-kb-halo" />
        )}

        {/* Opaque chibi desk surface covering lower body/idle hands so she sits right behind her desk */}
        <path
          d="M 4 118.5 Q 72 116 140 118.5 L 145 151 Q 145 155 138 155 L 6 155 Q -1 155 -1 151 Z"
          fill="url(#petDeskTop)"
          stroke={outlineColor}
          strokeWidth="2"
        />

        {/* Tier 1+: Desk mat surface */}
        {tier >= 1 && (
          <rect
            x="6"
            y="118.5"
            width="132"
            height="35"
            rx="6"
            fill="rgba(15, 23, 42, 0.55)"
            stroke={tier >= 4 ? 'rgba(251, 191, 36, 0.45)' : tier >= 3 ? 'rgba(167, 139, 250, 0.45)' : 'rgba(148, 163, 184, 0.22)'}
            strokeWidth="1"
          />
        )}

        {/* Keyboard chassis */}
        <rect
          x="11"
          y="118.5"
          width="120"
          height="34.5"
          rx="5"
          fill={tier >= 3 ? '#1a2033' : '#232c3d'}
          stroke={tier >= 4 ? 'url(#petKbGold)' : tier >= 3 ? 'url(#petKbRgb)' : '#64748b'}
          strokeWidth={tier >= 3 ? '1.8' : '1.3'}
        />

        {/* Real 5-row compact QWERTY keycaps */}
        <g className="pet-kb-caps" transform={`rotate(180 ${KEYBOARD_CENTER.x} ${KEYBOARD_CENTER.y})`}>
          {KEYBOARD_KEYS.map((key, idx) => {
            const pressed = activeKeySet.has(key.code);
            const accent = keyAccent(idx, input);
            const fontSize = key.code === 'SPACE' ? 4.0 : key.label.length > 1 ? 3.8 : 4.2;
            return (
              <g key={key.code}>
                {pressed && (
                  <rect
                    x={key.x - 1.2}
                    y={key.y - 1.2}
                    width={key.w + 2.4}
                    height={key.h + 2.4}
                    rx="2.1"
                    fill={accent}
                    opacity="0.45"
                  />
                )}
                <rect
                  x={key.x}
                  y={pressed ? key.y - 0.8 : key.y}
                  width={key.w}
                  height={key.h}
                  rx="1.2"
                  fill={pressed ? accent : tier >= 3 ? '#334155' : '#cbd5e1'}
                  stroke={pressed ? '#ffffff' : 'rgba(15, 23, 42, 0.45)'}
                  strokeWidth={pressed ? '0.85' : '0.48'}
                />
                <text
                  x={key.x + key.w / 2}
                  y={(pressed ? key.y - 0.8 : key.y) + key.h / 2 + 1.25}
                  textAnchor="middle"
                  fontSize={fontSize}
                  fontWeight="700"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, sans-serif"
                  fill={pressed ? '#0f172a' : tier >= 3 ? '#e2e8f0' : '#1e293b'}
                >
                  {key.label}
                </text>
              </g>
            );
          })}
        </g>

        {/* Screen left, her right hand */}
        <g className="pet-kb-arm" clipPath="url(#petArmClip)">
          <path
            d={`M ${leftOrigin.x} ${leftOrigin.y - 1.5} Q ${leftElbow.x} ${leftElbow.y} ${leftTip.x} ${leftTip.y}`}
            stroke={outlineColor}
            strokeWidth="7.4"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M ${leftOrigin.x} ${leftOrigin.y - 1.5} Q ${leftElbow.x} ${leftElbow.y} ${leftTip.x} ${leftTip.y}`}
            stroke={sleeveColor}
            strokeWidth="4.6"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M ${leftOrigin.x + (leftTip.x - leftOrigin.x) * 0.56 - 1.7} ${leftOrigin.y + (leftTip.y - leftOrigin.y) * 0.56} L ${leftOrigin.x + (leftTip.x - leftOrigin.x) * 0.56 + 1.7} ${leftOrigin.y + (leftTip.y - leftOrigin.y) * 0.56}`}
            stroke={cuffAccent}
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <ellipse
            cx={leftTip.x}
            cy={leftTip.y + 0.8}
            rx="4.3"
            ry="3.1"
            fill={handColor}
            stroke={outlineColor}
            strokeWidth="1.5"
          />
        </g>

        {/* Screen right, her left hand */}
        <g className="pet-kb-arm" clipPath="url(#petArmClip)">
          <path
            d={`M ${rightOrigin.x} ${rightOrigin.y - 1.5} Q ${rightElbow.x} ${rightElbow.y} ${rightTip.x} ${rightTip.y}`}
            stroke={outlineColor}
            strokeWidth="7.4"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M ${rightOrigin.x} ${rightOrigin.y - 1.5} Q ${rightElbow.x} ${rightElbow.y} ${rightTip.x} ${rightTip.y}`}
            stroke={sleeveColor}
            strokeWidth="4.6"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M ${rightOrigin.x + (rightTip.x - rightOrigin.x) * 0.56 - 1.7} ${rightOrigin.y + (rightTip.y - rightOrigin.y) * 0.56} L ${rightOrigin.x + (rightTip.x - rightOrigin.x) * 0.56 + 1.7} ${rightOrigin.y + (rightTip.y - rightOrigin.y) * 0.56}`}
            stroke={cuffAccent}
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <ellipse
            cx={rightTip.x}
            cy={rightTip.y + 0.8}
            rx="4.3"
            ry="3.1"
            fill={handColor}
            stroke={outlineColor}
            strokeWidth="1.5"
          />
        </g>

        {/* Tier 2+: Steaming mini coffee mug on the right side of the desk */}
        {tier >= 2 && (
          <g className="pet-kb-mug">
            <path d="M138.5 123 C137.5 120.5 140 119 139 116.5" stroke="#e2e8f0" strokeWidth="1.2" strokeLinecap="round" className="pet-kb-steam-1" />
            <path d="M143.5 122.5 C142.5 120 145 118.5 144 116" stroke="#cbd5e1" strokeWidth="1.1" strokeLinecap="round" className="pet-kb-steam-2" />
            <path d="M146.5 129.5 C150 129.5 150 135 146.5 135" stroke="#f8fafc" strokeWidth="1.6" fill="none" />
            <rect x="134" y="126" width="12.5" height="13.5" rx="3" fill="#fef3c7" stroke={outlineColor} strokeWidth="1.4" />
            <ellipse cx="140.25" cy="127.6" rx="4.7" ry="1.4" fill="#78350f" />
          </g>
        )}

        </g>}

        {effectsOnly && <defs>
          <linearGradient id={edgeId} x2="100%" y2="65%">
            <stop stopColor={tier===4?'#ffe9a2':tier===3?'#54adff':'#b3f6ff'}/>
            <stop offset=".38" stopColor={tier===4?'#ad662c':tier===3?'#cf89ff':'#6a99b5'}/>
            <stop offset=".75" stopColor={tier===4?'#ffeda7':tier===3?'#ff7aae':'#e4fdff'}/>
            <stop offset="1" stopColor={tier===4?'#d5984a':tier===3?'#60f9c9':'#749ba8'}/>
          </linearGradient>
          <linearGradient id={faceId} x2="0" y2="100%">
            <stop stopColor={dark?'#383c4e':'#fff'}/>
            <stop offset=".82" stopColor={dark?'#191826':'#d9e1ee'}/>
            <stop offset="1" stopColor={dark?'#212539':'#f4f8fc'}/>
          </linearGradient>
        </defs>}
        {/* Live floating keycap pop badge showing exact pressed key in real time */}
        {popKey && (
          <g key={`pop-${popKey.code}-${pulseId}`} className="pet-kb-keypop">
            {effectsOnly && <rect x={popX-popWidth/2} y="100" width={popWidth} height="15.7"
              rx="3.9" fill={'url(#'+edgeId+')'} stroke="#241c2c" strokeWidth=".42"/>}
            <rect x={popX-popWidth/2} y="100" width={popWidth} height="14" rx="4"
              fill={effectsOnly?'url(#'+faceId+')':'#0f172a'}
              stroke={effectsOnly?'url(#'+edgeId+')':tier>=4?'#fbbf24':'#38bdf8'}
              strokeWidth={effectsOnly?'.75':'1.3'}/>
            <text
              x={popX}
              y="110.1"
              textAnchor="middle"
              fontSize={popKey.label.length > 2 ? '8.4' : '10'}
              fontWeight="700"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, sans-serif"
              fill={effectsOnly?(dark?'#fff2d9':'#252134'):'#f8fafc'}
            >
              {popKey.label}
            </text>
          </g>
        )}

        {/* Tier 3+ or Fever: Spark particles */}
        {(tier >= 3 || intensity === 'fever') && (
          <g className="pet-kb-sparks">
            <path d="M4 111 L5.3 108 L6.6 111 L9.6 112.3 L6.6 113.6 L5.3 116.6 L4 113.6 L1 112.3 Z" fill={tier >= 4 ? '#fbbf24' : '#c084fc'} className="pet-kb-spark-1" />
            <path d="M135 109 L136 106.8 L137 109 L139.2 110 L137 111 L136 113.2 L135 111 L132.8 110 Z" fill={tier >= 4 ? '#fde047' : '#38bdf8'} className="pet-kb-spark-2" />
            {effectsOnly ?
              <path d="M144 114 Q144.5 117.6 147 118 Q144.5 118.4 144 122 Q143.5 118.4 141 118 Q143.5 117.6 144 114"
                fill={intensity==='fever'?'#ffbf65':'#fb83c1'} className="pet-kb-spark-3"/> :
              <circle cx="72" cy="101" r="1.7" fill={intensity === 'fever' ? '#fb923c' : '#f472b6'} className="pet-kb-spark-3" />}
          </g>
        )}
      </svg>
    </div>
  );
}

export function PetSprite({
  preferences,
  activity,
  atlasOverride,
  roaming = 'idle',
  facing = 'right',
  typingIntensity = 'idle',
}: {
  preferences: CompanionPreferences;
  activity: PetActivity;
  atlasOverride?: PetAtlasConfig;
  roaming?: PetRoamState['phase'];
  facing?: PetRoamState['facing'];
  typingIntensity?: PetTypingIntensity;
}) {
  const [frame, setFrame] = useState(0);
  const [failedImage, setFailedImage] = useState('');
  const [detectedSize, setDetectedSize] = useState<{ id: string; width: number; height: number } | null>(null);
  const [storedAtlas, setStoredAtlas] = useState<PetAtlasConfig>(() => readPetAtlasConfig(preferences.image_id));

  const atlas = atlasOverride || storedAtlas;
  const isCustom = preferences.sprite === 'custom' && Boolean(preferences.image_id) && failedImage !== preferences.image_id;
  const customSrc = isCustom ? `lobuddy://pet-asset/${preferences.image_id}` : '';

  useEffect(() => {
    setStoredAtlas(readPetAtlasConfig(preferences.image_id));
    return subscribeUiPrefs(() => setStoredAtlas(readPetAtlasConfig(preferences.image_id)));
  }, [preferences.image_id]);

  // Probe natural dimensions of custom uploaded image so Codex/GPT 8x11 sprite sheets animate automatically.
  useEffect(() => {
    if (!isCustom || !preferences.image_id) return;
    let alive = true;
    const probe = new window.Image();
    probe.onload = () => {
      if (alive) setDetectedSize({ id: preferences.image_id!, width: probe.naturalWidth, height: probe.naturalHeight });
    };
    probe.onerror = () => {
      if (alive) setFailedImage(preferences.image_id || '');
    };
    probe.src = customSrc;
    return () => { alive = false; };
  }, [isCustom, preferences.image_id, customSrc]);

  const effectiveAtlasMode = (() => {
    if (!isCustom) return 'builtin' as const;
    if (atlas.mode === 'atlas-8x11') return 'atlas-8x11' as const;
    if (atlas.mode === 'atlas-custom') return 'atlas-custom' as const;
    if (atlas.mode === 'single') return 'single' as const;
    if (detectedSize && detectedSize.id === preferences.image_id && isCodex8x11Atlas(detectedSize.width, detectedSize.height)) {
      return 'atlas-8x11' as const;
    }
    return 'single' as const;
  })();

  // Use Row 0 (front-facing blinking with arms cleanly tucked behind desk) while typing so her connected arms never double up.
  const [row8x11, durations8x11] =
    activity === 'quiet' && typingIntensity !== 'idle'
      ? ([
          0,
          typingIntensity === 'fever'
            ? [180, 90, 90, 110, 110, 200]
            : [260, 110, 110, 140, 140, 280],
        ] as [number, number[]])
      : activity === 'quiet' && roaming === 'walking'
        ? ([1, [110, 110, 110, 110, 110, 110]] as [number, number[]])
        : activity === 'quiet' && roaming === 'peeking'
          ? rows.listening
          : activity === 'quiet' && roaming === 'musing'
            ? rows.speaking
            : rows[activity];
  const roamWrapClass = `pet-roam-wrap${facing === 'left' && typingIntensity === 'idle' ? ' pet-facing-left' : ''}${typingIntensity !== 'idle' && activity === 'quiet' ? ` pet-typing-${typingIntensity}` : roaming === 'walking' ? ' pet-roam-walking' : roaming === 'peeking' ? ' pet-roam-peeking' : ''}`;
  const scale = preferences.scale ?? 1;
  const customCols = Math.max(1, atlas.cols || 8);
  const customRows = Math.max(1, atlas.rows || 11);
  const customFrameMs = Math.max(33, Math.round(1000 / Math.max(1, atlas.fps || 7)));

  useEffect(() => {
    if (effectiveAtlasMode === 'single') {
      setFrame(0);
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    let index = 0;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const durations = effectiveAtlasMode === 'atlas-custom'
      ? Array.from({ length: customCols }, () => customFrameMs)
      : durations8x11;

    const tick = () => {
      setFrame(index);
      timer = setTimeout(() => {
        index = (index + 1) % durations.length;
        tick();
      }, durations[index]);
    };
    const update = () => {
      clearTimeout(timer);
      index = 0;
      setFrame(0);
      if (!motion.matches && !document.hidden) tick();
    };
    update();
    motion.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearTimeout(timer);
      motion.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [effectiveAtlasMode, durations8x11, customCols, customFrameMs]);

  if (effectiveAtlasMode === 'single') {
    return (
      <span className={roamWrapClass}>
        <img
          className="pet-custom"
          onError={() => setFailedImage(preferences.image_id || '')}
          draggable={false}
          alt="自定义伙伴"
          src={customSrc}
          style={{ width: 144 * scale, height: 156 * scale, opacity: preferences.opacity }}
        />
      </span>
    );
  }

  if (effectiveAtlasMode === 'atlas-8x11') {
    return (
      <span className={roamWrapClass}>
        <div
          role="img"
          aria-label="自定义伙伴"
          className="pet-sprite pet-custom-atlas"
          style={{
            width: 144 * scale,
            height: 156 * scale,
            opacity: preferences.opacity,
            backgroundImage: `url(${customSrc})`,
            backgroundSize: `${1152 * scale}px ${1716 * scale}px`,
            backgroundPosition: `${-Math.min(frame, durations8x11.length - 1) * 144 * scale}px ${-row8x11 * 156 * scale}px`,
          }}
        />
      </span>
    );
  }

  if (effectiveAtlasMode === 'atlas-custom') {
    const cellW = 144 * scale;
    const cellH = 156 * scale;
    const mappedRow = Math.min(row8x11, customRows - 1);
    return (
      <span className={roamWrapClass}>
        <div
          role="img"
          aria-label="自定义伙伴"
          className="pet-sprite pet-custom-atlas"
          style={{
            width: cellW,
            height: cellH,
            opacity: preferences.opacity,
            backgroundImage: `url(${customSrc})`,
            backgroundSize: `${cellW * customCols}px ${cellH * customRows}px`,
            backgroundPosition: `${-(frame % customCols) * cellW}px ${-mappedRow * cellH}px`,
          }}
        />
      </span>
    );
  }

  return (
    <span className={roamWrapClass}>
      <div
        role="img"
        aria-label="浊蒂"
        title={failedImage && failedImage === preferences.image_id ? '自定义外观暂不可读取，已显示浊蒂；可在外观中重新选择。' : undefined}
        className="pet-sprite"
        style={{
          width: 144 * scale,
          height: 156 * scale,
          opacity: preferences.opacity,
          backgroundImage: `url(/pets/${preferences.sprite === 'skadi' ? 'skadi' : 'skadi-v2'}.webp)`,
          backgroundSize: `${1152 * scale}px ${1716 * scale}px`,
          backgroundPosition: `${-Math.min(frame, durations8x11.length - 1) * 144 * scale}px ${-row8x11 * 156 * scale}px`,
        }}
      />
    </span>
  );
}


interface BodyProps extends Pose {
  autonomous?: boolean;
  preferences: CompanionPreferences;
  atlasOverride?: PetAtlasConfig;
}

export function PetBody({preferences,atlasOverride,autonomous,...pose}:BodyProps) {
  const [pastimes,setPastimes]=useState(readPastimePreference);
  const idle=usePastime(autonomous!==undefined && pastimes && preferences.sprite!=='custom', !autonomous, pose.character?.manner ?? null);
  const frame=pose.pastime ?? idle;
  const [useModel,setUseModel]=useState(readModelPreference);
  const [failed,setFailed]=useState(false);
  const [ready,setReady]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null);
  const redraw=useRef<(() => void) | undefined>(undefined);
  const latest=useRef(pose);
  // During a visit all 3D work belongs to the transparent pet panel.
  // The house can still preview the atlas without opening a second context.
  const preview=autonomous===undefined;
  const room=useVisitView(preview);
  const classic=preferences.sprite==='skadi';
  const owner=useModel && preferences.sprite!=='custom';
  const spread=pose.visit ? pose.visit.members.length*pose.visit.layout.step : 0;
  const model=(owner || spread>0) && !failed && (!preview || room?.role==='home' || !window.lobuddy?.visit);
  latest.current={...pose,pastime:frame,hideOwner:!owner};
  useEffect(()=>subscribeUiPrefs(()=>{
    setPastimes(readPastimePreference());
    const enabled=readModelPreference();
    if (!enabled) setFailed(false);
    setUseModel(enabled);
  }),[]);
  useEffect(()=>{
    const screen=canvas.current;
    if (!screen || !model) return;
    const controller=new AbortController();
    const fallback=()=>{ if (!controller.signal.aborted) setFailed(true); };
    void import('../pet3d/stage')
      .then(({mountBody})=>mountBody(screen,classic,()=>latest.current,fallback,controller.signal))
      .then(refresh=>{if(!controller.signal.aborted) {redraw.current=refresh;setReady(true);}})
      .catch(fallback);
    return ()=>{redraw.current=undefined;controller.abort();setReady(false);};
  },[classic,model]);
  const {active:typing,pulseId,keyDetailAccess,pressedKeys,lastKey}=pose.keyboard;
  useLayoutEffect(()=>{
    redraw.current?.();
  },[typing,pulseId,keyDetailAccess,pressedKeys,lastKey,pose.peek,pose.dragging,
    pose.listening,pose.perched,pose.activity,pose.night,pose.focus,pose.keepsakes,pose.visit,pose.effects,owner]);
  const scale=preferences.scale ?? 1;
  const active=model && ready && owner;
  const interest=pose.character?.interest;
  const working=frame?.scene==='read' && interest;
  return <span className="pet-body" data-interest={interest} data-manner={pose.character?.manner}
    data-visit-model={!!spread && model && ready || undefined}
    data-perched={pose.perched && !typing || undefined} data-listening={pose.listening || undefined}
    data-night={pose.night || undefined} data-keepsakes={pose.keepsakes?.join(' ')}
    data-pastime={working || frame?.scene} data-renderer={active?'model':failed?'fallback':'atlas'}
    style={active && pose.inspectDesk ? {width:'100%',height:'100%'} : {width:144*scale,height:156*scale}}>
    {!active && <PetSprite preferences={preferences} activity={pose.activity} facing={pose.facing}
      roaming={pose.peek && preferences.sprite!=='custom' ? 'peeking' : pose.roaming}
      typingIntensity={pose.keyboard.active?pose.keyboard.intensity:'idle'} atlasOverride={atlasOverride} />}
    {!active && frame && ['fold','launch','watch','read'].includes(frame.scene) &&
      <svg className="atlas-pastime" viewBox="0 0 56 34" aria-hidden="true" stroke="#473046" strokeWidth="1.4" strokeLinejoin="round">
        {working==='drawing' ? <>
          <path d="M4 31V2h45v29Z" fill="#fff4ca"/><circle cx="35" cy="10" r="5" fill="#fb9852"/>
          <path d="M5 27 17 12 25 22 32 17 48 28Z" fill="#4b948b" />
        </> : working==='writing' ? <>
          <path d="M5 5h46v25H5z" fill="#ffe7bf"/><path d="M5 5 28 21 51 5" fill="#fff5d7"/>
          <circle cx="28" cy="20" r="4" fill="#b02f41" />
        </> : working==='collecting' ? <>
          <path d="M5 6h46v24H5z" fill="#437787"/>
          {[14,28,42].map(x=><path key={x} transform={'translate('+x+' 16)'} d="M0-7 2-2 7 0 2 2 0 7-2 2-7 0-2-2Z" fill="#ffcf65"/>)}
        </> : working==='making' ? <>
          <path d="M28 16v17" stroke="#704233" strokeWidth="4"/>
          <path d="M28 16 13 6 23 2 28 16 38 1 43 11 28 16 43 26 33 30 28 16 18 31 13 21Z" fill="#ffb954"/>
        </> : frame.scene==='read' ? <>
          <path d="M28 9Q16 3 2 4L4 29Q18 28 28 32Q40 28 52 29L54 4Q40 3 28 9Z" fill="#497784" />
          <path d="M28 9V31M34 26l1 7" stroke="#f5c467" strokeWidth="3"/>
          <path d="m39 11 2 4 5 1-5 2-2 4-1-4-4-2 4-1Z" fill="#fff2ad" />
        </> : <>
          <path d="M8 24 28 4 47 24Z" fill="#fff1c3"/>
          <path d="m1 13 27 7 27-7-11 16H12Z" fill="#f8c777"/>
          <path d="m12 29 16-9 16 9" fill="#eb965c"/>
        </>}
      </svg>}
    {!!pose.pat && <span aria-hidden="true" key={pose.pat} className="pat-mark">♥</span>}
    {/* The previous costume releases its WebGL context when unmounted. */}
    {model && <canvas key={classic?'skadi':'skadi-v2'} ref={canvas} className="pet-model" role="img" aria-label="浊蒂" aria-hidden={!active}
      style={{opacity:ready?preferences.opacity ?? 1:0,
        width:spread?'calc(121% + '+spread+'px)':undefined,
        left:spread && pose.visit?.layout.direction===-1?'calc(-10.5% - '+spread+'px)':undefined}} />}
    <PetDeskKeyboard {...pose.keyboard} effectsOnly={active} scale={scale}
      isCustom={preferences.sprite==='custom' && Boolean(preferences.image_id)} accentColor={preferences.accent} />
  </span>;
}
