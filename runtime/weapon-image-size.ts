type DimensionMap = Readonly<Record<string, readonly [number, number]>>;
declare const __NZM_WEAPON_IMAGE_DIMENSIONS__: DimensionMap;
const dimensions = typeof __NZM_WEAPON_IMAGE_DIMENSIONS__ === 'undefined'
  ? {} : __NZM_WEAPON_IMAGE_DIMENSIONS__;

export function correctedWeaponImageHeight(
  source: string | undefined,
  width: string | number | undefined,
  height: string | number | undefined,
  className: string | undefined,
  fill: boolean | undefined,
  map: DimensionMap = dimensions
): string | number | undefined {
  if (fill || !source || !source.startsWith('/webp/icons/weapons/normal/') ||
      !className || !width || !height) return height;
  const classes = className.split(/\s+/);
  // h-auto uses the natural image ratio with a width-driven box. The w-auto
  // variant is safe when CSS defines height, as the existing fixed-height card does.
  if (!classes.includes('h-auto') &&
      !(classes.includes('w-auto') && classes.some(name => /^h-(?!auto$).+/.test(name)))) return height;
  let key: string;
  try { key = decodeURIComponent(source); } catch { return height; }
  const size = map[key];
  const w = Number(width), h = Number(height);
  if (!size || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 ||
      !Number.isFinite(size[0]) || !Number.isFinite(size[1]) || size[0] <= 0 || size[1] <= 0) return height;
  return Math.max(1, Math.round(w * size[1] / size[0]));
}
