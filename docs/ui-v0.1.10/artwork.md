# 广西烟三 · 大厅山水背景

使用内置 image_gen 工具生成原创漓江场景。图像以 1024 × 1536 的原分辨率编码为 WebP，放在 [apps/web/public/li-river.webp](../../apps/web/public/li-river.webp)。Android 包直接包含此文件，运行时无需联网加载。标题与牌面装饰使用 [Wordmark.tsx](../../apps/web/src/components/Wordmark.tsx) 中的独立矢量图形，交互控件由前端渲染。

## 最终提示词

```text
Use case: stylized-concept
Asset type: borderless full-screen background illustration for an original Chinese mobile card game. Generate a single tall portrait artwork, ratio 2:3. Environment art only, absolutely no letters or UI.
Scene: the Li River at Xingping, Guangxi at a radiant peach-gold dawn. Distinctive steep rounded limestone karst towers, forests of bamboo, distant layers of mist parting over still turquoise water. A small traditional bamboo raft with a standing boatman in a conical hat, two cormorants and a warm hanging amber lantern, gliding across the luminous reflected sunrise. A few tiny birds in the distance. Wispy mist curling in the valley, fine gold wave highlights. 
Composition: calm luminous open cream apricot sky in the upper center from 10 to 30 percent of the image height, generous clean negative space for a future title. Towering dark blue-green peaks form a strong asymmetrical frame at both edges. Small pale sun slightly right of center nestled low between distant peaks. Horizon at about 38 percent from the top, raft clearly legible at 47 percent near the middle, above the halfway point. Bottom half is a long foreground of richly shaded jade river with ripples and shimmering reflection fading to dark petrol teal, deep shadowed rocks and elegant overhanging bamboo leaves in the two lower corners. 
Style: exceptionally polished hand-painted 2D Chinese fantasy landscape with the flowing silhouettes of a modern guochao travel poster, precise graphic shapes and subtle atmospheric painterly details. Cinnabar and luminous pale gold against deep malachite green, teal and dark peacock blue. Fresh, inviting, cinematic depth, soft uplifting light. 
Constraints: seamless edge-to-edge, clean professional finished painting, no frames, no text, no seals, no calligraphy, no logo, no watermark, no playing cards, no interface, no buttons, no numbers, no modern buildings.
```
