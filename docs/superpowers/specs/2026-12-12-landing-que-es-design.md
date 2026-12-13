# Landing page «Qué es BuenAdoptante» (/que-es) — design

Date: 2026-12-12 · Status: approved by Jon (prototype v2, "implement it")
Prototype: `proto-shots/landing/` in the main checkout (v1 + v2 boards).

## Intent

A glimpse page that tells someone who has never heard of BuenAdoptante what it is,
with as few words as possible and video doing most of the work. Every action on
the page goes to the homepage. It is the link we share (WhatsApp referral banner,
Instagram bio, reels).

The story, in Jon's order:
1. BuenAdoptante is an adoption registry that helps identify bad adopters.
2. People in the news adopted or fostered dozens of animals before anyone noticed;
   a shared registry catches that much sooner.
3. Personal data is protected: you can add anyone (even yourself); contact details
   are seen only by whoever already knows them. Names are public — the copy says
   contact data, never "nobody sees anything".
4. Starting is easy: share your form (respondents are added automatically) or add
   people by hand; known bad adopters by hand or imported from social networks.
5. A quick tour of the rest: animals, follow-ups, contract, catalogue, team, search.

## Decisions (Jon)

- URL **/que-es** on buenadoptante.org.
- **Keep /funcionalidades.** The referral banner switches to /que-es.
- CTA label **«Empezar»**, identical in both places (never «gratis»: it reads as
  "we'll charge later"). Closing title «Para rescatistas, refugios y ONGs».
- Hero video: **Reel 01 on staging; a purpose-made silent clip before production.** Done in 2.59.32:
  18 s, one caption per beat (what it is · the repeat-adopter alert · protected contact · share the form),
  logo end card. Sources and how to regenerate: `brand/social/landing-hero/`
  (in the main checkout, untracked like the reels).
- v2 layout: hero + video · animated "why" diagram · privacy as two viewers ·
  form clip · one-phone feature tour · close.

## Approaches considered (hosting the video)

- **Static files in `public/videos/landing/` on Pages (chosen, my call).** Same CDN as
  the app, versioned with each deploy (old tabs keep their own files), no setup.
- R2 public bucket: its public address is the `r2.dev` development URL, which is
  rate-limited — a reel going viral could hit it. A custom R2 domain needs DNS work.
- YouTube / Stream embed: heavier, third-party branding, "more videos" at the end.

## Build

- `src/app/que-es/page.tsx` (client, `landing.*` i18n in es/en/pt) + `layout.tsx`
  (metadata, own og image `public/images/landing/og.png`, canonical).
- Real components: `AlertPill` for the "why" alert (real wording
  «{count} adopciones en {days} días» — the prototype's «Pide adoptar demasiado
  seguido» is not a real label), Footer/nav from the layout.
- Videos: `public/videos/landing/*.mp4` (720×1280 H.264, faststart, all silent) + `.jpg`
  posters. Below-the-fold videos load only when on screen
  (`preload="none"` + IntersectionObserver), pause when off screen.
- `public/sw.js`: never intercept `/videos/` or Range requests (a 206 can't be cached
  and Safari breaks playback when a worker answers a Range request). No
  CACHE_VERSION bump: nothing cached needs evicting.
- Referral banner share URL → `/que-es?utm_…`; footer gains «Qué es BuenAdoptante»;
  sitemap gains /que-es.
- PostHog: `landing_cta_clicked {position}`, `landing_tour_selected {feature}`.
  (`landing_sound_toggled` existed only while Reel 01, which had a voice, was the hero.)
- Theme-safe classes only (remapped palette / CSS vars); reduced motion respected;
  tap targets ≥44px; no horizontal scroll at 390.
- E2E: `tests/que-es.unauthed.spec.ts` (CTA goes home, og image, tour switches clip).

## Left for later

- Clips are cut from reels 01/04/05/06/08/11 (Sep–Oct UI) with burned-in captions;
  re-record once the UI moves on.
