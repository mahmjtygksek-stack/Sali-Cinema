/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { StudioLogo } from "./StudioLogo";
import { motion } from "motion/react";

interface BrandHub {
  id: string;
  name: string;
  bgGradient: string;
  hoverGlow: string;
  backdropUrl: string;
}

const BRANDS: BrandHub[] = [
  {
    id: "marvel_studios",
    name: "Marvel Studios",
    bgGradient: "from-red-600/30 via-red-950/40 to-black/90",
    hoverGlow: "shadow-[0_0_30px_rgba(239,68,68,0.4)] border-red-500/80 ring-2 ring-red-500/40",
    backdropUrl: "https://images.unsplash.com/photo-1635805737707-575885ab0820?auto=format&fit=crop&q=80&w=400"
  },
  {
    id: "dc_studios",
    name: "DC Studios",
    bgGradient: "from-blue-600/30 via-blue-950/40 to-black/90",
    hoverGlow: "shadow-[0_0_30px_rgba(59,130,246,0.4)] border-blue-500/80 ring-2 ring-blue-500/40",
    backdropUrl: "https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&q=80&w=400"
  },
  {
    id: "hbo",
    name: "HBO",
    bgGradient: "from-purple-600/30 via-purple-950/40 to-black/90",
    hoverGlow: "shadow-[0_0_30px_rgba(168,85,247,0.4)] border-purple-500/80 ring-2 ring-purple-500/40",
    backdropUrl: "https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&q=80&w=400"
  },
  {
    id: "a24",
    name: "A24",
    bgGradient: "from-zinc-400/20 via-zinc-800/40 to-black/90",
    hoverGlow: "shadow-[0_0_30px_rgba(244,244,245,0.3)] border-zinc-400/80 ring-2 ring-zinc-400/40",
    backdropUrl: "https://images.unsplash.com/photo-1492691527719-9d1e07e534b4?auto=format&fit=crop&q=80&w=400"
  },
  {
    id: "disney",
    name: "Walt Disney",
    bgGradient: "from-sky-600/30 via-sky-950/40 to-black/90",
    hoverGlow: "shadow-[0_0_30px_rgba(14,165,233,0.4)] border-sky-500/80 ring-2 ring-sky-500/40",
    backdropUrl: "https://images.unsplash.com/photo-1518156677180-95a2893f3e9f?auto=format&fit=crop&q=80&w=400"
  },
  {
    id: "netflix",
    name: "Netflix",
    bgGradient: "from-rose-700/30 via-rose-950/40 to-black/90",
    hoverGlow: "shadow-[0_0_30px_rgba(244,63,94,0.4)] border-rose-500/80 ring-2 ring-rose-500/40",
    backdropUrl: "https://images.unsplash.com/photo-1611162617213-7d7a39e9b1d7?auto=format&fit=crop&q=80&w=400"
  }
];

interface BrandHubsProps {
  focusedIndex: number | null;
  onSelectBrand: (brandId: string) => void;
  activeBrandId: string | null;
  counter?: React.ReactNode;
}

export const BrandHubs: React.FC<BrandHubsProps> = ({
  focusedIndex,
  onSelectBrand,
  activeBrandId,
  counter
}) => {
  return (
    <div id="brand-hubs-container" className="py-3 px-[5.2vw]">
      <div className="mb-3 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3">
        <h2 className="text-white/40 text-xs tracking-[0.25em] font-bold uppercase">
          SİNEMATİK EVRENLER & STÜDYOLAR
        </h2>
        <span className="bg-rose-500/10 text-rose-400 border border-rose-500/15 font-sans font-black tracking-widest text-[8px] px-2 py-0.5 rounded-full uppercase">
          PREMIUM HUB
        </span>
        </div>
        {counter && <div className="shrink-0">{counter}</div>}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
        {BRANDS.map((brand, idx) => {
          const isFocused = focusedIndex === idx;
          const isActive = activeBrandId === brand.id;

          return (
            <motion.button
              key={brand.id}
              id={`brand-tile-${brand.id}`}
              whileHover={{ y: -2 }}
              whileTap={{ y: -1 }}
              onClick={() => onSelectBrand(brand.id)}
              className={`relative h-24 rounded-xl overflow-hidden border transition-all duration-300 flex flex-col items-center justify-center bg-[#07070a]/90 ${
                isActive 
                  ? "border-[#e11d48] bg-[#e11d48]/10 shadow-[0_0_30px_rgba(225,29,72,0.25)] ring-1 ring-[#e11d48]/50" 
                  : isFocused 
                    ? `-translate-y-1 ${brand.hoverGlow}` 
                    : "border-white/5 hover:border-white/20"
              }`}
            >
              {/* Blurred Cinematic Backdrop Image */}
              <img
                src={brand.backdropUrl}
                alt={brand.name}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover filter brightness-[0.22] contrast-125 saturate-50 group-hover:scale-110 transition-transform duration-700"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent"></div>

              {/* Glowing Accent Ambient Spot */}
              <div className={`absolute inset-0 bg-gradient-to-tr ${brand.bgGradient} opacity-20 group-hover:opacity-40 transition-opacity duration-500`}></div>

              {/* Logo Presentation */}
              <div className="relative z-10 flex flex-col items-center justify-center h-full py-2">
                <StudioLogo studioId={brand.id} size="lg" />
              </div>

              {/* Premium Focus Frame and Ambient Line */}
              {isFocused && (
                <div className="absolute inset-0 border border-white/20 rounded-xl pointer-events-none">
                  <div className="absolute top-0 left-1/4 right-1/4 h-[1px] bg-gradient-to-r from-transparent via-[#e11d48] to-transparent animate-pulse"></div>
                </div>
              )}
            </motion.button>
          );
        })}
      </div>
    </div>
  );
};
