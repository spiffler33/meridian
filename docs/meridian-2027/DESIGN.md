# Lakeside and Field Journal

[Implementation plan](PLAN.md) · [Verification](ACCEPTANCE.md) · [Full-resolution artwork](../../src/assets/lakeside/lake.webp)

**This is the visual decision.** Match the composition, type, controls and motion below. The sample is a measuring tool for the approved design. The production app uses real React controls, real state, responsive text and the existing data layer. Keep the atmospheric painting visible. A tint that makes the lake grey, a stock photograph, another illustration or a generic home dashboard would lose the decision.

<img src="../../src/assets/lakeside/lake.webp" width="284" alt="Portrait illustration with powder-blue truck on the left, red cabin on the right, gold trees and a bright lake in the foreground">

## Prepare the reference

The fenced HTML below preserves the approved layout and gesture math with neutral sample copy. To study locally, extract the single HTML block into an untracked HTML file beside this document, set the viewport to device width and load Lucide from a local dependency. The original font and painting paths are wired relative to this directory. Call Lucide createIcons after the sample creates its controls. No network resources are required for the composition. Fallback fonts and empty icon slots indicate that these dependencies are missing. Never embed this HTML or its strings into the product. The sample's simulated voice, fixed times, fixed beams, placeholder subpages, innerHTML, simulated phone hardware, isolated completion boolean and demo-only handlers all end here. Use safe text nodes for real content.

The illustration is the approved 852 × 1846 WebP. Git blob `99381b7931a8190a72ebd17c059fa0e537182ee0`. Import the existing file from `src/assets/lakeside/lake.webp` in the app, verify the emitted and cached bytes, and precache it. Both approved previews embedded that exact file. [Locked hashes](ASSETS.sha256) cover the painting and fonts. Keep the documentation out of the runtime bundle. No remote fonts or image fetches. Use the supplied Fraunces regular for the heading and DM Sans regular and bold for reading and controls. Bundle only the icon set used, with the corresponding licenses. A system fallback must still fit. Check the reference with the final fonts loaded.

### Locked type assets and notices

