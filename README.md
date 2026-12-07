# Opticore — Liquid Glass Homepage

Homepage only, as requested. The glass is drawn in real time with WebGL2 shaders. It is not CSS `backdrop-filter`.

## Open it
- **Quickest:** double-click `dist/index.html`. It is one self-contained file with the logo, code and styles inside.
- **Develop:** `npm install`, then `npm run dev`. Build with `npm run build`, which writes `dist/index.html`.

## How it works
| File | What it does |
|---|---|
| `src/gl/shaders.ts` | All GLSL: background, silk lines, logo, dual-kawase blur and the **liquid glass shader**. It uses SDF rounded shapes with liquid merging (smooth-min). The lens edge refracts what is behind it, with RGB dispersion, frost, a thin specular rim and a soft inner glow (neutral frosted Apple look). It also draws the hold-light glow and the drop shadow. |
| `src/gl/waves.ts` | The two wave lines. Their endpoints stay pinned to the screen edges and the middle swells like water. They also part slightly around the cursor. |
| `src/gl/renderer.ts` | Render passes: scene, then the frosted panel glass, then the control glass on top. Each glass layer refracts what is drawn beneath it. |
| `src/physics/spring.ts` | Damped springs that drive every motion. |
| `src/ui/glass.ts` | A glass element: shape springs, jelly stretch along its motion, squash when held, and its text labels. |
| `src/ui/app.ts` | The choreography: intro, Start Now reveal, opening the form, the dropdown, outside-click close, and press, hold and drag. |

## Interactions
- **Load:** the background, lines and logo animate in first. Start Now then appears as a blurred bead that stretches into a pill, and its text sharpens from the center.
- **Press:** the glass swells and glows white, and its text blurs.
- **Hold:** the glass flattens and light gathers under the pointer and spills onto the surface beneath.
- **Drag:** the element follows the pointer with rubber-band resistance and stretches along the motion. Let go and it springs back with a wobble. This works for the button, the pills and the whole form.
- **Start Now → form:** the panel grows out of the button. The button becomes "Select your platform" and "Skip" pinches off it like a droplet.
- **Select your platform:** the header rises while three options pour out downward, all as one liquid that separates into pills. Picking an option merges them back and shows your choice in the header. "Skip" then becomes "Continue".
- **Click outside / Esc:** everything melts back into the Start Now button.
- "Continue" fires `window` event `opticore:continue` with `{ platform }` so you can hook up navigation later.

Brand: colours, gradient flow and SF Pro typography follow the Opticore Brand Style Guide. Inter is the web fallback font.
