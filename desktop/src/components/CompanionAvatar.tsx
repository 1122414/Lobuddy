import { useEffect, useState } from 'react';
import type { CompanionPreferences } from '../../../shared/desktop-protocol';
import { isCodex8x11Atlas, readPetAtlasConfig, subscribeUiPrefs, type PetAtlasConfig } from '../theme';

const SIZES = {
  sm: 26,
  md: 34,
  lg: 56,
} as const;

export function firstInitial(name: string): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return '伴';
  return Array.from(trimmed)[0] || '伴';
}

export function CompanionAvatar({
  preferences,
  name,
  size = 'md',
  thinking = false,
  className = '',
}: {
  preferences?: CompanionPreferences;
  name: string;
  size?: keyof typeof SIZES;
  thinking?: boolean;
  className?: string;
}) {
  const px = SIZES[size];
  const [failedAvatar, setFailedAvatar] = useState('');
  const [failedPet, setFailedPet] = useState('');
  const [builtinFailed, setBuiltinFailed] = useState(false);
  const [detectedSize, setDetectedSize] = useState<{ id: string; width: number; height: number } | null>(null);
  const [storedAtlas, setStoredAtlas] = useState<PetAtlasConfig>(() => readPetAtlasConfig(preferences?.image_id));

  const avatarId = preferences?.avatar_image_id || '';
  const petImageId = preferences?.image_id || '';
  const isCustomPet = preferences?.sprite === 'custom' && Boolean(petImageId) && failedPet !== petImageId;
  const petSrc = isCustomPet ? `lobuddy://pet-asset/${petImageId}` : '';

  useEffect(() => {
    setStoredAtlas(readPetAtlasConfig(petImageId || undefined));
    return subscribeUiPrefs(() => setStoredAtlas(readPetAtlasConfig(petImageId || undefined)));
  }, [petImageId]);

  useEffect(() => {
    if (!isCustomPet || !petImageId) return;
    let alive = true;
    const probe = new window.Image();
    probe.onload = () => {
      if (alive) setDetectedSize({ id: petImageId, width: probe.naturalWidth, height: probe.naturalHeight });
    };
    probe.onerror = () => {
      if (alive) setFailedPet(petImageId);
    };
    probe.src = petSrc;
    return () => { alive = false; };
  }, [isCustomPet, petImageId, petSrc]);

  const classes = `companion-avatar avatar size-${size}${thinking ? ' thinking' : ''}${className ? ` ${className}` : ''}`;

  // Priority 1: Dedicated custom chat avatar
  if (avatarId && failedAvatar !== avatarId) {
    return (
      <span className={classes} aria-hidden="true">
        <img
          className="companion-avatar-img"
          src={`lobuddy://pet-asset/${avatarId}`}
          alt=""
          draggable={false}
          onError={() => setFailedAvatar(avatarId)}
        />
      </span>
    );
  }

  // Priority 2: Current pet image (atlas cropped portrait or single image)
  const atlasMode = (() => {
    if (!isCustomPet) return 'builtin' as const;
    if (storedAtlas.mode === 'atlas-8x11') return 'atlas-8x11' as const;
    if (storedAtlas.mode === 'atlas-custom') return 'atlas-custom' as const;
    if (storedAtlas.mode === 'single') return 'single' as const;
    if (detectedSize && detectedSize.id === petImageId && isCodex8x11Atlas(detectedSize.width, detectedSize.height)) {
      return 'atlas-8x11' as const;
    }
    return 'single' as const;
  })();

  if (isCustomPet && atlasMode === 'single') {
    return (
      <span className={classes} aria-hidden="true">
        <img
          className="companion-avatar-img"
          src={petSrc}
          alt=""
          draggable={false}
          onError={() => setFailedPet(petImageId)}
        />
      </span>
    );
  }

  if ((isCustomPet && (atlasMode === 'atlas-8x11' || atlasMode === 'atlas-custom')) || (!isCustomPet && !builtinFailed)) {
    const cols = atlasMode === 'atlas-custom' ? Math.max(1, storedAtlas.cols || 8) : 8;
    const rows = atlasMode === 'atlas-custom' ? Math.max(1, storedAtlas.rows || 11) : 11;
    const cellW = px * 1.4;
    const cellH = cellW * (13 / 12);
    const bgX = -((cellW - px) / 2);
    const bgY = -(cellH * 0.05);
    const spriteUrl = isCustomPet
      ? petSrc
      : `/pets/${preferences?.sprite === 'skadi' ? 'skadi' : 'skadi-v2'}.webp`;

    return (
      <span className={classes} aria-hidden="true">
        <span
          className="companion-avatar-sprite"
          style={{
            backgroundImage: `url(${spriteUrl})`,
            backgroundSize: `${cellW * cols}px ${cellH * rows}px`,
            backgroundPosition: `${bgX}px ${bgY}px`,
          }}
        />
        {!isCustomPet && (
          <img
            src={spriteUrl}
            alt=""
            style={{ display: 'none' }}
            onError={() => setBuiltinFailed(true)}
          />
        )}
      </span>
    );
  }

  // Priority 3: First character of companion's actual name (never hardcoded 'L')
  return (
    <span className={`${classes} fallback`} aria-hidden="true">
      {firstInitial(name)}
    </span>
  );
}