Use the three original WOFF files under [src/assets/lakeside/fonts](../../src/assets/lakeside/fonts). Preserve both copyright notices embedded in the fonts and [DM Sans OFL](../../src/assets/lakeside/fonts/dm-sans/OFL.txt) and [Fraunces OFL](../../src/assets/lakeside/fonts/fraunces/OFL.txt) in any distribution. The embedded DM Sans notice is Copyright 2014 The DM Sans Project Authors (https://github.com/googlefonts/dm-fonts). The embedded Fraunces notice is Copyright 2020 The Fraunces Project Authors (github.com/undercasetype/Fraunces). Its [upstream licence](https://github.com/undercasetype/Fraunces/blob/master/OFL.txt) also carries the 2018 project notice. Keep both. Use a sensible system fallback for unsupported glyphs. The designated reference typefaces must resolve offline.

## Two positions of Now

Use 393 × 852 CSS pixels as the measuring frame. The hardware, signal, clock, Dynamic Island and home bar drawn in the reference are presentation aids. Never ship a screenshot inside a phone. The real PWA fills the viewport. Use the actual safe areas and dynamic viewport height. Keep the invisible hit areas at least 44 × 44 CSS pixels. Scale art and landmarks together using one composition rectangle. On short or wide screens, preserve the truck and cabin, use surrounding solid sky or water colours outside the image if necessary, then allow paper content to scroll. Avoid stretching the painting. Laptop view can use a wider calm reading pane alongside the anchored portrait. Don't paint a giant cropped lake across a monitor.

| Element | Lakeside at rest | Field Journal open |
|---|---|---|
| Scene | Full bleed, bright, painterly autumn by a New England lake. Always the same weather. | The exact same image moves up by 17.86% of its height. Keep the shore, truck, cabin, mark and lights recognisable. |
| Mark | Split disc, tracked MERIDIAN over daylight near the top safe area. Opens Direction. | Retained as a visual anchor. |
| Date and headline | Begin at 13.3% height, centered in the clear sky. One editorial line around 35.5px, one compact supporting line. | The same values become the leading text on paper. Headline about 32px. Never duplicate accessibility announcements. |
| Landmarks | Small vanilla Today tag over the blue truck around x 25.5%, y 37.1%. Read over the cabin x 74.2%, y 33.8%. Short stem and pin join each tag to its landmark. | Tags fade out. Keep the art. |
| Five lights | Across the water, x inset 3.6%, top 61.7%, height 13.7%. Each light has a reflection ring, vertical beam, glowing point and readable label. | Move up by 53.65% of the reference width. Shorten beams and keep all labels and targets just above the paper. |
| Next anchor | At y 77.7%, 64% width, compact cream round-ended control, dark time, name, interval and up chevron. | The same event leads Later today. If none is known, the opening control still exists and says Today. |
| Pulse | Single round ivory microphone on the lake, roughly 63px, bottom inset 5.2% plus safe-area adjustment. | Center microphone becomes lake blue on the paper dock. One capture state. |
| Paper | Fully outside the viewport and inert. | Top at 52.3%, corner radius about 27px, horizontal inset about 25px. Small grabber, date, Lakeside with down chevron, headline, one supporting line, optional commit or undo, at most three agenda rows at first glance, dock. |

**Palette.** Ink #123E52, body #315568, lake blue #196485, paper #FFFAF0, fine rule #E5DDCC, date #9A4B20. Use the artwork for the truck blue, maple orange, sunlit gold, pine and barn red. Keep dark ink on pale surfaces. Light colours in order are Health #158555, Work #1676CA, Family #EEA01C, Build #EE6B26, Self #D9433E. Colour identifies an area. Red always means the same area, never failure. Text and shape carry meaning without colour. No motivational copy or new icons competing with the art.

## Motion contract

1. One value p in [0,1] governs the art, highlights, light strip, paper and focus state. Tap Today or the next-event pill, or drag up on the pill. Support keyboard activation. Reverse with the Lakeside handle, a downward drag, Now, Escape or browser Back. Dismissing a detail sheet first returns to the same view and date. Returning from Read does the same.
2. Translate the backdrop and overview by −17.86% × p, fade the overview by clamp(1 − 2.5p), lift the lights as above, and translate the paper by 104% × (1 − p) of its own height. The water occupies 74% down to 45.5% of its light box. Use compositor transforms where possible. Measure outside the per-frame loop. Avoid React re-rendering the whole app for each pointer move.
3. Opening takes 425ms, closing 375ms, multiplied by the square root of remaining distance. With normalised time t, use 1 − (1 − t)^4 × (1 + k × t), k = 4 on a tap and 1.5 after a drag. Start from the currently rendered value on interruption. No bounce or second navigation. Use one cancellable animation, cleaned up on unmount and visibility changes.
4. Wait for a 6px vertical threshold, reject wrong direction or horizontal travel, capture the primary pointer and follow it linearly. Commit at min(82px, 23% of travel), or above 12px with recent speed over 0.36px/ms in the right direction within 95ms. A cancelled pointer or lost capture settles back. Suppress the synthetic click after a drag. A slow short drag always settles back. For a scrolling journal only accept a closing drag from the header, or from the content at scrollTop zero with deliberate downward movement. Never steal text selection, native scroll, pinch zoom, Back or keyboard gestures.
5. During changes, hidden controls are inert. Set expanded state, restore keyboard focus to the opener or fold, and keep focus inside a true modal only. Escape closes the topmost thing. Reduced motion sets the final position immediately, no travelling scenery. Keep full tap functionality. Smaller sheets use a restrained 140–200ms transition.
6. Real data will be longer than the specimen. Reserve space for the check, shorten the public summary deliberately and expose the full title on tap. Allow two lines and a taller paper at large text sizes. Keep critical dates and actions legible. Use an accessible DOM text node for the interval. Recompute on minute boundaries, timezone changes and foregrounding. The interval in the CSS sample is illustrative only.

## Review specimen

```html
<style>
@font-face{font-family:"Fraunces";src:url("../../src/assets/lakeside/fonts/fraunces/Fraunces_400Regular.woff") format("woff");font-weight:400}
@font-face{font-family:"DM Sans";src:url("../../src/assets/lakeside/fonts/dm-sans/DMSans_400Regular.woff") format("woff");font-weight:400}
@font-face{font-family:"DM Sans";src:url("../../src/assets/lakeside/fonts/dm-sans/DMSans_700Bold.woff") format("woff");font-weight:700}
#mrdlake27{--meadow:url("../../src/assets/lakeside/lake.webp")}
#mrdlake27 .m-scene{box-sizing:border-box;display:flex;justify-content:center;align-items:center;padding:10px;isolation:isolate}
#mrdlake27 .m-device{width:100%;max-width:386px;box-sizing:border-box;border-radius:15.6% / 7.25%;background:linear-gradient(102deg,#675e50,#eae5d9 13%,#b5ae9f 35%,#82796a 67%,#efe9db 90%,#857e73);padding:2px;box-shadow:0 6px 18px #22180e1c,0 0 0 1px #34362e80}
#mrdlake27 .m-rim{border-radius:15.3% / 7.1%;background:#121416;padding:clamp(4px,1.4vw,6px)}
#mrdlake27 .m-face{--ink:#123e52;--copy:#315568;--blue:#196485;--paper:#fffaf0;--line:#e5ddcc;--serif:"Fraunces",Georgia,serif;--sans:"DM Sans",-apple-system,BlinkMacSystemFont,sans-serif;position:relative;isolation:isolate;container-type:inline-size;aspect-ratio:393 / 852;width:100%;overflow:hidden;background:var(--paper);color:var(--ink);color-scheme:light;box-sizing:border-box;border-radius:13.9% / 6.43%;font-family:var(--sans);text-align:left;line-height:1.24;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%}
#mrdlake27 .m-face *{box-sizing:border-box}
#mrdlake27 .m-face button{margin:0;border:none;outline-offset:-3px;padding:0;background:none;color:inherit;display:flex;justify-content:center;align-items:center;gap:0;font:inherit;line-height:1.2;text-align:inherit;position:relative;box-shadow:none;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
#mrdlake27 .m-face button:active{opacity:.75}
#mrdlake27 .m-face button[hidden],#mrdlake27 .m-face [hidden]{display:none!important}
#mrdlake27 .m-face [data-lucide]{display:inline-block;vertical-align:middle;width:1em;height:1em;flex:none;stroke-width:1.85}
#mrdlake27 .m-backdrop{position:absolute;inset:0;background-image:var(--meadow);background-size:100% auto;background-repeat:no-repeat;background-position:center 50%;background-color:#d6edf6}
#mrdlake27 .m-backdrop:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,#fff9e44d,#fffbef2b 22%,transparent 33%,transparent 59%,#d9f3fb55 70%,#e5f7fc33 85%,transparent)}
#mrdlake27 .m-status{display:flex;justify-content:space-between;align-items:center;position:absolute;z-index:7;top:1.15%;height:4.4%;left:9%;right:7.9%;font:700 4.12cqw/1 var(--sans);color:#0b2834;letter-spacing:-.04em;pointer-events:none}
#mrdlake27 .m-network{display:flex;gap:1.05cqw;align-items:center}
#mrdlake27 .m-network [data-lucide]{width:4.6cqw;height:4.6cqw;stroke-width:2.5}
#mrdlake27 .m-network .m-battery{width:6.25cqw;height:3.1cqw;border:1px solid #314f53;box-sizing:border-box;border-radius:1cqw;position:relative;margin-left:.2cqw}
#mrdlake27 .m-battery:after,#mrdlake27 .m-battery:before{content:"";position:absolute}
#mrdlake27 .m-battery:before{inset:1px 2px 1px 1px;border-radius:.55cqw;background:#0b2834}
#mrdlake27 .m-battery:after{background:#476573;width:.52cqw;height:48%;left:calc(100% + 2px);top:26%;border-radius:2px}
#mrdlake27 .m-island{position:absolute;z-index:8;top:1.25%;left:35%;width:30%;height:3.95%;background:#06090a;border-radius:20cqw;pointer-events:none}
#mrdlake27 .m-island:after{content:"";position:absolute;top:32%;right:11%;height:36%;aspect-ratio:1;border-radius:50%;background:radial-gradient(circle at 62% 40%,#1e293f,#061420 45%,#14191f 62%,#0b0c11 67%)}
#mrdlake27 .m-home{position:absolute;z-index:8;width:33%;height:.58%;max-height:5px;bottom:1.05%;left:33.5%;border-radius:9px;background:#163442;pointer-events:none}
#mrdlake27 .m-face .m-brand{position:absolute;left:24%;width:52%;top:5.75%;height:6%;min-height:44px;font:700 max(11px,3.03cqw)/1 var(--sans);color:#154761;letter-spacing:.27em;gap:2cqw}
#mrdlake27 .m-mark{width:4.5cqw;aspect-ratio:1;border-radius:50%;border:1.5px solid #1c566d;background:linear-gradient(90deg,#1c566d 50%,transparent 50%);position:relative}
#mrdlake27 .m-mark:after{content:"";position:absolute;width:1.5px;height:144%;top:-22%;left:calc(50% - .75px);background:#1c566d;transform:rotate(0)}
#mrdlake27 .m-kicker{font:700 max(11px,2.93cqw)/1.2 var(--sans);letter-spacing:.14em;color:#3b6270;text-transform:uppercase}
#mrdlake27 .m-hero{position:absolute;left:4%;width:92%;top:13.3%;text-align:center}
#mrdlake27 .m-headline{font:400 9.05cqw/1.09 var(--serif);letter-spacing:-.043em;white-space:nowrap;color:var(--ink)}
#mrdlake27 .m-caption{color:#244e61;font:400 max(12px,3.77cqw)/1.4 var(--sans)}
#mrdlake27 .m-hero .m-headline{margin:1.8cqw 0 .8cqw}
#mrdlake27 .m-face .m-place{position:absolute;flex-direction:column;justify-content:flex-start;top:33.8%;width:26%;height:17%;color:#183f4d}
#mrdlake27 .m-face .m-place.day{left:12.5%;top:37.1%;height:14%}
#mrdlake27 .m-place.book{right:12.8%}
#mrdlake27 .m-tag{display:flex;align-items:center;gap:1.4cqw;color:#173f50;background:#fffaf0;border-radius:8cqw;padding:1.65cqw 2.85cqw;box-shadow:0 1px 2px #4f311938,0 3px 11px #63371f38;font:700 max(11px,3.16cqw)/1.2 var(--sans);white-space:nowrap}
#mrdlake27 .m-tag [data-lucide]{width:3.8cqw;height:3.8cqw}
#mrdlake27 .m-stem{height:4.5cqw;border-left:1.4px solid #fff8e5;display:block;position:relative;filter:drop-shadow(0 1px 2px #543719)}
#mrdlake27 .m-stem:after{content:"";position:absolute;width:1.4cqw;aspect-ratio:1;left:0;bottom:0;background:#fff9ee;transform:translate(-59%,50%);border-radius:50%}
#mrdlake27 .m-lights{position:absolute;top:61.7%;left:3.6%;right:3.6%;height:13.7%;display:flex;isolation:isolate}
#mrdlake27 .m-face .m-light{height:100%;flex:1;min-width:0;flex-direction:column;justify-content:flex-end;gap:2.55cqw;font:700 max(11px,3.28cqw)/1.2 var(--sans);color:#134158;text-shadow:0 1px 5px #fffdf6ab}
#mrdlake27 .m-water{flex:none;position:relative;display:block;height:74%;width:100%;isolation:isolate}
#mrdlake27 .m-ring{position:absolute;width:65%;height:10%;bottom:0;left:17.5%;border:1.3px solid #ffffffec;border-radius:50%;box-shadow:0 2px 3px #074e7145}
#mrdlake27 .m-ring:before{content:"";position:absolute;inset:-48% -19%;border-radius:50%;border:1px solid #fff9}
#mrdlake27 .m-beam{width:2.65cqw;border-radius:2cqw;background:linear-gradient(to top,transparent 0,var(--beam) 34%,var(--beam) 100%);position:absolute;left:50%;bottom:4%;height:var(--tall);transform:translateX(-50%);box-shadow:inset .3cqw 0 .6cqw #ffffff77,0 0 8px #fff9}
#mrdlake27 .m-beam:before{content:"";position:absolute;top:0;left:50%;width:4cqw;height:4cqw;transform:translate(-50%,-50%);background:radial-gradient(circle,white 0 15%,var(--beam) 50% 100%);border-radius:50%;border:.55cqw solid #fffdf6;box-shadow:0 0 14px 5px #fff9,0 0 10px var(--beam)}
#mrdlake27 .m-halo{width:46%;height:10%;box-shadow:0 1px 2px #26719438;position:absolute;bottom:69%;left:27%;border:1.2px solid #fffef5;border-radius:50%}
#mrdlake27 .m-face .m-later{position:absolute;top:77.7%;left:18%;width:64%;height:5.8%;min-height:44px;gap:2.3cqw;font:700 max(12px,3.77cqw)/1.3 var(--sans);background:#fffdf1e8;box-shadow:0 1px 4px #15617926;border-radius:8cqw}
#mrdlake27 .m-later span{font-weight:400}
#mrdlake27 .m-face .m-pulse{width:16cqw;aspect-ratio:1;min-width:46px;position:absolute;bottom:5.2%;left:42%;border-radius:50%;background:#fffbef;color:#135275;box-shadow:0 2px 12px #13455b29,0 0 0 1.15cqw #ffffff58,0 0 0 1.45cqw #fff8}
#mrdlake27 .m-pulse [data-lucide]{width:7cqw;height:7cqw;stroke-width:2.05}
#mrdlake27 .m-face{--travel:0}
#mrdlake27 .m-backdrop{transform:translate3d(0,calc(-17.86% * var(--travel)),0)}
#mrdlake27 .m-backdrop:before{position:absolute;content:"";inset:17.86% 0 29.14%;background:linear-gradient(#d6f0fba6,transparent 30%,transparent 73%,#e0f8fcaa 93%,#d2eff3 100%);opacity:var(--travel)}
#mrdlake27 .m-backdrop:after{opacity:calc(1 - var(--travel))}
#mrdlake27 .m-overview{position:absolute;inset:0;transform:translate3d(0,calc(-17.86% * var(--travel)),0);opacity:clamp(0,calc(1 - 2.5 * var(--travel)),1)}
#mrdlake27 .m-overview[inert],#mrdlake27 .m-paper[inert]{pointer-events:none}
#mrdlake27 .m-lights{transform:translate3d(0,calc(-53.65cqw * var(--travel)),0)}
#mrdlake27 .m-face .m-light{gap:calc(2.55cqw - .8cqw * var(--travel))}
#mrdlake27 .m-water{height:calc(74% - 28.5% * var(--travel))}
#mrdlake27 .m-beam{width:calc(2.65cqw - .55cqw * var(--travel))}
#mrdlake27 .m-face .m-brand{transform:translateY(calc(-4% * var(--travel)));text-shadow:0 1px 8px #effbffcf}
#mrdlake27 .m-paper{position:absolute;z-index:3;top:52.3%;inset-inline:0;bottom:0;background:var(--paper);border-radius:6.8cqw 6.8cqw 0 0;padding:0 6.4cqw;box-shadow:0 -1px 6px #194a5c0d;transform:translate3d(0,calc(104% - 104% * var(--travel)),0);touch-action:pan-x pinch-zoom;user-select:none;-webkit-user-select:none}
#mrdlake27 .m-face button.m-later{touch-action:pinch-zoom}
#mrdlake27 .m-face .m-paper .m-event:nth-child(2){color:#165f82}
#mrdlake27 .m-face .m-paper .m-event:nth-child(2) time{color:#1a6990;font-weight:700}
#mrdlake27 .m-face .m-paper .m-event:nth-child(2):after{content:"In 1h 45m";margin-left:auto;font-size:max(11px,3.1cqw);color:#40687a}
#mrdlake27 .m-face .m-date{color:#9a4b20;letter-spacing:.115em}
#mrdlake27 .m-face .m-fold{justify-content:space-between;align-items:center;gap:1cqw;height:11.9cqw;min-height:44px;width:100%;padding-top:2.7cqw;color:#1f6683;font:700 max(11px,3.15cqw)/1.1 var(--sans);touch-action:pinch-zoom}
#mrdlake27 .m-face .m-fold:before{position:absolute;content:"";background:#a99f8d85;width:10.3cqw;height:1.1cqw;left:44.85%;top:2cqw;border-radius:50px}
#mrdlake27 .m-fold .m-fold-text{display:flex;gap:1cqw;align-items:center}
#mrdlake27 .m-fold .m-fold-text svg.lucide{width:4.5cqw!important;height:4.5cqw!important}
#mrdlake27 .m-paper .m-caption{color:#576660;font-size:max(12px,3.72cqw)}
#mrdlake27 .m-paper .m-headline{font-size:8.21cqw;margin:0 0 .8cqw}
#mrdlake27 .m-face .m-done{width:12cqw;height:12cqw;min-width:44px;min-height:44px;border-radius:50%;background:#e6f1e6;color:#24704d;position:absolute;right:5.8%;top:max(12.15cqw,44px)}
#mrdlake27 .m-done [data-lucide]{width:6.2cqw;height:6.2cqw}
#mrdlake27 .m-agenda{position:absolute;top:33.4%;height:40.3%;left:6.4%;right:6.4%;display:flex;flex-direction:column}
#mrdlake27 .m-agenda .m-kicker{letter-spacing:.135em;color:#637878;display:flex;align-items:center;gap:3cqw;margin-bottom:.9cqw}
#mrdlake27 .m-agenda .m-kicker:after{content:"";height:1px;flex:1;background:#e4decf}
#mrdlake27 .m-face .m-event{display:flex;align-items:center;flex:1;min-height:0;justify-content:flex-start;width:100%;gap:3.9cqw;text-align:left;font:400 max(13px,4.12cqw)/1 var(--sans);color:#173c4c}
#mrdlake27 .m-event time{width:11cqw;font-size:max(12px,3.65cqw);font-variant-numeric:tabular-nums;color:#416174}
#mrdlake27 .m-event [data-lucide]{height:4.45cqw;width:4.45cqw}
#mrdlake27 .m-face .m-nav{position:absolute;bottom:0;left:0;right:0;height:23.6%;padding:0 4.6% 4cqw;border-top:1px solid var(--line);display:grid;align-items:center;grid-template-columns:1fr 1fr 1.17fr 1fr 1fr}
#mrdlake27 .m-nav .m-item{display:flex;min-width:0;height:100%;align-items:center;justify-content:center;gap:.9cqw;flex-direction:column;color:#546967;font:400 max(11px,2.96cqw)/1.05 var(--sans)}
#mrdlake27 .m-nav .m-item [data-lucide]{width:5.45cqw;height:5.45cqw}
#mrdlake27 .m-nav .m-item.m-current{color:#175f89;font-weight:700}
#mrdlake27 .m-nav .m-pulse{position:relative;inset:auto;justify-self:center;width:14.5cqw;min-width:44px;background:#20698e;color:#fffdf5;box-shadow:0 2px 6px #00345320,0 0 0 1.05cqw #d2e7ef}
#mrdlake27 .m-face .m-mask{position:absolute;inset:0;z-index:5;background:#13384933;display:flex;align-items:flex-end}
#mrdlake27 .m-face .m-away{position:absolute;inset:0;width:100%;height:100%}
#mrdlake27 .m-sheet{position:relative;width:100%;background:var(--paper);border-radius:7cqw 7cqw 0 0;padding:7.5cqw 6.4cqw 11cqw;box-shadow:0 -8px 24px #123e5224}
#mrdlake27 .m-sheet h2{font:400 7.2cqw/1.13 var(--serif);letter-spacing:-.035em;color:var(--ink);padding:0;margin:3cqw 0}
#mrdlake27 .m-sheet .m-sheet-text{font:400 max(13px,4cqw)/1.5 var(--sans);color:#344e57;margin-top:2.5cqw}
#mrdlake27 .m-sheet .m-close{width:44px;height:44px;position:absolute;right:4%;top:3.7cqw}
#mrdlake27 .m-close [data-lucide]{width:5.8cqw;height:5.8cqw}
#mrdlake27 .m-sheet .m-option{display:flex;width:100%;min-height:44px;margin-top:2.3cqw;justify-content:space-between;font:700 max(13px,3.72cqw)/1.3 var(--sans);border-radius:3cqw;background:#e9f2f3;color:#195576;padding:3.4cqw}
#mrdlake27 .m-sheet .m-primary{justify-content:center;font-weight:700;background:#20698e;color:white}
#mrdlake27 .m-sheet .m-option:first-of-type{margin-top:5cqw}
#mrdlake27 .m-face svg.lucide{width:1em!important;height:1em!important}
#mrdlake27 .m-network svg.lucide{width:4.5cqw!important;height:4.5cqw!important}
#mrdlake27 .m-nav .m-item svg.lucide{width:5.5cqw!important;height:5.5cqw!important}
#mrdlake27 .m-pulse svg.lucide{width:7.1cqw!important;height:7.1cqw!important}
#mrdlake27 .m-done svg.lucide,#mrdlake27 .m-close svg.lucide{width:6.2cqw!important;height:6.2cqw!important}
#mrdlake27 .m-tag svg.lucide{width:3.8cqw!important;height:3.8cqw!important}
#mrdlake27 .m-face .m-sky-action{flex-direction:column;width:100%;text-align:center;min-height:44px}
#mrdlake27 .m-paper .m-event time{width:13cqw}
#mrdlake27 .m-face button.m-current{display:flex;flex-direction:column}
#mrdlake27 .m-later svg.lucide{width:4.4cqw!important;height:4.4cqw!important}
@media(prefers-reduced-motion:reduce){#mrdlake27 .m-face *,#mrdlake27 .m-face *:before,#mrdlake27 .m-face *:after{transition:none!important}}
</style>
<div id="mrdlake27">
  <section class="m-scene" aria-label="Meridian on iPhone">
    <div class="m-device"><div class="m-rim"><div class="m-face" role="group" aria-label="Meridian, Lakeside and Field Journal">
      <div class="m-backdrop"></div>
      <div class="m-overview">
      <div class="m-hero">
        <div class="m-kicker">Tuesday, 12 January</div>
        <button type="button" class="m-sky-action" data-go="area3">
        <div class="m-headline" aria-live="polite">Project sign-off</div>
        <div class="m-caption">20 min &nbsp;·&nbsp; Due by 17:00</div>
        </button>
      </div>
      <button type="button" class="m-place day" data-go="day" aria-label="Today, open Field Journal" aria-expanded="false" aria-controls="meridian-field-journal"><span class="m-tag"><i data-lucide="calendar-days" aria-hidden="true"></i>Today</span><span class="m-stem"></span></button>
      <button type="button" class="m-place book" data-go="read" aria-label="Read at the cabin"><span class="m-tag"><i data-lucide="book-open" aria-hidden="true"></i>Read</span><span class="m-stem"></span></button>
      <button type="button" data-go="day" class="m-later" aria-expanded="false" aria-controls="meridian-field-journal" aria-label="16:00 Gym, in 1 hour 45 minutes. Expand Field Journal">16:00 <span>Gym · in 1h 45m</span><i data-lucide="chevron-up" aria-hidden="true"></i></button>
      <button type="button" class="m-pulse" data-go="pulse" aria-label="Preview a Pulse voice note"><i data-lucide="mic" aria-hidden="true"></i></button>
      </div>
      <div class="m-paper" id="meridian-field-journal" role="region" aria-label="Field Journal" inert>
        <button type="button" class="m-fold" data-go="fold" aria-label="Collapse Field Journal and return to Lakeside">
          <span class="m-kicker m-date">Tuesday, 12 January</span>
          <span class="m-fold-text">Lakeside <i data-lucide="chevron-down" aria-hidden="true"></i></span>
        </button>
        <div class="m-headline" aria-live="polite">Project sign-off</div>
        <div class="m-caption">20 min &nbsp;·&nbsp; Due by 17:00</div>
        <button type="button" class="m-done" aria-label="Mark Project sign-off done" data-go="toggle"><i data-lucide="check" aria-hidden="true"></i></button>
        <div class="m-agenda">
          <div class="m-kicker">Later today</div>
          <div class="m-event"><time>16:00</time><i data-lucide="dumbbell" style="color:#32805f" aria-hidden="true"></i>Gym</div>
          <div class="m-event"><time>17:30</time><i data-lucide="phone" style="color:#317caa" aria-hidden="true"></i>Team call</div>
          <div class="m-event"><time>19:00</time><i data-lucide="house" style="color:#b96c29" aria-hidden="true"></i>Home</div>
        </div>
        <div class="m-nav">
          <button type="button" class="m-item m-current" data-go="fold" aria-label="Now, return to Lakeside"><i data-lucide="compass" aria-hidden="true"></i>Now</button>
          <button type="button" class="m-item" data-go="direction"><i data-lucide="signpost" aria-hidden="true"></i>Direction</button>
          <button type="button" class="m-pulse" data-go="pulse" aria-label="Preview a Pulse voice note"><i data-lucide="mic" aria-hidden="true"></i></button>
          <button type="button" class="m-item" data-go="read"><i data-lucide="book-open" aria-hidden="true"></i>Read</button>
          <button type="button" class="m-item" data-go="year"><i data-lucide="calendar-days" aria-hidden="true"></i>Year</button>
        </div>
      </div>
    </div></div></div>
  </section>
</div>
<template id="mrd-lake-chrome">
  <div class="m-status" aria-hidden="true"><span>14:15</span><span class="m-network"><i data-lucide="signal"></i><i data-lucide="wifi"></i><span class="m-battery"></span></span></div>
  <div class="m-island"></div><div class="m-home"></div>
  <button type="button" class="m-brand" aria-label="Meridian direction" data-go="direction"><span class="m-mark"></span>MERIDIAN</button>
  <div class="m-lights" role="group" aria-label="The five lights"></div>
  <div class="m-mask" hidden>
    <button type="button" aria-label="Return to Now" class="m-away" data-go="close"></button>
    <div class="m-sheet" role="dialog" aria-label="Meridian details">
      <button type="button" class="m-close" aria-label="Close" data-go="close"><i data-lucide="x" aria-hidden="true"></i></button>
      <div class="m-kicker"></div>
      <h2></h2>
      <div class="m-sheet-body"></div>
    </div>
  </div>
</template>
<script>
(() => {
  const root = document.getElementById('mrdlake27');
  const art = document.getElementById('mrd-lake-chrome');
  const lights = [
    ['Health','#158555','56%','Movement','A gym session is on the calendar for 16:00. Attendance is still open.'],
    ['Work','#1676ca','84%','Morning covered','Replies sent, team briefed, draft ready. Team call start at 17:30.'],
    ['Family','#eea01c','69%','Evening at home','Home at 19:00. The rest of the evening is open for family.'],
    ['Build','#ee6b26','74%','Project','One sign-off is due by 17:00. Allow about 20 minutes.'],
    ['Self','#d9433e','42%','Time to yourself','The afternoon has room for a walk or a coffee before the gym.']
  ];
  const pages = {
    direction:['Direction','This week','Work mornings until 14:00. Space for the gym, building and family later in the day.'],
    read:['Read  /  1 minute','What does a lake remember?','A blue truck, a red cabin, a gold hillside. The lake holds a second copy of each until a breeze comes through. Then the whole scene breaks into ribbons.<br><br>Every little patch of water is still a mirror. The wind has simply turned each one a slightly different way.'],
    year:['Year  /  2027','January','12 January  ·  Project review.<br><br>Days without a note stay blank. No catch-up required.'],
    pulse:['Pulse  /  Voice preview','A quick update','']
  };
  for (const face of root.querySelectorAll('.m-face')) {
    face.append(art.content.cloneNode(true));
    const strip = face.querySelector('.m-lights');
    const mask = face.querySelector('.m-mask');
    const sheet = face.querySelector('.m-sheet-body');
    const overview=face.querySelector('.m-overview');
    const paper=face.querySelector('.m-paper');
    const pill=face.querySelector('.m-later');
    const fold=face.querySelector('.m-fold');
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
    let done = false, origin = null;
    lights.forEach(([label,color,height], index) => {
      const key = document.createElement('button');
      key.type='button'; key.className='m-light';key.dataset.go='area'+index;
      key.style.setProperty('--beam',color); key.style.setProperty('--tall',height);
      key.innerHTML='<span class="m-water" aria-hidden="true"><span class="m-ring"></span><span class="m-beam"></span><span class="m-halo"></span></span><span>'+label+'</span>';
      strip.append(key);
    });
    for(const button of face.querySelectorAll('button')) button.classList.add('reference-control');
    const close = () => {mask.hidden = true; if(origin && origin.isConnected) origin.focus({preventScroll:true}); origin = null;};
    let journal=false, travel=0, frame=0, lastOpener=pill, drag=null, blockClick=false;
    const bound=v=>Math.max(0,Math.min(1,v));
    function place(v) {
      travel=bound(v);
      face.style.setProperty('--travel',String(travel));
    }
    function settle(next, keyboard=false, fromDrag=false) {
      cancelAnimationFrame(frame);
      const change=journal!==next;
      journal=next;
      overview.inert=next;
      paper.inert=!next;
      for(const control of overview.querySelectorAll('button')){
        if(control.dataset.go==='day') control.setAttribute('aria-expanded',String(next));
      }
      const start=travel, end=next?1:0;
      const distance=Math.abs(start-end);
      const finish=()=>{
        place(end); frame=0;
        if(change && keyboard) (next?fold:lastOpener).focus({preventScroll:true});
      };
      if(reduced.matches || distance < .001){finish();return;}
      const duration=(next?425:375)*Math.sqrt(distance);
      const begin=performance.now();
      function advance(now){
        const t=bound((now-begin)/duration);
        if(t>=1){finish();return;}
        const ease=1-(1-t)**4*(1+(fromDrag?1.5:4)*t);
        place(start+(end-start)*ease);
        frame=requestAnimationFrame(advance);
      }
      frame=requestAnimationFrame(advance);
    }
    function swipe(surface,opening) {
      surface.addEventListener('pointerdown',ev=>{
        if(!ev.isPrimary || ev.button!==0 || !mask.hidden || journal===opening) return;
        blockClick=false;
        drag={id:ev.pointerId,y:ev.clientY,x:ev.clientX,start:travel,last:ev.clientY,when:ev.timeStamp,
              length:Math.max(1,paper.getBoundingClientRect().height*1.04),speed:0,started:false};
      });
      surface.addEventListener('pointermove',ev=>{
        if(!drag || ev.pointerId!==drag.id)return;
        const dy=drag.y-ev.clientY,dx=drag.x-ev.clientX;
        if(!drag.started){
          if(Math.abs(dy)<6)return;
          if(Math.abs(dx)>Math.abs(dy) || (opening?dy<0:dy>0)){drag=null;return;}
          cancelAnimationFrame(frame);
          drag.start=travel;
          drag.started=true;
          if(opening) lastOpener=pill;
          if(surface.setPointerCapture) surface.setPointerCapture(ev.pointerId);
        }
        drag.speed=(drag.last-ev.clientY)/Math.max(1,ev.timeStamp-drag.when);
        drag.last=ev.clientY;drag.when=ev.timeStamp;
        if(!reduced.matches)place(drag.start+dy/drag.length);
      });
      const release=ev=>{
        if(!drag || drag.id!==ev.pointerId)return;
        const d=drag;drag=null;
        if(!d.started)return;
        blockClick=true;
        const delta=(d.y-ev.clientY)*(opening?1:-1);
        const speed=ev.timeStamp-d.when<95?d.speed*(opening?1:-1):0;
        const changed=ev.type==='pointerup' && (delta>Math.min(82,.23*d.length) || (delta>12 && speed>.36));
        settle(changed?opening:journal,false,true);
      };
      surface.addEventListener('pointerup',release);
      surface.addEventListener('pointercancel',release);
      surface.addEventListener('lostpointercapture',release);
      surface.addEventListener('pointerleave',ev=>{
        if(drag && drag.id===ev.pointerId && !drag.started) drag=null;
      });
    }
    face.addEventListener('pointerdown',()=>{blockClick=false;},true);
    swipe(pill,true);
    swipe(paper,false);
    const button = (label, action, strong=false) => {
      const el=document.createElement('button'); el.type='button'; el.textContent=label; el.dataset.go=action;
      el.className='m-option reference-control'+(strong?' m-primary':'');sheet.append(el);
    };
    const show = id => {
      let page;
      if (id.startsWith('area')) {
        const item=lights[Number(id.slice(4))];
        page=[item[0]+'  /  This week',item[3],id==='area3'&&done?'Sign-off sent. No other decisions due today.':item[4]];
      } else {page=pages[id];}
      if(!page) return;
      mask.querySelector('.m-kicker').textContent=page[0];
      mask.querySelector('h2').textContent=page[1];
      const note = id==='pulse' ? (done?'“Actually, the Project sign-off is still pending.”':'“Project sorted. I’ve sent the sign-off.”') : page[2];
      sheet.innerHTML='<div class="m-sheet-text">'+note+'</div>';
      if(id==='pulse') button('Use sample voice note','toggle',true);
      if(id==='area3') button(done?'Undo Project completion':'Mark Project sign-off done','toggle',true);
      if(id==='direction'){button('Today','day');button('Year','year');}
      if(id==='area4') button('Open Read','read');
      mask.hidden=false;
      mask.querySelector('.m-close').focus({preventScroll:true});
    };
    face.addEventListener('click', ev => {
      if(blockClick && ev.detail>0){blockClick=false;ev.preventDefault();return;}
      const target=ev.target.closest('button[data-go]');
      if(!target) return;
      const id=target.dataset.go;
      if(id==='close') {close();return;}
      if(id==='day'||id==='fold'){
        if(id==='day')lastOpener=overview.contains(target)?target:pill;
        if(!mask.hidden)close();
        settle(id==='day',ev.detail===0);return;
      }
      if(id==='toggle') {
        done=!done;
        for(const headline of face.querySelectorAll('.m-headline'))headline.textContent=done?'Open until 16:00':'Project sign-off';
        for(const caption of face.querySelectorAll('.m-caption'))caption.textContent=done?'Project sorted  ·  Gym in 1h 45m':'20 min  ·  Due by 17:00';
        const tick=face.querySelector('.m-done');
        if(tick) {
          tick.setAttribute('aria-label',done?'Undo sign-off':'Mark Project sign-off done');
          tick.innerHTML=done?'<i data-lucide="undo-2" aria-hidden="true"></i>':'<i data-lucide="check" aria-hidden="true"></i>';
          if(globalThis.lucide) lucide.createIcons({attrs:{width:16,height:16}});
        }
        close();return;
      }
      if(mask.hidden) origin=target;
      show(id);
    });
    face.addEventListener('keydown',ev=>{
      if(ev.key==='Escape'&&!mask.hidden){ev.preventDefault();close();return;}
      if(ev.key==='Escape'&&journal){ev.preventDefault();settle(false,true);return;}
      if(mask.hidden)return;
      if(ev.key==='Tab'){
        const options=mask.querySelectorAll('.m-sheet button');
        const first=options[0], last=options[options.length-1];
        if(ev.shiftKey && document.activeElement===first) {ev.preventDefault();last.focus({preventScroll:true});}
        else if(!ev.shiftKey && document.activeElement===last) {ev.preventDefault();first.focus({preventScroll:true});}
      }
    });
  }
})();
</script>
```
