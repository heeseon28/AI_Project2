import Image from "next/image";
import type { Meal } from "@/lib/types";

// 캐릭터 그림 (public/chars, 투명 배경 WebP, 장 당 5~10KB). 크기는 [가로, 세로] 픽셀
const SIZE = {
  "chiikawa-chef": [283, 173],
  "chiikawa-cup-ramen": [155, 175],
  "chiikawa-onigiri": [177, 183],
  "chiikawa-rice": [177, 184],
  "hachiware-egg-rice": [168, 171],
  "hachiware-rice": [164, 192],
  "hachiware-sandwich": [160, 157],
  "hachiware-shrimp": [173, 191],
  "kurimanju-onigiri": [155, 158],
  "kurimanju-tea": [158, 155],
  "kurimanju-tempura": [204, 161],
  "momonga-skewer": [193, 161],
  "momonga-soup-2": [210, 193],
  "momonga-soup": [205, 189],
  "otter-soup": [186, 178],
  "shisa-bun": [165, 152],
  "shisa-sweet-potato": [162, 141],
  "usagi-ramen": [175, 225],
  "usagi-salad": [186, 204],
  "usagi-soup": [183, 213],
} as const;
export type CharName = keyof typeof SIZE;

/** 끼니마다 그 끼니를 먹는 캐릭터 */
export const MEAL_CHAR: Record<Meal, CharName> = { breakfast: "chiikawa-onigiri", lunch: "usagi-ramen", dinner: "otter-soup" };

/** 장식용 캐릭터. 화면 읽기에서는 뺀다. size는 세로 픽셀(가로는 비율대로) */
export function Char({ name, size = 72, className = "", priority = false }: { name: CharName; size?: number; className?: string; priority?: boolean }) {
  const [w, h] = SIZE[name];
  return (
    <Image
      src={`/chars/${name}.webp`}
      alt=""
      aria-hidden
      width={Math.round((w / h) * size)}
      height={size}
      unoptimized // 이미 작은 WebP라 다시 변환하지 않는다
      priority={priority}
      draggable={false}
      className={`pointer-events-none select-none ${className}`}
    />
  );
}

/** 불러오는 중 화면: 차 마시며 기다리는 캐릭터 */
export function Loading({ text = "불러오는 중…" }: { text?: string }) {
  return (
    <div role="status" className="flex flex-col items-center gap-2 pt-16 text-sm text-gray-500">
      <Char name="kurimanju-tea" size={64} className="float" />
      {text}
    </div>
  );
}
