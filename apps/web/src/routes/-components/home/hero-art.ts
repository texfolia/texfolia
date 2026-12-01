import desktop640Avif from "#/assets/hero/landscape-640.avif?url&no-inline";
import desktop640Webp from "#/assets/hero/landscape-640.webp?url&no-inline";
import desktop1280Avif from "#/assets/hero/landscape-1280.avif?url&no-inline";
import desktop1280Webp from "#/assets/hero/landscape-1280.webp?url&no-inline";
import desktop1920Avif from "#/assets/hero/landscape-1920.avif?url&no-inline";
import desktop1920Webp from "#/assets/hero/landscape-1920.webp?url&no-inline";
import desktop2560Avif from "#/assets/hero/landscape-2560.avif?url&no-inline";
import desktop2560Webp from "#/assets/hero/landscape-2560.webp?url&no-inline";
import mobile640Avif from "#/assets/hero/landscape-mobile-640.avif?url&no-inline";
import mobile640Webp from "#/assets/hero/landscape-mobile-640.webp?url&no-inline";
import mobile960Avif from "#/assets/hero/landscape-mobile-960.avif?url&no-inline";
import mobile960Webp from "#/assets/hero/landscape-mobile-960.webp?url&no-inline";
import mobile1280Avif from "#/assets/hero/landscape-mobile-1280.avif?url&no-inline";
import mobile1280Webp from "#/assets/hero/landscape-mobile-1280.webp?url&no-inline";
import mobile1920Avif from "#/assets/hero/landscape-mobile-1920.avif?url&no-inline";
import mobile1920Webp from "#/assets/hero/landscape-mobile-1920.webp?url&no-inline";
import landscapeSocial from "#/assets/hero/landscape-social.jpg";

export { landscapeSocial };

export const heroFallback = desktop1280Webp;

const desktop = "(width >= 57rem)";

export const heroPreloads = [
  {
    media: "(32rem <= width < 57rem)",
    avif: `${mobile640Avif} 640w, ${mobile960Avif} 960w, ${mobile1280Avif} 1280w, ${mobile1920Avif} 1920w`,
  },
  {
    media: desktop,
    avif: `${desktop640Avif} 640w, ${desktop1280Avif} 1280w, ${desktop1920Avif} 1920w, ${desktop2560Avif} 2560w`,
  },
];

export const heroSources = [
  ...heroPreloads.map(({ media, avif }) => ({
    media,
    type: "image/avif",
    srcSet: avif,
  })),
  {
    media: "(width < 57rem)",
    type: "image/webp",
    srcSet: `${mobile640Webp} 640w, ${mobile960Webp} 960w, ${mobile1280Webp} 1280w, ${mobile1920Webp} 1920w`,
  },
  {
    media: desktop,
    type: "image/webp",
    srcSet: `${desktop640Webp} 640w, ${desktop1280Webp} 1280w, ${desktop1920Webp} 1920w, ${desktop2560Webp} 2560w`,
  },
];
